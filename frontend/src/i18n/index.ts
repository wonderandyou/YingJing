import { useSettingsStore } from "@/store/settingsStore";

const dict = {
  zh: {
    appName: "映惊",
    appNameEn: "YingJing",
    nav: { projects: "项目", chat: "聊天", canvas: "画布", assets: "素材", models: "模型", jobs: "任务", settings: "设置" },
  },
  en: {
    appName: "YingJing",
    appNameEn: "YingJing",
    nav: { projects: "Projects", chat: "Chat", canvas: "Canvas", assets: "Assets", models: "Models", jobs: "Jobs", settings: "Settings" },
  },
} as const;

export function useT() {
  const language = useSettingsStore((s) => s.settings.language);
  return dict[language];
}
