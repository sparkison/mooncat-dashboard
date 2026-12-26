import { Bookmark } from "lucide-react"
import type { ReactNode } from "react"

import { StoreLink } from "@/components/store-link"
import { Button } from "@/components/ui/button"
import { useAuth, useSkittles } from "@/hooks/use-data"
import type { Overview } from "@/lib/api"
import { formatMoney, sized } from "@/lib/format"
import type { Nail } from "@/lib/skittles"
import { cn } from "@/lib/utils"

// thumb to pinky: how far each nail sits below the longest one
const DROP = ["mt-6", "mt-2", "mt-0", "mt-2", "mt-5"]

/** One layout for every list of skittles, so the nails are the same size throughout. */
export function SkittleGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">{children}</div>
}

/** Five nails, one polish each. */
export function SkittleHand({
  title,
  about,
  why,
  nails: five,
  action,
}: {
  title: string
  about?: string
  why?: string
  nails: Nail[]
  action: ReactNode
}) {
  const toBuy = five.filter((n) => !n.owned)
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3>
          <span className="font-medium">{title}</span>{" "}
          <span className="text-xs text-muted-foreground">
            {toBuy.length ? `${formatMoney(toBuy.reduce((sum, n) => sum + (n.price ?? 0), 0))} to buy` : about}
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
      {why && <p className="text-sm text-muted-foreground">{why}</p>}
    </section>
  )
}

export function SaveButton({ data, style, name, nails }: { data: Overview; style: string; name?: string; nails: Nail[] }) {
  const { locked } = useAuth()
  const { save, remove } = useSkittles()
  if (locked) return null
  const refs = nails.map((n) => n.ref)
  const saved = data.skittles.find((s) => s.polishes.join() === refs.join())
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-pressed={!!saved}
      aria-label={saved ? "Remove from saved" : "Save this skittle"}
      title={saved ? "Saved" : "Save"}
      onClick={() => (saved ? remove.mutate(saved.id) : save.mutate({ style, refs, name }))}
    >
      <Bookmark className={cn(saved && "fill-primary text-primary")} />
    </Button>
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
