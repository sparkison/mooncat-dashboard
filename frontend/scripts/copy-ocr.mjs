// Copies Tesseract.js's worker, WebAssembly core and English model into public/ocr, so label reading
// is served by this app (works offline on a LAN, no CDN). Runs before `dev` and `build`.
import { copyFileSync, mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

const require = createRequire(import.meta.url)
const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`))
const out = new URL("../public/ocr/", import.meta.url).pathname
mkdirSync(out, { recursive: true })

const files = [
  [join(pkgDir("tesseract.js"), "dist/worker.min.js"), "worker.min.js"],
  // Tesseract picks one by the browser's SIMD support; the LSTM-only builds are all we use
  ...["", "-simd", "-relaxedsimd"].map((v) => [
    join(pkgDir("tesseract.js-core"), `tesseract-core${v}-lstm.wasm.js`),
    `tesseract-core${v}-lstm.wasm.js`,
  ]),
  [join(pkgDir("@tesseract.js-data/eng"), "4.0.0_best_int/eng.traineddata.gz"), "eng.traineddata.gz"],
]
for (const [from, to] of files) copyFileSync(from, join(out, to))
console.log(`OCR files copied to public/ocr (${files.length})`)
