# -*- coding: utf-8 -*-
"""映惊的 LLM 层：把自然语言交给大模型理解，再转成工作流参数。

设计原则：
- **没配 key 就完全不走这里**，直接回退规则引擎（不联网、不花钱、不会卡）
- 配了 key 但调用失败（超时/网络/额度/返回格式不对）→ **静默回退规则引擎**，不让用户看到报错
- 大模型只负责「理解意图 + 抽参数 + 组织回复话术」，
  真正的工作流拼装仍由 agent.build() 完成（保证输出一定是合法的 ComfyUI prompt 格式）
- key 只从本机文件或环境变量读，**绝不写进代码、绝不打印**
"""
import json
import os
import re
import urllib.error
import urllib.request

CONFIG_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "llm.json")

INTENTS = ("video", "upscale", "interp", "loop", "chat")

SYSTEM_PROMPT = """你是「映惊 YingJing」视频工作流助手的意图解析器。

用户会用自然语言描述想做什么。你要判断意图、抽出参数，并写一句自然的中文回复。

## 可用的意图（可多选）
- video    : 生成/制作视频（图生视频、文生视频、短片、动画）
- upscale  : 把画面放大/超分/变高清
- interp   : 补帧，让画面更流畅（提高帧率）
- loop     : 做成无缝循环（首尾相接）
- chat     : 纯聊天、询问、与出片无关

## 参数规则
- width / height：必须是 32 的倍数。用户说「竖屏」用 768×1344，「横屏」用 1344×768，「方形」用档位宽度。
- seconds：视频时长（秒），0.5 ~ 15。
- upscale：超分倍数，0 / 2 / 4。只在 video 或 upscale 意图时有意义。
- interp：补帧倍数，0 / 2 / 3 / 4。换算：2 倍 = 48fps。
- prompt：从用户话里剔掉指令词（"帮我""做成""超分"等数字和单位）后剩下的**画面描述**。
  如果用户只是说"做成视频"没描述画面，prompt 留空字符串。

## 输出格式（**只输出这个 JSON，不要任何别的文字，不要 markdown 代码块**）
{
  "intents": ["video"],
  "width": 960,
  "height": 960,
  "seconds": 5,
  "upscale": 0,
  "interp": 0,
  "prompt": "夕阳下的麦田，少女站在小路上",
  "reply": "好，做 5 秒的方形视频，画面是夕阳麦田和少女。这就开始。"
}

## reply 的写法
- 用自然中文，像人说话，不要机械罗列参数
- 一两句话就够，不要长篇
- 提到关键参数（时长、画幅、超分/补帧）
- **不要用句号结尾的多段描述**，简洁为上
"""


def load_config():
    """读配置。没有可用 key 就返回 None。"""
    url = os.getenv("YJ_LLM_URL")
    key = os.getenv("YJ_LLM_KEY")
    model = os.getenv("YJ_LLM_MODEL")
    if not (url and key and model):
        try:
            with open(CONFIG_PATH, encoding="utf-8") as f:
                conf = json.load(f)
            url = url or conf.get("url")
            key = key or conf.get("key")
            model = model or conf.get("model")
        except Exception:
            return None
    if not url or not key or not model:
        return None
    if not str(key).strip() or str(key).startswith("<"):
        return None
    return {"url": url, "key": key, "model": model}


def available():
    return load_config() is not None


def _extract_json(text):
    """从模型返回里抠出 JSON（容忍 ```json 包裹或前后有废话）。"""
    text = text.strip()
    # 去掉 markdown 代码块
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if m:
        text = m.group(1).strip()
    # 直接找最外层大括号
    if not text.startswith("{"):
        s = text.find("{")
        e = text.rfind("}")
        if s >= 0 and e > s:
            text = text[s : e + 1]
    return json.loads(text)


def _clamp_int(v, lo, hi, default):
    try:
        n = int(round(float(v)))
    except Exception:
        return default
    return max(lo, min(hi, n))


def _snap32(v):
    return max(32, int(round(int(v) / 32.0)) * 32)


def analyze(text, cap, has_asset=False):
    """让大模型理解用户意图。

    返回 dict（intents/width/height/seconds/upscale/interp/prompt/reply），
    或 None 表示「不可用 / 失败，请回退规则引擎」。
    """
    conf = load_config()
    if not conf:
        return None

    tier = cap["tier"]
    limit = cap["limit"]
    user_ctx = (
        "【这台机器的能力】\n"
        "- 当前档位：%s（%d×%d，默认 %d 帧 / 约 %.2f 秒）\n"
        "- 允许的最大分辨率：%d×%d\n"
        "- 最大超分倍数：%d\n"
        "- 用户这次%s提供素材（图片或视频）\n"
        "\n【用户说的话】\n%s"
        % (
            tier.get("name", "custom"),
            tier["width"],
            tier["height"],
            tier["frames"],
            tier["frames"] / 24.0,
            limit["width"],
            limit["height"],
            cap.get("max_upscale", 2),
            "已经" if has_asset else "没有",
            text,
        )
    )

    body = json.dumps(
        {
            "model": conf["model"],
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_ctx},
            ],
            "temperature": 0.3,
            "max_tokens": 600,
            "response_format": {"type": "json_object"},
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        conf["url"],
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + conf["key"],
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            res = json.loads(r.read().decode("utf-8"))
        content = res["choices"][0]["message"]["content"]
        data = _extract_json(content)
    except Exception:
        return None

    # ---- 校验与收敛 ----
    raw_intents = data.get("intents") or []
    intents = {i for i in raw_intents if i in INTENTS}
    if not intents:
        intents = {"chat"}

    width = _snap32(_clamp_int(data.get("width"), 256, limit["width"], tier["width"]))
    height = _snap32(_clamp_int(data.get("height"), 256, limit["height"], tier["height"]))
    max_px = max(limit["width"] * limit["height"], tier["width"] * tier["height"])
    if width * height > max_px:
        k = (max_px / float(width * height)) ** 0.5
        width = _snap32(width * k)
        height = _snap32(height * k)

    # 帧数必须落在 5 + 17n（H3 约束）
    seconds = float(data.get("seconds") or (tier["frames"] / 24.0))
    seconds = max(0.5, min(15.0, seconds))
    frames = int(round(seconds * 24))
    n = max(0, int(round((frames - 5) / 17.0)))
    frames = 5 + 17 * n

    upscale = _clamp_int(data.get("upscale"), 0, 4, 0)
    if upscale not in (0, 2, 4):
        upscale = 2 if upscale > 0 else 0
    upscale = min(upscale, int(cap.get("max_upscale", 2)))

    interp = _clamp_int(data.get("interp"), 0, 4, 0)
    if interp not in (0, 2, 3, 4):
        interp = 2 if interp > 0 else 0

    prompt = data.get("prompt")
    prompt = prompt.strip() if isinstance(prompt, str) else ""

    reply = data.get("reply")
    reply = reply.strip() if isinstance(reply, str) else ""

    return {
        "intents": intents,
        "params": {
            "width": width,
            "height": height,
            "frames": frames,
            "seconds": round(frames / 24.0, 2),
            "upscale": upscale,
            "interp": interp,
            "prompt": prompt,
        },
        "reply": reply,
    }
