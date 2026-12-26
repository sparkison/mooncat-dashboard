/** Skittles: manicures with a different polish on each nail. Colors are compared in OKLab, where equal
 * distances look about equally different to the eye. */
import type { Overview } from "@/lib/api"

export type Nail = {
  /** stays valid when saved: "item:12" is in the collection, "product:34" is in the store */
  ref: string
  name: string
  color: string | null
  swatch: string | null
  photo: string | null
  url?: string
  owned: boolean
  price: number | null
  rating: number | null
  finishes: string[]
}
type Lab = [number, number, number]
type Candidate = Nail & { lab: Lab }

export const STYLES = {
  fade: { label: "Fade", about: "One color, light to dark" },
  neighbors: { label: "Neighbors", about: "Colors that sit side by side" },
  opposites: { label: "Opposites", about: "Two contrasting colors, alternating" },
  accent: { label: "Accent nail", about: "One nail that stands out" },
  rainbow: { label: "Rainbow", about: "Five colors, all the way around" },
} as const
export type Style = keyof typeof STYLES
export type Skittle = { style: Style; nails: Nail[]; cost: number }

export function toLab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ]
}

/** A wrong hue spoils a look sooner than a wrong lightness, so hue counts for more. */
const distance = (a: Lab, b: Lab) => Math.hypot((a[0] - b[0]) * 0.5, (a[1] - b[1]) * 1.5, (a[2] - b[2]) * 1.5)

const TOO_ALIKE = 0.05
const MAX_COST = 0.16
const MAX_TO_BUY = 2
const NEUTRAL = 0.04

/** The five colors to look for, and which one the starting polish takes. */
function targets(style: Style, [L, a, b]: Lab): { colors: Lab[]; start: number } | null {
  const chroma = Math.hypot(a, b)
  if (chroma < NEUTRAL && style !== "fade") return null // gray has no neighbors or opposite
  const hue = Math.atan2(b, a)
  const at = (l: number, turn = 0, c = chroma): Lab => {
    const h = hue + (turn * Math.PI) / 180
    return [Math.min(0.92, Math.max(0.2, l)), c * Math.cos(h), c * Math.sin(h)]
  }
  switch (style) {
    case "fade": {
      const steps = [0.86, 0.73, 0.6, 0.47, 0.34]
      const start = steps.reduce((best, s, i) => (Math.abs(s - L) < Math.abs(steps[best] - L) ? i : best), 0)
      return { colors: steps.map((l) => at(l, 0, chroma * (l > 0.8 ? 0.5 : l < 0.4 ? 0.75 : 1))), start }
    }
    case "neighbors":
      return { colors: [-60, -30, 0, 30, 60].map((t) => at(L, t)), start: 2 }
    case "opposites":
      return { colors: [at(L), at(L, 180), at(L + 0.15), at(L - 0.15, 180), at(L - 0.15)], start: 0 }
    case "accent":
      return { colors: [at(L + 0.12), at(L), at(L - 0.12), at(L + 0.05, 180, Math.max(chroma, 0.12)), at(L - 0.22)], start: 1 }
    case "rainbow":
      return chroma < 0.08 ? null : { colors: [0, 72, 144, 216, 288].map((t) => at(L, t)), start: 0 }
  }
}

function build(style: Style, start: Candidate, pool: Candidate[]): Skittle | null {
  const plan = targets(style, start.lab)
  if (!plan) return null
  const nails: Candidate[] = []
  nails[plan.start] = start
  const used = [start]
  const misses: number[] = []
  for (const [i, color] of plan.colors.entries()) {
    if (i === plan.start) continue
    const canBuy = used.filter((n) => !n.owned).length < MAX_TO_BUY
    let best: Candidate | null = null
    let bestMiss = Infinity
    for (const c of pool) {
      if (!c.owned && !canBuy) continue
      // favorites win a close call; so does something sparkly on the accent nail
      const sparkle = style === "accent" && i === 3 && c.finishes.some((f) => /glitter|flakies|holo/i.test(f))
      const miss = distance(color, c.lab) - (c.owned && c.rating === 5 ? 0.01 : 0) - (sparkle ? 0.015 : 0)
      if (miss < bestMiss && !used.some((u) => u.ref === c.ref || distance(u.lab, c.lab) < TOO_ALIKE)) {
        best = c
        bestMiss = miss
      }
    }
    if (!best) return null
    nails[i] = best
    used.push(best)
    misses.push(bestMiss)
  }
  const cost = misses.reduce((s, m) => s + m, 0) / misses.length + Math.max(...misses) / 2
  return cost <= MAX_COST ? { style, nails, cost } : null
}

/** Every polish, by ref, including ones sold out since a skittle was saved. */
export function allNails(data: Overview): (Nail & { buyable: boolean })[] {
  const owned = data.polishes.map((p) => ({
    ref: `item:${p.id}`, name: p.name, color: p.color, swatch: p.swatch, photo: p.product?.image ?? null,
    url: p.product?.url, owned: true, buyable: false, price: null, rating: p.rating, finishes: p.finishes,
  }))
  const store = data.shop
    .filter((p) => p.kind === "polish")
    .map((p) => ({
      ref: `product:${p.id}`, name: p.title, color: p.color, swatch: null, photo: p.image,
      url: p.url, owned: p.owned, price: p.price, rating: p.rating, finishes: p.finishes,
      buyable: !p.owned && p.available && p.listed,
    }))
  return [...owned, ...store]
}

/** A saved or suggested hand; null if a polish in it has since been removed. */
export function byRef(all: Nail[], refs: string[]): Nail[] | null {
  const five = refs.flatMap((ref) => all.find((n) => n.ref === ref) ?? [])
  return five.length === refs.length ? five : null
}

/** What ideas can use: what's owned, and what's in stock. */
export const nails = (data: Overview): Nail[] => allNails(data).filter((n) => n.ref.startsWith("item:") || n.buyable)

/** Clear toppers have no color to match. */
const usable = (all: Nail[]): Candidate[] =>
  all.flatMap((n) => (n.color && !n.finishes.includes("Topper") ? [{ ...n, lab: toLab(n.color) }] : []))

export type Options = {
  style?: Style
  /** build every idea around this polish */
  around?: string
  /** use one or two polishes that aren't owned yet */
  buying?: boolean
  /** a different number gives a different selection */
  seed?: number
}

/** The best-matching skittles, varied: polishes and styles that were just used have to wait their turn. */
export function suggest(all: Nail[], count: number, { style, around, buying, seed = 0 }: Options = {}): Skittle[] {
  const pool = usable(all).filter((n) => n.owned || buying || n.ref === around)
  const starts = around ? pool.filter((n) => n.ref === around) : pool
  const styles = style ? [style] : (Object.keys(STYLES) as Style[])
  const random = generator(seed)
  const options = starts
    .flatMap((s) => styles.flatMap((st) => build(st, s, pool) ?? []))
    .filter((s) => !buying || s.nails.some((n) => !n.owned))
    .map((s) => ({ ...s, luck: seed ? random() * 0.08 : 0 }))

  const picked: Skittle[] = []
  const uses = new Map<string, number>()
  const used = (key: string) => uses.get(key) ?? 0
  while (picked.length < count && options.length) {
    let best = 0
    let bestScore = Infinity
    options.forEach((o, i) => {
      const repeats = o.nails.reduce((sum, n) => sum + (n.ref === around ? 0 : used(n.ref)), 0)
      const score = o.cost + o.luck + repeats * 0.03 + used(o.style) * 0.02
      if (score < bestScore) [best, bestScore] = [i, score]
    })
    const [next] = options.splice(best, 1)
    // the same five in another order, or all but one of them, isn't a new idea
    if (picked.some((p) => p.nails.filter((n) => next.nails.some((m) => m.ref === n.ref)).length >= 4)) continue
    picked.push({ style: next.style, nails: next.nails, cost: next.cost })
    for (const key of [next.style, ...next.nails.map((n) => n.ref)]) uses.set(key, used(key) + 1)
  }
  return picked
}

/** In-stock polishes whose color is furthest from anything owned, and from each other. */
export function newColors(all: Nail[], count: number): Nail[] {
  const pool = usable(all)
  const have = pool.filter((n) => n.owned).map((n) => n.lab)
  const store = pool.filter((n) => !n.owned)
  const picked: Nail[] = []
  if (!have.length) return picked
  while (picked.length < count && store.length) {
    const gap = (n: Candidate) => Math.min(...have.map((h) => distance(h, n.lab))) + (n.rating ?? 0) / 1000
    const best = store.reduce((a, b) => (gap(b) > gap(a) ? b : a))
    if (gap(best) < TOO_ALIKE) break
    picked.push(best)
    have.push(best.lab)
    store.splice(store.indexOf(best), 1)
  }
  return picked
}

/** Repeatable random numbers (mulberry32). */
function generator(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
