import { useEffect, useState, type ReactNode } from "react";
import { getHealth, setApiPort } from "@/api";
import { Button } from "@/components/Button";
import { PageHeader } from "@/components/PageHeader";
import { useAppStore } from "@/store/appStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useToastStore } from "@/store/toastStore";

export function SettingsPage() {
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const env = useAppStore((s) => s.env);
  const [version, setVersion] = useState("0.2.0");
  const [logDir, setLogDir] = useState("");
  useEffect(() => {
    // 桌面桥不保证每个方法都存在（窗口层只实现了 minimize/close/move 时，
    // 直接 getVersion() 会 TypeError 把整个页面打白）。这里逐个判存在再调。
    const bridge = window.yingjingDesktop;
    const run = <T,>(fn: (() => Promise<T>) | undefined, apply: (v: T) => void) => {
      if (typeof fn !== "function") return;
      try {
        fn().then(apply).catch(() => undefined);
      } catch {
        /* 桥方法实现异常，忽略 */
      }
    };
    run(bridge?.getVersion, setVersion);
    run(bridge?.getLogDir, setLogDir);
  }, []);

  const pickDir = async (key: "modelsDir" | "outputDir" | "tempDir") => {
    const bridge = window.yingjingDesktop;
    if (typeof bridge?.selectDirectory !== "function") {
      useToastStore.getState().info("浏览器预览模式", "请手动填写路径");
      return;
    }
    try {
      const path = await bridge.selectDirectory();
      if (path) update({ [key]: path });
    } catch (error) {
      useToastStore.getState().error("选择目录失败", error);
    }
  };
  const openDir = async (path: string, key?: "modelsDir" | "outputDir" | "tempDir") => {
    // 留空表示「用默认位置」，按后端真实目录打开，别拿空串去调
    const target =
      path ||
      (key === "outputDir"
        ? "%LOCALAPPDATA%\\YingJing\\output"
        : key === "tempDir"
          ? "%LOCALAPPDATA%\\YingJing\\temp"
          : "%LOCALAPPDATA%\\YingJing\\models");
    const bridge = window.yingjingDesktop;
    if (typeof bridge?.openPath === "function") {
      try {
        const result = await bridge.openPath(target);
        if (!result?.ok) useToastStore.getState().error("无法打开文件夹", result?.error);
      } catch (error) {
        useToastStore.getState().error("无法打开文件夹", error);
      }
      return;
    }
    useToastStore.getState().info("浏览器预览模式", target);
  };
  const testConnection = async () => {
    try {
      setApiPort(settings.apiPort);
      const health = await getHealth();
      useToastStore.getState().success("连接成功", `版本 ${health.version}，已运行 ${health.uptime_sec}s`);
    } catch (error) {
      useToastStore.getState().error("连接失败", error);
    }
  };

  return (
    <div className="anim-page flex h-full min-h-0 flex-col overflow-auto scroll-thin">
      <PageHeader title="设置" description="连接、路径与外观" />
      <div className="max-w-3xl space-y-5 pb-10">
      <Section title="ComfyUI 连接">
        <Row label="地址"><input className="input" value={settings.comfyHost} onChange={(e) => update({ comfyHost: e.target.value })} /></Row>
        <Row label="端口"><input className="input mono" type="number" value={settings.comfyPort} onChange={(e) => update({ comfyPort: Number(e.target.value) })} /></Row>
        <Row label="后端 API 端口"><input className="input mono" type="number" value={settings.apiPort} onChange={(e) => { const port = Number(e.target.value); update({ apiPort: port }); setApiPort(port); }} /></Row>
        <Row label="数据源">
          <select className="input" value={settings.apiMode} onChange={(e) => update({ apiMode: e.target.value as "mock" | "live" })}>
            <option value="mock">模拟数据（无后端也可预览）</option>
            <option value="live">真实后端 http://127.0.0.1:{settings.apiPort}/api</option>
          </select>
        </Row>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button onClick={() => void testConnection()}>测试连接</Button>
          {env.comfy.running
            ? <Button onClick={() => void useAppStore.getState().stopComfy()}>停止 ComfyUI</Button>
            : <Button variant="primary" onClick={() => void useAppStore.getState().startComfy()}>启动 ComfyUI</Button>}
        </div>
        <label className="flex items-center gap-2 pt-2 text-sm">
          <input type="checkbox" checked={settings.autoStartComfy} onChange={(e) => update({ autoStartComfy: e.target.checked })} />
          启动软件时自动启动 ComfyUI
        </label>
      </Section>
      <Section title="路径">
        {(["modelsDir", "outputDir", "tempDir"] as const).map((key) => (
          <Row key={key} label={key === "modelsDir" ? "模型根目录" : key === "outputDir" ? "输出目录" : "临时目录"}>
            <div className="flex gap-2">
              <input
                className="input mono min-w-0 flex-1"
                value={settings[key]}
                placeholder={
                  key === "modelsDir"
                    ? "默认：%LOCALAPPDATA%\\YingJing\\models（留空即用默认）"
                    : key === "outputDir"
                      ? "默认：%LOCALAPPDATA%\\YingJing\\output（留空即用默认）"
                      : "默认：%LOCALAPPDATA%\\YingJing\\temp（留空即用默认）"
                }
                onChange={(e) => update({ [key]: e.target.value })}
              />
              <Button className="shrink-0 whitespace-nowrap px-3" onClick={() => void pickDir(key)} title="选择文件夹">浏览</Button>
              <Button className="shrink-0 whitespace-nowrap px-3" onClick={() => void openDir(settings[key], key)} title="在文件管理器中打开此目录">打开</Button>
            </div>
          </Row>
        ))}
      </Section>
      <Section title="性能">
        <Row label="并发下载数"><input className="input" type="number" min={1} max={6} value={settings.concurrentDownloads} onChange={(e) => update({ concurrentDownloads: Number(e.target.value) })} /></Row>
        <Row label="显存预留（GB）"><input className="input" type="number" min={0} max={16} step={0.5} value={settings.vramHeadroom} onChange={(e) => update({ vramHeadroom: Number(e.target.value) })} /></Row>
        <Row label="同时任务数"><input className="input" type="number" min={1} max={4} value={settings.maxConcurrentJobs} onChange={(e) => update({ maxConcurrentJobs: Number(e.target.value) })} /></Row>
      </Section>
      <Section title="外观">
        <Row label="主题">
          <select className="input" value={settings.theme} onChange={(e) => update({ theme: e.target.value as "cool" | "warm" })}>
            <option value="cool">浅色 · 冷白</option>
            <option value="warm">浅色 · 暖白</option>
          </select>
        </Row>
        <Row label="语言">
          <select className="input" value={settings.language} onChange={(e) => update({ language: e.target.value as "zh" | "en" })}>
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </Row>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={settings.reduceMotion} onChange={(e) => update({ reduceMotion: e.target.checked })} />
          减少动画
        </label>
        <p className="text-sm text-[var(--fg-muted)]">同时会响应系统的「减少动态效果」。切到后台时循环动画会暂停。</p>
      </Section>
      <Section title="关于">
        <Row label="版本"><span className="mono">{version}</span></Row>
        <Row label="日志目录">
          <div className="flex gap-2">
            <input className="input mono min-w-0 flex-1" readOnly value={logDir || "（仅桌面端可用）"} />
            {logDir ? <Button className="shrink-0 whitespace-nowrap px-3" title="在文件管理器中打开日志目录" onClick={() => void openDir(logDir)}>打开</Button> : null}
          </div>
        </Row>
      </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="card space-y-3 p-5"><h2 className="font-medium">{title}</h2>{children}</section>;
}
function Row({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="field-label">{label}</span>{children}</label>;
}
