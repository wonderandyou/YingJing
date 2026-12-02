# 映惊 YingJing · 前端 v2

本地 AI 视频创作工作站的 Windows 桌面端。Electron + React 18 + TypeScript。节点系统直接采用 ComfyUI 的 prompt 逻辑，契约见仓库外的 `映惊-共享契约.md`。

这是相对 v1 的重写版：浅色主题，禁用毛玻璃，工作流 JSON 为 ComfyUI `prompt` 格式。

## 环境

- Node.js 18+（推荐 20 或 22）
- 包管理器：pnpm 或 npm
- 打包 Windows 安装包需要在 Windows 上运行 electron-builder

## 开发

```bash
pnpm install
pnpm dev          # Vite + Electron
pnpm dev:web      # 仅浏览器预览
pnpm typecheck
```

默认数据源是 **模拟数据**（`src/mock/`）。在「设置」里可改成真实后端：

`http://127.0.0.1:17890/api`

```bash
VITE_USE_MOCK=false VITE_API_PORT=17890 pnpm dev
```

接入真实后端后会请求 `GET /comfy/object_info`，自动生成 ComfyUI 节点定义与属性面板。mock 里也带有一份 `object_info` 示例（含仅动态出现的 `PreviewImage`）。

## 打包

```bash
pnpm build
```

- 渲染进程：`renderer-dist/`
- 主进程：`electron-dist/`
- 安装包：`release/`（NSIS）

Linux 上可先验证：

```bash
pnpm build:renderer
pnpm build:electron
```

## 目录

```
electron/          主进程、预加载
src/api/           契约 API（mock / live 可切换）
src/mock/          无后端时的假数据、SSE 与 object_info
src/nodes/         静态 NodeDef、object_info 转换、自动属性表单
src/pages/         六个页面
src/components/    标题栏、卡片、Toast、虚拟列表
src/store/         Zustand
src/types/         与共享契约对齐的类型
```

工作流保存格式为 `{ workflow, ui }`。提交任务只发送 `workflow`。连线写作 `["源节点ID", 输出槽位序号]`。


## 验收自查（对照设计文档第十节）

- [x] 浅色主题，白/浅灰底，无暗色界面
- [x] 源码中禁止毛玻璃/磨砂/半透明叠加（对该 CSS 滤镜属性全文检索为 0 处）
- [x] 按钮、标签、输入框、导航选中态为圆角矩形，不是满屏胶囊
- [x] 动画只改 transform/opacity，无弹跳、无过大缩放；有「减少动画」并响应 `prefers-reduced-motion`，切后台暂停循环动画
- [x] 自绘标题栏：可拖拽、左侧品牌、中部图标+文字导航、右侧最小化/关闭
- [x] 工作流 JSON 为 ComfyUI prompt：`{ "节点ID": { "class_type", "inputs" } }`，连线 `["源节点ID", 输出槽位序号]`；UI 放顶层 `ui`；提交任务只发 `workflow`
- [x] 多输出槽位可分别连线；类型不匹配时警示色、回弹并提示；MEDIA 兼容 IMAGE/VIDEO，STRING 可连 prompt 类输入
- [x] 静态节点表含契约关键节点，并补齐 2.1 列出的主要 ComfyUI 透传节点；节点库按 category 分组且可搜索
- [x] 动态节点表：`GET /comfy/object_info` 合并进注册表；mock 含 `PreviewImage` 示例
- [x] 属性面板由 `NodeDef.control` 自动渲染
- [x] 六个页面与旅程 A/B/C、第七节边界状态（空项目/缺模型、空补帧分组、类型不匹配连线、缺模型预检、关闭确认等）
- [x] API 按契约第四、五节，默认 mock，可切换真实后端；SSE 任务事件
- [x] 文案简体中文；无登录；无 CDN
- [x] `pnpm typecheck`、`pnpm build:renderer`、`pnpm build:electron` 已在 Linux 跑通；Linux 不打 NSIS
