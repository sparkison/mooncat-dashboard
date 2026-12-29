import { Eye, EyeOff } from "lucide-react"

export function SpendingToggle({ shown, onChange }: { shown: boolean; onChange: (shown: boolean) => void }) {
  const Icon = shown ? EyeOff : Eye
  return (
    <button
      type="button"
      aria-label={shown ? "Hide what was spent" : "Show what was spent"}
      onClick={() => onChange(!shown)}
      className="relative inline-flex rounded-md align-middle text-muted-foreground outline-none after:absolute after:-inset-2.5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Icon className="size-4" />
    </button>
  )
}
