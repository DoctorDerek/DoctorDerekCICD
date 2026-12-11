import type { IncomingHttpHeaders } from "node:http"
import CachePolicy from "http-cache-semantics"

export function staticFileKind(pathname: string) {
  if (
    pathname === "/_next/image" ||
    /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i.test(pathname)
  )
    return "image"
  if (/\.pack$/i.test(pathname)) return "pack"
  if (/\.[cm]?js$/i.test(pathname)) return "javascript"
  if (/\.css$/i.test(pathname)) return "css"
  if (/\.(?:otf|ttf|woff2?)$/i.test(pathname)) return "font"
  if (
    /\.(?:json|wasm|webmanifest|bin|mp3|mp4|ogg|webm|wav)$/i.test(pathname) ||
    pathname.startsWith("/_next/static/")
  )
    return "other-static"
  return "pass-through"
}

export function endToEndHeaders(headers: IncomingHttpHeaders) {
  const hopHeaders = new Set([
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "proxy-connection",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    ...(headers.connection ?? "")
      .toLowerCase()
      .split(",")
      .map((name) => name.trim()),
  ])
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name, value]) => value !== undefined && !hopHeaders.has(name),
    ),
  )
}

export function requestBypassReason(
  request: CachePolicy.HttpRequest & {
    share: boolean
    kind: ReturnType<typeof staticFileKind>
    transferEncoding: string | undefined
  },
) {
  if (!request.share) return "sharing-disabled"
  if (request.kind === "pass-through") return "pass-through"
  if (request.transferEncoding) return "transfer-encoding"
  const headers = request.headers
  if (request.method !== "GET") return "method"
  if (headers["content-length"] && headers["content-length"] !== "0")
    return "request-body"
  const names = Object.keys(headers)
  if (names.includes("authorization")) return "authorization"
  if (names.includes("cookie")) return "cookie"
  if (names.includes("range")) return "range"
  if (names.some((name) => name.startsWith("if-"))) return "conditional"
  if (
    /(?:^|,)\s*(?:no-store|no-cache|max-age\s*=\s*"?0"?)\s*(?:,|$)/i.test(
      String(headers["cache-control"] ?? ""),
    ) ||
    /no-cache/i.test(String(headers.pragma ?? ""))
  )
    return "request-cache-control"
}

export type ResponseBypass =
  | "response-status"
  | "set-cookie"
  | "content-range"
  | "unsafe-vary"
  | "no-shared-directive"
  | "missing-type"
  | "unsupported-type"
  | "not-storable"
  | "zero-freshness"
  | "expired"
  | "requires-revalidation"

export function reuseBypassReason(
  policy: CachePolicy,
  request: CachePolicy.HttpRequest,
) {
  let matches = policy.satisfiesWithoutRevalidation(request)
  if (!matches && !policy.stale()) {
    const snapshot = policy.toObject()
    const { "must-revalidate": mustRevalidate, ...directives } = snapshot.rescc
    const cacheControls = [
      snapshot.resh["cache-control"],
      request.headers["cache-control"],
    ].join(",")
    // ONE-TIME EXCEPTION: 4.3.0 checks must-revalidate before freshness and parses directive names case-sensitively (RFC 9111 §5.2).
    if (mustRevalidate && !/(?:^|,)\s*[^=,\s]*[A-Z]/.test(cacheControls)) {
      const matcher = CachePolicy.fromObject({ ...snapshot, rescc: directives })
      matches = matcher.satisfiesWithoutRevalidation(request)
    }
  }
  if (policy.stale())
    return policy.maxAge() === 0 ? "zero-freshness" : "expired"
  if (!matches) return "requires-revalidation"
}

export default function previewFilePolicy(
  request: CachePolicy.HttpRequest,
  status: number,
  headers: IncomingHttpHeaders,
): CachePolicy | ResponseBypass {
  if (status !== 200) return "response-status"
  if (headers["set-cookie"]) return "set-cookie"
  if (headers["content-range"]) return "content-range"
  if (
    String(headers.vary ?? "")
      .toLowerCase()
      .split(",")
      .some((token) => {
        const name = token.trim()
        return (
          name === "*" ||
          name.startsWith("x-vercel-") ||
          name.startsWith("x-forwarded-") ||
          name === "forwarded"
        )
      })
  )
    return "unsafe-vary"
  if (
    !/(?:^|,)\s*(?:public\s*(?:,|$)|s-maxage\s*=)/i.test(
      headers["cache-control"] ?? "",
    )
  )
    return "no-shared-directive"
  if (!headers["content-type"]) return "missing-type"
  if (
    !/^(?:image\/|font\/|audio\/|video\/|text\/(?:css|javascript)|application\/(?:[\w.+-]*json|(?:x-)?javascript|wasm|octet-stream|font[-/]|vnd\.ms-fontobject))/i.test(
      headers["content-type"],
    )
  )
    return "unsupported-type"
  const policy = new CachePolicy(
    request,
    { status, headers },
    { shared: true, cacheHeuristic: 0, immutableMinTimeToLive: 0 },
  )
  if (!policy.storable()) return "not-storable"
  return reuseBypassReason(policy, request) ?? policy
}
