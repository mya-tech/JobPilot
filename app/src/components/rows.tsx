import { cn } from "@/lib/utils";

/**
 * The settings pattern: a section title, then rows split by hairlines. Each row has
 * a label and a muted description on the left, and its value or control on the right.
 */
export function Rows({
  title,
  description,
  actions,
  className,
  children,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  /** Shown on the right of the title. */
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={className}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div>
            {title && <h2 className="text-base font-medium">{title}</h2>}
            {description && <p className="mt-0.5 text-small text-muted-foreground">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className="divide-y border-t">{children}</div>
    </section>
  );
}

export function Row({
  label,
  description,
  children,
  className,
  stack = false,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  /** The value or control, on the right. */
  children?: React.ReactNode;
  className?: string;
  /** Puts the control under the label, for wide controls. */
  stack?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex gap-x-6 gap-y-3 py-4",
        stack ? "flex-col" : "flex-wrap items-center justify-between sm:flex-nowrap",
        className,
      )}
    >
      <div className="min-w-0">
        <div>{label}</div>
        {description && <div className="mt-0.5 text-small text-muted-foreground">{description}</div>}
      </div>
      {children !== undefined && (
        <div className={cn("min-w-0 max-w-full break-words", !stack && "sm:max-w-[60%] sm:shrink-0 sm:text-right")}>{children}</div>
      )}
    </div>
  );
}
