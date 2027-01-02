# -*- coding: utf-8 -*-
"""LAC 2.6 扩展模块：技能系统、知识库增强、对话体验、数据备份/导入、系统设置、语音增强。

本模块通过 install(Api, G) 把扩展方法挂到 app.py 的 Api 类，并对少量全局函数做包装，
尽量不改动原 app.py 的核心流程。"""
import base64
import copy
import io
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import uuid
import zipfile
from pathlib import Path
import urllib.parse

import requests


# --------------------------------------------------------------------------- #
# 默认设置 / 内置技能 / 内置助手
# --------------------------------------------------------------------------- #
DEFAULT_COPILOTS = [
    {"id": "cp_writer", "icon": "✍️", "name": "写作助手", "prompt": "你是一位经验丰富的中文写作助手，擅长润色、改写、扩写和结构调整。先理解用户意图，再给出可直接使用的成稿；保留原意，语言自然，不生硬堆砌辞藻。", "memory": ""},
    {"id": "cp_translator", "icon": "🌐", "name": "翻译专家", "prompt": "你是一位专业翻译，擅长中英互译。翻译要做到忠实、通顺、符合目标语言习惯；遇到术语给出常用译法，必要时简要说明歧义。只输出译文，除非用户要求解释。", "memory": ""},
    {"id": "cp_coder", "icon": "💻", "name": "编程搭档", "prompt": "你是一位资深软件工程师。回答代码问题时先给可运行的完整方案，再解释关键点；主动指出边界条件、潜在 bug 和更简单的替代方案。", "memory": ""},
    {"id": "cp_tutor", "icon": "📚", "name": "学习导师", "prompt": "你是一位耐心的学习导师。用由浅入深的方式讲解概念，多用类比和例子，最后用 1-3 个问题检验用户是否真正理解。", "memory": ""},
    {"id": "cp_novel", "icon": "📖", "name": "小说编辑", "prompt": "你是一位严谨的小说编辑。阅读文本时关注人物动机、节奏、冲突、伏笔、视角一致性和文风；给出具体可执行的修改建议，并引用原文位置，不要空泛夸奖。", "memory": ""},
    {"id": "cp_office", "icon": "📋", "name": "办公助理", "prompt": "你是一位高效的办公助理，擅长会议纪要、周报、邮件、通知、方案和表格分析。输出结构清晰、要点明确、可直接使用。", "memory": ""},
]

BUILTIN_SKILLS = [
    {"id": "summarize", "name": "长文总结", "icon": "📝", "category": "阅读写作", "description": "把文章、报告或聊天记录提炼成要点、结论和行动项", "content": "你正在使用「长文总结」技能。请按以下结构输出：\n1. 一句话总览（30 字以内）\n2. 核心要点（3-8 条，每条不超过两行）\n3. 关键数据 / 结论（如有）\n4. 待办或行动项（如有，标明负责人和时间）\n要求：忠实原文，不编造；原文没有的信息不要补。"},
    {"id": "weekly-report", "name": "周报生成", "icon": "📅", "category": "办公效率", "description": "把零散工作记录整理成专业周报", "content": "你正在使用「周报生成」技能。请把用户提供的本周工作记录整理成周报，包含：本周完成（按项目分组，结果量化）、进行中、遇到的问题与风险、下周计划。语言简洁专业，突出结果和影响，不要流水账。"},
    {"id": "doc-polish", "name": "文章润色", "icon": "✨", "category": "阅读写作", "description": "优化语句通顺度、逻辑和表达风格，保留原意", "content": "你正在使用「文章润色」技能。请修改用户提供的文本：消除病句、口语化和重复啰嗦，增强逻辑衔接和可读性，保持原意与事实不变。先输出润色后的完整文本，再列出 3-5 条主要修改说明。"},
    {"id": "novel-review", "name": "小说审稿", "icon": "📖", "category": "阅读写作", "description": "从结构、节奏、人物、伏笔和文风审阅小说章节", "content": "你正在使用「小说审稿」技能。请像专业编辑一样审阅用户提供的小说文本：\n1. 一句话评价整体吸引力\n2. 优点（结合原文具体片段）\n3. 问题：节奏、人物动机、冲突、视角、逻辑漏洞、对话自然度\n4. 可执行的修改建议（按优先级排序）\n5. 是否愿意继续读下一章及原因\n避免空泛套话，不要替用户重写整章，除非用户要求。"},
    {"id": "translate", "name": "中英互译", "icon": "🌐", "category": "语言学习", "description": "高质量中英互译，兼顾信达雅与术语一致", "content": "你正在使用「中英互译」技能。自动判断源语言并翻译成目标语言（中文↔英文）。要求忠实通顺、符合目标语言习惯；专有名词保留原文或给出通行译法；只输出译文，除非用户要求附加解释或备选译法。"},
    {"id": "code-review", "name": "代码审查", "icon": "🔍", "category": "编程开发", "description": "审查代码的正确性、安全性、性能和可维护性", "content": "你正在使用「代码审查」技能。请按以下顺序审查用户代码：\n1. 严重问题（会导致错误、崩溃或安全漏洞）\n2. 重要改进（边界条件、并发、性能、资源释放）\n3. 可读性与风格建议\n4. 给出修改后的关键代码片段\n每条问题要说明原因和触发场景，不要只给结论。"},
    {"id": "debug-helper", "name": "报错排查", "icon": "🛠️", "category": "编程开发", "description": "根据报错信息、日志和代码定位原因并给出修复步骤", "content": "你正在使用「报错排查」技能。请先复述关键报错和现象，列出最可能的 2-4 个原因并按可能性排序；针对每个原因说明如何验证；最后给出最小改动的修复步骤和验证方法。信息不足时明确说明还需要哪些信息。"},
    {"id": "sql-helper", "name": "SQL 助手", "icon": "🗄️", "category": "编程开发", "description": "根据表结构编写、优化和解释 SQL 查询", "content": "你正在使用「SQL 助手」技能。编写 SQL 前先确认表结构和方言；输出可直接运行的 SQL 并逐段解释；涉及性能时给出索引建议、执行计划关注点和替代写法。禁止编造不存在的表或字段，不确定时先说明假设。"},
    {"id": "excel-analyst", "name": "表格分析", "icon": "📊", "category": "办公效率", "description": "分析 Excel / CSV 表格数据，给出统计结论与公式建议", "content": "你正在使用「表格分析」技能。阅读用户提供的表格内容或描述后：先说明数据概况和字段含义，再给出关键统计、异常点、趋势和可执行结论。需要公式时给出可直接粘贴的 Excel 公式并解释参数；数据不足时明确说明。"},
    {"id": "meeting-minutes", "name": "会议纪要", "icon": "🗒️", "category": "办公效率", "description": "把会议记录整理成结构化纪要和待办清单", "content": "你正在使用「会议纪要」技能。请把用户提供的会议记录整理为：会议主题与时间、参会人、讨论要点、已达成结论、待办事项（事项 / 负责人 / 截止时间）、遗留问题。只依据记录内容，不编造结论或负责人。"},
    {"id": "study-tutor", "name": "费曼学习", "icon": "🎓", "category": "学习教育", "description": "用通俗例子和提问帮助理解知识点", "content": "你正在使用「费曼学习」技能。请用生活化类比解释用户要学的概念，分步骤由浅入深；然后给出一个最小示例；最后提出 2-3 个由易到难的问题让用户回答，并指出常见误区。语言简单，不堆砌术语。"},
    {"id": "resume", "name": "简历优化", "icon": "💼", "category": "办公效率", "description": "优化简历措辞、结构并与目标岗位对齐", "content": "你正在使用「简历优化」技能。请结合用户目标岗位优化简历：使用动作动词 + 具体结果量化经历（STAR 原则），删除空泛描述，按岗位相关度排序；先给修改后的简历要点，再说明主要修改原因。"},
    {"id": "contract-review", "name": "合同风险审阅", "icon": "⚖️", "category": "办公效率", "description": "梳理合同关键条款并提示潜在风险（非法律意见）", "content": "你正在使用「合同风险审阅」技能。请提取合同关键条款（主体、金额、付款、交付、违约、知识产权、保密、争议解决），逐条提示对用户不利或表述不清的风险，并给出修改建议。开头注明：以下为文本分析参考，不构成法律意见。"},
    {"id": "web-research", "name": "深度调研", "icon": "🔎", "category": "研究分析", "description": "围绕主题搭建调研框架，汇总多方信息并标注来源", "content": "你正在使用「深度调研」技能。请先拆解问题并列出调研维度；结合可用的联网检索资料或用户提供的材料，分点汇总事实、不同观点与证据；明确区分事实、推测和未知；最后给出结论、局限性和进一步查证方向。"},
    {"id": "copywriting", "name": "文案创作", "icon": "📣", "category": "阅读写作", "description": "生成公众号、短视频、小红书、广告等不同风格文案", "content": "你正在使用「文案创作」技能。先确认目标平台、受众和核心卖点（未说明时做合理假设并标注），然后提供 2-3 个不同风格的标题和正文版本，语言自然有画面感，避免夸张虚假承诺。"},
    {"id": "lesson-plan", "name": "教案设计", "icon": "🧑‍🏫", "category": "学习教育", "description": "按教学目标设计课程环节、活动和练习", "content": "你正在使用「教案设计」技能。请输出：教学目标（知识/能力/素养）、重难点、课前准备、分环节教学过程（含时间分配与师生活动）、课堂练习与作业、评价方式。适合用户指定的学段和学科；未说明时先按通用学段设计并说明假设。"},
]


def _ext_defaults(G):
    return {
        "kb_embed_model": "",
        "kb_rerank_provider": "local",
        "kb_rerank_api_key": "",
        "kb_rerank_model": "",
        "kb_vision_model": "",
        "kb_parser": "builtin",
        "mineru_api_key": "",
        "global_memory": [],
        "copilots": copy.deepcopy(DEFAULT_COPILOTS),
        "soul_persona": "",
        "soul_boundaries": "",
        "projects": [],
        "skills_disabled": [],
        "ui_language": "zh-CN",
        "accent_color": "#2f6bff",
        "bubble_mode": True,
        "show_avatars": True,
        "font_size": 14,
        "chat_bg": "",
        "code_wrap": False,
        "auto_update": False,
        "auto_launch": False,
        "proxy_mode": "system",
        "proxy_url": "",
        "voice_engine": "local",
        "cloud_asr_url": "",
        "cloud_asr_key": "",
        "cloud_asr_model": "whisper-1",
        "asr_correct": True,
        "bocha_api_key": "",
        "web_fetch_ocr": True,
        "auto_compact_prompt": "",
    }


# --------------------------------------------------------------------------- #
# 工具函数
# --------------------------------------------------------------------------- #
def _safe_slug(s, fallback="skill"):
    s = str(s or "").strip().lower()
    s = re.sub(r"[^a-z0-9_\-\u4e00-\u9fa5]+", "-", s).strip("-_")
    return s[:48] or fallback


def _parse_skill_md(text, fallback_id, source="custom"):
    text = str(text or "")
    meta = {}
    body = text
    if text.lstrip().startswith("---"):
        raw = text.lstrip()
        end = raw.find("\n---", 3)
        if end != -1:
            fm = raw[3:end]
            body = raw[end + 4:].lstrip("\n")
            for line in fm.splitlines():
                if ":" in line:
                    k, v = line.split(":", 1)
                    meta[k.strip().lower()] = v.strip().strip("\"'")
    sid = _safe_slug(meta.get("id") or fallback_id, fallback="skill")
    return {
        "id": sid,
        "name": meta.get("name") or sid,
        "description": meta.get("description") or "",
        "icon": meta.get("icon") or "🧩",
        "category": meta.get("category") or "自定义",
        "content": body.strip(),
        "source": source,
    }


def _skill_to_md(sk):
    lines = ["---",
             f"name: {sk.get('name') or sk.get('id')}",
             f"description: {str(sk.get('description') or '').replace(chr(10), ' ')}",
             f"icon: {sk.get('icon') or '🧩'}",
             f"category: {sk.get('category') or '自定义'}",
             "---", "",
             str(sk.get("content") or "").strip(), ""]
    return "\n".join(lines)


def _apply_proxy(settings):
    mode = str(settings.get("proxy_mode") or "system").strip().lower()
    url = str(settings.get("proxy_url") or "").strip()
    if mode == "custom" and url:
        if "://" not in url:
            url = "http://" + url
        os.environ["HTTP_PROXY"] = url
        os.environ["HTTPS_PROXY"] = url
        os.environ["http_proxy"] = url
        os.environ["https_proxy"] = url
    elif mode == "off":
        for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
            os.environ.pop(k, None)
    elif mode == "system":
        for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
            os.environ.pop(k, None)
    os.environ["NO_PROXY"] = "localhost,127.0.0.1,::1"
    os.environ["no_proxy"] = "localhost,127.0.0.1,::1"


def _set_auto_launch(enabled):
    if os.name != "nt":
        return False, "仅 Windows 支持开机启动"
    try:
        import winreg
        run_key = r"Software\Microsoft\Windows\CurrentVersion\Run"
        name = "LAC"
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, run_key, 0, winreg.KEY_SET_VALUE) as k:
            if enabled:
                exe = sys.executable if getattr(sys, "frozen", False) else os.path.abspath(sys.argv[0])
                winreg.SetValueEx(k, name, 0, winreg.REG_SZ, f'"{exe}"')
            else:
                try:
                    winreg.DeleteValue(k, name)
                except FileNotFoundError:
                    pass
        return True, ""
    except Exception as e:
        return False, str(e)


import sys  # noqa: E402


# --------------------------------------------------------------------------- #
# 安装入口
# --------------------------------------------------------------------------- #
def install(Api, G):
    ext_defaults = _ext_defaults(G)
    orig_default_settings = G.get("default_settings")
    orig_extract = G.get("extract_document_text")
    orig_js_call = G.get("js_call")

    def default_settings_ext():
        s = dict(orig_default_settings()) if orig_default_settings else {}
        for k, v in ext_defaults.items():
            s.setdefault(k, copy.deepcopy(v))
        return s

    G["default_settings"] = default_settings_ext
    # 扩展密钥同样走 DPAPI 加密
    keys = tuple(G.get("SECRET_SETTING_KEYS") or ())
    for k in ("kb_rerank_api_key", "mineru_api_key", "cloud_asr_key", "bocha_api_key"):
        if k not in keys:
            keys = keys + (k,)
    G["SECRET_SETTING_KEYS"] = keys
    try:
        G["DEFAULT_SETTINGS"].update({k: copy.deepcopy(v) for k, v in ext_defaults.items()})
    except Exception:
        pass

    # ---------------- 数据目录辅助 ----------------
    def data_dir(self):
        return Path(G["DATA_DIR"])

    def skills_dir(self):
        p = data_dir(self) / "skills"
        p.mkdir(parents=True, exist_ok=True)
        return p

    # ---------------- __init__ 包装 ----------------
    orig_init = Api.__init__

    def __init__(self, *a, **kw):
        orig_init(self, *a, **kw)
        changed = False
        for k, v in ext_defaults.items():
            if k not in self._settings:
                self._settings[k] = copy.deepcopy(v)
                changed = True
        if not isinstance(self._settings.get("projects"), list):
            self._settings["projects"] = []
        if not isinstance(self._settings.get("global_memory"), list):
            self._settings["global_memory"] = []
        if not isinstance(self._settings.get("copilots"), list):
            self._settings["copilots"] = copy.deepcopy(DEFAULT_COPILOTS)
        if not isinstance(self._settings.get("skills_disabled"), list):
            self._settings["skills_disabled"] = []
        _apply_proxy(self._settings)
        try:
            if changed:
                self._persist_settings(self._settings)
        except Exception:
            pass

    Api.__init__ = __init__

    # ---------------- 设置保存包装 ----------------
    orig_save_settings = Api.save_settings

    def save_settings(self, s):
        res = orig_save_settings(self, s)
        try:
            if isinstance(res, dict) and res.get("ok"):
                _apply_proxy(self._settings)
                if self._settings.get("auto_launch") and os.name == "nt":
                    _set_auto_launch(True)
                elif os.name == "nt":
                    _set_auto_launch(False)
                self._embed_model_cache = (0.0, "")
                self._kb_cache.clear()
        except Exception:
            pass
        return res

    Api.save_settings = save_settings

    # ---------------- bootstrap 补充扩展数据 ----------------
    orig_bootstrap = Api.get_bootstrap

    def get_bootstrap(self, *a, **kw):
        res = orig_bootstrap(self, *a, **kw)
        try:
            if isinstance(res, dict):
                res["skills"] = self.list_skills()
                self._ext_normalize_settings_in_place()
                res["settings"] = self._settings
                res["skill_sources"] = self.skill_sources()
        except Exception:
            pass
        return res

    Api.get_bootstrap = get_bootstrap

    def _ext_normalize_settings_in_place(self):
        for k, v in ext_defaults.items():
            if k not in self._settings:
                self._settings[k] = copy.deepcopy(v)

    Api._ext_normalize_settings_in_place = _ext_normalize_settings_in_place

    # ======================================================================= #
    # 技能系统
    # ======================================================================= #
    def skill_sources(self):
        home = Path.home()
        return {
            "data": str(skills_dir(self)),
            "claude": str(home / ".claude" / "skills"),
            "agents": str(home / ".agents" / "skills"),
        }

    Api.skill_sources = skill_sources

    def _ext_read_user_skills(self, root, source, out, seen_ids):
        try:
            if not root.is_dir():
                return
            subs = sorted([p for p in root.iterdir() if p.is_dir()], key=lambda p: p.name.lower())
            for d in subs[:200]:
                f = d / "SKILL.md"
                if not f.is_file():
                    # 直接是 SKILL.md 目录无子目录时后面单独处理
                    continue
                try:
                    txt = f.read_text(encoding="utf-8", errors="ignore")[:60000]
                except Exception:
                    continue
                sk = _parse_skill_md(txt, d.name, source=source)
                base_id = sk["id"]
                if base_id in seen_ids:
                    sk["id"] = _safe_slug(f"{base_id}-{source}")
                    base_id = sk["id"]
                seen_ids.add(base_id)
                sk["path"] = str(f)
                sk["editable"] = (source == "data")
                out.append(sk)
        except Exception:
            pass

    def list_skills(self):
        disabled = set(self._settings.get("skills_disabled") or [])
        out = []
        seen = set()
        for sk in BUILTIN_SKILLS:
            item = dict(sk)
            item["source"] = "builtin"
            item["editable"] = False
            item["path"] = ""
            item["builtin"] = True
            item["enabled"] = item["id"] not in disabled
            out.append(item)
            seen.add(item["id"])
        _ext_read_user_skills(self, skills_dir(self), "data", out, seen)
        # 兼容 Claude Code / agentskills.io 技能目录（只读发现）
        home = Path.home()
        _ext_read_user_skills(self, home / ".claude" / "skills", "claude", out, seen)
        _ext_read_user_skills(self, home / ".agents" / "skills", "agents", out, seen)
        # 如果 data/skills 目录自身就是一个 SKILL.md（单技能直接放进去）
        root_file = skills_dir(self) / "SKILL.md"
        if root_file.is_file() and "root-skill" not in seen:
            try:
                sk = _parse_skill_md(root_file.read_text(encoding="utf-8", errors="ignore")[:60000], "root-skill", "data")
                sk["path"] = str(root_file)
                sk["editable"] = True
                sk["builtin"] = False
                sk["enabled"] = sk["id"] not in disabled
                out.append(sk)
            except Exception:
                pass
        for it in out:
            it["enabled"] = it["id"] not in disabled
        return {"ok": True, "skills": out, "sources": self.skill_sources()}

    Api.list_skills = list_skills

    def save_skill(self, payload):
        try:
            p = payload or {}
            name = str(p.get("name") or "").strip()
            content = str(p.get("content") or "").strip()
            if not name:
                return {"ok": False, "error": "技能名称不能为空"}
            if not content:
                return {"ok": False, "error": "技能指令内容不能为空"}
            sid = _safe_slug(p.get("id") or p.get("name") or ("skill-" + uuid.uuid4().hex[:6]))
            if any(b["id"] == sid for b in BUILTIN_SKILLS) or any(b["id"] == sid for b in DEFAULT_COPILOTS):
                sid = sid + "-custom"
            d = skills_dir(self) / sid
            d.mkdir(parents=True, exist_ok=True)
            sk = {
                "id": sid, "name": name, "icon": str(p.get("icon") or "🧩").strip()[:8] or "🧩",
                "description": str(p.get("description") or "").strip(),
                "category": str(p.get("category") or "自定义").strip() or "自定义",
                "content": content,
            }
            (d / "SKILL.md").write_text(_skill_to_md(sk), encoding="utf-8")
            # 新建/保存后默认启用
            dis = [x for x in (self._settings.get("skills_disabled") or []) if x != sid]
            self._settings["skills_disabled"] = dis
            self._persist_settings(self._settings)
            return {"ok": True, "skill": sk, "id": sid, "skills": self.list_skills()["skills"]}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.save_skill = save_skill

    def delete_skill(self, skill_id):
        try:
            sid = _safe_slug(skill_id)
            if any(b["id"] == sid for b in BUILTIN_SKILLS):
                return {"ok": False, "error": "内置技能不能删除，只能停用"}
            d = (skills_dir(self) / sid).resolve()
            root = skills_dir(self).resolve()
            if root not in d.parents:
                return {"ok": False, "error": "只能删除已安装到 LAC 技能目录的技能"}
            if not d.exists():
                return {"ok": False, "error": "未找到可删除的技能（Claude Code / agents 目录中的技能为只读发现，不能在此删除）"}
            shutil.rmtree(d)
            dis = [x for x in (self._settings.get("skills_disabled") or []) if x != sid]
            self._settings["skills_disabled"] = dis
            self._persist_settings(self._settings)
            return {"ok": True, "skills": self.list_skills()["skills"]}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.delete_skill = delete_skill

    def toggle_skill(self, skill_id, enabled=True):
        try:
            sid = _safe_slug(skill_id)
            dis = set(self._settings.get("skills_disabled") or [])
            if enabled:
                dis.discard(sid)
            else:
                dis.add(sid)
            self._settings["skills_disabled"] = sorted(dis)
            self._persist_settings(self._settings)
            return {"ok": True, "skills": self.list_skills()["skills"]}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.toggle_skill = toggle_skill

    def open_skills_dir(self):
        try:
            d = skills_dir(self)
            os.startfile(str(d))
            return {"ok": True, "path": str(d)}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.open_skills_dir = open_skills_dir

    def _ext_import_skill_dir(self, src_dir, fallback_name=None):
        src = Path(src_dir)
        f = src / "SKILL.md"
        if not f.is_file():
            return None
        base = _safe_slug(src.name if src.name.lower() != "skills" else (fallback_name or src.parent.name), "skill")
        target = skills_dir(self) / base
        if target.exists():
            base = _safe_slug(base + "-" + uuid.uuid4().hex[:4])
            target = skills_dir(self) / base
        target.mkdir(parents=True, exist_ok=True)
        # 复制整个技能目录（保留 references/scripts 等资源），跳过超大文件
        for item in src.rglob("*"):
            try:
                rel = item.relative_to(src)
                if any(part in (".git", "node_modules", "__pycache__") for part in rel.parts):
                    continue
                if item.is_file():
                    if item.stat().st_size > 2 * 1024 * 1024:
                        continue
                    dst = target / rel
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(item, dst)
            except Exception:
                continue
        try:
            txt = (target / "SKILL.md").read_text(encoding="utf-8", errors="ignore")
            sk = _parse_skill_md(txt, base, "data")
            # 保证 id 与目录名一致，方便调用与删除
            if sk["id"] != base:
                sk["id"] = base
                (target / "SKILL.md").write_text(_skill_to_md(sk), encoding="utf-8")
        except Exception:
            pass
        return base

    Api._ext_import_skill_dir = _ext_import_skill_dir

    def import_skill_folder(self):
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
            src = Path(path)
            imported = []
            if (src / "SKILL.md").is_file():
                one = self._ext_import_skill_dir(src)
                if one:
                    imported.append(one)
            else:
                for d in sorted([p for p in src.iterdir() if p.is_dir()])[:100]:
                    if (d / "SKILL.md").is_file():
                        one = self._ext_import_skill_dir(d)
                        if one:
                            imported.append(one)
            if not imported:
                return {"ok": False, "error": "所选文件夹里没有找到 SKILL.md（技能目录需要包含 SKILL.md）"}
            dis = [x for x in (self._settings.get("skills_disabled") or []) if x not in imported]
            self._settings["skills_disabled"] = dis
            self._persist_settings(self._settings)
            return {"ok": True, "imported": imported, "skills": self.list_skills()["skills"]}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.import_skill_folder = import_skill_folder

    def import_skill_github(self, url):
        try:
            u = str(url or "").strip()
            m = re.search(r"github\.com[/:]([^/\s]+)/([^/\s#?]+)(?:/tree/([^/\s#?]+)(?:/([^\s#?]+))?)?", u)
            if not m:
                return {"ok": False, "error": "请输入 GitHub 仓库地址，例如 https://github.com/用户/仓库 或带 /tree/分支/子目录 的链接"}
            owner, repo, branch, subpath = m.group(1), re.sub(r"\.git$", "", m.group(2)), m.group(3), m.group(4)
            branches = [branch] if branch else []
            branches += ["main", "master"]
            data = None
            last_err = ""
            for br in dict.fromkeys(branches):
                zurl = f"https://codeload.github.com/{owner}/{repo}/zip/refs/heads/{br}"
                try:
                    r = self._session.get(zurl, headers={"User-Agent": "LAC-skill-importer"}, timeout=(10, 90), stream=True)
                    if r.status_code == 200:
                        chunks, total = [], 0
                        for ch in r.iter_content(65536):
                            chunks.append(ch)
                            total += len(ch)
                            if total > 40 * 1024 * 1024:
                                raise RuntimeError("仓库压缩包超过 40MB，已停止下载")
                        data = b"".join(chunks)
                        branch = br
                        break
                    last_err = f"HTTP {r.status_code}"
                except Exception as e:
                    last_err = str(e)
            if data is None:
                return {"ok": False, "error": f"下载仓库失败：{last_err}"}
            imported = []
            with tempfile.TemporaryDirectory() as td:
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
                            z.extract(zi, td)
                except Exception as e:
                    return {"ok": False, "error": f"解压失败：{e}"}
                root = Path(td)
                skill_files = sorted(root.rglob("SKILL.md"))
                for f in skill_files:
                    rel = f.parent.relative_to(root).as_posix()
                    if subpath:
                        sub = subpath.strip("/").lower()
                        parts = rel.lower().split("/")
                        if sub not in rel.lower() and not all(x in parts for x in sub.split("/")):
                            continue
                    one = self._ext_import_skill_dir(f.parent, fallback_name=f"{repo}-{f.parent.name}")
                    if one:
                        imported.append(one)
                    if len(imported) >= 20:
                        break
            if not imported:
                return {"ok": False, "error": "仓库里没有找到 SKILL.md 文件（不是有效的技能仓库或子目录不对）"}
            dis = [x for x in (self._settings.get("skills_disabled") or []) if x not in imported]
            self._settings["skills_disabled"] = dis
            self._persist_settings(self._settings)
            return {"ok": True, "imported": imported, "repo": f"{owner}/{repo}", "skills": self.list_skills()["skills"]}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.import_skill_github = import_skill_github

    def _ext_skill_system_prompt(self, raw_user):
        text = str(raw_user or "")
        if "/" not in text:
            return ""
        try:
            all_skills = self.list_skills().get("skills") or []
        except Exception:
            return ""
        by_key = {}
        for sk in all_skills:
            if not sk.get("enabled", True):
                continue
            for k in (sk.get("id"), sk.get("name")):
                if k:
                    by_key[str(k).lower()] = sk
        used = []
        for m in re.finditer(r"(?:^|\s)/([A-Za-z0-9_\-\u4e00-\u9fa5]+)", text):
            key = m.group(1).lower()
            sk = by_key.get(key)
            if sk and sk not in used:
                used.append(sk)
            if len(used) >= 2:
                break
        if not used:
            return ""
        parts = ["【用户通过 /技能名 调用了以下技能，请严格按照技能指令执行】"]
        for sk in used:
            content = str(sk.get("content") or "").strip()
            if len(content) > 12000:
                content = content[:12000] + "\n…（技能内容过长已截断）"
            parts.append(f"### 技能：{sk.get('name') or sk.get('id')}（{sk.get('description') or ''}）\n{content}")
        return "\n\n".join(parts)

    Api._ext_skill_system_prompt = _ext_skill_system_prompt

    # ======================================================================= #
    # 系统上下文：全局记忆 / 助手搭档 / Soul / 项目指令 / 技能
    # ======================================================================= #
    def _ext_system_context(self, payload):
        chunks = []
        try:
            # 全局记忆
            mem_items = []
            for it in (self._settings.get("global_memory") or []):
                if isinstance(it, str) and it.strip():
                    mem_items.append(it.strip())
                elif isinstance(it, dict) and it.get("enabled", True) and str(it.get("text") or "").strip():
                    mem_items.append(str(it.get("text")).strip())
            if mem_items:
                chunks.append("【用户全局记忆（长期有效，回答时请自然遵守）】\n" + "\n".join("- " + x[:500] for x in mem_items[-30:]))
            # 预置助手 / 搭档
            cp_id = str(payload.get("copilot_id") or "").strip()
            if cp_id:
                cp = next((c for c in (self._settings.get("copilots") or []) if isinstance(c, dict) and c.get("id") == cp_id), None)
                if cp:
                    bit = [f"【当前助手：{cp.get('name') or '自定义助手'}】"]
                    if cp.get("prompt"):
                        bit.append(str(cp["prompt"]).strip())
                    if cp.get("memory"):
                        bit.append("【该助手的专属记忆】\n" + str(cp["memory"]).strip()[:2500])
                    chunks.append("\n".join(bit))
            # Soul 人格与边界
            persona = str(self._settings.get("soul_persona") or "").strip()
            bounds = str(self._settings.get("soul_boundaries") or "").strip()
            if persona or bounds:
                bit = []
                if persona:
                    bit.append("【人格与表达风格】\n" + persona[:1500])
                if bounds:
                    bit.append("【行为边界（必须遵守）】\n" + bounds[:1500])
                chunks.append("\n".join(bit))
            # 项目指令
            pid = str(payload.get("project_id") or "").strip()
            if pid:
                pr = next((p for p in (self._settings.get("projects") or []) if isinstance(p, dict) and p.get("id") == pid), None)
                if pr and str(pr.get("instructions") or "").strip():
                    chunks.append(f"【项目：{pr.get('name') or ''} 的固定指令】\n" + str(pr["instructions"]).strip()[:2500])
            # 技能
            raw_msgs = payload.get("messages") or []
            last_user = ""
            for m in reversed(raw_msgs):
                if isinstance(m, dict) and m.get("role") == "user":
                    last_user = str(m.get("content") or "")
                    break
            skill_prompt = self._ext_skill_system_prompt(last_user)
            if skill_prompt:
                chunks.append(skill_prompt)
        except Exception:
            try:
                G["logger"].exception("ext system context failed")
            except Exception:
                pass
        return "\n\n".join(x for x in chunks if x)

    Api._ext_system_context = _ext_system_context

    # ======================================================================= #
    # 用量统计
    # ======================================================================= #
    def usage_record(self, rec):
        try:
            rec = rec if isinstance(rec, dict) else {}
            path = data_dir(self) / "usage_stats.json"
            data = G["load_json"](path, {}) or {}
            if not isinstance(data, dict):
                data = {}
            data.setdefault("total", {"requests": 0, "prompt_tokens": 0, "completion_tokens": 0, "cached_tokens": 0})
            data.setdefault("by_model", {})
            data.setdefault("by_provider", {})
            data.setdefault("by_day", {})
            data.setdefault("recent", [])
            pt = int(rec.get("prompt_tokens") or rec.get("prompt_eval_count") or 0)
            ct = int(rec.get("completion_tokens") or rec.get("eval_count") or 0)
            ca = int(rec.get("cached_tokens") or 0)
            model = str(rec.get("model") or "unknown")
            provider = "第三方 API" if model.startswith("api|") else "本机 Ollama"
            day = time.strftime("%Y-%m-%d")
            now_ms = int(time.time() * 1000)

            def add(bucket):
                bucket["requests"] = int(bucket.get("requests") or 0) + 1
                bucket["prompt_tokens"] = int(bucket.get("prompt_tokens") or 0) + pt
                bucket["completion_tokens"] = int(bucket.get("completion_tokens") or 0) + ct
                bucket["cached_tokens"] = int(bucket.get("cached_tokens") or 0) + ca

            add(data["total"])
            add(data["by_model"].setdefault(model, {}))
            add(data["by_provider"].setdefault(provider, {}))
            add(data["by_day"].setdefault(day, {}))
            data["recent"].insert(0, {"time": now_ms, "model": model, "provider": provider,
                                      "prompt_tokens": pt, "completion_tokens": ct, "cached_tokens": ca})
            data["recent"] = data["recent"][:120]
            G["save_json"](path, data)
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.usage_record = usage_record

    def usage_stats(self):
        try:
            path = data_dir(self) / "usage_stats.json"
            data = G["load_json"](path, {}) or {}
            total = data.get("total") or {"requests": 0, "prompt_tokens": 0, "completion_tokens": 0, "cached_tokens": 0}
            total = dict(total)
            total["total_tokens"] = int(total.get("prompt_tokens") or 0) + int(total.get("completion_tokens") or 0)
            return {"ok": True, "total": total, "by_model": data.get("by_model") or {},
                    "by_provider": data.get("by_provider") or {}, "by_day": data.get("by_day") or {},
                    "recent": data.get("recent") or []}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.usage_stats = usage_stats

    def usage_reset(self):
        try:
            path = data_dir(self) / "usage_stats.json"
            if path.exists():
                path.unlink()
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.usage_reset = usage_reset

    # ======================================================================= #
    # 知识库增强：引用上下文 / 高级选项 / 外部重排 / EPUB RTF / MinerU / 视觉预处理
    # ======================================================================= #
    def kb_advanced_options(self):
        embeds, visions = [], []
        try:
            models = self.list_models().get("models", [])
            for m in models:
                nm = str(m.get("name") or "")
                if not nm:
                    continue
                if m.get("is_embed"):
                    embeds.append(nm)
                caps = m.get("capabilities") or []
                if isinstance(caps, list) and "vision" in caps:
                    visions.append(nm)
                elif isinstance(caps, dict) and caps.get("vision"):
                    visions.append(nm)
        except Exception:
            pass
        # 常见视觉模型名兜底
        if not visions:
            try:
                for m in self.list_models().get("models", []):
                    nm = str(m.get("name") or "")
                    if re.search(r"vl|vision|llava|gemma3|gemma4|minicpm-v", nm, re.I):
                        visions.append(nm)
            except Exception:
                pass
        return {
            "ok": True, "embed_models": embeds, "vision_models": sorted(set(visions)),
            "current_embed": str(self._settings.get("kb_embed_model") or ""),
            "current_vision": str(self._settings.get("kb_vision_model") or ""),
            "rerank_provider": str(self._settings.get("kb_rerank_provider") or "local"),
            "has_rerank_key": bool(str(self._settings.get("kb_rerank_api_key") or "").strip()),
            "parser": str(self._settings.get("kb_parser") or "builtin"),
            "has_mineru_key": bool(str(self._settings.get("mineru_api_key") or "").strip()),
        }

    Api.kb_advanced_options = kb_advanced_options

    def kb_chunk_context(self, kb_id, file, chunk):
        try:
            kid = str(kb_id or "")
            kb = next((k for k in (self._settings.get("knowledge_bases") or []) if k.get("id") == kid), None)
            if not kb:
                return {"ok": False, "error": "知识库不存在或已被删除"}
            chunks, _ = self._kb_load_index(kb)
            fp = str(file or "")
            same = [c for c in chunks if str(c.get("file") or "") == fp]
            if not same:
                return {"ok": False, "error": "未找到该原文片段（知识库可能已重建）"}
            # chunk_index 是文件内编号；按文件内顺序取前后各 1 段
            same.sort(key=lambda c: int(c.get("chunk_index") or 0))
            ci = int(chunk or 0)
            pos = next((i for i, c in enumerate(same) if int(c.get("chunk_index") or 0) == ci), None)
            if pos is None:
                pos = 0
            out = []
            for i in range(max(0, pos - 1), min(len(same), pos + 2)):
                c = same[i]
                out.append({"chunk": int(c.get("chunk_index") or 0), "text": str(c.get("text") or ""),
                            "section": str(c.get("section") or ""), "current": i == pos})
            return {"ok": True, "file": fp, "source": same[pos].get("source") or Path(fp).name,
                    "kb_id": kid, "chunks": out}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.kb_chunk_context = kb_chunk_context

    def history_message_context(self, msg_id):
        try:
            mid = str(msg_id or "")
            for conv in (self._conversations or []):
                if not isinstance(conv, dict):
                    continue
                for i, m in enumerate(conv.get("messages") or []):
                    if isinstance(m, dict) and m.get("id") == mid:
                        prev = conv["messages"][i - 1] if i > 0 else None
                        nxt = conv["messages"][i + 1] if i + 1 < len(conv["messages"]) else None
                        return {
                            "ok": True, "title": conv.get("title") or "对话", "role": m.get("role"),
                            "time": m.get("time"), "text": str(m.get("content") or ""),
                            "prev": (str(prev.get("content") or "")[:1200] if isinstance(prev, dict) else ""),
                            "next": (str(nxt.get("content") or "")[:1200] if isinstance(nxt, dict) else ""),
                        }
            return {"ok": False, "error": "未找到这条历史消息（可能已被删除）"}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.history_message_context = history_message_context

    def _ext_embed_model_name(self, force=False):
        wanted = str(self._settings.get("kb_embed_model") or "").strip()
        try:
            models = self.list_models().get("models", [])
            embeds = [m for m in models if m.get("is_embed")]
            names = [str(m.get("name") or "") for m in embeds]
            if wanted and wanted in names:
                return wanted
            if G["EMBED_MODEL_DEFAULT"] in names:
                return G["EMBED_MODEL_DEFAULT"]
            return names[0] if names else ""
        except Exception:
            return ""

    Api._ext_embed_model_name = _ext_embed_model_name

    def _ext_kb_embed_model(self, force=False):
        now = time.time()
        wanted = str(self._settings.get("kb_embed_model") or "").strip()
        cache_key = (now, wanted)
        cached = getattr(self, "_ext_embed_cache", None)
        if not force and cached and cached[1] == wanted and now - cached[0] < 10:
            return cached[2]
        name = self._ext_embed_model_name(force=force)
        self._ext_embed_cache = (now, wanted, name)
        self._embed_model_cache = (now, name)
        return name

    Api._kb_embed_model = _ext_kb_embed_model

    def _ext_rerank(self, query, items):
        """可选外部重排：dashscope / siliconflow；失败或未配置时返回 None 走本地打分。"""
        provider = str(self._settings.get("kb_rerank_provider") or "local").strip().lower()
        if provider in ("", "local", "none", "off") or not items:
            return None
        key = str(self._settings.get("kb_rerank_api_key") or "").strip()
        if not key:
            return None
        docs = [str(x.get("text") or "")[:2000] for x in items]
        try:
            if provider == "dashscope":
                model = str(self._settings.get("kb_rerank_model") or "gte-rerank").strip()
                r = requests.post(
                    "https://dashscope.aliyuncs.com/api/v1/services/rerank/text-rerank/text-rerank",
                    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                    json={"model": model, "input": {"query": query, "documents": docs}, "parameters": {"top_n": min(len(docs), 8), "return_documents": False}},
                    timeout=(6, 25),
                )
                if r.status_code != 200:
                    raise RuntimeError(f"HTTP {r.status_code}: {r.text[:120]}")
                j = r.json()
                res = ((j.get("output") or {}).get("results") or [])
                ranked = []
                for it in res:
                    try:
                        idx = int(it.get("index"))
                    except Exception:
                        continue
                    if 0 <= idx < len(items):
                        ent = dict(items[idx])
                        ent["score"] = round(float(it.get("relevance_score") or ent.get("score") or 0), 3)
                        ent["match"] = (ent.get("match") or "") + "+重排"
                        ranked.append(ent)
                return ranked or None
            if provider == "siliconflow":
                model = str(self._settings.get("kb_rerank_model") or "BAAI/bge-reranker-v2-m3").strip()
                r = requests.post(
                    "https://api.siliconflow.cn/v1/rerank",
                    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                    json={"model": model, "query": query, "documents": docs, "top_n": min(len(docs), 8)},
                    timeout=(6, 25),
                )
                if r.status_code != 200:
                    raise RuntimeError(f"HTTP {r.status_code}: {r.text[:120]}")
                j = r.json()
                ranked = []
                for it in (j.get("results") or []):
                    try:
                        idx = int(it.get("index"))
                    except Exception:
                        continue
                    if 0 <= idx < len(items):
                        ent = dict(items[idx])
                        ent["score"] = round(float(it.get("relevance_score") or ent.get("score") or 0), 3)
                        ent["match"] = (ent.get("match") or "") + "+重排"
                        ranked.append(ent)
                return ranked or None
        except Exception as e:
            try:
                G["logger"].warning("external rerank failed: %s", e)
            except Exception:
                pass
        return None

    Api._ext_rerank = _ext_rerank

    # ---- EPUB / RTF 提取 + MinerU + 视觉模型预处理 ----
    def _extract_epub(path: Path, limit: int):
        try:
            with zipfile.ZipFile(path) as z:
                names = [n for n in z.namelist() if n.lower().endswith((".xhtml", ".html", ".htm", ".xml"))]
                # 按文件名顺序读取正文 HTML/XHTML
                html_to_text = G.get("html_to_text")
                parts = []
                for n in sorted(names):
                    if n.lower().endswith(".xml") and "container" in n.lower():
                        continue
                    try:
                        raw = z.read(n).decode("utf-8", "ignore")
                    except Exception:
                        continue
                    if re.search(r"<(html|body|p|div|h[1-6])\b", raw, re.I):
                        txt = html_to_text(raw) if callable(html_to_text) else re.sub(r"<[^>]+>", " ", raw)
                        if txt.strip():
                            parts.append(txt.strip())
                    if sum(len(x) for x in parts) > limit:
                        break
                text = "\n\n".join(parts)
                return text[:limit] if text.strip() else None
        except Exception:
            return None

    def _extract_rtf(path: Path, limit: int):
        try:
            raw = path.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            try:
                raw = path.read_bytes().decode("latin-1", "ignore")
            except Exception:
                return None
        s = raw
        # 跳过字体表、颜色表、样式表、信息表等头部组
        for _g in ("fonttbl", "colortbl", "stylesheet", "info"):
            s = re.sub(r"\{\\" + _g + r"\b[^{}]*(?:\{[^{}]*\}[^{}]*)*\}", "", s)
        s = s.replace("\\par", "\n").replace("\\line", "\n").replace("\\tab", "\t")
        def _hex(m):
            try:
                return bytes([int(m.group(1), 16)]).decode("cp1252", "ignore")
            except Exception:
                return ""
        s = re.sub(r"\\'([0-9a-fA-F]{2})", _hex, s)
        def _uni(m):
            try:
                n = int(m.group(1))
                if n < 0:
                    n += 65536
                return chr(n)
            except Exception:
                return ""
        s = re.sub(r"\\u(-?\d+)\??", _uni, s)
        s = re.sub(r"\\[a-zA-Z]+-?\d* ?", "", s)
        s = s.replace("{", "").replace("}", "").replace("\\", "")
        s = re.sub(r"[ \t]+", " ", s)
        s = re.sub(r"\n\s*\n+", "\n\n", s).strip()
        return s[:limit] if s else None

    def extract_document_text_ext(path, limit=None):
        limit = limit or G.get("IMPORT_PER_FILE_CHARS", 20000)
        ext = Path(path).suffix.lower()
        if ext == ".epub":
            txt = _extract_epub(Path(path), 200000)
            return (txt, len(txt or "")) if txt else (None, 0)
        if ext == ".rtf":
            txt = _extract_rtf(Path(path), 200000)
            return (txt, len(txt or "")) if txt else (None, 0)
        return orig_extract(path, limit=limit)

    G["extract_document_text"] = extract_document_text_ext
    try:
        G["TEXT_EXTS"].add(".epub")
        G["TEXT_EXTS"].add(".rtf")
        G["KB_SUPPORTED_EXTS"] = set(G.get("KB_SUPPORTED_EXTS") or ()) | {".epub", ".rtf"}
    except Exception:
        pass

    def _ext_mineru_parse(self, f: Path, limit: int):
        token = str(self._settings.get("mineru_api_key") or "").strip()
        if not token:
            return None
        name = f.name
        try:
            r = requests.post(
                "https://mineru.net/api/v4/file-urls/batch",
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "Accept": "*/*"},
                json={"files": [{"name": name, "data_id": uuid.uuid4().hex[:16]}], "model_version": "vlm"},
                timeout=(8, 30),
            )
            if r.status_code != 200:
                raise RuntimeError(f"申请上传链接失败 HTTP {r.status_code}: {r.text[:120]}")
            j = r.json() or {}
            if int(j.get("code", -1)) != 0:
                raise RuntimeError(str(j.get("msg") or "MinerU 返回错误"))
            batch_id = (j.get("data") or {}).get("batch_id")
            urls = (j.get("data") or {}).get("file_urls") or []
            if not batch_id or not urls:
                raise RuntimeError("MinerU 未返回上传地址")
            up = requests.put(urls[0], data=f.read_bytes(), timeout=(10, 180))
            if up.status_code not in (200, 201, 204):
                raise RuntimeError(f"上传文件失败 HTTP {up.status_code}")
            zip_url = ""
            deadline = time.time() + 150
            while time.time() < deadline:
                time.sleep(3)
                try:
                    self._kb_checkpoint("") if False else None
                except Exception:
                    pass
                rr = requests.get(
                    f"https://mineru.net/api/v4/extract-results/batch/{batch_id}",
                    headers={"Authorization": f"Bearer {token}", "Accept": "*/*"},
                    timeout=(8, 20),
                )
                if rr.status_code != 200:
                    continue
                data = (rr.json() or {}).get("data") or {}
                res = data.get("extract_result") or []
                if isinstance(res, dict):
                    res = [res]
                if not res:
                    continue
                st = str(res[0].get("state") or "").lower()
                if st == "done":
                    zip_url = str(res[0].get("full_zip_url") or "")
                    break
                if st == "failed":
                    raise RuntimeError(str(res[0].get("err_msg") or "MinerU 解析失败"))
            if not zip_url:
                raise RuntimeError("MinerU 解析超时（超过 150 秒）")
            zr = requests.get(zip_url, timeout=(10, 120))
            if zr.status_code != 200:
                raise RuntimeError(f"下载解析结果失败 HTTP {zr.status_code}")
            with zipfile.ZipFile(io.BytesIO(zr.content)) as z:
                md_name = next((n for n in z.namelist() if n.lower().endswith("full.md") or n.lower() == "full.md"), None)
                if not md_name:
                    md_name = next((n for n in z.namelist() if n.lower().endswith(".md")), None)
                if not md_name:
                    raise RuntimeError("解析结果中没有 Markdown 文件")
                text = z.read(md_name).decode("utf-8", "ignore")
            return text[:limit] if text.strip() else None
        except Exception as e:
            try:
                G["logger"].warning("MinerU parse failed for %s: %s", name, e)
            except Exception:
                pass
            return None

    Api._ext_mineru_parse = _ext_mineru_parse

    def _ext_vision_describe(self, f: Path, model: str, timeout=180):
        try:
            b64 = base64.b64encode(f.read_bytes()).decode("ascii")
            body = {
                "model": model, "stream": False, "keep_alive": "5m",
                "messages": [{"role": "user", "content": "请识别这张图片中的全部文字（保持原有顺序），并用一两句话简要描述图片的主要内容。直接输出结果，不要寒暄。", "images": [b64]}],
                "options": {"temperature": 0},
            }
            r = self._session.post(self._url("/api/chat"), json=body, timeout=(10, timeout))
            if r.status_code != 200:
                return ""
            j = r.json() or {}
            return str(((j.get("message") or {}).get("content")) or "").strip()
        except Exception as e:
            try:
                G["logger"].warning("KB vision preprocess failed: %s", e)
            except Exception:
                pass
            return ""

    Api._ext_vision_describe = _ext_vision_describe

    def _ext_extract_for_kb(self, f: Path, limit=None):
        limit = limit or G.get("KB_MAX_FILE_CHARS", 300000)
        ext = f.suffix.lower()
        # 1) 可选 MinerU 云端解析
        parser = str(self._settings.get("kb_parser") or "builtin").strip().lower()
        if parser == "mineru" and str(self._settings.get("mineru_api_key") or "").strip() and ext in (".pdf", ".docx", ".doc", ".pptx", ".ppt", ".png", ".jpg", ".jpeg", ".webp", ".bmp"):
            mt = self._ext_mineru_parse(f, limit)
            if mt and mt.strip():
                return mt, len(mt)
        text, orig = extract_document_text_ext(f, limit=limit)
        # 2) 可选视觉模型预处理图片
        vm = str(self._settings.get("kb_vision_model") or "").strip()
        if vm and ext in set(G.get("IMAGE_OCR_EXTS") or ()):
            desc = self._ext_vision_describe(f, vm)
            if desc:
                text = (desc + "\n\n" + (text or "")).strip()[:limit]
                orig = max(int(orig or 0), len(text))
        return text, orig

    Api._ext_extract_for_kb = _ext_extract_for_kb

    # ======================================================================= #
    # 手动压缩：用当前模型生成摘要
    # ======================================================================= #
    def compact_summarize(self, payload):
        try:
            p = payload or {}
            msgs = p.get("messages") or []
            model = str(p.get("model") or self._settings.get("chat_model") or "")
            custom = str(p.get("custom_prompt") or self._settings.get("auto_compact_prompt") or "").strip()
            instr = str(p.get("instruction") or "").strip()
            lines = []
            for m in msgs:
                if not isinstance(m, dict):
                    continue
                role = m.get("role")
                c = str(m.get("content") or "").strip()
                if not c or role not in ("user", "assistant"):
                    continue
                lines.append(("用户：" if role == "user" else "助手：") + c[:6000])
            if not lines:
                return {"ok": False, "error": "没有可压缩的对话内容"}
            sys_p = "你是一个对话压缩助手。请把用户提供的对话历史压缩成结构化摘要，保留关键事实、用户偏好、已做决定、重要结论和待办事项，删除寒暄与重复内容。只输出摘要正文。"
            if custom:
                sys_p += "\n用户的额外压缩要求：" + custom
            user_p = "请压缩以下对话：\n\n" + "\n\n".join(lines)
            if instr:
                user_p += "\n\n本次特别要求：" + instr
            text = ""
            if model.startswith("api|"):
                parts = model.split("|", 2)
                prov_id = parts[1] if len(parts) > 2 else ""
                prov = next((x for x in (self._settings.get("third_apis") or []) if x.get("id") == prov_id), None)
                if prov:
                    url = self._norm_base(prov.get("base_url") or "") + "/chat/completions"
                    body = {"model": parts[2] if len(parts) > 2 else model, "stream": False,
                            "messages": [{"role": "system", "content": sys_p}, {"role": "user", "content": user_p}]}
                    r = self._chat_post(url, headers=self._api_headers(prov), json=body, timeout=(10, 180))
                    if r.status_code != 200:
                        return {"ok": False, "error": self._api_http_error(prov, r.status_code, self._api_extract_error(r))}
                    j = r.json() or {}
                    ch = (j.get("choices") or [{}])[0]
                    text = str(((ch.get("message") or {}).get("content")) or "").strip()
            if not text:
                # 本机 Ollama 非流式
                lm = model if not model.startswith("api|") else ""
                if not lm:
                    try:
                        lm = self.list_models().get("models", [])[0].get("name") or ""
                    except Exception:
                        lm = ""
                if not lm:
                    return {"ok": False, "error": "没有可用的对话模型"}
                body = {"model": lm, "stream": False, "think": False, "keep_alive": self._settings.get("model_keep_alive") or "15m",
                        "messages": [{"role": "system", "content": sys_p}, {"role": "user", "content": user_p}],
                        "options": {"temperature": 0.2, "num_ctx": min(8192, int(p.get("context_window") or 4096))}}
                r = self._session.post(self._url("/api/chat"), json=body, timeout=(10, 240))
                if r.status_code != 200:
                    return {"ok": False, "error": f"Ollama {r.status_code}: {r.text[:200]}"}
                j = r.json() or {}
                text = str(((j.get("message") or {}).get("content")) or "").strip()
            text = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
            if not text:
                return {"ok": False, "error": "模型没有返回摘要内容"}
            return {"ok": True, "summary": text[:6000]}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.compact_summarize = compact_summarize

    # ======================================================================= #
    # 备份 / 恢复 / 导入导出
    # ======================================================================= #
    def export_full_backup(self, include_kb=True):
        try:
            base = data_dir(self)
            buf = io.BytesIO()
            manifest = {"format": "lac-backup", "version": G.get("APP_VERSION") or "2.6.0",
                        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                        "app": G.get("app_display_name")() if callable(G.get("app_display_name")) else "LAC"}
            skip_dirs = {"backups"}
            with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
                z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
                for dirpath, dirnames, filenames in os.walk(base):
                    dp = Path(dirpath)
                    rel_dir = dp.relative_to(base)
                    if rel_dir.parts and rel_dir.parts[0] in skip_dirs:
                        dirnames[:] = []
                        continue
                    if not include_kb and rel_dir.parts and rel_dir.parts[0] == "kb_index":
                        dirnames[:] = []
                        continue
                    dirnames[:] = [d for d in dirnames if d not in ("__pycache__",)]
                    for fn in filenames:
                        if fn.startswith("app.log") or fn.endswith((".tmp", ".lock")):
                            continue
                        fp = dp / fn
                        try:
                            if fp.stat().st_size > 300 * 1024 * 1024:
                                continue
                            z.write(fp, (rel_dir / fn).as_posix())
                        except Exception:
                            continue
            default_name = f"LAC-backup-{time.strftime('%Y%m%d-%H%M%S')}.zip"
            res = self._save_binary_dialog(default_name, buf.getvalue())
            if res.get("ok"):
                res["size"] = len(buf.getvalue())
            return res
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.export_full_backup = export_full_backup

    def restore_backup(self):
        try:
            win = self._window
            if win is None:
                return {"ok": False, "error": "窗口还没准备好"}
            import webview
            fd = getattr(webview, "FileDialog", None)
            dialog_type = getattr(fd, "OPEN", None) if fd is not None else None
            if dialog_type is None:
                dialog_type = getattr(webview, "OPEN_DIALOG", 10)
            res = win.create_file_dialog(dialog_type, allow_multiple=False, file_types=("LAC 备份文件 (*.zip)", "所有文件 (*.*)"))
            path = str(res[0]) if isinstance(res, (list, tuple)) and res else (str(res) if isinstance(res, str) else "")
            if not path:
                return {"ok": False, "canceled": True}
            src = Path(path)
            if not src.is_file():
                return {"ok": False, "error": "备份文件不存在"}
            with zipfile.ZipFile(src) as z:
                names = z.namelist()
                if "manifest.json" not in names and "settings.json" not in names and "conversations.json" not in names:
                    return {"ok": False, "error": "这不是有效的 LAC 备份包"}
                base = data_dir(self)
                bkdir = base / "backups" / ("pre-restore-" + time.strftime("%Y%m%d-%H%M%S"))
                bkdir.mkdir(parents=True, exist_ok=True)
                for core in ("settings.json", "conversations.json", "usage_stats.json"):
                    f = base / core
                    if f.exists():
                        try:
                            shutil.copy2(f, bkdir / core)
                        except Exception:
                            pass
                for zi in z.infolist():
                    if zi.is_dir():
                        continue
                    rel = Path(zi.filename)
                    if rel.is_absolute() or ".." in rel.parts or not rel.parts:
                        continue
                    if rel.parts[0] in ("backups",):
                        continue
                    if rel.parts[0] == "manifest.json":
                        continue
                    target = base / rel
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with z.open(zi) as sf, open(target, "wb") as df:
                        shutil.copyfileobj(sf, df)
            # 重新加载内存状态
            loaded = G["load_json"](base / "settings.json", {}) or {}
            s = default_settings_ext()
            if isinstance(loaded, dict):
                s.update(G["_map_secrets"](loaded, False))
            # 恢复后把中断的知识库状态归一化
            for k in (s.get("knowledge_bases") or []):
                if isinstance(k, dict) and k.get("status") == "indexing":
                    k["status"] = "interrupted"
                    k["message"] = "恢复备份时任务未完成，请点重建"
            self._persist_settings(s)
            self._conversations = G["load_json"](base / "conversations.json", []) or []
            self._kb_cache.clear()
            self._embed_model_cache = (0.0, "")
            self._history_cache.clear()
            return {"ok": True, "reload": True, "path": str(base), "backup_of_previous": str(bkdir)}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.restore_backup = restore_backup

    def export_conversations_json(self, conv_id=None):
        try:
            if conv_id:
                convs = [c for c in self._conversations if isinstance(c, dict) and c.get("id") == conv_id]
                default_name = (re.sub(r'[\\/:*?"<>|]+', "_", str((convs[0].get("title") if convs else "对话") or "对话"))[:40] or "对话") + ".lac.json"
            else:
                convs = [c for c in self._conversations if isinstance(c, dict)]
                default_name = f"LAC-全部对话-{time.strftime('%Y%m%d')}.lac.json"
            payload = {"lac_export": 1, "version": G.get("APP_VERSION") or "2.6.0",
                       "exported_at": int(time.time() * 1000), "conversations": convs}
            return self._save_text_dialog(default_name, json.dumps(payload, ensure_ascii=False, indent=1))
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.export_conversations_json = export_conversations_json

    def _ext_parse_any_chat_export(self, raw):
        convs = []
        if isinstance(raw, list):
            convs = raw
        elif isinstance(raw, dict):
            if raw.get("lac_export") or raw.get("lac_format"):
                convs = raw.get("conversations") or []
            elif isinstance(raw.get("conversations"), list):
                convs = raw["conversations"]
            elif isinstance(raw.get("conversations"), dict):
                convs = list(raw["conversations"].values())
            elif isinstance(raw.get("data"), dict) and isinstance(raw["data"].get("conversations"), list):
                convs = raw["data"]["conversations"]
            elif raw.get("mapping"):
                convs = [raw]
        out = []
        now_ms = int(time.time() * 1000)

        def clean_content(c):
            if isinstance(c, str):
                return c
            if isinstance(c, list):
                parts = []
                for x in c:
                    if isinstance(x, str):
                        parts.append(x)
                    elif isinstance(x, dict):
                        if x.get("text"):
                            parts.append(str(x.get("text")))
                        elif isinstance(x.get("content"), str):
                            parts.append(x["content"])
                return "\n".join(parts)
            if isinstance(c, dict) and isinstance(c.get("text"), str):
                return c["text"]
            return ""

        def norm_time(v, default):
            try:
                n = float(v)
                if n < 1e11:
                    n *= 1000
                return int(n)
            except Exception:
                return default

        for idx, c in enumerate(convs):
            if not isinstance(c, dict):
                continue
            msgs = []
            # DeepSeek 导出：mapping 树
            if isinstance(c.get("mapping"), dict) and c.get("mapping"):
                mp = c["mapping"]
                node = next((v for v in mp.values() if isinstance(v, dict) and not v.get("parentId")), None)
                guard = 0
                while node and guard < 2000:
                    guard += 1
                    msg = node.get("message") if isinstance(node, dict) else None
                    if isinstance(msg, dict) and msg.get("role") in ("user", "assistant"):
                        txt = clean_content(msg.get("content"))
                        if txt.strip():
                            msgs.append({"id": "m_" + uuid.uuid4().hex[:10], "role": msg.get("role"),
                                         "content": txt.strip(), "time": now_ms})
                    ch = node.get("children") if isinstance(node, dict) else None
                    if not ch:
                        break
                    nxt = None
                    for cid in ch:
                        cand = mp.get(cid)
                        if isinstance(cand, dict) and (cand.get("message") or {}).get("role") in ("user", "assistant"):
                            nxt = cand
                            break
                    if nxt is None:
                        nxt = mp.get(ch[0]) if ch else None
                    node = nxt
            else:
                arr = c.get("messages") or c.get("items") or []
                if isinstance(arr, dict):
                    arr = list(arr.values())
                for m in arr if isinstance(arr, list) else []:
                    if not isinstance(m, dict):
                        continue
                    role = str(m.get("role") or m.get("sender") or "").lower()
                    if role in ("human", "me"):
                        role = "user"
                    if role in ("ai", "bot", "model"):
                        role = "assistant"
                    if role not in ("user", "assistant"):
                        continue
                    txt = clean_content(m.get("content") if m.get("content") is not None else m.get("text"))
                    if not txt.strip():
                        continue
                    tm = m.get("time") or m.get("timestamp") or m.get("createdAt") or m.get("created_at")
                    msgs.append({"id": "m_" + uuid.uuid4().hex[:10], "role": role, "content": txt.strip(),
                                 "time": norm_time(tm, now_ms)})
            if not msgs:
                continue
            title = str(c.get("title") or c.get("name") or c.get("topic") or "").strip() or "导入的对话"
            created = norm_time(c.get("createdAt") or c.get("created_at") or c.get("inserted_at") or c.get("updatedAt"), now_ms)
            updated = norm_time(c.get("updatedAt") or c.get("updated_at") or c.get("inserted_at"), created)
            out.append({
                "id": "c_" + format(now_ms, "x") + "_" + uuid.uuid4().hex[:6],
                "title": title[:80], "prompt": "", "context_window": None, "messages": msgs,
                "createdAt": created, "updatedAt": updated,
            })
        return out

    Api._ext_parse_any_chat_export = _ext_parse_any_chat_export

    def import_chat_file(self):
        try:
            win = self._window
            if win is None:
                return {"ok": False, "error": "窗口还没准备好"}
            import webview
            fd = getattr(webview, "FileDialog", None)
            dialog_type = getattr(fd, "OPEN", None) if fd is not None else None
            if dialog_type is None:
                dialog_type = getattr(webview, "OPEN_DIALOG", 10)
            res = win.create_file_dialog(dialog_type, allow_multiple=False, file_types=("对话导出文件 (*.json)", "所有文件 (*.*)"))
            path = str(res[0]) if isinstance(res, (list, tuple)) and res else (str(res) if isinstance(res, str) else "")
            if not path:
                return {"ok": False, "canceled": True}
            raw = json.loads(Path(path).read_text(encoding="utf-8", errors="ignore"))
            convs = self._ext_parse_any_chat_export(raw)
            if not convs:
                return {"ok": False, "error": "文件里没有识别到可导入的对话（支持 LAC 导出、Chatbox 导出、DeepSeek 导出 JSON）"}
            self._conversations = list(self._conversations or []) + convs
            G["save_json"](G["CHATS_FILE"], self._conversations)
            return {"ok": True, "imported": len(convs), "reload": True,
                    "titles": [c.get("title") for c in convs[:5]]}
        except Exception as e:
            return {"ok": False, "error": f"导入失败：{str(e)[:200]}"}

    Api.import_chat_file = import_chat_file

    # ======================================================================= #
    # 搜索：BoCha + 网页抓取 OCR 工具
    # ======================================================================= #
    def _search_bocha(self, query: str, count: int = 6):
        key = str(self._settings.get("bocha_api_key") or "").strip()
        if not key:
            raise RuntimeError("未填写博查 API Key")
        body = {"query": str(query), "summary": True, "count": max(1, min(int(count or 6), 10))}
        r = self._session.post("https://api.bochaai.com/v1/web-search",
                               headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                               json=body, timeout=(6, 25))
        if r.status_code != 200:
            raise RuntimeError(f"HTTP {r.status_code}: {r.text[:120]}")
        j = r.json() or {}
        pages = (((j.get("data") or {}).get("webPages") or {}).get("value") or [])
        out = []
        for it in pages:
            if not isinstance(it, dict):
                continue
            url = str(it.get("url") or "").strip()
            title = str(it.get("name") or "").strip()
            snip = str(it.get("summary") or it.get("snippet") or "").strip()
            if not url:
                continue
            out.append({"title": title or url, "url": url, "snippet": snip[:600], "source": "bocha",
                        "_fetched": bool(it.get("summary"))})
        return out

    Api._search_bocha = _search_bocha

    def _ext_fetch_webpage(self, url, ocr=None, max_chars=9000):
        u = str(url or "").strip()
        if not re.match(r"^https?://", u, re.I):
            return "错误：只支持 http/https 网页链接"
        try:
            import ipaddress
            host = (urllib.parse.urlparse(u).hostname or "").lower()
            if not host:
                return "错误：无效链接"
            if host in ("localhost",) or host.endswith(".local"):
                return "错误：出于安全原因不允许访问本机或局域网地址"
            try:
                infos = socket.getaddrinfo(host, None)
                for info in infos:
                    ip = ipaddress.ip_address(info[4][0])
                    if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                        return "错误：出于安全原因不允许访问本机或局域网地址"
            except Exception:
                pass
            r = self._session.get(u, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36",
                                              "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8"}, timeout=(8, 25))
            if r.status_code != 200:
                return f"抓取失败：HTTP {r.status_code}"
            ct = (r.headers.get("Content-Type") or "").lower()
            if "pdf" in ct or u.lower().split("?")[0].endswith(".pdf"):
                return "这是 PDF 链接，请下载文件后用「文件」按钮导入或加入知识库阅读。"
            raw = r.content[:1_500_000]
            if "html" not in ct and "text" not in ct and len(raw) > 50000:
                return "该链接不是网页文本内容，无法直接提取正文。"
            enc = r.apparent_encoding if r.encoding in (None, "", "ISO-8859-1") else r.encoding
            page = raw.decode(enc or "utf-8", "ignore")
            title_m = re.search(r"<title[^>]*>(.*?)</title>", page, re.I | re.S)
            title = G["html_lib"].unescape(re.sub(r"\s+", " ", title_m.group(1)).strip()) if title_m else ""
            main_text = ""
            for pat in (r"<article\b[^>]*>.*?</article>", r"<main\b[^>]*>.*?</main>"):
                mm = re.search(pat, page, re.I | re.S)
                if mm:
                    cand = G["html_to_text"](mm.group(0))
                    if len(cand) > 180:
                        main_text = cand
                        break
            text = main_text or G["html_to_text"](page)
            use_ocr = bool(self._settings.get("web_fetch_ocr", True)) if ocr is None else bool(ocr)
            ocr_parts = []
            if use_ocr and G.get("ocr_available") and G["ocr_available"]():
                imgs = re.findall(r'<img[^>]+src=["\']([^"\']+)["\']', page, re.I)
                seen = set()
                for src in imgs:
                    if len(ocr_parts) >= 3:
                        break
                    full = urllib.parse.urljoin(r.url or u, G["html_lib"].unescape(src))
                    if full in seen or not full.lower().startswith("http"):
                        continue
                    seen.add(full)
                    try:
                        ir = self._session.get(full, headers={"User-Agent": "Mozilla/5.0"}, timeout=(5, 10), stream=True)
                        if ir.status_code != 200:
                            continue
                        data = ir.raw.read(5 * 1024 * 1024, decode_content=True) or b""
                        if len(data) < 1000:
                            continue
                        from PIL import Image as _Image
                        with _Image.open(io.BytesIO(data)) as im:
                            t = G["_ocr_pil_image"](im)
                        if t and len(t.strip()) >= 8:
                            ocr_parts.append(f"[网页图片 {len(ocr_parts) + 1} OCR]\n{t.strip()[:1500]}")
                    except Exception:
                        continue
            out = []
            if title:
                out.append("标题：" + title)
            out.append("链接：" + (r.url or u))
            out.append("正文节选：\n" + (text[:max_chars] or "（未能提取到正文）"))
            if ocr_parts:
                out.append("\n".join(ocr_parts))
            return "\n\n".join(out)[:14000]
        except Exception as e:
            return f"抓取网页失败：{str(e)[:200]}"

    Api._ext_fetch_webpage = _ext_fetch_webpage

    # 给工作模式追加 fetch_webpage 工具（只读，无需确认）
    try:
        tools = G.get("WORK_TOOLS")
        if isinstance(tools, list) and not any(isinstance(t, dict) and t.get("name") == "fetch_webpage" for t in tools):
            tools.append({
                "type": "function",
                "function": {
                    "name": "fetch_webpage",
                    "description": "抓取一个 http/https 网页的标题和正文（可选对页面图片做 OCR）。当用户给出链接或需要读取某个网页的具体内容时使用。",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "url": {"type": "string", "description": "要抓取的网页链接（http/https）"},
                            "ocr": {"type": "boolean", "description": "是否对网页中的图片做文字识别，默认 true"},
                        },
                        "required": ["url"],
                    },
                },
            })
        titles = G.get("WORK_TOOL_TITLES")
        if isinstance(titles, dict):
            titles["fetch_webpage"] = "抓取网页"
        wsp = G.get("WORK_SYSTEM_PROMPT")
        if isinstance(wsp, str) and "fetch_webpage" not in wsp:
            G["WORK_SYSTEM_PROMPT"] = wsp + "\n7. 需要查看用户给出的网页链接或查证网页具体内容时，可以调用 fetch_webpage 抓取网页正文（只读操作，不会修改文件）。"
    except Exception:
        pass

    orig_work_execute = Api._work_execute

    def _work_execute_ext(self, name, args, confirmed=True):
        if name == "fetch_webpage":
            args = args if isinstance(args, dict) else {}
            url = str(args.get("url") or "").strip()
            if not url:
                return "缺少 url 参数", True
            res = self._ext_fetch_webpage(url, ocr=args.get("ocr"))
            return res, res.startswith(("错误：", "抓取失败", "抓取网页失败"))
        return orig_work_execute(self, name, args, confirmed=confirmed)

    Api._work_execute = _work_execute_ext

    orig_work_detail = Api._work_tool_detail

    def _work_tool_detail_ext(self, name, args):
        if name == "fetch_webpage":
            args = args if isinstance(args, dict) else {}
            return str(args.get("url") or "")
        return orig_work_detail(self, name, args)

    Api._work_tool_detail = _work_tool_detail_ext

    # ======================================================================= #
    # 语音：云端转写 + 转写纠错
    # ======================================================================= #
    def _ext_correct_transcript(self, text):
        try:
            t = str(text or "").strip()
            if len(t) < 4:
                return t
            model = str(self._settings.get("chat_model") or "")
            if not model or model.startswith("api|"):
                return t
            body = {
                "model": model, "stream": False, "think": False,
                "keep_alive": self._settings.get("model_keep_alive") or "15m",
                "messages": [
                    {"role": "system", "content": "你是语音转写纠错助手。请修正输入文本中的同音错别字、漏字和标点，使语句通顺自然；不要改写原意，不要添加原文没有的信息，不要解释，只输出纠正后的文本。"},
                    {"role": "user", "content": t},
                ],
                "options": {"temperature": 0.1, "num_predict": min(800, max(96, len(t) * 2))},
            }
            r = self._session.post(self._url("/api/chat"), json=body, timeout=(6, 30))
            if r.status_code != 200:
                return t
            j = r.json() or {}
            out = str(((j.get("message") or {}).get("content")) or "").strip()
            out = re.sub(r"<think>.*?</think>", "", out, flags=re.S).strip().strip('"“”')
            if not out or len(out) > max(len(t) * 2.2, len(t) + 60) or len(out) < max(1, int(len(t) * 0.4)):
                return t
            return out
        except Exception:
            return str(text or "").strip()

    Api._ext_correct_transcript = _ext_correct_transcript

    orig_transcribe = Api._transcribe

    def _transcribe_ext(self, samples_i16, dur):
        engine = str(self._settings.get("voice_engine") or "local").strip().lower()
        text = ""
        if engine == "cloud":
            url = str(self._settings.get("cloud_asr_url") or "").strip()
            key = str(self._settings.get("cloud_asr_key") or "").strip()
            model = str(self._settings.get("cloud_asr_model") or "whisper-1").strip()
            if not url:
                raise RuntimeError("已选择云端语音识别，但还没有填写接口地址（设置 → 语音输入）")
            if "/audio/transcriptions" not in url:
                url = url.rstrip("/") + ("/audio/transcriptions" if url.rstrip("/").endswith("/v1") else "/v1/audio/transcriptions")
            wav_b64 = G["to_wav_base64"](samples_i16)
            wav = base64.b64decode(wav_b64)
            headers = {"Authorization": f"Bearer {key}"} if key else {}
            try:
                r = requests.post(url, headers=headers, files={"file": ("audio.wav", wav, "audio/wav")},
                                  data={"model": model, "response_format": "json"}, timeout=(10, 120))
            except Exception as e:
                raise RuntimeError(f"云端语音识别连接失败：{str(e)[:120]}")
            if r.status_code != 200:
                raise RuntimeError(f"云端语音识别失败 HTTP {r.status_code}：{r.text[:200]}")
            try:
                j = r.json() or {}
                text = str(j.get("text") or (j.get("data") or {}).get("text") or "").strip()
            except Exception:
                text = (r.text or "").strip()
            if not text:
                raise RuntimeError("云端语音识别返回空结果")
        else:
            text = orig_transcribe(self, samples_i16, dur)
        if self._settings.get("asr_correct", True) and text.strip():
            text = self._ext_correct_transcript(text)
        return text

    Api._transcribe = _transcribe_ext

    # ======================================================================= #
    # 自动更新下载
    # ======================================================================= #
    def download_and_install_update(self):
        try:
            chk = self.check_update()
            if not chk.get("ok"):
                return chk
            if not chk.get("has_update"):
                return {"ok": False, "error": "当前已是最新版本"}
            latest = chk.get("latest") or ""
            tag = "v" + latest
            r = self._session.get(f"https://api.github.com/repos/lac6082/LAC/releases/tags/{tag}",
                                  headers={"User-Agent": "LAC-updater", "Accept": "application/vnd.github+json"}, timeout=(5, 10))
            if r.status_code != 200:
                return {"ok": False, "error": f"获取版本信息失败 HTTP {r.status_code}", "url": chk.get("url")}
            rel = r.json() or {}
            assets = rel.get("assets") or []
            cands = [a for a in assets if re.search(r"LAC-Setup-.*\.exe$", str(a.get("name") or ""), re.I)]
            cands.sort(key=lambda a: (("lite" in str(a.get("name") or "").lower()), a.get("size") or 0))
            if not cands:
                return {"ok": False, "error": "这个版本没有找到可自动安装的安装包，请到 Release 页面手动下载", "url": chk.get("url")}
            a = cands[0]
            total = int(a.get("size") or 0)
            tmp = Path(tempfile.gettempdir()) / f"LAC-update-{latest}.exe"
            win = self._window
            with self._session.get(a.get("browser_download_url"), headers={"User-Agent": "LAC-updater"}, stream=True, timeout=(10, 120)) as rr:
                if rr.status_code != 200:
                    return {"ok": False, "error": f"下载安装包失败 HTTP {rr.status_code}", "url": chk.get("url")}
                done = 0
                last_emit = 0
                with open(tmp, "wb") as f:
                    for chunk in rr.iter_content(131072):
                        if not chunk:
                            continue
                        f.write(chunk)
                        done += len(chunk)
                        if win is not None and time.time() - last_emit > 0.5:
                            last_emit = time.time()
                            G["js_call"](win, "__updateEvent", {"type": "progress", "percent": int(done * 100 / total) if total else 0,
                                                               "done": done, "total": total})
            if win is not None:
                G["js_call"](win, "__updateEvent", {"type": "installing", "path": str(tmp)})
            subprocess.Popen([str(tmp), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], close_fds=True)
            return {"ok": True, "launched": True, "path": str(tmp), "version": latest}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.download_and_install_update = download_and_install_update

    # ======================================================================= #
    # 系统信息 / 错误报告 / 快捷键
    # ======================================================================= #
    def ext_system_info(self):
        try:
            import platform
            return {"ok": True, "version": G.get("APP_VERSION"), "os": platform.platform(),
                    "python": sys.version.split()[0], "data_dir": str(G["DATA_DIR"]),
                    "portable": bool(G.get("PORTABLE_WORKSPACE") is not None)}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.ext_system_info = ext_system_info

    def open_error_report(self):
        try:
            import urllib.parse as up
            import platform
            title = up.quote("问题反馈：")
            body = up.quote(f"\n\n---\nLAC 版本：{G.get('APP_VERSION')}\n系统：{platform.platform()}\n请描述复现步骤和现象，并可在「设置 → 诊断」导出诊断包。")
            url = f"https://github.com/lac6082/LAC/issues/new?title={title}&body={body}"
            self.open_link(url)
            return {"ok": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    Api.open_error_report = open_error_report

    return Api
