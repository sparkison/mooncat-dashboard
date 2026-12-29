import { Pencil, Plus } from "lucide-react"
import { useState } from "react"

import { ItemDialog } from "@/components/item-dialog"
import { PolishImage } from "@/components/polish-image"
import { SpendingToggle } from "@/components/spending"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useAuth } from "@/hooks/use-data"
import type { Item, Kind, Overview } from "@/lib/api"
import { formatMoney, plural, spending } from "@/lib/format"

export function StampingView({ data }: { data: Overview }) {
  const { stamping, plates } = data
  const [dialog, setDialog] = useState<{ kind: Kind; item?: Item } | null>(null)
  const [shown, setShown] = useState(false)
  const { locked } = useAuth()
  const spent = stamping.reduce((sum, s) => sum + s.total, 0)
  const saved = stamping.reduce((sum, s) => sum + s.discount, 0)

  const add = (kind: Kind) =>
    !locked && (
      <CardAction>
        <Button variant="outline" size="sm" onClick={() => setDialog({ kind })}>
          <Plus /> Add
        </Button>
      </CardAction>
    )
  const edit = (item: Item) =>
    !locked && (
      <Button variant="ghost" size="icon" aria-label={`Edit ${item.name}`} onClick={() => setDialog({ kind: item.kind, item })}>
        <Pencil />
      </Button>
    )

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Stamping polishes</CardTitle>
          <CardDescription>
            {plural(stamping.length, "polish", "polishes")}, {spending(shown, spent)} spent{" "}
            <SpendingToggle shown={shown} onChange={setShown} />, {formatMoney(saved)} saved. Not included in the dashboard totals.
          </CardDescription>
          {add("stamping")}
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {stamping.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <PolishImage swatch={s.swatch} color={s.color} className="size-11" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{s.name}</div>
                  <div className="text-xs text-muted-foreground">{s.type}</div>
                </div>
                <span className="tabular-nums">{formatMoney(s.total)}</span>
                {edit(s)}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Maniology plates</CardTitle>
          <CardDescription>{plural(plates.length, "plate")}</CardDescription>
          {add("plates")}
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {plates.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-1.5 first:pt-0 last:pb-0">
                <span className="flex-1 font-medium">{p.name}</span>
                <span className="text-muted-foreground tabular-nums">{p.number}</span>
                {edit(p)}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {dialog && <ItemDialog {...dialog} onClose={() => setDialog(null)} />}
    </div>
  )
}
