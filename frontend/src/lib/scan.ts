// Barcode decoding in the browser, plus reading the name printed above the barcode. Loaded on demand (the
// decoder is a ~1 MB WebAssembly module, served from this app rather than a CDN).
import { BarcodeDetector, setZXingModuleOverrides } from "barcode-detector/ponyfill"
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url"

import { findTitle, gtin } from "@/lib/label"
import { readText } from "@/lib/ocr"

setZXingModuleOverrides({
  locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path),
})

let detector: BarcodeDetector | null = null

type Box = { x: number; y: number; width: number; height: number }

/** One box in the picture. */
export type Label = {
  /** null: no barcode was found, only (perhaps) a name */
  code: string | null
  /** Reads the printed name and finds it among `products`. Takes a second or two. */
  findName: <T extends { title: string }>(products: T[]) => Promise<T | null>
}

export async function scanFile(file: File): Promise<Label[]> {
  const bitmap = await createImageBitmap(file)
  const labels = await detect(bitmap, bitmap.width, bitmap.height)
  return labels.length ? labels : [wholePicture(bitmap, bitmap.width, bitmap.height)]
}

export function scanVideo(video: HTMLVideoElement): Promise<Label[]> {
  return detect(video, video.videoWidth, video.videoHeight)
}

/** The current frame as a label without a barcode, for when only the name is being shown. */
export function videoFrame(video: HTMLVideoElement): Label {
  return wholePicture(video, video.videoWidth, video.videoHeight)
}

function wholePicture(source: CanvasImageSource, width: number, height: number): Label {
  return label(null, crop(source, { x: 0, y: 0, width, height }, Math.min(2000, Math.max(1000, width))))
}

async function detect(source: ImageBitmap | HTMLVideoElement, w: number, h: number): Promise<Label[]> {
  detector ??= new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] })
  const seen = new Set<string>()
  return (await detector.detect(source)).flatMap(({ rawValue, boundingBox: b }) => {
    const code = gtin(rawValue)
    if (!code || seen.has(code)) return []
    seen.add(code)
    // The name is above the barcode, over the ingredients. Sized from the barcode's width, because the
    // reported height can be just the rows it was read on.
    const x = Math.max(0, b.x - b.width * 0.2)
    const y = Math.max(0, b.y - b.width * 1.45)
    return [label(code, crop(source, { x, y, width: Math.min(w, b.x + b.width * 1.2) - x, height: Math.min(h, b.y) - y }))]
  })
}

function label(code: string | null, picture: HTMLCanvasElement | null): Label {
  return {
    code,
    findName: async (products) => {
      if (!picture) return null
      for (const mode of ["block", "sparse"] as const) {
        const text = await readText(picture, mode)
        const found = findTitle(text, products)
        console.debug("[label OCR]", mode, found?.title, text)
        if (found) return found
      }
      return null
    },
  }
}

/** The area as dark text on white. Labels are light print on black, gold or color: taking each pixel's
 * darkest channel makes white stand out even from gold. Each pixel is then compared with its surroundings
 * rather than the whole picture, so glare or a bright background doesn't wash out the print. */
function crop(source: CanvasImageSource, r: Box, size = 1000): HTMLCanvasElement | null {
  if (r.width < 20 || r.height < 20) return null
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = Math.round((r.height / r.width) * canvas.width)
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(source, r.x, r.y, r.width, r.height, 0, 0, canvas.width, canvas.height)
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = image.data
  const { width, height } = canvas
  const dark = new Uint8Array(width * height)
  for (let i = 0; i < dark.length; i++) dark[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])
  const around = blur(dark, width, height, Math.round(width / 43))
  for (let i = 0; i < dark.length; i++) {
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255 - Math.max(0, dark[i] - around[i]) * 4
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

/** Average of the square around each pixel, from running totals so the radius doesn't affect the time. */
function blur(px: Uint8Array, w: number, h: number, radius: number): Float32Array {
  const totals = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += px[y * w + x]
      totals[(y + 1) * (w + 1) + x + 1] = totals[y * (w + 1) + x + 1] + row
    }
  }
  const out = new Float32Array(px.length)
  for (let y = 0; y < h; y++) {
    const top = Math.max(0, y - radius) * (w + 1)
    const bottom = Math.min(h, y + radius + 1) * (w + 1)
    for (let x = 0; x < w; x++) {
      const left = Math.max(0, x - radius)
      const right = Math.min(w, x + radius + 1)
      const sum = totals[bottom + right] - totals[top + right] - totals[bottom + left] + totals[top + left]
      out[y * w + x] = sum / ((right - left) * ((bottom - top) / (w + 1)))
    }
  }
  return out
}
