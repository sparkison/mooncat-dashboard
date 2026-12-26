import { expect, test } from "vitest"

import { compareRainbow } from "./color"

test("rainbow order, then neutrals from light to dark, then unknown", () => {
  const order = ["#cc0022", "#ff8800", "#ffee00", "#00aa44", "#0044cc", "#7700bb", "#ff66cc", "#f5f5f5", "#808080", "#111111", null]
  expect([...order].reverse().sort(compareRainbow)).toEqual(order)
})
