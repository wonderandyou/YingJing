import { ApiError } from "@/api/errors";
import * as live from "@/api/live";
import { mockBackend } from "@/mock/server";
import { useSettingsStore } from "@/store/settingsStore";
import type {
  Asset,
  Capability,
  ChatResult,
  ComfyStatus,
  HealthInfo,
  InstalledModel,
  Job,
  JobEventHandlers,
  ModelGroup,
  ModelProgress,
  ObjectInfo,
  WorkflowGraph,
  WorkflowListItem,
  WorkflowRecord,
  WorkflowUi,
} from "@/types";

function useMock(): boolean {
  return useSettingsStore.getState().settings.apiMode === "mock";
}

export async function getHealth(): Promise<HealthInfo> {
  return useMock() ? mockBackend.health() : live.getHealth();
}
export async function getComfyStatus(): Promise<ComfyStatus> {
  return useMock() ? mockBackend.comfyStatus() : live.getComfyStatus();
}
export async function startComfy(): Promise<{ ok: boolean; task_id: string }> {
  return useMock() ? mockBackend.startComfy() : live.startComfy();
}
export async function stopComfy(): Promise<{ ok: boolean }> {
  return useMock() ? mockBackend.stopComfy() : live.stopComfy();
}
export async function getObjectInfo(): Promise<ObjectInfo> {
  return useMock() ? mockBackend.objectInfo() : live.getObjectInfo();
}
export async function getModelCatalog(): Promise<{ groups: ModelGroup[] }> {
  return useMock() ? mockBackend.catalog() : live.getModelCatalog();
}
export async function getInstalledModels(): Promise<{ installed: InstalledModel[] }> {
  return useMock() ? mockBackend.installed() : live.getInstalledModels();
}
export async function downloadModel(id: string, priority?: number): Promise<{ task_id: string }> {
  return useMock() ? mockBackend.startDownload(id) : live.downloadModel(id, priority);
}
export async function pauseModel(id: string): Promise<{ ok: boolean }> {
  return useMock() ? mockBackend.pause(id) : live.pauseModel(id);
}
export async function resumeModel(id: string): Promise<{ ok: boolean }> {
  return useMock() ? mockBackend.resume(id) : live.resumeModel(id);
}
export async function verifyModel(id: string): Promise<{ ok: boolean; sha256_match: boolean }> {
  return useMock() ? mockBackend.verify(id) : live.verifyModel(id);
}
export async function deleteModel(id: string): Promise<{ ok: boolean }> {
  return useMock() ? mockBackend.remove(id) : live.deleteModel(id);
}
export async function getModelProgress(taskId: string): Promise<ModelProgress> {
  return useMock() ? mockBackend.progress(taskId) : live.getModelProgress(taskId);
}
export async function listAssets(): Promise<{ items: Asset[] }> {
  return useMock() ? mockBackend.listAssets() : live.listAssets();
}
export async function uploadAsset(file: File, onProgress?: (percent: number) => void): Promise<Asset> {
  return useMock() ? mockBackend.upload(file, onProgress) : live.uploadAsset(file, onProgress);
}
export async function deleteAsset(id: string): Promise<{ ok: boolean }> {
  return useMock() ? mockBackend.deleteAsset(id) : live.deleteAsset(id);
}
export async function createWorkflow(body: WorkflowRecord): Promise<{ id: string }> {
  return useMock() ? mockBackend.createWorkflow(body) : live.createWorkflow(body);
}
export async function listWorkflows(): Promise<{ items: WorkflowListItem[] }> {
  return useMock() ? mockBackend.listWorkflows() : live.listWorkflows();
}
export async function getWorkflow(id: string): Promise<WorkflowRecord> {
  return useMock() ? mockBackend.getWorkflow(id) : live.getWorkflow(id);
}
export async function updateWorkflow(id: string, body: Partial<WorkflowRecord>): Promise<{ ok: boolean }> {
  return useMock() ? mockBackend.updateWorkflow(id, body) : live.updateWorkflow(id, body);
}
export async function deleteWorkflow(id: string): Promise<{ ok: boolean }> {
  return useMock() ? mockBackend.deleteWorkflow(id) : live.deleteWorkflow(id);
}
export async function createJob(body: {
  workflow_id?: string;
  workflow: WorkflowGraph;
  ui?: WorkflowUi;
  run_mode: "all" | "selected";
  selected?: string[];
}): Promise<{ job_id: string }> {
  return useMock() ? mockBackend.createJob(body) : live.createJob(body);
}
export async function listJobs(): Promise<{ items: Job[] }> {
  return useMock() ? mockBackend.listJobs() : live.listJobs();
}
export async function getJob(id: string): Promise<Job> {
  return useMock() ? mockBackend.getJob(id) : live.getJob(id);
}
export async function cancelJob(id: string): Promise<{ ok: boolean }> {
  return useMock() ? mockBackend.cancelJob(id) : live.cancelJob(id);
}
export async function getJobLog(id: string): Promise<{ lines: string[] }> {
  return useMock() ? mockBackend.getLog(id) : live.getJobLog(id);
}
export function subscribeJobEvents(jobId: string, handlers: JobEventHandlers): () => void {
  return useMock() ? mockBackend.subscribe(jobId, handlers) : live.subscribeJobEvents(jobId, handlers);
}

export { ApiError } from "@/api/errors";
export { toErrorMessage } from "@/api/errors";
export { apiBaseUrl, setApiPort, getDefaultApiPort } from "@/api/config";

const MOCK_CAPABILITY: Capability = {
  gpu: { name: "模拟显卡", vram_total_mb: 8192, vram_used_mb: 0, detected: true },
  ram: { total_mb: 16384, available_mb: 8192 },
  tier: { id: "basic", name: "标准", width: 832, height: 832, frames: 124, seconds: 5.17, upscale: 2, note: "模拟数据" },
  limit: { id: "plus", name: "进阶", width: 960, height: 960, frames: 124, seconds: 5.17, upscale: 2, note: "模拟数据", aggressive: true },
  max_upscale: 2,
  presets: [
    { width: 832, height: 832, label: "832 方图" },
    { width: 480, height: 832, label: "竖屏 9:16" },
    { width: 832, height: 480, label: "横屏 16:9" },
  ],
  frames: [
    { value: 49, seconds: 2.04 },
    { value: 124, seconds: 5.17 },
  ],
  constraints: { width_step: 32, height_step: 32, frames_step: 17, fps: 24 },
};

export async function getCapability(): Promise<Capability> {
  return useMock() ? MOCK_CAPABILITY : live.getCapability();
}

export async function postChat(body: live.ChatBody): Promise<ChatResult> {
  if (useMock()) {
    throw new ApiError("模拟模式下不能对话出片，请到设置里把数据源切到真实后端", "mock-mode", undefined, "INTERNAL");
  }
  return live.postChat(body);
}


export async function retryJob(id: string): Promise<{ job_id: string }> {
  if (useMock()) throw new ApiError("演示模式下不支持重试", "mock");
  return live.retryJob(id);
}

export async function revealPath(path: string): Promise<{ ok: boolean }> {
  if (useMock()) throw new ApiError("演示模式下不支持定位文件", "mock");
  return live.revealPath(path);
}
