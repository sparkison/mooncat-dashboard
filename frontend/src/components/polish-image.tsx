import { Paintbrush } from "lucide-react"

import { sized } from "@/lib/format"
import { cn } from "@/lib/utils"

/** The nail close-up from the sheet, or else Mooncat's product photo. */
export function PolishImage({
  swatch,
  photo,
  color,
  className,
}: {
  swatch?: string | null
  photo?: string | null
  /** shown as a flat circle when there is no picture */
  color?: string | null
  className?: string
}) {
  const src = swatch ?? (photo ? sized(photo, 360) : null)
  const box = cn("aspect-square shrink-0 rounded-full bg-muted object-cover", className)
  if (!src && color) return <span className={box} style={{ backgroundColor: color }} />
  if (!src) {
    return (
      <span className={cn(box, "flex items-center justify-center text-muted-foreground")}>
        <Paintbrush className="size-1/3" />
      </span>
    )
  }
  return <img src={src} alt="" loading="lazy" className={box} />
}
