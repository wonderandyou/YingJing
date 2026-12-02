"""硬件能力探测：按显存与内存给出视频生成档位、推荐参数与上限。

设计原则：
- 推荐档位 = 稳定可跑的配置（不爆显存）
- 上限档位 = 允许用户手动选，但会给出风险提示
- 所有数值都以 MiniMax-H3 的约束为准：宽高 32 的倍数，帧数步长 17
"""
import psutil


# (最低显存 MB, id, 名称, 宽, 高, 帧数, 超分倍率, 说明)
TIERS = [
    (0,      "mini",  "入门",   480,  480,  49,  0, "低显存档位，480 方图约 2 秒，不建议超分"),
    (5500,   "basic", "标准",   832,  832,  124, 2, "8G 级显卡的主流档位，5 秒方形出片"),
    (8000,   "plus",  "进阶",   960,  960,  124, 2, "9~12G 显存，方形略大，细节更足"),
    (11000,  "high",  "高画质", 1152, 1152, 124, 4, "12~16G 显存，接近 H3 训练分辨率上限"),
    (15000,  "pro",   "专业",   1280, 1280, 175, 4, "16~24G 显存，7 秒长度"),
    (23000,  "ultra", "旗舰",   1344, 1344, 250, 4, "24G 以上，10 秒长度"),
]

# 常见分辨率预设（宽, 高, 标签），全部是 32 的倍数
PRESETS = [
    (480, 480,  "480 方图"),
    (832, 832,  "832 方图"),
    (960, 960,  "960 方图"),
    (1152, 1152, "1152 方图"),
    (1280, 1280, "1280 方图"),
    (1344, 1344, "1344 方图"),
    (480, 832,  "竖屏 9:16"),
    (832, 480,  "横屏 16:9"),
    (768, 1344, "竖屏 大"),
    (1344, 768, "横屏 大"),
]

# 帧数预设（H3 步长 17，常见取值）
FRAMES = [49, 66, 83, 100, 124, 141, 158, 175, 250, 362]


def _tier_for(vram_mb):
    picked = TIERS[0]
    for tier in TIERS:
        if vram_mb >= tier[0]:
            picked = tier
    return picked


def _pack(tier):
    _, tid, name, w, h, frames, scale, note = tier
    return {
        "id": tid,
        "name": name,
        "width": w,
        "height": h,
        "frames": frames,
        "seconds": round(frames / 24.0, 2),
        "upscale": scale,
        "note": note,
    }


def probe(status, ram_available_hint=None):
    """status 是 Comfy.status() 的返回；拿不到 GPU 时按最小值降级。"""
    gpu = status.get("gpu") or {}
    vram = int(gpu.get("vram_total_mb") or 0)
    name = gpu.get("name") or "未检测到 GPU"

    mem = psutil.virtual_memory()
    ram_total = int(mem.total // 2**20)
    ram_available = int(mem.available // 2**20) if ram_available_hint is None else int(ram_available_hint)

    tier = _tier_for(vram)
    recommend = _pack(tier)

    # 系统内存兜底：小于 12G 时超分受限（分段放大需要内存缓冲）
    max_scale = 4
    if ram_total < 12000:
        max_scale = 2
    elif ram_total < 16000:
        max_scale = 2 if vram < 11000 else 4
    if recommend["upscale"] > max_scale:
        recommend["upscale"] = max_scale
        recommend["note"] += "（内存有限，超分降到 x%d）" % max_scale

    # 上限：再往上一档，标记为「激进」
    idx = TIERS.index(tier)
    aggressive = TIERS[min(idx + 1, len(TIERS) - 1)]
    limit = _pack(aggressive)
    limit["aggressive"] = aggressive is not tier

    return {
        "gpu": {
            "name": name,
            "vram_total_mb": vram,
            "vram_used_mb": int(gpu.get("vram_used_mb") or 0),
            "detected": bool(vram),
        },
        "ram": {"total_mb": ram_total, "available_mb": ram_available},
        "tier": recommend,
        "limit": limit,
        "max_upscale": max_scale,
        "presets": [{"width": w, "height": h, "label": label} for w, h, label in PRESETS],
        "frames": [{"value": f, "seconds": round(f / 24.0, 2)} for f in FRAMES],
        "constraints": {
            "width_step": 32,
            "height_step": 32,
            "frames_min": 5,
            "frames_max": 3600,
            "frames_step": 17,
            "frames_trained_hi": 362,
            "fps": 24,
            "note": "宽高需为 32 的倍数；帧数为 17 的倍数加 5；超过 362 帧超出训练范围",
        },
    }
