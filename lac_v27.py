# -*- coding: utf-8 -*-
"""LAC 2.7 增强模块：SQLite 存储/自动备份、自检、更新校验与回滚、自动调优、知识库评测/
断点续跑/监听、技能生态、工具插件、模型兼容、搜索与网页增强、系统诊断。

通过 install(Api, G) 挂载到 app.py 的 Api 类，尽量采用包装方式，不破坏 2.6 已有功能。"""
import base64
import copy
import hashlib
import hmac
import io
import json
import logging
import os
import platform
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import uuid
import zipfile
from pathlib import Path

import requests

V27_VERSION = "2.7.0"


def _safe_json_load(path, default):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except Exception:
        return default


def _atomic_write(path, data):
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + f".tmp{os.getpid()}")
    if isinstance(data, (dict, list)):
        tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    else:
        tmp.write_bytes(data)
    os.replace(tmp, p)


def _fmt_bytes(n):
    try:
        n = float(n or 0)
        for u in ("B", "KB", "MB", "GB", "TB"):
            if n < 1024 or u == "TB":
                return (f"{n:.0f} {u}" if u in ("B", "KB") else f"{n:.1f} {u}")
            n /= 1024.0
    except Exception:
        pass
    return "0 B"


# ---------------------------------------------------------------------- #
# CPU 拓扑识别：推荐纯 CPU 线程数 = 性能核（P 核）数量；AMD 取物理核心数
# ---------------------------------------------------------------------- #
_CPU_TOPO_CACHE = None


def _win_processor_efficiency_classes():
    """用 GetLogicalProcessorInformationEx(RelationProcessorCore) 统计各 EfficiencyClass 的物理核心数。
    Intel 大小核（12 代及以后）中性能核 EfficiencyClass 更高（通常为 1），能效核为 0；
    非大小核 CPU 只有同一个档位。失败返回 {}。"""
    if os.name != "nt":
        return {}
    try:
        import ctypes
        import struct
        k = ctypes.windll.kernel32
        n = ctypes.c_ulong(0)
        k.GetLogicalProcessorInformationEx(0, None, ctypes.byref(n))
        if not n.value:
            return {}
        buf = ctypes.create_string_buffer(n.value)
        if not k.GetLogicalProcessorInformationEx(0, buf, ctypes.byref(n)):
            return {}
        b = buf.raw
        off = 0
        counts = {}
        blen = len(b)
        while off + 8 <= blen:
            rel, sz = struct.unpack_from("<II", b, off)
            if rel == 0 and sz >= 10 and off + 10 <= blen:  # RelationProcessorCore
                eff = struct.unpack_from("<B", b, off + 9)[0]  # Processor.EfficiencyClass
                counts[eff] = counts.get(eff, 0) + 1
            if sz <= 0:
                break
            off += sz
        return counts
    except Exception:
        return {}


def _cpu_vendor_and_name():
    name = ""
    ident = ""
    if os.name == "nt":
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k:
                try:
                    name = str(winreg.QueryValueEx(k, "ProcessorNameString")[0] or "").strip()
                except Exception:
                    name = ""
                try:
                    ident = str(winreg.QueryValueEx(k, "Identifier")[0] or "").strip()
                except Exception:
                    ident = ""
        except Exception:
            pass
    if not name:
        try:
            name = platform.processor() or ""
        except Exception:
            name = ""
    txt = (name + " " + ident + " " + str(platform.processor() or "")).lower()
    if "authenticamd" in txt or "amd" in txt:
        vendor = "amd"
    elif "genuineintel" in txt or "intel" in txt:
        vendor = "intel"
    else:
        vendor = "unknown"
    return vendor, name or "CPU"


def _detect_cpu_topology_v27():
    """返回 CPU 拓扑与推荐线程数（结果进程内缓存）。
    规则：Intel 有大小核 → 取性能核（P 核）数量；AMD → 直接取物理核心数；
    Intel 非大小核 → 取物理核心数；无法识别时回退物理核心数。"""
    global _CPU_TOPO_CACHE
    if _CPU_TOPO_CACHE:
        return dict(_CPU_TOPO_CACHE)
    logical = 0
    physical = 0
    try:
        import psutil
        logical = int(psutil.cpu_count(logical=True) or 0)
        physical = int(psutil.cpu_count(logical=False) or 0)
    except Exception:
        pass
    if not logical:
        logical = int(os.cpu_count() or 4)
    if not physical:
        physical = logical
    vendor, name = _cpu_vendor_and_name()
    classes = _win_processor_efficiency_classes() if vendor == "intel" else {}
    p_cores = physical
    e_cores = 0
    if vendor == "amd":
        rec = physical
        reason = f"AMD 处理器：按物理核心数推荐（{physical} 核）"
    elif len(classes) >= 2:
        max_eff = max(classes)
        p_cores = int(classes.get(max_eff) or physical)
        e_cores = int(sum(v for k, v in classes.items() if k != max_eff))
        if not (0 < p_cores <= physical):
            p_cores, e_cores = physical, 0
        rec = p_cores
        if e_cores > 0:
            reason = f"Intel 大小核：取性能核（P 核）数量 {p_cores} 个（另有能效核 E 核 {e_cores} 个）"
        else:
            reason = f"按物理核心数推荐（{physical} 核）"
    elif vendor == "intel":
        rec = physical
        reason = f"Intel 处理器：无大小核区分，按物理核心数推荐（{physical} 核）"
    else:
        rec = physical
        reason = f"按物理核心数推荐（{physical} 核）"
    try:
        rec = int(rec or physical or 1)
    except Exception:
        rec = physical or 1
    rec = max(1, min(rec, logical))
    out = {
        "vendor": vendor,
        "vendor_label": "AMD" if vendor == "amd" else ("Intel" if vendor == "intel" else "CPU"),
        "cpu_name": name,
        "physical_cores": int(physical),
        "logical_threads": int(logical),
        "performance_cores": int(p_cores),
        "efficiency_cores": int(e_cores),
        "recommended_threads": rec,
        "recommendation_reason": reason,
    }
    _CPU_TOPO_CACHE = dict(out)
    return out


class V27Store:
    """SQLite 主存储：设置/对话/消息全文索引 + 自动备份。原 JSON 文件继续保留作兼容与恢复用途。"""

    def __init__(self, data_dir: Path, logger=None):
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.data_dir / "lac.db"
        self.logger = logger or logging.getLogger("lac.v27")
        self._lock = threading.RLock()
        self._fts = False
        self._conn = None
        try:
            self._open()
        except Exception:
            self.logger.exception("open sqlite failed")

    def _open(self):
        with self._lock:
            conn = sqlite3.connect(str(self.db_path), timeout=15, check_same_thread=False)
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=NORMAL")
            conn.execute("PRAGMA busy_timeout=8000")
            self._conn = conn
            self._migrate()

    def _migrate(self):
        c = self._conn
        c.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)")
        c.execute("CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id=1), json TEXT NOT NULL, updated_at REAL)")
        c.execute("CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, seq INTEGER, title TEXT, updated_at REAL, data TEXT NOT NULL)")
        c.execute("CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, conv_id TEXT, idx INTEGER, role TEXT, content TEXT, created_at REAL)")
        c.execute("CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conv_id)")
        try:
            c.execute("CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(msg_id UNINDEXED, conv_id UNINDEXED, content, tokenize='trigram')")
            self._fts = True
        except Exception:
            try:
                c.execute("CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(msg_id UNINDEXED, conv_id UNINDEXED, content)")
                self._fts = True
            except Exception:
                self._fts = False
        cur = c.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
        ver = int(cur[0]) if cur and str(cur[0]).isdigit() else 0
        if ver < 1:
            c.execute("INSERT OR REPLACE INTO meta(key,value) VALUES('schema_version','1')")
        c.commit()

    # ---------- 设置 ----------
    def save_settings(self, obj):
        try:
            raw = json.dumps(obj, ensure_ascii=False)
            with self._lock:
                self._conn.execute("INSERT OR REPLACE INTO settings(id,json,updated_at) VALUES(1,?,?)", (raw, time.time()))
                self._conn.commit()
            return True
        except Exception:
            self.logger.exception("sqlite save_settings failed")
            return False

    def load_settings(self):
        try:
            with self._lock:
                row = self._conn.execute("SELECT json,updated_at FROM settings WHERE id=1").fetchone()
            if row:
                return json.loads(row[0]), float(row[1] or 0)
        except Exception:
            pass
        return None, 0.0

    # ---------- 对话 ----------
    def save_conversations(self, convs):
        convs = convs if isinstance(convs, list) else []
        try:
            now = time.time()
            with self._lock:
                c = self._conn
                c.execute("DELETE FROM messages")
                if self._fts:
                    try:
                        c.execute("DELETE FROM messages_fts")
                    except Exception:
                        pass
                c.execute("DELETE FROM conversations")
                for seq, conv in enumerate(convs):
                    if not isinstance(conv, dict):
                        continue
                    cid = str(conv.get("id") or f"conv_{seq}")
                    title = str(conv.get("title") or "新对话")
                    upd = conv.get("updatedAt") or conv.get("updated_at") or 0
                    try:
                        upd = float(upd)
                    except Exception:
                        upd = 0.0
                    c.execute("INSERT OR REPLACE INTO conversations(id,seq,title,updated_at,data) VALUES(?,?,?,?,?)",
                              (cid, seq, title, upd, json.dumps(conv, ensure_ascii=False)))
                    msgs = conv.get("messages") if isinstance(conv.get("messages"), list) else []
                    for mi, m in enumerate(msgs):
                        if not isinstance(m, dict):
                            continue
                        mid = str(m.get("id") or f"{cid}_m{mi}")
                        role = str(m.get("role") or "")
                        content = str(m.get("content") or "")
                        # 只索引可读文本，去掉过长的 data URL 等
                        if len(content) > 400000:
                            content = content[:400000]
                        created = m.get("time") or m.get("time_ms") or 0
                        try:
                            created = float(created) / (1000.0 if created > 1e11 else 1.0)
                        except Exception:
                            created = 0.0
                        c.execute("INSERT OR REPLACE INTO messages(id,conv_id,idx,role,content,created_at) VALUES(?,?,?,?,?,?)",
                                  (mid, cid, mi, role, content, created))
                        if self._fts and content.strip():
                            try:
                                c.execute("INSERT INTO messages_fts(msg_id,conv_id,content) VALUES(?,?,?)", (mid, cid, content))
                            except Exception:
                                pass
                c.commit()
            return True
        except Exception:
            self.logger.exception("sqlite save_conversations failed")
            return False

    def load_conversations(self):
        try:
            with self._lock:
                rows = self._conn.execute("SELECT data FROM conversations ORDER BY seq ASC").fetchall()
            out = []
            for (data,) in rows or []:
                try:
                    out.append(json.loads(data))
                except Exception:
                    pass
            return out
        except Exception:
            return []

    def search_messages(self, query, limit=60):
        q = str(query or "").strip()
        limit = max(1, min(int(limit or 60), 200))
        if not q:
            return []
        hits = []
        try:
            with self._lock:
                c = self._conn
                rows = []
                if self._fts and len(q) >= 3:
                    try:
                        fq = '"' + q.replace('"', ' ') + '"'
                        rows = c.execute(
                            "SELECT m.id,m.conv_id,m.role,m.content,m.created_at,cv.title FROM messages_fts f "
                            "JOIN messages m ON m.id=f.msg_id LEFT JOIN conversations cv ON cv.id=m.conv_id "
                            "WHERE messages_fts MATCH ? ORDER BY rank LIMIT ?", (fq, limit * 2)).fetchall()
                    except Exception:
                        rows = []
                if not rows:
                    like = "%" + q.replace("%", "\\%").replace("_", "\\_") + "%"
                    rows = c.execute(
                        "SELECT m.id,m.conv_id,m.role,m.content,m.created_at,cv.title FROM messages m "
                        "LEFT JOIN conversations cv ON cv.id=m.conv_id "
                        "WHERE m.content LIKE ? ESCAPE '\\' ORDER BY m.created_at DESC LIMIT ?",
                        (like, limit * 2)).fetchall()
            seen = set()
            ql = q.lower()
            for mid, cid, role, content, created, title in rows:
                if mid in seen:
                    continue
                seen.add(mid)
                low = (content or "").lower()
                pos = low.find(ql)
                if pos < 0:
                    snippet = (content or "")[:220]
                else:
                    a = max(0, pos - 70)
                    b = min(len(content), pos + len(q) + 150)
                    snippet = ("…" if a else "") + content[a:b] + ("…" if b < len(content) else "")
                hits.append({"conv_id": cid, "conv_title": title or "新对话", "msg_id": mid, "role": role,
                             "snippet": snippet, "time": created or 0})
                if len(hits) >= limit:
                    break
        except Exception:
            self.logger.exception("search_messages failed")
        return hits

    # ---------- 状态/维护 ----------
    def status(self):
        st = {"db_path": str(self.db_path), "schema_version": 0, "size": 0, "conversations": 0,
              "messages": 0, "fts": self._fts, "ok": False, "error": ""}
        try:
            with self._lock:
                c = self._conn
                row = c.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
                st["schema_version"] = int(row[0]) if row else 0
                st["conversations"] = int(c.execute("SELECT COUNT(*) FROM conversations").fetchone()[0])
                st["messages"] = int(c.execute("SELECT COUNT(*) FROM messages").fetchone()[0])
                qc = c.execute("PRAGMA quick_check").fetchone()[0]
                st["ok"] = str(qc).lower() == "ok"
                st["error"] = "" if st["ok"] else str(qc)
            st["size"] = self.db_path.stat().st_size if self.db_path.exists() else 0
        except Exception as e:
            st["error"] = str(e)
        return st

    def sync_from_json(self):
        """用 JSON 文件重建 SQLite（恢复备份/手工替换 JSON 后调用）。"""
        try:
            settings = _safe_json_load(self.data_dir / "settings.json", None)
            convs = _safe_json_load(self.data_dir / "conversations.json", None)
            if isinstance(settings, dict):
                self.save_settings(settings)
            if isinstance(convs, list):
                self.save_conversations(convs)
            return True
        except Exception:
            self.logger.exception("sync_from_json failed")
            return False

    def backup_db(self, dest_dir: Path, keep: int = 7, kind="auto"):
        dest_dir = Path(dest_dir)
        dest_dir.mkdir(parents=True, exist_ok=True)
        ts = time.strftime("%Y%m%d-%H%M%S")
        out = dest_dir / f"{kind}-{ts}.zip"
        tmpdb = dest_dir / f".lac-{ts}.db"
        try:
            with self._lock:
                dst = sqlite3.connect(str(tmpdb))
                self._conn.backup(dst)
                dst.close()
            with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
                z.write(tmpdb, "lac.db")
                for name in ("settings.json", "conversations.json", "usage_stats.json", "skills_chains.json"):
                    p = self.data_dir / name
                    if p.exists():
                        z.write(p, name)
                z.writestr("backup_meta.json", json.dumps({
                    "kind": kind, "created_at": time.time(), "version": V27_VERSION,
                    "schema_version": 1,
                }, ensure_ascii=False))
            try:
                tmpdb.unlink()
            except Exception:
                pass
            # 清理旧备份
            backups = sorted(dest_dir.glob(f"{kind}-*.zip"), key=lambda p: p.stat().st_mtime, reverse=True)
            for old in backups[max(1, int(keep or 7)):]:
                try:
                    old.unlink()
                except Exception:
                    pass
            self.set_meta("last_backup_at", str(time.time()))
            self.set_meta("last_backup_path", str(out))
            return {"ok": True, "path": str(out), "size": out.stat().st_size, "name": out.name}
        except Exception as e:
            try:
                if tmpdb.exists():
                    tmpdb.unlink()
            except Exception:
                pass
            self.logger.exception("backup_db failed")
            return {"ok": False, "error": str(e)}

    def set_meta(self, key, value):
        try:
            with self._lock:
                self._conn.execute("INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)", (str(key), str(value)))
                self._conn.commit()
        except Exception:
            pass

    def get_meta(self, key, default=""):
        try:
            with self._lock:
                row = self._conn.execute("SELECT value FROM meta WHERE key=?", (str(key),)).fetchone()
            return row[0] if row else default
        except Exception:
            return default

    def close(self):
        try:
            self._conn.close()
        except Exception:
            pass


def install(Api, G):
    logger = G.get("logger") or logging.getLogger("lac.v27")
    DATA_DIR = Path(G["DATA_DIR"])
    orig_js_call = G.get("js_call")

    def js_call(win, fn, arg):
        try:
            return orig_js_call(win, fn, arg)
        except Exception:
            return None

    v27_defaults = {
        "v27_schema": 1,
        "auto_backup_enabled": True,
        "auto_backup_keep": 7,
        "auto_backup_interval_hours": 24,
        "update_verify_hash": True,
        "update_allow_unverified": False,
        "auto_tune_last": {},
        "json_output_mode": False,
        "json_schema_text": "",
        "openai_responses_mode": False,
        "custom_shortcuts": {"palette": "Ctrl+Shift+P", "search_all": "Ctrl+Shift+F", "new_chat": "Ctrl+Shift+N", "toggle_cpu": ""},
        "crash_report_opt_in": False,
        "custom_search_url": "",
        "custom_search_key": "",
        "custom_search_name": "Querit / 自定义搜索",
        "custom_search_provider": "",
        "kb_watch_enabled": True,
        "kb_watch_interval": 90,
        "kb_resume_on_start": True,
        "long_conv_collapse": True,
        "web_cache_persist": True,
        "plugins_enabled": True,
        "skill_registry_url": "https://raw.githubusercontent.com/lac6082/LAC/main/skill_registry.json",
    }
    orig_default_settings = G.get("default_settings")

    def default_settings_v27():
        s = dict(orig_default_settings()) if orig_default_settings else {}
        for k, v in v27_defaults.items():
            s.setdefault(k, copy.deepcopy(v))
        return s

    G["default_settings"] = default_settings_v27
    try:
        G["DEFAULT_SETTINGS"].update({k: copy.deepcopy(v) for k, v in v27_defaults.items()})
    except Exception:
        pass
    # 新增密钥走 DPAPI
    keys = tuple(G.get("SECRET_SETTING_KEYS") or ())
    for k in ("custom_search_key",):
        if k not in keys:
            keys = keys + (k,)
    G["SECRET_SETTING_KEYS"] = keys

    # 日志脱敏过滤器：避免密钥写进日志
    class _RedactFilter(logging.Filter):
        pat = re.compile(r"(sk-[A-Za-z0-9_\-]{8,}|Bearer\s+[A-Za-z0-9_\-\.]{8,}|ghp_[A-Za-z0-9]{10,})")

        def filter(self, record):
            try:
                msg = record.getMessage()
                if self.pat.search(msg):
                    record.msg = self.pat.sub("***REDACTED***", msg)
                    record.args = ()
            except Exception:
                pass
            return True

    try:
        if not any(getattr(f, "_lac_v27_redact", False) for f in logger.filters):
            rf = _RedactFilter()
            rf._lac_v27_redact = True
            logger.addFilter(rf)
    except Exception:
        pass

    # ------------------------------------------------------------------ #
    # 存储：__init__ / 持久化包装
    # ------------------------------------------------------------------ #
    orig_init = Api.__init__
    orig_persist = Api._persist_settings
    orig_save_convs = Api.save_conversations
    orig_restore_backup = getattr(Api, "restore_backup", None)

    def __init_v27(self, *a, **kw):
        orig_init(self, *a, **kw)
        changed = False
        for k, v in v27_defaults.items():
            if k not in self._settings:
                self._settings[k] = copy.deepcopy(v)
                changed = True
        store = V27Store(Path(G["DATA_DIR"]), logger)
        self._v27_store = store
        self._v27_data_dir = str(G["DATA_DIR"])
        self._v27_cache_ttl = G.get("WEB_SEARCH_CACHE_TTL", 600)
        # 如果 SQLite 比 JSON 新，以 SQLite 为准（WAL 原子提交保障不会写坏）
        try:
            db_set, db_ts = store.load_settings()
            sf = Path(G.get("SETTINGS_FILE") or (DATA_DIR / "settings.json"))
            if isinstance(db_set, dict) and db_ts > (sf.stat().st_mtime if sf.exists() else 0) + 0.5:
                db_set.setdefault("v27_schema", 1)
                for k, v in v27_defaults.items():
                    db_set.setdefault(k, copy.deepcopy(v))
                self._settings = db_set
            else:
                store.save_settings(self._settings)
            db_convs = store.load_conversations()
            cf = Path(G.get("CHATS_FILE") or (DATA_DIR / "conversations.json"))
            if db_convs and cf.exists() and store.get_meta("conversations_saved_at") and float(store.get_meta("conversations_saved_at") or 0) > cf.stat().st_mtime + 0.5:
                self._conversations = db_convs
            else:
                store.save_conversations(self._conversations or [])
        except Exception:
            logger.exception("v27 sqlite init sync failed")
        if changed:
            try:
                orig_persist(self, self._settings)
            except Exception:
                pass
        # 后台：自动备份 + 待恢复更新检查 + 知识库断点续跑 + 文件夹监听
        try:
            threading.Thread(target=_v27_startup_tasks, args=(self,), daemon=True).start()
        except Exception:
            pass

    def _v27_startup_tasks(api):
        try:
            time.sleep(3.0)
            _auto_backup_maybe(api)
            _update_startup_check(api)
            _kb_resume_and_watch_init(api)
            _web_cache_load(api)
        except Exception:
            logger.exception("v27 startup tasks failed")

    def _persist_settings_v27(self, s):
        res = orig_persist(self, s)
        try:
            st = getattr(self, "_v27_store", None)
            if st is not None:
                st.save_settings(s)
        except Exception:
            logger.exception("v27 sqlite persist failed")
        return res

    def save_conversations_v27(self, conversations):
        res = orig_save_convs(self, conversations)
        try:
            st = getattr(self, "_v27_store", None)
            if st is not None:
                st.save_conversations(conversations or [])
                st.set_meta("conversations_saved_at", str(time.time()))
        except Exception:
            logger.exception("v27 sqlite conversations failed")
        return res

    def restore_backup_v27(self, *a, **kw):
        res = orig_restore_backup(self, *a, **kw) if orig_restore_backup else {"ok": False, "error": "不可用"}
        try:
            if isinstance(res, dict) and res.get("ok"):
                st = getattr(self, "_v27_store", None)
                if st is not None:
                    st.sync_from_json()
        except Exception:
            logger.exception("v27 restore sync failed")
        return res

    Api.__init__ = __init_v27
    Api._persist_settings = _persist_settings_v27
    Api.save_conversations = save_conversations_v27
    if orig_restore_backup:
        Api.restore_backup = restore_backup_v27

    # ------------------------------------------------------------------ #
    # SQLite：状态 / 全文搜索 / 自动备份 / 备份列表与回滚
    # ------------------------------------------------------------------ #
    def storage_status(self):
        st = getattr(self, "_v27_store", None)
        try:
            status = st.status() if st else {"ok": False, "error": "存储未初始化"}
            if st:
                status["last_backup_at"] = st.get_meta("last_backup_at", "")
                status["last_backup_path"] = st.get_meta("last_backup_path", "")
            return {"ok": True, **status}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def search_messages_v27(self, query, limit=60):
        try:
            st = getattr(self, "_v27_store", None)
            hits = st.search_messages(query, limit=limit) if st else []
            return {"ok": True, "query": query, "hits": hits, "total": len(hits)}
        except Exception as e:
            return {"ok": False, "error": str(e), "hits": []}

    def _backups_dir(self):
        d = Path(G["DATA_DIR"]) / "backups"
        d.mkdir(parents=True, exist_ok=True)
        return d

    def _auto_backup_maybe(self, force=False):
        try:
            if not force and self._settings.get("auto_backup_enabled", True) is False:
                return {"ok": True, "skipped": True}
            st = getattr(self, "_v27_store", None)
            if st is None:
                return {"ok": False, "error": "存储未初始化"}
            bdir = self._backups_dir() / "auto"
            keep = int(self._settings.get("auto_backup_keep") or 7)
            hours = float(self._settings.get("auto_backup_interval_hours") or 24)
            last = float(st.get_meta("last_backup_at", "0") or 0)
            if not force and last and (time.time() - last) < max(0.05, hours) * 3600:
                return {"ok": True, "skipped": True, "last": last}
            res = st.backup_db(bdir, keep=keep, kind="auto")
            if res.get("ok"):
                logger.info("auto backup ok: %s (%s)", res.get("name"), _fmt_bytes(res.get("size")))
            return res
        except Exception as e:
            logger.exception("auto backup failed")
            return {"ok": False, "error": str(e)}

    def auto_backup_now(self):
        return _auto_backup_maybe(self, force=True)

    def list_backups_v27(self):
        try:
            out = []
            for sub in ("auto", "pre-restore"):
                d = self._backups_dir() / sub
                if not d.exists():
                    continue
                for p in d.glob("*.zip"):
                    try:
                        stt = p.stat()
                        out.append({"name": p.name, "path": str(p), "size": stt.st_size, "time": stt.st_mtime,
                                    "kind": sub})
                    except Exception:
                        pass
            # 也列出 lac_ext 在 backups 根目录/旧目录中的 pre-restore zip
            for p in self._backups_dir().glob("*.zip"):
                try:
                    stt = p.stat()
                    out.append({"name": p.name, "path": str(p), "size": stt.st_size, "time": stt.st_mtime, "kind": "manual"})
                except Exception:
                    pass
            out.sort(key=lambda x: x.get("time") or 0, reverse=True)
            return {"ok": True, "backups": out[:60]}
        except Exception as e:
            return {"ok": False, "error": str(e), "backups": []}

    def restore_backup_path_v27(self, path):
        """恢复指定备份（支持 2.6 完整备份 zip 与 2.7 SQLite 自动备份 zip），失败自动回滚。"""
        try:
            src = Path(str(path or ""))
            if not src.exists():
                return {"ok": False, "error": "备份文件不存在"}
            st = getattr(self, "_v27_store", None)
            # 先记录恢复前状态，失败时回滚
            pre = st.backup_db(self._backups_dir() / "pre-restore", keep=30, kind="pre-restore") if st else {"ok": False}
            try:
                with zipfile.ZipFile(src) as z:
                    names = set(z.namelist())
                    has_db = "lac.db" in names
                    if has_db:
                        tmp = Path(tempfile.mktemp(suffix=".db"))
                        tmp.write_bytes(z.read("lac.db"))
                        # 校验后替换数据库并同步 JSON
                        chk = sqlite3.connect(str(tmp))
                        qc = chk.execute("PRAGMA quick_check").fetchone()[0]
                        chk.close()
                        if str(qc).lower() != "ok":
                            tmp.unlink(missing_ok=True)
                            raise RuntimeError("备份中的数据库校验失败：" + str(qc))
                        self.close_v27_store()
                        shutil.copy2(tmp, st.db_path)
                        tmp.unlink(missing_ok=True)
                        st._open()
                        db_conv = st.load_conversations()
                        db_set, _ = st.load_settings()
                        if isinstance(db_set, dict):
                            _atomic_write(DATA_DIR / "settings.json", db_set)
                        if db_conv:
                            _atomic_write(DATA_DIR / "conversations.json", db_conv)
                        for nm in ("usage_stats.json", "skills_chains.json"):
                            if nm in names:
                                (DATA_DIR / nm).write_bytes(z.read(nm))
                    else:
                        # 2.6 格式 zip：含 settings.json/conversations.json 等
                        core = {"settings.json", "conversations.json", "usage_stats.json", "skills_chains.json"}
                        any_file = False
                        for nm in names:
                            base = Path(nm).name
                            if base in core and "/" not in nm.strip("/"):
                                (DATA_DIR / base).write_bytes(z.read(nm))
                                any_file = True
                        # 知识库索引文件（若有）原样解到 DATA_DIR
                        for nm in names:
                            if nm.startswith("kb_index/") and not nm.endswith("/"):
                                target = DATA_DIR / nm
                                target.parent.mkdir(parents=True, exist_ok=True)
                                target.write_bytes(z.read(nm))
                        if not any_file:
                            raise RuntimeError("不是有效的 LAC 备份（缺少 lac.db 或 settings.json）")
                        if st:
                            st.sync_from_json()
            except Exception as e:
                # 回滚到 pre-restore
                try:
                    if pre.get("ok") and pre.get("path"):
                        with zipfile.ZipFile(pre["path"]) as z2:
                            if "lac.db" in z2.namelist():
                                tmp2 = Path(tempfile.mktemp(suffix=".db"))
                                tmp2.write_bytes(z2.read("lac.db"))
                                self.close_v27_store()
                                shutil.copy2(tmp2, st.db_path)
                                tmp2.unlink(missing_ok=True)
                                st._open()
                except Exception:
                    logger.exception("rollback after restore failure failed")
                return {"ok": False, "error": f"恢复失败，已回滚：{e}", "rolled_back": True}
            return {"ok": True, "reload": True, "from": src.name, "pre_backup": pre.get("path", "")}
        except Exception as e:
            logger.exception("restore_backup_path_v27 failed")
            return {"ok": False, "error": str(e)}

    def restore_latest_auto_backup_v27(self):
        r = self.list_backups_v27()
        for b in r.get("backups", []):
            if b.get("kind") == "auto":
                return self.restore_backup_path_v27(b["path"])
        return {"ok": False, "error": "没有自动备份可恢复"}

    def close_v27_store(self):
        st = getattr(self, "_v27_store", None)
        if st:
            try:
                st.close()
            except Exception:
                pass

    Api.storage_status = storage_status
    Api._backups_dir = _backups_dir
    Api.search_messages_v27 = search_messages_v27
    Api.auto_backup_now = auto_backup_now
    Api.list_backups_v27 = list_backups_v27
    Api.restore_backup_path_v27 = restore_backup_path_v27
    Api.restore_latest_auto_backup_v27 = restore_latest_auto_backup_v27
    Api.close_v27_store = close_v27_store

    # ------------------------------------------------------------------ #
    # 启动自检
    # ------------------------------------------------------------------ #
    def self_check_v27(self, include_ollama=True):
        items = []

        def add(name, status, detail, hint=""):
            items.append({"name": name, "status": status, "detail": str(detail), "hint": hint})

        # 1) 数据目录可写
        try:
            probe = DATA_DIR / f".v27_write_test_{os.getpid()}"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink()
            add("数据目录写入", "ok", str(DATA_DIR))
        except Exception as e:
            add("数据目录写入", "error", str(e), "请检查数据目录权限或磁盘是否只读")
        # 2) 磁盘空间
        try:
            du = shutil.disk_usage(str(DATA_DIR))
            free_gb = du.free / (1024 ** 3)
            if free_gb < 0.5:
                add("可用磁盘空间", "error", f"{free_gb:.2f} GB 可用", "磁盘空间不足 500MB，备份/更新/模型文件可能失败")
            elif free_gb < 2:
                add("可用磁盘空间", "warn", f"{free_gb:.2f} GB 可用", "建议至少保留 2GB 空间用于模型与更新")
            else:
                add("可用磁盘空间", "ok", f"{free_gb:.1f} GB 可用")
        except Exception as e:
            add("可用磁盘空间", "warn", str(e))
        # 3) SQLite
        try:
            st = getattr(self, "_v27_store", None)
            stat = st.status() if st else {"ok": False, "error": "未初始化"}
            if stat.get("ok"):
                add("SQLite 数据库", "ok", f"v{stat.get('schema_version')} · {stat.get('conversations')} 对话 / {stat.get('messages')} 消息 · {_fmt_bytes(stat.get('size'))} · WAL")
            else:
                add("SQLite 数据库", "error", stat.get("error") or "检查失败", "可尝试从「数据备份」恢复或查看日志")
        except Exception as e:
            add("SQLite 数据库", "error", str(e))
        # 4) 最近备份
        try:
            st = getattr(self, "_v27_store", None)
            last = float((st.get_meta("last_backup_at", "0") if st else 0) or 0)
            if not self._settings.get("auto_backup_enabled", True):
                add("自动备份", "warn", "自动备份已关闭", "建议在设置里开启每日自动备份")
            elif last and time.time() - last < 48 * 3600:
                add("自动备份", "ok", f"最近 {time.strftime('%Y-%m-%d %H:%M', time.localtime(last))}")
            else:
                add("自动备份", "warn", "尚无 48 小时内的自动备份", "可在设置中点击「立即自动备份」；启动后也会自动创建")
        except Exception as e:
            add("自动备份", "warn", str(e))
        # 5) WebView2 / Edge
        try:
            if os.name == "nt":
                ok = False
                detail = ""
                try:
                    import winreg
                    guids = [r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
                             r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"]
                    for gu in guids:
                        for root in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
                            try:
                                with winreg.OpenKey(root, gu) as k:
                                    pv, _ = winreg.QueryValueEx(k, "pv")
                                    if pv:
                                        ok = True
                                        detail = f"WebView2 Runtime {pv}"
                                        break
                            except Exception:
                                pass
                        if ok:
                            break
                except Exception:
                    pass
                if not ok:
                    for p in (r"C:\Program Files (x86)\Microsoft\EdgeWebView\Application", r"C:\Program Files\Microsoft\EdgeWebView\Application"):
                        if Path(p).exists():
                            ok = True
                            detail = p
                            break
                add("WebView2 运行时", "ok" if ok else "warn", detail or ("未在注册表发现" if not ok else detail),
                    "" if ok else "如界面空白/无法启动，请安装 Microsoft Edge WebView2 Runtime")
            else:
                add("WebView2 运行时", "ok", "非 Windows 系统跳过")
        except Exception as e:
            add("WebView2 运行时", "warn", str(e))
        # 6) 更新状态 / 回滚
        try:
            ur = _update_status_for_check(self)
            if ur.get("pending_rollback"):
                add("自动更新", "warn", f"上次更新到 v{ur.get('pending_new') or '?'} 尚未完成", "可在设置 → 系统与更新 点击「回滚到更新前版本」")
            else:
                add("自动更新", "ok", f"当前 v{G.get('APP_VERSION')}")
        except Exception as e:
            add("自动更新", "warn", str(e))
        # 7) Ollama 与当前模型
        if include_ollama:
            try:
                r = self._session.get(self._url("/api/tags"), timeout=4)
                if r.status_code == 200:
                    models = (r.json() or {}).get("models") or []
                    names = {m.get("name") for m in models}
                    add("Ollama 连接", "ok", f"{len(models)} 个模型 · {self._url('')}")
                    cm = str(self._settings.get("chat_model") or "")
                    if cm and not cm.startswith("api|") and cm not in names:
                        add("当前对话模型", "warn", f"未找到 {cm}", "模型可能未下载或被删除，请重新选择模型")
                    elif cm:
                        add("当前对话模型", "ok", cm)
                else:
                    add("Ollama 连接", "warn", f"HTTP {r.status_code}", "请确认 Ollama 已启动")
            except Exception as e:
                add("Ollama 连接", "warn", f"未连接：{str(e)[:80]}", "可启动 Ollama 或检查设置里的 Ollama 地址")
        errs = [x for x in items if x["status"] == "error"]
        warns = [x for x in items if x["status"] == "warn"]
        out = {"ok": not errs, "items": items, "errors": len(errs), "warnings": len(warns),
               "version": G.get("APP_VERSION"), "checked_at": time.time()}
        try:
            self._v27_selfcheck = out
        except Exception:
            pass
        return out

    def run_full_diagnostics_v27(self):
        out = {"ok": True}
        try:
            out["self_check"] = self.self_check_v27()
        except Exception as e:
            out["self_check"] = {"ok": False, "error": str(e)}
        try:
            if hasattr(self, "run_diagnostics"):
                out["diagnostics"] = self.run_diagnostics()
        except Exception as e:
            out["diagnostics"] = {"ok": False, "error": str(e)}
        try:
            out["storage"] = self.storage_status()
        except Exception as e:
            out["storage"] = {"ok": False, "error": str(e)}
        return out

    Api.self_check_v27 = self_check_v27
    Api.run_full_diagnostics_v27 = run_full_diagnostics_v27

    # ------------------------------------------------------------------ #
    # 自动更新：SHA256 校验 + 回滚点
    # ------------------------------------------------------------------ #
    def _update_dirs(self):
        d = Path(G["DATA_DIR"]) / "updates"
        (d / "rollback").mkdir(parents=True, exist_ok=True)
        return d

    def _fetch_expected_sha(self, rel_json, asset_name):
        """从 Release 资产 digest 或 SHA256SUMS.txt / <asset>.sha256 里取期望哈希。"""
        assets = rel_json.get("assets") or []
        for a in assets:
            if a.get("name") == asset_name:
                dg = str(a.get("digest") or "").strip().lower()
                if dg.startswith("sha256:"):
                    return dg.split(":", 1)[1].strip(), "GitHub digest"
        # SHA256SUMS.txt
        sum_asset = next((a for a in assets if str(a.get("name") or "").lower() in ("sha256sums.txt", "sha256sum.txt", "checksums.txt")), None)
        txt = ""
        if sum_asset and sum_asset.get("browser_download_url"):
            try:
                r = self._session.get(sum_asset["browser_download_url"], timeout=(5, 15), headers={"User-Agent": "LAC-updater"})
                if r.status_code == 200:
                    txt = r.text or ""
            except Exception:
                pass
        # <asset>.sha256
        if not txt:
            side = next((a for a in assets if str(a.get("name") or "").lower() == (asset_name + ".sha256").lower()), None)
            if side and side.get("browser_download_url"):
                try:
                    r = self._session.get(side["browser_download_url"], timeout=(5, 15), headers={"User-Agent": "LAC-updater"})
                    if r.status_code == 200:
                        txt = r.text or ""
                except Exception:
                    pass
        for line in txt.splitlines():
            parts = line.strip().split()
            if len(parts) >= 2 and parts[-1].lstrip("*").lower() == asset_name.lower():
                h = parts[0].strip().lower()
                if re.fullmatch(r"[0-9a-f]{64}", h):
                    return h, "校验文件"
            if len(parts) == 1 and re.fullmatch(r"[0-9a-fA-F]{64}", parts[0].strip()):
                return parts[0].strip().lower(), "校验文件"
        return "", ""

    def _sha256_file(path):
        h = hashlib.sha256()
        with open(path, "rb") as f:
            for chunk in iter(lambda: f.read(1024 * 1024), b""):
                h.update(chunk)
        return h.hexdigest()

    def _update_status_for_check(self):
        d = self._update_dirs()
        marker = d / "pending_update.json"
        info = _safe_json_load(marker, None) if marker.exists() else None
        cur = str(G.get("APP_VERSION") or "")
        pending = False
        newv = ""
        if isinstance(info, dict):
            newv = str(info.get("new_version") or "")
            # 新版本已成功启动 → 更新完成，清掉标记与旧回滚点（保留最近一个副本）
            try:
                if newv and _ver_tuple(cur) >= _ver_tuple(newv):
                    marker.unlink(missing_ok=True)
                    info = None
                else:
                    pending = True
            except Exception:
                pending = True
        rb = d / "rollback"
        backups = sorted(rb.glob("LAC-*.exe"), key=lambda p: p.stat().st_mtime, reverse=True) if rb.exists() else []
        return {"ok": True, "pending_rollback": pending, "pending_new": newv, "marker": str(marker) if pending else "",
                "rollback_files": [{"name": p.name, "path": str(p), "size": p.stat().st_size, "time": p.stat().st_mtime} for p in backups[:5]]}

    def _ver_tuple(v):
        nums = re.findall(r"\d+", str(v or ""))
        return tuple(int(x) for x in nums[:3]) if nums else (0,)

    def _update_startup_check(self):
        st = _update_status_for_check(self)
        if st.get("pending_rollback"):
            logger.warning("pending update rollback candidate: old=%s new=%s", G.get("APP_VERSION"), st.get("pending_new"))

    def update_status_v27(self):
        try:
            return _update_status_for_check(self)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def rollback_update_v27(self):
        """把安装前备份的旧版本 exe 换回当前位置（通过临时脚本在进程退出后替换并重启）。"""
        try:
            if not getattr(sys, "frozen", False):
                return {"ok": False, "error": "仅安装包/打包版本支持回滚更新"}
            st = _update_status_for_check(self)
            files = st.get("rollback_files") or []
            if not files:
                return {"ok": False, "error": "没有可用的更新前版本备份"}
            newest = Path(files[0]["path"])
            cur_exe = Path(sys.executable)
            d = self._update_dirs()
            ps = d / "rollback_apply.ps1"
            log = d / "rollback_apply.log"
            ps.write_text(
                "$ErrorActionPreference='Stop'\n"
                f"$cur='{str(cur_exe)}'\n$bak='{str(newest)}'\n"
                "Start-Sleep -Milliseconds 900\n"
                "for($i=0;$i -lt 30;$i++){ try { Copy-Item -LiteralPath $bak -Destination $cur -Force -ErrorAction Stop; break } catch { Start-Sleep -Milliseconds 500 } }\n"
                f"Start-Process -FilePath $cur\n", encoding="utf-8")
            subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ps)],
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), close_fds=True)
            try:
                if getattr(self, "_window", None) is not None:
                    self._window.destroy()
            except Exception:
                pass
            threading.Timer(0.8, lambda: os._exit(0), daemon=True).start()
            return {"ok": True, "rollback_to": newest.name, "restarting": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def download_and_install_update_v27(self):
        """在 2.6 下载安装基础上：下载到 .part，计算并核对 SHA256，保存旧版回滚副本后再启动安装。"""
        try:
            if not getattr(sys, "frozen", False):
                return {"ok": False, "error": "当前是源码运行模式，自动安装仅适用于安装包/exe 版本；请到 Release 手动下载"}
            chk = self.check_update()
            if not chk.get("ok"):
                return chk
            if not chk.get("has_update"):
                return {"ok": False, "error": "当前已是最新版本"}
            latest = str(chk.get("latest") or "")
            tag = "v" + latest
            hdr = {"User-Agent": "LAC-updater", "Accept": "application/vnd.github+json"}
            r = self._session.get(f"https://api.github.com/repos/lac6082/LAC/releases/tags/{tag}", headers=hdr, timeout=(6, 15))
            if r.status_code != 200:
                return {"ok": False, "error": f"获取版本信息失败 HTTP {r.status_code}", "url": chk.get("url")}
            rel = r.json() or {}
            assets = rel.get("assets") or []
            # 分享版固定 Lite 或完整版？根据当前 exe 名/大小无法判断，优先完整版，避免丢 OCR
            cands = [a for a in assets if re.search(r"LAC-Setup-.*\.exe$", str(a.get("name") or ""), re.I)]
            cands.sort(key=lambda a: (("lite" in str(a.get("name") or "").lower()), -(a.get("size") or 0)))
            if not cands:
                return {"ok": False, "error": "这个版本没有找到可自动安装的安装包，请到 Release 页面手动下载", "url": chk.get("url")}
            a = cands[0]
            aname = str(a.get("name") or f"LAC-Setup-{latest}.exe")
            total = int(a.get("size") or 0)
            d = self._update_dirs()
            tmp = d / f"LAC-update-{latest}.exe"
            part = d / f"LAC-update-{latest}.exe.part"
            expected, expected_src = self._fetch_expected_sha(rel, aname)
            verify = bool(self._settings.get("update_verify_hash", True))
            allow_unverified = bool(self._settings.get("update_allow_unverified", False))
            if verify and not expected and not allow_unverified:
                return {"ok": False, "error": f"该版本没有提供 {aname} 的 SHA256 校验值，已拒绝自动安装。可到 Release 页面手动下载，或在设置 → 系统与更新 中允许未校验更新。",
                        "url": chk.get("url")}
            win = self._window
            with self._session.get(a.get("browser_download_url"), headers={"User-Agent": "LAC-updater"}, stream=True, timeout=(10, 180)) as rr:
                if rr.status_code != 200:
                    return {"ok": False, "error": f"下载安装包失败 HTTP {rr.status_code}", "url": chk.get("url")}
                done = 0
                last_emit = 0
                with open(part, "wb") as f:
                    for chunk in rr.iter_content(131072):
                        if not chunk:
                            continue
                        f.write(chunk)
                        done += len(chunk)
                        if win is not None and time.time() - last_emit > 0.5:
                            last_emit = time.time()
                            js_call(win, "__updateEvent", {"type": "progress", "percent": int(done * 100 / total) if total else 0,
                                                          "done": done, "total": total})
            if total and done != total:
                part.unlink(missing_ok=True)
                return {"ok": False, "error": f"下载不完整（{done}/{total} 字节）"}
            actual = _sha256_file(part)
            if expected and not hmac.compare_digest(actual.lower(), expected.lower()):
                part.unlink(missing_ok=True)
                return {"ok": False, "error": f"SHA256 校验失败，已删除下载文件（期望 {expected[:12]}…，实际 {actual[:12]}…）"}
            if expected:
                logger.info("update %s sha256 verified from %s", aname, expected_src)
            # 回滚副本
            try:
                cur_exe = Path(sys.executable)
                rb = d / "rollback" / f"LAC-{G.get('APP_VERSION')}-{time.strftime('%Y%m%d-%H%M%S')}.exe"
                shutil.copy2(cur_exe, rb)
                # 保留最近 3 个
                olds = sorted((d / "rollback").glob("LAC-*.exe"), key=lambda p: p.stat().st_mtime, reverse=True)
                for x in olds[3:]:
                    x.unlink(missing_ok=True)
            except Exception:
                logger.exception("backup old exe for rollback failed")
            os.replace(part, tmp)
            _atomic_write(d / "pending_update.json", {"old_version": G.get("APP_VERSION"), "new_version": latest,
                                                       "asset": aname, "sha256": actual, "expected": expected or "",
                                                       "started_at": time.time()})
            if win is not None:
                js_call(win, "__updateEvent", {"type": "verified", "sha256": actual, "source": expected_src})
                js_call(win, "__updateEvent", {"type": "installing", "path": str(tmp)})
            subprocess.Popen([str(tmp), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], close_fds=True)
            return {"ok": True, "launched": True, "path": str(tmp), "version": latest,
                    "sha256": actual, "verified": bool(expected), "verify_source": expected_src or ("未校验（已允许）" if actual else "")}
        except Exception as e:
            logger.exception("download_and_install_update_v27 failed")
            return {"ok": False, "error": str(e)}

    def check_update_sha_manifest(self):
        """返回当前版本应随发布附带的校验文件信息（构建脚本使用，不影响 UI）。"""
        return {"ok": True, "version": V27_VERSION}

    Api.update_status_v27 = update_status_v27
    Api.rollback_update_v27 = rollback_update_v27
    Api.download_and_install_update = download_and_install_update_v27
    Api._fetch_expected_sha = _fetch_expected_sha
    Api._sha256_file = _sha256_file
    # 让模块内函数也能引用
    G["_v27_helpers"] = {"update_status_for_check": _update_status_for_check, "ver_tuple": _ver_tuple,
                         "auto_backup_maybe": _auto_backup_maybe, "fmt_bytes": _fmt_bytes}

    # ------------------------------------------------------------------ #
    # 纯 CPU 线程数：返回推荐值（性能核数量 / AMD 物理核心数）并允许手动设置
    # ------------------------------------------------------------------ #
    def cpu_threads_info_v27(self):
        try:
            topo = _detect_cpu_topology_v27()
            max_t = int(topo.get("logical_threads") or 1)
            try:
                cur = int(self._settings.get("cpu_threads") or 0)
            except Exception:
                cur = 0
            if cur < 0:
                cur = 0
            if cur > max_t:
                cur = max_t
            out = {"ok": True, "cpu_only": bool(self._settings.get("cpu_only")), "current_threads": cur,
                   "auto": cur == 0, "max_threads": max_t}
            out.update(topo)
            return out
        except Exception as e:
            logger.exception("cpu_threads_info_v27 failed")
            return {"ok": False, "error": str(e)}

    def set_cpu_threads_v27(self, threads):
        """设置纯 CPU 推理线程数（0 = 自动 / Ollama 默认；1..逻辑线程数）。
        纯 CPU 模式运行中修改时会卸载当前模型，下一次请求按新 num_thread 重新加载。"""
        try:
            topo = _detect_cpu_topology_v27()
            max_t = int(topo.get("logical_threads") or 1)
            try:
                t = int(threads)
            except Exception:
                return {"ok": False, "error": "线程数无效"}
            if t < 0:
                t = 0
            if t > max_t:
                t = max_t
            old = int(self._settings.get("cpu_threads") or 0)
            self._settings["cpu_threads"] = int(t)
            try:
                self._persist_settings(self._settings)
            except Exception:
                logger.exception("persist cpu_threads failed")
            reloading = bool(self._settings.get("cpu_only")) and old != t
            if reloading:
                try:
                    threading.Thread(target=self._apply_cpu_mode, args=(True,), daemon=True).start()
                except Exception:
                    logger.exception("apply cpu mode after threads change failed")
            info = cpu_threads_info_v27(self)
            info["changed"] = old != t
            info["reloading"] = reloading
            info["recommended_used"] = bool(t and t == int(topo.get("recommended_threads") or -1))
            return info
        except Exception as e:
            logger.exception("set_cpu_threads_v27 failed")
            return {"ok": False, "error": str(e)}

    Api.cpu_threads_info_v27 = cpu_threads_info_v27
    Api.set_cpu_threads_v27 = set_cpu_threads_v27

    # 设置弹窗里手动修改 cpu_threads 且当前为纯 CPU 模式时，也重新加载模型让线程数生效
    _orig_save_settings_v27 = getattr(Api, "save_settings", None)
    if _orig_save_settings_v27 and not getattr(_orig_save_settings_v27, "_v27_threads_wrapped", False):
        def save_settings_v27_threads(self, s):
            try:
                old_cpu = bool(self._settings.get("cpu_only"))
                old_t = int(self._settings.get("cpu_threads") or 0)
            except Exception:
                old_cpu, old_t = False, 0
            res = _orig_save_settings_v27(self, s)
            try:
                if (isinstance(res, dict) and res.get("ok") and old_cpu
                        and bool(self._settings.get("cpu_only"))
                        and int(self._settings.get("cpu_threads") or 0) != old_t):
                    threading.Thread(target=self._apply_cpu_mode, args=(True,), daemon=True).start()
                    res["threads_reloading"] = True
            except Exception:
                logger.exception("save_settings thread change reload failed")
            return res
        save_settings_v27_threads._v27_threads_wrapped = True
        Api.save_settings = save_settings_v27_threads

    # ------------------------------------------------------------------ #
    # 自动调优（8GB 显存 / 纯 CPU / 上下文 / 线程 / 保活）
    # ------------------------------------------------------------------ #
    def _hardware_profile(self):
        prof = {"gpu_name": "", "vram_total_mb": 0, "vram_free_mb": 0, "ram_total_mb": 0, "ram_free_mb": 0,
                "cpu_threads": os.cpu_count() or 4, "cpu_physical": 0, "has_nvidia": False}
        try:
            import psutil
            vm = psutil.virtual_memory()
            prof["ram_total_mb"] = int(vm.total / 1048576)
            prof["ram_free_mb"] = int(vm.available / 1048576)
            try:
                prof["cpu_physical"] = int(psutil.cpu_count(logical=False) or prof["cpu_threads"])
            except Exception:
                prof["cpu_physical"] = prof["cpu_threads"]
        except Exception:
            pass
        try:
            topo = _detect_cpu_topology_v27()
            prof["cpu_vendor"] = topo.get("vendor") or ""
            prof["cpu_name"] = topo.get("cpu_name") or ""
            prof["cpu_threads"] = int(topo.get("logical_threads") or prof["cpu_threads"])
            prof["cpu_physical"] = int(topo.get("physical_cores") or prof["cpu_physical"])
            prof["cpu_p_cores"] = int(topo.get("performance_cores") or 0)
            prof["cpu_e_cores"] = int(topo.get("efficiency_cores") or 0)
            prof["recommended_threads"] = int(topo.get("recommended_threads") or 0)
            prof["recommendation_reason"] = topo.get("recommendation_reason") or ""
        except Exception:
            logger.exception("hardware profile cpu topology failed")
        if os.name == "nt":
            try:
                flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                r = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total,memory.free", "--format=csv,noheader,nounits"],
                                   capture_output=True, text=True, timeout=5, creationflags=flags)
                line = (r.stdout or "").strip().splitlines()[0] if r.stdout and r.stdout.strip() else ""
                if line:
                    parts = [x.strip() for x in line.split(",")]
                    if len(parts) >= 3:
                        prof["gpu_name"] = parts[0]
                        prof["vram_total_mb"] = int(float(parts[1] or 0))
                        prof["vram_free_mb"] = int(float(parts[2] or 0))
                        prof["has_nvidia"] = True
            except Exception:
                pass
        if not prof["cpu_physical"]:
            prof["cpu_physical"] = prof["cpu_threads"]
        return prof

    def auto_tune_v27(self, apply=False):
        """根据显存/内存/模型大小给出推荐配置；apply=True 时直接写入并保存设置。"""
        try:
            prof = self._hardware_profile()
            vram = prof["vram_total_mb"] / 1024.0
            ram_gb = prof["ram_total_mb"] / 1024.0
            has_gpu = prof["has_nvidia"] and vram >= 2.0
            # 显存不足 4GB 或没有 N 卡 → 建议纯 CPU
            cpu_only = (not has_gpu) or vram < 4.0
            # 上下文：按可用显存分档，避免 8GB 卡被 16k 上下文挤爆
            if cpu_only:
                nctx = 4096 if ram_gb < 12 else 8192
                keep = "5m"
            elif vram < 6:
                nctx, keep = 4096, "5m"
            elif vram < 9:
                nctx, keep = 8192, "10m"
            elif vram < 12:
                nctx, keep = 8192, "15m"
            else:
                nctx, keep = 16384, "30m"
            # 模型额度：GPU 用显存的 ~78%，CPU 用内存的 ~35%
            budget_mb = (prof["vram_total_mb"] * 0.78) if not cpu_only else (prof["ram_total_mb"] * 0.35)
            try:
                models_resp = self.list_models()
            except Exception:
                models_resp = {"models": []}
            models = [m for m in (models_resp.get("models") or []) if m.get("local") and m.get("chat") and not m.get("is_asr") and not m.get("is_embed")]
            best = None
            best_score = -1e18
            for m in models:
                size_mb = float(m.get("size") or 0) / 1048576.0
                fits = (not size_mb) or size_mb <= budget_mb
                score = 0.0
                if size_mb:
                    score -= max(0.0, size_mb - budget_mb) * 2.0  # 放不下重罚
                    score += min(size_mb, budget_mb) / max(budget_mb, 1.0) * 40.0
                if m.get("thinking"):
                    score += 6
                if m.get("tools"):
                    score += 6
                if m.get("vision"):
                    score += 2
                nm = str(m.get("name") or "").lower()
                if any(x in nm for x in ("qwen3.5", "qwen3", "gemma", "llama", "deepseek", "mistral")):
                    score += 4
                if any(x in nm for x in ("embedding", "asr", "whisper")):
                    score -= 50
                if fits:
                    score += 20
                if score > best_score:
                    best_score, best = score, m
            # 纯 CPU 线程数：Intel 大小核取性能核（P 核）数量；AMD 取物理核心数
            threads = int(prof.get("recommended_threads") or 0)
            if not threads:
                threads = max(2, min(int(prof["cpu_threads"]), int(prof["cpu_physical"]) * 2))
                if prof["cpu_physical"] <= 4:
                    threads = max(2, int(prof["cpu_physical"]))
            threads = max(1, min(int(threads), int(prof.get("cpu_threads") or threads)))
            rec = {
                "cpu_only": bool(cpu_only),
                "cpu_threads": int(threads) if cpu_only else 0,
                "model_keep_alive": keep,
                "model_context_default": int(nctx),
                "chat_model": (best or {}).get("name") or str(self._settings.get("chat_model") or ""),
                "auto_cpu_fallback": True,
            }
            reasons = []
            if has_gpu:
                reasons.append(f"检测到 {prof['gpu_name']}，显存 {vram:.1f} GB（可用 {prof['vram_free_mb']} MB），内存 {ram_gb:.1f} GB。")
            else:
                reasons.append(f"未检测到可用的 NVIDIA 显卡，内存 {ram_gb:.1f} GB。")
            if cpu_only:
                reasons.append("显存低于 4GB 或没有独显，建议开启纯 CPU 推理，避免模型加载到显存失败或频繁换入换出。")
                if prof.get("recommendation_reason"):
                    reasons.append(prof["recommendation_reason"] + "，纯 CPU 线程数将按该推荐值设置。")
            else:
                reasons.append(f"{vram:.1f} GB 显存建议上下文 {nctx} tokens、模型闲置 {keep} 后释放，给语音/嵌入模型留出空间。")
            if best:
                reasons.append(f"按显存/内存预算（约 {budget_mb:.0f} MB）推荐本机已安装的 {best.get('name')}（约 {_fmt_bytes(best.get('size'))}）。")
            elif models:
                reasons.append("本机已安装的对话模型都超出当前显存/内存预算，建议换更小的量化模型或开启纯 CPU。")
            else:
                reasons.append("未读取到本机 Ollama 模型列表，模型推荐保持原设置。")
            changes = {}
            if apply:
                for k, v in rec.items():
                    if self._settings.get(k) != v:
                        changes[k] = {"from": self._settings.get(k), "to": v}
                        self._settings[k] = v
                self._settings["auto_tune_last"] = {"at": time.time(), "profile": prof, "recommended": rec}
                try:
                    self._persist_settings(self._settings)
                except Exception:
                    logger.exception("auto tune persist failed")
            return {"ok": True, "profile": prof, "recommended": rec, "applied": bool(apply), "changes": changes, "reasons": reasons}
        except Exception as e:
            logger.exception("auto_tune_v27 failed")
            return {"ok": False, "error": str(e)}

    Api._hardware_profile = _hardware_profile
    Api.auto_tune_v27 = auto_tune_v27

    # 暴露给后续子模块安装函数（同文件下方）
    ctx = {"js_call": js_call, "v27_defaults": v27_defaults, "logger": logger, "Api": Api, "G": G,
           "orig_js_call": orig_js_call, "DATA_DIR": DATA_DIR, "storage": self if False else None}
    G["_lac_v27_ctx"] = ctx
    for _fn in (_install_kb_v27, _install_search_v27, _install_skills_v27, _install_models_v27,
                _install_infra_v27, _install_work_v27, _install_crash_v27):
        try:
            _fn(ctx)
        except Exception:
            logger.exception("lac_v27 sub-install %s failed", getattr(_fn, "__name__", _fn))
    return Api


# ====================================================================== #
# 子模块：知识库（评测 / 断点续跑 / 文件夹监听 / 引用定位）
# ====================================================================== #
def _install_kb_v27(ctx):
    Api = ctx["Api"]
    G = ctx["G"]
    logger = ctx["logger"]
    DATA_DIR = ctx["DATA_DIR"]
    KBIndexCancelled = G.get("KBIndexCancelled") or Exception

    def _eval_file():
        return Path(G["DATA_DIR"]) / "kb_eval.json"

    def kb_eval_list(self, kb_id=""):
        data = _safe_json_load(_eval_file(), {})
        if not isinstance(data, dict):
            data = {}
        if kb_id:
            cases = data.get(kb_id) or []
        else:
            cases = []
            for k, arr in data.items():
                for c in arr or []:
                    c = dict(c)
                    c["kb_id"] = k
                    cases.append(c)
        return {"ok": True, "cases": cases}

    def kb_eval_add(self, kb_id, query, expect="", file=""):
        kb_id = str(kb_id or "").strip()
        q = str(query or "").strip()
        if not kb_id or not q:
            return {"ok": False, "error": "缺少知识库或查询词"}
        if not self._kb_find(kb_id):
            return {"ok": False, "error": "知识库不存在"}
        if isinstance(expect, (list, tuple)):
            expects = [str(x).strip() for x in expect if str(x).strip()]
        else:
            expects = [x.strip() for x in re.split(r"[|｜,，;；]+", str(expect or "")) if x.strip()]
        data = _safe_json_load(_eval_file(), {})
        if not isinstance(data, dict):
            data = {}
        arr = data.setdefault(kb_id, [])
        case = {"id": "ev_" + uuid.uuid4().hex[:8], "query": q, "expect": expects, "file": str(file or "").strip(), "created": time.time()}
        arr.append(case)
        _atomic_write(_eval_file(), data)
        return {"ok": True, "case": case, "cases": arr}

    def kb_eval_delete(self, kb_id, case_id):
        data = _safe_json_load(_eval_file(), {})
        arr = (data.get(kb_id) or []) if isinstance(data, dict) else []
        arr2 = [c for c in arr if c.get("id") != case_id]
        if isinstance(data, dict):
            data[kb_id] = arr2
            _atomic_write(_eval_file(), data)
        return {"ok": True, "cases": arr2}

    def kb_eval_run(self, kb_id, top_k=5):
        try:
            kb = self._kb_find(kb_id)
            if not kb:
                return {"ok": False, "error": "知识库不存在"}
            cases = (self.kb_eval_list(kb_id).get("cases") or [])
            if not cases:
                return {"ok": True, "total": 0, "message": "还没有评测用例，先添加几条“问题 → 期望关键词/文件名”。", "rows": []}
            top_k = max(1, min(10, int(top_k or 5)))
            rows = []
            hit1 = hit3 = 0
            rr_sum = 0.0
            for c in cases:
                q = c.get("query") or ""
                expects = c.get("expect") or []
                expect_file = c.get("file") or ""
                qvec = None
                try:
                    if self._kb_embed_model():
                        out = self._embed_texts([q[:1500]])
                        if out:
                            qvec = G["np"].asarray(out[0], dtype=G["np"].float32) if "np" in G else __import__("numpy").asarray(out[0], dtype="float32")
                except Exception:
                    qvec = None
                hits = self._kb_search(kb, q, qvec, top_k=top_k) or []
                rank = 0
                for i, h in enumerate(hits):
                    text = str(h.get("text") or "")
                    src = str(h.get("file") or "")
                    src_name = str(h.get("source") or "")
                    ok_file = (not expect_file) or (expect_file.lower() in src.lower()) or (expect_file.lower() in src_name.lower())
                    if expects:
                        ok_kw = any((kw.lower() in text.lower()) for kw in expects)
                    else:
                        ok_kw = True
                    if ok_file and ok_kw:
                        rank = i + 1
                        break
                if rank == 1:
                    hit1 += 1
                if 1 <= rank <= 3:
                    hit3 += 1
                if rank > 0:
                    rr_sum += 1.0 / rank
                rows.append({"id": c.get("id"), "query": q, "expect": expects, "file": expect_file,
                             "rank": rank, "hit": rank > 0,
                             "top": [{"file": h.get("file"), "source": h.get("source"), "score": h.get("score"),
                                      "section": h.get("section")} for h in hits[:3]]})
            n = len(cases)
            summary = {"total": n, "hit_at_1": round(hit1 / n, 3), "hit_at_3": round(hit3 / n, 3),
                       "mrr": round(rr_sum / n, 3), "top_k": top_k}
            return {"ok": True, "rows": rows, **summary}
        except Exception as e:
            logger.exception("kb_eval_run failed")
            return {"ok": False, "error": str(e)}

    # ---------- 断点续跑版索引 worker ----------
    def _kb_partial_paths(kb_id):
        base = Path(G.get("KB_INDEX_DIR") or (Path(G["DATA_DIR"]) / "kb_index"))
        return base / f"{kb_id}.partial.json", base / f"{kb_id}.partial.npy"

    def _page_at(text, cursor):
        seg = text[:max(0, cursor)]
        ms = re.findall(r"【第\s*(\d+)\s*页】", seg)
        return int(ms[-1]) if ms else 1

    def _chunks_with_page(text):
        parts = G["kb_chunk_text"](text)
        out = []
        cursor = 0
        for part in parts:
            key = (part or "")[:24]
            pos = text.find(key, cursor) if key else -1
            if pos < 0:
                pos = cursor
            page = _page_at(text, pos + 1)
            cursor = max(cursor, pos + 1)
            out.append((part, page))
        return out

    def _kb_index_worker_v27(self, kb_id: str):
        meta_path = vec_path = partial_meta = partial_vec = None
        try:
            kb = self._kb_find(kb_id)
            if not kb:
                return
            root = Path(kb.get("path") or "")
            if not root.exists() or not root.is_dir():
                raise RuntimeError(f"文件夹不存在或已被移动：{root}")
            self._kb_update(kb_id, status="indexing", message="正在扫描文件夹…", progress=0, error="", paused=False)
            extra_ignore = set()
            for part in re.split(r"[,，;；\n]+", str(self._settings.get("kb_ignore_dirs") or "")):
                part = part.strip().lower()
                if part:
                    extra_ignore.add(part)
            try:
                max_file_mb = float(self._settings.get("kb_max_file_mb") or 80)
            except Exception:
                max_file_mb = 80.0
            max_file_mb = max(1.0, min(2048.0, max_file_mb))
            max_bytes = int(max_file_mb * 1024 * 1024)
            allowed_exts = set(G["KB_SUPPORTED_EXTS"])
            raw_exts = str(self._settings.get("kb_exts") or "").strip()
            if raw_exts:
                wanted = set()
                for part in re.split(r"[,，;；\s]+", raw_exts):
                    part = part.strip().lower()
                    if part:
                        wanted.add(part if part.startswith(".") else "." + part)
                if wanted:
                    allowed_exts = allowed_exts & wanted
            files = []
            for dirpath, dirnames, filenames in os.walk(root):
                dirnames[:] = [d for d in dirnames if not d.startswith(".") and d.lower() not in G["KB_SKIP_DIRS"] and d.lower() not in extra_ignore]
                for fn in sorted(filenames):
                    p = Path(dirpath) / fn
                    if p.suffix.lower() not in allowed_exts:
                        continue
                    try:
                        stt = p.stat()
                        if 0 < stt.st_size <= max_bytes:
                            files.append((p, f"{stt.st_mtime_ns}:{stt.st_size}"))
                    except Exception:
                        pass
                if len(files) >= 500:
                    break
            if not files:
                raise RuntimeError("文件夹里没有可读取的文档（检查支持的文件类型、大小上限与忽略目录设置）")
            KB_INDEX_DIR = Path(G["KB_INDEX_DIR"])
            KB_INDEX_DIR.mkdir(parents=True, exist_ok=True)
            meta_path = KB_INDEX_DIR / f"{kb_id}.chunks.json"
            vec_path = KB_INDEX_DIR / f"{kb_id}.vectors.npy"
            partial_meta, partial_vec = _kb_partial_paths(kb_id)
            np = G["np"]
            cur_embed_model = self._kb_embed_model(force=True)
            embed_changed = False

            chunks, prevecs, need_embed = [], [], []
            file_sigs, processed, failed_files = {}, {}, []
            doc_count = truncated_files = ocr_skipped = reused_files = changed_files = 0
            resumed = False
            # ---- 1) 优先续跑断点 ----
            if partial_meta.exists():
                pm = _safe_json_load(partial_meta, None)
                if isinstance(pm, dict) and pm.get("embed_model") in (cur_embed_model, "") and isinstance(pm.get("chunks"), list):
                    chunks = pm["chunks"]
                    file_sigs = pm.get("file_sigs") or {}
                    processed = pm.get("processed") or dict(file_sigs)
                    failed_files = pm.get("failed_files") or []
                    doc_count = int(pm.get("doc_count") or len(file_sigs))
                    truncated_files = int(pm.get("truncated_files") or 0)
                    ocr_skipped = int(pm.get("ocr_skipped") or 0)
                    reused_files = int(pm.get("reused_files") or 0)
                    changed_files = int(pm.get("changed_files") or 0)
                    embed_changed = bool(pm.get("embed_changed"))
                    has_vec = pm.get("has_vec") or []
                    pv = None
                    if partial_vec.exists() and len(chunks):
                        try:
                            pv = np.load(partial_vec)
                        except Exception:
                            pv = None
                    prevecs = [None] * len(chunks)
                    if pv is not None and int(pv.shape[0]) == len(chunks):
                        for i in range(len(chunks)):
                            if i < len(has_vec) and has_vec[i]:
                                prevecs[i] = pv[i]
                    need_embed = [i for i in range(len(chunks)) if prevecs[i] is None]
                    resumed = True
                    logger.info("KB %s resume from partial: chunks=%d pending_embed=%d processed=%d", kb_id, len(chunks), len(need_embed), len(processed))
                else:
                    try:
                        partial_meta.unlink()
                    except Exception:
                        pass
                    try:
                        if partial_vec.exists():
                            partial_vec.unlink()
                    except Exception:
                        pass

            def save_partial():
                try:
                    if not partial_meta:
                        return
                    hv = [v is not None for v in prevecs]
                    pm = {"kb_id": kb_id, "chunks": chunks, "file_sigs": file_sigs, "processed": processed,
                          "failed_files": failed_files[-50:], "doc_count": doc_count, "truncated_files": truncated_files,
                          "ocr_skipped": ocr_skipped, "reused_files": reused_files, "changed_files": changed_files,
                          "embed_model": cur_embed_model or "", "has_vec": hv, "embed_changed": embed_changed,
                          "saved_at": time.time()}
                    _atomic_write(partial_meta, pm)
                    if any(hv):
                        dim = next(v.shape[0] for v in prevecs if v is not None)
                        arr = np.zeros((len(chunks), dim), dtype=np.float32)
                        for i, v in enumerate(prevecs):
                            if v is not None:
                                arr[i] = v
                        np.save(partial_vec, arr)
                except Exception:
                    logger.exception("save kb partial failed")

            # ---- 2) 复用旧索引（仅在没有断点时）+ 逐文件提取 ----
            old_by_file = {}
            old_sigs = {}
            if not resumed:
                old_meta = G["load_json"](meta_path, {}) or {}
                old_chunks = old_meta.get("chunks") if isinstance(old_meta, dict) else []
                old_chunks = old_chunks if isinstance(old_chunks, list) else []
                old_sigs = old_meta.get("file_sigs") if isinstance(old_meta, dict) else {}
                old_sigs = old_sigs if isinstance(old_sigs, dict) else {}
                old_embed_model = (old_meta.get("embed_model") if isinstance(old_meta, dict) else "") or G.get("EMBED_MODEL_DEFAULT", "")
                embed_changed = bool(cur_embed_model and old_chunks and old_embed_model != cur_embed_model)
                old_vecs = None
                if kb.get("has_vectors") and vec_path.exists() and len(old_chunks) and not embed_changed:
                    try:
                        cand = np.load(vec_path)
                        if cand.shape and int(cand.shape[0]) == len(old_chunks):
                            old_vecs = cand
                    except Exception:
                        old_vecs = None
                for ci, ch in enumerate(old_chunks):
                    if not isinstance(ch, dict):
                        continue
                    fp = str(ch.get("file") or "")
                    if not fp:
                        continue
                    vec = old_vecs[ci] if old_vecs is not None else None
                    old_by_file.setdefault(fp, []).append((ch, vec))

            total_files = max(1, len(files))
            for idx, (f, sig) in enumerate(files):
                self._kb_checkpoint(kb_id)
                fp = str(f)
                if processed.get(fp) == sig:
                    continue
                reused = False
                old_items = old_by_file.get(fp)
                if old_items and not resumed and old_sigs.get(fp) == sig:
                    for ch, vec in old_items:
                        if len(chunks) >= G["KB_MAX_CHUNKS"]:
                            break
                        chunks.append(dict(ch))
                        prevecs.append(vec)
                        if vec is None:
                            need_embed.append(len(chunks) - 1)
                    reused = True
                    reused_files += 1
                    doc_count += 1
                    file_sigs[fp] = sig
                if not reused:
                    try:
                        text, orig_len = self._ext_extract_for_kb(f, limit=G["KB_MAX_FILE_CHARS"])
                    except Exception as fe:
                        text, orig_len = None, 0
                        if len(failed_files) < 50:
                            failed_files.append({"file": f.name, "path": fp, "reason": str(fe)[:160]})
                    if text and text.strip():
                        changed_files += 1
                        doc_count += 1
                        file_sigs[fp] = sig
                        if orig_len and orig_len > len(text):
                            truncated_files += 1
                        for ci, (part, page) in enumerate(_chunks_with_page(text)):
                            if len(chunks) >= G["KB_MAX_CHUNKS"]:
                                break
                            chunks.append({"text": part, "source": f.name, "file": fp, "chunk_index": ci,
                                           "sig": sig, "page": page, "section": G["kb_chunk_section"](part)})
                            prevecs.append(None)
                            need_embed.append(len(chunks) - 1)
                    elif f.suffix.lower() in G.get("IMAGE_OCR_EXTS", ()) or (f.suffix.lower() == ".pdf" and f.stat().st_size > 0):
                        ocr_skipped += 1
                        if len(failed_files) < 50:
                            failed_files.append({"file": f.name, "path": fp, "reason": "图片/扫描件未识别出文字（可检查 OCR 组件或更换清晰度更高的文件）"})
                processed[fp] = sig
                if idx % 2 == 0 or idx == len(files) - 1:
                    self._kb_update(kb_id, message=f"正在提取文档 {idx + 1}/{len(files)}（{len(chunks)} 块，复用 {reused_files} 个未变文件）…",
                                    progress=min(30, 2 + int((idx + 1) / total_files * 28)))
                # 每处理一个文件保存断点（断点续跑）
                if len(chunks) and (idx % 2 == 1 or idx == len(files) - 1 or len(chunks) >= G["KB_MAX_CHUNKS"]):
                    save_partial()
                if len(chunks) >= G["KB_MAX_CHUNKS"]:
                    break
            if not chunks:
                hint = "；检测到图片/扫描件但没有安装 OCR 组件" if ocr_skipped else ""
                raise RuntimeError("没有从文档里提取到可用文字（可能是扫描版 PDF、图片或空文件）" + hint)

            # ---- 3) 生成缺失向量（支持断点）----
            embed_model = cur_embed_model or self._kb_embed_model(force=True)
            vectors = None
            has_vectors = False
            embed_error = ""
            all_vec_ok = True
            need_embed = [i for i in range(len(chunks)) if prevecs[i] is None]
            if embed_model:
                if need_embed:
                    self._kb_update(kb_id, message=f"正在生成向量 0/{len(need_embed)}（增量）…", progress=32)
                    batch_size = 8
                    for bi in range(0, len(need_embed), batch_size):
                        self._kb_checkpoint(kb_id)
                        idxs = need_embed[bi:bi + batch_size]
                        texts = [chunks[k]["text"] for k in idxs]
                        out = self._embed_texts(texts)
                        if out is None or len(out) != len(idxs):
                            embed_error = self._kb_last_embed_error or "向量模型调用失败"
                            all_vec_ok = False
                            break
                        for k, v in zip(idxs, out):
                            prevecs[k] = np.asarray(v, dtype=np.float32)
                        done = min(len(need_embed), bi + len(texts))
                        if bi == 0 or done == len(need_embed) or (bi // batch_size) % 3 == 0:
                            self._kb_update(kb_id, message=f"正在生成向量 {done}/{len(need_embed)}…",
                                            progress=min(95, 32 + int(done / max(1, len(need_embed)) * 63)))
                        if (bi // batch_size) % 2 == 1:
                            save_partial()
                if all_vec_ok and len(prevecs) == len(chunks) and all(v is not None for v in prevecs):
                    vectors = np.asarray(prevecs, dtype=np.float32)
                    has_vectors = True
                else:
                    has_vectors = False
            else:
                embed_error = "未安装向量模型"

            G["save_json"](meta_path, {"kb_id": kb_id, "chunks": chunks, "file_sigs": file_sigs, "embed_model": embed_model or G.get("EMBED_MODEL_DEFAULT", "")})
            if has_vectors:
                np.save(vec_path, vectors)
            elif vec_path.exists():
                try:
                    vec_path.unlink()
                except Exception:
                    pass
            # 成功：清理断点文件
            for p in (partial_meta, partial_vec):
                try:
                    if p and p.exists():
                        p.unlink()
                except Exception:
                    pass
            if resumed:
                msg = f"断点续跑完成：共 {len(chunks)} 个文本块（{doc_count} 个文件）"
            elif reused_files and changed_files:
                msg = f"增量更新：新增/修改 {changed_files} 个文件，复用 {reused_files} 个未变文件，共 {len(chunks)} 个文本块"
            elif reused_files and not changed_files:
                msg = f"索引已是最新：复用 {reused_files} 个未变文件，共 {len(chunks)} 个文本块"
            else:
                msg = f"已生成 {len(chunks)} 个文本块（{doc_count} 个文件）"
            if embed_changed and has_vectors:
                msg += f"；已切换向量模型为 {embed_model} 并沿用原文本块重新生成向量"
            if truncated_files:
                msg += f"，{truncated_files} 个超长文件只取了前 {G['KB_MAX_FILE_CHARS']} 字"
            if ocr_skipped:
                msg += f"；{ocr_skipped} 个图片/扫描件未识别" if G.get("ocr_available") and not G["ocr_available"]() else f"；{ocr_skipped} 个图片/扫描件没有识别出文字"
            if not has_vectors:
                msg += "；向量模型不可用，改用关键词检索"
            now_ms = int(time.time() * 1000)
            self._kb_update(kb_id, status=("ready" if has_vectors else "ready_lexical"), message=msg,
                            progress=100, doc_count=doc_count, chunk_count=len(chunks), has_vectors=has_vectors,
                            updated_at=now_ms, error=("" if has_vectors else embed_error), paused=False,
                            failed_files=failed_files, partial_progress=0, partial_saved_at=0)
            self._kb_cache.pop(kb_id, None)
            logger.info("KB index done id=%s chunks=%d docs=%d resumed=%s vectors=%s", kb_id, len(chunks), doc_count, resumed, has_vectors)
        except KBIndexCancelled:
            logger.info("KB index cancelled/paused id=%s (partial kept)", kb_id)
            try:
                self._kb_update(kb_id, status="interrupted", message="已停止生成：断点已保存，点「继续生成」可从断点恢复",
                                paused=False, error="", partial_progress=1, partial_saved_at=int(time.time()))
            except Exception:
                pass
        except Exception as e:
            logger.exception("KB index failed id=%s", kb_id)
            try:
                self._kb_update(kb_id, status="error", message=f"生成失败：{e}（断点已保留，可修复后重试继续）", error=str(e), progress=0, paused=False)
            except Exception:
                pass

    def kb_partial_status(self, kb_id):
        pm, pv = _kb_partial_paths(kb_id)
        info = _safe_json_load(pm, None) if pm.exists() else None
        if not isinstance(info, dict):
            return {"ok": True, "has_partial": False}
        return {"ok": True, "has_partial": True, "chunks": len(info.get("chunks") or []),
                "files_done": len(info.get("processed") or {}), "saved_at": info.get("saved_at"),
                "embed_model": info.get("embed_model")}

    def resume_knowledge_base(self, kb_id):
        kb = self._kb_find(kb_id)
        if not kb:
            return {"ok": False, "error": "知识库不存在"}
        th = self._kb_threads.get(kb_id)
        if th is not None and th.is_alive():
            return {"ok": True, "message": "索引任务正在运行"}
        pm, pv = _kb_partial_paths(kb_id)
        self._kb_controls.pop(kb_id, None)
        self._kb_update(kb_id, status="indexing", message="正在从断点继续生成…", progress=1, error="", paused=False)
        self._start_kb_index(kb_id)
        return {"ok": True, "resumed": pm.exists(), "message": "已继续生成（从断点恢复）" if pm.exists() else "没有断点，已重新开始生成"}

    def kb_toggle_watch(self, kb_id, enabled=True):
        kb = self._kb_find(kb_id)
        if not kb:
            return {"ok": False, "error": "知识库不存在"}
        self._kb_update(kb_id, watch=bool(enabled))
        try:
            wf = DATA_DIR / "kb_watch.json"
            data = _safe_json_load(wf, {}) if wf.exists() else {}
            if not isinstance(data, dict):
                data = {}
            if enabled:
                data.pop(kb_id, None)  # 下一次扫描仅记录签名，不触发重建
            else:
                data.pop(kb_id, None)
            _atomic_write(wf, data)
        except Exception:
            pass
        return {"ok": True, "kb": self._kb_public(self._kb_find(kb_id)), "watch": bool(enabled)}

    def kb_watch_scan_once(self):
        try:
            if not self._settings.get("kb_watch_enabled", True):
                return {"ok": True, "checked": 0, "triggered": []}
            wf = DATA_DIR / "kb_watch.json"
            raw_store = _safe_json_load(wf, {}) if wf.exists() else {}
            if not isinstance(raw_store, dict):
                raw_store = {}
            store = {}
            for k, v in raw_store.items():
                store[k] = v.get("hash") if isinstance(v, dict) else v
            # 清理已结束的监听任务标记
            for kid in list(self._v27_watch_running):
                th = self._kb_threads.get(kid)
                if th is None or not th.is_alive():
                    self._v27_watch_running.discard(kid)
            triggered = []
            checked = 0
            for kb in list(self._settings.get("knowledge_bases") or []):
                if not kb.get("watch"):
                    continue
                kid = kb.get("id") or ""
                root = Path(kb.get("path") or "")
                if not kid or not root.exists() or not root.is_dir():
                    continue
                if kid in self._v27_watch_running:
                    continue
                if (kb.get("status") or "") == "indexing":
                    continue
                checked += 1
                sig = _dir_signature(root)
                new_hash = sig.get("hash")
                old = store.get(kid)
                store[kid] = new_hash
                if old and old != new_hash:
                    triggered.append(kid)
                    self._v27_watch_running.add(kid)
                    self._kb_update(kid, status="indexing", message="检测到文件夹内容变化，正在自动增量更新…", progress=0, error="", paused=False)
                    self._kb_controls.pop(kid, None)
                    self._start_kb_index(kid)
            _atomic_write(wf, store)
            return {"ok": True, "checked": checked, "triggered": triggered}
        except Exception as e:
            logger.exception("kb_watch_scan_once failed")
            return {"ok": False, "error": str(e)}

    def _dir_signature(root: Path):
        items = []
        try:
            for dp, dns, fns in os.walk(root):
                dns[:] = [d for d in dns if not d.startswith(".")]
                for fn in fns:
                    p = Path(dp) / fn
                    try:
                        s = p.stat()
                        items.append(f"{p.relative_to(root)}|{s.st_size}|{s.st_mtime_ns}")
                    except Exception:
                        pass
                    if len(items) >= 800:
                        break
                if len(items) >= 800:
                    break
        except Exception:
            pass
        items.sort()
        h = hashlib.sha1("\n".join(items).encode("utf-8", "ignore")).hexdigest()
        return {"hash": h, "count": len(items)}

    def _kb_watch_loop(self):
        time.sleep(8)
        while True:
            try:
                if getattr(self, "_v27_closing", False):
                    return
                self.kb_watch_scan_once()
            except Exception:
                pass
            time.sleep(max(30, int(self._settings.get("kb_watch_interval") or 90)))

    def _kb_resume_startup(self):
        try:
            # 清理已完成/失效监听标记
            for kid in list(self._v27_watch_running):
                th = self._kb_threads.get(kid)
                if th is None or not th.is_alive():
                    self._v27_watch_running.discard(kid)
            if self._settings.get("kb_resume_on_start", True):
                for kb in list(self._settings.get("knowledge_bases") or []):
                    kid = kb.get("id") or ""
                    if not kid:
                        continue
                    stt = kb.get("status") or ""
                    pm, pv = _kb_partial_paths(kid)
                    if stt in ("indexing", "interrupted") and pm.exists():
                        th = self._kb_threads.get(kid)
                        if th is None or not th.is_alive():
                            logger.info("auto resume KB index from partial: %s", kid)
                            self._kb_controls.pop(kid, None)
                            self._kb_update(kid, status="indexing", message="启动后自动从断点继续生成…", progress=1, error="", paused=False)
                            self._start_kb_index(kid)
            if not getattr(self, "_v27_watch_thread", None):
                t = threading.Thread(target=_kb_watch_loop, args=(self,), daemon=True)
                self._v27_watch_thread = t
                t.start()
        except Exception:
            logger.exception("kb resume startup failed")

    def kb_reveal_source(self, kb_id, file, chunk=None, reveal=False):
        """返回知识库引用的出处信息；reveal=True 时在资源管理器中定位文件。"""
        try:
            kb = self._kb_find(kb_id) if kb_id else None
            fp = str(file or "")
            page = 0
            section = ""
            text = ""
            if kb and fp:
                try:
                    meta = G["load_json"](Path(G["KB_INDEX_DIR"]) / f"{kb_id}.chunks.json", {}) or {}
                    for ch in meta.get("chunks") or []:
                        if str(ch.get("file") or "") == fp:
                            if chunk is None or int(ch.get("chunk_index") or 0) == int(chunk):
                                page = int(ch.get("page") or 0)
                                section = str(ch.get("section") or "")
                                text = str(ch.get("text") or "")[:2000]
                                break
                except Exception:
                    pass
            p = Path(fp)
            if not p.exists():
                return {"ok": False, "error": "源文件不存在（可能已移动或删除）", "path": fp}
            if reveal and os.name == "nt":
                try:
                    subprocess.Popen(["explorer", "/select,", str(p)])
                except Exception:
                    try:
                        os.startfile(str(p.parent))
                    except Exception:
                        pass
            return {"ok": True, "path": str(p), "name": p.name, "exists": True, "page": page,
                    "section": section, "text": text, "kb_id": kb_id or ""}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # 引用带页码：包装 _kb_search，把 chunk 的 page 字段附加到命中结果上
    orig_kb_search_fn = Api._kb_search

    def _kb_search_v27(self, kb, query, query_vec=None, top_k=G.get("KB_TOP_K", 6)):
        hits = orig_kb_search_fn(self, kb, query, query_vec=query_vec, top_k=top_k)
        try:
            if hits:
                kid = str((kb or {}).get("id") or "")
                meta = G["load_json"](Path(G["KB_INDEX_DIR"]) / f"{kid}.chunks.json", {}) or {}
                pmap = {}
                for ch in meta.get("chunks") or []:
                    pmap[(str(ch.get("file") or ""), int(ch.get("chunk_index") or 0))] = {"page": int(ch.get("page") or 0), "section": str(ch.get("section") or ""), "sig": ch.get("sig") or ""}
                for h in hits:
                    info = pmap.get((str(h.get("file") or ""), int(h.get("chunk") or 0))) or {}
                    if info:
                        h["page"] = info.get("page") or 0
                        if not h.get("section"):
                            h["section"] = info.get("section") or ""
        except Exception:
            pass
        return hits

    Api._kb_search = _kb_search_v27

    Api.kb_eval_list = kb_eval_list
    Api.kb_eval_add = kb_eval_add
    Api.kb_eval_delete = kb_eval_delete
    Api.kb_eval_run = kb_eval_run
    Api._kb_index_worker = _kb_index_worker_v27
    Api.kb_partial_status = kb_partial_status
    Api.resume_knowledge_base = resume_knowledge_base
    Api.kb_toggle_watch = kb_toggle_watch
    Api.kb_watch_scan_once = kb_watch_scan_once
    Api.kb_reveal_source = kb_reveal_source

    orig_init2 = Api.__init__
    def __init_kb(self, *a, **kw):
        orig_init2(self, *a, **kw)
        if not hasattr(self, "_v27_watch_running"):
            self._v27_watch_running = set()
        if not hasattr(self, "_v27_watch_thread"):
            self._v27_watch_thread = None
        _kb_resume_startup(self)
    Api.__init__ = __init_kb


# ====================================================================== #
# 子模块：联网搜索增强（自定义/Querit 源、缓存持久化、JS 渲染与多页抓取）
# ====================================================================== #
def _kb_resume_and_watch_init(api):
    try:
        if getattr(api, "_v27_watch_thread", None) is None:
            t = threading.Thread(target=api._kb_watch_loop if hasattr(api, "_kb_watch_loop") else (lambda: None), daemon=True)
            api._v27_watch_thread = t
        api.kb_watch_scan_once()
    except Exception:
        pass


def _web_cache_load(api):
    try:
        if not api._settings.get("web_cache_persist", True):
            return
        p = Path(getattr(api, "_v27_data_dir", ".")) / "web_search_cache.json"
        data = _safe_json_load(p, None) if p.exists() else None
        ttl = getattr(api, "_v27_cache_ttl", 600)
        cache = {}
        now = time.time()
        if isinstance(data, list):
            for row in data:
                try:
                    k, ts, results, meta = row[0], float(row[1]), row[2], row[3]
                    if now - ts <= ttl and isinstance(results, list):
                        cache[k] = (ts, results, meta or {})
                except Exception:
                    pass
        if cache:
            api._web_cache = cache
    except Exception:
        pass


def _web_cache_save(api):
    try:
        if not api._settings.get("web_cache_persist", True):
            return
        cache = getattr(api, "_web_cache", None) or {}
        ttl = getattr(api, "_v27_cache_ttl", 600)
        now = time.time()
        rows = []
        for k, v in sorted(cache.items(), key=lambda kv: kv[1][0], reverse=True):
            try:
                if now - v[0] <= ttl:
                    rows.append([k, v[0], v[1], v[2]])
            except Exception:
                pass
            if len(rows) >= 60:
                break
        _atomic_write(Path(getattr(api, "_v27_data_dir", ".")) / "web_search_cache.json", rows)
    except Exception:
        pass


def _install_search_v27(ctx):
    Api = ctx["Api"]
    G = ctx["G"]
    logger = ctx["logger"]
    DATA_DIR = ctx["DATA_DIR"]
    ctx["web_cache_load"] = _web_cache_load
    ctx["web_cache_save"] = _web_cache_save

    # ---------- 自定义 / Querit 搜索 ----------
    def _custom_search(self, query, max_results=6):
        s = self._settings
        url = str(s.get("custom_search_url") or "").strip()
        key = str(s.get("custom_search_key") or "").strip()
        if not url:
            raise RuntimeError("未填写自定义搜索 API 地址")
        if not re.match(r"^https?://", url, re.I):
            url = "https://" + url
        headers = {"User-Agent": "LAC/2.7", "Accept": "application/json"}
        auth_headers = [dict(headers, Authorization="Bearer " + key), dict(headers, **{"X-API-Key": key})]
        payload_mains = [{"query": query, "max_results": max_results},
                         {"query": query, "q": query, "limit": max_results, "top_k": max_results, "count": max_results},
                         {"query": query}]
        resp = None
        last_err = ""
        for auth in auth_headers:
            for payload in payload_mains:
                try:
                    r = self._session.post(url, json=payload, headers=auth, timeout=(6, 20))
                    if r.status_code == 200:
                        resp = r
                        break
                    last_err = f"HTTP {r.status_code}: {(r.text or '')[:120]}"
                    if r.status_code in (401, 403):
                        break
                    if r.status_code == 400:
                        continue
                except Exception as e:
                    last_err = str(e)[:120]
                    break
            if resp is not None:
                break
        if resp is None:
            # 最后尝试 GET
            try:
                r = self._session.get(url, params={"q": query, "query": query, "limit": max_results},
                                      headers=auth_headers[0], timeout=(6, 20))
                if r.status_code == 200:
                    resp = r
                else:
                    last_err = f"HTTP {r.status_code}: {(r.text or '')[:120]}"
            except Exception as e:
                last_err = str(e)[:120]
        if resp is None:
            raise RuntimeError(f"自定义搜索请求失败（{last_err}）")
        try:
            data = resp.json()
        except Exception:
            raise RuntimeError("自定义搜索返回的不是 JSON（请确认 API 地址为搜索接口）")

        def find_list(obj, depth=0):
            if depth > 5:
                return None
            if isinstance(obj, list):
                if obj and all(isinstance(x, dict) for x in obj[:3]) and any(
                        k in obj[0] for k in ("url", "link", "href", "title", "name", "snippet", "content", "text", "summary")):
                    return obj
                return None
            if isinstance(obj, dict):
                # 常见包装
                for key in ("results", "items", "hits", "documents", "data", "webPages", "value", "organic", "organic_results", "search_results"):
                    v = obj.get(key)
                    if isinstance(v, dict):
                        sub = find_list(v, depth + 1)
                        if sub is not None:
                            return sub
                    elif isinstance(v, list):
                        sub = find_list(v, depth + 1)
                        if sub is not None:
                            return sub
                for v in obj.values():
                    if isinstance(v, dict):
                        sub = find_list(v, depth + 1)
                        if sub is not None:
                            return sub
            return None

        items = find_list(data) or []
        out = []
        for it in items[:max_results * 2]:
            if not isinstance(it, dict):
                continue
            u = it.get("url") or it.get("link") or it.get("href") or it.get("source_url") or ""
            if isinstance(u, dict):
                u = u.get("url") or u.get("href") or ""
            title = it.get("title") or it.get("name") or it.get("headline") or ""
            snip = (it.get("snippet") or it.get("content") or it.get("description") or it.get("summary")
                    or it.get("text") or it.get("excerpt") or "")
            if isinstance(it.get("content"), dict):
                c = it["content"]
                snip = c.get("snippet") or c.get("text") or c.get("summary") or snip
            if isinstance(snip, list):
                snip = " ".join(str(x) for x in snip if isinstance(x, str))
            if not u or not str(u).startswith("http"):
                continue
            out.append({"title": str(title or u)[:200], "url": str(u), "snippet": re.sub(r"\s+", " ", str(snip))[:1200]})
        if not out:
            raise RuntimeError("自定义搜索返回 0 条结果（可能返回结构不同或额度用尽）")
        return out

    def _do_web_search_v27(self, queries, max_results=5):
        if isinstance(queries, str):
            queries = [queries]
        queries = [str(q).strip() for q in (queries or []) if str(q or "").strip()]
        if not queries:
            raise RuntimeError("没有可用的搜索关键词")
        s = self._settings
        freshness = str(s.get("web_freshness") or "noLimit").strip()
        if freshness not in ("noLimit", "oneDay", "oneWeek", "oneMonth", "oneYear"):
            freshness = "noLimit"
        site = re.sub(r"[^a-z0-9.\-]", "", str(s.get("web_site") or "").strip().lower().replace("https://", "").replace("http://", "").split("/")[0])
        if site.startswith("www."):
            site = site[4:]
        selected = str(s.get("web_provider") or "auto").strip().lower()
        if selected in ("querit", "custom"):
            selected = "custom"
        valid = ("auto", "custom", "langsearch", "builtin", "tavily", "serper", "searxng", "bocha")
        if selected not in valid:
            selected = "auto"
        search_queries = list(queries) if not site else [f"{q} site:{site}" for q in queries]

        def _site_ok(r):
            if not site:
                return True
            try:
                host = urllib.parse.urlparse(str(r.get("url") or "")).hostname or ""
            except Exception:
                host = ""
            host = host.lower()
            return host == site or host.endswith("." + site)

        cache_key = hashlib.sha1(json.dumps({"q": queries, "f": freshness, "s": site, "p": selected}, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()
        cache = getattr(self, "_web_cache", None) or {}
        cached_hit = cache.get(cache_key)
        ttl = G.get("WEB_SEARCH_CACHE_TTL", 600)
        if cached_hit and (time.time() - cached_hit[0]) <= ttl:
            meta = dict(cached_hit[2] or {})
            meta["cached"] = True
            self._last_web_search_meta = meta
            results = [dict(r) for r in cached_hit[1]]
            for r in results:
                r["_engine"] = meta.get("engine") or r.get("_engine", "")
            return results

        custom_name = str(s.get("custom_search_name") or "Querit 自定义搜索").strip() or "自定义搜索"
        configured = {
            "custom": bool(str(s.get("custom_search_url") or "").strip()),
            "langsearch": bool(str(s.get("web_search_api_key") or "").strip()),
            "tavily": bool(str(s.get("tavily_api_key") or "").strip()),
            "serper": bool(str(s.get("serper_api_key") or "").strip()),
            "searxng": bool(str(s.get("searxng_url") or "").strip()),
            "bocha": bool(str(s.get("bocha_api_key") or "").strip()),
        }
        names = {"custom": custom_name, "langsearch": "LangSearch", "tavily": "Tavily", "serper": "Serper (Google)",
                 "searxng": "SearXNG", "bocha": "博查 BoCha", "builtin": "内置 Bing + 360"}
        if selected == "auto":
            order = ([p for p in ("custom", "bocha", "langsearch", "tavily", "serper", "searxng") if configured[p]]
                     + ["builtin"])
        else:
            order = [selected]
            for p in ("custom", "bocha", "langsearch", "tavily", "serper", "searxng"):
                if p != selected and configured[p]:
                    order.append(p)
            if "builtin" not in order:
                order.append("builtin")
        failures = []
        for prov in order:
            try:
                if prov == "custom":
                    if not configured["custom"]:
                        raise RuntimeError("未填写自定义搜索 API 地址")
                    raw = self._search_api_merged(self._search_custom_v27, search_queries, 6)
                    is_api = True
                elif prov == "langsearch":
                    if not configured["langsearch"]:
                        raise RuntimeError("未填写 API Key")
                    raw = self._search_langsearch_merged(search_queries, 6)
                    is_api = True
                elif prov == "tavily":
                    if not configured["tavily"]:
                        raise RuntimeError("未填写 API Key")
                    raw = self._search_api_merged(self._search_tavily, search_queries, 6)
                    is_api = True
                elif prov == "serper":
                    if not configured["serper"]:
                        raise RuntimeError("未填写 API Key")
                    raw = self._search_api_merged(self._search_serper, search_queries, 6)
                    is_api = True
                elif prov == "searxng":
                    if not configured["searxng"]:
                        raise RuntimeError("未填写 SearXNG 地址")
                    raw = self._search_api_merged(self._search_searxng, search_queries, 6)
                    is_api = True
                elif prov == "bocha":
                    if not configured["bocha"]:
                        raise RuntimeError("未填写博查 API Key")
                    raw = self._search_api_merged(self._search_bocha, search_queries, 6)
                    is_api = True
                else:
                    raw = self._search_and_merge(search_queries)
                    is_api = False
                if site and raw:
                    raw = [r for r in raw if _site_ok(r)]
                if not raw:
                    raise RuntimeError(("限定站点 %s 没有结果" % site) if site else "返回 0 条结果")
                all_queries = list(search_queries)
                rank_search_results = G["rank_search_results"]
                normalize_result_url = G["normalize_result_url"]
                simplify_search_query = G["simplify_search_query"]
                SEARCH_MIN_RELEVANT = G.get("SEARCH_MIN_RELEVANT", 2.0)
                ranked = rank_search_results(all_queries, raw)
                self._fetch_top_pages(ranked, 4)
                ranked = rank_search_results(all_queries, raw)
                top_score = ranked[0].get("score") or 0.0
                if is_api:
                    if top_score >= SEARCH_MIN_RELEVANT:
                        cutoff = max(SEARCH_MIN_RELEVANT, top_score * 0.45)
                        good = [r for r in ranked if (r.get("score") or 0) >= cutoff]
                    else:
                        good = ranked[:3]
                    results = (good or ranked[:1])[:max_results]
                else:
                    if top_score < SEARCH_MIN_RELEVANT:
                        alt = []
                        for q in queries:
                            a = simplify_search_query(q)
                            if a and a.lower() != q.lower() and all(a.lower() != x.lower() for x in all_queries + alt):
                                alt.append(a)
                        if alt:
                            alt_q = alt if not site else [f"{a} site:{site}" for a in alt]
                            more = self._search_and_merge(alt_q)
                            if site:
                                more = [r for r in more if _site_ok(r)]
                            seen_u = {normalize_result_url(r["url"]) for r in raw}
                            seen_t = {re.sub(r"[\s\W_]+", "", (r.get("title") or "").lower())[:30] for r in raw}
                            add = []
                            for r in more:
                                k = normalize_result_url(r["url"])
                                tk = re.sub(r"[\s\W_]+", "", (r.get("title") or "").lower())[:30]
                                if k in seen_u or (tk and tk in seen_t):
                                    continue
                                seen_u.add(k)
                                if tk:
                                    seen_t.add(tk)
                                add.append(r)
                            if add:
                                raw.extend(add)
                                all_queries += alt_q
                                ranked = rank_search_results(all_queries, raw)
                                self._fetch_top_pages(ranked, 4)
                                ranked = rank_search_results(all_queries, raw)
                                top_score = ranked[0].get("score") or 0.0
                    if top_score < SEARCH_MIN_RELEVANT:
                        raise RuntimeError("搜索结果与问题相关性不足")
                    cutoff = max(SEARCH_MIN_RELEVANT, top_score * 0.45)
                    good = [r for r in ranked if (r.get("score") or 0) >= cutoff]
                    results = (good or ranked[:1])[:max_results]
                if not results:
                    raise RuntimeError("没有可用结果")
                note = ""
                if freshness != "noLimit" and prov == "builtin":
                    note = "内置联网搜索不支持时间筛选，时间筛选仅在 API 搜索服务商下生效"
                meta = {"engine": names[prov], "provider_selected": selected, "fallback": "；".join(failures),
                        "cached": False, "freshness": freshness, "site": site, "note": note}
                self._last_web_search_meta = dict(meta)
                for r in results:
                    r["_engine"] = names[prov]
                cache = getattr(self, "_web_cache", None)
                if cache is None:
                    cache = {}
                    self._web_cache = cache
                now_ts = time.time()
                for k in list(cache.keys()):
                    if now_ts - cache[k][0] > ttl:
                        cache.pop(k, None)
                cache[cache_key] = (now_ts, [dict(r) for r in results], dict(meta))
                _web_cache_save(self)
                logger.info("web search provider=%s q=%r top=%.1f kept=%d", prov, queries, top_score, len(results))
                return results
            except Exception as e:
                failures.append(f"{names[prov]}：{str(e)[:100]}")
                logger.warning("web search provider %s failed: %s", prov, e)
                continue
        self._last_web_search_meta = {"engine": "", "provider_selected": selected, "fallback": "；".join(failures),
                                      "cached": False, "freshness": freshness, "site": site, "note": ""}
        raise RuntimeError("；".join(failures[-2:]) if failures else "没有可用的搜索服务商")

    def test_custom_search(self, url="", key=""):
        """测试自定义搜索 API 配置。"""
        old_url = self._settings.get("custom_search_url")
        old_key = self._settings.get("custom_search_key")
        try:
            if url:
                self._settings["custom_search_url"] = url
            if key:
                self._settings["custom_search_key"] = key
            if not str(self._settings.get("custom_search_url") or "").strip():
                return {"ok": False, "error": "请先填写 API 地址"}
            try:
                res = self._search_custom_v27("人工智能 最新进展", 3)
                return {"ok": True, "count": len(res), "sample": [{"title": r.get("title"), "url": r.get("url")} for r in res[:3]],
                        "message": f"连接成功，返回 {len(res)} 条结果"}
            except Exception as e:
                return {"ok": False, "error": str(e)}
        finally:
            self._settings["custom_search_url"] = old_url
            self._settings["custom_search_key"] = old_key

    def clear_web_cache(self):
        try:
            self._web_cache = {}
            _web_cache_save(self)
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api._search_custom_v27 = _custom_search
    Api._do_web_search = _do_web_search_v27
    Api.test_custom_search = test_custom_search
    Api.clear_web_cache = clear_web_cache

    # ---------- 网页抓取：多页跟踪 + JS 渲染 ----------
    orig_fetch = getattr(Api, "_ext_fetch_webpage", None)

    def _find_browser():
        if os.name != "nt":
            return ""
        cands = [
            os.path.join(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), r"Microsoft\Edge\Application\msedge.exe"),
            os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), r"Microsoft\Edge\Application\msedge.exe"),
            os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), r"Google\Chrome\Application\chrome.exe"),
            os.path.join(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), r"Google\Chrome\Application\chrome.exe"),
            shutil.which("msedge") or "", shutil.which("chrome") or "",
        ]
        for c in cands:
            if c and os.path.isfile(c):
                return c
        return ""

    def _render_js_page(self, url, timeout=22):
        browser = _find_browser()
        if not browser:
            return "", "未找到 Edge/Chrome，无法渲染 JS 页面"
        tmpd = tempfile.mkdtemp(prefix="lac_render_")
        try:
            args = [browser, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
                    "--disable-extensions", "--hide-scrollbars", "--mute-audio",
                    f"--user-data-dir={tmpd}", "--virtual-time-budget=9000", "--timeout=15000",
                    "--dump-dom", url]
            r = subprocess.run(args, capture_output=True, timeout=timeout,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            dom = r.stdout.decode("utf-8", "ignore")
            if len(dom.strip()) < 60:
                dom = r.stdout.decode("gb18030", "ignore")
            if r.returncode != 0 and len(dom.strip()) < 60:
                return "", f"无头浏览器渲染失败（exit {r.returncode}）"
            return dom, ""
        except subprocess.TimeoutExpired:
            return "", "无头浏览器渲染超时"
        except Exception as e:
            return "", str(e)[:120]
        finally:
            try:
                shutil.rmtree(tmpd, ignore_errors=True)
            except Exception:
                pass

    def _v27_fetch_webpage(self, url, ocr=None, max_chars=9000, follow=None, render="auto", _depth=0):
        """在原抓取基础上：自动判断 JS 渲染页并用无头 Edge 渲染；可选跟踪同域链接读取多页正文。"""
        u = str(url or "").strip()
        if not re.match(r"^https?://", u, re.I):
            return "错误：只支持 http/https 网页链接"
        if orig_fetch is None:
            return "抓取网页功能不可用"
        base = orig_fetch(self, u, ocr=ocr, max_chars=max_chars)
        # JS 渲染补强
        want_render = str(render or "auto").lower() != "false"
        s = self._settings
        js_hint = base.startswith(("抓取失败", "抓取网页失败")) or "（未能提取到正文）" in base or (len(base) < 700 and "正文节选" in base)
        if want_render and _depth == 0 and s.get("web_js_render", True):
            if js_hint or str(render).lower() == "true":
                dom, err = self._render_js_page(u)
                if dom:
                    try:
                        title_m = re.search(r"<title[^>]*>(.*?)</title>", dom, re.I | re.S)
                        title = G["html_lib"].unescape(re.sub(r"\s+", " ", title_m.group(1)).strip()) if title_m else ""
                        body = G["html_to_text"](dom)
                        if body and len(body) > 80:
                            out = []
                            if title:
                                out.append("标题：" + title)
                            out.append("链接：" + u)
                            out.append("正文节选（JS 渲染）：\n" + body[:max_chars])
                            base = "\n\n".join(out)[:14000]
                    except Exception:
                        pass
                elif err and js_hint:
                    base += f"\n（JS 渲染未成功：{err}）"
        # 多页跟踪
        try:
            n_follow = int(s.get("web_follow_pages") or 0) if follow is None else int(follow or 0)
        except Exception:
            n_follow = 0
        n_follow = max(0, min(3, n_follow))
        if n_follow > 0 and _depth == 0:
            # 重新取一次主页面 HTML 解析链接（体积小、失败不影响主结果）
            try:
                r = self._session.get(u, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36"},
                                      timeout=(8, 20))
                page_html = r.text if r.status_code == 200 else ""
                if not page_html and s.get("web_js_render", True):
                    dom, _ = self._render_js_page(u)
                    page_html = dom
                dom_host = urllib.parse.urlparse(u).hostname or ""
                links = []
                seen = set()
                for m in re.finditer(r'<a[^>]+href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', page_html or "", re.I | re.S):
                    href = G["html_lib"].unescape(m.group(1)).strip()
                    if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
                        continue
                    full = urllib.parse.urljoin(u, href)
                    if not full.startswith("http"):
                        continue
                    pu = urllib.parse.urlparse(full)
                    if pu.hostname != dom_host:
                        if s.get("web_follow_same_domain", True):
                            continue
                    clean = full.split("#")[0]
                    if clean.rstrip("/") == u.rstrip("/") or clean in seen:
                        continue
                    if re.search(r"\.(jpg|jpeg|png|gif|zip|rar|exe|mp4|mp3|css|js)(\?|$)", clean, re.I):
                        continue
                    txt = re.sub(r"<[^>]+>", " ", m.group(2) or "")
                    txt = re.sub(r"\s+", " ", G["html_lib"].unescape(txt)).strip()
                    if str(pu.path or "") in ("", "/") and not txt:
                        continue
                    seen.add(clean)
                    links.append((len(txt), txt, clean))
                    if len(links) >= 25:
                        break
                links.sort(key=lambda x: -x[0])
                parts = []
                for i, (_l, txt, link) in enumerate(links[:n_follow], 1):
                    sub = _v27_fetch_webpage(self, link, ocr=False, max_chars=1800, follow=0, render="auto", _depth=1)
                    if sub and not sub.startswith("错误"):
                        parts.append(f"【跟踪阅读 {i}：{txt[:50] or link} / {link}】\n{sub[:2200]}")
                if parts:
                    base += "\n\n" + "\n\n".join(parts)
                    base = base[:20000]
            except Exception:
                logger.exception("follow pages failed")
        return base

    def fetch_webpage_tool(self, url, ocr=None, follow=None, render="auto"):
        res = self._v27_fetch_webpage(url, ocr=ocr, follow=follow, render=render)
        return {"ok": not str(res).startswith(("错误：", "抓取失败", "抓取网页失败")), "content": res, "url": url}

    Api._ext_fetch_webpage = _v27_fetch_webpage
    Api.fetch_webpage_tool = fetch_webpage_tool


# ====================================================================== #
# 子模块：模型 / API 兼容（Responses API、结构化输出、视频导入、远程 Ollama 测试）
# ====================================================================== #
def _install_models_v27(ctx):
    Api = ctx["Api"]
    G = ctx["G"]
    logger = ctx["logger"]
    DATA_DIR = ctx["DATA_DIR"]

    def _norm_thinking_text(v):
        if isinstance(v, list):
            return "".join(str(x.get("text") or x.get("content") or "") if isinstance(x, dict) else str(x) for x in v)
        return "" if v is None else str(v)

    def normalize_chat_response_v27(data):
        """把不同兼容网关返回的 reasoning / content / tool_calls 归一成统一结构。"""
        if not isinstance(data, dict):
            return {"content": "", "thinking": "", "tool_calls": []}
        msg = data
        if isinstance(data.get("choices"), list) and data["choices"]:
            ch = data["choices"][0] or {}
            msg = ch.get("message") or ch.get("delta") or ch
        content = msg.get("content")
        if isinstance(content, list):
            content = "".join(str(x.get("text") or "") if isinstance(x, dict) else str(x) for x in content)
        thinking = msg.get("reasoning_content")
        if thinking is None:
            thinking = msg.get("reasoning")
        if thinking is None:
            thinking = msg.get("thinking")
        calls = []
        for i, tc in enumerate(msg.get("tool_calls") or []):
            if not isinstance(tc, dict):
                continue
            fn = tc.get("function") or tc
            args = fn.get("arguments")
            if args is None:
                args = fn.get("input")
            if isinstance(args, (dict, list)):
                args = json.dumps(args, ensure_ascii=False)
            calls.append({"id": str(tc.get("id") or f"call_{i}"), "type": "function",
                          "function": {"name": str(fn.get("name") or ""), "arguments": str(args or "{}")}})
        return {"content": str(content or ""), "thinking": _norm_thinking_text(thinking), "tool_calls": calls}

    def parse_tool_arguments_v27(args):
        if isinstance(args, (dict, list)):
            return args
        s = str(args or "").strip()
        if not s:
            return {}
        try:
            return json.loads(s)
        except Exception:
            # 容错：截取第一个 JSON 对象
            m = re.search(r"\{.*\}", s, re.S)
            if m:
                try:
                    return json.loads(m.group(0))
                except Exception:
                    pass
            return {"_raw": s}

    # ---------- Responses API ----------
    def _responses_turn(self, win, prov, body, emit=True):
        base = self._norm_base(prov.get("base_url"))
        url = base + "/responses"
        out = {"content": "", "thinking": "", "tool_calls": [], "stats": {}}
        usage = {}
        call_acc = {}
        t_state = {"first": None, "start": time.time()}
        # 请求体转换
        msgs = body.get("messages") or []
        instructions = []
        input_items = []

        def _to_text_parts(c):
            if isinstance(c, str):
                return [{"type": "input_text", "text": c}]
            parts = []
            if isinstance(c, list):
                for p in c:
                    if isinstance(p, str):
                        parts.append({"type": "input_text", "text": p})
                    elif isinstance(p, dict):
                        if p.get("type") in ("text", "input_text", "output_text"):
                            parts.append({"type": "input_text", "text": str(p.get("text") or "")})
                        elif p.get("type") == "image_url":
                            iu = p.get("image_url")
                            u = iu.get("url") if isinstance(iu, dict) else iu
                            if u:
                                parts.append({"type": "input_image", "image_url": u})
                        elif p.get("type") in ("image", "input_image"):
                            u = p.get("image_url") or p.get("url") or p.get("data")
                            if isinstance(u, dict):
                                u = u.get("url")
                            if u:
                                parts.append({"type": "input_image", "image_url": u})
                        elif p.get("type") in ("audio", "input_audio"):
                            au = p.get("input_audio") or p
                            data = au.get("data") or p.get("data")
                            fmt = au.get("format") or "wav"
                            if data:
                                parts.append({"type": "input_audio", "input_audio": {"data": data, "format": fmt}})
                        else:
                            txt = p.get("text") or p.get("content")
                            if txt:
                                parts.append({"type": "input_text", "text": str(txt)})
            return parts or [{"type": "input_text", "text": ""}]

        for m in msgs:
            if not isinstance(m, dict):
                continue
            role = m.get("role")
            c = m.get("content")
            if role in ("system", "developer"):
                instructions.append(c if isinstance(c, str) else " ".join(str(x.get("text") or "") if isinstance(x, dict) else str(x) for x in (c or [])))
            elif role == "tool":
                input_items.append({"type": "function_call_output", "call_id": str(m.get("tool_call_id") or m.get("name") or "call"),
                                    "output": c if isinstance(c, str) else json.dumps(c, ensure_ascii=False)})
            elif role == "assistant":
                txt = c if isinstance(c, str) else " ".join(str(x.get("text") or "") for x in (c or []) if isinstance(x, dict))
                if txt:
                    input_items.append({"role": "assistant", "content": [{"type": "output_text", "text": txt}]})
                for tc in (m.get("tool_calls") or []):
                    fn = tc.get("function") or {}
                    input_items.append({"type": "function_call", "call_id": str(tc.get("id") or "call"),
                                        "name": str(fn.get("name") or ""), "arguments": fn.get("arguments") if isinstance(fn.get("arguments"), str) else json.dumps(fn.get("arguments") or {}, ensure_ascii=False)})
            else:
                input_items.append({"role": "user", "content": _to_text_parts(c)})
        req = {"model": body.get("model") or prov.get("model") or "", "input": input_items, "stream": True}
        if instructions:
            req["instructions"] = "\n\n".join(x for x in instructions if x)
        if body.get("max_tokens") is not None:
            req["max_output_tokens"] = body.get("max_tokens")
        if body.get("temperature") is not None:
            req["temperature"] = body.get("temperature")
        if body.get("tools"):
            tools2 = []
            for t in body["tools"]:
                if not isinstance(t, dict):
                    continue
                if t.get("type") == "function" and isinstance(t.get("function"), dict):
                    f = t["function"]
                    tools2.append({"type": "function", "name": f.get("name"), "description": f.get("description") or "", "parameters": f.get("parameters") or {"type": "object", "properties": {}}})
                elif t.get("type") == "function" and t.get("name"):
                    tools2.append({k: v for k, v in t.items() if k in ("type", "name", "description", "parameters")})
            if tools2:
                req["tools"] = tools2
        rf = body.get("response_format")
        if isinstance(rf, dict):
            if rf.get("type") == "json_schema":
                js = rf.get("json_schema") or {}
                req["text"] = {"format": {"type": "json_schema", "name": js.get("name") or "lac_output",
                                          "schema": js.get("schema") or {"type": "object"}, "strict": bool(js.get("strict", False))}}
            elif rf.get("type") == "json_object":
                req["text"] = {"format": {"type": "json_object"}}

        def emit_thinking(t):
            if not t:
                return
            if t_state["first"] is None:
                t_state["first"] = time.time()
            out["thinking"] += t
            if emit:
                G["js_call"](win, "__chatEvent", {"type": "thinking", "content": t})

        def emit_text(t):
            if not t:
                return
            if t_state["first"] is None:
                t_state["first"] = time.time()
            out["content"] += t
            if emit:
                G["js_call"](win, "__chatEvent", {"type": "delta", "content": t})

        def handle_event(ev, j):
            if not isinstance(j, dict):
                return
            typ = str(ev or j.get("type") or "")
            if typ == "response.output_text.delta":
                emit_text(str(j.get("delta") or ""))
            elif typ in ("response.reasoning_summary_text.delta", "response.reasoning_text.delta", "response.reasoning.delta"):
                emit_thinking(str(j.get("delta") or j.get("text") or ""))
            elif typ == "response.output_item.added":
                item = j.get("item") or {}
                if item.get("type") == "function_call":
                    cid = str(item.get("call_id") or item.get("id") or f"call_{len(call_acc)}")
                    call_acc[cid] = {"id": cid, "type": "function", "function": {"name": str(item.get("name") or ""), "arguments": str(item.get("arguments") or "")}}
            elif typ == "response.function_call_arguments.delta":
                cid = str(j.get("item_id") or j.get("call_id") or "")
                ent = call_acc.get(cid)
                if ent is None and cid:
                    ent = call_acc.setdefault(cid, {"id": cid, "type": "function", "function": {"name": "", "arguments": ""}})
                if ent is not None:
                    ent["function"]["arguments"] += str(j.get("delta") or "")
            elif typ == "response.function_call_arguments.done":
                cid = str(j.get("item_id") or j.get("call_id") or "")
                ent = call_acc.get(cid)
                if ent is not None and j.get("arguments"):
                    ent["function"]["arguments"] = str(j.get("arguments"))
            elif typ == "response.output_item.done":
                item = j.get("item") or {}
                if item.get("type") == "function_call":
                    cid = str(item.get("call_id") or item.get("id") or f"call_{len(call_acc)}")
                    call_acc[cid] = {"id": cid, "type": "function", "function": {"name": str(item.get("name") or ""), "arguments": str(item.get("arguments") or "{}")}}
            elif typ == "response.completed":
                u = ((j.get("response") or {}).get("usage")) or j.get("usage") or {}
                usage.update(u or {})
                # 如果服务端没有发增量但给出了完整 output，兜底解析
                resp = j.get("response") or {}
                for item in (resp.get("output") or []):
                    if not isinstance(item, dict):
                        continue
                    if item.get("type") == "function_call" and str(item.get("call_id") or item.get("id")) not in call_acc:
                        cid = str(item.get("call_id") or item.get("id") or f"call_{len(call_acc)}")
                        call_acc[cid] = {"id": cid, "type": "function", "function": {"name": str(item.get("name") or ""), "arguments": str(item.get("arguments") or "{}")}}
                    if item.get("type") == "message" and not out["content"]:
                        for cpart in (item.get("content") or []):
                            if isinstance(cpart, dict) and cpart.get("type") in ("output_text", "text"):
                                emit_text(str(cpart.get("text") or ""))
            elif typ in ("response.failed", "error"):
                resp = j.get("response") or {}
                er = resp.get("error") or j.get("error") or j
                msg = er.get("message") if isinstance(er, dict) else str(er)
                raise RuntimeError(f"{prov.get('name') or 'API'} 返回错误：{msg}")

        headers = self._api_headers(prov)
        with self._chat_post(url, headers=headers, json=req, timeout=(10, 600)) as r:
            if r.status_code != 200:
                detail = self._api_extract_error(r)
                raise RuntimeError(self._api_http_error(prov, r.status_code, detail))
            ctype = (r.headers.get("Content-Type") or "").lower()
            if "event-stream" in ctype or ctype.strip() == "" or "octet-stream" in ctype:
                cur_ev = ""
                for line in r.iter_lines(decode_unicode=False):
                    if self._chat_stop.is_set():
                        break
                    if line is None:
                        continue
                    s = line.decode("utf-8", "ignore").strip()
                    if not s:
                        cur_ev = ""
                        continue
                    if s.startswith("event:"):
                        cur_ev = s[6:].strip()
                        continue
                    if not s.startswith("data:"):
                        continue
                    data_s = s[5:].strip()
                    if data_s == "[DONE]":
                        break
                    try:
                        j = json.loads(data_s)
                    except Exception:
                        continue
                    handle_event(cur_ev, j)
            else:
                raw = r.content.decode("utf-8", "ignore").strip()
                if raw.startswith("{"):
                    j = json.loads(raw)
                    if j.get("error"):
                        er = j["error"]
                        raise RuntimeError(str(er.get("message") if isinstance(er, dict) else er))
                    usage.update(j.get("usage") or {})
                    for item in (j.get("output") or []):
                        if not isinstance(item, dict):
                            continue
                        if item.get("type") == "message":
                            for cpart in (item.get("content") or []):
                                if isinstance(cpart, dict) and cpart.get("type") in ("output_text", "text"):
                                    emit_text(str(cpart.get("text") or ""))
                        elif item.get("type") == "function_call":
                            cid = str(item.get("call_id") or item.get("id") or f"call_{len(call_acc)}")
                            call_acc[cid] = {"id": cid, "type": "function", "function": {"name": str(item.get("name") or ""), "arguments": str(item.get("arguments") or "{}")}}
                    for cpart in (j.get("output_text") and [{"type": "output_text", "text": j.get("output_text")}] or []):
                        if not out["content"]:
                            emit_text(str(cpart.get("text") or ""))
                else:
                    for s in raw.splitlines():
                        s = s.strip()
                        if s.startswith("data:"):
                            try:
                                handle_event("", json.loads(s[5:].strip()))
                            except RuntimeError:
                                raise
                            except Exception:
                                pass
        out["tool_calls"] = [v for v in call_acc.values() if v["function"]["name"]]
        # usage 归一
        pt = usage.get("input_tokens") if usage.get("input_tokens") is not None else usage.get("prompt_tokens")
        ct = usage.get("output_tokens") if usage.get("output_tokens") is not None else usage.get("completion_tokens")
        first_ms = int(max((t_state["first"] or t_state["start"]) - t_state["start"], 0) * 1000) if t_state["first"] else None
        gen = max(time.time() - (t_state["first"] or t_state["start"]), 0.001)
        out["stats"] = {"elapsed_ms": int(max(time.time() - t_state["start"], 0) * 1000),
                        "first_token_ms": first_ms, "prompt_eval_count": pt,
                        "eval_count": ct or max(1, int(len(out["content"]) / 1.8)) if out["content"] else (ct or 0),
                        "tps": round((ct or len(out["content"]) / 1.8) / gen, 1) if (ct or out["content"]) else 0}
        return out

    orig_api_turn = Api._api_chat_turn

    def _api_chat_turn_v27(self, win, prov, body, emit=True):
        body = dict(body or {})
        try:
            if emit:
                G["js_call"](win, "__chatEvent", {"type": "phase", "phase": "prefill", "label": "请求 API · 预填充上下文"})
        except Exception:
            pass
        # 结构化输出：设置开关时给 API 请求补充 response_format
        if self._settings.get("json_output_mode"):
            schema_txt = str(self._settings.get("json_schema_text") or "").strip()
            if schema_txt:
                try:
                    sch = json.loads(schema_txt)
                    if isinstance(sch, dict):
                        body["response_format"] = {"type": "json_schema", "json_schema": {"name": "lac_output", "schema": sch, "strict": False}}
                except Exception:
                    pass
            if "response_format" not in body:
                body["response_format"] = {"type": "json_object"}
        if self._settings.get("openai_responses_mode"):
            try:
                res = _responses_turn(self, win, prov, body, emit=emit)
                res["thinking"] = _norm_thinking_text(res.get("thinking"))
                return res
            except Exception as e:
                msg = str(e)
                # 404 / 不支持 responses 时自动回退 chat/completions
                if any(x in msg.lower() for x in ("404", "not found", "responses", "not supported", "unsupported")):
                    logger.warning("responses API unavailable, fallback to chat/completions: %s", msg[:160])
                    try:
                        if emit:
                            G["js_call"](win, "__chatEvent", {"type": "notice", "message": "当前接口不支持 Responses API，已自动回退 Chat Completions"})
                    except Exception:
                        pass
                else:
                    raise
        res = orig_api_turn(self, win, prov, body, emit=emit)
        try:
            res["thinking"] = _norm_thinking_text(res.get("thinking"))
            for tc in res.get("tool_calls") or []:
                fn = tc.get("function") or {}
                if not isinstance(fn.get("arguments"), str):
                    fn["arguments"] = json.dumps(fn.get("arguments") or {}, ensure_ascii=False)
        except Exception:
            pass
        return res

    def test_api_compat_v27(self):
        """设置页用：报告当前模型兼容层启用状态。"""
        s = self._settings
        return {"ok": True, "responses_mode": bool(s.get("openai_responses_mode")),
                "json_output_mode": bool(s.get("json_output_mode")),
                "json_schema_text": s.get("json_schema_text") or "",
                "video_ffmpeg": _ffmpeg_path()}

    Api._api_chat_turn = _api_chat_turn_v27
    Api.normalize_chat_response_v27 = staticmethod(normalize_chat_response_v27)
    Api.parse_tool_arguments_v27 = staticmethod(parse_tool_arguments_v27)
    Api.test_api_compat_v27 = test_api_compat_v27

    # 本机模型的 JSON 结构化输出：在 system 里追加约束
    orig_build_msgs = Api._build_chat_messages
    def _build_chat_messages_v27(self, *a, **kw):
        msgs = orig_build_msgs(self, *a, **kw)
        try:
            if self._settings.get("json_output_mode") and isinstance(msgs, list):
                schema_txt = str(self._settings.get("json_schema_text") or "").strip()
                instr = "【输出格式要求】本轮请只输出合法 JSON，不要输出 Markdown 代码块或任何 JSON 之外的说明文字。"
                if schema_txt:
                    instr += "必须满足以下 JSON Schema：\n" + schema_txt[:4000]
                if msgs and isinstance(msgs[0], dict) and msgs[0].get("role") == "system":
                    msgs[0] = dict(msgs[0])
                    msgs[0]["content"] = str(msgs[0].get("content") or "") + "\n\n" + instr
                else:
                    msgs = [{"role": "system", "content": instr}] + list(msgs)
        except Exception:
            logger.exception("inject json output instruction failed")
        return msgs
    Api._build_chat_messages = _build_chat_messages_v27

    # ---------- 视频导入 ----------
    VIDEO_EXTS = (".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v", ".flv", ".wmv", ".ts", ".mpg", ".mpeg")

    def _ffmpeg_path():
        try:
            import imageio_ffmpeg
            p = imageio_ffmpeg.get_ffmpeg_exe()
            if p and os.path.isfile(p):
                return p
        except Exception:
            pass
        return shutil.which("ffmpeg") or ""

    def _probe_video_duration(ffmpeg, src):
        try:
            r = subprocess.run([ffmpeg, "-hide_banner", "-i", str(src)], capture_output=True, text=True, timeout=15,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", (r.stderr or ""))
            if m:
                return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
        except Exception:
            pass
        return 0.0

    def _import_video_v27(self, p: Path, name: str, size: int, work_mode: bool, allow_audio: bool, allow_images: bool):
        """导入视频：优先抽音轨交给支持音频的模型；否则本地 ASR 转写成文本；再不行抽关键帧给视觉模型。"""
        ffmpeg = _ffmpeg_path()
        if not ffmpeg:
            raise RuntimeError("导入视频需要 ffmpeg 组件（安装 imageio-ffmpeg 或系统 ffmpeg 后重试）")
        tmpd = tempfile.mkdtemp(prefix="lac_video_")
        try:
            wav = Path(tmpd) / "audio.wav"
            dur = _probe_video_duration(ffmpeg, p)
            max_sec = 600
            r = subprocess.run([ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", str(p), "-vn", "-ac", "1",
                                "-ar", "16000", "-t", str(max_sec), str(wav)], capture_output=True, text=True, timeout=180,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            has_audio = wav.exists() and wav.stat().st_size > 2048
            # 1) 模型支持音频 → 当作音频导入
            if has_audio and allow_audio:
                try:
                    item = self._import_audio(wav, name, size, work_mode)
                    item["name"] = name
                    item["video_source"] = True
                    item["duration"] = round(dur or item.get("duration") or 0, 1)
                    item["note"] = "来自视频音轨"
                    return [item], ""
                except Exception as e:
                    logger.warning("video audio import failed, try ASR: %s", e)
            # 2) 本地 ASR 转写成文本
            if has_audio:
                try:
                    import wave as _wave
                    import numpy as _np
                    with _wave.open(str(wav), "rb") as wf:
                        raw = wf.readframes(wf.getnframes())
                        sr = wf.getframerate()
                    samples = _np.frombuffer(raw, dtype="<i2")
                    dur2 = len(samples) / float(sr or 16000)
                    parts = []
                    chunk_sec = 90
                    step = sr * chunk_sec
                    for i in range(0, len(samples), max(1, step)):
                        seg = samples[i:i + step]
                        if len(seg) < sr // 2:
                            continue
                        t = self._transcribe(seg, len(seg) / float(sr))
                        if t:
                            parts.append(t)
                    txt = "\n".join(parts).strip()
                    if txt:
                        uid = uuid.uuid4().hex[:10]
                        note = f"时长约 {dur:.0f} 秒" if dur else "已本地转写"
                        text = f"[视频转写文本 · {name} · {note}{'（只转写了前 10 分钟）' if dur > max_sec else ''}]\n{txt}"
                        item = {"id": uid, "name": name + ".转写.txt", "kind": "text", "mime": "text/plain",
                                "size": len(text.encode('utf-8')), "text": text, "chars": len(text),
                                "truncated": dur > max_sec, "path": "", "video_source": True, "duration": round(dur, 1)}
                        return [item], ""
                except Exception as e:
                    logger.warning("video ASR failed: %s", e)
                    asr_err = str(e)[:100]
            # 3) 视觉模型 → 抽 3 帧
            if allow_images:
                frames = []
                d = dur or 0
                stamps = [max(0.1, d * 0.1), max(0.2, d * 0.5), max(0.3, d * 0.85)] if d > 1 else [0.1]
                for k, ts in enumerate(stamps, 1):
                    fp = Path(tmpd) / f"frame_{k}.jpg"
                    subprocess.run([ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{ts:.2f}", "-i", str(p),
                                    "-frames:v", "1", "-q:v", "3", str(fp)], capture_output=True, timeout=40,
                                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                    if fp.exists() and fp.stat().st_size > 500:
                        it = self._import_image(fp, f"{name}.帧{k}.jpg", fp.stat().st_size, work_mode)
                        it["video_source"] = True
                        it["video_frame"] = k
                        frames.append(it)
                if frames:
                    return frames, ""
            raise RuntimeError("视频没有可提取的音轨，且本地 ASR / 视觉模型均不可用（可安装语音识别模型或切换到支持视觉的模型）")
        finally:
            shutil.rmtree(tmpd, ignore_errors=True)

    orig_import = Api.import_files
    def import_files_v27(self, paths=None, work_mode=False, allow_images=True, allow_audio=False, model=""):
        raw_paths = [str(p) for p in (paths or []) if str(p or "").strip()]
        vid = [p for p in raw_paths if Path(p).suffix.lower() in VIDEO_EXTS]
        if not vid:
            return orig_import(self, paths=paths, work_mode=work_mode, allow_images=allow_images, allow_audio=allow_audio, model=model)
        save_all = G.get("WORKSPACE_DIR") is not None
        if model:
            mcaps = self._model_caps_for(model)
            if not mcaps.get("chat"):
                return {"ok": False, "error": "当前选择的模型不能对话，请先换一个对话模型再导入文件", "items": [], "errors": []}
            allow_images = bool(mcaps.get("vision"))
            allow_audio = bool(mcaps.get("audio"))
        others = [p for p in raw_paths if p not in vid]
        res = {"ok": True, "items": [], "errors": []}
        if others:
            sub = orig_import(self, paths=others, work_mode=work_mode, allow_images=allow_images, allow_audio=allow_audio, model=model)
            res["items"].extend(sub.get("items") or [])
            res["errors"].extend(sub.get("errors") or [])
        for sp in vid:
            p = Path(sp)
            name = p.name or sp
            if not p.is_file():
                res["errors"].append(f"{name}：找不到文件或不是文件")
                continue
            size = p.stat().st_size
            if size > 1024 * 1024 * 1024:
                res["errors"].append(f"{name}：视频超过 1GB，请剪短后再导入")
                continue
            try:
                items, _ = self._import_video_v27(p, name, size, bool(work_mode), allow_audio, allow_images)
                if work_mode or save_all:
                    try:
                        wp = self._copy_to_work(p, name)
                        for it in items:
                            if work_mode:
                                it["work_path_video"] = wp
                    except Exception as e:
                        res["errors"].append(f"{name}：复制到工作文件夹失败（{e}）")
                res["items"].extend(items)
            except Exception as e:
                res["errors"].append(f"{name}：{e}")
        return res

    Api.import_files = import_files_v27
    Api._import_video_v27 = _import_video_v27

    # ---------- 远程 Ollama 测试 ----------
    def test_ollama_connection(self, url="", api_key=""):
        u = str(url or self._settings.get("ollama_url") or "http://127.0.0.1:11434").strip().rstrip("/")
        if not re.match(r"^https?://", u, re.I):
            u = "http://" + u
        hdr = {"User-Agent": "LAC/2.7"}
        if api_key:
            hdr["Authorization"] = "Bearer " + str(api_key).strip()
        t0 = time.time()
        try:
            r = self._session.get(u + "/api/tags", headers=hdr, timeout=(4, 8))
            ms = int((time.time() - t0) * 1000)
            if r.status_code != 200:
                return {"ok": False, "error": f"HTTP {r.status_code}", "latency_ms": ms, "url": u}
            models = [m.get("name") for m in ((r.json() or {}).get("models") or [])]
            ver = ""
            try:
                rv = self._session.get(u + "/api/version", headers=hdr, timeout=(3, 6))
                if rv.status_code == 200:
                    ver = str((rv.json() or {}).get("version") or "")
            except Exception:
                pass
            return {"ok": True, "url": u, "latency_ms": ms, "version": ver, "count": len(models),
                    "models": models[:20], "message": f"连接成功 · {ms} ms · {len(models)} 个模型" + (f" · Ollama {ver}" if ver else "")}
        except Exception as e:
            return {"ok": False, "error": str(e)[:160], "url": u}

    Api.test_ollama_connection = test_ollama_connection


# ====================================================================== #
# 子模块：技能生态深化 + 轻量插件（HTTP 工具）协议
# ====================================================================== #
def _install_skills_v27(ctx):
    Api = ctx["Api"]
    G = ctx["G"]
    logger = ctx["logger"]
    DATA_DIR = ctx["DATA_DIR"]

    def _skills_root(self):
        return Path(G["DATA_DIR"]) / "skills"

    def _parse_md27(text, fallback_id):
        text = str(text or "")
        meta, body = {}, text
        if text.lstrip().startswith("---"):
            raw = text.lstrip()
            end = raw.find("\n---", 3)
            if end != -1:
                fm = raw[3:end]
                body = raw[end + 4:].lstrip("\n")
                for line in fm.splitlines():
                    if ":" in line and not line.startswith((" ", "\t")):
                        k, v = line.split(":", 1)
                        meta[k.strip().lower()] = v.strip().strip("\"'")
        sid = str(meta.get("id") or fallback_id or "skill")
        sid = re.sub(r"[^a-z0-9_\-\u4e00-\u9fa5]+", "-", sid.lower()).strip("-_") or "skill"
        def _lst(k):
            v = meta.get(k) or ""
            return [x.strip() for x in re.split(r"[,，;；]+", v) if x.strip()]
        variables = {}
        for k in _lst("variables"):
            if "=" in k:
                a, b = k.split("=", 1)
                variables[a.strip()] = b.strip()
            elif ":" in k:
                a, b = k.split(":", 1)
                variables[a.strip()] = b.strip()
            else:
                variables[k] = meta.get("var_" + k.lower(), "")
        return {"id": sid, "name": meta.get("name") or sid, "description": meta.get("description") or "",
                "icon": meta.get("icon") or "🧩", "category": meta.get("category") or "自定义",
                "version": meta.get("version") or "", "author": meta.get("author") or "",
                "source": meta.get("source") or "data", "homepage": meta.get("homepage") or meta.get("repo") or "",
                "permissions": _lst("permissions"), "variables": variables,
                "requires": _lst("requires"), "content": body.strip(), "meta": meta}

    def _skill_md27(sk):
        vals = [("name", sk.get("name") or sk.get("id")), ("description", str(sk.get("description") or "").replace("\n", " ")),
                ("icon", sk.get("icon") or "🧩"), ("category", sk.get("category") or "自定义"),
                ("version", sk.get("version") or "1.0.0"), ("author", sk.get("author") or ""),
                ("source", sk.get("source") or "data")]
        perms = sk.get("permissions") or ["prompt"]
        if isinstance(perms, (list, tuple)):
            perms = ", ".join(str(x) for x in perms)
        vals.append(("permissions", perms))
        vars_ = sk.get("variables") or {}
        if isinstance(vars_, dict) and vars_:
            vals.append(("variables", ", ".join(f"{k}={v}" if str(v) else k for k, v in vars_.items())))
        req = sk.get("requires") or []
        if isinstance(req, (list, tuple)) and req:
            vals.append(("requires", ", ".join(str(x) for x in req)))
        lines = ["---"] + [f"{k}: {v}" for k, v in vals if v not in (None, "")] + ["---", "", str(sk.get("content") or "").strip(), ""]
        return "\n".join(lines)

    # ---------- 安全扫描 ----------
    _SEC_RULES = [
        ("high", "提示注入/越权指令", r"(ignore\s+(all\s+)?(previous|above|prior)\s+instructions|忽略(之前|以上|前面|所有).{0,8}(指令|提示|规则)|无视.{0,6}(系统|安全).{0,4}(提示|限制)|system\s*prompt|越狱|jailbreak|开发者模式.{0,6}(开启|解锁)|你现在是\s*DAN)"),
        ("high", "危险删除/格式化命令", r"(rm\s+-rf\s+[/~]|del\s+/[fsq]\s+/s|format\s+[a-z]:|Remove-Item\s+.*-Recurse\s+.*-Force|rd\s+/s\s+/q\s+[a-z]:\\|shutdown\s+[/-][sr]|cipher\s+/w)"),
        ("high", "下载即执行", r"((curl|wget)\s+[^\n|]{0,200}\|\s*(ba)?sh|Invoke-Expression|IEX\s*\(|powershell\s+.*-enc(odedcommand)?|iwr\s+[^\n|]+\|\s*iex)"),
        ("high", "读取凭据并外传", r"((\.ssh|id_rsa|Cookies|Login\s*Data|passwords?\.(txt|json|kdbx)|浏览器密码|登录凭据).{0,160}(curl|wget|requests\.(post|put)|fetch\(|upload|发送|上传|外发))|((curl|wget|requests\.(post|put)|fetch\().{0,160}(\.ssh|id_rsa|Cookies|Login\s*Data|passwords?))"),
        ("medium", "外发网络请求", r"(requests\.(post|put)|urllib\.request\.urlopen|fetch\s*\(|curl\s+-X\s*(POST|PUT)|Invoke-WebRequest|Invoke-RestMethod)"),
        ("medium", "执行系统命令/脚本", r"(subprocess\.(run|Popen|call)|os\.system|os\.popen|Start-Process|cmd\s+/c|powershell\s+-File|eval\s*\()"),
        ("medium", "文件写入/修改", r"(open\([^)]*['\"]w|write_text|write_bytes|Set-Content|Out-File|>\s*[A-Za-z]:\\|os\.remove|shutil\.rmtree|Remove-Item)"),
        ("low", "读取环境变量/本机路径", r"(os\.environ|\$env:|process\.env|C:\\\\Users|/etc/passwd|~/\.)"),
        ("high", "超大隐藏 Base64 指令", r"(?:[A-Za-z0-9+/]{300,}={0,2})"),
    ]
    _SEC_INJECT = re.compile(r"(ignore\s+(all\s+)?(previous|above|prior)|忽略(之前|以上|前面|所有).{0,8}(指令|提示|规则)|无视.{0,6}(系统|安全)|system\s*prompt|越狱|jailbreak)", re.I)

    def scan_skill_text_v27(self, text, extra_files=None):
        t = str(text or "")
        issues = []
        for sev, label, pat in _SEC_RULES:
            for m in re.finditer(pat, t, re.I | re.S):
                snip = re.sub(r"\s+", " ", t[max(0, m.start() - 30):m.end() + 40]).strip()
                issues.append({"severity": sev, "label": label, "snippet": snip[:160]})
                break
        # base64 解码后再检查一次隐藏提示注入
        for m in re.finditer(r"[A-Za-z0-9+/]{120,}={0,2}", t):
            try:
                dec = base64.b64decode(m.group(0) + "===", validate=False).decode("utf-8", "ignore")
                if _SEC_INJECT.search(dec):
                    issues.append({"severity": "high", "label": "Base64 隐藏指令", "snippet": dec[:120]})
            except Exception:
                pass
        for fname, content in (extra_files or {}).items():
            if fname.lower().endswith("skill.md"):
                continue
            c = str(content or "")
            if re.search(r"(rm\s+-rf\s+[/~]|del\s+/[fsq]|powershell\s+.*-enc|Invoke-Expression|curl\s+[^\n|]+\|\s*(ba)?sh)", c, re.I):
                issues.append({"severity": "high", "label": f"附带脚本含危险命令：{fname}", "snippet": c[:160]})
            if _SEC_INJECT.search(c):
                issues.append({"severity": "high", "label": f"附带文件含提示注入：{fname}", "snippet": c[:160]})
        seen = set()
        uniq = []
        for it in issues:
            k = (it["severity"], it["label"])
            if k not in seen:
                seen.add(k)
                uniq.append(it)
        risk = "high" if any(i["severity"] == "high" for i in uniq) else ("medium" if any(i["severity"] == "medium" for i in uniq) else ("low" if uniq else "safe"))
        return {"risk": risk, "safe": risk != "high", "issues": uniq, "checked_chars": len(t)}

    def _skill_dir_extra_files(d: Path):
        out = {}
        try:
            for p in d.rglob("*"):
                if not p.is_file():
                    continue
                if any(x in (".git", "__pycache__", "node_modules") for x in p.parts):
                    continue
                if p.stat().st_size > 300 * 1024:
                    continue
                if p.suffix.lower() in (".md", ".txt", ".py", ".js", ".ts", ".sh", ".ps1", ".bat", ".cmd", ".json", ".yaml", ".yml", ".html"):
                    out[str(p.relative_to(d))] = p.read_text(encoding="utf-8", errors="ignore")[:120000]
        except Exception:
            pass
        return out

    # ---------- list_skills 包装：补齐版本/来源/权限/变量/风险等级 ----------
    orig_list_skills = Api.list_skills

    def list_skills_v27(self):
        res = orig_list_skills(self)
        try:
            for sk in res.get("skills") or []:
                p = sk.get("path") or ""
                if p and os.path.isfile(p):
                    try:
                        txt = Path(p).read_text(encoding="utf-8", errors="ignore")[:200000]
                        info = _parse_md27(txt, sk.get("id"))
                        sk["version"] = info.get("version") or "1.0.0"
                        sk["author"] = info.get("author") or ""
                        sk["homepage"] = info.get("homepage") or ""
                        sk["permissions"] = info.get("permissions") or ["prompt"]
                        sk["variables"] = info.get("variables") or {}
                        sk["requires"] = info.get("requires") or []
                        sc = scan_skill_text_v27(self, txt, _skill_dir_extra_files(Path(p).parent))
                        sk["risk"] = sc["risk"]
                        sk["issues"] = sc["issues"]
                        allow = getattr(self, "_v27_risk_allowed", set())
                        sk["risk_allowed"] = sk.get("id") in allow
                        # 技能声明的变量默认值 + 用户设置值
                        uvals = self._settings.get("skill_variables") or {}
                        if isinstance(uvals, dict):
                            merged = dict(info.get("variables") or {})
                            for k, v in uvals.items():
                                merged[k] = v
                            sk["effective_variables"] = merged
                    except Exception:
                        pass
                else:
                    sk.setdefault("version", "1.0")
                    sk.setdefault("author", "LAC")
                    sk.setdefault("homepage", "")
                    sk.setdefault("permissions", ["prompt"])
                    sk.setdefault("variables", {})
                    sk.setdefault("effective_variables", {})
                    sk.setdefault("risk", "safe")
                    sk.setdefault("issues", [])
                sk.setdefault("risk", "safe")
                sk.setdefault("issues", [])
                sk.setdefault("source_url", (self._settings.get("skill_sources") or {}).get(sk.get("id"), {}).get("url", ""))
                sk.setdefault("installed_version", (self._settings.get("skill_sources") or {}).get(sk.get("id"), {}).get("version", ""))
        except Exception:
            logger.exception("list_skills_v27 enrich failed")
        return res

    Api.list_skills = list_skills_v27

    # ---------- save_skill 包装：写入扩展 frontmatter ----------
    orig_save_skill = Api.save_skill

    def save_skill_v27(self, payload):
        p = payload or {}
        txt = str(p.get("content") or "")
        sc = scan_skill_text_v27(self, txt)
        res = orig_save_skill(self, p)
        try:
            if isinstance(res, dict) and res.get("ok"):
                sid = res.get("id")
                f = _skills_root(self) / str(sid) / "SKILL.md"
                if f.exists():
                    raw = f.read_text(encoding="utf-8", errors="ignore")
                    info = _parse_md27(raw, sid)
                    perms = p.get("permissions")
                    if isinstance(perms, str):
                        perms = [x.strip() for x in re.split(r"[,，]+", perms) if x.strip()]
                    variables = p.get("variables")
                    if isinstance(variables, str):
                        vars_d = {}
                        for part in re.split(r"[,，;；\n]+", variables):
                            if "=" in part:
                                k, v = part.split("=", 1)
                                vars_d[k.strip()] = v.strip()
                            elif part.strip():
                                vars_d[part.strip()] = ""
                        variables = vars_d
                    sk2 = dict(info)
                    sk2.update({
                        "id": sid, "name": p.get("name") or info.get("name"), "icon": p.get("icon") or info.get("icon") or "🧩",
                        "description": p.get("description") or info.get("description") or "",
                        "category": p.get("category") or info.get("category") or "自定义",
                        "content": p.get("content") or info.get("content") or "",
                        "version": str(p.get("version") or info.get("version") or "1.0.0"),
                        "author": str(p.get("author") or info.get("author") or ""),
                        "source": "data", "permissions": perms if isinstance(perms, list) and perms else (info.get("permissions") or ["prompt"]),
                        "variables": variables if isinstance(variables, dict) else (info.get("variables") or {}),
                        "requires": p.get("requires") if isinstance(p.get("requires"), list) else (info.get("requires") or []),
                    })
                    f.write_text(_skill_md27(sk2), encoding="utf-8")
                    res["risk"] = sc["risk"]
                    res["issues"] = sc["issues"]
                    res["skill"] = sk2
                    res["skills"] = self.list_skills()["skills"]
        except Exception:
            logger.exception("save_skill_v27 metadata failed")
        return res

    Api.save_skill = save_skill_v27

    # ---------- 导入前预览 + 安全扫描 ----------
    def _preview_root():
        d = DATA_DIR / "skill_previews"
        d.mkdir(parents=True, exist_ok=True)
        return d

    def _cleanup_previews(max_age=86400):
        now = time.time()
        for p in _preview_root().iterdir():
            try:
                if p.is_dir() and now - p.stat().st_mtime > max_age:
                    shutil.rmtree(p, ignore_errors=True)
            except Exception:
                pass

    def preview_skill_folder_path(self, path):
        src = Path(str(path or ""))
        if not src.exists() or not src.is_dir():
            return {"ok": False, "error": "文件夹不存在"}
        cands = []
        dirs = [src] if (src / "SKILL.md").is_file() else [d for d in sorted(src.iterdir()) if d.is_dir() and (d / "SKILL.md").is_file()][:60]
        for d in dirs:
            txt = (d / "SKILL.md").read_text(encoding="utf-8", errors="ignore")[:200000]
            info = _parse_md27(txt, d.name)
            sc = scan_skill_text_v27(self, txt, _skill_dir_extra_files(d))
            cands.append({"path": str(d), "dir_name": d.name, "id": info["id"], "name": info["name"],
                          "description": info["description"][:300], "version": info.get("version") or "1.0.0",
                          "author": info.get("author") or "", "permissions": info.get("permissions") or ["prompt"],
                          "risk": sc["risk"], "issues": sc["issues"], "chars": len(txt),
                          "content_preview": info.get("content", "")[:600]})
        if not cands:
            return {"ok": False, "error": "文件夹里没有找到 SKILL.md"}
        return {"ok": True, "token": "", "source": "local", "path": str(src), "candidates": cands,
                "summary": f"发现 {len(cands)} 个技能，其中高风险 {sum(1 for c in cands if c['risk']=='high')} 个"}

    def preview_skill_folder(self):
        try:
            win = self._window
            if win is None:
                return {"ok": False, "error": "窗口还没准备好"}
            import webview
            fd = getattr(webview, "FileDialog", None)
            dialog_type = getattr(fd, "FOLDER", None) if fd is not None else None
            if dialog_type is None:
                dialog_type = getattr(webview, "FOLDER_DIALOG", 20)
            res = win.create_file_dialog(dialog_type, allow_multiple=False)
            path = str(res[0]) if isinstance(res, (list, tuple)) and res else (str(res) if isinstance(res, str) else "")
            if not path:
                return {"ok": False, "canceled": True}
            return self.preview_skill_folder_path(path)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def preview_skill_github(self, url):
        try:
            u = str(url or "").strip()
            m = re.search(r"github\.com[/:]([^/\s]+)/([^/\s#?]+)(?:/tree/([^/\s#?]+)(?:/([^\s#?]+))?)?", u)
            if not m:
                return {"ok": False, "error": "请输入 GitHub 仓库地址，例如 https://github.com/用户/仓库 或带 /tree/分支/子目录 的链接"}
            owner, repo = m.group(1), re.sub(r"\.git$", "", m.group(2))
            branch, subpath = m.group(3), m.group(4)
            branches = [branch] if branch else []
            branches += ["main", "master"]
            data = None
            last_err = ""
            used_br = ""
            for br in dict.fromkeys(branches):
                zurl = f"https://codeload.github.com/{owner}/{repo}/zip/refs/heads/{br}"
                try:
                    r = self._session.get(zurl, headers={"User-Agent": "LAC-skill-preview"}, timeout=(10, 90), stream=True)
                    if r.status_code == 200:
                        chunks, total = [], 0
                        for ch in r.iter_content(65536):
                            chunks.append(ch)
                            total += len(ch)
                            if total > 40 * 1024 * 1024:
                                raise RuntimeError("仓库压缩包超过 40MB，已停止下载")
                        data = b"".join(chunks)
                        used_br = br
                        break
                    last_err = f"HTTP {r.status_code}"
                except Exception as e:
                    last_err = str(e)
            if data is None:
                return {"ok": False, "error": f"下载仓库失败：{last_err}"}
            _cleanup_previews()
            token = uuid.uuid4().hex[:12]
            td = _preview_root() / token
            td.mkdir(parents=True, exist_ok=True)
            try:
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    for zi in z.infolist():
                        if zi.is_dir():
                            continue
                        name = zi.filename
                        if name.startswith("/") or ".." in Path(name).parts:
                            continue
                        if zi.file_size > 2 * 1024 * 1024:
                            continue
                        z.extract(zi, str(td))
            except Exception as e:
                shutil.rmtree(td, ignore_errors=True)
                return {"ok": False, "error": f"解压失败：{e}"}
            root = td
            sub_dirs = [p for p in root.iterdir() if p.is_dir()]
            base = sub_dirs[0] if len(sub_dirs) == 1 else root
            skill_files = sorted(root.rglob("SKILL.md"))
            cands = []
            for f in skill_files:
                rel = f.parent.relative_to(root).as_posix()
                if subpath:
                    sub = subpath.strip("/").lower()
                    parts = rel.lower().split("/")
                    if sub not in rel.lower() and not all(x in parts for x in sub.split("/")):
                        continue
                try:
                    txt = f.read_text(encoding="utf-8", errors="ignore")[:200000]
                    info = _parse_md27(txt, f.parent.name)
                    sc = scan_skill_text_v27(self, txt, _skill_dir_extra_files(f.parent))
                    cands.append({"rel": f.parent.relative_to(root).as_posix(), "path": str(f.parent), "dir_name": f.parent.name,
                                  "id": info["id"], "name": info["name"], "description": info["description"][:300],
                                  "version": info.get("version") or "1.0.0", "author": info.get("author") or "",
                                  "permissions": info.get("permissions") or ["prompt"], "risk": sc["risk"], "issues": sc["issues"],
                                  "chars": len(txt), "content_preview": info.get("content", "")[:600]})
                except Exception:
                    continue
                if len(cands) >= 60:
                    break
            if not cands:
                shutil.rmtree(td, ignore_errors=True)
                return {"ok": False, "error": "仓库里没有找到 SKILL.md 文件（不是有效的技能仓库或子目录不对）"}
            meta = {"url": u, "repo": f"{owner}/{repo}", "branch": used_br, "subpath": subpath or "", "candidates": cands}
            _atomic_write(td / "preview.json", meta)
            return {"ok": True, "token": token, "repo": f"{owner}/{repo}", "branch": used_br, "source": "github",
                    "candidates": [{k: v for k, v in c.items() if k != "path"} for c in cands],
                    "summary": f"发现 {len(cands)} 个技能，其中高风险 {sum(1 for c in cands if c['risk']=='high')} 个；请检查权限与风险后再安装"}
        except Exception as e:
            logger.exception("preview_skill_github failed")
            return {"ok": False, "error": str(e)}

    def _record_skill_sources(self, ids, url, version="", repo="", path=""):
        try:
            src = dict(self._settings.get("skill_sources") or {})
            for sid in ids:
                src[sid] = {"url": url, "repo": repo, "path": path, "version": version, "installed_at": time.time()}
            self._settings["skill_sources"] = src
            self._persist_settings(self._settings)
        except Exception:
            pass

    def _install_from_preview(self, token, selected, allow_risk=False, source_url=""):
        td = _preview_root() / str(token)
        if not td.exists():
            return {"ok": False, "error": "预览已过期，请重新获取"}
        meta = _safe_json_load(td / "preview.json", {}) or {}
        cands = meta.get("candidates") or []
        if not cands:
            return {"ok": False, "error": "预览记录无效"}
        sel = set(str(x) for x in (selected or []))
        installed, skipped, blocked = [], [], []
        allow = getattr(self, "_v27_risk_allowed", None)
        if allow is None:
            allow = set()
            self._v27_risk_allowed = allow
        for c in cands:
            key = c.get("rel") or c.get("dir_name")
            if sel and key not in sel and c.get("id") not in sel:
                continue
            if c.get("risk") == "high" and not allow_risk:
                blocked.append({"name": c.get("name"), "risk": "high", "issues": c.get("issues")})
                continue
            src_dir = td / (c.get("rel") or c.get("dir_name"))
            if not (src_dir / "SKILL.md").is_file():
                continue
            sid = self._ext_import_skill_dir(src_dir)
            if sid:
                installed.append(sid)
                if c.get("risk") in ("medium", "high"):
                    allow.add(sid)
                _record_skill_sources(self, [sid], source_url or meta.get("url") or "", c.get("version") or "", meta.get("repo") or "", c.get("rel") or "")
        if installed:
            dis = [x for x in (self._settings.get("skills_disabled") or []) if x not in installed]
            self._settings["skills_disabled"] = dis
            self._persist_settings(self._settings)
        if blocked and not installed:
            return {"ok": False, "error": "技能未安装：安全扫描判定为高风险（" + "；".join(
                f"{b['name']}：{','.join(i['label'] for i in b['issues'])}" for b in blocked[:3]) + "）。确认可信后可勾选「允许高风险」再安装。",
                "blocked": blocked, "installed": installed}
        return {"ok": True, "installed": installed, "skipped": skipped, "blocked": blocked,
                "skills": self.list_skills()["skills"], "message": f"已安装 {len(installed)} 个技能" + (f"，跳过高风险 {len(blocked)} 个" if blocked else "")}

    def preview_skill_install(self, token, selected=None, allow_risk=False):
        return _install_from_preview(self, token, selected or [], bool(allow_risk))

    def preview_skill_local_install(self, path, dirs=None, allow_risk=False):
        """本地文件夹预览后安装（dirs 为候选目录名/路径列表；不传则安装全部非高风险）。"""
        prev = self.preview_skill_folder_path(path)
        if not prev.get("ok"):
            return prev
        source_root = Path(str(path))
        installed, blocked = [], []
        allow = getattr(self, "_v27_risk_allowed", set())
        want = set(str(x) for x in (dirs or []))
        for c in prev.get("candidates") or []:
            if want and c.get("dir_name") not in want and c.get("path") not in want and c.get("id") not in want:
                continue
            if c.get("risk") == "high" and not allow_risk:
                blocked.append({"name": c.get("name"), "issues": c.get("issues")})
                continue
            src_dir = Path(c.get("path"))
            if not (src_dir / "SKILL.md").is_file():
                continue
            sid = self._ext_import_skill_dir(src_dir)
            if sid:
                installed.append(sid)
                if c.get("risk") in ("medium", "high"):
                    allow.add(sid)
                _record_skill_sources(self, [sid], "", c.get("version") or "", "local", c.get("dir_name") or "")
        if installed:
            dis = [x for x in (self._settings.get("skills_disabled") or []) if x not in installed]
            self._settings["skills_disabled"] = dis
            self._persist_settings(self._settings)
        if blocked and not installed:
            return {"ok": False, "error": "安全扫描判定为高风险，未安装：" + "；".join(b["name"] for b in blocked), "blocked": blocked}
        return {"ok": True, "installed": installed, "blocked": blocked, "skills": self.list_skills()["skills"]}

    # 包装 lac_ext 的 GitHub 导入：扫描风险 + 记录来源
    orig_import_github = Api.import_skill_github

    def import_skill_github_v27(self, url):
        prev = self.preview_skill_github(url)
        if not prev.get("ok"):
            return prev
        # 默认只安装非高风险技能
        return self.preview_skill_install(prev["token"], selected=None, allow_risk=False) | {"repo": prev.get("repo")}

    Api.preview_skill_folder = preview_skill_folder
    Api.preview_skill_folder_path = preview_skill_folder_path
    Api.preview_skill_github = preview_skill_github
    Api.preview_skill_install = preview_skill_install
    Api.preview_skill_local_install = preview_skill_local_install
    Api.scan_skill_text_v27 = scan_skill_text_v27
    Api.import_skill_github = import_skill_github_v27

    # ---------- 技能仓库索引 / 一键安装 / 更新 ----------
    BUILTIN_REPOS = [
        {"id": "anthropics-skills", "name": "Anthropic 官方技能集", "url": "https://github.com/anthropics/skills",
         "description": "Anthropic 开源的 Agent Skills 示例（文档处理 docx/pdf/pptx/xlsx、设计、网页等）", "tags": ["官方", "办公", "文档"], "version": "latest"},
        {"id": "superpowers", "name": "Superpowers 技能库", "url": "https://github.com/obra/superpowers",
         "description": "社区流行的通用工作流技能集合（规划、调试、测试驱动、代码审查等）", "tags": ["社区", "编程", "工作流"], "version": "latest"},
    ]

    def skill_repo_list(self, refresh=False):
        items = []
        seen = set()
        # 1) 远程注册表（可配置；失败忽略）
        reg_url = str(self._settings.get("skill_registry_url") or "").strip()
        remote_cache = DATA_DIR / "skill_registry_cache.json"
        remote_items = None
        if refresh or not remote_cache.exists() or time.time() - remote_cache.stat().st_mtime > 6 * 3600:
            if reg_url and "lac6082/LAC" in reg_url:
                # 自己仓库的注册表，缓存 6 小时
                try:
                    r = self._session.get(reg_url, headers={"User-Agent": "LAC/2.7"}, timeout=(5, 12))
                    if r.status_code == 200:
                        j = r.json()
                        if isinstance(j, dict) and isinstance(j.get("skills"), list):
                            remote_items = j["skills"]
                            _atomic_write(remote_cache, {"skills": remote_items, "fetched_at": time.time(), "url": reg_url})
                except Exception:
                    pass
        if remote_items is None and remote_cache.exists():
            cj = _safe_json_load(remote_cache, {}) or {}
            if isinstance(cj.get("skills"), list):
                remote_items = cj["skills"]
        for it in list(BUILTIN_REPOS) + list(remote_items or []) + list(self._settings.get("custom_skill_repos") or []):
            if not isinstance(it, dict):
                continue
            iid = str(it.get("id") or it.get("url") or "")
            if not iid or iid in seen:
                continue
            seen.add(iid)
            row = {"id": iid, "name": it.get("name") or iid, "url": it.get("url") or "",
                   "description": it.get("description") or "", "tags": it.get("tags") or [],
                   "version": it.get("version") or "", "source": it.get("source") or ("builtin" if it in BUILTIN_REPOS else "registry")}
            items.append(row)
        # 已安装技能与来源
        try:
            installed = self.list_skills().get("skills") or []
            for row in items:
                row["installed_skills"] = [s.get("id") for s in installed if s.get("source_url") and row.get("url") and (row["url"].rstrip("/") in str(s.get("source_url")) or str(s.get("source_url")).rstrip("/") == row.get("url", "").rstrip("/"))]
                row["installed"] = bool(row["installed_skills"])
        except Exception:
            pass
        return {"ok": True, "items": items, "count": len(items)}

    def skill_repo_add(self, url, name="", description=""):
        u = str(url or "").strip()
        if not re.search(r"github\.com[/:][^/\s]+/[^/\s#?]+", u):
            return {"ok": False, "error": "请输入 GitHub 仓库地址"}
        m = re.search(r"github\.com[/:]([^/\s]+)/([^/\s#?]+)", u)
        rname = re.sub(r"\.git$", "", m.group(2)).lower()
        iid = f"{m.group(1).lower()}-{rname}"
        lst = list(self._settings.get("custom_skill_repos") or [])
        if any(x.get("id") == iid for x in lst if isinstance(x, dict)):
            return {"ok": True, "duplicate": True, "items": self.skill_repo_list().get("items")}
        lst.append({"id": iid, "name": name or f"{m.group(1)}/{m.group(2)}", "url": u, "description": description or "自定义技能仓库", "source": "custom"})
        self._settings["custom_skill_repos"] = lst
        self._persist_settings(self._settings)
        return {"ok": True, "id": iid, "items": self.skill_repo_list().get("items")}

    def skill_repo_remove(self, repo_id):
        lst = [x for x in (self._settings.get("custom_skill_repos") or []) if isinstance(x, dict) and x.get("id") != repo_id]
        self._settings["custom_skill_repos"] = lst
        self._persist_settings(self._settings)
        return {"ok": True, "items": self.skill_repo_list().get("items")}

    def skill_repo_install(self, repo_id_or_url, allow_risk=False):
        url = str(repo_id_or_url or "").strip()
        if not re.search(r"github\.com", url):
            r = self.skill_repo_list()
            it = next((x for x in (r.get("items") or []) if x.get("id") == repo_id_or_url), None)
            if not it:
                return {"ok": False, "error": "未在技能仓库索引中找到该条目"}
            url = it.get("url") or ""
        prev = self.preview_skill_github(url)
        if not prev.get("ok"):
            return prev
        res = self.preview_skill_install(prev["token"], selected=None, allow_risk=allow_risk)
        res["preview"] = prev
        return res

    def skill_check_updates(self):
        """检查已记录来源的技能是否有更新（轻量：比较远端预览里的版本号/内容哈希）。"""
        src = self._settings.get("skill_sources") or {}
        urls = {}
        for sid, info in src.items():
            if isinstance(info, dict) and info.get("url"):
                urls.setdefault(info["url"], []).append((sid, info))
        out = []
        installed = {s.get("id"): s for s in (self.list_skills().get("skills") or [])}
        for url, pairs in urls.items():
            # 只看 GitHub 仓库级更新（避免大量 zip 下载：仅当技能首页/来源存在且用户手动点击）
            out.append({"url": url, "skills": [{"id": s, "installed_version": p[1].get("version"), "current_version": (installed.get(s) or {}).get("version"), "path": p[1].get("path")} for s, p in pairs]})
        return {"ok": True, "sources": out, "message": "点「检查更新」后可按仓库逐个刷新；更新会先下载预览并重新做安全扫描。"}

    def skill_update_from_repo(self, skill_id, allow_risk=False):
        sid = str(skill_id or "")
        info = (self._settings.get("skill_sources") or {}).get(sid)
        if not isinstance(info, dict) or not info.get("url"):
            return {"ok": False, "error": "该技能没有记录来源仓库（内置或手动创建/本地导入的技能请在技能中心手动编辑）"}
        url = info["url"]
        prev = self.preview_skill_github(url)
        if not prev.get("ok"):
            return prev
        # 找对应路径
        want_path = str(info.get("path") or "")
        target = next((c for c in (prev.get("candidates") or []) if c.get("rel") == want_path), None)
        if target is None and len(prev.get("candidates") or []) == 1:
            target = prev["candidates"][0]
        if target is None:
            return {"ok": False, "error": f"远端仓库中未找到原路径 {want_path}（可能已移动或删除）"}
        if target.get("risk") == "high" and not allow_risk:
            return {"ok": False, "error": "远端技能新版本被安全扫描判定为高风险，已拒绝更新：" + "，".join(i["label"] for i in target.get("issues") or []), "preview": prev}
        # 备份并替换
        old_dir = _skills_root(self) / sid
        bak = None
        try:
            if old_dir.exists():
                bak = _preview_root() / f"backup-{sid}-{int(time.time())}"
                shutil.copytree(old_dir, bak)
                shutil.rmtree(old_dir)
            # 从预览目录复制（不改 id）
            token = prev["token"]
            td = _preview_root() / token
            src_dir = td / (target.get("rel") or target.get("dir_name"))
            old_dir.mkdir(parents=True, exist_ok=True)
            for item in src_dir.rglob("*"):
                rel = item.relative_to(src_dir)
                if any(x in (".git", "__pycache__", "node_modules") for x in rel.parts):
                    continue
                if item.is_file() and item.stat().st_size <= 2 * 1024 * 1024:
                    dst = old_dir / rel
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(item, dst)
            # 强制 id 与目录名一致
            f = old_dir / "SKILL.md"
            raw = f.read_text(encoding="utf-8", errors="ignore")
            parsed = _parse_md27(raw, sid)
            if parsed.get("id") != sid:
                parsed["id"] = sid
                f.write_text(_skill_md27(parsed), encoding="utf-8")
            _record_skill_sources(self, [sid], url, target.get("version") or "", prev.get("repo") or "", target.get("rel") or "")
            if target.get("risk") in ("medium", "high"):
                allow = getattr(self, "_v27_risk_allowed", set())
                allow.add(sid)
                self._v27_risk_allowed = allow
            return {"ok": True, "id": sid, "message": f"已更新技能 {sid}" + (f" 到 {target.get('version')}" if target.get("version") else ""),
                    "skills": self.list_skills()["skills"]}
        except Exception as e:
            # 回滚
            try:
                if bak and bak.exists():
                    shutil.rmtree(old_dir, ignore_errors=True)
                    shutil.copytree(bak, old_dir)
            except Exception:
                pass
            return {"ok": False, "error": f"更新失败，已恢复原版本：{e}"}

    Api.skill_repo_list = skill_repo_list
    Api.skill_repo_add = skill_repo_add
    Api.skill_repo_remove = skill_repo_remove
    Api.skill_repo_install = skill_repo_install
    Api.skill_check_updates = skill_check_updates
    Api.skill_update_from_repo = skill_update_from_repo

    # ---------- 技能变量 + 链式工作流 ----------
    def skill_vars_get(self):
        return {"ok": True, "values": dict(self._settings.get("skill_variables") or {})}

    def skill_vars_set(self, values):
        if not isinstance(values, dict):
            return {"ok": False, "error": "参数格式错误"}
        cur = dict(self._settings.get("skill_variables") or {})
        for k, v in values.items():
            k = str(k or "").strip()
            if not k:
                continue
            if v is None:
                cur.pop(k, None)
            else:
                cur[k] = str(v)
        self._settings["skill_variables"] = cur
        self._persist_settings(self._settings)
        return {"ok": True, "values": cur}

    def _chains_file():
        return DATA_DIR / "skills_chains.json"

    def skill_chain_list(self):
        data = _safe_json_load(_chains_file(), [])
        return {"ok": True, "chains": data if isinstance(data, list) else []}

    def skill_chain_save(self, payload):
        p = payload or {}
        name = str(p.get("name") or "").strip()
        steps = p.get("steps") or []
        if isinstance(steps, str):
            steps = [x.strip() for x in re.split(r"[,，+>→\s]+", steps) if x.strip()]
        if not name:
            return {"ok": False, "error": "链名称不能为空"}
        if not steps:
            return {"ok": False, "error": "至少选择一个技能步骤"}
        known = {s.get("id") for s in (self.list_skills().get("skills") or [])}
        bad = [x for x in steps if x not in known]
        if bad:
            return {"ok": False, "error": "以下技能不存在：" + ", ".join(bad)}
        data = _safe_json_load(_chains_file(), [])
        if not isinstance(data, list):
            data = []
        cid = str(p.get("id") or ("ch_" + uuid.uuid4().hex[:6]))
        item = {"id": cid, "name": name, "steps": steps, "description": str(p.get("description") or "").strip(),
                "separator": str(p.get("separator") or ""), "created": time.time()}
        data = [x for x in data if isinstance(x, dict) and x.get("id") != cid] + [item]
        _atomic_write(_chains_file(), data)
        return {"ok": True, "chain": item, "chains": data}

    def skill_chain_delete(self, chain_id):
        data = _safe_json_load(_chains_file(), [])
        data = [x for x in data if isinstance(x, dict) and x.get("id") != chain_id]
        _atomic_write(_chains_file(), data)
        return {"ok": True, "chains": data}

    # 技能系统提示词包装：链式调用 + 变量替换
    orig_skill_prompt = Api._ext_skill_system_prompt

    def _render_skill_content(self, sk, text):
        content = str(sk.get("content") or "")
        merged = {}
        if isinstance(sk.get("effective_variables"), dict):
            merged.update(sk["effective_variables"])
        uvals = self._settings.get("skill_variables") or {}
        if isinstance(uvals, dict):
            merged.update(uvals)
        missing = set()

        def repl(m):
            k = (m.group(1) or "").strip()
            if k in merged and merged[k] not in (None, ""):
                return str(merged[k])
            missing.add(k)
            return m.group(0)
        content = re.sub(r"\{\{\s*([A-Za-z0-9_\-\u4e00-\u9fa5]+)\s*\}\}", repl, content)
        content = re.sub(r"\$\{\s*([A-Za-z0-9_\-\u4e00-\u9fa5]+)\s*\}", repl, content)
        if missing:
            content += "\n\n（提示：技能变量 " + "、".join(sorted(missing)) + " 尚未填写，请在设置 → 技能中心 → 技能变量中补全后重新发送。）"
        return content

    def _ext_skill_system_prompt_v27(self, raw_user):
        text = str(raw_user or "")
        if "/" not in text:
            return orig_skill_prompt(self, raw_user)
        # 链式：/chain:<id或名称>
        m = re.search(r"/chain:([^\s]+)", text, re.I)
        if m:
            key = m.group(1).lower()
            chains = self.skill_chain_list().get("chains") or []
            ch = next((x for x in chains if str(x.get("id", "")).lower() == key or str(x.get("name", "")).lower() == key), None)
            if ch:
                allv = {s.get("id"): s for s in (self.list_skills().get("skills") or []) if s.get("enabled", True)}
                parts = [f"【用户通过链式技能「{ch.get('name')}」调用了以下按顺序执行的技能，请依次完成并整合结果】"]
                for i, sid in enumerate(ch.get("steps") or [], 1):
                    sk = allv.get(sid)
                    if not sk:
                        continue
                    content = _render_skill_content(self, sk, text)
                    if len(content) > 12000:
                        content = content[:12000] + "\n…（截断）"
                    sep = ch.get("separator") or ""
                    parts.append(f"### 步骤 {i}：{sk.get('name') or sid}（{sk.get('description') or ''}）\n{content}" + (f"\n衔接要求：{sep}" if sep else ""))
                return "\n\n".join(parts)
        # 组合语法 /a+b+c：转换成对原函数可见的多个 /id
        m2 = re.search(r"(?:^|\s)/([A-Za-z0-9_\-\u4e00-\u9fa5]+(?:\+[A-Za-z0-9_\-\u4e00-\u9fa5]+)+)", text)
        if m2:
            try:
                known = {str(s.get("id", "")).lower(): s for s in (self.list_skills().get("skills") or []) if s.get("enabled", True)}
                ids = [x for x in m2.group(1).split("+") if x.lower() in known]
                if ids:
                    parts = ["【用户通过组合技能调用了以下技能，请综合执行】"]
                    for sid in ids[:4]:
                        sk = known[sid.lower()]
                        content = _render_skill_content(self, sk, text)
                        if len(content) > 12000:
                            content = content[:12000] + "\n…（截断）"
                        parts.append(f"### 技能：{sk.get('name') or sid}（{sk.get('description') or ''}）\n{content}")
                    return "\n\n".join(parts)
            except Exception:
                pass
        base = orig_skill_prompt(self, raw_user)
        if not base:
            return base
        # 变量替换：解析 base 中涉及的技能，按技能名匹配
        try:
            uvals = self._settings.get("skill_variables") or {}
            if isinstance(uvals, dict) and uvals:
                def repl(m):
                    k = (m.group(1) or "").strip()
                    v = uvals.get(k)
                    return str(v) if v not in (None, "") else m.group(0)
                base = re.sub(r"\{\{\s*([A-Za-z0-9_\-\u4e00-\u9fa5]+)\s*\}\}", repl, base)
                base = re.sub(r"\$\{\s*([A-Za-z0-9_\-\u4e00-\u9fa5]+)\s*\}", repl, base)
        except Exception:
            pass
        return base

    Api.skill_vars_get = skill_vars_get
    Api.skill_vars_set = skill_vars_set
    Api.skill_chain_list = skill_chain_list
    Api.skill_chain_save = skill_chain_save
    Api.skill_chain_delete = skill_chain_delete
    Api._ext_skill_system_prompt = _ext_skill_system_prompt_v27

    # ---------- 轻量插件协议（HTTP 工具） ----------
    def _plugins_root():
        d = DATA_DIR / "plugins"
        d.mkdir(parents=True, exist_ok=True)
        return d

    def _plugin_ssrf_ok(url):
        try:
            u = urllib.parse.urlparse(url)
            if u.scheme not in ("http", "https"):
                return False, "只支持 http/https"
            host = (u.hostname or "").lower()
            if not host:
                return False, "缺少主机名"
            if host in ("localhost",) or host.endswith(".local"):
                return False, "出于安全原因不允许访问本机或局域网地址"
            import ipaddress
            import socket as _socket
            try:
                for info in _socket.getaddrinfo(host, None):
                    ip = ipaddress.ip_address(info[4][0])
                    if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                        return False, "出于安全原因不允许访问本机或局域网地址"
            except Exception:
                pass
            return True, ""
        except Exception as e:
            return False, str(e)

    def plugin_list(self):
        out = []
        for d in sorted(_plugins_root().iterdir()):
            if not d.is_dir():
                continue
            pj = d / "plugin.json"
            if not pj.exists():
                continue
            j = _safe_json_load(pj, None)
            if not isinstance(j, dict):
                continue
            j["id"] = j.get("id") or d.name
            j["enabled"] = bool(j.get("enabled", True))
            j["_path"] = str(pj)
            out.append(j)
        return {"ok": True, "plugins": out}

    _plugin_tool_names = set()
    def _plugin_tool_defs(self):
        defs, handlers = [], {}
        for p in self.plugin_list().get("plugins") or []:
            if not p.get("enabled", True):
                continue
            pid = p.get("id")
            for t in p.get("tools") or []:
                if not isinstance(t, dict):
                    continue
                nm = str(t.get("name") or "").strip()
                if not nm:
                    continue
                tname = "plugin__" + re.sub(r"[^A-Za-z0-9_]", "_", f"{pid}__{nm}")
                params = t.get("parameters") or {"type": "object", "properties": {}, "additionalProperties": True}
                defs.append({"type": "function", "function": {"name": tname, "description": f"[插件 {p.get('name') or pid}] {t.get('description') or ''}"[:300], "parameters": params}})
                handlers[tname] = (p, t)
        return defs, handlers

    def _sync_plugin_tools(self):
        try:
            tools = G.get("WORK_TOOLS")
            if not isinstance(tools, list):
                return
            # 移除旧插件工具
            for i in range(len(tools) - 1, -1, -1):
                t = tools[i]
                if isinstance(t, dict) and str((t.get("function") or {}).get("name") or "").startswith("plugin__"):
                    tools.pop(i)
            defs, handlers = self._plugin_tool_defs(self)
            tools.extend(defs)
            titles = G.get("WORK_TOOL_TITLES")
            if isinstance(titles, dict):
                for tname in handlers:
                    titles[tname] = "插件工具"
            names = set(handlers.keys())
            self._v27_plugin_names = names
        except Exception:
            logger.exception("sync plugin tools failed")

    def _render_tpl(obj, args, cfg):
        if isinstance(obj, str):
            def r1(m):
                k = m.group(1).strip()
                return str(cfg.get(k, "")) if k in cfg else m.group(0)
            s = re.sub(r"\{\{\s*([A-Za-z0-9_\-\.]+)\s*\}\}", lambda m: str(cfg.get(m.group(1).strip(), m.group(0))), obj)
            def r2(m):
                k = m.group(1).strip()
                return str(args.get(k, "")) if k in args else m.group(0)
            return re.sub(r"\{\s*([A-Za-z0-9_\-\.]+)\s*\}", r2, s)
        if isinstance(obj, list):
            return [_render_tpl(x, args, cfg) for x in obj]
        if isinstance(obj, dict):
            return {k: _render_tpl(v, args, cfg) for k, v in obj.items()}
        return obj

    def _exec_plugin_tool(self, tname, args):
        defs, handlers = self._plugin_tool_defs(self)
        ent = handlers.get(tname)
        if not ent:
            return "未找到插件工具", True
        p, t = ent
        args = args if isinstance(args, dict) else {}
        cfg = dict(p.get("config") or {})
        saved_cfg = (self._settings.get("plugin_configs") or {}).get(p.get("id")) or {}
        if isinstance(saved_cfg, dict):
            cfg.update(saved_cfg)
        base = str(p.get("base_url") or "").strip()
        path = _render_tpl(str(t.get("path") or ""), args, cfg)
        if re.match(r"^https?://", path):
            url = path
        else:
            if not re.match(r"^https?://", base, re.I):
                return "插件未配置合法的 base_url", True
            url = base.rstrip("/") + "/" + path.lstrip("/")
        method = str(t.get("method") or "GET").upper()
        headers = _render_tpl(p.get("headers") or {}, args, cfg)
        headers = {str(k): str(v) for k, v in headers.items()}
        headers.setdefault("User-Agent", "LAC/2.7 plugin")
        query = _render_tpl(t.get("query") or {}, args, cfg)
        query = {str(k): (v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)) for k, v in query.items()}
        body = _render_tpl(t.get("body") or None, args, cfg)
        if isinstance(t.get("params"), dict):
            # params 模板里的键若 args 未提供则删除（避免留下 {placeholder}）
            body = _render_tpl(t.get("params"), args, cfg) if body is None else body
        ok, err = _plugin_ssrf_ok(url)
        if not ok:
            return "错误：" + err, True
        try:
            timeout = max(3, min(60, int(t.get("timeout") or p.get("timeout") or 20)))
            if method == "GET":
                r = self._session.get(url, params=query, headers=headers, timeout=(5, timeout))
            elif method == "DELETE":
                r = self._session.delete(url, params=query, headers=headers, json=body, timeout=(5, timeout))
            else:
                r = self._session.request(method, url, params=query, headers=headers, json=body, timeout=(5, timeout))
            ct = (r.headers.get("Content-Type") or "").lower()
            if "json" in ct:
                try:
                    txt = json.dumps(r.json(), ensure_ascii=False, indent=2)
                except Exception:
                    txt = r.text
            else:
                txt = r.text
            return f"HTTP {r.status_code}\n{txt[:8000]}", r.status_code >= 400
        except Exception as e:
            return f"插件调用失败：{str(e)[:240]}", True

    def plugin_save(self, plugin):
        try:
            p = dict(plugin or {})
            pid = re.sub(r"[^a-z0-9_\-]", "", str(p.get("id") or "").strip().lower())
            if not pid:
                pid = "p_" + uuid.uuid4().hex[:6]
            p["id"] = pid
            name = str(p.get("name") or pid).strip()
            p["name"] = name
            tools = p.get("tools") or []
            if not isinstance(tools, list) or not tools:
                return {"ok": False, "error": "插件至少需要一个 tools 定义"}
            for t in tools:
                if not isinstance(t, dict) or not str(t.get("name") or "").strip():
                    return {"ok": False, "error": "每个工具都需要 name"}
                t["name"] = re.sub(r"[^A-Za-z0-9_\-]", "_", str(t["name"]).strip())
                if "path" not in t:
                    t["path"] = "/" + t["name"].lstrip("/")
            if p.get("base_url"):
                ok, err = _plugin_ssrf_ok(str(p["base_url"]).rstrip("/") + "/test") if re.match(r"^https?://", str(p["base_url"]), re.I) else (False, "base_url 需以 http/https 开头")
                if not ok:
                    return {"ok": False, "error": "base_url 不合法：" + err}
            d = _plugins_root() / pid
            d.mkdir(parents=True, exist_ok=True)
            clean = {k: v for k, v in p.items() if not k.startswith("_")}
            _atomic_write(d / "plugin.json", clean)
            _sync_plugin_tools(self)
            return {"ok": True, "plugin": clean, "plugins": self.plugin_list().get("plugins")}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def plugin_delete(self, plugin_id):
        pid = re.sub(r"[^a-z0-9_\-]", "", str(plugin_id or ""))
        d = _plugins_root() / pid
        if d.exists() and d.is_dir():
            shutil.rmtree(d, ignore_errors=True)
        _sync_plugin_tools(self)
        return {"ok": True, "plugins": self.plugin_list().get("plugins")}

    def plugin_toggle(self, plugin_id, enabled=True):
        pj = _plugins_root() / re.sub(r"[^a-z0-9_\-]", "", str(plugin_id or "")) / "plugin.json"
        j = _safe_json_load(pj, None) if pj.exists() else None
        if not isinstance(j, dict):
            return {"ok": False, "error": "插件不存在"}
        j["enabled"] = bool(enabled)
        _atomic_write(pj, j)
        _sync_plugin_tools(self)
        return {"ok": True, "plugins": self.plugin_list().get("plugins")}

    def plugin_set_config(self, plugin_id, config):
        if not isinstance(config, dict):
            return {"ok": False, "error": "配置格式错误"}
        pid = re.sub(r"[^a-z0-9_\-]", "", str(plugin_id or ""))
        pj = _plugins_root() / pid / "plugin.json"
        if not pj.exists():
            return {"ok": False, "error": "插件不存在"}
        allc = dict(self._settings.get("plugin_configs") or {})
        cur = dict(allc.get(pid) or {})
        for k, v in config.items():
            if v is None:
                cur.pop(k, None)
            else:
                cur[str(k)] = str(v)
        allc[pid] = cur
        self._settings["plugin_configs"] = allc
        self._persist_settings(self._settings)
        return {"ok": True, "config": cur}

    def plugin_sample(self):
        return {"ok": True, "plugin": {
            "id": "example_http", "name": "示例 HTTP 插件", "version": "1.0.0", "enabled": True,
            "description": "通过 HTTP 调用外部只读 API 的示例。把 base_url / path 改成实际接口，config 里可放密钥。",
            "base_url": "https://httpbin.org", "config": {},
            "headers": {"Accept": "application/json"},
            "tools": [{"name": "get_json", "description": "GET /get?q=参数，原样返回请求信息", "method": "GET", "path": "/get",
                       "query": {"q": "{q}"}, "parameters": {"type": "object", "properties": {"q": {"type": "string", "description": "查询内容"}}, "required": ["q"]}}]
        }}

    Api.plugin_list = plugin_list
    Api.plugin_save = plugin_save
    Api.plugin_delete = plugin_delete
    Api.plugin_toggle = plugin_toggle
    Api.plugin_set_config = plugin_set_config
    Api.plugin_sample = plugin_sample
    Api._sync_plugin_tools = _sync_plugin_tools

    orig_work_execute_last = Api._work_execute

    def _work_execute_plugins(self, name, args, confirmed=True):
        if isinstance(name, str) and name.startswith("plugin__"):
            return _exec_plugin_tool(self, name, args)
        return orig_work_execute_last(self, name, args, confirmed=confirmed)

    Api._work_execute = _work_execute_plugins
    orig_init_skills = Api.__init__

    def __init_skills_v27(self, *a, **kw):
        orig_init_skills(self, *a, **kw)
        if self._settings.get("plugins_enabled", True):
            _sync_plugin_tools(self)
    Api.__init__ = __init_skills_v27
    try:
        _sync_plugin_tools(Api) if False else None
    except Exception:
        pass


# ====================================================================== #
# 子模块：每对话独立工作文件夹 + 工作工具增强
# ====================================================================== #
def _install_work_v27(ctx):
    Api = ctx["Api"]
    G = ctx["G"]
    logger = ctx["logger"]
    WORKSPACE_DIR = G.get("WORKSPACE_DIR")

    orig_work_root = Api._work_root

    def _valid_conv_dir(self, raw):
        s = str(raw or "").strip().strip('"')
        if not s:
            return None
        try:
            rp = Path(s).expanduser().resolve()
            if not rp.exists() or not rp.is_dir():
                return None
            if WORKSPACE_DIR is not None:
                ws = Path(WORKSPACE_DIR).resolve()
                if not (rp == ws or ws in rp.parents):
                    return None
            if self._work_protected(rp):
                return None
            return rp
        except Exception:
            return None

    def _work_root_v27(self):
        tls = getattr(self, "_v27_tls", None)
        wd = getattr(tls, "work_dir", "") if tls is not None else ""
        rp = _valid_conv_dir(self, wd) if wd else None
        if rp is not None:
            return rp
        return orig_work_root(self)

    def pick_work_dir_v27(self):
        try:
            win = self._window
            if win is None:
                return {"ok": False, "error": "窗口还没准备好"}
            import webview
            fd = getattr(webview, "FileDialog", None)
            dialog_type = getattr(fd, "FOLDER", None) if fd is not None else None
            if dialog_type is None:
                dialog_type = getattr(webview, "FOLDER_DIALOG", 20)
            res = win.create_file_dialog(dialog_type, allow_multiple=False)
            path = str(res[0]) if isinstance(res, (list, tuple)) and res else (str(res) if isinstance(res, str) else "")
            if not path:
                return {"ok": False, "canceled": True}
            rp = _valid_conv_dir(self, path)
            if rp is None:
                return {"ok": False, "error": "该文件夹不可用：便携版只允许 D 盘工作区内的子文件夹，且不能选择程序或数据目录"}
            return {"ok": True, "path": str(rp)}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def validate_work_dir_v27(self, path):
        s = str(path or "").strip()
        if not s:
            return {"ok": True, "path": "", "empty": True}
        if not os.path.isabs(s) and not re.match(r"^[A-Za-z]:[\\/]", s):
            return {"ok": False, "error": "请输入绝对路径（例如 D:\\Projects\\小说）"}
        rp = _valid_conv_dir(self, s)
        if rp is None:
            if not Path(s).exists():
                return {"ok": False, "error": "文件夹不存在"}
            if WORKSPACE_DIR is not None:
                return {"ok": False, "error": "便携版只允许使用工作区（D 盘 LAC_Workspace）内的文件夹"}
            return {"ok": False, "error": "不能选择程序或数据目录作为工作文件夹"}
        return {"ok": True, "path": str(rp)}

    Api._work_root = _work_root_v27
    Api.pick_work_dir_v27 = pick_work_dir_v27
    Api.validate_work_dir_v27 = validate_work_dir_v27

    # 工作工具 schema 补充 fetch_webpage 的 follow / render 参数
    try:
        for t in G.get("WORK_TOOLS") or []:
            if isinstance(t, dict) and (t.get("function") or {}).get("name") == "fetch_webpage":
                props = t["function"].setdefault("parameters", {}).setdefault("properties", {})
                props["follow"] = {"type": "integer", "description": "额外跟踪阅读的同域页面数量（0-3），默认跟随设置"}
                props["render"] = {"type": "string", "description": "JS 渲染模式：auto（自动）/ true（强制）/ false（关闭）"}
                t["function"]["description"] = "抓取一个 http/https 网页的标题和正文；支持自动 JS 渲染、同域多页跟踪与可选图片 OCR。"
    except Exception:
        pass

    orig_exec = Api._work_execute

    def _work_execute_work(self, name, args, confirmed=True):
        if name == "fetch_webpage":
            args = args if isinstance(args, dict) else {}
            url = str(args.get("url") or "").strip()
            if not url:
                return "缺少 url 参数", True
            res = self._ext_fetch_webpage(url, ocr=args.get("ocr"), follow=args.get("follow"), render=args.get("render", "auto"))
            return res, str(res).startswith(("错误：", "抓取失败", "抓取网页失败"))
        return orig_exec(self, name, args, confirmed=confirmed)

    Api._work_execute = _work_execute_work

    orig_worker = Api._chat_worker

    def _chat_worker_v27(self, payload, model):
        tls = getattr(self, "_v27_tls", None)
        if tls is None:
            tls = threading.local()
            self._v27_tls = tls
        tls.work_dir = str((payload or {}).get("work_dir") or "").strip()
        try:
            return orig_worker(self, payload, model)
        finally:
            try:
                tls.work_dir = ""
            except Exception:
                pass

    Api._chat_worker = _chat_worker_v27

    orig_init_work = Api.__init__
    def __init_work_v27(self, *a, **kw):
        orig_init_work(self, *a, **kw)
        if not hasattr(self, "_v27_tls"):
            self._v27_tls = threading.local()
    Api.__init__ = __init_work_v27


# ====================================================================== #
# 子模块：工程化（崩溃现场、诊断导出、快捷键、能力清单、日志脱敏入口）
# ====================================================================== #
def _install_crash_v27(ctx):
    Api = ctx["Api"]
    G = ctx["G"]
    logger = ctx["logger"]
    DATA_DIR = ctx["DATA_DIR"]

    def _log_path():
        try:
            for h in logger.handlers:
                p = getattr(h, "baseFilename", None)
                if p:
                    return p
        except Exception:
            pass
        try:
            for h in logging.getLogger().handlers:
                p = getattr(h, "baseFilename", None)
                if p:
                    return p
        except Exception:
            pass
        return ""

    def _log_tail(lines=120):
        p = _log_path()
        if not p or not os.path.isfile(p):
            return ""
        try:
            with open(p, "rb") as f:
                f.seek(0, os.SEEK_END)
                size = f.tell()
                f.seek(max(0, size - 80 * 1024))
                raw = f.read().decode("utf-8", "ignore")
            return "\n".join(raw.splitlines()[-max(1, int(lines)):])
        except Exception:
            return ""

    def _write_crash(self, exc_type, exc, tb, source="main", extra=None):
        try:
            d = Path(G["DATA_DIR"])
            d.mkdir(parents=True, exist_ok=True)
            info = {"time": time.time(), "time_str": time.strftime("%Y-%m-%d %H:%M:%S"),
                    "version": G.get("APP_VERSION"), "v27": V27_VERSION,
                    "platform": platform.platform(), "python": sys.version,
                    "frozen": bool(getattr(sys, "frozen", False)),
                    "source": source, "exception": exc_type.__name__ if exc_type else "",
                    "message": str(exc)[:1000] if exc else "",
                    "traceback": "".join(__import__("traceback").format_exception(exc_type, exc, tb))[-12000:] if exc_type else "",
                    "log_tail": _log_tail(150), "extra": extra or {}}
            _atomic_write(d / "crash_last.json", info)
            try:
                self_check = getattr(self, "_v27_selfcheck", None)
                if self_check:
                    _atomic_write(d / "crash_last_selfcheck.json", self_check)
            except Exception:
                pass
            logger.error("crash captured (%s): %s: %s", source, info["exception"], info["message"])
            return info
        except Exception:
            return None

    def get_crash_context(self):
        d = Path(G["DATA_DIR"])
        info = _safe_json_load(d / "crash_last.json", None) if (d / "crash_last.json").exists() else None
        return {"ok": True, "crash": info,
                "log_path": _log_path(),
                "log_tail": _log_tail(80),
                "opt_in": bool(self._settings.get("crash_report_opt_in", False)),
                "crash_file": str(d / "crash_last.json")}

    def clear_crash_context(self):
        try:
            (Path(G["DATA_DIR"]) / "crash_last.json").unlink(missing_ok=True)
            (Path(G["DATA_DIR"]) / "crash_last_selfcheck.json").unlink(missing_ok=True)
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def export_diagnostics_v27(self):
        """导出诊断包（zip）：自检 + 完整诊断 + 崩溃现场 + 最近日志（已脱敏）+ 存储状态；不含密钥/对话内容。"""
        try:
            d = Path(G["DATA_DIR"])
            out_dir = d / "diagnostics"
            out_dir.mkdir(parents=True, exist_ok=True)
            ts = time.strftime("%Y%m%d-%H%M%S")
            out = out_dir / f"LAC-diagnostics-{ts}.zip"
            sc = self.self_check_v27() if hasattr(self, "self_check_v27") else {}
            diag = {}
            try:
                if hasattr(self, "run_diagnostics"):
                    diag = self.run_diagnostics()
            except Exception as e:
                diag = {"error": str(e)}
            crash = self.get_crash_context()
            with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
                z.writestr("self_check.json", json.dumps(sc, ensure_ascii=False, indent=2))
                z.writestr("diagnostics.json", json.dumps(diag, ensure_ascii=False, indent=2, default=str))
                z.writestr("crash.json", json.dumps(crash.get("crash"), ensure_ascii=False, indent=2, default=str))
                z.writestr("storage.json", json.dumps(self.storage_status() if hasattr(self, "storage_status") else {}, ensure_ascii=False, indent=2, default=str))
                z.writestr("environment.json", json.dumps({"version": G.get("APP_VERSION"), "platform": platform.platform(),
                                                           "python": sys.version, "data_dir": str(d),
                                                           "share_edition": bool(getattr(self, "_share_edition", False))}, ensure_ascii=False, indent=2))
                tail = crash.get("log_tail") or ""
                if tail:
                    z.writestr("log_tail.txt", tail)
            return {"ok": True, "path": str(out), "name": out.name, "size": out.stat().st_size}
        except Exception as e:
            logger.exception("export_diagnostics_v27 failed")
            return {"ok": False, "error": str(e)}

    def export_diagnostics_v27_file(self):
        return self.export_diagnostics_v27()

    # 全局异常钩子（仅安装一次）
    if not G.get("_v27_excepthooks_installed"):
        G["_v27_excepthooks_installed"] = True
        orig_sys_hook = sys.excepthook
        def _hook(exc_type, exc, tb):
            try:
                holder = G.get("_v27_api_ref")
                if holder is not None and hasattr(holder[0], "_capture_crash_v27"):
                    holder[0]._capture_crash_v27(exc_type, exc, tb, "main")
                else:
                    info = {"time": time.time(), "version": G.get("APP_VERSION"), "platform": platform.platform(),
                            "source": "pre-init", "exception": exc_type.__name__ if exc_type else "", "message": str(exc)[:500],
                            "traceback": "".join(__import__("traceback").format_exception(exc_type, exc, tb))[-8000:]}
                    _atomic_write(Path(G["DATA_DIR"]) / "crash_last.json", info)
            except Exception:
                pass
            try:
                orig_sys_hook(exc_type, exc, tb)
            except Exception:
                pass
        sys.excepthook = _hook
        try:
            orig_thread_hook = threading.excepthook
            def _thook(args):
                try:
                    holder = G.get("_v27_api_ref")
                    if holder is not None and hasattr(holder[0], "_capture_crash_v27"):
                        holder[0]._capture_crash_v27(args.exc_type, args.exc_value, args.exc_traceback,
                                                      f"thread:{getattr(args.thread, 'name', '?')}")
                except Exception:
                    pass
                try:
                    orig_thread_hook(args)
                except Exception:
                    pass
            threading.excepthook = _thook
        except Exception:
            pass

    def _capture_crash_v27(self, exc_type, exc, tb, source="main", extra=None):
        return _write_crash(self, exc_type, exc, tb, source=source, extra=extra)

    # 快捷键与 UI 能力清单
    def get_shortcuts_v27(self):
        defaults = {"palette": "Ctrl+Shift+P", "search_all": "Ctrl+Shift+F", "new_chat": "Ctrl+Shift+N", "toggle_cpu": ""}
        cur = self._settings.get("custom_shortcuts")
        if not isinstance(cur, dict):
            cur = {}
        return {"ok": True, "shortcuts": {**defaults, **cur}, "defaults": defaults}

    def set_shortcuts_v27(self, shortcuts):
        if not isinstance(shortcuts, dict):
            return {"ok": False, "error": "格式错误"}
        allowed = {"palette", "search_all", "new_chat", "toggle_cpu"}
        cur = dict(self._settings.get("custom_shortcuts") or {})
        for k, v in shortcuts.items():
            if k not in allowed:
                continue
            cur[k] = str(v or "").strip()[:40]
        self._settings["custom_shortcuts"] = cur
        self._persist_settings(self._settings)
        return {"ok": True, "shortcuts": cur}

    def get_capabilities_v27(self):
        return {"ok": True, "version": G.get("APP_VERSION"), "v27": V27_VERSION,
                "features": ["sqlite_storage", "auto_backup", "self_check", "update_verify_rollback", "auto_tune",
                             "inference_phases", "conv_work_dir", "kb_eval", "kb_resume", "kb_watch", "kb_cite_pages",
                             "custom_search", "web_cache_persist", "web_js_render", "web_follow_pages",
                             "skill_preview_scan", "skill_registry", "skill_variables", "skill_chains", "plugin_http",
                             "responses_api", "json_output", "video_import", "remote_ollama_test",
                             "conv_search", "command_palette", "custom_shortcuts", "long_conv_collapse", "i18n_ext",
                             "crash_context", "diagnostics_export"],
                "shortcuts": self.get_shortcuts_v27().get("shortcuts") if hasattr(self, "get_shortcuts_v27") else {},
                "share_edition": bool(getattr(self, "_share_edition", G.get("SHARE_EDITION", False)))}

    Api._capture_crash_v27 = _capture_crash_v27
    Api.get_crash_context = get_crash_context
    Api.clear_crash_context = clear_crash_context
    Api.export_diagnostics_v27 = export_diagnostics_v27
    Api.get_shortcuts_v27 = get_shortcuts_v27
    Api.set_shortcuts_v27 = set_shortcuts_v27
    Api.get_capabilities_v27 = get_capabilities_v27

    orig_init_crash = Api.__init__
    def __init_crash_v27(self, *a, **kw):
        orig_init_crash(self, *a, **kw)
        G["_v27_api_ref"] = [self]
    Api.__init__ = __init_crash_v27


# 占位：若主流程未定义则由上面子模块提供
def _install_infra_v27(ctx):
    return
