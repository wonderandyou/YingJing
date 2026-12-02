export const TYPE_COLORS: Record<string, string> = {
  IMAGE: "#0f9d8e",
  VIDEO: "#7c3aed",
  AUDIO: "#c2410c",
  MEDIA: "#0284c7",
  STRING: "#b45309",
  MODEL: "#2155d4",
  CLIP: "#15803d",
  VAE: "#be185d",
  CONDITIONING: "#4338ca",
  LATENT: "#6d28d9",
  UPSCALE_MODEL: "#0f766e",
  INTERP_MODEL: "#0369a1",
  SAMPLER: "#334155",
  SIGMAS: "#475569",
  NOISE: "#64748b",
  GUIDER: "#1d4ed8",
  MASK: "#57534e",
  INT: "#57534e",
  FLOAT: "#57534e",
  BOOLEAN: "#57534e",
  "*": "#98a2b3",
};

const PROMPT_KEYS = new Set(["prompt", "text", "positive", "negative", "conditioning"]);

export function isPromptLikeInput(name: string, type: string): boolean {
  return type === "STRING" || PROMPT_KEYS.has(name.toLowerCase());
}

export function typesCompatible(from: string, to: string, targetName?: string): boolean {
  if (from === "*" || to === "*") return true;
  if (from === to) return true;
  if (from === "MEDIA" && (to === "IMAGE" || to === "VIDEO" || to === "MEDIA")) return true;
  if (to === "MEDIA" && (from === "IMAGE" || from === "VIDEO" || from === "MEDIA")) return true;
  if (from === "STRING" && targetName && isPromptLikeInput(targetName, to)) return true;
  if (from === "STRING" && to === "STRING") return true;
  return false;
}

export function isLinkValue(value: unknown): value is [string, number] {
  return Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && typeof value[1] === "number";
}

export function isLinkArray(value: unknown): value is [string, number][] {
  return Array.isArray(value) && value.length > 0 && isLinkValue(value[0]);
}
