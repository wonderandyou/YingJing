# 映惊 YingJing

本地 AI 视频创作工作站。后端 FastAPI + SQLite，前端 React，跑在自己电脑上，不经过云端。

---

# 一、两种装法，选一个

## 方式 A：安装包（推荐，电脑不用装 Python）

| 步骤 | 做什么 |
|---|---|
| 1 | 下 **[YingJing-Setup.exe](https://github.com/wonderandyou/YingJing/releases/download/latest/YingJing-Setup.exe)**（约 42 MB） |
| 2 | **双击它**，弹出安装向导 |
| 3 | 确认安装位置（默认 `%LOCALAPPDATA%\Programs\YingJing`），点「开始安装」 |
| 4 | 等约 20 秒，提示装完 |
| 5 | **桌面和开始菜单都有「映惊 YingJing」了，双击就用** |

装完不用做任何其他事情，Python 已经打在里面了。

**卸载**：Windows 设置 → 应用 → 已安装的应用 → 映惊 YingJing → 卸载。
也可以直接运行安装目录里的 `uninstall.exe`。
卸载后可能剩一个**空文件夹**，手动删掉就行（Windows 不让程序删自己所在的目录）。

> 第一次打开要十几秒（初始化数据目录），以后就快了。

## 方式 B：源码包（要自己装 Python）

适合想看代码、改代码的人。

| # | 下载什么 | 必须吗 | 从哪下 |
|---|---|---|---|
| 1 | **YingJing.zip** | 必须 | [Release](https://github.com/wonderandyou/YingJing/releases/download/latest/YingJing.zip)（0.44 MB） |
| 2 | **Python 3.12** | 必须 | [python.org](https://www.python.org/downloads/) |

然后进 `app` 文件夹，双击 `启动.bat`，它会自动装依赖再起服务。

---

# 二、不管哪种装法，要生成视频还得装这两样

| 东西 | 必须吗 | 从哪弄 |
|---|---|---|
| **ComfyUI** | 要生成视频就要 | [官方仓库](https://github.com/comfyanonymous/ComfyUI)，有 Windows 便携版 |
| **模型权重** | 要生成视频就要 | **在软件里点下载**，别手动找 |

没有 ComfyUI 也能打开软件、逛界面、建项目，只是点运行会提示「ComfyUI 未运行」。

ComfyUI 起起来默认在 `http://127.0.0.1:8188`，映惊的「设置」页确认这个地址就行。

---

# 三、启动之后能看到什么

顶部七个标签：

| 标签 | 干什么 |
|---|---|
| 项目 | 工作流的容器，一个项目一份节点图 |
| 聊天 | 用大白话让它干活（「把这张图做成动的」），要配大模型才聪明 |
| 画布 | 节点编辑器，自己连线搭流程 |
| 素材 | 上传图片 / 视频 / 音频 |
| 模型 | 看本机装了哪些模型，缺的在这下 |
| 任务 | 队列、进度、日志、失败重试 |
| 设置 | ComfyUI 地址端口、路径、并发 |

右上角**环境状态**显示 ComfyUI 在不在线、装了几个模型、显存占用。

---

# 四、配大模型（可选）

不配也能用，聊天窗会退回关键词规则（只认「做个视频」「放大两倍」这类）。配了才听得懂人话。

新建 `llm.json` 放在程序目录（源码版在 `app/` 下，安装版在安装目录）：

```json
{
  "url": "https://api.deepseek.com/chat/completions",
  "key": "你的 key",
  "model": "deepseek-chat",
  "timeout": 20,
  "temperature": 0.3
}
```

任何 OpenAI 兼容接口都行，改 `url` 和 `model` 即可。

---

# 五、出问题看这里

| 现象 | 原因 | 怎么办 |
|---|---|---|
| 安装包双击没反应 | 被 SmartScreen 拦了 | 点「更多信息」→「仍要运行」 |
| 装完打开很慢（十几秒） | 首次要初始化 | 正常，之后快 |
| 提示「ComfyUI 未运行」 | 没装或没起 ComfyUI | 先起 ComfyUI |
| 点运行提示「图还没连完整」 | 节点没连线 | 看提示里说的节点，把上游输出拖到它的输入圆点 |
| 提示「提示词是空的」 | 忘了写提示词 | 写上想要什么画面，空跑一轮要六分钟 |
| 端口 17890 被占用 | 已经开着一个了 | 关掉旧的 |
| 报错 `os error 1455 页面文件太小` | 内存不够 | 关掉别的程序 |
| 源码版双击 `启动.bat` 闪一下就没了 | Python 没勾 PATH | 重装 Python，勾上 Add to PATH |

---

# 六、数据存在哪

```
%LOCALAPPDATA%\YingJing\
  yingjing.sqlite3   项目、工作流、任务、素材记录
  assets\            上传的素材
  output\            生成的视频
  temp\              中间文件
  backend.log        后端日志
  window.log         窗口日志
  launcher.log       启动日志
```

资源管理器地址栏粘 `%LOCALAPPDATA%\YingJing` 就能打开。

**卸载不会删这个目录**（你的作品在里面）。

---

# 七、给折腾开发的人

```bat
cd frontend
pnpm install
pnpm dev          :: 前端热更新，需要后端在 17890 跑着
pnpm build        :: 产物在 renderer-dist\，复制到 app\yingjing\web\ 才生效
```

打包成 exe（需要 Python 3.11 和 PyInstaller）：

```bat
cd build
py -3.11 -m PyInstaller --clean yingjing.spec     :: 打本体
py -3.11 -m PyInstaller --clean installer.spec    :: 打安装包
```

环境变量：

| 变量 | 作用 |
|---|---|
| `YJ_DATA` | 数据目录 |
| `YJ_OUTPUT` | 产物目录 |
| `YJ_TEMP` | 临时目录 |
| `YJ_KEEP_BACKEND` | `1` = 关窗口不杀后端 |
| `YJ_LLM_URL` / `YJ_LLM_KEY` / `YJ_LLM_MODEL` | 大模型配置 |

后端 30 个 HTTP 路由挂在 `/api` 下，`http://127.0.0.1:17890/openapi.json` 有完整定义。

---

# 八、已知限制

- H3 生成很慢：960×960 / 124 帧约 6 分钟（RTX 5060 Laptop 8 GB 实测）。
- 宽高必须是 32 的倍数，帧数必须是 `5 + 17n`，24 fps。
- 没有内置 ffmpeg，编码导出靠 ComfyUI 那边的节点。
- 安装包没做数字签名，Windows 第一次会拦一下（点「仍要运行」）。
- **★ 不要把程序放在 `D:\` 根目录下的自定义文件夹 这类路径运行**：PyInstaller 打的 exe 在这种路径会出现
  `Could not create temporary directory` 直接退出。放桌面、`C:\Users\...`、`%LOCALAPPDATA%` 都正常。

---

# 九、许可

个人项目，暂未声明开源许可证。用之前请先看一遍代码。

