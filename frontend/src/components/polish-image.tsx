import { Paintbrush } from "lucide-react"

import { sized } from "@/lib/format"
import { cn } from "@/lib/utils"

type Props = {
  swatch?: string | null
  photo?: string | null
  /** shown as a flat circle when there is no picture */
  color?: string | null
  className?: string
}

/** The picture with the polish's color as a small circle on its edge. */
export function PolishImageWithColor({ className, imageClassName, ...image }: Props & { imageClassName?: string }) {
  return (
    <span className={cn("relative block w-full", className)}>
      <PolishImage {...image} className={cn("w-full", imageClassName)} />
      {image.color && (
        <span className="absolute right-0 bottom-0 aspect-square w-1/4 rounded-full border-2 border-card" style={{ backgroundColor: image.color }} />
      )}
    </span>
  )
}

/** The nail close-up from the sheet, or else Mooncat's product photo. */
export function PolishImage({
  swatch,
  photo,
  color,
  className,
}: Props) {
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
