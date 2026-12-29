import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

import { Card, CardContent } from "@/components/ui/card"

export function Stat({
  icon: Icon,
  label,
  value,
  detail,
  action,
}: {
  icon: LucideIcon
  label: string
  value: string
  detail: string
  action?: ReactNode
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2 text-xs text-muted-foreground sm:text-sm">
          <Icon className="size-4 shrink-0" /> {label}
          {action}
        </div>
        <div className="text-2xl font-semibold">{value}</div>
        <div className="text-xs text-muted-foreground">{detail}</div>
      </CardContent>
    </Card>
  )
}
