import { contextBridge, ipcRenderer } from "electron";

export type DiskInfo = { free_bytes: number; total_bytes: number };

export type YingJingDesktop = {
  minimize: () => void;
  close: () => void;
  openPath: (target: string) => Promise<{ ok: boolean; error?: string }>;
  showItemInFolder: (target: string) => Promise<{ ok: boolean; error?: string }>;
  selectFile: (filters?: { name: string; extensions: string[] }[]) => Promise<string | null>;
  selectDirectory: () => Promise<string | null>;
  getDiskInfo: (target?: string) => Promise<DiskInfo>;
  getVersion: () => Promise<string>;
  getLogDir: () => Promise<string>;
  getUserDataDir: () => Promise<string>;
  onCloseAttempt: (handler: () => void) => () => void;
  confirmClose: (allow: boolean) => void;
  platform: NodeJS.Platform;
};

const api: YingJingDesktop = {
  minimize: () => ipcRenderer.send("window:minimize"),
  close: () => ipcRenderer.send("window:close"),
  openPath: (target) => ipcRenderer.invoke("shell:openPath", target),
  showItemInFolder: (target) => ipcRenderer.invoke("shell:showItemInFolder", target),
  selectFile: (filters) => ipcRenderer.invoke("dialog:selectFile", filters ?? []),
  selectDirectory: () => ipcRenderer.invoke("dialog:selectDirectory"),
  getDiskInfo: (target) => ipcRenderer.invoke("os:disk", target),
  getVersion: () => ipcRenderer.invoke("app:version"),
  getLogDir: () => ipcRenderer.invoke("app:logDir"),
  getUserDataDir: () => ipcRenderer.invoke("app:userData"),
  onCloseAttempt: (handler) => {
    const listener = () => handler();
    ipcRenderer.on("window:close-attempt", listener);
    return () => ipcRenderer.removeListener("window:close-attempt", listener);
  },
  confirmClose: (allow) => ipcRenderer.send("window:confirm-close", allow),
  platform: process.platform,
};

contextBridge.exposeInMainWorld("yingjingDesktop", api);
