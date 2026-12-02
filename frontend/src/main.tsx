import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/App";
import "@/index.css";

const root = document.getElementById("root");
if (!root) throw new Error("找不到根节点 #root");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// 开发期验收入口：?page=canvas&demo=1 直接打开指定页面（仅 DEV 生效，正式构建不生效）
if (import.meta.env.DEV) {
  const params = new URLSearchParams(window.location.search);
  const target = params.get("page");
  if (target) {
    window.setTimeout(() => {
      const dbg = window.yingjingDebug;
      if (!dbg) return;
      dbg.setPage(target as never);
      if (params.get("demo") === "1") {
        window.setTimeout(() => {
          void window.yingjingDebug?.seedDemo();
        }, 300);
      }
    }, 600);
  }
}
