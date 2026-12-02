import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let mainWindow: BrowserWindow | null = null;
let closingConfirmed = false;
let backend: ChildProcess | null = null;

function log(...parts: unknown[]): void {
  try {
    const dir = app.getPath("userData");
    fs.mkdirSync(dir, { recursive: true });
    const line = `[${new Date().toISOString()}] ${parts.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : String(x))).join(" ")}`;
    fs.appendFileSync(path.join(dir, "yingjing.log"), line + "\n");
  } catch {
    /* 日志失败不能影响启动 */
  }
}

process.on("uncaughtException", (error) => log("uncaughtException", error));
process.on("unhandledRejection", (reason) => log("unhandledRejection", reason));

const BACKEND_PORT = "17890";

function findBackend(): string | null {
  const roots = [process.resourcesPath ?? "", path.join(__dirname, ".."), path.join(__dirname, "..", "..")];
  for (const root of roots) {
    if (!root) continue;
    const candidate = path.join(root, "backend", "yingjing-backend.exe");
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function startBackend(): void {
  if (process.env.YINGJING_NO_BACKEND === "1") return;
  const exe = findBackend();
  if (!exe) return;
  // 后端是 PyInstaller onefile，需要可写的 TEMP 解压；数据目录也放进用户目录，
  // 避免被系统清理工具或权限策略影响。
  const tmpDir = path.join(app.getPath("userData"), "tmp");
  const dataDir = path.join(app.getPath("userData"), "data");
  try {
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });
  } catch {
    /* 目录建不出来就退回到系统默认 */
  }
  try {
    backend = spawn(exe, ["--port", BACKEND_PORT], {
      cwd: path.dirname(exe),
      stdio: "ignore",
      windowsHide: true,
      detached: false,
      env: {
        ...process.env,
        TEMP: tmpDir,
        TMP: tmpDir,
        YJ_DATA: dataDir,
        YJ_OUTPUT: path.join(dataDir, "output"),
        YJ_TEMP: path.join(dataDir, "temp"),
        PYTHONUTF8: "1",
      },
    });
    backend.on("error", () => {
      backend = null;
    });
    backend.on("exit", () => {
      backend = null;
    });
  } catch {
    backend = null;
  }
}

function stopBackend(): void {
  if (!backend) return;
  try {
    backend.kill();
  } catch {
    /* 进程可能已经退出 */
  }
  backend = null;
}

function resolveRendererUrl(): { url?: string; file?: string } {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) return { url: devUrl };
  return { file: path.join(__dirname, "..", "renderer-dist", "index.html") };
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    frame: false,
    transparent: false,
    backgroundColor: "#f4f5f7",
    title: "映惊 YingJing",
    show: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const target = resolveRendererUrl();
  log("loading renderer", JSON.stringify(target));
  if (target.url) void mainWindow.loadURL(target.url).catch((error) => log("loadURL failed", error));
  else if (target.file) void mainWindow.loadFile(target.file).catch((error) => log("loadFile failed", error));

  mainWindow.webContents.on("did-fail-load", (_e, code, desc, url) => log("did-fail-load", code, desc, url));
  mainWindow.webContents.on("render-process-gone", (_e, details) => log("render-process-gone", JSON.stringify(details)));
  mainWindow.webContents.on("console-message", (_e, level, message, line, source) => log("console", level, message, line, source));

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  // 兜底：无论渲染是否成功，5 秒后强制显示窗口
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
  }, 5000);
  mainWindow.on("close", (event) => {
    if (closingConfirmed) return;
    event.preventDefault();
    mainWindow?.webContents.send("window:close-attempt");
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function registerIpc(): void {
  ipcMain.on("window:minimize", () => mainWindow?.minimize());
  ipcMain.on("window:close", () => mainWindow?.close());
  ipcMain.on("window:confirm-close", (_event, allow: boolean) => {
    if (!allow) return;
    closingConfirmed = true;
    mainWindow?.destroy();
  });

  ipcMain.handle("shell:openPath", async (_event, target: string) => {
    try {
      const err = await shell.openPath(target);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle("shell:showItemInFolder", async (_event, target: string) => {
    try {
      shell.showItemInFolder(target);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle("dialog:selectFile", async (_event, filters: { name: string; extensions: string[] }[]) => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openFile"],
      filters: filters.length ? filters : undefined,
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  ipcMain.handle("dialog:selectDirectory", async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  ipcMain.handle("os:disk", async (_event, target?: string) => {
    const probe = target && fs.existsSync(target) ? target : os.homedir();
    const stat = fs.statfsSync(probe);
    return {
      free_bytes: Number(stat.bavail) * Number(stat.bsize),
      total_bytes: Number(stat.blocks) * Number(stat.bsize),
    };
  });

  ipcMain.handle("app:version", () => app.getVersion());
  ipcMain.handle("app:logDir", () => app.getPath("logs"));
  ipcMain.handle("app:userData", () => app.getPath("userData"));
}

app.whenReady().then(() => {
  log("app ready");
  registerIpc();
  startBackend();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  stopBackend();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  stopBackend();
});
