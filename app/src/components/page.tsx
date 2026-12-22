import { cn } from "@/lib/utils";

/** A page: large regular title, muted subtitle, then the content in a centred column. */
export function Page({
  title,
  description,
  actions,
  wide = false,
  children,
}: {
  title: string;
  description: React.ReactNode;
  actions?: React.ReactNode;
  /** For tables. Text is easier to read in a narrow column. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("mx-auto", wide ? "max-w-[1100px]" : "max-w-3xl")}>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-title font-normal tracking-tight">{title}</h1>
          <p className="mt-1.5 text-muted-foreground">{description}</p>
        </div>
        {actions}
      </header>
      <div className="mt-10">{children}</div>
    </div>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl bg-muted/60 px-6 py-14 text-center text-muted-foreground">{children}</p>;
}

/** A card: very light border, large radius, no shadow. */
export function Card({ className, children, ...props }: React.ComponentProps<"section">) {
  return (
    <section className={cn("rounded-2xl border p-5 sm:p-6", className)} {...props}>
      {children}
    </section>
  );
}

/** A section heading above a group of rows or cards. */
export function SectionTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h2 className={cn("text-base font-medium", className)}>{children}</h2>;
}
