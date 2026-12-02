import type { ReactNode } from "react";
export function Modal({ open, title, children, onClose, footer }: { open: boolean; title: string; children: ReactNode; onClose: () => void; footer?: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center">
      <button className="absolute inset-0 bg-black/25 anim-page" aria-label="关闭" onClick={onClose} />
      <div className="card relative z-10 w-[min(520px,92vw)] p-6 anim-modal">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button className="win-btn" onClick={onClose}>×</button>
        </div>
        <div>{children}</div>
        {footer ? <div className="mt-6 flex justify-end gap-2">{footer}</div> : null}
      </div>
    </div>
  );
}
