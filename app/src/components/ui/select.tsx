import { cn } from "@/lib/utils"
import { ChevronDownIcon } from "lucide-react"
import type * as React from "react"

/** A native select drawn as a pill, like "Système ⌄". Native, so it works with a keyboard and on phones. */
function Select({ className, wrapperClassName, ...props }: React.ComponentProps<"select"> & { wrapperClassName?: string }) {
  return (
    <span className={cn("relative inline-flex shrink-0", wrapperClassName)}>
      <select
        data-slot="select"
        className={cn(
          "h-9 w-full min-w-0 appearance-none rounded-full border border-input bg-popover pr-8 pl-3.5 text-small text-foreground outline-none hover:bg-secondary focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 aria-invalid:border-destructive dark:bg-transparent dark:hover:bg-secondary",
          className
        )}
        {...props}
      />
      <ChevronDownIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  )
}

export { Select }
