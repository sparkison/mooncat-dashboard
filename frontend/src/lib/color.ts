/** [neutral?, hue, lightness]: reds first through to pinks, then white to black. */
function rainbowKey(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const max = Math.max(r, g, b)
  const chroma = max - Math.min(r, g, b)
  if (chroma < 28) return [1, 0, -max]
  const hue = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
  return [0, (hue * 60 + 15) % 360, -max]
}

/** Rainbow order; polishes without a known color go last. */
export function compareRainbow(a: string | null, b: string | null): number {
  if (!a || !b) return Number(!a) - Number(!b)
  const ka = rainbowKey(a)
  const kb = rainbowKey(b)
  return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2]
}
