import { Button } from "@/components/Button";
import { useAppStore } from "@/store/appStore";
export function ErrorPage() {
  const raw = useAppStore((s) => s.lastErrorRaw);
  const reconnect = useAppStore((s) => s.reconnect);
  return (
    <div className="grid h-full place-items-center p-8">
      <div className="card max-w-lg p-10 text-center anim-pop">
        <h1 className="text-2xl font-semibold">后端服务暂时不可用</h1>
        <p className="mt-3 text-[var(--fg-muted)]">本地 FastAPI 没有响应。确认服务已启动，或在设置里改回模拟数据模式。</p>
        {raw ? <pre className="mono mt-4 max-h-40 overflow-auto rounded-lg bg-[var(--bg-2)] p-3 text-left text-xs text-[var(--danger)]">{raw}</pre> : null}
        <div className="mt-6 flex justify-center gap-3">
          <Button variant="primary" onClick={() => void reconnect()}>重连</Button>
          <Button onClick={() => useAppStore.getState().setPage("settings")}>打开设置 / 日志入口</Button>
        </div>
      </div>
    </div>
  );
}
