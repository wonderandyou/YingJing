import { apiBaseUrl } from "@/api/config";
import { ApiError } from "@/api/errors";
import { requestJson } from "@/api/http";
import type {
  Asset,
  Capability,
  ChatResult,
  ComfyStatus,
  HealthInfo,
  InstalledModel,
  Job,
  JobEventHandlers,
  JobFinishedEvent,
  JobNodeDoneEvent,
  JobProgressEvent,
  ModelGroup,
  ModelProgress,
  ObjectInfo,
  WorkflowGraph,
  WorkflowListItem,
  WorkflowRecord,
  WorkflowUi,
} from "@/types";

export async function getHealth(): Promise<HealthInfo> {
  return requestJson<HealthInfo>("/health");
}
export async function getComfyStatus(): Promise<ComfyStatus> {
  return requestJson<ComfyStatus>("/comfy/status");
}
export async function startComfy(): Promise<{ ok: boolean; task_id: string }> {
  return requestJson<{ ok: boolean; task_id: string }>("/comfy/start", { method: "POST" });
}
export async function stopComfy(): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/comfy/stop", { method: "POST" });
}
export async function getObjectInfo(): Promise<ObjectInfo> {
  return requestJson<ObjectInfo>("/comfy/object_info");
}
export async function getModelCatalog(): Promise<{ groups: ModelGroup[] }> {
  return requestJson<{ groups: ModelGroup[] }>("/models/catalog");
}
export async function getInstalledModels(): Promise<{ installed: InstalledModel[] }> {
  return requestJson<{ installed: InstalledModel[] }>("/models/installed");
}
export async function downloadModel(id: string, priority?: number): Promise<{ task_id: string }> {
  return requestJson<{ task_id: string }>("/models/download", {
    method: "POST",
    body: JSON.stringify({ id, ...(priority !== undefined ? { priority } : {}) }),
  });
}
export async function pauseModel(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/models/pause", { method: "POST", body: JSON.stringify({ id }) });
}
export async function resumeModel(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/models/resume", { method: "POST", body: JSON.stringify({ id }) });
}
export async function verifyModel(id: string): Promise<{ ok: boolean; sha256_match: boolean }> {
  return requestJson<{ ok: boolean; sha256_match: boolean }>("/models/verify", { method: "POST", body: JSON.stringify({ id }) });
}
export async function deleteModel(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/models/${encodeURIComponent(id)}`, { method: "DELETE" });
}
export async function getModelProgress(taskId: string): Promise<ModelProgress> {
  return requestJson<ModelProgress>(`/models/progress/${encodeURIComponent(taskId)}`);
}
export async function listAssets(): Promise<{ items: Asset[] }> {
  return requestJson<{ items: Asset[] }>("/assets");
}
export async function uploadAsset(file: File, onProgress?: (percent: number) => void): Promise<Asset> {
  const form = new FormData();
  form.append("file", file);
  return await new Promise<Asset>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiBaseUrl()}/assets/upload`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onerror = () => reject(new ApiError("上传失败", "XMLHttpRequest network error"));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText) as Asset); }
        catch (error) { reject(new ApiError("上传响应解析失败", String(error))); }
      } else {
        reject(new ApiError(`上传失败 HTTP ${xhr.status}`, xhr.responseText));
      }
    };
    xhr.send(form);
  });
}
export async function deleteAsset(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/assets/${encodeURIComponent(id)}`, { method: "DELETE" });
}
export async function createWorkflow(body: WorkflowRecord): Promise<{ id: string }> {
  return requestJson<{ id: string }>("/workflows", {
    method: "POST",
    body: JSON.stringify({ name: body.name, workflow: body.workflow, ui: body.ui }),
  });
}
export async function listWorkflows(): Promise<{ items: WorkflowListItem[] }> {
  return requestJson<{ items: WorkflowListItem[] }>("/workflows");
}
export async function getWorkflow(id: string): Promise<WorkflowRecord> {
  return requestJson<WorkflowRecord>(`/workflows/${encodeURIComponent(id)}`);
}
export async function updateWorkflow(id: string, body: Partial<WorkflowRecord>): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/workflows/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify({ name: body.name, workflow: body.workflow, ui: body.ui }),
  });
}
export async function deleteWorkflow(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/workflows/${encodeURIComponent(id)}`, { method: "DELETE" });
}
export async function createJob(body: {
  workflow_id?: string;
  workflow: WorkflowGraph;
  ui?: WorkflowUi;
  run_mode: "all" | "selected";
  selected?: string[];
}): Promise<{ job_id: string }> {
  return requestJson<{ job_id: string }>("/jobs", { method: "POST", body: JSON.stringify(body) });
}
export async function listJobs(): Promise<{ items: Job[] }> {
  return requestJson<{ items: Job[] }>("/jobs");
}
export async function getJob(id: string): Promise<Job> {
  return requestJson<Job>(`/jobs/${encodeURIComponent(id)}`);
}
export async function cancelJob(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/jobs/${encodeURIComponent(id)}/cancel`, { method: "POST" });
}
export async function getJobLog(id: string): Promise<{ lines: string[] }> {
  return requestJson<{ lines: string[] }>(`/jobs/${encodeURIComponent(id)}/log`);
}
export function subscribeJobEvents(jobId: string, handlers: JobEventHandlers): () => void {
  const source = new EventSource(`${apiBaseUrl()}/jobs/${encodeURIComponent(jobId)}/events`);
  const onProgress = (event: MessageEvent<string>) => {
    try { handlers.onProgress?.(JSON.parse(event.data) as JobProgressEvent); }
    catch (error) { handlers.onError?.(error instanceof Error ? error : new Error(String(error))); }
  };
  const onNodeDone = (event: MessageEvent<string>) => {
    try { handlers.onNodeDone?.(JSON.parse(event.data) as JobNodeDoneEvent); }
    catch (error) { handlers.onError?.(error instanceof Error ? error : new Error(String(error))); }
  };
  const onFinished = (event: MessageEvent<string>) => {
    try { handlers.onFinished?.(JSON.parse(event.data) as JobFinishedEvent); }
    catch (error) { handlers.onError?.(error instanceof Error ? error : new Error(String(error))); }
  };
  source.addEventListener("progress", onProgress as EventListener);
  source.addEventListener("node_done", onNodeDone as EventListener);
  source.addEventListener("finished", onFinished as EventListener);
  source.onerror = () => handlers.onError?.(new ApiError("SSE 连接中断", `EventSource error for job ${jobId}`));
  return () => {
    source.removeEventListener("progress", onProgress as EventListener);
    source.removeEventListener("node_done", onNodeDone as EventListener);
    source.removeEventListener("finished", onFinished as EventListener);
    source.close();
  };
}

export type ChatBody = { message: string; asset_id?: string; auto_run?: boolean };

export async function getCapability(): Promise<Capability> {
  return requestJson<Capability>("/capability");
}
export async function postChat(body: ChatBody): Promise<ChatResult> {
  return requestJson<ChatResult>("/chat", { method: "POST", body: JSON.stringify(body) }, 60000);
}


export async function retryJob(id: string): Promise<{ job_id: string }> {
  return requestJson<{ job_id: string }>(`/jobs/${encodeURIComponent(id)}/retry`, { method: "POST" });
}

export async function revealPath(path: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/reveal?path=${encodeURIComponent(path)}`);
}
