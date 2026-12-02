import hashlib
import json
import os
import shutil
import sqlite3
import threading
import uuid
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path


def uid():
    return uuid.uuid4().hex


@contextmanager
def workspace(root):
    # Inherit the configured directory ACL so an external ffmpeg can open these files.
    path = inside(root, "yj-" + uid())
    path.mkdir()
    try:
        yield path
    finally:
        shutil.rmtree(path)


def now():
    return datetime.now(timezone.utc).isoformat()


class Fault(Exception):
    def __init__(self, code, message, detail=None, raw=None, status=400):
        super().__init__(message)
        self.code = code
        self.status = status
        self.data = {"code": code, "message": message}
        if detail is not None:
            self.data["detail"] = detail
        if raw is not None:
            self.data["raw"] = str(raw)


def invalid(message, detail=None):
    return Fault("GRAPH_INVALID", message, detail)


def inside(base, name):
    root = Path(base).resolve()
    path = (root / name).resolve()
    if root not in path.parents or (
        os.name == "nt"
        and (
            ":" in str(path)[2:]
            or any(
                part.rstrip(". ") != part
                or (os.path.isreserved(part) if hasattr(os.path, "isreserved") else Path(part).is_reserved())
                for part in path.parts[1:]
            )
        )
    ):
        raise invalid("路径超出允许目录或文件名无效", str(name))
    return path


class Config:
    def __init__(self):
        self.data = Path(os.getenv("YJ_DATA", Path(os.getenv("LOCALAPPDATA", ".")) / "YingJing")).resolve()
        self.output = Path(os.getenv("YJ_OUTPUT", self.data / "output")).resolve()
        self.temp = Path(os.getenv("YJ_TEMP", self.data / "temp")).resolve()
        self.assets = self.data / "assets"
        self.models = Path(os.getenv("YJ_MODELS", r"D:\大模型\02-ComfyUI")).resolve()
        self.comfy = Path(os.getenv("YJ_COMFY", r"D:\ComfyUI\ComfyUI")).resolve()
        self.url = "http://127.0.0.1:" + str(int(os.getenv("YJ_COMFY_PORT", "8188")))
        self.ff = os.getenv("YJ_FFMPEG") or shutil.which("ffmpeg") or r"D:\软件\ffmpeg\bin\ffmpeg.exe"
        self.probe = str(Path(self.ff).with_name("ffprobe" + Path(self.ff).suffix))
        self.threads = max(1, min(32, int(os.getenv("YJ_THREADS", "8"))))
        self.parallel = max(1, min(8, int(os.getenv("YJ_DOWNLOADS", "2"))))
        self.chunk = 32 * 1024**2
        for p in (self.data, self.output, self.assets, self.temp):
            p.mkdir(parents=True, exist_ok=True)


class Store:
    def __init__(self, root):
        self.path = root / "yingjing.sqlite3"
        self.lock = threading.RLock()
        with closing(sqlite3.connect(self.path)) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute(
                "CREATE TABLE IF NOT EXISTS records (kind TEXT, id TEXT, value TEXT, PRIMARY KEY(kind,id))"
            )
            db.commit()

    def query(self, sql, params):
        with self.lock, closing(sqlite3.connect(self.path, timeout=30)) as db, db:
            return db.execute(sql, params).fetchall()

    def put(self, kind, key, obj):
        self.query(
            "INSERT OR REPLACE INTO records VALUES(?,?,?)", (kind, key, json.dumps(obj, ensure_ascii=False))
        )

    def get(self, kind, key, required=True):
        rows = self.query("SELECT value FROM records WHERE kind=? AND id=?", (kind, key))
        if rows:
            return json.loads(rows[0][0])
        if required:
            raise Fault("INTERNAL", "记录不存在", key, status=404)

    def all(self, kind):
        return [
            json.loads(v)
            for (v,) in self.query("SELECT value FROM records WHERE kind=? ORDER BY rowid DESC", (kind,))
        ]

    def remove(self, kind, key):
        self.query("DELETE FROM records WHERE kind=? AND id=?", (kind, key))


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def atomic(path, content):
    tmp = inside(path.parent, "." + uid() + ".tmp")
    try:
        with tmp.open("x", encoding="utf-8", newline="\n") as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)
