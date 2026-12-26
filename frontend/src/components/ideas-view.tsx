import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Bookmark, Shuffle, X } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { toast } from "sonner"

import { Picker } from "@/components/filters"
import { PolishImageWithColor } from "@/components/polish-image"
import { StoreLink } from "@/components/store-link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { WishButton } from "@/components/wish-button"
import { useAuth } from "@/hooks/use-data"
import { api, type Overview } from "@/lib/api"
import { formatMoney, sized } from "@/lib/format"
import { allNails, type Nail, nails, newColors, type Style, STYLES, suggest } from "@/lib/skittles"
import { cn } from "@/lib/utils"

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
    const five = s.polishes.map((ref) => everything.find((n) => n.ref === ref))
    return five.every((n) => !!n) ? [{ id: s.id, style: s.style as Style, nails: five }] : [] // one was removed
  })
  const savedAs = (five: Nail[]) => data.skittles.find((s) => s.polishes.join() === five.map((n) => n.ref).join())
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
                style={s.style}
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
            {ideas.slice(0, count).map((s) => {
              const existing = savedAs(s.nails)
              const refs = s.nails.map((n) => n.ref)
              return (
                <SkittleHand
                  key={refs.join()}
                  style={s.style}
                  nails={s.nails}
                  action={
                    !locked && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-pressed={!!existing}
                        aria-label={existing ? "Remove from saved" : "Save this skittle"}
                        title={existing ? "Saved" : "Save"}
                        onClick={() => (existing ? saves.remove.mutate(existing.id) : saves.save.mutate({ style: s.style, refs }))}
                      >
                        <Bookmark className={cn(existing && "fill-primary text-primary")} />
                      </Button>
                    )
                  }
                />
              )
            })}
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

// thumb to pinky: how far each nail sits below the longest one
const DROP = ["mt-6", "mt-2", "mt-0", "mt-2", "mt-5"]

function SkittleHand({ style, nails: five, action }: { style: Style; nails: Nail[]; action: ReactNode }) {
  const toBuy = five.filter((n) => !n.owned)
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3>
          <span className="font-medium">{STYLES[style].label}</span>{" "}
          <span className="text-xs text-muted-foreground">
            {toBuy.length ? `${formatMoney(toBuy.reduce((sum, n) => sum + (n.price ?? 0), 0))} to buy` : STYLES[style].about}
          </span>
        </h3>
        {action}
      </div>
      <ul className="grid grid-cols-5 gap-2">
        {five.map((n, i) => (
          <li key={n.ref} className={cn("flex min-w-0 flex-col items-center gap-1.5 text-center text-[11px] leading-tight", DROP[i])}>
            <StoreLink url={n.url} className="flex w-full flex-col items-center gap-1.5">
              <NailShape nail={n} />
              <span className="line-clamp-3 break-words">{n.name}</span>
            </StoreLink>
            {!n.owned && <span className="text-muted-foreground tabular-nums">{formatMoney(n.price ?? 0)}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The nail photo from the sheet, or the plain color with a dashed outline for a polish that isn't owned. */
function NailShape({ nail: n }: { nail: Nail }) {
  const photo = n.swatch ?? (n.owned && n.photo ? sized(n.photo, 360) : null)
  const shape = "aspect-[3/4] w-full rounded-[50%_50%_28%_28%/40%_40%_18%_18%] object-cover"
  if (photo) return <img src={photo} alt="" loading="lazy" className={shape} />
  return (
    <span
      className={cn(shape, "block", !n.owned && "outline-2 outline-offset-2 outline-primary outline-dashed")}
      style={{ backgroundColor: n.color ?? undefined }}
    />
  )
}

function useSkittles() {
  const qc = useQueryClient()
  const options = {
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => qc.invalidateQueries({ queryKey: ["overview"] }),
  }
  return {
    save: useMutation({ mutationFn: (s: { style: Style; refs: string[] }) => api.saveSkittle(s.style, s.refs), ...options }),
    remove: useMutation({ mutationFn: (id: number) => api.removeSkittle(id), ...options }),
  }
}
