import { Shuffle, X } from "lucide-react"
import { useMemo, useState } from "react"

import { AskChatgpt } from "@/components/ask-chatgpt"
import { Picker } from "@/components/filters"
import { PolishImageWithColor } from "@/components/polish-image"
import { SaveButton, SkittleHand } from "@/components/skittle-hand"
import { StoreLink } from "@/components/store-link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { WishButton } from "@/components/wish-button"
import { useAuth, useSkittles } from "@/hooks/use-data"
import type { Overview } from "@/lib/api"
import { formatMoney } from "@/lib/format"
import { allNails, byRef, nails, newColors, type Style, STYLES, suggest } from "@/lib/skittles"

const PAGE = 6
const STYLE_OPTIONS = [
  ["all", "All styles"],
  ...Object.entries(STYLES).map(([id, s]) => [id as Style, s.label] as const),
] as const
const POOL = [
  ["owned", "Only owned"],
  ["buying", "Plus 1–2 to buy"],
] as const

export function IdeasView({ data }: { data: Overview }) {
  const [style, setStyle] = useState<Style | "all">("all")
  const [pool, setPool] = useState<(typeof POOL)[number][0]>("owned")
  const [query, setQuery] = useState("")
  const [seed, setSeed] = useState(0)
  const [count, setCount] = useState(PAGE)
  const { locked } = useAuth()
  const saves = useSkittles()

  const everything = useMemo(() => allNails(data), [data])
  const available = useMemo(() => nails(data), [data])
  const typed = query.trim().toLowerCase()
  const around = available.find((n) => n.name.toLowerCase() === typed)
  // one more than shown, to know whether there are more
  const ideas = useMemo(
    () =>
      typed && !around
        ? []
        : suggest(available, count + 1, {
            style: style === "all" ? undefined : style,
            around: around?.ref,
            buying: pool === "buying",
            seed,
          }),
    [available, count, style, around, typed, pool, seed],
  )
  const fresh = useMemo(() => newColors(available, PAGE), [available])

  const saved = data.skittles.flatMap((s) => {
    const five = byRef(everything, s.polishes)
    return five ? [{ ...s, nails: five }] : []
  })
  const restart = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setCount(PAGE)
  }

  return (
    <div className="flex flex-col gap-4">
      {saved.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Saved skittles</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
            {saved.map((s) => (
              <SkittleHand
                key={s.id}
                title={s.name ?? STYLES[s.style as Style]?.label ?? "Skittle"}
                nails={s.nails}
                action={
                  !locked && (
                    <Button variant="ghost" size="icon" aria-label="Remove this saved skittle" onClick={() => saves.remove.mutate(s.id)}>
                      <X />
                    </Button>
                  )
                }
              />
            ))}
          </CardContent>
        </Card>
      )}

      <AskChatgpt data={data} />

      <Card>
        <CardHeader>
          <CardTitle>Skittle ideas</CardTitle>
          <CardDescription>A different polish on each nail, thumb to pinky, matched by color.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <div className="flex flex-wrap gap-3">
            <Input
              type="search"
              list="idea-names"
              className="min-w-56 flex-1"
              placeholder="Build around a polish (optional)"
              aria-label="Build around a polish"
              value={query}
              onChange={(e) => restart(setQuery)(e.target.value)}
            />
            <datalist id="idea-names">
              {available.map((n) => (
                <option key={n.ref} value={n.name} />
              ))}
            </datalist>
            <Picker label="Style" value={style} onChange={restart(setStyle)} options={STYLE_OPTIONS} />
            <Picker label="Polishes to use" value={pool} onChange={restart(setPool)} options={POOL} />
            <Button variant="outline" onClick={() => restart(setSeed)(seed + 1)}>
              <Shuffle /> Shuffle
            </Button>
          </div>
          {ideas.length === 0 && (
            <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
              {typed && !around
                ? "Choose a polish from the list."
                : "No five colors match well enough. Try another style, or allow one or two to buy."}
            </p>
          )}
          <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
            {ideas.slice(0, count).map((s) => (
              <SkittleHand
                key={s.nails.map((n) => n.ref).join()}
                title={STYLES[s.style].label}
                about={STYLES[s.style].about}
                nails={s.nails}
                action={<SaveButton data={data} style={s.style} nails={s.nails} />}
              />
            ))}
          </div>
          {ideas.length > count && (
            <Button variant="ghost" className="self-center" onClick={() => setCount(count + PAGE)}>
              Show more
            </Button>
          )}
        </CardContent>
      </Card>

      {fresh.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Colors the collection doesn’t have</CardTitle>
            <CardDescription>In stock now, and furthest from everything owned. Colors come from Mooncat’s descriptions.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid grid-cols-3 gap-4 sm:grid-cols-6">
              {fresh.map((n) => {
                const product = data.shop.find((p) => `product:${p.id}` === n.ref)
                return (
                  <li key={n.ref} className="flex min-w-0 flex-col items-center gap-1.5 text-center text-xs">
                    <PolishImageWithColor photo={n.photo} color={n.color} className="max-w-24" />
                    <StoreLink url={n.url} className="line-clamp-2 font-medium">
                      {n.name}
                    </StoreLink>
                    <span className="mt-auto flex items-center text-muted-foreground tabular-nums">
                      {formatMoney(n.price ?? 0)} {product && <WishButton product={product} />}
                    </span>
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
