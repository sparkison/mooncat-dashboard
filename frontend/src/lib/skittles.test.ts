import { expect, test } from "vitest"

import { type Nail, newColors, suggest, toLab } from "@/lib/skittles"

const nail = (color: string, over: Partial<Nail> = {}): Nail => ({
  ref: color, name: color, color, swatch: null, photo: null, owned: true, price: null, rating: null, finishes: [], ...over,
})
const BLUES = ["#c6dcf7", "#8fb7ee", "#5a8edb", "#2f63b5", "#173a75"].map((c) => nail(c))
const BRIGHTS = ["#e05050", "#c9a227", "#3fae55", "#2f9bd0", "#9a62d8"].map((c) => nail(c))
const refs = (s: { nails: Nail[] }) => s.nails.map((n) => n.ref)

test("a fade runs light to dark in one color", () => {
  const [fade] = suggest([BRIGHTS[0], ...BLUES, BRIGHTS[2]], 1, { style: "fade", around: "#5a8edb" })
  expect(refs(fade)).toEqual(BLUES.map((b) => b.ref))
})

test("a rainbow goes all the way around", () => {
  const [rainbow] = suggest(BRIGHTS, 1, { style: "rainbow" })
  expect(new Set(refs(rainbow)).size).toBe(5)
})

test("polishes to buy: none unless asked for, then one or two", () => {
  const some = BLUES.map((b, i) => (i > 2 ? { ...b, owned: false } : b))
  expect(suggest(some, 5)).toEqual([])
  const [s] = suggest(some, 1, { style: "fade", buying: true })
  expect(s.nails.filter((n) => !n.owned)).toHaveLength(2)
  expect(suggest(BLUES.map((b, i) => (i > 1 ? { ...b, owned: false } : b)), 5, { style: "fade", buying: true })).toEqual([])
})

test("no repeats, toppers or near-identical colors", () => {
  const all = [...BRIGHTS, ...BLUES, nail("#5b8fdc"), nail("#e05151", { finishes: ["Topper"] })]
  const ideas = suggest(all, 20)
  expect(ideas.length).toBeGreaterThan(1)
  for (const s of ideas) {
    expect(new Set(refs(s)).size).toBe(5)
    expect(refs(s)).not.toContain("#e05151")
    expect(refs(s).filter((r) => r === "#5b8fdc" || r === "#5a8edb").length).toBeLessThan(2)
  }
  expect(suggest(all, 20, { seed: 3 })).toEqual(suggest(all, 20, { seed: 3 }))
})

test("new colors are the ones furthest from what's owned", () => {
  const store = ["#e05050", "#3069bd", "#e25252"].map((c) => nail(c, { owned: false }))
  expect(newColors([...BLUES, ...store], 6).map((n) => n.ref)).toEqual(["#e05050"])
})

test("OKLab matches the reference values", () => {
  const [L, a, b] = toLab("#ff0000")
  expect([L, a, b].map((v) => v.toFixed(2))).toEqual(["0.63", "0.22", "0.13"])
})
