import { ChevronDown } from "lucide-react"
import { type ReactNode, useId, useState } from "react"

import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"

/** A card that folds down to its title. This browser remembers which are closed, by `id`. */
export function CollapsibleCard({
  id,
  title,
  description,
  className,
  children,
}: {
  id: string
  title: string
  description?: ReactNode
  className?: string
  children: ReactNode
}) {
  const key = `closed:${id}`
  const [open, setOpen] = useState(() => localStorage.getItem(key) === null)
  const content = useId()
  const toggle = () => {
    setOpen(!open)
    if (open) localStorage.setItem(key, "1")
    else localStorage.removeItem(key)
  }
  return (
    <Card>
      <CardHeader className="relative">
        <CardTitle>
          <h2>
            {/* the button's ::after covers the header, so all of it can be pressed */}
            <button
              type="button"
              aria-expanded={open}
              aria-controls={open ? content : undefined}
              onClick={toggle}
              className="cursor-pointer rounded-sm text-left outline-none after:absolute after:inset-0 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {title}
            </button>
          </h2>
        </CardTitle>
        {open && description && <CardDescription className="[&_a]:relative [&_a]:z-10">{description}</CardDescription>}
        <CardAction>
          <ChevronDown className={cn("size-5 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        </CardAction>
      </CardHeader>
      {open && (
        <CardContent id={content} className={className}>
          {children}
        </CardContent>
      )}
    </Card>
  )
}
