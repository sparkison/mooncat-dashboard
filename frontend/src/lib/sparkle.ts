const BURSTS = [
  { at: 0, stars: 90, reach: 1 },
  { at: 500, stars: 60, reach: 0.75 },
  { at: 1000, stars: 60, reach: 1.1 },
]
const COLORS = ["--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5"]
const STAR = "polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%)"

const between = (min: number, max: number) => min + Math.random() * (max - min)

/** Bursts stars out of an element and across the window, for about five seconds, unless the device asks for less motion. */
export function sparkle(from: Element) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const { left, top, width, height } = from.getBoundingClientRect()
  const layer = document.createElement("div")
  layer.ariaHidden = "true"
  layer.dataset.sparkle = ""
  layer.style.cssText = "position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:60"
  const flights = BURSTS.flatMap(({ at, stars, reach }) =>
    Array.from({ length: stars }, (_, i) => {
      const size = between(14, 52)
      const star = document.createElement("span")
      star.style.cssText = `position:absolute;left:${left + between(0, width) - size / 2}px;top:${top + height / 2 - size / 2}px;
        width:${size}px;height:${size}px;clip-path:${STAR};background:var(${COLORS[i % COLORS.length]});opacity:0`
      layer.append(star)
      const angle = between(0, 2 * Math.PI)
      const x = Math.cos(angle) * between(0.1, 0.75) * innerWidth * reach
      const y = Math.sin(angle) * between(0.1, 0.65) * innerHeight * reach
      const turn = between(-540, 540)
      return star.animate(
        [
          { transform: "scale(0)", opacity: 1, easing: "cubic-bezier(0.1, 0.8, 0.3, 1)" },
          { transform: `translate(${x}px, ${y}px) rotate(${turn * 0.5}deg) scale(1)`, opacity: 1, offset: 0.35, easing: "ease-in" },
          // then floats down, twinkling
          { transform: `translate(${x}px, ${y + 50}px) rotate(${turn * 0.7}deg) scale(0.55)`, opacity: 1, offset: 0.6 },
          { transform: `translate(${x}px, ${y + 110}px) rotate(${turn * 0.85}deg) scale(1)`, opacity: 1, offset: 0.78 },
          { transform: `translate(${x}px, ${y + 200}px) rotate(${turn}deg) scale(0)`, opacity: 0 },
        ],
        { duration: between(2600, 4000), delay: at + between(0, 200), fill: "both" },
      )
    }),
  )
  document.body.append(layer)
  void Promise.allSettled(flights.map((f) => f.finished)).then(() => layer.remove())
}
