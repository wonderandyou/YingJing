import { Button } from "@/components/Button";
import { formatBytes } from "@/lib/format";
import { useAppStore } from "@/store/appStore";

export function StatusBanner() {
  const env = useAppStore((s) => s.env);
  const startComfy = useAppStore((s) => s.startComfy);

  if (env.comfyStarting) {
    return (
      <div className="mx-5 mt-3 rounded-lg border border-[var(--line)] bg-[var(--bg-1)] px-4 py-2 text-sm">
        正在启动 ComfyUI… 已用时 {env.comfyStartElapsedSec} 秒
      </div>
    );
  }
  if (!env.comfy.running) {
    return (
      <div className="mx-5 mt-3 flex items-center justify-between rounded-lg px-4 py-2 text-sm" style={{ background: "var(--warn-soft)", border: "1px solid color-mix(in srgb, var(--warn) 30%, var(--line))" }}>
        <span>ComfyUI 未运行，画布运行将被禁用</span>
        <Button variant="primary" className="h-8" onClick={() => void startComfy()}>启动</Button>
      </div>
    );
  }
  if (env.disk_free_bytes < 12.4 * 1024 ** 3 && env.installed_model_count === 0) {
    return (
      <div className="mx-5 mt-3 rounded-lg px-4 py-2 text-sm" style={{ background: "var(--danger-soft)", border: "1px solid color-mix(in srgb, var(--danger) 30%, var(--line))" }}>
        磁盘剩余不足（当前剩余 {formatBytes(env.disk_free_bytes)}）
      </div>
    );
  }
  return null;
}
