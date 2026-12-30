import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ClipboardPaste, Loader2, Trash2 } from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"

import { PolishImage } from "@/components/polish-image"
import { StoreLink } from "@/components/store-link"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { useAuth } from "@/hooks/use-data"
import { api, type Overview, type Points } from "@/lib/api"
import { formatDay, formatMoney, plural } from "@/lib/format"
import { sparkle } from "@/lib/sparkle"

const REWARDS_PAGE = "https://www.mooncat.com/pages/rewards"
const SOURCE: Record<Points["sources"][number]["kind"], string> = {
  purchases: "Purchases",
  reviews: "Reviews",
  birthday: "Birthday",
  tiers: "New tiers",
  other: "Sign-ups and extras",
  corrections: "Corrections",
}
const REDEEMED_SHOWN = 6
const number = (n: number) => n.toLocaleString("en-US")

export function PointsCard({ data }: { data: Overview }) {
  const { points } = data
  const { locked } = useAuth()
  const [importing, setImporting] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  if (!points && locked) return null
  return (
    <Card ref={card}>
      <CardHeader>
        <CardTitle>Mooncat points</CardTitle>
        <CardDescription>
          {points
            ? `${points.tier ? `${points.tier} member · ` : ""}History from ${formatDay(points.since)} to ${formatDay(points.until)}`
            : "Paste the points history from Mooncat to see what was earned, spent and what’s within reach."}
        </CardDescription>
        {!locked && (
          <CardAction>
            <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
              <ClipboardPaste /> {points ? "Update" : "Add points"}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      {points && (
        <CardContent className="grid gap-6 lg:grid-cols-3">
          <Balance points={points} />
          <Rewards data={data} balance={points.balance} />
          <Redeemed points={points} data={data} />
        </CardContent>
      )}
      {importing && (
        <ImportDialog
          hasPoints={!!points}
          onClose={() => setImporting(false)}
          onEarned={() => sparkle(card.current?.querySelector("[data-balance]") ?? document.body)}
        />
      )}
    </Card>
  )
}

function Balance({ points: p }: { points: Points }) {
  const max = Math.max(...p.sources.map((s) => s.points), 1)
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div>
        <p className="text-2xl font-semibold"><span data-balance>{number(p.balance)} points</span></p>
        <p className="text-xs text-muted-foreground">
          {number(p.earned)} earned, {number(p.spent)} spent
          {p.pending > 0 && `, ${number(p.pending)} pending`}
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {p.sources.map((s) => (
          <li key={s.kind} className="flex flex-col gap-1">
            <span className="flex justify-between gap-2">
              <span>
                {SOURCE[s.kind]} <span className="text-xs text-muted-foreground">×{s.times}</span>
              </span>
              <span className="tabular-nums">{number(s.points)}</span>
            </span>
            {s.points > 0 && <span aria-hidden className="h-2 rounded-r-sm bg-chart-1" style={{ width: `${(s.points / max) * 100}%` }} />}
          </li>
        ))}
      </ul>
      {p.punches && (
        <p className="text-xs text-muted-foreground">
          Punch card: {p.punches[0]} of {plural(p.punches[1], "purchase")}
        </p>
      )}
    </section>
  )
}

function Rewards({ data, balance }: { data: Overview; balance: number }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="font-medium">Rewards right now</h3>
      {data.rewards.length === 0 && <p className="text-muted-foreground">Loads with the next store check.</p>}
      {data.rewards.map((r) => {
        const product = data.shop.find((p) => p.id === r.product_id)
        const short = r.cost - balance
        return (
          <div key={r.name} className="flex min-w-0 items-center gap-3">
            <PolishImage photo={product?.image} className="size-10" />
            <div className="min-w-0 flex-1">
              <StoreLink url={product?.url} className="block truncate font-medium">
                {r.name}
              </StoreLink>
              <span className="text-xs text-muted-foreground">
                {number(r.cost)} points{product?.owned && " · already owned"}
              </span>
            </div>
            <span className={short <= 0 && r.available ? "text-xs font-medium text-primary" : "text-xs text-muted-foreground"}>
              {!r.available ? "Out of stock" : short <= 0 ? "Enough points" : `${number(short)} to go`}
            </span>
          </div>
        )
      })}
    </section>
  )
}

function Redeemed({ points, data }: { points: Points; data: Overview }) {
  const [all, setAll] = useState(false)
  const swatches = new Map(data.polishes.map((p) => [p.product?.id, p.swatch]))
  const value = points.redeemed.reduce((sum, r) => sum + (r.product?.price ?? 0), 0)
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="font-medium">
        Bought with points{" "}
        {value > 0 && <span className="text-xs font-normal text-muted-foreground">worth {formatMoney(value)} at today’s prices</span>}
      </h3>
      {points.redeemed.length === 0 && <p className="text-muted-foreground">Nothing yet.</p>}
      {points.redeemed.slice(0, all ? undefined : REDEEMED_SHOWN).map((r, i) => (
        <div key={i} className="flex min-w-0 items-center gap-3">
          <PolishImage swatch={swatches.get(r.product?.id)} photo={r.product?.image} className="size-10" />
          <div className="min-w-0 flex-1">
            <StoreLink url={r.product?.url} className="block truncate font-medium">
              {r.name}
            </StoreLink>
            <span className="text-xs text-muted-foreground">{formatDay(r.date)}</span>
          </div>
          <span className="text-xs text-muted-foreground tabular-nums">{number(r.points)}</span>
        </div>
      ))}
      {points.redeemed.length > REDEEMED_SHOWN && (
        <Button variant="ghost" size="sm" className="self-center" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${points.redeemed.length}`}
        </Button>
      )}
    </section>
  )
}

function ImportDialog({ hasPoints, onClose, onEarned }: { hasPoints: boolean; onClose: () => void; onEarned: () => void }) {
  const qc = useQueryClient()
  const [text, setText] = useState("")
  const earned = () => qc.getQueryData<Overview>(["overview"])?.points?.earned ?? 0
  const save = useMutation({
    mutationFn: () => api.importPoints(text),
    onSuccess: async () => {
      const before = earned()
      await qc.invalidateQueries({ queryKey: ["overview"] })
      const gained = earned() - before
      onClose()
      toast.success(gained > 0 ? `${number(gained)} points added!` : "Points are up to date")
      if (gained > 0) requestAnimationFrame(onEarned)
    },
  })
  const remove = useMutation({
    mutationFn: api.removePoints,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["overview"] })
      onClose()
      toast.success("Points history removed")
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{hasPoints ? "Update points" : "Add points"}</DialogTitle>
          <DialogDescription>
            Sign in on{" "}
            <a href={REWARDS_PAGE} target="_blank" rel="noreferrer" className="underline">
              Mooncat’s rewards page
            </a>
            , open the points history, then select and copy the whole table. Pasting it again later is fine: nothing is counted twice.
          </DialogDescription>
        </DialogHeader>
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <DialogBody className="gap-3">
            <Label htmlFor="points-text">Activity History</Label>
            <textarea
              id="points-text"
              rows={8}
              autoFocus
              placeholder="Date  Action  Points  Status"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="w-full resize-y rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            />
            <p className="text-xs text-muted-foreground">Coupon codes in the table aren’t saved.</p>
            {save.error && <p className="text-sm text-destructive">{save.error.message}</p>}
          </DialogBody>
          <DialogFooter className="flex-row justify-between sm:justify-between">
            {hasPoints ? (
              <Button type="button" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate()}>
                <Trash2 /> Remove history
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={!text.trim() || save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
