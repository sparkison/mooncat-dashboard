import type { ReactNode } from "react"

/** Opens the polish in Mooncat's store; plain content if it isn't there. */
export function StoreLink({ url, className, children }: { url?: string; className?: string; children: ReactNode }) {
  if (!url) return <span className={className}>{children}</span>
  return (
    <a href={url} target="_blank" rel="noreferrer" className={`${className ?? ""} hover:underline`}>
      {children}
    </a>
  )
}
