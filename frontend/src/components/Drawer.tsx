import type { ReactNode } from "react";
export function Drawer({ open, title, children, onClose }: { open: boolean; title: string; children: ReactNode; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="absolute inset-y-0 right-0 z-30 flex">
      <button className="h-full w-10 bg-[var(--bg-2)]" onClick={onClose} aria-label="关闭抽屉" />
      <aside className="flex h-full w-[360px] flex-col border-l border-[var(--line)] bg-[var(--bg-1)] p-4 shadow-[var(--shadow)] anim-drawer">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold">{title}</h3>
          <button className="win-btn" onClick={onClose} title="关闭">×</button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto scroll-thin">{children}</div>
      </aside>
    </div>
  );
}
