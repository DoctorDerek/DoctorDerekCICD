import { expect, test, type Browser } from "@playwright/test"
import { files, packDigest } from "./files"

async function useFiles(browser: Browser, origin: string, owner: string) {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(origin)
    const result = await page.evaluate(async (marker) => {
      const previous = localStorage.getItem("owner")
      localStorage.setItem("owner", marker)
      async function pixels(src: string) {
        const image = new Image()
        image.src = src
        await image.decode()
        const canvas = document.createElement("canvas")
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const ctx = canvas.getContext("2d")
        if (!ctx) throw new Error("Missing image consumer")
        ctx.drawImage(image, 0, 0)
        return [
          image.naturalWidth,
          image.naturalHeight,
          ...ctx.getImageData(0, 0, 1, 1).data,
        ]
      }
      const loose = await pixels("/loose.png")
      const pack = await (await fetch("/characters.pack")).arrayBuffer()
      const digest = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", pack)),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("")
      const size = new DataView(pack).getUint32(0, true)
      const table: unknown = JSON.parse(
        new TextDecoder().decode(new Uint8Array(pack, 4, size)),
      )
      if (!Array.isArray(table)) throw new Error("Missing fixture pack index")
      const entry: unknown = table.find(
        (row) => Array.isArray(row) && row[0] === "character:heroes/fixture",
      )
      if (
        !Array.isArray(entry) ||
        typeof entry[1] !== "number" ||
        typeof entry[2] !== "number"
      )
        throw new Error("Missing intended pack member")
      const memberUrl = URL.createObjectURL(
        new Blob(
          [pack.slice(4 + size + entry[1], 4 + size + entry[1] + entry[2])],
          { type: "image/webp" },
        ),
      )
      let member: number[]
      try {
        member = await pixels(memberUrl)
      } finally {
        URL.revokeObjectURL(memberUrl)
      }
      const script = document.createElement("script")
      script.src = "/entry.js"
      const sheet = document.createElement("link")
      sheet.rel = "stylesheet"
      sheet.href = "/style.css"
      await Promise.all(
        [script, sheet].map(
          (element) =>
            new Promise<void>((done, fail) => {
              element.onload = () => done()
              element.onerror = () =>
                fail(new Error("Resource could not execute or apply"))
              document.head.append(element)
            }),
        ),
      )
      const font = await new FontFace(
        "WorkerProof",
        'url("/probe.woff2")',
      ).load()
      document.fonts.add(font)
      const canvas = document.createElement("canvas").getContext("2d")
      if (!canvas) throw new Error("Missing font consumer")
      canvas.font = '100px "WorkerProof"'
      const json: unknown = await (await fetch("/catalog.json")).json()
      const wasm = await WebAssembly.instantiateStreaming(fetch("/answer.wasm"))
      const answer = wasm.instance.exports.answer
      if (typeof answer !== "function") throw new Error("Missing WASM export")
      return {
        previous,
        loose,
        member,
        digest,
        script: document.documentElement.dataset.executed,
        css: getComputedStyle(document.body).color,
        font: font.status,
        width: canvas.measureText("A").width,
        json,
        wasm: answer(),
      }
    }, owner)
    expect(result).toMatchObject({
      previous: null,
      loose: [2, 1, 196, 36, 91, 255],
      member: [2, 1, 22, 140, 65, 255],
      digest: packDigest,
      script: "shared-42",
      css: "rgb(20, 70, 90)",
      font: "loaded",
      json: { answer: 42 },
      wasm: 42,
    })
    expect(result.width).toBeCloseTo(60, 1)
  } finally {
    await context.close()
  }
}

for (const name of ["first", "second"]) {
  test(name + " independent consumer", async ({ browser, request }, info) => {
    const control = process.env.PLAYWRIGHT_SHARING_CONTROL
    if (!control) throw new Error("Missing test coordinator")
    for (const mode of ["shared", "bypass"]) {
      const base = control + "/" + info.project.name + "/" + mode
      const origin = await (await request.get(base + "/origin")).text()
      await useFiles(browser, origin, name)
      await request.post(base + "/done/" + info.workerIndex)
      const status = async (): Promise<unknown> =>
        (await request.get(base + "/counts")).json()
      const upstream = mode === "shared" ? 1 : 2
      const counts = (arrivals: number) =>
        Object.fromEntries(
          Array.from(files.keys(), (path) => [
            path,
            {
              arrivals,
              attempts: upstream,
              forwarded: upstream,
              failures: 0,
              decisions:
                mode === "shared"
                  ? { stored: 1, joined: 1, ...(arrivals === 3 && { hit: 1 }) }
                  : { "sharing-disabled": 2 },
            },
          ]),
        )
      await expect
        .poll(status, { timeout: 25_000 })
        .toMatchObject({ workers: 2, cold: counts(2) })
      if (name === "first" && mode === "shared") {
        await useFiles(browser, origin, "third")
        await expect.poll(status).toMatchObject({ current: counts(3) })
      }
    }
  })
}
