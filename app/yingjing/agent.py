"""Agent：把自然语言需求转成工作流，并生成回复文本。

设计：
- 默认用规则引擎（纯本地，无需联网，装上就能用）
- 若配置了 LLM（YJ_LLM_URL / YJ_LLM_KEY / YJ_LLM_MODEL），优先用 LLM 解析意图，
  解析失败再退回规则引擎
- 输出统一是 ComfyUI prompt 格式的工作流，直接交给 jobs 执行
"""
import json
import os
import re
import urllib.request

from .capability import FRAMES, _tier_for

# 帧数必须是 5 + 17n（H3 的 length 步长）
def snap_frames(value):
    n = max(0, round((int(value) - 5) / 17))
    return 5 + 17 * n


def snap_dim(value, step=32):
    return max(step, int(round(int(value) / step)) * step)


def pick_frames(seconds):
    return snap_frames(seconds * 24)


INTENT_WORDS = {
    "video": ("视频", "出片", "生成", "做个", "做一", "动画", "短片", "i2v", "图生视频", "动起来"),
    "upscale": ("超分", "放大", "高清", "清晰", "分辨率更高", "变清楚"),
    "interp": ("补帧", "丝滑", "流畅", "帧率", "60帧", "48帧"),
    "loop": ("循环", "无缝", "首尾相接"),
}


def detect(text, has_asset=False):
    hits = set()
    low = text.lower()
    for key, words in INTENT_WORDS.items():
        for w in words:
            if w in low:
                hits.add(key)
                break
    # 没写动词，但给了时长/分辨率/画幅，且手里有素材 → 默认就是要出片
    if not hits and re.search(r"\d+(\.\d+)?\s*(秒|s\b)|(\d{3,4})\s*p|竖屏|横屏|方形|9:16|16:9", low):
        hits.add("video")
    if not hits:
        hits.add("chat")
    return hits


def parse(text, cap, intents=None):
    """从文字里抽参数，返回 dict。"""
    low = text.lower()
    intents = intents or set()
    tier = cap["tier"]

    width = tier["width"]
    height = tier["height"]
    frames = tier["frames"]
    # 只有真的要出片时才默认套用档位超分；纯补帧/循环不动分辨率
    upscale = tier["upscale"] if "video" in intents else 0
    interp = 0

    # 分辨率
    m = re.search(r"(\d{3,4})\s*[x×]\s*(\d{3,4})", low)
    if m:
        width, height = snap_dim(m.group(1)), snap_dim(m.group(2))
    else:
        m = re.search(r"(\d{3,4})\s*[pP]", text)
        if m:
            v = int(m.group(1))
            if v >= 1000:          # 1080p / 1440p
                width, height = snap_dim(v * 0.9), snap_dim(v)
            else:
                width = height = snap_dim(v)
        elif "4k" in low or "2k" in low:
            width = height = 1152 if "2k" in low else 1344
        elif "竖屏" in text or "9:16" in text:
            width, height = 768, 1344
        elif "横屏" in text or "16:9" in text:
            width, height = 1344, 768
        elif "方形" in text or "正方" in text:
            width = height = tier["width"]

    # 时长
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:秒|s\b|sec)", low)
    if m:
        frames = pick_frames(float(m.group(1)))

    # 超分 / 补帧
    if "超分" in text or "放大" in text or "高清" in text:
        m = re.search(r"[x×]?\s*([24])\s*倍", text)
        upscale = int(m.group(1)) if m else min(4, max(2, tier["upscale"] or 2))
    interp = 0
    if "补帧" in text or "丝滑" in text or "流畅" in text:
        m = re.search(r"([2-4])\s*倍", text)
        interp = int(m.group(1)) if m else 2

    # 硬限制：不能超过能力的激进档
    limit = cap["limit"]
    max_px = max(limit["width"] * limit["height"], tier["width"] * tier["height"])
    if width * height > max_px:
        k = (max_px / (width * height)) ** 0.5
        width, height = snap_dim(width * k), snap_dim(height * k)
    max_scale = cap["max_upscale"]
    upscale = min(upscale, max_scale)

    return {
        "width": width,
        "height": height,
        "frames": frames,
        "seconds": round(frames / 24.0, 2),
        "upscale": upscale,
        "interp": interp,
        "prompt": clean_prompt(text),
    }


def clean_prompt(text):
    """去掉指令性词汇，尽量留下画面描述。"""
    out = text
    for w in ("帮我", "请", "生成一个", "生成", "做个", "做一", "一段", "一个", "视频", "短片",
              "超分", "补帧", "循环", "丝滑", "流畅", "放大", "高清"):
        out = out.replace(w, "")
    out = re.sub(r"\d+(\.\d+)?\s*(秒|s|p|P|x|×|倍)", "", out)
    out = re.sub(r"\s+", " ", out).strip(" ，。,.、")
    return out


def build(intents, params, asset_path, upscale_model=None):
    """根据意图和参数生成工作流（ComfyUI prompt 格式）。

    节点名必须与后端 graph.LOCAL 一致：
    YJ_ImageInput / YJ_VideoInput / H3 / AIUpscale / YJ_UpscaleFast /
    YJ_InterpolateFast / YJ_Loop / YJ_ExportVideo / YJ_ExportFrames
    """
    nodes = {}
    ui = {}
    n = [0]

    def add(class_type, inputs, x):
        n[0] += 1
        key = str(n[0])
        nodes[key] = {"class_type": class_type, "inputs": inputs}
        ui[key] = {"pos": [x, 200]}
        return key

    cursor = 80
    tail = None            # (node_id, slot) 当前媒体流末端
    kind = "image"

    if asset_path:
        ext = asset_path.lower().rsplit(".", 1)[-1]
        if ext in ("mp4", "webm", "mov", "mkv"):
            first = add("YJ_VideoInput", {"path": asset_path}, cursor)
            kind = "video"
        else:
            first = add("YJ_ImageInput", {"path": asset_path}, cursor)
        tail = (first, 0)
        cursor += 320

    if "video" in intents:
        inputs = {
            "prompt": params["prompt"] or "画面轻微运动，自然流畅",
            "width": params["width"],
            "height": params["height"],
            "frames": params["frames"],
            "steps": 4,
            "seed": -1,
        }
        if tail and kind == "image":
            inputs["first_frame"] = [tail[0], 0]
        vid = add("H3", inputs, cursor)
        tail = (vid, 0)
        kind = "video"
        cursor += 340

    if params["upscale"] and tail:
        if upscale_model:
            up = add("AIUpscale", {
                "media": [tail[0], 0],
                "model": upscale_model,
                "target_scale": float(params["upscale"]),
            }, cursor)
        else:
            up = add("YJ_UpscaleFast", {
                "media": [tail[0], 0],
                "width": snap_dim(params["width"] * params["upscale"]),
                "height": snap_dim(params["height"] * params["upscale"]),
            }, cursor)
        tail = (up, 0)
        curson = cursor + 300
        cursor = curson

    if params["interp"] and tail:
        it = add("YJ_InterpolateFast", {
            "media": [tail[0], 0],
            "fps": 24.0,
            "multiplier": params["interp"],
        }, cursor)
        tail = (it, 0)
        cursor += 300

    if "loop" in intents and tail:
        lp = add("YJ_Loop", {"video": [tail[0], 0], "crossfade_sec": 0.7}, cursor)
        tail = (lp, 0)
        cursor += 300

    if tail:
        if kind == "video":
            add("YJ_ExportVideo", {"video": [tail[0], 0], "codec": "h264", "crf": 18}, cursor)
        else:
            add("YJ_ExportFrames", {"video": [tail[0], 0], "format": "png"}, cursor)

    return nodes, ui


def reply(intents, params, asset_path, cap):
    """生成给用户看的回复文本。"""
    if intents == {"chat"}:
        return (
            "你好，我能帮你出片。试试这样说：\n"
            "· 把这张图做成 5 秒微动的视频\n"
            "· 竖屏 8 秒，人物转头\n"
            "· 刚才那段再放大 2 倍、补帧到 48fps\n"
            "· 让最后一段无缝循环\n\n"
            "可以在输入框旁边的「+」上传图片或视频，再描述你想要的效果。"
        )

    lines = []
    if "video" in intents:
        lines.append(
            f"好的，按你机器的档位（{cap['tier']['name']}）来："
            f"{params['width']}×{params['height']} / {params['frames']} 帧 / 约 {params['seconds']} 秒"
        )
        if not asset_path:
            lines.append("没有图片的话我会跑纯文生视频，效果会随机一些。")
    if params["upscale"]:
        lines.append(f"出来后放大 {params['upscale']} 倍。")
    if params["interp"]:
        lines.append(f"补帧到 {24 * params['interp']}fps。")
    if "loop" in intents:
        lines.append("首尾做交叉溶解，做成无缝循环。")
    if params["prompt"]:
        lines.append(f"画面提示词：{params['prompt']}")
    lines.append("这就开始跑，出片会直接显示在下面。")
    return "\n".join(lines)


def chat(text, asset_path, cap, upscale_model=None):
    """主入口：返回 {reply, workflow, ui, engine}

    先尝试用大模型（llm.py）理解意图；没配 key 或调用失败就回退规则引擎。
    工作流拼装永远走 build()，保证输出一定是合法的 ComfyUI prompt 格式。
    """
    has_asset = bool(asset_path)

    got = None
    try:
        from .llm import analyze

        got = analyze(text, cap, has_asset)
    except Exception:
        got = None

    if got:
        intents = got["intents"]
        params = got["params"]
        reply_text = got["reply"] or reply(intents, params, asset_path, cap)
        engine = "llm"
    else:
        intents = detect(text, has_asset)
        params = parse(text, cap, intents)
        reply_text = reply(intents, params, asset_path, cap)
        engine = "rules"

    workflow, ui = build(intents, params, asset_path, upscale_model)

    # 空工作流的两种成因：① 纯聊天 ② 只想编辑（超分/补帧/循环）但没给素材
    # ② 必须明确告诉用户，否则前端会显示「没有节点」，用户不知道发生了什么
    need_asset = (not workflow) and bool(intents - {"chat"})
    if need_asset:
        reply_text = (
            "这个操作需要先有素材。请上传一张图或一段视频，我拿到之后再"
            + ("超分、补帧、做成循环" if "video" not in intents else "继续处理")
            + "。"
        )

    return {
        "reply": reply_text,
        "intents": sorted(intents),
        "params": params,
        "workflow": workflow,
        "ui": ui,
        "engine": engine,
        "need_asset": need_asset,
    }
