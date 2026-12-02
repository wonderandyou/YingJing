# 映惊 YingJing

本地 AI 视频创作工作站。后端是 FastAPI + SQLite，前端是 React，桌面外壳可选 pywebview。
所有推理都在本机跑（通过 ComfyUI），不上传云端。

## 它是什么

一个把「ComfyUI 那套节点流程」包成桌面软件的壳。你在这边拖节点、写提示词、放素材，
软件在后台把图编译成 ComfyUI 能吃的 prompt，提交、盯进度、收产物。

- **画**：节点式工作流（图生视频 / 首尾帧 / 抽帧补帧 / 超分 / 拼接 / 导出）
- **聊**：一个带自然语言的聊天窗，说「把这张图做成动的」它就自己搭图并跑
- **管**：素材库、模型库、任务队列、产物定位
- **连**：后端自带本地 HTTP 服务（默认 `127.0.0.1:17890`），同时提供网页版

## 功能

| 模块 | 说明 |
|---|---|
| 项目 | 工作流草稿的容器，一个项目一份节点图 |
| 聊天 | 接大模型（DeepSeek 等 OpenAI 兼容接口）理解意图，自动选参数并提交任务；没配模型时退回关键词规则 |
| 画布 | 节点编辑器，支持连线校验、运行全图 / 运行选中节点、实时进度与节点状态 |
| 素材 | 上传图片 / 视频 / 音频，可拖进画布或直接当输入 |
| 模型 | 列出官方模型与安装状态，支持从 HuggingFace / ModelScope 下载并校验 |
| 任务 | 队列、进度、日志、失败重试、产物定位 |
| 设置 | ComfyUI 地址端口、后端端口、路径、并发、主题 |

## 快速开始

### 1. 前置

- Windows 10/11
- **Python 3.12**（后端）
- **ComfyUI**（另装，默认 `127.0.0.1:8188`）
- 可选：**Python 3.11**（仅原生窗口外壳需要，因为 pywebview/pythonnet 只支持到 3.11）

### 2. 装依赖

```bat
cd app
pip install -r requirements.txt
```

### 3. 起后端

```bat
python backend.py --port 17890
```

然后浏览器打开 <http://127.0.0.1:17890/>。

### 4. 起原生窗口（可选）

```bat
python yingjing_window.py
```

需要 Python 3.11 且装了 `pywebview`。窗口是无边框的，标题栏自绘，关窗口会把后端一起关掉。
想保留后端常驻：设环境变量 `YJ_KEEP_BACKEND=1`。

### 5. 配大模型（可选）

在 `app/llm.json` 里填：

```json
{
  "url": "https://api.deepseek.com/chat/completions",
  "key": "你的 key",
  "model": "deepseek-chat",
  "timeout": 20,
  "temperature": 0.3
}
```

也可以用环境变量 `YJ_LLM_URL` / `YJ_LLM_KEY` / `YJ_LLM_MODEL` 覆盖。
不填也能用，聊天窗会退回关键词规则（`engine` 字段会显示 `rules`）。

## 目录

```
app/                 后端与桌面外壳
  backend.py         启动入口
  yingjing/          Python 包
    api.py           HTTP 接口（30 个路由）
    comfy.py         ComfyUI 连接与提交
    jobs.py          任务队列、进度、重试
    agent.py         聊天意图识别
    llm.py           大模型层
    graph.py         节点图校验与规范化
    downloads.py     模型下载与校验
    media.py         图片视频探测
    web/             前端构建产物（已打包，可直接跑）
  yingjing_window.py 桌面窗口（pywebview）
  requirements.txt
  models.catalog.json
frontend/            前端源码
  src/
    pages/           7 个页面
    nodes/           节点定义与属性面板
    store/           Zustand 状态
    api/             接口层（live / mock 双实现）
```

## 模型

**仓库不附带模型权重。** 需要自己下：

| 模型 | 用途 | 大概大小 |
|---|---|---|
| MiniMax-H3 系列 | 图生视频主模型 | 数十 GB |
| ESRGAN x2 / x4 / anime | 超分 | 百 MB 级 |

在软件的「模型」页点下载，会从官方源拉取并校验哈希。也可以用 ComfyUI 自己的模型目录配合
`extra_model_paths.yaml`。

## 前端开发

```bat
cd frontend
pnpm install
pnpm dev        :: http://localhost:5173，需要后端在 17890 跑着
pnpm build      :: 产物在 renderer-dist/，复制到 app/yingjing/web/ 才生效
```

## 配置项（环境变量）

| 变量 | 作用 |
|---|---|
| `YJ_DATA` | 数据目录，默认 `%LOCALAPPDATA%\YingJing` |
| `YJ_OUTPUT` | 产物目录 |
| `YJ_TEMP` | 临时目录 |
| `YJ_KEEP_BACKEND` | `1` = 关窗口不杀后端 |
| `YJ_WINDOW_PYTHON` | 指定窗口外壳用的 pythonw |
| `YJ_BACKEND_PYTHON` | 指定后端用的 pythonw |
| `YJ_LLM_URL` / `YJ_LLM_KEY` / `YJ_LLM_MODEL` | 大模型配置 |
| `YJ_WEBVIEW_ARGS` | WebView2 附加参数（排障用） |

## 数据在哪

```
%LOCALAPPDATA%\YingJing\
  yingjing.sqlite3   项目、工作流、任务、素材记录
  assets\            上传的素材
  output\            生成的视频
  temp\              中间文件
  backend.log        后端日志
  window.log         窗口日志
```

## 已知限制

- 窗口外壳依赖 pywebview + pythonnet，**只能跑在 Python 3.11**；后端用 3.12。
- H3 生成很慢：960×960 / 124 帧约 6 分钟（RTX 5060 Laptop 8G）。
- 宽高必须是 32 的倍数，帧数必须是 `5 + 17n`。
- 没有内置 ffmpeg，导出靠 ComfyUI 侧的节点。

## 许可

个人项目，未声明许可证。用之前先看一遍代码。
