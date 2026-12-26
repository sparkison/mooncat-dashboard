/** Letters and digits only, so line breaks, punctuation and spacing don't matter. */
const squash = (s: string) =>
  s
    .normalize("NFKD")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = row
  }
  return prev[b.length]
}

const SHORT = 6 // names this short must read exactly: "Acidic" is one letter from an ingredient
const CLOSE = 0.8

/** Finds which product's name is on a label, forgiving misread letters and names split over lines. */
export function findTitle<T extends { title: string }>(text: string, products: T[]): T | null {
  const beforeIngredients = text.split(/INGRED/i)[0]
  const words = beforeIngredients.split(/\s+/).map(squash).filter(Boolean)
  let best: { product: T; score: number } | null = null
  for (const product of products) {
    const title = squash(product.title)
    if (title.length < 3) continue
    let top = 0
    for (let start = 0; start < words.length; start++) {
      let run = ""
      for (let end = start; end < words.length && run.length < title.length * 1.3; end++) {
        run += words[end]
        if (Math.abs(run.length - title.length) > title.length * 0.3) continue
        top = Math.max(top, 1 - distance(run, title) / Math.max(run.length, title.length))
      }
    }
    if (top < (title.length <= SHORT ? 1 : CLOSE)) continue
    const score = top * title.length // "Raven II" beats "Raven" when both are there
    if (!best || score > best.score) best = { product, score }
  }
  return best?.product ?? null
}

/** Pads UPC/EAN codes to 14 digits, so the same barcode always looks the same. */
export function gtin(code: string): string | null {
  return /^(\d{8}|\d{12,14})$/.test(code.trim()) ? code.trim().padStart(14, "0") : null
}
