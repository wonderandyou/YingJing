import type { ReactNode } from "react";

export function EmptyState({
  title,
  description,
  actions,
  icon,
  compact = false,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  icon?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={compact
      ? "px-3 py-10 text-center"
      : "card mx-auto max-w-lg px-10 py-12 text-center"}
    >
      {icon ? <div className="mb-4 flex justify-center text-[var(--fg-muted)]">{icon}</div> : null}
      <h2 className={compact ? "text-base font-medium" : "text-xl font-semibold"}>{title}</h2>
      {description ? <p className="mt-2 text-sm leading-relaxed text-[var(--fg-muted)]">{description}</p> : null}
      {actions ? <div className="mt-6 flex justify-center gap-3">{actions}</div> : null}
    </div>
  );
}
