const DEFAULT_PORT = 17890;

let apiPort = DEFAULT_PORT;

export function getDefaultApiPort(): number {
  const env = Number(import.meta.env.VITE_API_PORT ?? "");
  return Number.isFinite(env) && env > 0 ? env : DEFAULT_PORT;
}

export function setApiPort(port: number): void {
  apiPort = port;
}

export function getApiPort(): number {
  return apiPort;
}

export function apiBaseUrl(): string {
  return `http://127.0.0.1:${getApiPort()}/api`;
}

/** 把后端输出目录里的绝对路径变成可播放的 URL */
export function fileUrl(path: string): string {
  return `${apiBaseUrl()}/file?path=${encodeURIComponent(path)}`;
}
