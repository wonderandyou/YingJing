import json
import math
import os
import re
import shutil
import subprocess
import threading
import tempfile
from fractions import Fraction
from pathlib import Path

from .core import Fault, inside, invalid, uid


IMAGES = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}
VIDEOS = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}
AUDIO = {".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg"}
MEDIA = IMAGES | VIDEOS | AUDIO
DEMUX = "mov,matroska,webm,avi,image2,png_pipe,jpeg_pipe,bmp_pipe,webp_pipe,tiff_pipe,wav,mp3,aac,flac,ogg"


def file_input(value, allowed=MEDIA):
    if not isinstance(value, (str, Path)) or not str(value):
        raise invalid("需要本地媒体文件")
    if str(value).startswith(("\\\\", "//")):
        raise invalid("只接受本机文件")
    path = Path(value).resolve()
    if path.suffix.lower() not in allowed or not path.is_file():
        raise invalid("找不到文件或媒体类型不匹配", str(path))
    return path


def inp(path):
    return ["-protocol_whitelist", "file,pipe", "-format_whitelist", DEMUX, "-i", str(file_input(path))]


def probe(c, path):
    path = file_input(path)
    if not Path(c.probe).is_file() and not shutil.which(c.probe):
        return probe_with_ffmpeg(c, path)
    p = subprocess.run(
        [c.probe, "-v", "error", "-show_streams", "-show_format", "-of", "json", *inp(path)],
        capture_output=True,
        timeout=30,
    )
    if p.returncode:
        raise invalid("无法识别素材", p.stderr.decode(errors="replace"))
    data = json.loads(p.stdout)
    streams = data.get("streams", [])
    video = next(
        (
            s
            for s in streams
            if s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")
        ),
        {},
    )
    has_audio = any(s["codec_type"] == "audio" for s in streams)
    kind = ("image" if path.suffix.lower() in IMAGES else "video") if video else "audio"
    if not video and not has_audio:
        raise invalid("素材中没有音视频流")
    info = {"kind": kind, "has_audio": has_audio}
    if video:
        info.update(width=video["width"], height=video["height"])
        rate = video.get("avg_frame_rate") or "0/0"
        info["fps"] = float(Fraction(video.get("r_frame_rate", "24") if rate == "0/0" else rate))
    fmt = data["format"]
    for key, cast in (("duration", float), ("bit_rate", int)):
        if fmt.get(key) not in (None, "N/A"):
            info["bitrate" if key == "bit_rate" else key] = cast(fmt[key])
    if video.get("nb_frames", "").isdigit():
        info["frames"] = int(video["nb_frames"])
    return info


def probe_with_ffmpeg(c, path):
    # Some Windows distributions ship only ffmpeg.exe. Stream copy counts packets
    # without decoding the video and also exposes the input stream metadata.
    p = subprocess.run(
        [
            c.ff,
            "-nostdin",
            "-hide_banner",
            *inp(path),
            "-map",
            "0:v:0?",
            "-map",
            "0:a:0?",
            "-c",
            "copy",
            "-progress",
            "pipe:1",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        timeout=120,
    )
    raw = p.stderr.decode("utf-8", "replace").split("Stream mapping:")[0]
    if p.returncode:
        raise invalid("无法识别素材", raw)
    v = next(
        (
            line
            for line in raw.splitlines()
            if "Stream #" in line and "Video:" in line and "attached pic" not in line
        ),
        "",
    )
    audio = bool(re.search(r"Stream #.*Audio:", raw))
    if not v and not audio:
        raise invalid("文件没有音视频流", str(path))
    meta = dict(
        kind=("image" if path.suffix.lower() in IMAGES else "video") if v else "audio", has_audio=audio
    )
    if v:
        dims = re.search(r"(?:^|[,\s])(\d{1,6})x(\d{1,6})(?=[,\s])", v)
        if not dims:
            raise invalid("无法读取画面尺寸", v)
        meta["width"], meta["height"] = map(int, dims.groups())
        rate = re.search(r"([\d.]+)\s+(?:fps|tbr)", v)
        meta["fps"] = float(rate[1]) if rate else 24.0
        frames = re.findall(rb"(?m)^frame=(\d+)", p.stdout)
        if frames:
            meta["frames"] = int(frames[-1])
    dur = re.search(r"Duration: (\d+):(\d+):([\d.]+)", raw)
    if dur:
        meta["duration"] = int(dur[1]) * 3600 + int(dur[2]) * 60 + float(dur[3])
    br = re.search(r"bitrate: (\d+) kb/s", raw)
    if br:
        meta["bitrate"] = int(br[1]) * 1000
    return meta


def number(x, lo, hi, integer=False):
    try:
        val = float(x)
        if math.isfinite(val) and lo <= val <= hi and (not integer or val.is_integer()):
            return int(val) if integer else val
    except (TypeError, ValueError, OverflowError):
        pass
    raise invalid(f"参数需在 {lo} 至 {hi} 之间", x)


def check(cancel):
    if cancel.is_set():
        raise Fault("JOB_CANCELLED", "任务已取消")


def encode(c, args, cancel, progress, duration=0, cwd=None):
    check(cancel)
    args = list(map(str, args))
    dest = Path(args[-1])
    containers = {".mp4": "mp4", ".mkv": "matroska", ".mov": "mov"}
    handle = None
    if dest.suffix.lower() in containers and "%" not in dest.name:
        handle = dest.open("xb")
        args[-1:] = ["-f", containers[dest.suffix.lower()], "-fd", "1", "fd:"]
    elif dest.suffix.lower() in {".jpg", ".png"} and "%" not in dest.name:
        handle = dest.open("xb")
        codec = "mjpeg" if dest.suffix.lower() == ".jpg" else "png"
        args[-1:] = ["-c:v", codec, "-f", "image2pipe", "pipe:1"]
    cmd = [c.ff, "-nostdin", "-hide_banner", "-v", "error", "-n", "-progress", "pipe:2", *args]
    try:
        p = subprocess.Popen(cmd, stdout=handle or subprocess.DEVNULL, stderr=subprocess.PIPE, cwd=cwd)
    finally:
        if handle:
            handle.close()
    errors = []

    def drain():
        for line in p.stderr:
            if line.startswith(b"out_time_us=") and duration:
                try:
                    progress(min(0.99, int(line.split(b"=")[1]) / 1e6 / duration))
                except ValueError:
                    pass
            elif b"=" not in line or line.startswith(b"["):
                errors.append(line)

    readers = [threading.Thread(target=drain)]
    for thread in readers:
        thread.start()
    try:
        while p.poll() is None:
            if cancel.wait(0.15):
                p.kill()
                break
    finally:
        p.wait()
        for thread in readers:
            thread.join()
        p.stderr.close()
    check(cancel)
    if p.returncode:
        raise Fault("INTERNAL", "ffmpeg 处理失败", raw=b"".join(errors).decode("utf-8", "replace"))


def concat(c, paths, dst, cancel, progress, fade=0):
    infos = [probe(c, p) for p in paths]
    w, h, fps = (infos[0][k] for k in ("width", "height", "fps"))
    audio = any(x["has_audio"] for x in infos)
    filters, args = [], []
    for i, (p, info) in enumerate(zip(paths, infos)):
        args.extend(inp(p))
        filters.append(
            f"[{i}:v]scale={w}:{h},setsar=1,fps={fps},format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{i}]"
        )
        if audio:
            source = f"[{i}:a]aresample=48000,apad" if info["has_audio"] else "anullsrc=r=48000:cl=stereo"
            filters.append(
                f"{source},aformat=channel_layouts=stereo,atrim=duration={info['duration']},asetpts=PTS-STARTPTS[a{i}]"
            )
    v, a, total = "v0", "a0", infos[0]["duration"]
    for i, info in enumerate(infos[1:], 1):
        d = min(fade, infos[i - 1]["duration"] / 2, info["duration"] / 2)
        comb = f"xfade=duration={d}:offset={total - d}" if d else "concat=n=2:v=1:a=0"
        filters.append(f"[{v}][v{i}]{comb}[x{i}]")
        v = f"x{i}"
        if audio:
            comb = f"acrossfade=d={d}" if d else "concat=n=2:v=0:a=1"
            filters.append(f"[{a}][a{i}]{comb}[y{i}]")
            a = f"y{i}"
        total += info["duration"] - d
    args += ["-filter_complex", ";".join(filters), "-map", f"[{v}]"]
    if audio:
        args += ["-map", f"[{a}]", "-c:a", "aac"]
    encode(c, [*args, "-c:v", "libx264", dst], cancel, progress, total)


def local(c, typ, p, temp, cancel, progress):
    if typ in ("YJ_ImageInput", "YJ_VideoInput", "YJ_AudioInput"):
        kind = {"YJ_ImageInput": "image", "YJ_VideoInput": "video", "YJ_AudioInput": "audio"}[typ]
        path = file_input(p["path"])
        if probe(c, path)["kind"] != kind:
            raise invalid("文件类型与节点不匹配", kind)
        return path
    if typ == "YJ_TextInput":
        return p["text"]
    dst = temp / (uid() + ".mp4")
    if typ == "YJ_Concat":
        paths = [file_input(v, VIDEOS) for v in p["videos"]]
        if not paths:
            raise invalid("拼接至少需要一段视频")
        fade = (
            number(p.get("transition_sec", 0.4), 0, 30)
            if p.get("transition") in ("fade", "crossfade", "dissolve")
            else 0
        )
        concat(c, paths, dst, cancel, progress, fade)
        return dst
    path = file_input(p.get("video", p.get("media")))
    meta = probe(c, path)
    dur = meta.get("duration", 0)
    args = inp(path)
    if typ == "YJ_UpscaleFast":
        w, h = [number(p[k], 1, 16384, True) for k in ("width", "height")]
        method = p.get("method", "lanczos")
        if method not in ("lanczos", "bilinear", "bicubic", "neighbor"):
            raise invalid("未知缩放算法", method)
        args += ["-vf", f"scale={w}:{h}:flags={method}"]
        if meta["kind"] == "image":
            dst = dst.with_suffix(".png")
    elif typ == "YJ_InterpolateFast":
        fps = number(p.get("fps") or meta["fps"] * number(p.get("multiplier", 2), 2, 4), 1, 480)
        args += ["-vf", f"tpad=stop_mode=clone:stop_duration=0.25,minterpolate=fps={fps},trim=duration={dur}"]
    elif typ == "YJ_Loop":
        d = min(number(p.get("crossfade_sec", 0.7), 0, 30), dur / 3)
        if d:
            # Rotate the timeline: middle, tail blended into head, then the first middle frame.
            f = (
                f"[0:v]split=4[m][t][h][s];[m]trim=start={d}:end={dur - d},setpts=PTS-STARTPTS[mid];"
                f"[s]trim=start={d},trim=end_frame=1,setpts=PTS-STARTPTS[seam];"
                f"[t]trim=start={dur - d},setpts=PTS-STARTPTS[tail];"
                f"[h]trim=end={d + 1 / meta['fps']},setpts=PTS-STARTPTS[head];"
                f"[tail][head]xfade=duration={d}:offset=0[mix];[mid][mix][seam]concat=n=3:v=1:a=0[v]"
            )
            if meta["has_audio"]:
                f += (
                    f";[0:a]asplit=3[am][at][ah];[am]atrim=start={d}:end={dur - d},asetpts=PTS-STARTPTS[ma];"
                    f"[at]atrim=start={dur - d},asetpts=PTS-STARTPTS[ta];[ah]atrim=end={d},asetpts=PTS-STARTPTS[ha];"
                    f"[ta][ha]acrossfade=d={d}[ax];[ma][ax]concat=n=2:v=0:a=1[a]"
                )
            args += ["-filter_complex", f, "-map", "[v]", "-c:v", "libx264", "-crf", "15"]
            if meta["has_audio"]:
                args += ["-map", "[a]"]
    elif typ == "YJ_ExportVideo":
        codec = {"h264": "libx264", "h265": "libx265", "libx264": "libx264", "libx265": "libx265"}.get(
            p.get("codec", "h264")
        )
        if not codec:
            raise invalid("不支持的编码器")
        final = inside(c.output, p.get("path") or uid() + ".mp4")
        if final.suffix.lower() not in (".mp4", ".mov", ".mkv"):
            raise invalid("请选择 MP4、MOV 或 MKV 输出文件")
        final.parent.mkdir(parents=True, exist_ok=True)
        dst = final.with_name("." + uid() + final.suffix)
        if isinstance(p.get("audio"), (str, Path)) and p["audio"]:
            args += [*inp(p["audio"]), "-map", "0:v:0", "-map", "1:a:0", "-shortest"]
        elif p.get("audio") is False:
            args += ["-an"]
        args += [
            "-c:v",
            codec,
            "-crf",
            str(number(p.get("crf", 18), 0, 51, True)),
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
        ]
        try:
            encode(c, [*args, dst], cancel, progress, dur)
            # Publish without replacing another job's or the user's existing export.
            if os.name == "nt":
                os.rename(dst, final)
            else:
                os.link(dst, final)
        finally:
            dst.unlink(missing_ok=True)
        return final
    elif typ == "YJ_ExportFrames":
        folder = inside(c.output, p.get("path") or uid())
        ext = p.get("format", "png")
        if ext not in ("png", "jpg"):
            raise invalid("未知图片格式")
        folder.mkdir(parents=True, exist_ok=True)
        prefix = uid()
        from PIL import Image

        size = (meta["width"], meta["height"])
        frame_bytes = size[0] * size[1] * 3
        files = []
        with tempfile.TemporaryFile(dir=temp) as log:
            decoder = subprocess.Popen(
                [
                    c.ff,
                    "-nostdin",
                    "-v",
                    "error",
                    *args,
                    "-map",
                    "0:v:0",
                    "-fps_mode",
                    "passthrough",
                    "-pix_fmt",
                    "rgb24",
                    "-f",
                    "rawvideo",
                    "pipe:1",
                ],
                stdout=subprocess.PIPE,
                stderr=log,
            )
            try:
                while frame := decoder.stdout.read(frame_bytes):
                    check(cancel)
                    if len(frame) != frame_bytes:
                        raise Fault("INTERNAL", "解码器返回了不完整的视频帧")
                    dest = folder / f"{prefix}-{len(files) + 1:06d}.{ext}"
                    with dest.open("xb") as f:
                        files.append(dest)
                        with Image.frombytes("RGB", size, frame) as image:
                            image.save(f, format="PNG" if ext == "png" else "JPEG")
                    if meta.get("frames"):
                        progress(min(0.99, len(files) / meta["frames"]))
                if decoder.wait():
                    log.seek(0)
                    raise Fault("INTERNAL", "导出帧失败", raw=log.read().decode(errors="replace"))
                return files
            except Exception:
                for dest in files:
                    dest.unlink(missing_ok=True)
                raise
            finally:
                decoder.stdout.close()
                if decoder.poll() is None:
                    decoder.kill()
                    decoder.wait()
    else:
        raise invalid("未知本地节点", typ)
    encode(c, [*args, dst], cancel, progress, dur)
    return dst
