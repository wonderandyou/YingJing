/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USE_MOCK?: string;
  readonly VITE_API_PORT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

type YingJingDesktop = {
  minimize: () => void;
  close: () => void;
  openPath: (target: string) => Promise<{ ok: boolean; error?: string }>;
  showItemInFolder: (target: string) => Promise<{ ok: boolean; error?: string }>;
  selectFile: (filters?: { name: string; extensions: string[] }[]) => Promise<string | null>;
  selectDirectory: () => Promise<string | null>;
  getDiskInfo: (target?: string) => Promise<{ free_bytes: number; total_bytes: number }>;
  getVersion: () => Promise<string>;
  getLogDir: () => Promise<string>;
  getUserDataDir: () => Promise<string>;
  onCloseAttempt: (handler: () => void) => () => void;
  confirmClose: (allow: boolean) => void;
  platform: string;
};

interface Window {
  yingjingDesktop?: YingJingDesktop;
  yingjingDebug?: {
    setPage: (page: import("@/types").PageId) => void;
    seedDemo: () => Promise<void>;
    seedJourneyC: () => Promise<void>;
  };
}
