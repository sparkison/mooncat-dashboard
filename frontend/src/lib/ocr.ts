// Text recognition for box labels, with Tesseract.js. Loaded only when scanning; its worker, WebAssembly
// core and English model (~7 MB, cached by the browser) are served by this app from /ocr.
import { createWorker, PSM, type Worker } from "tesseract.js"

const base = () => new URL(`${import.meta.env.BASE_URL}ocr`, window.location.href).href

let worker: Promise<Worker> | null = null

function getWorker() {
  worker ??= createWorker("eng", 1, {
    workerPath: `${base()}/worker.min.js`,
    corePath: base(),
    langPath: base(),
    workerBlobURL: false,
  }).catch((e) => {
    worker = null
    throw e
  })
  return worker
}

/** Start loading early, e.g. while the camera opens, so the first read is quick. */
export function warmUp() {
  getWorker().catch(() => {})
}

/** One layout mode reads what the other misses, depending on the label: "block" first, then "sparse". */
export async function readText(image: HTMLCanvasElement, mode: "block" | "sparse"): Promise<string> {
  const w = await getWorker()
  await w.setParameters({ tessedit_pageseg_mode: mode === "block" ? PSM.SINGLE_BLOCK : PSM.SPARSE_TEXT })
  return (await w.recognize(image)).data.text
}
