# mock/

没有后端时，前端默认使用这里的内存模拟数据，跑通六个页面、模型下载、任务 SSE，以及 `GET /comfy/object_info` 动态节点表。

- `catalog.ts`：模型目录（补帧分组为空）
- `objectInfo.ts`：ComfyUI object_info 示例，用于演示动态节点生成（含 `PreviewImage`）
- `server.ts`：环境、工作流（`workflow` + `ui`）、素材、下载、任务事件

切换：设置页「数据源」，或 `VITE_USE_MOCK=false`。
