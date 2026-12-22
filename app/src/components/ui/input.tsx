import * as React from "react"
import { cn } from "@/lib/utils"

/** Large pill field with a hairline border and a soft shadow. */
export const fieldClass =
  "w-full min-w-0 border border-input bg-popover shadow-field transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:bg-secondary/60"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(fieldClass, "h-11 rounded-full px-4 text-body", className)}
      {...props}
    />
  )
}

export { Input }
