import { Copy } from "lucide-react";
import { useToastStore } from "@/store/toastStore";
export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    <div className="pointer-events-none fixed right-5 top-20 z-[70] flex w-[360px] flex-col gap-2">
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto card p-3 anim-toast">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="font-medium">{toast.title}</div>
              {toast.message ? <div className="mt-1 text-sm text-[var(--fg-muted)] whitespace-pre-wrap">{toast.message}</div> : null}
            </div>
            <button className="win-btn h-7 w-7" onClick={() => dismiss(toast.id)}>×</button>
          </div>
          {toast.raw ? (
            <button className="btn btn-ghost mt-2 h-8 px-2 text-xs" onClick={() => void navigator.clipboard.writeText(toast.raw ?? toast.message)}>
              <Copy size={12} /> 复制错误原文
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
