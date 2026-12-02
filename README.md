# 映惊 YingJing

本地 AI 视频创作工作站。后端 FastAPI + SQLite，前端 React，跑在自己电脑上，不经过云端。

> 下载包：**[YingJing.zip](https://github.com/wonderandyou/YingJing/releases/download/latest/YingJing.zip)**（约 0.44 MB）

---

# 一、先看清楚要下什么

| # | 下载什么 | 必须吗 | 从哪下 | 大概多大 |
|---|---|---|---|---|
| 1 | **YingJing.zip** | **必须** | [本页 Release](https://github.com/wonderandyou/YingJing/releases/download/latest/YingJing.zip) | 0.44 MB |
| 2 | **Python 3.12** | **必须**（电脑里已有就不用） | [python.org](https://www.python.org/downloads/) | 约 25 MB |
| 3 | **ComfyUI** | 要生成视频才需要 | [官方仓库](https://github.com/comfyanonymous/ComfyUI) | 约 1 GB |
| 4 | **模型权重** | 要生成视频才需要 | **在软件里点下载**，不要手动找 | 数十 GB |

**只想打开看看界面** → 只要 1 + 2 就够了，3 和 4 先不用管。

---

# 二、三步启动

## 第 1 步：装 Python

1. 打开 <https://www.python.org/downloads/>
2. 点黄色大按钮 **Download Python 3.12.x**
3. 双击安装包
4. ★ **安装界面最下面一定要勾上 `Add python.exe to PATH`**（不勾后面全废）
5. 点 `Install Now`，等它装完

已经有 Python 的跳过这步。不确认有没有？按 `Win + R`，输入 `cmd` 回车，再输 `python --version`，能出版本号就是有。

⚠ Python 版本要求 **3.10 以上**，推荐 3.12。

## 第 2 步：解压

1. 把 `YingJing.zip` 解压出来，比如解压到 `D:\YingJing\`
2. **不要放在 `C:\Program Files\` 下面**（那里要管理员权限，会写不了文件）
3. 路径里**最好不要有空格和中文**，省得出幺蛾子

解压后目录长这样：

```
D:\YingJing\
  app\
    启动.bat          ← 双击这个
    启动窗口.bat
    backend.py
    yingjing\
       web\           ← 界面已经打包好了，不用装 Node
  frontend\           ← 源码，不折腾开发可以不管
  README.md
```

## 第 3 步：双击 `启动.bat`

进去 `app` 文件夹，**双击 `启动.bat`**。然后会发生：

| 什么时候 | 发生什么 |
|---|---|
| 第 1 秒 | 黑窗口弹出来，显示检查 Python |
| 首次运行 | 自动装依赖，**约 1 分钟**，看到 `依赖装好了` 就对了 |
| 约 3 秒后 | 显示 `正在启动`，浏览器**自动弹出**界面 |
| 之后 | 地址是 `http://127.0.0.1:17890/`，浏览器没弹就手动开这个地址 |
| 想退出 | **关掉那个黑窗口** = 程序退出 |

**第一次启动会慢一点，因为要装依赖。以后再启动就是 3 秒内。**

---

# 三、启动之后

浏览器里看到的界面，顶部七个标签：

| 标签 | 干什么 |
|---|---|
| 项目 | 工作流的容器，一个项目一份节点图 |
| 聊天 | 用大白话让它干活（「把这张图做成动的」），要配大模型才聪明 |
| 画布 | 节点编辑器，自己连线搭流程 |
| 素材 | 上传图片 / 视频 / 音频 |
| 模型 | 看本机装了哪些模型，缺的在这下 |
| 任务 | 队列、进度、日志、失败重试 |
| 设置 | ComfyUI 地址端口、路径、并发 |

右上角**环境状态**会显示 ComfyUI 在不在线、装了几个模型、显存占用。

---

# 四、要真的生成视频，还差两步

## 1. 装 ComfyUI

ComfyUI 是真正干活的引擎，映惊只是它的操作台。没装的话软件能打开，但点运行会提示「ComfyUI 未运行」。

1. 去 <https://github.com/comfyanonymous/ComfyUI> 按它 README 装（有 Windows 便携版，下下来解压就能用）
2. 起起来后默认在 `http://127.0.0.1:8188`
3. 回到映惊的「设置」页，确认地址 `127.0.0.1`、端口 `8188`，点 `测试连接` 应该显示成功

## 2. 下模型

模型太大，**不在下载包里**。在映惊的「模型」页点下载，会从官方源拉取并校验哈希。

| 模型 | 干什么 | 大概大小 |
|---|---|---|
| MiniMax-H3 系列 | 图生视频主模型 | 数十 GB |
| ESRGAN x2 / x4 / anime | 超分放大 | 百 MB 级 |

也可以让 ComfyUI 用自己已有的模型目录（`extra_model_paths.yaml`），映惊会跟着认。

---

# 五、想用原生窗口（可选）

`启动.bat` 是浏览器模式，够用。想要**无边框原生窗口**（就是截图里那种）：

1. 再装一个 **Python 3.11**（只能 3.11，因为 pywebview 不支持 3.12）
2. 双击 `app\启动窗口.bat`，它会自动装 `pywebview` 然后开窗口

窗口模式有自定义标题栏、任务栏图标，关窗口会把后端一起关掉。

---

# 六、配大模型（可选）

不配也能用，聊天窗会退回关键词规则（只能听懂「做个视频」「放大两倍」这类）。配了才能听懂人话。

在 `app\llm.json` 新建文件，内容：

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

# 七、出问题看这里

| 现象 | 原因 | 怎么办 |
|---|---|---|
| 双击 `启动.bat` 闪一下就没了 | 没装 Python，或没勾 PATH | 装 Python 时**勾上 Add to PATH** |
| 提示「没找到 Python」 | 同上 | `Win+R` → `cmd` → `python --version` 确认；不行就重装 Python |
| 卡在「安装依赖」很久 | 网络慢 | 等；超过 10 分钟就 `Ctrl+C`，手动跑 `pip install -r requirements.txt` |
| 依赖装完但报 `ModuleNotFoundError` | pip 装到了别的 Python 下 | 用 `py -3.12 -m pip install -r requirements.txt` |
| 浏览器没自动弹 | 默认浏览器问题 | 手动打开 <http://127.0.0.1:17890/> |
| 页面能开，但显示「ComfyUI 离线」 | 没装或没起 ComfyUI | 先起 ComfyUI，或在设置页点「启动 ComfyUI」 |
| 点运行提示「图还没连完整」 | 节点没连线 | 看提示里说的是哪个节点，把上游输出拖到它的输入圆点上 |
| 提示「缺少必填端口 video」 | 导出节点没连输入 | 把生成节点的视频输出拖到导出节点左边 |
| 端口 17890 被占用 | 已经开着一个了 | 关掉旧的；或者改用 `python backend.py --port 17891` |
| 报错 `os error 1455 页面文件太小` | 内存不够 | 关掉别的程序；只跑一个任务 |

**还是不行**：记下黑窗口里最后 10 行报错，那就是线索。

---

# 八、数据存在哪

```
%LOCALAPPDATA%\YingJing\
  yingjing.sqlite3   项目、工作流、任务、素材记录
  assets\            上传的素材
  output\            生成的视频
  temp\              中间文件
  backend.log        后端日志（出问题先看这个）
  window.log         窗口日志
```

在资源管理器地址栏粘贴 `%LOCALAPPDATA%\YingJing` 就能打开。

---

# 九、给折腾开发的人

```bat
cd frontend
pnpm install
pnpm dev          :: 前端热更新，需要后端在 17890 跑着
pnpm build        :: 产物在 renderer-dist\，复制到 app\yingjing\web\ 才生效
```

环境变量：

| 变量 | 作用 |
|---|---|
| `YJ_DATA` | 数据目录 |
| `YJ_OUTPUT` | 产物目录 |
| `YJ_TEMP` | 临时目录 |
| `YJ_KEEP_BACKEND` | `1` = 关窗口不杀后端 |
| `YJ_WINDOW_PYTHON` | 窗口模式用的 pythonw |
| `YJ_BACKEND_PYTHON` | 后端用的 pythonw |
| `YJ_LLM_URL` / `YJ_LLM_KEY` / `YJ_LLM_MODEL` | 大模型配置 |

后端 30 个 HTTP 路由，挂载在 `/api` 下，`http://127.0.0.1:17890/openapi.json` 有完整定义。

---

# 十、已知限制

- 原生窗口模式**只能 Python 3.11**；后端用 3.12。两者不冲突，各装各的。
- H3 生成很慢：960×960 / 124 帧约 6 分钟（RTX 5060 Laptop 8 GB 实测）。
- 宽高必须是 32 的倍数，帧数必须是 `5 + 17n`，24 fps。
- 没有内置 ffmpeg，编码导出靠 ComfyUI 那边的节点。
- 日志窗口是黑框 cmd，不是 GUI，介意的话可以自己做启动器。

---

# 十一、许可

个人项目，暂未声明开源许可证。用之前请先看一遍代码。
