import { cn } from "cn";

export function Page({
  title,
  description,
  actions,
  wide = false,
  children,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
  /** For tables. Text is easier to read in a narrow column. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("mx-auto", wide ? "max-w-[1100px]" : "max-w-3xl")}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="mt-1 text-muted-foreground">{description}</p>
        </div>
        {actions}
      </div>
      <div className="mt-8">{children}</div>
    </div>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed px-6 py-12 text-center text-muted-foreground">
      {children}
    </p>
  );
}
