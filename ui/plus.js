/* LAC 2.7 plus.js — 顶部 ⋯ 菜单 / 每对话工作文件夹 / 推理阶段 / 引用与折叠 / 全文搜索 / 命令面板 / 2.7 设置分区 */
(function () {
  'use strict';
  if (window.__LAC_PLUS_27__) return;
  window.__LAC_PLUS_27__ = true;

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function L() { return window.__LAC || null; }
  function settings() { const l = L(); return (l && l.S && l.S.settings) || {}; }
  function api() {
    if (window.pywebview && window.pywebview.api) return window.pywebview.api;
    const l = L();
    return l && l.api ? l.api() : null;
  }
  async function call(name) {
    const args = Array.prototype.slice.call(arguments, 1);
    try {
      const a = api();
      if (!a || typeof a[name] !== 'function') return { ok: false, error: '当前版本未提供接口：' + name };
      const r = await a[name].apply(a, args);
      return (r && typeof r === 'object') ? r : { ok: true, value: r };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }
  function toast(msg, ms) {
    try { if (L() && L().toast) { L().toast(msg, ms || 3000); return; } } catch (e) { /* ignore */ }
    console.log('[LAC]', msg);
  }
  function isEn() { return String(settings().ui_language || 'zh-CN').toLowerCase().indexOf('en') === 0; }
  function T(zh, en) { return isEn() ? en : zh; }
  function fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(Number(ts) * 1000);
    if (isNaN(d.getTime())) return '';
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
    return n + ' B';
  }
  function valOf(k, def) { const v = settings()[k]; return v === undefined || v === null ? def : v; }

  const P = {
    ready: false,
    shortcuts: { palette: 'Ctrl+Shift+P', search_all: 'Ctrl+Shift+F', new_chat: 'Ctrl+Shift+N', toggle_cpu: '' },
    phase: { active: false, kind: '', label: '', start: 0, chars: 0, timer: null, hideTimer: null },
    globalSearchTimer: null,
    enhancing: false,
    preview: null,
    kbCases: [],
    repoCache: [],
    pluginDraft: null,
    settingsLang: '',
  };

  /* ====================================================================== *
   * 顶部 ⋯ 菜单：模型 / 思考 / 工作 / 模板 / 技能 / 话题 / 分支 / 助手 / 搜索
   * ====================================================================== */
  function setupMoreMenu() {
    if ($('#v27MoreBtn')) return;
    const anchor = $('#btnConvSettings');
    if (!anchor || !anchor.parentNode) return;
    const more = document.createElement('button');
    more.type = 'button';
    more.id = 'v27MoreBtn';
    more.className = 'icon-btn';
    more.textContent = '⋯';
    more.title = T('更多功能：模型选择 / 思考 / 工作 / 模板 / 技能 / 话题 / 分支 / 助手 / 对话内搜索', 'More: model / think / work / templates / skills / topics / branches / assistants / in-chat search');
    more.setAttribute('aria-label', '更多功能');
    anchor.parentNode.insertBefore(more, anchor.nextSibling);

    const menu = document.createElement('div');
    menu.id = 'v27MoreMenu';
    menu.className = 'v27-more-menu hidden';
    menu.innerHTML =
      `<div class="v27-more-title">${esc(T('模型', 'Model'))}</div>` +
      '<div class="v27-more-group" id="v27SlotModel"></div>' +
      '<div class="v27-menu-sep"></div>' +
      `<div class="v27-more-title">${esc(T('输入与模式', 'Input & Mode'))}</div>` +
      '<div class="v27-more-group" id="v27SlotInput"></div>' +
      '<div class="v27-more-group v27-more-row" id="v27SlotInputRow"></div>' +
      '<div class="v27-menu-sep"></div>' +
      `<div class="v27-more-title">${esc(T('对话与搜索', 'Conversation & Search'))}</div>` +
      '<div class="v27-more-group" id="v27SlotConv"></div>' +
      `<div class="v27-menu-note">${esc(T('顶部只保留：知识库 / 纯 CPU / 联网 / 性能。其余控件都收在这里。', 'Header keeps only KB / CPU-only / Web / Monitor. Everything else lives here.'))}</div>`;
    document.body.appendChild(menu);

    const slotModel = $('#v27SlotModel', menu);
    const slotInput = $('#v27SlotInput', menu);
    const slotInputRow = $('#v27SlotInputRow', menu);
    const slotConv = $('#v27SlotConv', menu);

    const pill = $('#modelPill');
    if (pill) slotModel.appendChild(pill);

    const move = (sel, slot, asText) => {
      const n = $(sel);
      if (!n || !slot) return;
      if (asText && n.id === 'btnConvFind') n.textContent = T('对话内搜索', 'Search in chat');
      n.classList.add('v27-item');
      slot.appendChild(n);
    };
    move('#btnThink', slotInput);
    move('#btnWork', slotInput);
    // 模板与技能并排一行
    const row = document.createElement('div');
    row.className = 'v27-more-row';
    const bTpl = $('#btnPromptLib');
    if (bTpl) { bTpl.textContent = T('模板', 'Templates'); row.appendChild(bTpl); }
    const bSkill = $('#btnSkills');
    if (bSkill) { bSkill.textContent = T('技能', 'Skills'); row.appendChild(bSkill); }
    if (row.children.length) { slotInputRow.appendChild(row); }
    else slotInputRow.style.display = 'none';

    const tools = $('#extHeadTools');
    if (tools) slotConv.appendChild(tools);
    move('#btnConvFind', slotConv, true);

    // 清掉旧图标按钮里残留的 svg（思考/工作按钮保留 span 文本）
    $$('svg', slotConv).forEach(svg => svg.remove());
    $$('#btnConvFind svg').forEach(svg => svg.remove());
    $$('#btnPromptLib svg, #btnSkills svg').forEach(svg => svg.remove());

    // 打开 / 关闭
    const place = () => {
      const r = more.getBoundingClientRect();
      const w = Math.min(300, window.innerWidth - 16);
      menu.style.width = w + 'px';
      menu.style.top = Math.round(r.bottom + 6) + 'px';
      const left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
      menu.style.left = Math.round(left) + 'px';
      menu.style.right = 'auto';
      menu.style.maxHeight = Math.max(200, window.innerHeight - r.bottom - 20) + 'px';
    };
    const close = () => menu.classList.add('hidden');
    const toggle = () => {
      if (menu.classList.contains('hidden')) { place(); menu.classList.remove('hidden'); }
      else close();
    };
    more.addEventListener('click', e => { e.stopPropagation(); toggle(); });
    document.addEventListener('mousedown', e => {
      if (menu.classList.contains('hidden')) return;
      if (menu.contains(e.target) || more.contains(e.target)) return;
      close();
    }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.classList.contains('hidden')) close(); });
    window.addEventListener('resize', () => { if (!menu.classList.contains('hidden')) place(); });
    menu.addEventListener('click', e => {
      if (e.target.closest('#modelPill, #btnPromptLib, #btnSkills')) return;
      if (e.target.closest('button')) setTimeout(close, 120);
    });
    // 让 app.js 打开提示词菜单 / 技能菜单时关闭 ⋯ 菜单（避免两层重叠）
    document.addEventListener('click', e => {
      if (menu.classList.contains('hidden')) return;
      if (e.target.closest('#promptMenu, #skillMenu')) close();
    }, true);
  }

  /* ====================================================================== *
   * 每对话独立工作文件夹（对话设置弹窗内注入）
   * ====================================================================== */
  function injectConvWorkDir(conv) {
    const box = $('#convExtBox');
    if (!box) return;
    let wrap = $('#v27ConvWorkDir');
    if (!wrap) {
      const anchor = $('#convExtBox');
      wrap = document.createElement('div');
      wrap.id = 'v27ConvWorkDir';
      wrap.className = 'field-row col';
      wrap.innerHTML =
        `<label>${esc(T('本对话独立工作文件夹（可选）', 'Per-conversation working folder (optional)'))}</label>` +
        '<div class="v27-wd-row">' +
        `<input id="v27ConvWorkDirInput" type="text" placeholder="${esc(T('留空 = 跟随全局工作文件夹', 'Empty = use global working folder'))}" autocomplete="off">` +
        `<button type="button" class="btn-ghost small" id="v27ConvWorkDirPick">${esc(T('选择…', 'Choose…'))}</button>` +
        `<button type="button" class="btn-ghost small" id="v27ConvWorkDirClear">${esc(T('清除', 'Clear'))}</button>` +
        '</div>' +
        `<div class="v27-wd-hint">${esc(T('仅当前对话的工作模式使用此文件夹；选择话题 / 分支时会复制。', 'Used by work mode in this conversation only; copied to new topics/branches.'))}</div>`;
      anchor.insertAdjacentElement('afterend', wrap);
      const inp = $('#v27ConvWorkDirInput', wrap);
      $('#v27ConvWorkDirPick', wrap).addEventListener('click', async () => {
        const r = await call('pick_work_dir_v27');
        if (r && r.ok && r.path) { inp.value = r.path; }
        else if (r && !r.canceled && r.error) toast(T('选择文件夹失败：', 'Folder pick failed: ') + r.error);
      });
      $('#v27ConvWorkDirClear', wrap).addEventListener('click', () => { inp.value = ''; });
    }
    const inp = $('#v27ConvWorkDirInput', wrap);
    const cur = (conv && conv.work_dir) || '';
    inp.value = cur;
    const globalDir = settings().work_dir || (L() && L().S && L().S.defaultWorkDir) || '';
    inp.placeholder = T('留空 = 跟随全局：', 'Empty = global: ') + (globalDir || T('（未设置）', '(not set)'));
  }

  function wrapConvSettingsHooks() {
    const origFill = window.__LAC_FILL_CONV_SETTINGS;
    if (typeof origFill === 'function' && !origFill.__v27wrapped) {
      const wrapped = function (conv) {
        const r = origFill.apply(this, arguments);
        try { const l = L(); const c = conv || (l && l.openConvSettings && l.currentConv ? l.currentConv() : null); injectConvWorkDir(c); } catch (e) { /* ignore */ }
        return r;
      };
      wrapped.__v27wrapped = true;
      window.__LAC_FILL_CONV_SETTINGS = wrapped;
    }
    const origCollect = window.__LAC_COLLECT_CONV_SETTINGS;
    if (typeof origCollect === 'function' && !origCollect.__v27wrapped) {
      const wrapped = function (conv) {
        const r = origCollect.apply(this, arguments);
        try {
          const inp = $('#v27ConvWorkDirInput');
          if (conv && inp) {
            const v = String(inp.value || '').trim();
            if (v) conv.work_dir = v; else delete conv.work_dir;
          }
        } catch (e) { /* ignore */ }
        return r;
      };
      wrapped.__v27wrapped = true;
      window.__LAC_COLLECT_CONV_SETTINGS = wrapped;
    }
  }

  /* ====================================================================== *
   * 推理阶段条 + token/s 统计
   * ====================================================================== */
  function ensurePhaseBar() {
    if ($('#v27PhaseBar')) return;
    const outer = $('.composer-outer');
    if (!outer) return;
    const bar = document.createElement('div');
    bar.id = 'v27PhaseBar';
    bar.className = 'v27-phase-bar hidden';
    bar.innerHTML = '<span class="v27-phase-dot"></span><span class="v27-phase-main"></span><span class="v27-phase-sub"></span>';
    outer.parentNode.insertBefore(bar, outer);

    const badge = document.createElement('div');
    badge.id = 'v27ConvDirBadge';
    badge.className = 'v27-conv-dir-badge hidden';
    badge.title = T('本对话独立工作文件夹（点击修改）', 'Per-conversation working folder (click to change)');
    outer.parentNode.insertBefore(badge, outer);
    badge.addEventListener('click', () => { const b = $('#btnConvSettings'); if (b) b.click(); });
  }

  function phaseShow(kind, label) {
    const bar = $('#v27PhaseBar');
    if (!bar) return;
    const p = P.phase;
    if (!p.active) {
      p.active = true;
      p.start = Date.now();
      p.chars = 0;
      p.timer = setInterval(updatePhaseText, 200);
    }
    if (kind) p.kind = kind;
    if (label) p.label = label;
    if (p.hideTimer) { clearTimeout(p.hideTimer); p.hideTimer = null; }
    bar.classList.remove('hidden');
    updatePhaseText();
  }
  function updatePhaseText() {
    const bar = $('#v27PhaseBar');
    if (!bar) return;
    const p = P.phase;
    const main = bar.querySelector('.v27-phase-main');
    const sub = bar.querySelector('.v27-phase-sub');
    if (main) main.textContent = p.label || T('处理中…', 'Working…');
    if (sub) {
      const sec = Math.max(0, (Date.now() - p.start) / 1000).toFixed(1);
      let unit = T('已生成', 'generated');
      if (p.kind === 'prefill') unit = T('已读取', 'read');
      else if (p.kind === 'think') unit = T('已思考', 'thought');
      const chars = p.chars ? `${unit} ${p.chars} ${T('字', 'chars')} · ` : '';
      sub.textContent = `${chars}${sec}s`;
    }
  }
  function phaseDone(ev) {
    const p = P.phase;
    if (!p.active) return;
    if (p.timer) { clearInterval(p.timer); p.timer = null; }
    const bar = $('#v27PhaseBar');
    const st = (ev && ev.stats) || {};
    if (bar) {
      const main = bar.querySelector('.v27-phase-main');
      const sub = bar.querySelector('.v27-phase-sub');
      if (main) main.textContent = (ev && ev.stopped) ? T('已停止生成', 'Stopped') : T('生成完成', 'Done');
      const bits = [];
      if (st.prefill_ms) bits.push(T('预填充 ', 'prefill ') + Math.round(Number(st.prefill_ms)) + ' ms');
      if (st.load_ms) bits.push(T('加载 ', 'load ') + (Number(st.load_ms) / 1000).toFixed(1) + 's');
      if (st.prompt_tps) bits.push(T('读入 ', 'prompt ') + Number(st.prompt_tps).toFixed(1) + ' tok/s');
      if (st.first_token_ms) bits.push(T('首字 ', 'TTFT ') + (Number(st.first_token_ms) / 1000).toFixed(2) + 's');
      if (st.tps) bits.push(T('生成 ', 'decode ') + Number(st.tps).toFixed(1) + ' tok/s');
      if (st.cpu_only) bits.push('纯 CPU');
      if (sub) sub.textContent = bits.length ? bits.join(' · ') : ((Number(st.elapsed_ms || 0) / 1000).toFixed(1) + 's');
      if (bar.querySelector('.v27-phase-dot')) bar.querySelector('.v27-phase-dot').style.animation = 'none';
    }
    p.active = false;
    p.hideTimer = setTimeout(() => { const b = $('#v27PhaseBar'); if (b) b.classList.add('hidden'); }, 3200);
  }
  function phaseHide() {
    const p = P.phase;
    if (p.timer) { clearInterval(p.timer); p.timer = null; }
    p.active = false;
    const b = $('#v27PhaseBar'); if (b) b.classList.add('hidden');
  }

  function wrapChatEvent() {
    if (typeof window.__chatEvent !== 'function' || window.__chatEvent.__v27wrapped) return;
    const orig = window.__chatEvent;
    const wrapped = function (ev) {
      try { handlePhaseEvent(ev || {}); } catch (e) { /* ignore */ }
      return orig.apply(this, arguments);
    };
    wrapped.__v27wrapped = true;
    window.__chatEvent = wrapped;
  }
  function handlePhaseEvent(ev) {
    if (!ev || !ev.type) return;
    if (ev.type === 'phase') {
      const ph = String(ev.phase || '');
      if (ph === 'prefill') phaseShow('prefill', T('预填充上下文…', 'Prefilling context…'));
      else if (ph === 'think') phaseShow('think', T('模型正在深度思考…', 'Thinking…'));
      else if (ph === 'decode') phaseShow('decode', T('正在生成回答…', 'Writing answer…'));
      return;
    }
    if (ev.type === 'thinking') {
      P.phase.chars += String(ev.content || '').length;
      phaseShow('think', T('模型正在深度思考…', 'Thinking…'));
      return;
    }
    if (ev.type === 'delta') {
      P.phase.chars += String(ev.content || '').length;
      if (!P.phase.active) phaseShow('decode', T('正在生成回答…', 'Writing answer…'));
      else if (P.phase.kind !== 'decode') { P.phase.kind = 'decode'; P.phase.label = T('正在生成回答…', 'Writing answer…'); }
      return;
    }
    if (ev.type === 'kb_status' || ev.type === 'search_status') {
      const b = $('#v27PhaseBar');
      if (b && !b.classList.contains('hidden') && P.phase.active) {
        P.phase.label = String(ev.status || P.phase.label);
        updatePhaseText();
      }
      return;
    }
    if (ev.type === 'done') { phaseDone(ev); return; }
    if (ev.type === 'error') { phaseHide(); return; }
  }

  /* ====================================================================== *
   * 消息增强：长回复折叠 / 引用与来源 / KB 页码引用 / 统计补充
   * ====================================================================== */
  function enhanceMessages() {
    if (P.enhancing) return;
    const l = L();
    if (!l) return;
    const conv = l.currentConv ? l.currentConv() : null;
    const box = $('#msgList');
    if (!box) return;
    P.enhancing = true;
    try {
      const msgs = (conv && Array.isArray(conv.messages)) ? conv.messages : [];
      const streaming = !!(l.S && l.S.streaming);
      box.classList.toggle('v27-long-conv', msgs.length > 60);
      updateJumpButtons(msgs.length, streaming);

      // 每对话工作目录徽标
      const badge = $('#v27ConvDirBadge');
      if (badge) {
        const wd = conv && conv.work_dir ? String(conv.work_dir) : '';
        if (wd) { badge.textContent = T('本对话工作文件夹：', 'Working folder: ') + wd; badge.title = wd + ' · ' + T('点击修改', 'click to edit'); badge.classList.remove('hidden'); }
        else badge.classList.add('hidden');
      }

      const collapseOn = valOf('long_conv_collapse', true) !== false;
      const byId = new Map(msgs.map(m => [String(m.id || ''), m]));
      const nodes = $$('.msg.assistant', box);
      for (const node of nodes) {
        const m = byId.get(String(node.getAttribute('id') || ''));
        if (!m) continue;
        const isLast = msgs.length && msgs[msgs.length - 1] === m;
        const md = node.querySelector('.md');
        if (!md) continue;

        // 1) 引用替换 + 来源列表
        if (!md.dataset.v27CiteDone) {
          try { applySearchCitations(md, m); } catch (e) { /* ignore */ }
          md.dataset.v27CiteDone = '1';
        }
        // 2) 外部知识库出处
        if (!md.dataset.v27KbDone) {
          try { appendKbCitations(md, m, node); } catch (e) { /* ignore */ }
          md.dataset.v27KbDone = '1';
        }
        // 3) 统计补充（2.7 phase 数据）
        try { appendPhaseStats(node, m); } catch (e) { /* ignore */ }
        // 4) 长回复折叠
        if (collapseOn && !md.dataset.v27FoldInit && !(streaming && isLast)) {
          const len = (md.textContent || '').replace(/\s+/g, '').length;
          if (len > 1200) {
            md.dataset.v27FoldInit = '1';
            md.classList.add('v27-folded');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'v27-fold-btn';
            const setLabel = open => { btn.textContent = open ? T('收起回答', 'Collapse') : T(`展开全文（共 ${len} 字）`, `Show full answer (${len} chars)`); };
            setLabel(false);
            btn.addEventListener('click', () => {
              const open = md.classList.contains('v27-folded');
              md.classList.toggle('v27-folded', !open);
              setLabel(open);
            });
            md.insertAdjacentElement('afterend', btn);
          }
        }
      }
    } finally {
      P.enhancing = false;
    }
  }

  function updateJumpButtons(count, streaming) {
    const wrap = $('.messages');
    if (!wrap) return;
    let bar = $('#v27JumpBtns');
    if (count <= 30) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'v27JumpBtns';
      bar.className = 'v27-jump-btns';
      bar.innerHTML = `<button type="button" data-v27-jump="top">${esc(T('↑ 顶部', '↑ Top'))}</button><button type="button" data-v27-jump="bottom">${esc(T('↓ 底部', '↓ Bottom'))}</button>`;
      wrap.appendChild(bar);
      bar.addEventListener('click', e => {
        const b = e.target.closest('[data-v27-jump]');
        if (!b) return;
        if (b.getAttribute('data-v27-jump') === 'top') wrap.scrollTo({ top: 0, behavior: 'smooth' });
        else wrap.scrollTo({ top: wrap.scrollHeight, behavior: 'smooth' });
      });
    }
  }

  function applySearchCitations(md, m) {
    const results = (m && m.search && Array.isArray(m.search.results)) ? m.search.results : [];
    if (!results.length) return;
    const urls = results.map(r => (r && (r.url || r.link || r.href)) || '');
    const titles = results.map((r, i) => (r && (r.title || r.name)) || urls[i] || ('#' + (i + 1)));
    // 替换正文中的 [n] 为可点击引用
    const walker = document.createTreeWalker(md, NodeFilter.SHOW_TEXT, {
      acceptNode(t) {
        if (!t.nodeValue || !/\[\d{1,2}\]/.test(t.nodeValue)) return NodeFilter.FILTER_REJECT;
        let p = t.parentNode;
        while (p && p !== md) {
          const tag = (p.tagName || '').toLowerCase();
          if (tag === 'a' || tag === 'code' || tag === 'pre' || tag === 'button' || (p.classList && (p.classList.contains('v27-src-box') || p.classList.contains('katex')))) return NodeFilter.FILTER_REJECT;
          p = p.parentNode;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    let replaced = 0;
    for (const tn of nodes) {
      if (replaced >= 40) break;
      const text = tn.nodeValue;
      const re = /\[(\d{1,2})\]/g;
      let match, last = 0, any = false;
      const frag = document.createDocumentFragment();
      while ((match = re.exec(text))) {
        const idx = Number(match[1]) - 1;
        if (idx < 0 || idx >= results.length || !urls[idx]) continue;
        any = true; replaced++;
        if (match.index > last) frag.appendChild(document.createTextNode(text.slice(last, match.index)));
        const a = document.createElement('a');
        a.className = 'v27-cite';
        a.href = urls[idx];
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = titles[idx] + '\n' + urls[idx];
        a.setAttribute('data-v27-href', urls[idx]);
        a.textContent = '[' + (idx + 1) + ']';
        frag.appendChild(a);
        last = match.index + match[0].length;
        if (replaced >= 40) break;
      }
      if (any) {
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        tn.parentNode.replaceChild(frag, tn);
      }
    }
    // 来源列表
    const box = document.createElement('div');
    box.className = 'v27-src-box';
    const max = Math.min(results.length, 8);
    let html = `<span class="v27-src-label">${esc(T('参考来源', 'Sources'))}</span>`;
    for (let i = 0; i < max; i++) {
      if (!urls[i]) continue;
      let host = '';
      try { host = new URL(urls[i]).hostname.replace(/^www\./, ''); } catch (e) { host = urls[i]; }
      html += `<a class="v27-src-item" href="${esc(urls[i])}" target="_blank" rel="noopener noreferrer" data-v27-href="${esc(urls[i])}" title="${esc(titles[i] + '\n' + urls[i])}"><b>[${i + 1}]</b>${esc(titles[i].slice(0, 40))} · ${esc(host)}</a>`;
    }
    if (max < results.length) html += `<span class="v27-src-label">+${results.length - max}</span>`;
    box.innerHTML = html;
    md.insertAdjacentElement('afterend', box);
  }

  function appendKbCitations(md, m, node) {
    const layers = (m && m.kb && Array.isArray(m.kb.layers)) ? m.kb.layers : [];
    const items = [];
    const seen = new Set();
    for (const layer of layers) {
      const key = String(layer && layer.key || '');
      if (key.indexOf('kb:') !== 0) continue; // 仅外部知识库；历史对话不显示为文件引用
      const kbId = key.slice(3);
      const hits = Array.isArray(layer.hits) ? layer.hits : [];
      for (const h of hits) {
        const file = String(h.file || h.path || h.source || '');
        if (!file) continue;
        const sig = kbId + '|' + file + '|' + String(h.chunk == null ? '' : h.chunk);
        if (seen.has(sig)) continue;
        seen.add(sig);
        items.push({ kbId, file, source: String(h.source || file.split(/[\\/]/).pop()), chunk: h.chunk, page: Number(h.page || 0), section: h.section || '' });
        if (items.length >= 6) break;
      }
      if (items.length >= 6) break;
    }
    if (!items.length) return;
    const box = document.createElement('div');
    box.className = 'v27-kb-cites';
    let html = `<span class="v27-src-label">${esc(T('知识库出处', 'Knowledge sources'))}</span>`;
    items.forEach((it, i) => {
      const nm = it.source.split(/[\\/]/).pop();
      const pg = it.page > 0 ? ` · ${T('第', 'p.')}${it.page}${T('页', '')}` : '';
      html += `<button type="button" class="v27-kb-cite" data-v27-kb="${esc(it.kbId)}" data-v27-file="${esc(it.file)}" data-v27-chunk="${esc(it.chunk == null ? '' : it.chunk)}" title="${esc(it.file)}"><b>[KB${i + 1}]</b>${esc(nm)}${esc(pg)}</button>`;
    });
    box.innerHTML = html;
    md.insertAdjacentElement('afterend', box);
  }

  function appendPhaseStats(node, m) {
    const st = m && m.stats;
    if (!st) return;
    const actions = node.querySelector('.msg-actions');
    if (!actions || actions.querySelector('.v27-stat')) return;
    const bits = [];
    if (st.prefill_ms) bits.push(T('预填充 ', 'prefill ') + Math.round(Number(st.prefill_ms)) + 'ms');
    if (st.load_ms) bits.push(T('加载 ', 'load ') + (Number(st.load_ms) / 1000).toFixed(1) + 's');
    if (st.prompt_tps) bits.push(T('读入 ', 'prompt ') + Number(st.prompt_tps).toFixed(1) + ' tok/s');
    if (!bits.length) return;
    const span = document.createElement('span');
    span.className = 'msg-stat v27-stat';
    span.textContent = bits.join(' · ');
    actions.appendChild(span);
  }

  // 事件委托：引用链接 / KB 出处 / 跨对话搜索 / ⋯ 菜单内按钮
  document.addEventListener('click', async e => {
    const cite = e.target.closest('a.v27-cite, .v27-src-item');
    if (cite) {
      const href = cite.getAttribute('data-v27-href') || cite.getAttribute('href') || '';
      if (href) {
        e.preventDefault();
        const r = await call('open_link', href);
        if (r && r.ok === false) toast(T('打开链接失败：', 'Open link failed: ') + (r.error || ''));
      }
      return;
    }
    const kcite = e.target.closest('.v27-kb-cite');
    if (kcite) {
      e.preventDefault();
      openKbCiteViewer(kcite.getAttribute('data-v27-kb') || '', kcite.getAttribute('data-v27-file') || '', kcite.getAttribute('data-v27-chunk'));
    }
  });

  async function openKbCiteViewer(kbId, file, chunk) {
    const ch = (chunk === null || chunk === undefined || chunk === '') ? null : Number(chunk);
    const r = await call('kb_reveal_source', kbId, file, ch, false);
    if (!r || !r.ok) {
      openV27Modal({ title: T('知识库出处', 'Knowledge source'), body: `<div class="v27-result">${esc((r && r.error) || T('读取出处失败', 'Failed to load source'))}</div>` });
      return;
    }
    const body =
      `<div class="v27-list">` +
      `<div class="v27-row"><span class="v27-grow"><b>${esc(r.name || file)}</b></span>${r.page ? `<span class="v27-tag ok">${esc(T('第 ', 'Page '))}${r.page}${esc(T(' 页', ''))}</span>` : ''}</div>` +
      `<div class="v27-result">${esc(r.path || '')}</div>` +
      (r.section ? `<div class="v27-row"><span class="v27-grow">${esc(T('章节：', 'Section: '))}${esc(r.section)}</span></div>` : '') +
      (r.text ? `<div class="v27-result">${esc(r.text)}</div>` : '') +
      `</div>`;
    openV27Modal({
      title: T('知识库出处', 'Knowledge source'),
      body,
      foot: `<button type="button" class="btn-ghost small" id="v27RevealFileBtn">${esc(T('在文件夹中显示', 'Show in folder'))}</button><button type="button" class="btn-primary small" data-v27-close>${esc(T('关闭', 'Close'))}</button>`,
      onMount() {
        const b = $('#v27RevealFileBtn');
        if (b) b.addEventListener('click', async () => { await call('kb_reveal_source', kbId, file, ch, true); });
      }
    });
  }

  /* ====================================================================== *
   * 跨对话全文搜索（侧栏搜索框增强）
   * ====================================================================== */
  function setupGlobalSearch() {
    const inp = $('#convSearch');
    if (!inp || $('#v27GlobalSearch')) return;
    const panel = document.createElement('div');
    panel.id = 'v27GlobalSearch';
    panel.className = 'hidden';
    const wrap = inp.closest('.conv-search-wrap');
    if (wrap && wrap.parentNode) wrap.parentNode.insertBefore(panel, wrap.nextSibling);
    else if (inp.parentNode) inp.parentNode.insertBefore(panel, inp.nextSibling);

    const run = () => {
      const q = String(inp.value || '').trim();
      if (P.globalSearchTimer) { clearTimeout(P.globalSearchTimer); P.globalSearchTimer = null; }
      if (!q) { panel.classList.add('hidden'); panel.innerHTML = ''; return; }
      P.globalSearchTimer = setTimeout(async () => {
        const cur = String(inp.value || '').trim();
        if (!cur) return;
        panel.classList.remove('hidden');
        panel.innerHTML = `<div class="v27-gs-head"><span>${esc(T('正在跨对话搜索…', 'Searching all chats…'))}</span></div>`;
        const r = await call('search_messages_v27', cur, 40);
        if (String(inp.value || '').trim() !== cur) return;
        const hits = (r && r.hits) || [];
        if (!hits.length) {
          panel.innerHTML = `<div class="v27-gs-head"><span>${esc(T('跨对话搜索结果', 'All-chat results'))}</span><button type="button" data-v27-gs-close>×</button></div><div class="v27-gs-empty">${esc(r && r.error ? (T('搜索失败：', 'Search failed: ') + r.error) : T('没有找到包含该关键词的消息', 'No matching messages'))}</div>`;
          return;
        }
        let html = `<div class="v27-gs-head"><span>${esc(T('跨对话搜索结果 · ', 'All-chat results · '))}${hits.length} ${esc(T('条', ''))}</span><button type="button" data-v27-gs-close>×</button></div>`;
        for (const h of hits.slice(0, 30)) {
          html += `<div class="v27-gs-item" data-v27-conv="${esc(h.conv_id || '')}" data-v27-msg="${esc(h.msg_id || '')}">` +
            `<div class="v27-gs-title">${esc(h.conv_title || T('新对话', 'New chat'))} <span class="v27-tag">${esc(h.role === 'user' ? T('我', 'You') : T('助手', 'AI'))}</span></div>` +
            `<div class="v27-gs-snippet">${esc(h.snippet || '')}</div></div>`;
        }
        panel.innerHTML = html;
      }, 260);
    };
    inp.addEventListener('input', run);
    const clearBtn = $('#convSearchClear');
    if (clearBtn) clearBtn.addEventListener('click', () => { panel.classList.add('hidden'); panel.innerHTML = ''; });
    panel.addEventListener('click', async e => {
      if (e.target.closest('[data-v27-gs-close]')) { panel.classList.add('hidden'); return; }
      const item = e.target.closest('.v27-gs-item');
      if (!item) return;
      const cid = item.getAttribute('data-v27-conv') || '';
      const mid = item.getAttribute('data-v27-msg') || '';
      await jumpToMessage(cid, mid);
    });
  }

  async function jumpToMessage(convId, msgId) {
    if (!convId) return;
    const cur = L().currentConv ? L().currentConv() : null;
    if (!cur || cur.id !== convId) {
      const el = document.querySelector('.conv-item[data-id="' + (window.CSS && CSS.escape ? CSS.escape(convId) : convId) + '"]');
      if (!el) { toast(T('该对话在归档或当前列表中不可见', 'That chat is archived or hidden')); return; }
      el.click();
      await new Promise(r => setTimeout(r, 420));
    }
    const target = document.getElementById(msgId);
    if (target) {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target.style.transition = 'background .3s';
      const old = target.style.backgroundColor;
      target.style.backgroundColor = 'rgba(47,107,255,.12)';
      setTimeout(() => { target.style.backgroundColor = old || ''; }, 1600);
    } else {
      toast(T('该消息当前未显示（可能被折叠或已删除）', 'Message is not currently visible'));
    }
  }

  /* ====================================================================== *
   * 通用弹窗
   * ====================================================================== */
  function ensureV27Modal() {
    if ($('#v27Modal')) return;
    const ov = document.createElement('div');
    ov.id = 'v27Modal';
    ov.className = 'v27-overlay hidden';
    ov.innerHTML =
      '<div class="v27-dialog" role="dialog" aria-modal="true">' +
      '<div class="v27-dialog-head"><span id="v27ModalTitle"></span><button type="button" data-v27-close>×</button></div>' +
      '<div class="v27-dialog-body" id="v27ModalBody"></div>' +
      '<div class="v27-dialog-foot" id="v27ModalFoot"></div>' +
      '</div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      if (e.target === ov || e.target.closest('[data-v27-close]')) closeV27Modal();
    });
  }
  function openV27Modal(opts) {
    ensureV27Modal();
    opts = opts || {};
    const ov = $('#v27Modal');
    $('#v27ModalTitle').textContent = opts.title || '';
    $('#v27ModalBody').innerHTML = opts.body || '';
    const foot = $('#v27ModalFoot');
    foot.innerHTML = opts.foot || `<button type="button" class="btn-primary small" data-v27-close>${esc(T('关闭', 'Close'))}</button>`;
    ov.classList.remove('hidden');
    if (typeof opts.onMount === 'function') { try { opts.onMount(); } catch (e) { console.error(e); } }
  }
  function closeV27Modal() { const ov = $('#v27Modal'); if (ov) ov.classList.add('hidden'); }

  /* ====================================================================== *
   * 命令面板 + 自定义快捷键
   * ====================================================================== */
  function paletteCommands() {
    const l = L();
    const cmds = [];
    const add = (title, hint, fn) => cmds.push({ title, hint: hint || '', run: fn });
    add(T('新对话', 'New chat'), 'Ctrl+Shift+N', () => { const b = $('#btnNew'); if (b) b.click(); else if (l && l.newConversation) l.newConversation(); });
    add(T('打开设置', 'Open settings'), '', () => { if (l && l.openSettings) l.openSettings(); });
    add(T('当前对话设置（含独立工作文件夹）', 'Chat settings (per-chat folder)'), '', () => { const b = $('#btnConvSettings'); if (b) b.click(); });
    add(T('对话内搜索', 'Search in current chat'), '', () => { const b = $('#btnConvFind'); if (b) b.click(); });
    add(T('跨对话全文搜索', 'Search all chats'), 'Ctrl+Shift+F', () => focusGlobalSearch());
    add(T('切换纯 CPU 推理', 'Toggle CPU-only'), '', () => { const b = $('#btnCpu'); if (b) b.click(); });
    add(T('切换联网搜索', 'Toggle web search'), '', () => { const b = $('#btnWeb'); if (b) b.click(); });
    add(T('打开知识库菜单', 'Knowledge base menu'), '', () => { const b = $('#btnKb'); if (b) b.click(); });
    add(T('显示 / 收起性能面板', 'Toggle monitor panel'), '', () => { const b = $('#btnMonitor'); if (b) b.click(); });
    add(T('切换深度思考', 'Toggle thinking'), '', () => { const b = $('#btnThink'); if (b) b.click(); });
    add(T('切换工作模式', 'Toggle work mode'), '', () => { const b = $('#btnWork'); if (b) b.click(); });
    add(T('自动调优：检测并打开设置', 'Auto-tune: detect & open settings'), '', () => { if (l && l.openSettings) l.openSettings(); setTimeout(() => { const b = $('[data-v27-act="tune-detect"]'); if (b) b.click(); const sec = $('#v27SecOptimize'); if (sec) sec.scrollIntoView({ block: 'start' }); }, 220); });
    add(T('运行启动自检', 'Run startup self-check'), '', () => { if (l && l.openSettings) l.openSettings(); setTimeout(() => { const b = $('[data-v27-act="selfcheck"]'); if (b) b.click(); const sec = $('#v27SecSelfCheck'); if (sec) sec.scrollIntoView({ block: 'start' }); }, 220); });
    add(T('立即自动备份', 'Backup now'), '', async () => { const r = await call('auto_backup_now'); toast(r && r.ok ? T('备份完成：', 'Backup done: ') + (r.name || '') : T('备份失败：', 'Backup failed: ') + ((r && r.error) || '')); });
    add(T('导出诊断包（zip）', 'Export diagnostics zip'), '', async () => { const r = await call('export_diagnostics_v27'); toast(r && r.ok ? T('诊断包已导出：', 'Diagnostics exported: ') + r.path : T('导出失败：', 'Export failed: ') + ((r && r.error) || ''), 5000); });
    add(T('导入技能：预览本机文件夹', 'Import skill: preview local folder'), '', () => previewSkillLocal());
    add(T('导入技能：预览 GitHub 仓库', 'Import skill: preview GitHub repo'), '', () => { if (l && l.openSettings) l.openSettings(); setTimeout(() => { const sec = $('#v27SecSkills2'); if (sec) sec.scrollIntoView({ block: 'start' }); const inp = $('#v27SkillGhUrl'); if (inp) inp.focus(); }, 220); });
    add(T('清空联网搜索缓存', 'Clear web search cache'), '', async () => { const r = await call('clear_web_cache'); toast(r && r.ok ? T('已清空联网搜索缓存', 'Web cache cleared') : T('清空失败：', 'Failed: ') + ((r && r.error) || '')); });
    // 动态：跳到某个对话
    const convs = (l && l.S && Array.isArray(l.S.conversations)) ? l.S.conversations : [];
    convs.slice(0, 80).forEach(c => {
      if (!c || !c.id) return;
      add(T('打开对话：', 'Open chat: ') + (c.title || T('新对话', 'New chat')), T('对话', 'chat'), async () => {
        if (l.currentConv && l.currentConv() && l.currentConv().id === c.id) return;
        const el = document.querySelector('.conv-item[data-id="' + (window.CSS && CSS.escape ? CSS.escape(c.id) : c.id) + '"]');
        if (el) el.click(); else toast(T('对话不在当前列表（可能已归档）', 'Chat is not in the list (maybe archived)'));
      });
    });
    return cmds;
  }

  function ensurePalette() {
    if ($('#v27Palette')) return;
    const ov = document.createElement('div');
    ov.id = 'v27Palette';
    ov.className = 'v27-overlay hidden';
    ov.innerHTML = '<div class="v27-dialog"><input id="v27PaletteInput" type="text" placeholder="输入命令或对话标题…" autocomplete="off"><div id="v27PaletteList"></div></div>';
    document.body.appendChild(ov);
    const inp = $('#v27PaletteInput');
    const listEl = $('#v27PaletteList');
    let items = [], active = 0;
    const render = () => {
      const q = String(inp.value || '').trim().toLowerCase();
      const all = paletteCommands();
      items = q ? all.filter(c => (c.title + ' ' + c.hint).toLowerCase().indexOf(q) >= 0) : all.slice(0, 40);
      if (active >= items.length) active = 0;
      if (!items.length) { listEl.innerHTML = `<div class="v27-gs-empty">${esc(T('没有匹配的命令', 'No matching command'))}</div>`; return; }
      listEl.innerHTML = items.map((c, i) => `<div class="v27-pal-item${i === active ? ' active' : ''}" data-v27-pal-idx="${i}"><span>${esc(c.title)}</span><small>${esc(c.hint || '')}</small></div>`).join('');
    };
    const runIdx = i => { const c = items[i]; if (!c) return; closePalette(); setTimeout(() => { try { c.run(); } catch (e) { console.error(e); } }, 30); };
    inp.addEventListener('input', () => { active = 0; render(); });
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(items.length - 1, active + 1); render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); render(); }
      else if (e.key === 'Enter') { e.preventDefault(); runIdx(active); }
      else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
    });
    listEl.addEventListener('click', e => {
      const it = e.target.closest('[data-v27-pal-idx]');
      if (it) runIdx(Number(it.getAttribute('data-v27-pal-idx')));
    });
    ov.addEventListener('mousedown', e => { if (e.target === ov) closePalette(); });
    P.paletteRender = render;
  }
  function openPalette() {
    ensurePalette();
    const ov = $('#v27Palette');
    const inp = $('#v27PaletteInput');
    inp.value = '';
    ov.classList.remove('hidden');
    P.paletteRender();
    setTimeout(() => inp.focus(), 30);
  }
  function closePalette() { const ov = $('#v27Palette'); if (ov) ov.classList.add('hidden'); }
  function focusGlobalSearch() {
    const inp = $('#convSearch');
    if (!inp) return;
    const side = $('#sidebar');
    if (side && side.classList.contains('collapsed')) { const m = $('#btnMenu'); if (m) m.click(); }
    inp.focus();
    inp.select();
  }

  function normalizeCombo(s) { return String(s || '').split('+').map(x => x.trim().toLowerCase()).filter(Boolean); }
  function comboMatches(e, combo) {
    const parts = normalizeCombo(combo);
    if (!parts.length) return false;
    const key = parts[parts.length - 1];
    const mods = parts.slice(0, -1);
    const needCtrl = mods.indexOf('ctrl') >= 0 || mods.indexOf('control') >= 0 || mods.indexOf('cmd') >= 0 || mods.indexOf('meta') >= 0;
    const needShift = mods.indexOf('shift') >= 0;
    const needAlt = mods.indexOf('alt') >= 0 || mods.indexOf('option') >= 0;
    if (needCtrl !== (e.ctrlKey || e.metaKey)) return false;
    if (needShift !== e.shiftKey) return false;
    if (needAlt !== e.altKey) return false;
    const ek = String(e.key || '').toLowerCase();
    if (key === 'space') return ek === ' ' || ek === 'spacebar';
    if (key === 'enter') return ek === 'enter';
    if (key === 'esc' || key === 'escape') return ek === 'escape';
    if (/^f\d{1,2}$/.test(key)) return ek === key;
    return ek === key;
  }
  function isEditable(e) {
    const t = e.target;
    if (!t) return false;
    const tag = (t.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || !!t.isContentEditable;
  }
  function setupShortcuts() {
    document.addEventListener('keydown', e => {
      const sc = P.shortcuts || {};
      // 命令面板：任何位置可用
      if (comboMatches(e, sc.palette || 'Ctrl+Shift+P')) { e.preventDefault(); e.stopPropagation(); openPalette(); return; }
      // 跨对话搜索
      if (comboMatches(e, sc.search_all || 'Ctrl+Shift+F')) { e.preventDefault(); e.stopPropagation(); focusGlobalSearch(); return; }
      if (isEditable(e)) return;
      if (sc.new_chat && comboMatches(e, sc.new_chat)) { e.preventDefault(); e.stopPropagation(); const b = $('#btnNew'); if (b) b.click(); else if (L() && L().newConversation) L().newConversation(); return; }
      if (sc.toggle_cpu && comboMatches(e, sc.toggle_cpu)) { e.preventDefault(); e.stopPropagation(); const b = $('#btnCpu'); if (b) b.click(); return; }
    }, true);
  }
  async function loadShortcuts() {
    const r = await call('get_shortcuts_v27');
    if (r && r.ok && r.shortcuts) {
      P.shortcuts = Object.assign({ palette: 'Ctrl+Shift+P', search_all: 'Ctrl+Shift+F', new_chat: 'Ctrl+Shift+N', toggle_cpu: '' }, r.shortcuts);
    }
  }

  /* ====================================================================== *
   * 2.7 设置分区
   * ====================================================================== */
  function plusSettingsHtml() {
    const n = (zh, en) => esc(T(zh, en));
    const sec = (id, title, sub, body) =>
      `<section class="set-sec ext-sec v27-sec" id="${id}">` +
      `<h3>${title} <span class="h3-sub">${sub}</span></h3>${body}</section>`;

    const optimize = sec('v27SecOptimize', n('2.7 性能与自动调优', '2.7 Performance & Auto-tune'), n('硬件检测 · 上下文 / 保活推荐 · 纯 CPU', 'Hardware detect · context/keep-alive · CPU-only'),
      `<div class="v27-actions">` +
      `<button type="button" class="btn-ghost small" data-v27-act="tune-detect">${n('检测硬件并推荐配置', 'Detect & recommend')}</button>` +
      `<button type="button" class="btn-primary small" data-v27-act="tune-apply">${n('应用推荐配置', 'Apply recommendation')}</button>` +
      `</div><div class="v27-note">${n('按显存 / 内存预算推荐是否开启纯 CPU、上下文窗口、模型闲置卸载时间和本机最合适的对话模型。应用后界面会自动刷新。', 'Recommends CPU-only, context size, idle unload and the best local chat model based on VRAM/RAM. UI reloads after applying.')}</div>` +
      `<div id="v27TuneBox" class="v27-result"></div>`);

    const storage = sec('v27SecStorage', n('2.7 数据存储 · 自动备份 · 回滚', '2.7 Storage · Auto backup · Restore'), n('SQLite + FTS5 · 每日自动备份 · 一键恢复', 'SQLite + FTS5 · daily backup · one-click restore'),
      `<div class="v27-grid">` +
      `<div class="v27-field"><span>${n('自动备份保留份数', 'Backups to keep')}</span><input type="number" id="v27AutoBackupKeep" min="1" max="60" value="7"></div>` +
      `<div class="v27-field"><span>${n('自动备份间隔（小时）', 'Backup interval (hours)')}</span><input type="number" id="v27AutoBackupHours" min="1" max="168" value="24"></div>` +
      `</div>` +
      `<label class="switch-row"><span>${n('启用自动备份（启动时与间隔到期自动创建 SQLite 快照）', 'Enable automatic backups')}</span><input type="checkbox" id="v27AutoBackupEnabled"></label>` +
      `<div class="v27-actions">` +
      `<button type="button" class="btn-primary small" data-v27-act="backup-now">${n('立即自动备份', 'Backup now')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="storage-refresh">${n('刷新状态 / 备份列表', 'Refresh status / backups')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="restore-latest">${n('恢复最近自动备份', 'Restore latest backup')}</button>` +
      `</div>` +
      `<div id="v27StorageBox" class="v27-result"></div><div id="v27BackupList" class="v27-list"></div>`);

    const selfcheck = sec('v27SecSelfCheck', n('2.7 自检 · 更新校验与回滚', '2.7 Self-check · Update verify & rollback'), n('启动自检 · 诊断包 · 崩溃现场 · 哈希校验', 'Startup check · diagnostics zip · crash context · hash verify'),
      `<div class="v27-actions">` +
      `<button type="button" class="btn-primary small" data-v27-act="selfcheck">${n('运行完整自检', 'Run self-check')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="diag-export">${n('导出诊断包（zip）', 'Export diagnostics zip')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="crash-view">${n('查看崩溃现场', 'View crash context')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="update-status">${n('更新状态', 'Update status')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="rollback">${n('回滚到更新前版本', 'Rollback update')}</button>` +
      `</div>` +
      `<label class="switch-row"><span>${n('下载更新时必须校验 SHA256（推荐）', 'Require SHA256 verification for updates')}</span><input type="checkbox" id="v27UpdateVerify"></label>` +
      `<label class="switch-row"><span>${n('允许安装未提供哈希的更新（不推荐）', 'Allow updates without hash (not recommended)')}</span><input type="checkbox" id="v27UpdateUnverified"></label>` +
      `<label class="switch-row"><span>${n('崩溃时记录本地现场（仅保存在本机，不上传）', 'Record crash context locally (never uploaded)')}</span><input type="checkbox" id="v27CrashOptIn"></label>` +
      `<div id="v27SelfCheckBox" class="v27-result"></div><div id="v27CrashBox" class="v27-result"></div>`);

    const search = sec('v27SecSearch2', n('2.7 联网搜索增强', '2.7 Web Search+'), n('自定义 API · 缓存 · 无头渲染 · 同域多页', 'Custom API · cache · headless render · multi-page'),
      `<div class="v27-grid">` +
      `<div class="v27-field"><span>${n('自定义搜索源显示名', 'Custom source name')}</span><input type="text" id="v27CustomSearchName" placeholder="${n('如：Querit / 自定义 API', 'e.g. Querit / Custom API')}"></div>` +
      `<div class="v27-field"><span>${n('自定义搜索 API 地址', 'Custom search API URL')}</span><input type="text" id="v27CustomSearchUrl" placeholder="https://api.querit.ai/v1/search"></div>` +
      `<div class="v27-field"><span>${n('自定义搜索 API Key（加密保存）', 'Custom search API Key (encrypted)')}</span><input type="password" id="v27CustomSearchKey" autocomplete="off" placeholder="sk-..."></div>` +
      `<div class="v27-field"><span>${n('网页抓取同域跟踪页数（0-3）', 'Same-domain follow pages (0-3)')}</span><input type="number" id="v27WebFollowPages" min="0" max="3" value="1"></div>` +
      `</div>` +
      `<label class="switch-row"><span>${n('把联网搜索缓存持久化到磁盘（重复问题秒回）', 'Persist web search cache')}</span><input type="checkbox" id="v27WebCachePersist"></label>` +
      `<label class="switch-row"><span>${n('工作模式抓取网页失败或正文过短时，用无头 Edge/Chrome 渲染 JS 页面', 'Headless Edge/Chrome rendering for JS pages')}</span><input type="checkbox" id="v27WebJsRender"></label>` +
      `<label class="switch-row"><span>${n('抓取网页时自动跟踪同域相关链接（最多 3 页）', 'Follow related same-domain links (max 3 pages)')}</span><input type="checkbox" id="v27WebFollow"></label>` +
      `<div class="v27-actions"><button type="button" class="btn-ghost small" data-v27-act="search-test">${n('测试自定义搜索', 'Test custom search')}</button><button type="button" class="btn-ghost small" data-v27-act="search-cache-clear">${n('清空联网搜索缓存', 'Clear search cache')}</button></div>` +
      `<div class="v27-note">${n('在「搜索与联网」里把搜索策略选为「自定义 / Querit API」后生效；自动策略会优先使用已填 Key 的源。自定义源兼容 Bearer / X-API-Key 与常见 results 字段，失败自动回退到其他搜索源。', 'Select "Custom / Querit API" as provider in Search settings. Auto mode prefers configured providers; custom source tolerates common auth and response shapes and falls back automatically.')}</div>` +
      `<div id="v27SearchTestBox" class="v27-result"></div>`);

    const apiSec = sec('v27SecApi', n('2.7 模型与 API 兼容', '2.7 Model & API compat'), n('Responses API · JSON 输出 · 远程 Ollama · 视频导入', 'Responses API · JSON mode · remote Ollama · video import'),
      `<label class="switch-row"><span>${n('外接 API 走 OpenAI Responses API（/responses，失败自动回退 chat/completions）', 'Use OpenAI Responses API (/responses, auto fallback)')}</span><input type="checkbox" id="v27ResponsesMode"></label>` +
      `<label class="switch-row"><span>${n('要求模型输出严格 JSON（json_output_mode）', 'Request JSON output mode')}</span><input type="checkbox" id="v27JsonMode"></label>` +
      `<div class="v27-field"><span>${n('JSON Schema（可选，仅 JSON 模式；留空则自由 JSON）', 'JSON Schema (optional)')}</span><textarea id="v27JsonSchema" placeholder='{"type":"object","properties":{"answer":{"type":"string"}}}'></textarea></div>` +
      `<div class="v27-actions"><button type="button" class="btn-ghost small" data-v27-act="ollama-test">${n('测试当前 Ollama 地址', 'Test Ollama URL')}</button><button type="button" class="btn-ghost small" data-v27-act="api-compat-test">${n('测试 API 兼容能力', 'Test API compat')}</button></div>` +
      `<div class="v27-note">${n('视频导入：点输入区「文件」或拖入 mp4/mov/mkv/webm 等视频，会自动抽音频转写为文字；模型支持音频时直接识音，否则用本地 ASR 或抽帧识别。', 'Video import: use「File」or drop mp4/mov/mkv/webm; audio is transcribed locally or via audio-capable models.')}</div>` +
      `<div id="v27ApiTestBox" class="v27-result"></div>`);

    const skills = sec('v27SecSkills2', n('2.7 技能生态扩展', '2.7 Skill ecosystem'), n('安全扫描预览 · 仓库 · 变量 · 链式技能 · HTTP 插件', 'Scan preview · repos · variables · chains · HTTP plugins'),
      `<div class="v27-sub-title">${n('技能安全预览安装（先扫描风险再安装）', 'Preview & scan before install')}</div>` +
      `<div class="v27-actions">` +
      `<button type="button" class="btn-primary small" data-v27-act="skill-preview-local">${n('预览本机技能文件夹…', 'Preview local skill folder…')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="skill-preview-github">${n('预览 GitHub 技能仓库', 'Preview GitHub repo')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="skill-check-updates">${n('检查技能更新', 'Check updates')}</button>` +
      `</div>` +
      `<div class="v27-inline"><input type="text" id="v27SkillGhUrl" placeholder="https://github.com/owner/repo 或 /tree/main/子目录" style="flex:1;min-width:200px"><button type="button" class="btn-ghost small" data-v27-act="repo-add">${n('添加技能仓库', 'Add repo')}</button></div>` +
      `<div class="v27-list" id="v27RepoList"></div>` +
      `<div class="v27-sub-title">${n('链式技能（输入 /chain:名称 或 /技能A+技能B 调用）', 'Skill chains (/chain:name or /skillA+skillB)')}</div>` +
      `<div class="v27-list" id="v27ChainList"></div>` +
      `<div class="v27-grid"><div class="v27-field"><span>${n('链名称', 'Chain name')}</span><input type="text" id="v27ChainName" placeholder="${n('如：深度审稿', 'e.g. Deep review')}"></div>` +
      `<div class="v27-field"><span>${n('步骤（技能 id，用 + 或逗号分隔）', 'Steps (skill ids, + or comma separated)')}</span><input type="text" id="v27ChainSteps" placeholder="novel-review+rewrite-polish"></div>` +
      `<div class="v27-field"><span>${n('步骤间分隔符（可选）', 'Separator (optional)')}</span><input type="text" id="v27ChainSep" placeholder="\\n---\\n"></div></div>` +
      `<div class="v27-actions"><button type="button" class="btn-primary small" data-v27-act="chain-save">${n('保存链', 'Save chain')}</button></div>` +
      `<div class="v27-sub-title">${n('技能变量（在技能里用 {{变量名}} 或 ${变量名} 引用）', 'Skill variables ({{name}} or ${name})')}</div>` +
      `<textarea id="v27SkillVars" placeholder="${n('每行一条：变量名=值', 'one per line: name=value')}"></textarea>` +
      `<div class="v27-actions"><button type="button" class="btn-ghost small" data-v27-act="vars-save">${n('保存变量', 'Save variables')}</button></div>` +
      `<div class="v27-sub-title">${n('HTTP 插件工具（工作模式可调用 plugin__插件__工具）', 'HTTP plugins (plugin__id__tool in work mode)')}</div>` +
      `<div class="v27-list" id="v27PluginList"></div>` +
      `<div class="v27-actions"><button type="button" class="btn-ghost small" data-v27-act="plugin-new">${n('新建示例插件', 'New sample plugin')}</button><button type="button" class="btn-ghost small" data-v27-act="plugin-save">${n('保存插件 JSON', 'Save plugin JSON')}</button></div>` +
      `<textarea id="v27PluginJson" spellcheck="false" placeholder='{"id":"weather","name":"天气插件","base_url":"https://api.example.com","tools":[{"name":"get_weather","description":"查询天气","method":"GET","path":"/weather","query":{"city":"{city}"}}]}'></textarea>` +
      `<div id="v27SkillMsg" class="v27-result"></div>`);

    const kbSec = sec('v27SecKb2', n('2.7 知识库评测 · 断点续跑 · 监听', '2.7 KB eval · Resume · Watch'), n('hit@1 / hit@3 / MRR · 进度断点 · 自动增量', 'hit@1 / hit@3 / MRR · checkpoints · auto incremental'),
      `<div class="v27-field"><span>${n('选择知识库', 'Knowledge base')}</span><select id="v27KbSelect"></select></div>` +
      `<div class="v27-actions">` +
      `<button type="button" class="btn-ghost small" data-v27-act="kb-status">${n('查看断点 / 状态', 'Checkpoint / status')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="kb-resume">${n('从断点继续生成', 'Resume indexing')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="kb-watch-on">${n('开启文件夹监听', 'Enable folder watch')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="kb-watch-off">${n('关闭文件夹监听', 'Disable watch')}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-act="kb-watch-scan">${n('立即扫描一次', 'Scan now')}</button>` +
      `</div>` +
      `<label class="switch-row"><span>${n('全局开启知识库文件夹监听（改动后自动增量重建索引）', 'Enable KB folder watch globally')}</span><input type="checkbox" id="v27KbWatchEnabled"></label>` +
      `<label class="switch-row"><span>${n('启动时自动恢复未完成的索引任务', 'Resume unfinished indexing on startup')}</span><input type="checkbox" id="v27KbResumeStart"></label>` +
      `<div class="v27-sub-title">${n('评测用例（问题 → 期望关键词 / 文件名）', 'Eval cases (query → expected keywords / file)')}</div>` +
      `<div class="v27-grid"><div class="v27-field"><span>${n('问题', 'Query')}</span><input type="text" id="v27KbCaseQuery" placeholder="${n('如：主角第一次见到谁', 'e.g. who did the hero meet first')}"></div>` +
      `<div class="v27-field"><span>${n('期望关键词（| 或逗号分隔，可留空）', 'Expected keywords (optional)')}</span><input type="text" id="v27KbCaseExpect"></div>` +
      `<div class="v27-field"><span>${n('期望文件名（可留空）', 'Expected file (optional)')}</span><input type="text" id="v27KbCaseFile"></div></div>` +
      `<div class="v27-actions"><button type="button" class="btn-ghost small" data-v27-act="kb-eval-add">${n('添加用例', 'Add case')}</button><button type="button" class="btn-primary small" data-v27-act="kb-eval-run">${n('运行评测', 'Run eval')}</button></div>` +
      `<div class="v27-list" id="v27KbCaseList"></div><div id="v27KbBox" class="v27-result"></div>`);

    const misc = sec('v27SecMisc', n('2.7 快捷键 · 命令面板 · 长对话', '2.7 Shortcuts · Palette · Long chat'), n('自定义快捷键 · 长回复折叠', 'Custom shortcuts · answer folding'),
      `<div class="v27-grid">` +
      `<div class="v27-field"><span>${n('命令面板', 'Command palette')}</span><input type="text" id="v27ScPalette" placeholder="Ctrl+Shift+P"></div>` +
      `<div class="v27-field"><span>${n('跨对话全文搜索', 'Search all chats')}</span><input type="text" id="v27ScSearch" placeholder="Ctrl+Shift+F"></div>` +
      `<div class="v27-field"><span>${n('新对话', 'New chat')}</span><input type="text" id="v27ScNew" placeholder="Ctrl+Shift+N"></div>` +
      `<div class="v27-field"><span>${n('切换纯 CPU', 'Toggle CPU-only')}</span><input type="text" id="v27ScCpu" placeholder="${n('留空 = 不绑定', 'empty = none')}"></div>` +
      `</div>` +
      `<label class="switch-row"><span>${n('长回复自动折叠（超过 1200 字先显示摘要，可点「展开全文」）', 'Fold long answers (>1200 chars)')}</span><input type="checkbox" id="v27LongCollapse"></label>` +
      `<div class="v27-actions"><button type="button" class="btn-primary small" data-v27-act="shortcuts-save">${n('保存快捷键', 'Save shortcuts')}</button></div>` +
      `<div class="v27-note">${n('快捷键格式示例：Ctrl+Shift+P、Alt+Space、F2。命令面板里可以搜索并执行所有主要操作与切换对话。', 'Example: Ctrl+Shift+P, Alt+Space, F2. The palette can run all major actions and switch chats.')}</div>` +
      `<div id="v27MiscBox" class="v27-result"></div>`);

    return optimize + storage + selfcheck + search + apiSec + skills + kbSec + misc;
  }

  function ensurePlusSettings() {
    const modal = $('#settingsModal');
    const body = modal && $('.modal-body', modal);
    if (!body) return;
    const lang = isEn() ? 'en' : 'zh';
    if ($('#v27SettingsWrap') && P.settingsLang !== lang) {
      const old = $('#v27SettingsWrap');
      if (old) old.remove();
    }
    if (!$('#v27SettingsWrap')) {
      P.settingsLang = lang;
      const wrap = document.createElement('div');
      wrap.id = 'v27SettingsWrap';
      wrap.innerHTML = plusSettingsHtml();
      body.appendChild(wrap);
    }
    // 搜索策略下拉框追加「自定义 / Querit API」
    const prov = $('#setWebProvider');
    if (prov && !prov.querySelector('option[value="custom"]')) {
      const opt = document.createElement('option');
      opt.value = 'custom';
      opt.textContent = isEn() ? 'Custom / Querit API' : '自定义 / Querit API';
      prov.appendChild(opt);
    }
  }

  const PLUS_FIELDS = [
    ['v27AutoBackupEnabled', 'auto_backup_enabled', 'bool', true],
    ['v27AutoBackupKeep', 'auto_backup_keep', 'int', 7],
    ['v27AutoBackupHours', 'auto_backup_interval_hours', 'num', 24],
    ['v27UpdateVerify', 'update_verify_hash', 'bool', true],
    ['v27UpdateUnverified', 'update_allow_unverified', 'bool', false],
    ['v27CrashOptIn', 'crash_report_opt_in', 'bool', false],
    ['v27CustomSearchName', 'custom_search_name', 'str', ''],
    ['v27CustomSearchUrl', 'custom_search_url', 'str', ''],
    ['v27CustomSearchKey', 'custom_search_key', 'str', ''],
    ['v27WebFollowPages', 'web_follow_pages', 'int', 1],
    ['v27WebCachePersist', 'web_cache_persist', 'bool', true],
    ['v27WebJsRender', 'web_js_render', 'bool', true],
    ['v27WebFollow', 'web_follow_same_domain', 'bool', true],
    ['v27ResponsesMode', 'openai_responses_mode', 'bool', false],
    ['v27JsonMode', 'json_output_mode', 'bool', false],
    ['v27JsonSchema', 'json_schema_text', 'str', ''],
    ['v27KbWatchEnabled', 'kb_watch_enabled', 'bool', true],
    ['v27KbResumeStart', 'kb_resume_on_start', 'bool', true],
    ['v27LongCollapse', 'long_conv_collapse', 'bool', true],
  ];

  function collectPlusSettings() {
    const s = settings();
    const out = {};
    for (const [id, key, kind, def] of PLUS_FIELDS) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (kind === 'bool') out[key] = !!el.checked;
      else if (kind === 'int') {
        const v = Number(el.value);
        out[key] = isFinite(v) ? Math.max(key === 'web_follow_pages' ? 0 : 1, Math.min(key === 'web_follow_pages' ? 3 : 60, Math.floor(v))) : def;
      } else if (kind === 'num') {
        const v = Number(el.value);
        out[key] = isFinite(v) ? Math.max(1, Math.min(168, v)) : def;
      } else out[key] = String(el.value || '').trim();
    }
    return out;
  }

  function wrapSettingsHooks() {
    if (window.__LAC_COLLECT_SETTINGS && !window.__LAC_COLLECT_SETTINGS.__v27wrapped) {
      const origCollect = window.__LAC_COLLECT_SETTINGS;
      const wrapped = function () {
        const base = origCollect.apply(this, arguments) || {};
        try { Object.assign(base, collectPlusSettings()); } catch (e) { /* ignore */ }
        return base;
      };
      wrapped.__v27wrapped = true;
      window.__LAC_COLLECT_SETTINGS = wrapped;
    }
    if (window.__LAC_ON_OPEN_SETTINGS && !window.__LAC_ON_OPEN_SETTINGS.__v27wrapped) {
      const origOpen = window.__LAC_ON_OPEN_SETTINGS;
      const wrapped = function () {
        const r = origOpen.apply(this, arguments);
        try { ensurePlusSettings(); fillPlusSettings(); } catch (e) { console.error(e); }
        return r;
      };
      wrapped.__v27wrapped = true;
      window.__LAC_ON_OPEN_SETTINGS = wrapped;
    }
    if (window.__LAC_AFTER_SETTINGS_SAVED && !window.__LAC_AFTER_SETTINGS_SAVED.__v27wrapped) {
      const origAfter = window.__LAC_AFTER_SETTINGS_SAVED;
      const wrapped = function () {
        const r = origAfter.apply(this, arguments);
        try {
          if ($('#settingsModal') && !$('#settingsModal').classList.contains('hidden')) {
            ensurePlusSettings();
            applyPlusLang();
          }
          try { loadCpuThreadsInfo(true); } catch (e2) { /* ignore */ }
        } catch (e) { /* ignore */ }
        return r;
      };
      wrapped.__v27wrapped = true;
      window.__LAC_AFTER_SETTINGS_SAVED = wrapped;
    }
  }

  function applyPlusLang() {
    if (!P.ready) return;
    const menu = $('#v27MoreMenu');
    if (menu) {
      const titles = $$('.v27-more-title', menu);
      const en = isEn();
      if (titles[0]) titles[0].textContent = en ? 'Model' : '模型';
      if (titles[1]) titles[1].textContent = en ? 'Input & Mode' : '输入与模式';
      if (titles[2]) titles[2].textContent = en ? 'Conversation & Search' : '对话与搜索';
      const note = $('.v27-menu-note', menu);
      if (note) note.textContent = en ? 'Header keeps only KB / CPU-only / Web / Monitor. Everything else lives here.' : '顶部只保留：知识库 / 纯 CPU / 联网 / 性能。其余控件都收在这里。';
      const find = $('#btnConvFind', menu); if (find) find.textContent = en ? 'Search in chat' : '对话内搜索';
      const tpl = $('#btnPromptLib', menu); if (tpl) tpl.textContent = en ? 'Templates' : '模板';
      const sk = $('#btnSkills', menu); if (sk) sk.textContent = en ? 'Skills' : '技能';
      const more = $('#v27MoreBtn'); if (more) more.title = en ? 'More: model / think / work / templates / skills / topics / branches / assistants / in-chat search' : '更多功能：模型选择 / 思考 / 工作 / 模板 / 技能 / 话题 / 分支 / 助手 / 对话内搜索';
    }
    // 设置分区语言切换：下一次打开设置时重建（ext 的 applyLanguage 也会处理其自己的文本）
  }

  async function fillPlusSettings() {
    const s = settings();
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = (v === undefined || v === null) ? '' : v; };
    const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };
    for (const [id, key, kind, def] of PLUS_FIELDS) {
      const v = s[key] === undefined || s[key] === null ? def : s[key];
      if (kind === 'bool') setChk(id, v); else setVal(id, v);
    }
    // 快捷键
    setVal('v27ScPalette', (P.shortcuts && P.shortcuts.palette) || 'Ctrl+Shift+P');
    setVal('v27ScSearch', (P.shortcuts && P.shortcuts.search_all) || 'Ctrl+Shift+F');
    setVal('v27ScNew', (P.shortcuts && P.shortcuts.new_chat) || 'Ctrl+Shift+N');
    setVal('v27ScCpu', (P.shortcuts && P.shortcuts.toggle_cpu) || '');
    // 上次自动调优结果
    const tune = $('#v27TuneBox');
    if (tune && !tune.textContent && s.auto_tune_last) {
      try { tune.textContent = renderTuneText({ ok: true, profile: s.auto_tune_last.profile, recommended: s.auto_tune_last.recommended, applied: false, reasons: ['上次自动调优：' + fmtTime(s.auto_tune_last.at)] }); } catch (e) { /* ignore */ }
    }
    // 异步加载动态列表
    refreshStorageUI();
    refreshSkillVars();
    refreshChains();
    refreshRepos();
    refreshPlugins();
    fillKbSelect();
    // KB 评测区
    const kbBox = $('#v27KbBox');
    if (kbBox) kbBox.textContent = '';
    setVal('v27KbCaseQuery', '');
    setVal('v27KbCaseExpect', '');
    setVal('v27KbCaseFile', '');
    const msg = $('#v27SkillMsg'); if (msg) msg.textContent = '';
  }

  /* ---------- 设置动作：自动调优 / 存储 / 自检 / 更新 ---------- */
  function renderTuneText(r) {
    const p = r.profile || {};
    const rec = r.recommended || {};
    const lines = [];
    lines.push(`CPU: ${p.cpu_name || '?'} · ${p.cpu_physical || '?'} 核 / ${p.cpu_threads || '?'} 线程 · 内存 ${((p.ram_total_mb || 0) / 1024).toFixed(1)} GB`);
    lines.push(p.has_nvidia ? `GPU: ${p.gpu_name || 'NVIDIA'} · 显存 ${((p.vram_total_mb || 0) / 1024).toFixed(1)} GB（可用 ${p.vram_free_mb || '?'} MB）` : 'GPU: 未检测到可用的 NVIDIA 显卡');
    lines.push('');
    lines.push('推荐配置：');
    lines.push(`  · 纯 CPU 推理：${rec.cpu_only ? '是' : '否'}`);
    lines.push(`  · 上下文窗口：${rec.model_context_default || '?'} tokens`);
    lines.push(`  · 模型闲置释放：${rec.model_keep_alive || '?'}`);
    lines.push(`  · 推荐对话模型：${rec.chat_model || '（保持当前）'}`);
    lines.push(`  · CPU 线程：${rec.cpu_threads || '自动'}`);
    if (r.reasons && r.reasons.length) { lines.push(''); lines.push('依据：'); r.reasons.forEach(x => lines.push('  · ' + x)); }
    if (r.applied) {
      const ch = r.changes && Object.keys(r.changes).length;
      lines.push(''); lines.push(ch ? `已应用 ${ch} 项改动，界面即将刷新…` : '当前配置已是最优，无需改动。');
    }
    return lines.join('\n');
  }

  async function actTune(apply) {
    const box = $('#v27TuneBox');
    if (box) box.textContent = apply ? '正在检测硬件并应用推荐配置…' : '正在检测硬件与已安装模型…';
    const r = await call('auto_tune_v27', !!apply);
    if (!r || !r.ok) { if (box) box.textContent = '检测失败：' + ((r && r.error) || '未知错误'); toast('自动调优失败'); return; }
    if (box) box.textContent = renderTuneText(r);
    if (apply) {
      const s = settings();
      if (r.recommended) Object.assign(s, r.recommended);
      toast('已应用推荐配置，界面即将刷新', 2000);
      setTimeout(() => { try { location.reload(); } catch (e) { /* ignore */ } }, 900);
    } else {
      toast('硬件检测完成');
    }
  }

  async function refreshStorageUI() {
    const box = $('#v27StorageBox');
    const list = $('#v27BackupList');
    if (!box) return;
    const st = await call('storage_status');
    let txt = '';
    if (st && st.ok) {
      txt += `数据库：${st.db_path || ''}\n大小：${fmtSize(st.size)} · 对话 ${st.conversations || 0} / 消息 ${st.messages || 0} · 全文索引 ${st.fts ? 'FTS5' : 'LIKE 回退'}\n最近自动备份：${st.last_backup_at ? fmtTime(st.last_backup_at) : '暂无'}`;
    } else txt = '读取存储状态失败：' + ((st && st.error) || '');
    box.textContent = txt;
    if (!list) return;
    const lb = await call('list_backups_v27');
    const backups = (lb && lb.backups) || [];
    if (!backups.length) { list.innerHTML = `<div class="v27-note">${esc(T('还没有备份文件。点「立即自动备份」可创建第一份。', 'No backups yet.'))}</div>`; return; }
    list.innerHTML = backups.slice(0, 20).map(b =>
      `<div class="v27-row"><span class="v27-tag ${b.kind === 'auto' ? 'ok' : ''}">${esc(b.kind || '')}</span>` +
      `<span class="v27-grow" title="${esc(b.path)}">${esc(b.name)}</span><span>${esc(fmtSize(b.size))}</span><span>${esc(fmtTime(b.time))}</span>` +
      `<button type="button" class="btn-ghost small" data-v27-restore="${esc(b.path)}">${esc(T('恢复', 'Restore'))}</button></div>`
    ).join('');
  }

  async function actSelfCheck() {
    const box = $('#v27SelfCheckBox');
    if (box) box.textContent = '正在运行自检（包含 Ollama 连接检查）…';
    const r = await call('self_check_v27', true);
    if (!box) return;
    if (!r || !r.items) { box.textContent = '自检失败：' + ((r && r.error) || '未知错误'); return; }
    const icon = st => st === 'ok' ? '✓' : (st === 'warn' ? '!' : '✕');
    const cls = st => st === 'ok' ? 'ok' : (st === 'warn' ? 'warn' : 'bad');
    let html = `<div style="margin-bottom:6px"><b>LAC ${esc(r.version || '')}</b> · 错误 ${r.errors || 0} · 警告 ${r.warnings || 0} · ${esc(fmtTime(r.checked_at))}</div>`;
    html += (r.items || []).map(it =>
      `<div class="v27-row"><span class="v27-tag ${cls(it.status)}">${icon(it.status)} ${esc(it.status)}</span>` +
      `<span class="v27-grow"><b>${esc(it.name)}</b> · ${esc(it.detail || '')}${it.hint ? `<div class="v27-note" style="margin:2px 0">${esc(it.hint)}</div>` : ''}</span></div>`
    ).join('');
    box.innerHTML = html;
  }

  async function actUpdateStatus() {
    const box = $('#v27SelfCheckBox');
    if (box) box.textContent = '正在读取更新状态…';
    const r = await call('update_status_v27');
    if (!box) return;
    if (!r || r.ok === false) { box.textContent = '读取失败：' + ((r && r.error) || ''); return; }
    if (box) box.textContent = JSON.stringify(r, null, 2).slice(0, 4000);
  }

  async function actCrashView() {
    const box = $('#v27CrashBox');
    if (box) box.textContent = '正在读取崩溃现场…';
    const r = await call('get_crash_context');
    if (!box) return;
    if (!r || !r.ok) { box.textContent = '读取失败：' + ((r && r.error) || ''); return; }
    const c = r.crash;
    if (!c) { box.textContent = '最近没有崩溃记录。\n日志文件：' + (r.log_path || '') + '\n\n最近日志：\n' + ((r.log_tail || '').slice(-1200)); return; }
    const txt = `时间：${fmtTime(c.time)}\n来源：${c.source || ''}\n版本：${c.version || ''}\n异常：${c.exception || ''}: ${c.message || ''}\n\n${(c.traceback || '').slice(0, 2500)}`;
    box.textContent = txt;
  }

  async function actExportDiag() {
    toast('正在生成诊断包…');
    const r = await call('export_diagnostics_v27');
    if (r && r.ok) {
      toast('诊断包已导出：' + r.path, 5000);
      const box = $('#v27SelfCheckBox');
      if (box) box.textContent = '诊断包已导出：' + r.path + '（' + fmtSize(r.size) + '）';
    } else toast('导出诊断包失败：' + ((r && r.error) || ''));
  }

  /* ---------- 设置动作：搜索 / API ---------- */
  async function actSearchTest() {
    const box = $('#v27SearchTestBox');
    if (box) box.textContent = '正在测试自定义搜索 API（最多约 15 秒）…';
    const url = ($('#v27CustomSearchUrl') || {}).value || '';
    const key = ($('#v27CustomSearchKey') || {}).value || '';
    const r = await call('test_custom_search', url.trim(), key.trim());
    if (!box) return;
    if (r && r.ok) {
      const items = (r.results || r.items || r.data || []).slice(0, 5);
      box.textContent = '连接成功' + (r.note ? '：' + r.note : '') + '\n' + items.map((x, i) => `[${i + 1}] ${x.title || ''}\n${x.url || ''}\n${(x.snippet || '').slice(0, 120)}`).join('\n');
      if (!items.length) box.textContent += '\n' + JSON.stringify(r).slice(0, 1000);
    } else box.textContent = '测试失败：' + ((r && r.error) || '未知错误');
  }

  async function actOllamaTest() {
    const box = $('#v27ApiTestBox');
    if (box) box.textContent = '正在测试当前 Ollama 地址…';
    const r = await call('test_ollama_connection', settings().ollama_url || '', '');
    if (!box) return;
    box.textContent = r && r.ok ? `连接成功 · 延迟 ${r.latency_ms != null ? r.latency_ms + ' ms' : '?'} · 模型 ${r.model_count != null ? r.model_count : (r.models ? r.models.length : '?')} 个 · 版本 ${r.version || '?'}` : '连接失败：' + ((r && r.error) || '未知错误');
  }

  async function actApiCompatTest() {
    const box = $('#v27ApiTestBox');
    if (box) box.textContent = '正在测试 API 兼容能力…';
    const r = await call('test_api_compat_v27');
    if (!box) return;
    box.textContent = JSON.stringify(r, null, 2).slice(0, 4000);
  }

  /* ---------- 设置动作：技能 / 仓库 / 链 / 变量 / 插件 ---------- */
  function skillMsg(text) { const el = $('#v27SkillMsg'); if (el) el.textContent = text || ''; }

  async function refreshSkillVars() {
    const ta = $('#v27SkillVars');
    if (!ta) return;
    const r = await call('skill_vars_get');
    const vals = (r && r.values) || {};
    ta.value = Object.keys(vals).map(k => `${k}=${vals[k]}`).join('\n');
  }
  async function refreshChains() {
    const box = $('#v27ChainList');
    if (!box) return;
    const r = await call('skill_chain_list');
    const chains = (r && r.chains) || [];
    if (!chains.length) { box.innerHTML = `<div class="v27-note">${esc(T('还没有链式技能。', 'No chains yet.'))}</div>`; return; }
    box.innerHTML = chains.map(c =>
      `<div class="v27-row"><span class="v27-grow"><b>${esc(c.name || c.id)}</b> · ${esc((c.steps || []).join(' + '))}</span>` +
      `<button type="button" class="btn-ghost small" data-v27-chain-del="${esc(c.id)}">${esc(T('删除', 'Delete'))}</button></div>`
    ).join('');
  }
  async function refreshRepos(force) {
    const box = $('#v27RepoList');
    if (!box) return;
    if (!force && P.repoCache.length) { renderRepos(P.repoCache); }
    else box.innerHTML = `<div class="v27-note">${esc(T('正在读取技能仓库索引…', 'Loading repositories…'))}</div>`;
    const r = await call('skill_repo_list', !!force);
    P.repoCache = (r && r.items) || [];
    renderRepos(P.repoCache, r && r.error);
  }
  function renderRepos(items, err) {
    const box = $('#v27RepoList');
    if (!box) return;
    if (!items.length) { box.innerHTML = `<div class="v27-note">${esc(err ? T('读取失败：', 'Load failed: ') + err : T('没有可用仓库', 'No repositories'))}</div>`; return; }
    box.innerHTML = items.map(it =>
      `<div class="v27-row"><span class="v27-grow"><b>${esc(it.name || it.id)}</b> · ${esc(it.description || '')}<br><small class="v27-note">${esc(it.url || '')}</small></span>` +
      (it.source === 'custom' ? `<button type="button" class="btn-ghost small" data-v27-repo-del="${esc(it.id)}">${esc(T('移除', 'Remove'))}</button>` : '') +
      `<button type="button" class="btn-primary small" data-v27-repo-install="${esc(it.id)}">${esc(it.installed ? T('更新 / 重装', 'Update') : T('预览并安装', 'Preview & install'))}</button></div>`
    ).join('');
  }
  async function refreshPlugins() {
    const box = $('#v27PluginList');
    if (!box) return;
    const r = await call('plugin_list');
    const plugins = (r && r.plugins) || [];
    if (!plugins.length) { box.innerHTML = `<div class="v27-note">${esc(T('还没有插件。', 'No plugins yet.'))}</div>`; return; }
    P.pluginDraft = plugins;
    box.innerHTML = plugins.map(p =>
      `<div class="v27-row"><span class="v27-grow"><b>${esc(p.name || p.id)}</b> <span class="v27-tag ${p.enabled ? 'ok' : ''}">${p.enabled ? 'on' : 'off'}</span> · ${esc((p.tools || []).map(t => t.name).join(', '))}<br><small class="v27-note">${esc(p.base_url || '')}</small></span>` +
      `<button type="button" class="btn-ghost small" data-v27-plugin-edit="${esc(p.id)}">${esc(T('编辑', 'Edit'))}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-plugin-toggle="${esc(p.id)}">${esc(p.enabled ? T('停用', 'Disable') : T('启用', 'Enable'))}</button>` +
      `<button type="button" class="btn-ghost small" data-v27-plugin-del="${esc(p.id)}">${esc(T('删除', 'Delete'))}</button></div>`
    ).join('');
  }

  async function previewSkillLocal() {
    skillMsg('正在打开文件夹选择框…');
    const r = await call('preview_skill_folder');
    if (r && r.canceled) { skillMsg(''); return; }
    if (!r || !r.ok) { skillMsg('预览失败：' + ((r && r.error) || '未知错误')); toast('预览技能失败'); return; }
    P.preview = { source: 'local', path: r.path, token: r.token || '', candidates: r.candidates || [] };
    renderPreviewModal(r);
  }
  async function previewSkillGithub() {
    const url = (($('#v27SkillGhUrl') || {}).value || '').trim();
    if (!url) { toast('请先填写 GitHub 仓库地址'); const inp = $('#v27SkillGhUrl'); if (inp) inp.focus(); return; }
    skillMsg('正在下载仓库并扫描技能（最多约 90 秒）…');
    const r = await call('preview_skill_github', url);
    if (!r || !r.ok) { skillMsg('预览失败：' + ((r && r.error) || '未知错误')); toast('预览技能仓库失败'); return; }
    P.preview = { source: 'github', token: r.token, url, candidates: r.candidates || [] };
    skillMsg(r.summary || '');
    renderPreviewModal(r);
  }

  function renderPreviewModal(r) {
    const cands = r.candidates || [];
    const riskCls = risk => risk === 'high' ? 'bad' : (risk === 'medium' ? 'warn' : 'ok');
    const riskLabel = risk => risk === 'high' ? T('高风险', 'High risk') : (risk === 'medium' ? T('中风险', 'Medium') : T('低风险', 'Safe'));
    let html = `<div class="v27-note">${esc(r.summary || '')}${r.repo ? ' · ' + esc(r.repo) : ''}${r.path ? ' · ' + esc(r.path) : ''}</div>`;
    html += cands.map((c, i) => {
      const key = c.rel || c.dir_name || c.id || String(i);
      const issues = c.issues || [];
      return `<div class="v27-cand" data-cand-idx="${i}">` +
        `<div class="v27-cand-head"><input type="checkbox" class="v27-cand-chk" value="${esc(key)}" ${c.risk === 'high' ? '' : 'checked'}>` +
        `<span class="v27-cand-name">${esc(c.name || c.dir_name || key)}</span>` +
        `<span class="v27-tag">${esc(c.version || '1.0.0')}</span>` +
        `<span class="v27-tag ${riskCls(c.risk)}">${esc(riskLabel(c.risk))}</span>` +
        (c.chars ? `<span class="v27-tag">${c.chars} ${esc(T('字', 'chars'))}</span>` : '') + `</div>` +
        `<div class="v27-cand-desc">${esc(c.description || '')}</div>` +
        `<div class="v27-note">${esc(T('权限：', 'Permissions: '))}${esc((c.permissions || []).join(', '))}${c.author ? ' · ' + esc(c.author) : ''}${c.path ? ' · ' + esc(c.path) : ''}</div>` +
        (issues.length ? `<ul class="v27-cand-issues">${issues.map(x => `<li>${esc(x.label || x.rule || JSON.stringify(x))}</li>`).join('')}</ul>` : '') +
        `</div>`;
    }).join('');
    const foot = `<label class="v27-inline" style="margin-right:auto"><input type="checkbox" id="v27AllowRisk"> ${esc(T('允许安装高风险技能（我已确认来源可信）', 'Allow high-risk skills'))}</label>` +
      `<button type="button" class="btn-ghost small" data-v27-close>${esc(T('取消', 'Cancel'))}</button>` +
      `<button type="button" class="btn-primary small" id="v27PreviewInstallBtn">${esc(T('安装所选技能', 'Install selected'))}</button>`;
    openV27Modal({
      title: T('技能预览与安全扫描', 'Skill preview & safety scan'),
      body: html,
      foot,
      onMount() {
        const btn = $('#v27PreviewInstallBtn');
        if (!btn) return;
        btn.addEventListener('click', async () => {
          const selected = $$('.v27-cand-chk:checked').map(x => x.value);
          if (!selected.length) { toast('请至少勾选一个技能'); return; }
          const allowRisk = !!($('#v27AllowRisk') || {}).checked;
          if (allowRisk && !confirm('确定允许安装高风险技能吗？这些技能可能包含执行脚本、读取文件或外发数据等行为。')) return;
          const pv = P.preview || {};
          btn.disabled = true; btn.textContent = '正在安装…';
          let res;
          if (pv.source === 'local') res = await call('preview_skill_local_install', pv.path, selected, allowRisk);
          else res = await call('preview_skill_install', pv.token, selected, allowRisk);
          btn.disabled = false; btn.textContent = T('安装所选技能', 'Install selected');
          if (res && res.ok) {
            toast(res.message || `已安装 ${(res.installed || []).length} 个技能`);
            closeV27Modal();
            skillMsg((res.message || '安装完成') + (res.installed && res.installed.length ? '：' + res.installed.join(', ') : ''));
            try { if (L() && L().refreshSkills) L().refreshSkills(); } catch (e) { /* ignore */ }
          } else {
            const err = (res && res.error) || '安装失败';
            skillMsg(err);
            alert(err);
          }
        });
      }
    });
  }

  /* ---------- 设置动作：知识库 ---------- */
  function fillKbSelect() {
    const sel = $('#v27KbSelect');
    if (!sel) return;
    const kbs = Array.isArray(settings().knowledge_bases) ? settings().knowledge_bases : [];
    const prev = sel.value;
    if (!kbs.length) {
      sel.innerHTML = `<option value="">${esc(T('（还没有知识库）', '(no knowledge base)'))}</option>`;
      const box = $('#v27KbCaseList'); if (box) box.innerHTML = '';
      return;
    }
    sel.innerHTML = kbs.map(k => `<option value="${esc(k.id)}">${esc(k.name || k.id)} · ${esc(k.status || '')}${k.watch ? ' · 监听中' : ''}</option>`).join('');
    if (prev && kbs.some(k => k.id === prev)) sel.value = prev;
    loadKbCases();
  }
  async function loadKbCases() {
    const sel = $('#v27KbSelect');
    const list = $('#v27KbCaseList');
    if (!sel || !list) return;
    const kid = sel.value;
    if (!kid) { list.innerHTML = ''; return; }
    const r = await call('kb_eval_list', kid);
    P.kbCases = (r && r.cases) || [];
    if (!P.kbCases.length) { list.innerHTML = `<div class="v27-note">${esc(T('还没有评测用例。添加 3~10 条有代表性的问题即可评估检索质量。', 'No eval cases yet.'))}</div>`; return; }
    list.innerHTML = P.kbCases.map(c =>
      `<div class="v27-row"><span class="v27-grow"><b>${esc(c.query)}</b>${(c.expect || []).length ? ' → ' + esc((c.expect || []).join(' / ')) : ''}${c.file ? ' @ ' + esc(c.file) : ''}</span>` +
      `<button type="button" class="btn-ghost small" data-v27-kbcase-del="${esc(c.id)}">${esc(T('删除', 'Delete'))}</button></div>`
    ).join('');
  }
  async function actKb(action) {
    const box = $('#v27KbBox');
    const sel = $('#v27KbSelect');
    const kid = sel ? sel.value : '';
    if (!kid) { if (box) box.textContent = '请先选择知识库'; return; }
    if (action === 'status') {
      if (box) box.textContent = '正在读取断点状态…';
      const p = await call('kb_partial_status', kid);
      if (box) box.textContent = p && p.has_partial ? `发现未完成断点：已处理 ${p.files_done} 个文件 / ${p.chunks} 个文本块 · 保存于 ${fmtTime(p.saved_at)}` : '没有未完成的索引断点（已完成或不支持断点）';
      return;
    }
    if (action === 'resume') {
      const r = await call('resume_knowledge_base', kid);
      toast(r && r.ok ? (r.message || '已继续生成') : ('继续生成失败：' + ((r && r.error) || '')));
      if (box) box.textContent = (r && (r.message || r.error)) || '';
      return;
    }
    if (action === 'watch-on' || action === 'watch-off') {
      const r = await call('kb_toggle_watch', kid, action === 'watch-on');
      toast(r && r.ok ? (action === 'watch-on' ? '已开启文件夹监听（全局监听开关需打开）' : '已关闭文件夹监听') : ('操作失败：' + ((r && r.error) || '')));
      fillKbSelect();
      return;
    }
    if (action === 'watch-scan') {
      const r = await call('kb_watch_scan_once');
      if (box) box.textContent = r && r.ok ? `已扫描 ${r.checked} 个监听知识库，触发更新 ${((r.triggered || []).length)} 个` : ('扫描失败：' + ((r && r.error) || ''));
      return;
    }
    if (action === 'eval-add') {
      const q = (($('#v27KbCaseQuery') || {}).value || '').trim();
      const exp = (($('#v27KbCaseExpect') || {}).value || '').trim();
      const file = (($('#v27KbCaseFile') || {}).value || '').trim();
      if (!q) { toast('请填写评测问题'); return; }
      const r = await call('kb_eval_add', kid, q, exp, file);
      if (r && r.ok) {
        toast('已添加评测用例');
        $('#v27KbCaseQuery').value = ''; $('#v27KbCaseExpect').value = ''; $('#v27KbCaseFile').value = '';
        loadKbCases();
      } else toast('添加失败：' + ((r && r.error) || ''));
      return;
    }
    if (action === 'eval-run') {
      if (box) box.textContent = '正在运行评测（会逐条检索知识库，可能需要几十秒）…';
      const r = await call('kb_eval_run', kid, 5);
      if (!box) return;
      if (!r || !r.ok) { box.textContent = '评测失败：' + ((r && r.error) || ''); return; }
      if (!r.total) { box.textContent = r.message || '还没有评测用例'; return; }
      let txt = `用例 ${r.total} 条 · hit@1 ${(Number(r.hit1_rate != null ? r.hit1_rate : r.hit_at_1) * 100 || 0).toFixed(1)}% · hit@3 ${(Number(r.hit3_rate != null ? r.hit3_rate : r.hit_at_3) * 100 || 0).toFixed(1)}% · MRR ${Number(r.mrr || 0).toFixed(3)}\n`;
      (r.rows || []).forEach(row => { txt += `\n[${row.hit ? (row.rank ? '#' + row.rank : '命中') : '未命中'}] ${row.query}\n  top: ${(row.top || []).map(t => t.source || t.file || '').slice(0, 3).join(' | ')}`; });
      box.textContent = txt;
    }
  }

  /* ---------- 设置动作：快捷键 ---------- */
  async function actSaveShortcuts() {
    const payload = {
      palette: (($('#v27ScPalette') || {}).value || '').trim(),
      search_all: (($('#v27ScSearch') || {}).value || '').trim(),
      new_chat: (($('#v27ScNew') || {}).value || '').trim(),
      toggle_cpu: (($('#v27ScCpu') || {}).value || '').trim(),
    };
    const r = await call('set_shortcuts_v27', payload);
    const box = $('#v27MiscBox');
    if (r && r.ok) {
      P.shortcuts = Object.assign({}, P.shortcuts, payload);
      if (box) box.textContent = '快捷键已保存：\n' + Object.entries(payload).map(([k, v]) => `  ${k}: ${v || '（未绑定）'}`).join('\n');
      toast('快捷键已保存');
    } else { if (box) box.textContent = '保存失败：' + ((r && r.error) || ''); toast('保存快捷键失败'); }
  }

  /* ====================================================================== *
   * 统一动作分发
   * ====================================================================== */
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-v27-act]');
    if (el) {
      e.preventDefault();
      const act = el.getAttribute('data-v27-act');
      try {
        if (act === 'tune-detect') return actTune(false);
        if (act === 'tune-apply') return actTune(true);
        if (act === 'backup-now') {
          const r = await call('auto_backup_now');
          toast(r && r.ok ? '备份完成：' + (r.name || '') : '备份失败：' + ((r && r.error) || ''));
          return refreshStorageUI();
        }
        if (act === 'storage-refresh') return refreshStorageUI();
        if (act === 'restore-latest') {
          if (!confirm('确定恢复最近一次自动备份吗？当前数据会先自动备份，然后回滚到该备份。')) return;
          const r = await call('restore_latest_auto_backup_v27');
          if (r && r.ok) { toast('已恢复备份，界面即将刷新', 2500); setTimeout(() => { try { location.reload(); } catch (err) { /* ignore */ } }, 900); }
          else toast('恢复失败：' + ((r && r.error) || ''));
          return;
        }
        if (act === 'selfcheck') return actSelfCheck();
        if (act === 'diag-export') return actExportDiag();
        if (act === 'crash-view') return actCrashView();
        if (act === 'update-status') return actUpdateStatus();
        if (act === 'rollback') {
          if (!confirm('确定把程序回滚到更新前的版本吗？程序会自动退出并重启。')) return;
          const r = await call('rollback_update_v27');
          toast(r && r.ok ? '正在回滚并重启…' : '回滚失败：' + ((r && r.error) || ''));
          return;
        }
        if (act === 'search-test') return actSearchTest();
        if (act === 'search-cache-clear') {
          const r = await call('clear_web_cache');
          toast(r && r.ok ? '已清空联网搜索缓存' : '清空失败：' + ((r && r.error) || ''));
          return;
        }
        if (act === 'ollama-test') return actOllamaTest();
        if (act === 'api-compat-test') return actApiCompatTest();
        if (act === 'skill-preview-local') return previewSkillLocal();
        if (act === 'skill-preview-github') return previewSkillGithub();
        if (act === 'skill-check-updates') {
          skillMsg('正在检查技能更新（比对仓库版本）…');
          const r = await call('skill_check_updates');
          if (r && r.ok) {
            const ups = r.updates || r.items || [];
            skillMsg(ups.length ? '发现可用更新：\n' + ups.map(x => `  · ${x.name || x.id}: ${x.installed_version || '?'} → ${x.latest_version || x.version || '?'}`).join('\n') : '所有技能都是最新版本（或无法从仓库确认版本）。');
          } else skillMsg('检查更新失败：' + ((r && r.error) || ''));
          return;
        }
        if (act === 'repo-add') {
          const inp = $('#v27SkillGhUrl');
          const url = inp ? inp.value.trim() : '';
          if (!url) { toast('请填写 GitHub 仓库地址'); return; }
          const r = await call('skill_repo_add', url);
          if (r && r.ok) { toast(r.duplicate ? '仓库已在列表中' : '已添加技能仓库'); if (inp) inp.value = ''; P.repoCache = r.items || []; renderRepos(P.repoCache); }
          else toast('添加失败：' + ((r && r.error) || ''));
          return;
        }
        if (act === 'chain-save') {
          const name = (($('#v27ChainName') || {}).value || '').trim();
          const steps = (($('#v27ChainSteps') || {}).value || '').trim();
          const sep = (($('#v27ChainSep') || {}).value || '').trim();
          const r = await call('skill_chain_save', { name, steps, separator: sep });
          if (r && r.ok) { toast('链式技能已保存'); $('#v27ChainName').value = ''; $('#v27ChainSteps').value = ''; $('#v27ChainSep').value = ''; refreshChains(); }
          else toast('保存失败：' + ((r && r.error) || ''));
          return;
        }
        if (act === 'vars-save') {
          const txt = (($('#v27SkillVars') || {}).value || '');
          const vals = {};
          txt.split(/\r?\n/).forEach(line => {
            const i = line.indexOf('=');
            if (i <= 0) return;
            const k = line.slice(0, i).trim(), v = line.slice(i + 1).trim();
            if (k) vals[k] = v;
          });
          const cur = await call('skill_vars_get');
          const old = (cur && cur.values) || {};
          // 删除已不存在的旧变量
          Object.keys(old).forEach(k => { if (!(k in vals)) vals[k] = null; });
          const r = await call('skill_vars_set', vals);
          toast(r && r.ok ? '技能变量已保存' : '保存失败：' + ((r && r.error) || ''));
          return;
        }
        if (act === 'plugin-new') {
          const r = await call('plugin_sample');
          const ta = $('#v27PluginJson'); if (ta) ta.value = JSON.stringify((r && (r.plugin || r.sample || r)) || {}, null, 2);
          skillMsg('已生成示例插件 JSON，修改后点「保存插件 JSON」。');
          return;
        }
        if (act === 'plugin-save') {
          const ta = $('#v27PluginJson');
          let j;
          try { j = JSON.parse((ta && ta.value) || ''); } catch (err) { alert('插件 JSON 格式错误：' + err); return; }
          const r = await call('plugin_save', j);
          if (r && r.ok) { toast('插件已保存并同步到工作模式工具列表'); skillMsg(''); refreshPlugins(); }
          else { skillMsg('保存失败：' + ((r && r.error) || '')); toast('插件保存失败'); }
          return;
        }
        if (act === 'kb-eval-add') return actKb('eval-add');
        if (act === 'kb-eval-run') return actKb('eval-run');
        if (act === 'kb-status') return actKb('status');
        if (act === 'kb-resume') return actKb('resume');
        if (act === 'kb-watch-on') return actKb('watch-on');
        if (act === 'kb-watch-off') return actKb('watch-off');
        if (act === 'kb-watch-scan') return actKb('watch-scan');
        if (act === 'shortcuts-save') return actSaveShortcuts();
      } catch (err) {
        console.error('[LAC 2.7] action failed', act, err);
        toast('操作失败：' + err);
      }
      return;
    }
    // 备份行内恢复
    const rst = e.target.closest('[data-v27-restore]');
    if (rst) {
      const path = rst.getAttribute('data-v27-restore') || '';
      if (!path) return;
      if (!confirm('确定恢复这个备份吗？\n' + path + '\n\n当前数据会先自动备份，然后回滚到该备份。')) return;
      const r = await call('restore_backup_path_v27', path);
      if (r && r.ok) { toast('已恢复备份，界面即将刷新', 2500); setTimeout(() => { try { location.reload(); } catch (err) { /* ignore */ } }, 900); }
      else toast('恢复失败：' + ((r && r.error) || ''));
      return;
    }
    // 仓库安装 / 移除
    const ri = e.target.closest('[data-v27-repo-install]');
    if (ri) {
      const id = ri.getAttribute('data-v27-repo-install') || '';
      ri.disabled = true; const old = ri.textContent; ri.textContent = '正在下载扫描…';
      const r = await call('skill_repo_install', id, false);
      ri.disabled = false; ri.textContent = old;
      if (r && r.ok) {
        toast(r.message || '安装完成');
        skillMsg(r.message || '安装完成');
        refreshRepos(true);
        try { if (L() && L().refreshSkills) L().refreshSkills(); } catch (err) { /* ignore */ }
      } else if (r && r.blocked && r.blocked.length) {
        // 显示预览弹窗让用户决定是否允许高风险
        const pre = await call('skill_repo_list', true);
        const repo = (pre && pre.items || []).find(x => x.id === id);
        if (repo) { const pv = await call('preview_skill_github', repo.url); if (pv && pv.ok) { P.preview = { source: 'github', token: pv.token, url: repo.url, candidates: pv.candidates || [] }; renderPreviewModal(pv); return; } }
        toast('安装被安全扫描拦截：' + (r.error || ''));
      } else toast('安装失败：' + ((r && r.error) || ''));
      return;
    }
    const rd = e.target.closest('[data-v27-repo-del]');
    if (rd) {
      const id = rd.getAttribute('data-v27-repo-del') || '';
      if (!confirm('确定移除该自定义技能仓库吗？')) return;
      const r = await call('skill_repo_remove', id);
      P.repoCache = (r && r.items) || []; renderRepos(P.repoCache);
      return;
    }
    // 链删除
    const cd = e.target.closest('[data-v27-chain-del]');
    if (cd) {
      const id = cd.getAttribute('data-v27-chain-del') || '';
      if (!confirm('确定删除这条链式技能吗？')) return;
      await call('skill_chain_delete', id); refreshChains();
      return;
    }
    // 插件操作
    const pe = e.target.closest('[data-v27-plugin-edit]');
    if (pe) {
      const id = pe.getAttribute('data-v27-plugin-edit') || '';
      const p = (P.pluginDraft || []).find(x => x.id === id);
      if (p) {
        const copy = Object.assign({}, p); delete copy._path; delete copy.enabled;
        const ta = $('#v27PluginJson'); if (ta) ta.value = JSON.stringify(copy, null, 2);
        skillMsg('已载入插件「' + (p.name || p.id) + '」的 JSON，修改后点「保存插件 JSON」。');
      }
      return;
    }
    const pt = e.target.closest('[data-v27-plugin-toggle]');
    if (pt) {
      const id = pt.getAttribute('data-v27-plugin-toggle') || '';
      const p = (P.pluginDraft || []).find(x => x.id === id);
      await call('plugin_toggle', id, !(p && p.enabled));
      refreshPlugins();
      return;
    }
    const pd = e.target.closest('[data-v27-plugin-del]');
    if (pd) {
      const id = pd.getAttribute('data-v27-plugin-del') || '';
      if (!confirm('确定删除该插件吗？')) return;
      await call('plugin_delete', id); refreshPlugins();
      return;
    }
    // KB 用例删除
    const kd = e.target.closest('[data-v27-kbcase-del]');
    if (kd) {
      const sel = $('#v27KbSelect');
      const kid = sel ? sel.value : '';
      const cid = kd.getAttribute('data-v27-kbcase-del') || '';
      if (!kid || !cid) return;
      await call('kb_eval_delete', kid, cid);
      loadKbCases();
    }
  });

  document.addEventListener('change', e => {
    if (e.target && e.target.id === 'v27KbSelect') loadKbCases();
  });

  /* ====================================================================== *
   * 纯 CPU 模式：线程数选择与最优线程推荐（Intel 取性能核数，AMD 取物理核数）
   * ====================================================================== */
  function ensureCpuThreadsBox() {
    if ($('#v27CpuThreadsSec')) return;
    const grid = $('.monitor .mon-grid');
    if (!grid || !grid.parentNode) return;
    const sec = document.createElement('div');
    sec.id = 'v27CpuThreadsSec';
    sec.className = 'mon-sec v27-cpu-th-sec hidden';
    sec.innerHTML =
      `<div class="mon-sec-head"><span>${esc(T('CPU 线程数', 'CPU threads'))}</span><span class="mon-badge" id="v27CpuThreadsBadge">${esc(T('推荐 --', 'best --'))}</span></div>` +
      '<div class="v27-ct-row">' +
        `<select id="v27CpuThreadsSel" title="${esc(T('纯 CPU 推理使用的线程数', 'Threads used in CPU-only mode'))}"><option value="0">${esc(T('自动（Ollama 默认）', 'Auto (Ollama default)'))}</option></select>` +
        `<button type="button" class="mon-proc-refresh v27-ct-btn" id="v27CpuThreadsApply" title="${esc(T('应用所选线程数（模型会按新线程数重新加载）', 'Apply selected thread count (model reloads with it)'))}">${esc(T('应用', 'Apply'))}</button>` +
        `<button type="button" class="mon-proc-refresh v27-ct-btn" id="v27CpuThreadsRec" title="${esc(T('一键使用推荐的最优线程数', 'Use the recommended optimal thread count'))}">${esc(T('用推荐', 'Use best'))}</button>` +
      '</div>' +
      `<div class="mon-proc-hint" id="v27CpuThreadsHint">${esc(T('推荐值 = 性能核数量；AMD 为物理核心数', 'Recommended = performance cores; AMD = physical cores'))}</div>`;
    grid.parentNode.insertBefore(sec, grid.nextSibling);
  }

  function renderCpuThreadsBox(info) {
    ensureCpuThreadsBox();
    const sel = $('#v27CpuThreadsSel');
    const badge = $('#v27CpuThreadsBadge');
    const hint = $('#v27CpuThreadsHint');
    const recBtn = $('#v27CpuThreadsRec');
    if (!info || !info.ok) {
      if (badge) badge.textContent = '--';
      if (hint) hint.textContent = (info && info.error) || T('读取 CPU 拓扑失败', 'Failed to read CPU topology');
      return;
    }
    P.cpuTopo = info;
    const rec = Math.max(1, Number(info.recommended_threads) || 1);
    const maxT = Math.max(rec, Number(info.max_threads || info.logical_threads) || rec);
    const cur = Math.max(0, Math.min(maxT, Number(info.current_threads) || 0));
    if (badge) badge.textContent = T(`推荐 ${rec} 线程`, `best ${rec} threads`);
    if (sel) {
      const opts = [`<option value="0">${esc(T('自动（Ollama 默认）', 'Auto (Ollama default)'))}</option>`];
      for (let n = 1; n <= maxT; n++) {
        let label = `${n} ${T('线程', 'threads')}`;
        if (n === rec) label += T(' · 推荐', ' · best');
        else if (n === maxT) label += T(' · 全部', ' · all');
        opts.push(`<option value="${n}">${esc(label)}</option>`);
      }
      sel.innerHTML = opts.join('');
      sel.value = String(cur);
    }
    if (recBtn) {
      recBtn.textContent = T(`用推荐 ${rec}`, `Use ${rec}`);
      recBtn.title = info.recommendation_reason || '';
    }
    if (hint) {
      const curTxt = cur ? `${cur} ${T('线程', 'threads')}` : T('自动（Ollama 默认）', 'Auto (Ollama default)');
      const extra = (cur && cur === rec) ? T(' · 当前已是推荐值', ' · already optimal') : '';
      hint.textContent = `${T('当前', 'Now')}：${curTxt}${extra}。${info.recommendation_reason || ''}`;
      hint.title = hint.textContent;
    }
  }

  async function loadCpuThreadsInfo(force) {
    if (!force && P.cpuTopo) { renderCpuThreadsBox(P.cpuTopo); return P.cpuTopo; }
    if (P.cpuTopoLoading) return null;
    P.cpuTopoLoading = true;
    try {
      const r = await call('cpu_threads_info_v27');
      if (r && r.ok) { renderCpuThreadsBox(r); return r; }
      if (!P.cpuTopo) renderCpuThreadsBox(r || { ok: false });
      return r;
    } finally {
      P.cpuTopoLoading = false;
    }
  }

  function syncCpuThreadsBox() {
    const sec = $('#v27CpuThreadsSec');
    if (!sec) return;
    const procSec = $('#monMemProcSec');
    const on = procSec ? !procSec.classList.contains('hidden') : !!settings().cpu_only;
    sec.classList.toggle('hidden', !on);
    if (on) loadCpuThreadsInfo(false);
  }

  async function applyCpuThreads(n) {
    if (P.cpuThreadsApplying) return;
    P.cpuThreadsApplying = true;
    const applyBtn = $('#v27CpuThreadsApply');
    const recBtn = $('#v27CpuThreadsRec');
    if (applyBtn) applyBtn.disabled = true;
    if (recBtn) recBtn.disabled = true;
    try {
      const r = await call('set_cpu_threads_v27', Number(n) || 0);
      if (!r || !r.ok) { toast(T('设置 CPU 线程数失败：', 'Failed to set CPU threads: ') + ((r && r.error) || '')); return; }
      try { if (L() && L().S && L().S.settings) L().S.settings.cpu_threads = Number(r.current_threads) || 0; } catch (e) { /* ignore */ }
      renderCpuThreadsBox(r);
      const cur = Number(r.current_threads) || 0;
      if (!r.changed) {
        toast(cur ? T(`当前已是 ${cur} 线程`, `Already using ${cur} threads`) : T('当前已是自动线程', 'Already auto threads'), 2200);
      } else if (cur) {
        toast(T(`已设置纯 CPU 线程数为 ${cur}${r.reloading ? '，正在按新线程数重新加载模型' : ''}`, `CPU-only threads set to ${cur}${r.reloading ? '; reloading model' : ''}`), 3000);
      } else {
        toast(T(`已切回自动线程${r.reloading ? '，正在重新加载模型' : ''}`, `Restored auto threads${r.reloading ? '; reloading model' : ''}`), 3000);
      }
      try { if (L() && L().S && L().S.settings && !settings().cpu_only) return; } catch (e) { /* ignore */ }
    } finally {
      P.cpuThreadsApplying = false;
      if (applyBtn) applyBtn.disabled = false;
      if (recBtn) recBtn.disabled = false;
    }
  }

  function setupCpuThreadsBox() {
    ensureCpuThreadsBox();
    const sec = $('#v27CpuThreadsSec');
    if (!sec) return;
    if (!sec.dataset.v27Bound) {
      sec.dataset.v27Bound = '1';
      const applyBtn = $('#v27CpuThreadsApply');
      if (applyBtn) applyBtn.addEventListener('click', () => {
        const sel = $('#v27CpuThreadsSel');
        applyCpuThreads(sel ? Number(sel.value) : 0);
      });
      const recBtn = $('#v27CpuThreadsRec');
      if (recBtn) recBtn.addEventListener('click', async () => {
        let info = P.cpuTopo;
        if (!info) info = await loadCpuThreadsInfo(true);
        const rec = Number(info && info.recommended_threads) || 0;
        if (!rec) { toast(T('尚未读取到推荐线程数', 'Recommended thread count unavailable')); return; }
        const sel = $('#v27CpuThreadsSel');
        if (sel) sel.value = String(rec);
        applyCpuThreads(rec);
      });
      const sel = $('#v27CpuThreadsSel');
      if (sel) sel.addEventListener('change', () => {
        // 仅切换下拉不自动重载模型；用户点「应用」后生效
      });
    }
    const procSec = $('#monMemProcSec');
    if (procSec && window.MutationObserver && !sec.__v27Obs) {
      sec.__v27Obs = true;
      const mo = new MutationObserver(() => syncCpuThreadsBox());
      mo.observe(procSec, { attributes: true, attributeFilter: ['class'] });
    }
    syncCpuThreadsBox();
    loadCpuThreadsInfo(false);
  }

  /* ====================================================================== *
   * 初始化
   * ====================================================================== */
  function setupObservers() {
    const box = $('#msgList');
    if (box && window.MutationObserver) {
      let timer = null;
      const mo = new MutationObserver(() => {
        if (timer) return;
        timer = setTimeout(() => { timer = null; enhanceMessages(); }, 60);
      });
      mo.observe(box, { childList: true, subtree: false });
    }
    const title = $('#chatTitle');
    if (title && window.MutationObserver) {
      const mo2 = new MutationObserver(() => { setTimeout(enhanceMessages, 30); });
      mo2.observe(title, { childList: true, characterData: true, subtree: true });
    }
    const settingsModal = $('#settingsModal');
    if (settingsModal && window.MutationObserver) {
      const mo3 = new MutationObserver(() => {
        if (!settingsModal.classList.contains('hidden') && !$('#v27SettingsWrap')) {
          try { ensurePlusSettings(); fillPlusSettings(); } catch (e) { /* ignore */ }
        }
      });
      mo3.observe(settingsModal, { attributes: true, attributeFilter: ['class'] });
    }
  }

  async function initPlus() {
    if (P.ready) return;
    P.ready = true;
    setupMoreMenu();
    ensurePhaseBar();
    ensureV27Modal();
    wrapConvSettingsHooks();
    wrapSettingsHooks();
    wrapChatEvent();
    setupGlobalSearch();
    setupShortcuts();
    setupCpuThreadsBox();
    setupObservers();
    // 设置弹窗里如果 ext 尚未注入，则提前注入并保持包装
    try { ensurePlusSettings(); } catch (e) { /* ignore */ }
    await loadShortcuts();
    enhanceMessages();
    applyPlusLang();
    // 后台拉取版本能力（仅用于确认 2.7 接口可用）
    const caps = await call('get_capabilities_v27');
    if (!caps || !caps.ok) console.warn('[LAC 2.7] backend capabilities missing', caps);
  }

  function waitStart() {
    if (P.ready) return;
    if (window.__LAC && window.__LAC.S && window.__LAC.S.booted && window.pywebview && window.pywebview.api &&
        document.querySelector('#btnConvSettings') && document.querySelector('#extHeadTools') &&
        document.querySelector('#btnThink') && document.querySelector('#msgList')) {
      initPlus().catch(err => console.error('[LAC 2.7] init failed', err));
      return;
    }
    setTimeout(waitStart, 160);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', waitStart);
  else waitStart();
})();
