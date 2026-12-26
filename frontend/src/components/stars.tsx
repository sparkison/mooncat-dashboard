import { Star } from "lucide-react"

import { cn } from "@/lib/utils"

/** Pass onRate to make the stars clickable; clicking the current rating clears it. */
export function Stars({ rating, onRate }: { rating: number | null; onRate?: (rating: number | null) => void }) {
  if (onRate) {
    return (
      <span role="group" aria-label={rating ? `Rated ${rating} out of 5` : "Not rated yet"} className="flex">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-label={n === rating ? "Clear rating" : `Rate ${n} out of 5`}
            className="rounded-sm p-1 outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onRate(n === rating ? null : n)}
          >
            <Star className={cn("size-4", n <= (rating ?? 0) ? "fill-chart-4 text-chart-4" : "text-muted-foreground/50")} />
          </button>
        ))}
      </span>
    )
  }
  if (rating == null) return <span className="text-xs text-muted-foreground">Not rated yet</span>
  return (
    <span role="img" aria-label={`${rating} out of 5 stars`} className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn("size-3.5", n <= rating ? "fill-chart-4 text-chart-4" : "text-border")} />
      ))}
    </span>
  )
}
