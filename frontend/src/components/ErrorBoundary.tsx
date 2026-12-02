import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * 页面级错误边界：任何一个页面渲染时抛错，只把这个页面换成提示，
 * 不至于整个窗口变成白屏（之前设置页就是这样把壳都带崩的）。
 */
export class ErrorBoundary extends Component<
  { children: ReactNode; name?: string },
  { error: Error | null }
> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    // 留在控制台方便排查，不影响界面
    console.error("[映惊] 页面崩溃", this.props.name ?? "", error, info.componentStack);
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
          <div className="text-lg font-semibold">这个页面出错了</div>
          <div className="max-w-xl break-words rounded-lg border border-[var(--line)] bg-[var(--bg-2)] px-4 py-3 text-xs leading-relaxed text-[var(--fg-muted)]">
            {this.state.error.message}
          </div>
          <button
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm text-white"
            onClick={() => this.setState({ error: null })}
          >
            重试
          </button>
          <div className="text-xs text-[var(--fg-muted)]">其他页面仍可正常使用</div>
        </div>
      );
    }
    return this.props.children;
  }
}
