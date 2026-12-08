import { createReadStream, createWriteStream } from "node:fs"
import { mkdtemp, rmdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough, Readable, Writable } from "node:stream"
import { finished } from "node:stream/promises"
import { expect, it } from "vitest"
import transferPreviewBytes, {
  upstreamErrorSample,
} from "@/scripts/playwright/previewTransfer"

it("retains only recognized upstream facts when error fields contain arbitrary data", () => {
  const sample = upstreamErrorSample(
    { code: "private-error-code", message: "private-path" },
    {
      kind: "pass-through",
      method: "PRIVATE",
      destination: "private-data",
      started: performance.now(),
      reusedSocket: true,
      clientClosed: true,
    },
  )
  expect(sample).toEqual({
    kind: "pass-through",
    method: "other",
    destination: "other",
    code: "other",
    reusedSocket: true,
    clientClosed: true,
    failedAt: expect.any(String),
    elapsedMs: expect.any(Number),
  })
})

it("keeps the original failure side when the pipeline tears down both streams", async () => {
  const dir = await mkdtemp(join(tmpdir(), "preview-stream-"))
  const missing = join(dir, "missing", "private-fixture.pack")
  try {
    await expect(
      transferPreviewBytes(
        Readable.from(["data"]),
        createWriteStream(missing),
        "upstream-read",
        "cache-write",
      ),
    ).rejects.toMatchObject({ reason: "cache-write", message: "cache-write" })
    await expect(
      transferPreviewBytes(
        createReadStream(missing),
        new PassThrough(),
        "cache-read",
        "client-write",
      ),
    ).rejects.toMatchObject({ reason: "cache-read", message: "cache-read" })
  } finally {
    await rmdir(dir)
  }
})

it("keeps an unobserved transfer failure unattributed when the response already finished", async () => {
  const response = new PassThrough()
  response.resume()
  response.end()
  await finished(response)
  await expect(
    transferPreviewBytes(
      Readable.from(["late bytes"]),
      response,
      "cache-read",
      "client-write",
    ),
  ).rejects.toMatchObject({ reason: "transfer" })
})

it("reports a closed cache destination without blaming the browser", async () => {
  const closed = new PassThrough()
  closed.destroy()
  await expect(
    transferPreviewBytes(
      Readable.from(["data"]),
      closed,
      "upstream-read",
      "cache-write",
    ),
  ).rejects.toMatchObject({ reason: "cache-write" })
})

it("distinguishes a write failure from a client already gone at delivery", async () => {
  const broken = new Writable({
    write(_chunk, _encoding, done) {
      done(new Error("private diagnostic text"))
    },
  })
  await expect(
    transferPreviewBytes(
      Readable.from(["data"]),
      broken,
      "cache-read",
      "client-write",
    ),
  ).rejects.toMatchObject({ reason: "client-write", message: "client-write" })
  const closed = new PassThrough()
  closed.destroy()
  await expect(
    transferPreviewBytes(
      Readable.from(["data"]),
      closed,
      "cache-read",
      "client-write",
    ),
  ).rejects.toMatchObject({ reason: "client-closed" })
})
