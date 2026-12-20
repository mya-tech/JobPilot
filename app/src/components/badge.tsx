export function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-block rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap text-muted-foreground first-letter:uppercase">
      {children}
    </span>
  );
}
