export type ComfyType =
  | "MODEL"
  | "CLIP"
  | "VAE"
  | "CONDITIONING"
  | "LATENT"
  | "IMAGE"
  | "VIDEO"
  | "AUDIO"
  | "MEDIA"
  | "STRING"
  | "INT"
  | "FLOAT"
  | "BOOLEAN"
  | "UPSCALE_MODEL"
  | "INTERP_MODEL"
  | "SAMPLER"
  | "SIGMAS"
  | "NOISE"
  | "GUIDER"
  | "MASK"
  | "*";

export type NodeCategory = "input" | "generate" | "process" | "output";

export type ControlType = "socket" | "number" | "text" | "select" | "boolean" | "file";

export type RuntimeNodeState = "idle" | "running" | "done" | "error";

export type JobState = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export type ModelState = "absent" | "downloading" | "paused" | "installed" | "corrupt" | "verifying";

export type ModelSource = {
  type: "modelscope" | "github";
  repo?: string;
  path?: string;
  url?: string;
};

export type ModelInfo = {
  id: string;
  name: string;
  summary: string;
  size_bytes: number;
  sha256: string;
  source: ModelSource;
  target_dir: string;
  required_by: string[];
  depends_on: string[];
  installed: boolean;
  installed_size?: number;
  state: ModelState;
  license?: string;
};

export type ModelGroup = {
  id: string;
  name: string;
  note: string;
  models: ModelInfo[];
};

export type InstalledModel = {
  id: string;
  path: string;
  size_bytes: number;
  verified: boolean;
};

export type ModelProgress = {
  id: string;
  model_id: string;
  state: ModelState | "finished" | "error";
  bytes_done: number;
  bytes_total: number;
  speed_bps: number;
  eta_sec: number;
  error?: string;
};

export type AssetKind = "image" | "video" | "audio";

export type Asset = {
  id: string;
  path: string;
  kind: AssetKind;
  width?: number;
  height?: number;
  duration?: number;
  sha256: string;
  name?: string;
  size_bytes?: number;
  fps?: number;
  bitrate?: number;
  thumb?: string;
  created_at?: string;
};

export type HealthInfo = { ok: boolean; version: string; uptime_sec: number };

export type ComfyStatus = {
  running: boolean;
  url: string;
  gpu: { name: string; vram_total_mb: number; vram_used_mb: number } | null;
  comfy_version: string | null;
};

export type ApiErrorBody = {
  ok: false;
  error: {
    code: "COMFY_OFFLINE" | "MODEL_MISSING" | "GRAPH_INVALID" | "GPU_OOM" | "DISK_FULL" | "JOB_CANCELLED" | "INTERNAL" | string;
    message: string;
    detail?: string;
    raw?: string;
  };
};

export type LinkValue = [string, number];

export type WorkflowInputs = Record<string, unknown>;

export type WorkflowNode = {
  class_type: string;
  inputs: WorkflowInputs;
};

export type WorkflowGraph = Record<string, WorkflowNode>;

export type NodeUi = {
  pos: [number, number];
  width?: number;
  collapsed?: boolean;
  title?: string;
};

export type WorkflowUi = Record<string, NodeUi>;

export type WorkflowRecord = {
  id?: string;
  name: string;
  workflow: WorkflowGraph;
  ui: WorkflowUi;
};

export type WorkflowListItem = {
  id: string;
  name: string;
  updated_at: string;
  cover?: string;
};

export type JobOutput = {
  node_id: string;
  kind: "video" | "image";
  path: string;
  width?: number;
  height?: number;
  duration?: number;
  fps?: number;
};

export type JobError = {
  message: string;
  node_id?: string;
  raw?: string;
};

export type Job = {
  job_id: string;
  workflow_id?: string;
  state: JobState;
  progress: number;
  stage: string;
  node_states: Record<string, RuntimeNodeState>;
  started_at: string;
  ended_at?: string;
  outputs: JobOutput[];
  error?: JobError;
};

export type JobProgressEvent = {
  job_id: string;
  progress: number;
  stage: string;
  node_states: Record<string, RuntimeNodeState>;
};

export type JobNodeDoneEvent = {
  job_id: string;
  node_id: string;
  output: JobOutput;
};

export type JobFinishedEvent = {
  job_id: string;
  state: JobState;
  outputs: JobOutput[];
  error?: JobError;
};

export type JobEventHandlers = {
  onProgress?: (event: JobProgressEvent) => void;
  onNodeDone?: (event: JobNodeDoneEvent) => void;
  onFinished?: (event: JobFinishedEvent) => void;
  onError?: (error: Error) => void;
};

export type NodeInputDef = {
  name: string;
  type: string;
  required: boolean;
  control: ControlType;
  default?: unknown;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  hint?: string;
  multiple?: boolean;
};

export type NodeOutputDef = {
  type: string;
  name: string;
};

export type NodeDef = {
  class_type: string;
  title: string;
  category: NodeCategory;
  inputs: NodeInputDef[];
  outputs: NodeOutputDef[];
  accent?: string;
  dynamic?: boolean;
};

export type ThemeId = "cool" | "warm";
export type LanguageId = "zh" | "en";
export type ApiMode = "mock" | "live";

export type AppSettings = {
  apiMode: ApiMode;
  apiPort: number;
  comfyHost: string;
  comfyPort: number;
  autoStartComfy: boolean;
  modelsDir: string;
  outputDir: string;
  tempDir: string;
  concurrentDownloads: number;
  vramHeadroom: number;
  maxConcurrentJobs: number;
  theme: ThemeId;
  language: LanguageId;
  reduceMotion: boolean;
};

export type PageId = "projects" | "chat" | "canvas" | "assets" | "models" | "jobs" | "settings";

export type EnvSnapshot = {
  comfy: ComfyStatus;
  health: HealthInfo | null;
  backendOnline: boolean;
  disk_free_bytes: number;
  disk_total_bytes: number;
  installed_model_count: number;
  installed_model_bytes: number;
  running_jobs: number;
  comfyStarting: boolean;
  comfyStartElapsedSec: number;
};

export type ToastKind = "info" | "success" | "error" | "warning";

export type ToastItem = {
  id: string;
  kind: ToastKind;
  title: string;
  message: string;
  raw?: string;
};

export type ObjectInfo = Record<string, ComfyObjectInfo>;

export type ComfyObjectInfo = {
  input?: {
    required?: Record<string, unknown>;
    optional?: Record<string, unknown>;
  };
  output?: string[];
  output_name?: string[];
  name?: string;
  display_name?: string;
  description?: string;
  category?: string;
  output_node?: boolean;
};

export type CapabilityTier = {
  id: string; name: string; width: number; height: number;
  frames: number; seconds: number; upscale: number; note: string;
};

export type Capability = {
  gpu: { name: string; vram_total_mb: number; vram_used_mb: number; detected: boolean };
  ram: { total_mb: number; available_mb: number };
  tier: CapabilityTier;
  limit: CapabilityTier & { aggressive: boolean };
  max_upscale: number;
  presets: { width: number; height: number; label: string }[];
  frames: { value: number; seconds: number }[];
  constraints: Record<string, unknown>;
};

export type ChatParams = {
  width: number; height: number; frames: number; seconds: number;
  upscale: number; interp: number; prompt: string;
};

export type ChatResult = {
  reply: string;
  intents: string[];
  params: ChatParams;
  workflow: WorkflowGraph;
  ui: WorkflowUi;
  job_id: string | null;
  capability: Capability;
};
