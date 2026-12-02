import { Clapperboard, FolderKanban, Images, Boxes, ListTodo, Settings, Minus, X, MessageSquare } from "lucide-react";
import { useT } from "@/i18n";
import { useAppStore } from "@/store/appStore";
import type { PageId } from "@/types";

const NAV: { id: PageId; icon: typeof FolderKanban }[] = [
  { id: "projects", icon: FolderKanban },
  { id: "chat", icon: MessageSquare },
  { id: "canvas", icon: Clapperboard },
  { id: "assets", icon: Images },
  { id: "models", icon: Boxes },
  { id: "jobs", icon: ListTodo },
  { id: "settings", icon: Settings },
];

export function TitleBar() {
  const t = useT();
  const page = useAppStore((s) => s.page);
  const setPage = useAppStore((s) => s.setPage);
  // 注意：不能在渲染时把 window.yingjingDesktop 存成局部常量 ——
  // 外壳（Electron/pywebview）可能在这个组件挂载之后才注入 API，
  // 存下来的永远是 undefined。每次点击时现取。
  const callWindow = (fn: "minimize" | "close") => {
    const raw = window as unknown as {
      yingjingDesktop?: Record<string, () => void>;
      pywebview?: { api?: Record<string, () => void> };
    };
    const api = raw.yingjingDesktop ?? raw.pywebview?.api;
    api?.[fn]?.();
  };
  return (
    <header className="titlebar">
      <div className="flex items-center gap-3 pr-4">
        <LogoMark />
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-wide">{t.appName}</div>
          <div className="text-[11px] text-[var(--fg-muted)]">{t.appNameEn}</div>
        </div>
      </div>
      <nav className="no-drag absolute left-1/2 flex -translate-x-1/2 items-center gap-1">
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          return (
            <button key={item.id} className={`nav-item ${active ? "active" : ""}`} onClick={() => setPage(item.id)}>
              <Icon size={16} strokeWidth={active ? 2.3 : 1.9} />
              <span>{t.nav[item.id]}</span>
            </button>
          );
        })}
      </nav>
      <div className="no-drag ml-auto flex items-center">
        <button className="win-btn" title="最小化" onClick={() => callWindow("minimize")}><Minus size={16} /></button>
        <button className="win-btn close" title="关闭" onClick={() => callWindow("close")}><X size={16} /></button>
      </div>
    </header>
  );
}

function LogoMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="1" y="1" width="26" height="26" rx="7" fill="var(--accent-soft)" stroke="var(--accent)" />
      <rect x="7" y="9" width="14" height="10" rx="2" fill="none" stroke="var(--accent)" strokeWidth="1.6" />
      <path d="M12 11.4v5.2L16.8 14 12 11.4Z" fill="var(--accent)" />
    </svg>
  );
}
