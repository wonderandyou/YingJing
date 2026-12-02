import { useEffect, useState, type ReactElement } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ErrorPage } from "@/components/ErrorPage";
import { StatusBanner } from "@/components/StatusBanner";
import { TitleBar } from "@/components/TitleBar";
import { ToastHost } from "@/components/ToastHost";
import { AssetsPage } from "@/pages/AssetsPage";
import { CanvasPage } from "@/pages/CanvasPage";
import { ChatPage } from "@/pages/ChatPage";
import { JobsPage } from "@/pages/JobsPage";
import { ModelsPage } from "@/pages/ModelsPage";
import { ProjectsPage } from "@/pages/ProjectsPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { useAppStore } from "@/store/appStore";
import { useCanvasStore } from "@/store/canvasStore";
import { useJobsStore } from "@/store/jobsStore";
import { useModelsStore } from "@/store/modelsStore";
import { useProjectStore } from "@/store/projectStore";
import { useRegistryStore } from "@/store/registryStore";
import { useSettingsStore } from "@/store/settingsStore";
import type { Job, PageId } from "@/types";

let didBoot = false;

const PAGES: Record<PageId, () => ReactElement> = {
  projects: ProjectsPage,
  chat: ChatPage,
  canvas: CanvasPage,
  assets: AssetsPage,
  models: ModelsPage,
  jobs: JobsPage,
  settings: SettingsPage,
};

export function App() {
  const page = useAppStore((s) => s.page);
  const fatal = useAppStore((s) => s.backendFatal);
  const [closeAsk, setCloseAsk] = useState<number | null>(null);
  const Page = PAGES[page];

  useEffect(() => {
    if (didBoot) return;
    didBoot = true;
    const settings = useSettingsStore.getState().settings;
    document.documentElement.dataset.theme = settings.theme;
    void useAppStore.getState().refreshEnv();
    void useModelsStore.getState().load();
    void useJobsStore.getState().load();
    void useRegistryStore.getState().load();
    const timer = window.setInterval(() => void useAppStore.getState().refreshEnv(), 5000);
    if (settings.autoStartComfy && settings.apiMode === "mock") {
      window.setTimeout(() => void useAppStore.getState().startComfy(), 400);
    }
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onNew = () => {
      void (async () => {
        const name = `未命名项目 ${useProjectStore.getState().items.length + 1}`;
        const id = await useProjectStore.getState().create(name);
        useCanvasStore.getState().newBlank(id, name);
        useAppStore.getState().setPage("canvas");
      })();
    };
    const onRetry = (event: Event) => {
      const job = (event as CustomEvent<Job>).detail;
      if (job.workflow_id) {
        void useCanvasStore.getState().openWorkflow(job.workflow_id).then(() => {
          useAppStore.getState().setPage("canvas");
          void useCanvasStore.getState().run("all");
        });
      }
    };
    window.addEventListener("yingjing:new-project", onNew);
    window.addEventListener("yingjing:retry-job", onRetry);
    return () => {
      window.removeEventListener("yingjing:new-project", onNew);
      window.removeEventListener("yingjing:retry-job", onRetry);
    };
  }, []);

  useEffect(() => {
    const onVis = () => document.documentElement.classList.toggle("paused-animations", document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    // 桌面桥的方法不一定存在，逐个判类型再调，避免 undefined() 抛错
    const bridge = window.yingjingDesktop;
    if (typeof bridge?.onCloseAttempt !== "function") return;
    return bridge.onCloseAttempt(() => {
      const count = useJobsStore.getState().items.filter((j) => j.state === "running" || j.state === "queued").length;
      if (count > 0) setCloseAsk(count);
      else if (typeof bridge?.confirmClose === "function") bridge.confirmClose(true);
    });
  }, []);

  useEffect(() => {
    window.yingjingDebug = {
      setPage: (next) => useAppStore.getState().setPage(next),
      async seedDemo() {
        const id = await useProjectStore.getState().create("麦田少女微动");
        const canvas = useCanvasStore.getState();
        canvas.newBlank(id, "麦田少女微动");
        const a = canvas.addNode("YJ_ImageInput", { x: 80, y: 200 });
        const b = canvas.addNode("MiniMaxH3ImageToVideo", { x: 400, y: 180 });
        const c = canvas.addNode("YJ_ExportVideo", { x: 760, y: 200 });
        if (a) canvas.updateInput(a, "path", "assets/wheat-girl.png");
        if (b) {
          canvas.updateInput(b, "prompt", "微风轻拂，发丝缓缓飘动，阳光从麦田间洒下");
          canvas.updateInput(b, "width", 832);
          canvas.updateInput(b, "height", 832);
          canvas.updateInput(b, "length", 124);
        }
        if (a && b) canvas.connect(a, 0, b, "first_frame");
        if (b && c) canvas.connect(b, 0, c, "video");
        useAppStore.getState().setPage("canvas");
      },
      async seedJourneyC() {
        await window.yingjingDebug?.seedDemo();
        const canvas = useCanvasStore.getState();
        const ids = Object.keys(canvas.workflow);
        const h3 = ids.find((id) => canvas.workflow[id].class_type === "MiniMaxH3ImageToVideo");
        const exp = ids.find((id) => canvas.workflow[id].class_type === "YJ_ExportVideo");
        const interp = canvas.addNode("YJ_InterpolateFast", { x: 400, y: 420 });
        if (h3 && interp) canvas.connect(h3, 0, interp, "media");
        if (interp && exp) {
          canvas.disconnect(exp, "video");
          canvas.connect(interp, 0, exp, "video");
        }
        const split = canvas.addNode("GetVideoComponents", { x: 80, y: 420 });
        if (h3 && split) canvas.connect(h3, 0, split, "video");
        useAppStore.getState().setPage("canvas");
      },
    };
  }, []);

  return (
    <div className="app-shell">
      <TitleBar />
      <StatusBanner />
      <main className="app-main">
        {/* 页面级错误边界：某个页面渲染抛错时只换掉这一页，不至于整个窗口白屏 */}
        {fatal ? <ErrorPage /> : (
          <ErrorBoundary name={page}>
            <Page />
          </ErrorBoundary>
        )}
      </main>
      <ToastHost />
      <ConfirmDialog
        open={closeAsk !== null}
        title="还有任务在运行"
        message={`有 ${closeAsk ?? 0} 个任务在跑，确定退出？`}
        danger
        confirmText="退出"
        onCancel={() => setCloseAsk(null)}
        onConfirm={() => { setCloseAsk(null); window.yingjingDesktop?.confirmClose(true); }}
      />
    </div>
  );
}
