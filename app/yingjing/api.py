import hashlib
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, FastAPI, File, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .agent import chat as agent_chat
from .comfy import Comfy
from .capability import probe as capability_probe
from .core import Config, Fault, Store, inside, invalid, now, uid
from .downloads import ALIASES, Downloads
from .graph import normalize
from .jobs import Jobs
from .media import MEDIA, probe


def create_app(config=None, fetch_block=None):
    c = config or Config()
    db = Store(c.data)
    comfy = Comfy(c)
    dl = Downloads(c, db, fetch_block) if fetch_block else Downloads(c, db)
    jobs = Jobs(c, db, comfy)
    started = time.monotonic()
    ok = {"ok": True}

    @asynccontextmanager
    async def lifespan(app):
        yield
        jobs.close()
        dl.close()

    app = FastAPI(title="映惊 YingJing", version="1.0", lifespan=lifespan)
    app.state.downloads, app.state.comfy = dl, comfy
    origins = ["http://localhost:5173", "http://127.0.0.1:5173", "file://"]
    origins.extend(filter(None, os.getenv("YJ_ORIGINS", "").split(",")))
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type", "Last-Event-ID"],
    )
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])

    @app.middleware("http")
    async def origin_check(request, call_next):
        origin = request.headers.get("origin")
        if origin and origin not in origins and origin != str(request.base_url).rstrip("/"):
            return JSONResponse(
                {"ok": False, "error": {"code": "INTERNAL", "message": "来源不允许"}}, status_code=403
            )
        return await call_next(request)

    @app.exception_handler(Fault)
    async def fault(request, exc):
        return JSONResponse({"ok": False, "error": exc.data}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def bad_input(request, exc):
        return await fault(request, Fault("GRAPH_INVALID", "请求体字段无效", raw=exc, status=422))

    @app.exception_handler(HTTPException)
    async def http_error(request, exc):
        return await fault(request, Fault("INTERNAL", str(exc.detail), status=exc.status_code))

    @app.exception_handler(Exception)
    async def unexpected(request, exc):
        return await fault(request, Fault("INTERNAL", "操作失败", raw=exc, status=500))

    r = APIRouter(prefix="/api")
    canvas_ids = {v: k for k, v in ALIASES.items()}

    def use_canvas_ids(request):
        mode = os.getenv("YJ_MODEL_IDS", "auto")
        return mode == "canvas" or (mode == "auto" and request.headers.get("origin") in origins)

    @r.get("/health")
    def health():
        return dict(ok=True, version="1.0", uptime_sec=int(time.monotonic() - started))

    @r.post("/shutdown")
    def shutdown(request: Request):
        """关掉后端进程本身。

        只允许本机窗口/本机页面调用：窗口关闭时用它把后台服务一起收掉，
        不然任务管理器里会一直挂着一个 pythonw.exe。
        用 YJ_KEEP_BACKEND=1 启动时不生效（方便调试和网页常驻）。
        """
        if os.getenv("YJ_KEEP_BACKEND") == "1":
            return {"ok": False, "reason": "YJ_KEEP_BACKEND=1，后端保持运行"}
        host = (request.client.host if request.client else "") or ""
        if host not in ("127.0.0.1", "::1", "localhost"):
            return JSONResponse(
                {"ok": False, "error": {"code": "FORBIDDEN", "message": "只允许本机调用"}},
                status_code=403,
            )

        def _die():
            time.sleep(0.5)
            os._exit(0)

        import threading

        threading.Thread(target=_die, daemon=True).start()
        return {"ok": True, "message": "后端即将退出"}

    r.get("/comfy/status")(comfy.status)
    r.post("/comfy/start")(comfy.start)

    @r.post("/comfy/stop")
    def stop():
        comfy.stop()
        return ok

    @r.get("/comfy/object_info")
    def object_info():
        return comfy.api("/object_info")

    @r.get("/capability")
    def capability():
        return capability_probe(comfy.status())

    @r.get("/file")
    def serve_file(path: str):
        """前端播放/预览用：只允许输出目录内的文件。"""
        p = Path(path).resolve()
        root = c.output.resolve()
        if root not in p.parents and p != root:
            raise Fault("INTERNAL", "路径不在输出目录内", str(path), status=403)
        if not p.is_file():
            raise Fault("INTERNAL", "文件不存在", str(path), status=404)
        return FileResponse(p)

    @r.get("/models/catalog")
    def catalog(request: Request):
        result = dl.listing()[0]
        if use_canvas_ids(request):
            for group in result["groups"]:
                for m in group["models"]:
                    m["id"] = canvas_ids.get(m["id"], m["id"])
                    m["depends_on"] = [canvas_ids.get(k, k) for k in m["depends_on"]]
        return result

    @r.get("/models/installed")
    def installed(request: Request):
        items = dl.listing()[1]
        if use_canvas_ids(request):
            for item in items:
                item["id"] = canvas_ids.get(item["id"], item["id"])
        return {"installed": items}

    def model_key(body):
        if not isinstance(body.get("id"), str):
            raise invalid("缺少模型 id")
        return body["id"]

    @r.post("/models/download")
    def download(body: dict):
        priority = body.get("priority", 0)
        if type(priority) is not int:
            raise invalid("priority 应为整数")
        return {"task_id": dl.start(model_key(body), priority)}

    @r.post("/models/resume")
    def resume(body: dict):
        dl.start(model_key(body))
        return ok

    @r.post("/models/pause")
    def pause(body: dict):
        dl.pause(model_key(body))
        return ok

    @r.post("/models/verify")
    def verify(body: dict):
        return dict(ok=True, sha256_match=dl.verify(model_key(body)))

    @r.delete("/models/{key}")
    def remove_model(key: str):
        dl.delete(key)
        return ok

    @r.get("/models/progress/{key}")
    def progress(key: str, request: Request):
        p = dl.progress(key)
        if use_canvas_ids(request):
            p["model_id"] = canvas_ids.get(p["model_id"], p["model_id"])
        return p

    @r.post("/assets/upload")
    def upload(request: Request, file: UploadFile = File(...)):
        key = uid()
        name = Path(file.filename or "").name
        ext = Path(name).suffix.lower()
        if ext not in MEDIA:
            raise invalid("不支持的素材格式", ext)
        path = inside(c.assets, key + ext)
        hasher = hashlib.sha256()
        try:
            with path.open("xb") as f:
                while chunk := file.file.read(1024 * 1024):
                    hasher.update(chunk)
                    f.write(chunk)
            meta = probe(c, path)
            obj = dict(
                id=key,
                path=str(path),
                name=name,
                kind=meta["kind"],
                size_bytes=path.stat().st_size,
                sha256=hasher.hexdigest(),
                created_at=now(),
            )
            obj.update(
                {k: v for k, v in meta.items() if k in ("width", "height", "fps", "bitrate", "duration")}
            )
            if meta["kind"] in ("image", "video"):
                import threading

                thumb = inside(c.assets, key + ".thumb.jpg")
                from .media import encode, inp

                try:
                    encode(
                        c,
                        [
                            *inp(path),
                            "-frames:v",
                            "1",
                            "-vf",
                            "scale=240:160:force_original_aspect_ratio=decrease",
                            thumb,
                        ],
                        threading.Event(),
                        lambda _: None,
                    )
                    obj["thumb"] = str(request.url_for("thumb", key=key))
                except Fault:
                    thumb.unlink(missing_ok=True)
            db.put("asset", key, obj)
            return obj
        except Exception:
            path.unlink(missing_ok=True)
            inside(c.assets, key + ".thumb.jpg").unlink(missing_ok=True)
            raise

    @r.get("/assets")
    def assets():
        return {"items": db.all("asset")}

    @r.get("/assets/{key}/thumb")
    def thumb(key: str):
        db.get("asset", key)
        path = inside(c.assets, key + ".thumb.jpg")
        if not path.exists():
            raise Fault("INTERNAL", "没有缩略图", status=404)
        return FileResponse(path, media_type="image/jpeg")

    @r.delete("/assets/{key}")
    def remove_asset(key: str):
        with db.lock:
            obj = db.get("asset", key)
            inside(c.assets, obj["path"]).unlink(missing_ok=True)
            inside(c.assets, key + ".thumb.jpg").unlink(missing_ok=True)
            db.remove("asset", key)
        return ok

    def save(body, key, existing=None):
        obj = dict(existing or {})
        if "nodes" in body and "workflow" in body:
            raise invalid("请使用一种工作流格式")
        if "workflow" in body:
            obj.pop("nodes", None)
            obj.pop("edges", None)
        if "nodes" in body:
            obj.pop("workflow", None)
            obj.pop("ui", None)
        obj.update({f: v for f, v in body.items() if f in ("name", "nodes", "edges", "workflow", "ui")})
        if not isinstance(obj.get("name"), str) or not obj["name"].strip():
            raise invalid("工作流需要名称")
        try:
            normalize(obj)
        except (KeyError, TypeError, ValueError, AttributeError) as exc:
            raise invalid("无效工作流", str(exc)) from exc
        obj.update(id=key, updated_at=now())
        db.put("workflow", key, obj)

    @r.post("/workflows")
    def create_workflow(body: dict):
        key = uid()
        save(body, key)
        return {"id": key}

    @r.get("/workflows")
    def workflows():
        return {"items": [{k: v[k] for k in ("id", "name", "updated_at")} for v in db.all("workflow")]}

    @r.get("/workflows/{key}")
    def workflow(key: str):
        return db.get("workflow", key)

    @r.put("/workflows/{key}")
    def update_workflow(key: str, body: dict):
        with db.lock:
            save(body, key, db.get("workflow", key))
        return ok

    @r.delete("/workflows/{key}")
    def remove_workflow(key: str):
        with db.lock:
            db.get("workflow", key)
            db.remove("workflow", key)
        return ok

    @r.post("/jobs")
    def start_job(body: dict):
        return {"job_id": jobs.start(body)}

    @r.post("/chat")
    def chat(body: dict):
        """Agent 对话：把自然语言转成工作流，可选自动执行。"""
        text = str(body.get("message") or "").strip()
        if not text:
            raise Fault("GRAPH_INVALID", "消息不能为空")
        asset_id = body.get("asset_id")
        asset_path = None
        if asset_id:
            rec = db.get("asset", str(asset_id))
            asset_path = rec.get("path")

        cap = capability_probe(comfy.status())
        upscale_model = None
        try:
            groups = dl.listing()[0]["groups"]
            for g in groups:
                for m in g.get("models", []):
                    if m.get("category") == "upscaler" and m.get("installed"):
                        upscale_model = m.get("filename") or m.get("id")
                        break
                if upscale_model:
                    break
        except Exception:
            upscale_model = None

        result = agent_chat(text, asset_path, cap, upscale_model)

        job_id = None
        if body.get("auto_run", True) and result.get("workflow"):
            job_id = jobs.start({
                "workflow": result["workflow"],
                "ui": result.get("ui") or {},
                "run_mode": "all",
                # 存下用户原话和素材，重试时能复原同样的任务
                "meta": {"message": text, "asset_id": asset_id},
            })
        result["job_id"] = job_id
        result["capability"] = cap
        return result

    @r.get("/jobs")
    def history():
        return {"items": db.all("job")}

    @r.get("/jobs/{key}")
    def job(key: str):
        return db.get("job", key)

    @r.get("/jobs/{key}/log")
    def log(key: str):
        return {"lines": db.get("log", key)}

    @r.post("/jobs/{key}/cancel")
    def cancel(key: str):
        jobs.cancel(key)
        return ok

    @r.post("/jobs/{key}/retry")
    def retry(key: str):
        """用原任务保存的工作流重新跑一次，返回新任务 id。"""
        return {"job_id": jobs.retry(key)}

    @r.get("/reveal")
    def reveal(path: str):
        """在资源管理器里定位一个文件（产物或素材）。

        前端原来调 Electron 的 showItemInFolder，pywebview 下没有那个 API，
        所以改由后端替它打开：explorer /select,<文件>。
        只允许操作 output / assets 这两个目录里的文件，防止被拿来打开任意路径。
        （素材页也要能定位，只放行 output 会让素材页那个按钮永远失败。）
        """
        import subprocess

        target = Path(path).resolve()
        roots = [c.data / "output", c.data / "assets"]
        inside_any = False
        for root in roots:
            try:
                target.relative_to(Path(root).resolve())
                inside_any = True
                break
            except ValueError:
                continue
        if not inside_any:
            raise Fault("INVALID_PATH", "只能定位产物或素材目录里的文件", detail=str(target))
        if not target.exists():
            raise Fault("NOT_FOUND", "文件不存在", detail=str(target), status=404)
        try:
            subprocess.Popen(["explorer", "/select,", str(target)], close_fds=True)
        except Exception as e:
            raise Fault("INTERNAL", "打开资源管理器失败", raw=repr(e))
        return ok

    @r.get("/jobs/{key}/events")
    async def events(key: str, request: Request):
        db.get("job", key)
        last = request.headers.get("last-event-id", "0")
        return StreamingResponse(
            jobs.stream(key, int(last) if last.isdecimal() else 0),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    app.include_router(r)

    # 同源提供前端页面：浏览器打开 http://127.0.0.1:17890/ 即可使用
    web_dir = Path(os.getenv("YJ_WEB", Path(__file__).with_name("web")))
    if web_dir.is_dir() and (web_dir / "index.html").is_file():
        app.mount("/", StaticFiles(directory=str(web_dir), html=True), name="web")
    return app
