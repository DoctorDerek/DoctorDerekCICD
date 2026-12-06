import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGM8ohLNwMAAAAbGAUVAiPO6AAAAAElFTkSuQmCC",
  "base64",
)
const firstMember = Buffer.from(
  "UklGRh4AAABXRUJQVlA4TBEAAAAvAQAAAAdQkhJ3q/+BiOh/AAA=",
  "base64",
)
const lastMember = Buffer.from(
  "UklGRh4AAABXRUJQVlA4TBEAAAAvAQAAAAdQxlo0qP+BiOh/AAA=",
  "base64",
)
const index = Buffer.from(
  JSON.stringify([
    ["character:animals/fixture", 0, firstMember.length],
    ["character:heroes/fixture", firstMember.length, lastMember.length],
  ]),
)
const indexSize = Buffer.alloc(4)
indexSize.writeUInt32LE(index.length)
const pack = Buffer.concat([indexSize, index, firstMember, lastMember])
export const packDigest = createHash("sha256").update(pack).digest("hex")
export const files = new Map<string, { mime: string; body: Buffer | string }>([
  ["/loose.png", { mime: "image/png", body: png }],
  ["/characters.pack", { mime: "application/octet-stream", body: pack }],
  [
    "/entry.js",
    {
      mime: "text/javascript",
      body: 'document.documentElement.dataset.executed = "shared-42"',
    },
  ],
  [
    "/style.css",
    { mime: "text/css", body: "body { color: rgb(20, 70, 90); }" },
  ],
  [
    "/probe.woff2",
    {
      mime: "font/woff2",
      body: readFileSync(new URL("./runner-probe.woff2", import.meta.url)),
    },
  ],
  ["/catalog.json", { mime: "application/json", body: '{"answer":42}' }],
  [
    "/answer.wasm",
    {
      mime: "application/wasm",
      body: Buffer.from(
        "0061736d010000000105016000017f03020100070a0106616e7377657200000a06010400412a0b",
        "hex",
      ),
    },
  ],
])
