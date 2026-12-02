export function formatBytes(bytes: number, digits = 2): string {
  if (!Number.isFinite(bytes)) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? Math.min(digits, 1) : digits)} ${units[unit]}`;
}

export function formatSpeed(bps: number): string {
  return `${formatBytes(bps)}/s`;
}

export function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  if (h) return `${h}小时${m}分`;
  if (m) return `${m}分${rest}秒`;
  return `${rest}秒`;
}

export function formatDuration(seconds?: number): string {
  if (seconds === undefined || Number.isNaN(seconds)) return "—";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m ? `${m}:${String(s).padStart(2, "0")}` : `${seconds.toFixed(1)}s`;
}

export function formatTime(iso?: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function shortHash(sha?: string): string {
  if (!sha) return "—";
  return sha.slice(0, 12);
}

export function formatDateGroup(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const same = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
  if (same) return "今天";
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function fileNameOf(path?: string, fallback = "未命名"): string {
  if (!path) return fallback;
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] || fallback;
}
