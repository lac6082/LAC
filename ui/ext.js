/* LAC 2.6 UI 扩展：技能中心 / 项目 / 归档 / 话题 / 分支 / 发送队列 / 手动压缩 / 设置扩展 / 富文本 / 外观 */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const L = () => window.__LAC;
  const api = () => window.pywebview.api;

  function esc(s) {
    if (L()) return L().esc(s);
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function uid(p) { return (p || 'e') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function toast(msg, ms) { try { if (L() && L().toast) L().toast(msg, ms || 2600); } catch (e) { /* ignore */ } }
  function fmtNum(n) { n = Number(n) || 0; return n >= 1000000 ? (n / 1000000).toFixed(2) + 'M' : (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n)); }
  function clone(o) { try { return JSON.parse(JSON.stringify(o)); } catch (e) { return Array.isArray(o) ? [] : {}; } }
  function fmtTime(ts) {
    try { const d = new Date(ts || Date.now()); return d.toLocaleString('zh-CN', { hour12: false }); } catch (e) { return ''; }
  }
  function hexToRgba(hex, a) {
    let h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h.split('').map(x => x + x).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return 'rgba(106,92,255,' + a + ')';
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  const ext = {
    ready: false, skills: [], skillSources: [], kbAdv: null, usage: null, sysInfo: null,
    copilotsDraft: [], memDraft: [], projectsDraft: [], editingCopilot: '', editingProj: '',
    editingSkillCopy: null, compactCtx: null, bgDataUrl: undefined, slashOpen: false,
    knownSkills: {},
  };

  /* ============================================================
   * 通用弹窗 / 加载
   * ============================================================ */
  function ensureExtModal() {
    if ($('#extModal')) return;
    const d = document.createElement('div');
    d.className = 'modal hidden ext-modal';
    d.id = 'extModal';
    d.innerHTML = '<div class="modal-card ext-card"><div class="modal-head"><h2 id="extModalTitle"></h2><button class="icon-btn" id="extModalClose" title="关闭">×</button></div>' +
      '<div class="modal-body" id="extModalBody"></div><div class="modal-foot" id="extModalFoot"></div></div>';
    document.body.appendChild(d);
    d.addEventListener('mousedown', e => { if (e.target === d) closeExtModal(); });
    $('#extModalClose').addEventListener('click', closeExtModal);
  }
  function openExtModal(title, bodyHtml, footHtml, opts) {
    ensureExtModal();
    $('#extModalTitle').textContent = title || '';
    const body = $('#extModalBody');
    body.innerHTML = bodyHtml || '';
    body.scrollTop = 0;
    $('#extModalFoot').innerHTML = footHtml || '<button type="button" class="btn-primary" data-ext-act="ext-close">关闭</button>';
    const m = $('#extModal');
    m.classList.remove('hidden');
    m.classList.toggle('ext-card-wide', !!(opts && opts.wide));
  }
  function closeExtModal() { const m = $('#extModal'); if (m) m.classList.add('hidden'); }

  window.__updateEvent = function (ev) {
    if (!ev) return;
    const st = $('#extUpdateStatus');
    if (ev.type === 'progress') {
      if (st) st.textContent = '正在下载更新安装包… ' + (ev.percent || 0) + '%（' + fmtNum(ev.done || 0) + ' / ' + fmtNum(ev.total || 0) + '）';
    } else if (ev.type === 'installing') {
      if (st) st.textContent = '下载完成，正在启动安装程序（静默安装，安装完成后可重新打开 LAC）…';
    }
  };

  /* ============================================================
   * 侧边栏扩展：项目筛选 / 归档
   * ============================================================ */
  function setupSidebar() {
    const convList = $('#convList');
    if (!convList || $('#extProjectFilter')) return;
    const bar = document.createElement('div');
    bar.className = 'ext-side-tools';
    bar.innerHTML = '<select id="extProjectFilter" title="按项目筛选对话"><option value="">全部项目</option><option value="__none">未归项目</option></select>' +
      '<button type="button" id="extBtnArchiveView" class="ext-mini-icon" title="查看归档对话">🗄 归档</button>' +
      '<button type="button" id="extBtnManageProj" class="ext-mini-icon" title="管理项目">⚙ 项目</button>';
    const wrap = $('.conv-search-wrap');
    if (wrap && wrap.parentNode) wrap.parentNode.insertBefore(bar, wrap.nextSibling);
    else convList.parentNode.insertBefore(bar, convList);
    $('#extProjectFilter').addEventListener('change', e => {
      L().S.projectFilter = e.target.value || '';
      L().renderSidebar();
    });
    $('#extBtnArchiveView').addEventListener('click', () => {
      L().S.convArchiveView = !L().S.convArchiveView;
      $('#extBtnArchiveView').classList.toggle('on', !!L().S.convArchiveView);
      $('#extBtnArchiveView').textContent = L().S.convArchiveView ? '↩ 返回' : '🗄 归档';
      L().renderSidebar();
    });
    $('#extBtnManageProj').addEventListener('click', openProjectManager);
    refreshProjectFilterOptions();
  }
  function refreshProjectFilterOptions() {
    const sel = $('#extProjectFilter');
    if (!sel) return;
    const S = L().S;
    const ps = Array.isArray(S.settings.projects) ? S.settings.projects : [];
    const cur = S.projectFilter || '';
    sel.innerHTML = '<option value="">全部项目</option><option value="__none">未归项目</option>' +
      ps.map(p => '<option value="' + esc(p.id) + '">📁 ' + esc(p.name || '项目') + '</option>').join('');
    sel.value = cur;
  }
  function openProjectManager() {
    const S = L().S;
    if (!Array.isArray(S.settings.projects)) S.settings.projects = [];
    const html = '<div class="ext-hint">项目把相关对话归到一组，并可给模型固定的项目指令（注入系统提示，仅对项目内对话生效）。项目列表在设置保存时写入。</div>' +
      '<div id="extProjList"></div>' +
      '<div class="ext-form-card"><div class="ext-form-title">新建 / 编辑项目</div>' +
      '<input type="hidden" id="extProjEditId">' +
      '<div class="field-row"><label>项目名称</label><input id="extProjName" type="text" maxlength="40" placeholder="例如：小说创作"></div>' +
      '<div class="field-row col"><label>项目固定指令（可选）</label><textarea id="extProjInstr" rows="3" placeholder="例如：回答一律使用简体中文，涉及设定时先对照世界观文档。"></textarea></div>' +
      '<div class="ext-form-actions"><button type="button" class="btn-ghost small" data-ext-act="proj-cancel">清空</button><button type="button" class="btn-primary small" data-ext-act="proj-add">保存项目</button></div></div>';
    openExtModal('项目管理', html, '<button type="button" class="btn-primary" data-ext-act="ext-close">完成</button>');
    ext.projectsDraft = clone(S.settings.projects);
    renderProjectList();
  }
  function renderProjectList() {
    const box = $('#extProjList');
    if (!box) return;
    const ps = ext.projectsDraft || [];
    const convs = L().S.conversations || [];
    if (!ps.length) { box.innerHTML = '<div class="ext-empty">还没有项目，在下面新建一个。</div>'; return; }
    box.innerHTML = ps.map(p => {
      const cnt = convs.filter(c => c.project_id === p.id).length;
      return '<div class="ext-row"><div class="ext-row-main"><b>📁 ' + esc(p.name || '项目') + '</b><small>' + esc(String(p.instructions || '').slice(0, 80) || '无固定指令') + '</small><span class="ext-badge">' + cnt + ' 个对话</span></div>' +
        '<div class="ext-row-btns"><button type="button" class="btn-ghost small" data-ext-act="proj-edit" data-id="' + esc(p.id) + '">编辑</button>' +
        '<button type="button" class="btn-ghost small danger" data-ext-act="proj-del" data-id="' + esc(p.id) + '">删除</button></div></div>';
    }).join('');
  }
  function persistProjectsDraft() {
    L().S.settings.projects = clone(ext.projectsDraft || []);
    L().persistSettingsQuietly();
    const pids = new Set((ext.projectsDraft || []).map(p => p.id));
    (L().S.conversations || []).forEach(c => { if (c.project_id && !pids.has(c.project_id)) { delete c.project_id; } });
    L().scheduleSave();
    refreshProjectFilterOptions();
    L().renderSidebar();
  }

  /* ============================================================
   * 顶部扩展按钮：话题 / 分支 / 助手
   * ============================================================ */
  function setupHeader() {
    if ($('#extHeadTools')) return;
    const findBtn = $('#btnConvFind');
    const tools = document.createElement('div');
    tools.id = 'extHeadTools';
    tools.className = 'ext-head-tools';
    tools.innerHTML = '<button type="button" class="chip-btn ext-head-chip" id="extBtnTopics" title="话题：同一主题下开多个独立对话，互不污染上下文">💬 话题</button>' +
      '<button type="button" class="chip-btn ext-head-chip" id="extBtnBranches" title="回答分支：编辑消息后旧回答会保留为分支，可随时恢复">🌿 分支</button>' +
      '<button type="button" class="chip-btn ext-head-chip" id="extBtnCopilot" title="助手搭档：为当前对话选择预置助手">🤖 助手</button>';
    if (findBtn && findBtn.parentNode) findBtn.parentNode.insertBefore(tools, findBtn.nextSibling);
    $('#extBtnTopics').addEventListener('click', openTopicsModal);
    $('#extBtnBranches').addEventListener('click', openBranchesModal);
    $('#extBtnCopilot').addEventListener('click', openCopilotPicker);
  }
  function currentCopilots() {
    const S = L().S;
    return Array.isArray(S.settings.copilots) && S.settings.copilots.length ? S.settings.copilots : [];
  }
  function updateHeader() {
    const S = L().S;
    const conv = L().currentConv();
    const btnT = $('#extBtnTopics'); const btnB = $('#extBtnBranches'); const btnC = $('#extBtnCopilot');
    if (btnT) {
      if (conv) {
        const root = conv.thread_root || conv.id;
        const sibs = (S.conversations || []).filter(c => (c.thread_root || c.id) === root);
        btnT.textContent = '话题' + (sibs.length > 1 ? ' ' + sibs.length : '');
      } else btnT.textContent = '话题';
    }
    if (btnB) btnB.textContent = '分支' + (conv && Array.isArray(conv.branches) && conv.branches.length ? ' ' + conv.branches.length : '');
    if (btnC) {
      const cp = conv && conv.copilot_id ? currentCopilots().find(x => x.id === conv.copilot_id) : null;
      btnC.textContent = cp ? (cp.name || '助手') : '助手';
      btnC.classList.toggle('on', !!cp);
    }
  }
  function openTopicsModal() {
    const S = L().S;
    const conv = L().currentConv();
    if (!conv) { toast('先发一条消息或新建对话'); return; }
    const root = conv.thread_root || conv.id;
    const sibs = (S.conversations || []).filter(c => (c.thread_root || c.id) === root).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const html = '<div class="ext-hint">同一个话题下可以有多个独立对话：各自有自己的消息、上下文、压缩摘要，互不串话；同时共享所属项目、助手搭档和对话提示词。适合长篇小说分章讨论、多线调研。</div>' +
      '<div class="ext-list">' + sibs.map(c => '<div class="ext-row ' + (c.id === conv.id ? 'current' : '') + '"><div class="ext-row-main"><b>' + esc(c.title || '新对话') + '</b><small>' + ((c.messages || []).length) + ' 条消息 · ' + esc(fmtTime(c.updatedAt)) + '</small></div>' +
        (c.id === conv.id ? '<span class="ext-badge">当前话题</span>' : '<button type="button" class="btn-ghost small" data-ext-act="topic-go" data-id="' + esc(c.id) + '">切换</button>') + '</div>').join('') + '</div>' +
      '<div class="ext-form-actions" style="margin-top:12px"><button type="button" class="btn-primary small" data-ext-act="topic-new">＋ 在这个话题下新建对话</button></div>';
    openExtModal('话题：' + (conv.title || '新对话'), html);
  }
  function newTopic() {
    const S = L().S;
    if (S.streaming) { toast('正在生成中，请稍候再新建话题'); return; }
    const conv = L().currentConv();
    if (!conv) { toast('先发一条消息或新建对话'); return; }
    const root = conv.thread_root || conv.id;
    conv.thread_root = root;
    const extra = { title: '新话题', thread_root: root, project_id: conv.project_id || '', copilot_id: conv.copilot_id || '', prompt: conv.prompt || '', work_dir: conv.work_dir || '' };
    if (Array.isArray(conv.kb_ids)) extra.kb_ids = conv.kb_ids.slice();
    const nc = L().newConversation(true, extra);
    if (!Array.isArray(conv.kb_ids)) delete nc.kb_ids;
    closeExtModal();
    updateHeader();
    toast('已新建话题，与上一个话题共享项目/助手/提示词，但上下文互相独立', 3000);
  }
  function goTopic(id) {
    const S = L().S;
    if (S.streaming) { toast('正在生成中，请稍候再切换'); return; }
    const c = S.conversations.find(x => x.id === id);
    if (!c) return;
    S.currentId = id;
    L().closeConvFind();
    L().renderSidebar();
    L().renderMessages(true);
    L().restoreDraft(id);
    L().closeSidebarIfNarrow();
    closeExtModal();
    updateHeader();
  }

  function openBranchesModal() {
    const conv = L().currentConv();
    if (!conv) { toast('当前没有对话'); return; }
    const bs = Array.isArray(conv.branches) ? conv.branches : [];
    const html = '<div class="ext-hint">编辑某条用户消息并重新生成时，被替换掉的旧消息会保存在这里（最多 10 个分支）。恢复分支会把当前消息替换为该分支保存的版本。</div>' +
      (bs.length ? '<div class="ext-list">' + bs.map(b => '<div class="ext-row"><div class="ext-row-main"><b>' + esc(b.title || '分支') + '</b><small>' + ((b.messages || []).length) + ' 条消息 · ' + esc(fmtTime(b.at)) + '</small></div>' +
        '<div class="ext-row-btns"><button type="button" class="btn-ghost small" data-ext-act="branch-restore" data-id="' + esc(b.id) + '">恢复此分支</button>' +
        '<button type="button" class="btn-ghost small danger" data-ext-act="branch-del" data-id="' + esc(b.id) + '">删除</button></div></div>').join('') + '</div>' : '<div class="ext-empty">还没有保存的分支。编辑并重新发送一条用户消息后会自动生成分支。</div>');
    openExtModal('回答分支（' + bs.length + '）', html);
  }
  function restoreBranch(id) {
    const S = L().S; const conv = L().currentConv();
    if (!conv || S.streaming) { toast('正在生成中，请稍候'); return; }
    const idx = (conv.branches || []).findIndex(b => b.id === id);
    if (idx < 0) return;
    if (!window.confirm('恢复这个分支会替换当前对话的消息内容，确定继续吗？')) return;
    const b = conv.branches[idx];
    conv.messages = clone(b.messages || []);
    conv.branches.splice(idx, 1);
    if (conv.manual_compact && conv.manual_compact.anchor_id) {
      if (!conv.messages.some(m => m.id === conv.manual_compact.anchor_id)) delete conv.manual_compact;
    }
    conv.updatedAt = Date.now();
    L().scheduleSave();
    L().renderMessages(true);
    L().renderSidebar();
    updateHeader();
    closeExtModal();
    toast('已恢复到分支版本');
  }
  function deleteBranch(id) {
    const conv = L().currentConv();
    if (!conv || !Array.isArray(conv.branches)) return;
    conv.branches = conv.branches.filter(b => b.id !== id);
    L().scheduleSave();
    openBranchesModal();
    updateHeader();
  }

  function openCopilotPicker() {
    const conv = L().currentConv();
    if (!conv) { toast('先新建对话或发一条消息'); return; }
    const cps = currentCopilots();
    const activeId = conv.copilot_id || '';
    let html = '<div class="ext-hint">选择一个助手搭档后，它的角色提示词和专属记忆会注入当前对话的每一轮请求（点击后立即生效并保存）。助手可在「设置 → 助手 / 全局记忆」里增删改。</div><div class="ext-list">';
    html += '<div class="ext-row ' + (!activeId ? 'current' : '') + '"><div class="ext-row-main"><b>🤖 不使用助手（默认）</b><small>只使用全局系统提示词与对话提示词</small></div>' + (activeId ? '<button type="button" class="btn-ghost small" data-ext-act="copilot-set" data-id="">切换</button>' : '<span class="ext-badge">当前</span>') + '</div>';
    html += cps.map(cp => '<div class="ext-row ' + (activeId === cp.id ? 'current' : '') + '"><div class="ext-row-main"><b>' + esc(cp.icon || '🤖') + ' ' + esc(cp.name || '助手') + '</b><small>' + esc(String(cp.description || cp.prompt || '').slice(0, 80)) + '</small></div>' +
      (activeId === cp.id ? '<span class="ext-badge">当前</span>' : '<button type="button" class="btn-ghost small" data-ext-act="copilot-set" data-id="' + esc(cp.id) + '">选择</button>') + '</div>').join('') + '</div>' +
      '<div class="ext-form-actions" style="margin-top:10px"><button type="button" class="btn-ghost small" data-ext-act="copilot-manage">管理助手…</button></div>';
    openExtModal('选择助手搭档', html);
  }
  function setCopilot(id) {
    const conv = L().currentConv();
    if (!conv) return;
    if (id) conv.copilot_id = id; else delete conv.copilot_id;
    L().scheduleSave();
    updateHeader();
    closeExtModal();
    const cp = id ? currentCopilots().find(x => x.id === id) : null;
    toast(cp ? '已切换为助手：' + cp.name : '已改用默认助手（不使用预置助手）');
  }

  /* ============================================================
   * 输入区扩展：技能按钮 / 技能菜单 / 队列 / 上下文估算
   * ============================================================ */
  function setupComposer() {
    if ($('#btnSkills')) return;
    const promptLib = $('#btnPromptLib');
    if (promptLib) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip-btn'; b.id = 'btnSkills';
      b.title = '技能：点击选择技能插入输入框，或在消息开头输入 /技能名（如 /summarize 长文总结）';
      b.textContent = '技能';
      promptLib.parentNode.insertBefore(b, promptLib.nextSibling);
    }
    const composer = $('#composer');
    if (composer) {
      const q = document.createElement('div'); q.id = 'extQueueBar'; q.className = 'ext-queue hidden';
      const attach = $('#attachList');
      composer.insertBefore(q, attach || composer.firstChild);
      const menu = document.createElement('div'); menu.id = 'skillMenu'; menu.className = 'prompt-menu skill-menu hidden';
      const pm = $('#promptMenu');
      if (pm && pm.parentNode) pm.parentNode.insertBefore(menu, pm.nextSibling);
      else composer.appendChild(menu);
    }
    const foot = $('.composer-foot');
    if (foot) {
      const sp = document.createElement('span'); sp.id = 'extCtxEstimate'; sp.className = 'ext-ctx-est';
      foot.appendChild(sp);
    }
    const btn = $('#btnSkills');
    if (btn) btn.addEventListener('click', e => { e.stopPropagation(); toggleSkillMenu(); });
    const menu = $('#skillMenu');
    if (menu) {
      menu.addEventListener('click', e => {
        const it = e.target.closest('[data-skill-pick]');
        if (it) { insertSkillCommand(it.getAttribute('data-skill-pick')); return; }
        if (e.target.closest('[data-skill-manage]')) {
          setSkillMenuOpen(false);
          if (L().openSettings) L().openSettings();
          setTimeout(() => { const sec = $('#extSecSkills'); if (sec) sec.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 150);
        }
      });
    }
    const qbar = $('#extQueueBar');
    if (qbar) qbar.addEventListener('click', e => {
      const del = e.target.closest('[data-queue-del]');
      if (del) {
        const id = del.getAttribute('data-queue-del');
        L().S.queuedMsgs = (L().S.queuedMsgs || []).filter(q => q.id !== id);
        renderQueue();
        return;
      }
      if (e.target.closest('[data-queue-clear]')) {
        L().S.queuedMsgs = [];
        renderQueue();
      }
    });
    const inp = $('#input');
    if (inp) {
      inp.addEventListener('input', () => {
        const v = inp.value || '';
        const m = /^\/([^\s]{0,24})$/.exec(v);
        if (m) { ext.slashOpen = true; renderSkillMenu(m[1]); setSkillMenuOpen(true); }
        else if (ext.slashOpen) { ext.slashOpen = false; setSkillMenuOpen(false); }
        updateCtxEstimate();
      });
    }
    document.addEventListener('click', e => {
      if (ext.slashOpen) return;
      const menuEl = $('#skillMenu');
      if (menuEl && !menuEl.classList.contains('hidden') && !e.target.closest('#skillMenu') && !e.target.closest('#btnSkills')) setSkillMenuOpen(false);
    });
  }
  function setSkillMenuOpen(open) {
    const m = $('#skillMenu');
    if (m) m.classList.toggle('hidden', !open);
  }
  function toggleSkillMenu() {
    const m = $('#skillMenu');
    if (!m) return;
    const willOpen = m.classList.contains('hidden');
    if (willOpen) { renderSkillMenu(''); ext.slashOpen = false; }
    setSkillMenuOpen(willOpen);
  }
  function renderSkillMenu(filter) {
    const m = $('#skillMenu');
    if (!m) return;
    const f = String(filter || '').toLowerCase();
    const enabled = (ext.skills || []).filter(s => s.enabled && (!f || (String(s.id) + ' ' + String(s.name || '') + ' ' + String(s.description || '')).toLowerCase().includes(f)));
    let html = '<div class="pm-head">技能（点击插入，发送时把技能指令注入系统提示）</div>';
    if (!enabled.length) html += '<div class="pm-empty">' + (f ? '没有匹配的技能' : '还没有启用的技能') + '</div>';
    else html += enabled.slice(0, 40).map(s => '<button type="button" class="pm-item skill-item" data-skill-pick="' + esc(s.id) + '"><b>' + esc(s.icon || '🧩') + ' ' + esc(s.name || s.id) + ' <code>/' + esc(s.id) + '</code></b><small>' + esc(String(s.description || '').slice(0, 80)) + '</small></button>').join('');
    html += '<button type="button" class="pm-manage" data-skill-manage="1">管理技能生态…</button>';
    m.innerHTML = html;
  }
  function insertSkillCommand(id) {
    const inp = $('#input');
    if (!inp) return;
    const v = inp.value || '';
    if (/^\/[^\s]*$/.test(v)) inp.value = '';
    const s0 = (typeof inp.selectionStart === 'number') ? inp.selectionStart : inp.value.length;
    const e0 = (typeof inp.selectionEnd === 'number') ? inp.selectionEnd : inp.value.length;
    const ins = '/' + id + ' ';
    inp.value = inp.value.slice(0, s0) + ins + inp.value.slice(e0);
    const pos = s0 + ins.length;
    try { inp.setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
    inp.focus();
    L().autoResize(); L().updateSendBtn();
    ext.slashOpen = false; setSkillMenuOpen(false);
    autoSaveDraftNow();
  }
  function autoSaveDraftNow() { try { const inp = $('#input'); const S = L().S; if (S.currentId && window.localStorage) { /* app.js 会在 input 事件保存草稿 */ } } catch (e) { /* ignore */ } }
  function renderQueue() {
    const bar = $('#extQueueBar');
    if (!bar) return;
    const S = L().S;
    const q = Array.isArray(S.queuedMsgs) ? S.queuedMsgs : [];
    if (!q.length) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
    bar.classList.remove('hidden');
    bar.innerHTML = '<span class="ext-queue-title">📤 待发送队列 ' + q.length + ' 条（当前回答结束后自动发送）</span>' +
      q.map((it, i) => '<span class="ext-queue-chip" title="' + esc(it.text || '附件') + '"><span class="ext-queue-txt">' + (i + 1) + '. ' + esc(String(it.text || '[附件]').replace(/\s+/g, ' ').slice(0, 28)) + '</span><button type="button" data-queue-del="' + esc(it.id) + '" title="取消这条排队消息">×</button></span>').join('') +
      '<button type="button" class="ext-queue-clear" data-queue-clear="1">全部取消</button>';
  }
  window.__LAC_RENDER_QUEUE = renderQueue;
  window.__LAC_DRAIN_QUEUE = function () {
    const S = L().S;
    if (!L() || S.streaming) return;
    if (!Array.isArray(S.queuedMsgs) || !S.queuedMsgs.length) return;
    const item = S.queuedMsgs.shift();
    renderQueue();
    if (item.convId && item.convId !== S.currentId) {
      const c = S.conversations.find(x => x.id === item.convId);
      if (c) {
        S.currentId = c.id; L().closeConvFind(); L().renderSidebar(); L().renderMessages(true); L().restoreDraft(c.id); updateHeader();
      }
    }
    const inp = L().getInputEl();
    if (!inp) return;
    inp.value = item.text || '';
    L().setPendingFiles(item.files || []);
    L().renderPendingFiles(); L().autoResize(); L().updateSendBtn();
    setTimeout(() => { try { L().sendMessage(); } catch (e) { toast('队列发送失败：' + e); } }, 120);
  };
  function updateCtxEstimate() {
    const el = $('#extCtxEstimate');
    if (!el || !L()) return;
    const conv = L().currentConv();
    if (!conv) { el.textContent = '上下文 0 tokens'; return; }
    try {
      const ctx = L().selectContextMsgs(conv);
      const lim = L().ctxLimitOf(L().currentModel());
      const used = ctx.usedTokens || 0;
      const max = (lim && lim.max_tokens) || 0;
      el.textContent = '上下文约 ' + fmtNum(used) + (max ? ' / ' + fmtNum(max) : '') + ' tokens' + (ctx.droppedRounds ? '（已省 ' + ctx.droppedRounds + ' 轮）' : '');
      el.classList.toggle('warn', max && used > max * 0.9);
    } catch (e) { el.textContent = ''; }
  }
  window.__LAC_ON_STREAM_FINISH = function () { setTimeout(updateCtxEstimate, 100); };

  /* ============================================================
   * 对话设置扩展字段（助手 / 项目 / 归档 / 会话级知识库 / 手动压缩）
   * ============================================================ */
  function ensureConvExtFields() {
    if ($('#convExtBox')) return;
    const conv = L().currentConv();
    const modal = $('#convModal .modal-body .set-sec');
    if (!modal) return;
    const html = '<div id="convExtBox" class="ext-conv-box">' +
      '<div class="set-sub-head">助手 · 项目 · 归档 · 本会话知识库</div>' +
      '<div class="field-row"><label>助手搭档</label><select id="convExtCopilot"><option value="">不使用助手（默认）</option></select></div>' +
      '<div class="field-row"><label>所属项目</label><select id="convExtProject"><option value="">不归项目</option></select></div>' +
      '<label class="switch-row"><span>归档这个对话（归档后在侧栏默认隐藏，可从「归档」视图恢复）</span><input type="checkbox" id="convExtArchived"></label>' +
      '<div class="field-row col"><label>本会话启用的外部知识库</label>' +
      '<label class="switch-row"><span>跟随全局知识库选择（顶部「知识库」按钮的设置）</span><input type="checkbox" id="convExtKbFollow" checked></label>' +
      '<div id="convExtKbList" class="ext-kb-pick"></div>' +
      '<div class="conv-win-note">取消勾选「跟随全局」后，可以为这个对话单独绑定外部知识库（比如小说审稿只查小说设定库，不查工作资料）。</div></div>' +
      '<div id="convExtCompactInfo" class="ext-compact-info"></div>' +
      '</div>';
    const anchor = $('#convMemModeBlock');
    if (anchor && anchor.parentNode) anchor.insertAdjacentHTML('beforebegin', html);
    else modal.insertAdjacentHTML('beforeend', html);
    const follow = $('#convExtKbFollow');
    if (follow) follow.addEventListener('change', () => {
      $$('#convExtKbList input[type=checkbox]').forEach(cb => { cb.disabled = follow.checked; });
      if (follow.checked) {
        const act = new Set(L().getActiveKbIds());
        $$('#convExtKbList input[type=checkbox]').forEach(cb => { cb.checked = act.has(cb.value); });
      }
    });
  }
  window.__LAC_FILL_CONV_SETTINGS = function (conv) {
    if (!conv) return;
    ensureConvExtFields();
    const S = L().S;
    const cps = currentCopilots();
    const cpSel = $('#convExtCopilot');
    if (cpSel) cpSel.innerHTML = '<option value="">不使用助手（默认）</option>' + cps.map(c => '<option value="' + esc(c.id) + '">' + esc((c.icon || '🤖') + ' ' + (c.name || '助手')) + '</option>').join('');
    if (cpSel) cpSel.value = conv.copilot_id || '';
    const pSel = $('#convExtProject');
    if (pSel) {
      const ps = Array.isArray(S.settings.projects) ? S.settings.projects : [];
      pSel.innerHTML = '<option value="">不归项目</option>' + ps.map(p => '<option value="' + esc(p.id) + '">📁 ' + esc(p.name || '项目') + '</option>').join('');
      pSel.value = conv.project_id || '';
    }
    const arch = $('#convExtArchived'); if (arch) arch.checked = !!conv.archived;
    const follow = $('#convExtKbFollow');
    const isFollow = !Array.isArray(conv.kb_ids);
    if (follow) follow.checked = isFollow;
    const kbl = $('#convExtKbList');
    if (kbl) {
      const list = Array.isArray(S.settings.knowledge_bases) ? S.settings.knowledge_bases.filter(k => !k.paused) : [];
      const chosen = new Set(isFollow ? L().getActiveKbIds() : conv.kb_ids);
      kbl.innerHTML = list.length ? list.map(k => '<label class="ext-kb-pick-row"><input type="checkbox" value="' + esc(k.id) + '" ' + (chosen.has(k.id) ? 'checked' : '') + ' ' + (isFollow ? 'disabled' : '') + '><span>' + esc(k.name || '知识库') + '</span></label>').join('') : '<div class="ext-empty">还没有外部知识库，可在设置 → 知识库添加。</div>';
    }
    const ci = $('#convExtCompactInfo');
    if (ci) {
      if (conv.manual_compact && conv.manual_compact.summary) {
        ci.innerHTML = '<div class="ext-compact-line"><b>已启用手动压缩</b>：停在消息 ' + esc(conv.manual_compact.anchor_id) + ' 之前，共 ' + String(conv.manual_compact.summary.length) + ' 字的摘要会代替更早的上下文。 <button type="button" class="btn-ghost small" data-ext-act="conv-clear-compact">清除手动压缩</button></div>';
      } else ci.innerHTML = '<div class="ext-hint">还没有手动压缩。在任意回答下方点「压缩到此处」可以把前面的对话压成摘要，之后的请求只带摘要 + 后面的消息。</div>';
    }
  };
  window.__LAC_COLLECT_CONV_SETTINGS = function (conv) {
    if (!conv) return;
    const cp = $('#convExtCopilot');
    if (cp) { if (cp.value) conv.copilot_id = cp.value; else delete conv.copilot_id; }
    const pr = $('#convExtProject');
    if (pr) { if (pr.value) conv.project_id = pr.value; else delete conv.project_id; }
    const arch = $('#convExtArchived');
    if (arch) { if (arch.checked) conv.archived = true; else delete conv.archived; }
    const follow = $('#convExtKbFollow');
    if (follow && $('#convExtKbList')) {
      if (follow.checked) delete conv.kb_ids;
      else conv.kb_ids = $$('#convExtKbList input[type=checkbox]').filter(cb => cb.checked).map(cb => cb.value);
    }
  };
  window.__LAC_ON_ARCHIVE_CHANGED = function () { updateHeader(); };

  /* ============================================================
   * 手动压缩到此处
   * ============================================================ */
  window.__LAC_COMPACT_HERE = function (msgId) {
    const S = L().S;
    const conv = L().currentConv();
    if (!conv) return;
    if (S.streaming) { toast('正在生成中，请稍候再压缩'); return; }
    const idx = conv.messages.findIndex(m => m.id === msgId);
    if (idx < 0) return;
    const msgs = conv.messages.slice(0, idx + 1).map(m => ({ role: m.role, content: m.content || '' })).filter(m => m.content);
    if (!msgs.length) { toast('这条消息之前没有可压缩的内容'); return; }
    ext.compactCtx = { convId: conv.id, anchor_id: msgId, msgs: msgs };
    const html = '<div class="ext-hint">把到这条消息为止的 <b>' + msgs.length + ' 条消息</b> 交给当前模型压缩成结构化摘要。添加压缩后，后续请求只带这份摘要和锚点之后的新消息，能大幅节省上下文并保留关键信息。</div>' +
      '<div class="field-row col"><label>本次特别要求（可选）</label><input id="extCompactInstr" type="text" placeholder="例如：重点保留人物设定和伏笔，删掉寒暄"></div>' +
      '<div class="field-row col"><label>自定义压缩提示词（可选）</label><textarea id="extCompactCustom" rows="2" placeholder="留空使用默认结构化摘要（关键事实 / 决定 / 结论 / 待办）"></textarea></div>' +
      '<div class="ext-form-actions"><button type="button" class="btn-primary small" id="btnCompactRun" data-ext-act="compact-run">开始压缩（调用当前模型）</button></div>' +
      '<div id="extCompactStatus" class="ext-hint"></div>' +
      '<div id="extCompactResultWrap" class="hidden"><div class="field-row col"><label>压缩摘要（可以直接修改后应用）</label><textarea id="extCompactResult" rows="10"></textarea></div>' +
      '<div class="ext-form-actions"><button type="button" class="btn-primary small" data-ext-act="compact-apply">应用压缩</button><button type="button" class="btn-ghost small" data-ext-act="ext-close">取消</button></div></div>';
    openExtModal('压缩到此处', html, '', { wide: true });
  };
  async function runCompact() {
    if (!ext.compactCtx) return;
    const st = $('#extCompactStatus'); const btn = $('#btnCompactRun');
    if (btn) btn.disabled = true;
    if (st) st.textContent = '正在调用当前模型生成摘要，可能需要几十秒，请稍候…';
    let r;
    try {
      r = await api().compact_summarize({
        model: L().currentModel(),
        messages: ext.compactCtx.msgs,
        custom_prompt: ($('#extCompactCustom') && $('#extCompactCustom').value || '').trim(),
        instruction: ($('#extCompactInstr') && $('#extCompactInstr').value || '').trim(),
      });
    } catch (e) { r = { ok: false, error: String(e) }; }
    if (btn) btn.disabled = false;
    if (!r || !r.ok) { if (st) st.textContent = '压缩失败：' + ((r && r.error) || '未知错误'); return; }
    if (st) st.textContent = '摘要已生成，共 ' + String(r.summary || '').length + ' 字。检查无误后点「应用压缩」。';
    const wrap = $('#extCompactResultWrap'); const ta = $('#extCompactResult');
    if (wrap) wrap.classList.remove('hidden');
    if (ta) ta.value = r.summary || '';
  }
  function applyCompact() {
    if (!ext.compactCtx) return;
    const conv = L().S.conversations.find(c => c.id === ext.compactCtx.convId);
    const ta = $('#extCompactResult');
    const summary = ta ? String(ta.value || '').trim() : '';
    if (!conv) return;
    if (!summary) { toast('摘要内容为空，无法应用'); return; }
    conv.manual_compact = { anchor_id: ext.compactCtx.anchor_id, summary: summary, instruction: ($('#extCompactInstr') && $('#extCompactInstr').value || '').trim(), at: Date.now() };
    clearTimeout(L().S.saveTimer);
    L().scheduleSave();
    try { api().save_conversations(L().S.conversations); } catch (e) { /* ignore */ }
    ext.compactCtx = null;
    closeExtModal();
    L().renderMessages(false);
    updateCtxEstimate();
    toast('已启用对话手动压缩，后续请求将只带摘要和后面的新消息', 3200);
  }
  function clearConvCompact() {
    const conv = L().currentConv();
    if (!conv) return;
    delete conv.manual_compact;
    L().scheduleSave();
    L().renderMessages(false);
    updateCtxEstimate();
    toast('已清除手动压缩，恢复发送完整滑动窗口上下文');
    const modal = $('#convModal');
    if (modal && !modal.classList.contains('hidden')) window.__LAC_FILL_CONV_SETTINGS(conv);
  }

  /* ============================================================
   * 知识库「查看原文」 + 历史消息上下文
   * ============================================================ */
  async function openKbViewer(btn) {
    const kbId = btn.getAttribute('data-kb-id') || '';
    const file = btn.getAttribute('data-kb-file') || '';
    const chunk = btn.getAttribute('data-kb-chunk') || '0';
    const msgId = btn.getAttribute('data-kb-msg') || '';
    openExtModal('查看原文上下文', '<div class="ext-hint">正在读取原文…</div>', '', { wide: true });
    let r;
    try {
      if (msgId) r = await api().history_message_context(msgId);
      else r = await api().kb_chunk_context(kbId, file, Number(chunk) || 0);
    } catch (e) { r = { ok: false, error: String(e) }; }
    if (!r || !r.ok) { $('#extModalBody').innerHTML = '<div class="ext-error">读取原文失败：' + esc((r && r.error) || '未知错误') + '</div>'; return; }
    let html = '';
    if (msgId) {
      html += '<div class="ext-viewer-meta">来自历史对话「' + esc(r.title || '') + '」 · ' + (r.role === 'assistant' ? '助手回答' : '用户提问') + '</div>';
      if (r.prev) html += '<div class="ext-viewer-sec"><div class="ext-viewer-label">上文</div><div class="ext-viewer-text muted">' + esc(r.prev) + '</div></div>';
      html += '<div class="ext-viewer-sec current"><div class="ext-viewer-label">命中消息全文</div><div class="ext-viewer-text">' + esc(r.text || '') + '</div></div>';
      if (r.next) html += '<div class="ext-viewer-sec"><div class="ext-viewer-label">下文</div><div class="ext-viewer-text muted">' + esc(r.next) + '</div></div>';
    } else {
      html += '<div class="ext-viewer-meta">📄 ' + esc(r.source || r.file || '') + '</div>';
      (r.chunks || []).forEach(c => {
        html += '<div class="ext-viewer-sec' + (c.current ? ' current' : '') + '"><div class="ext-viewer-label">第 ' + (Number(c.chunk || 0) + 1) + ' 段' + (c.section ? ' · ' + esc(c.section) : '') + (c.current ? '（命中位置）' : '') + '</div><div class="ext-viewer-text' + (c.current ? '' : ' muted') + '">' + esc(c.text || '') + '</div></div>';
      });
    }
    $('#extModalBody').innerHTML = html;
  }

  /* ============================================================
   * 设置页注入
   * ============================================================ */
  function settingsSectionHtml() {
    const S = () => L().S.settings;
    const s = S();
    const accents = [['#2f6bff', '经典蓝'], ['#6a5cff', '星云紫'], ['#10a37f', '翡翠绿'], ['#e5484d', '珊瑚红'], ['#f59e0b', '落日橙'], ['#ec4899', '樱花粉']];
    return '' +
      /* 搜索框由 setupSettingsExt 插入 body 顶部 */
      '<section class="set-sec ext-sec" id="extSecAppearance"><h3>界面与外观 <span class="h3-sub">主题色 · 气泡 · 头像 · 字号 · 背景图 · 代码换行</span></h3>' +
      '<div class="field-row"><label>界面语言</label><select id="extSetLang"><option value="zh-CN">简体中文</option><option value="en">English（基础界面翻译）</option></select></div>' +
      '<div class="field-row"><label>主题色</label><div class="ext-accent-row"><input id="extSetAccent" type="color" value="' + esc(s.accent_color || '#2f6bff') + '">' +
      accents.map(a => '<button type="button" class="ext-accent-dot" data-ext-act="accent" data-color="' + a[0] + '" style="background:' + a[0] + '" title="' + a[1] + '"></button>').join('') + '</div></div>' +
      '<label class="switch-row"><span>消息气泡样式（关闭 = 简洁无气泡模式，回答直接铺在页面上）</span><input type="checkbox" id="extSetBubble"></label>' +
      '<label class="switch-row"><span>显示头像（用户 / 助手小图标）</span><input type="checkbox" id="extSetAvatars"></label>' +
      '<div class="field-row"><label>对话字体大小</label><select id="extSetFontSize"><option value="13">13 px（紧凑）</option><option value="14">14 px（默认）</option><option value="15">15 px</option><option value="16">16 px（大）</option><option value="18">18 px（特大）</option></select></div>' +
      '<div class="field-row"><label>会话背景图</label><div class="ext-bg-row"><button type="button" class="btn-ghost small" data-ext-act="appearance-bg-pick">选择图片…</button><button type="button" class="btn-ghost small" data-ext-act="appearance-bg-clear">清除背景</button><input type="file" id="extSetBgFile" accept="image/*" class="hidden"></div></div>' +
      '<div class="ext-bg-preview hidden" id="extBgPreview"></div>' +
      '<label class="switch-row"><span>代码块自动换行（长代码不出现横向滚动条）</span><input type="checkbox" id="extSetCodeWrap"></label>' +
      '<label class="switch-row"><span>生成中允许先输入下一条并加入发送队列（回答结束后自动发送）</span><input type="checkbox" id="extSetQueue"></label>' +
      '<div class="field-row col"><label>默认压缩提示词（可选，追加到「压缩到此处」和摘要的系统提示里）</label><textarea id="extSetAutoCompactPrompt" rows="2" placeholder="例如：摘要中保留所有人物名称和设定，使用分点列出"></textarea></div>' +
      '<div class="api-note">背景图会压缩保存到本地设置里（仅支持 1.2MB 以内图片）；主题色作用于按钮、链接、选中态和高亮边框。界面语言为轻量翻译，覆盖主要按钮和设置标题。</div></section>' +

      '<section class="set-sec ext-sec" id="extSecAssistant"><h3>助手搭档与全局记忆 <span class="h3-sub">预置助手 · 全局记忆 · Soul 人格与边界</span></h3>' +
      '<div class="ext-sub-title">预置助手（对话设置或顶部「助手」里选用）</div><div id="extCopilotList" class="ext-list"></div>' +
      '<div class="ext-form-card"><div class="ext-form-title" id="extCpFormTitle">添加新助手</div><input type="hidden" id="extCpEditId">' +
      '<div class="ext-form-grid"><input id="extCpIcon" type="text" maxlength="4" placeholder="图标 emoji"> <input id="extCpName" type="text" maxlength="30" placeholder="助手名称，如：小说编辑"></div>' +
      '<input id="extCpDesc" type="text" maxlength="80" placeholder="一句话简介（选择列表里显示）">' +
      '<textarea id="extCpPrompt" rows="3" placeholder="角色提示词：例如你是资深网文编辑，擅长节奏、人物动机与伏笔分析…"></textarea>' +
      '<textarea id="extCpMem" rows="2" placeholder="助手专属记忆（可选）：例如默认输出简体中文，引用原文时标明章节…"></textarea>' +
      '<div class="ext-form-actions"><button type="button" class="btn-ghost small" data-ext-act="cp-cancel">清空表单</button><button type="button" class="btn-primary small" data-ext-act="cp-save">保存助手</button></div></div>' +
      '<div class="ext-sub-title">全局记忆（对所有对话生效，自动注入系统提示）</div><div id="extMemList" class="ext-list"></div>' +
      '<div class="ext-add-row"><input id="extMemNew" type="text" maxlength="300" placeholder="例如：我住在湖北天门，回答时默认使用简体中文…"><button type="button" class="btn-ghost small" data-ext-act="mem-add">添加记忆</button></div>' +
      '<div class="field-row col"><label>Soul · 人格设定（可选）</label><textarea id="extSoulPersona" rows="2" placeholder="例如：语气温和直接，像一位靠谱的合作者，不敷衍、不说套话"></textarea></div>' +
      '<div class="field-row col"><label>Soul · 行为边界（可选）</label><textarea id="extSoulBoundaries" rows="2" placeholder="例如：不确定的事实先说明不确定；不编造出处；涉及健康和法律给出谨慎提醒"></textarea></div>' +
      '<div class="api-note">点击「保存设置」后生效。助手的提示词和记忆只在选择了该助手的对话中注入；全局记忆和 Soul 对所有对话生效。</div></section>' +

      '<section class="set-sec ext-sec" id="extSecSkills"><h3>技能中心（Skills） <span class="h3-sub">内置 16 个 + 自定义 + 导入 Claude/agents 技能</span></h3>' +
      '<div class="api-note">在输入框点「🧩 技能」或输入 <code>/技能id</code> 即可调用已启用的技能。内置技能覆盖长文总结、周报、润色、小说审稿、翻译、代码审查、排错、SQL、Excel 分析、会议纪要、学习导师、简历、合同审查、联网调研、文案、教案。也可以从本机文件夹或 GitHub 仓库导入 SKILL.md 技能包，格式与 Claude Code / agentskills.io 通用。</div>' +
      '<div class="ext-skill-actions"><button type="button" class="btn-primary small" data-ext-act="skill-new">＋ 新建技能</button><button type="button" class="btn-ghost small" data-ext-act="skill-import-folder">导入技能文件夹…</button><button type="button" class="btn-ghost small" data-ext-act="skill-open-dir">打开技能目录</button><button type="button" class="btn-ghost small" data-ext-act="skill-refresh">刷新</button></div>' +
      '<div class="ext-add-row"><input id="extSkillGhUrl" type="text" placeholder="GitHub 技能仓库地址，如 https://github.com/owner/repo 或 /tree/main/子目录"><button type="button" class="btn-ghost small" data-ext-act="skill-import-github">从 GitHub 导入</button></div>' +
      '<div id="extSkillSources" class="ext-hint"></div><div id="extSkillList" class="ext-skill-list"><div class="ext-empty">正在加载技能…</div></div></section>' +

      '<section class="set-sec ext-sec" id="extSecKbAdv"><h3>知识库高级选项 <span class="h3-sub">嵌入模型 · 重排 · 视觉预处理 · MinerU 解析</span></h3>' +
      '<div class="field-row"><label>向量嵌入模型</label><select id="extKbEmbed"><option value="">默认（qwen3-embedding:0.6b）</option></select></div>' +
      '<div class="field-row"><label>图片 / 扫描件视觉预处理模型</label><select id="extKbVision"><option value="">关闭（只用内置 OCR）</option></select></div>' +
      '<div class="field-row"><label>重排服务</label><select id="extKbRerankProv"><option value="local">本地轻量重排（默认）</option><option value="dashscope">DashScope gte-rerank（需 Key）</option><option value="siliconflow">SiliconFlow 重排（需 Key）</option></select></div>' +
      '<div class="ext-rerank-fields"><div class="field-row"><label>重排 API Key</label><input id="extKbRerankKey" type="password" autocomplete="off" placeholder="DashScope 或 SiliconFlow 的 API Key"></div>' +
      '<div class="field-row"><label>重排模型名（可选）</label><input id="extKbRerankModel" type="text" placeholder="如 gte-rerank-v2 / BAAI/bge-reranker-v2-m3"></div></div>' +
      '<div class="field-row"><label>PDF / 文档解析器</label><select id="extKbParser"><option value="builtin">内置解析（默认，含 OCR / EPUB / RTF）</option><option value="mineru">MinerU 云解析（扫描版 PDF 表格公式更强，需 Key）</option></select></div>' +
      '<div class="field-row"><label>MinerU API Key</label><input id="extMineruKey" type="password" autocomplete="off" placeholder="mineru.net 申请，仅选择 MinerU 解析时使用"></div>' +
      '<div class="api-note">知识库支持格式已扩展：TXT / MD / Word / Excel / PPT / PDF / EPUB 电子书 / RTF / 图片。更换嵌入模型后，在知识库列表点「重建」会复用原文本块、只重算向量；外部重排失败会自动回退本地重排。</div></section>' +

      '<section class="set-sec ext-sec" id="extSecSearchExt"><h3>搜索与网页抓取扩展 <span class="h3-sub">博查 BoCha · 抓取网页图片 OCR</span></h3>' +
      '<div class="field-row col"><label>博查（BoCha）搜索 API Key</label><input id="extBochaKey" type="password" autocomplete="off" placeholder="留空不使用；bochaai.com 申请，新用户有免费额度"></div>' +
      '<label class="switch-row"><span>工作模式抓取网页时，对页面中的图片做 OCR 识别（需内置 OCR 组件，最多 3 张）</span><input id="extWebFetchOcr" type="checkbox"></label>' +
      '<div class="api-note">搜索策略下拉框已新增「博查 BoCha」选项；自动策略会优先使用已填 Key 的服务商（博查 → LangSearch → Tavily → Serper → SearXNG → 内置）。工作模式新增只读工具 fetch_webpage：可直接抓取指定网址正文，遇到需要登录或 JS 渲染的页面无法抓取。</div></section>' +

      '<section class="set-sec ext-sec" id="extSecVoiceExt"><h3>语音输入增强 <span class="h3-sub">云端 ASR · 转写纠错</span></h3>' +
      '<div class="field-row"><label>识别引擎</label><select id="extVoiceEngine"><option value="local">本地 Qwen3-ASR（离线，默认）</option><option value="cloud">OpenAI 兼容云端语音识别</option></select></div>' +
      '<div class="ext-voice-cloud"><div class="field-row"><label>云端转写接口</label><input id="extCloudAsrUrl" type="text" placeholder="如 https://api.siliconflow.cn/v1/audio/transcriptions"></div>' +
      '<div class="field-row"><label>云端 ASR Key</label><input id="extCloudAsrKey" type="password" autocomplete="off"></div>' +
      '<div class="field-row"><label>云端 ASR 模型</label><input id="extCloudAsrModel" type="text" placeholder="如 FunAudioLLM/SenseVoiceSmall"></div></div>' +
      '<label class="switch-row"><span>转写完成后用当前对话模型自动纠错（不改原意，仅修正同音错字和标点；失败则保持原文）</span><input id="extAsrCorrect" type="checkbox"></label>' +
      '<div class="api-note">云端识别会把录音发送到你选择的第三方服务；网络失败会提示错误。敏感内容请使用本地识别。</div></section>' +

      '<section class="set-sec ext-sec" id="extSecProjects"><h3>项目 <span class="h3-sub">对话分组 · 项目固定指令</span></h3>' +
      '<div class="ext-hint">与侧边栏「⚙ 项目」相同；项目在保存设置后生效。项目固定指令仅注入到该项目内对话。</div>' +
      '<div id="extProjListSettings" class="ext-list"></div>' +
      '<div class="ext-form-card"><input type="hidden" id="extProjEditIdS"><div class="ext-form-grid"><input id="extProjNameS" type="text" maxlength="40" placeholder="项目名称"><button type="button" class="btn-primary small" data-ext-act="proj-add-s">保存项目</button><button type="button" class="btn-ghost small" data-ext-act="proj-cancel-s">清空</button></div>' +
      '<textarea id="extProjInstrS" rows="2" placeholder="项目固定指令（可选）"></textarea></div></section>' +

      '<section class="set-sec ext-sec" id="extSecUsage"><h3>Token 用量统计 <span class="h3-sub">总量 · 按模型 · 按服务商 · 趋势</span></h3>' +
      '<div class="ext-skill-actions"><button type="button" class="btn-ghost small" data-ext-act="usage-refresh">刷新统计</button><button type="button" class="btn-ghost small danger" data-ext-act="usage-reset">重置统计</button></div>' +
      '<div id="extUsageBox" class="ext-usage-box"><div class="ext-empty">打开设置后自动加载用量统计…</div></div></section>' +

      '<section class="set-sec ext-sec" id="extSecData"><h3>数据备份与导入导出 <span class="h3-sub">完整备份 · 恢复 · Chatbox / DeepSeek 对话导入</span></h3>' +
      '<div class="ext-skill-actions"><button type="button" class="btn-primary small" data-ext-act="data-backup">导出完整备份（.zip）</button><button type="button" class="btn-ghost small" data-ext-act="data-restore">从备份恢复…</button>' +
      '<button type="button" class="btn-ghost small" data-ext-act="data-export-all">导出全部对话 JSON</button><button type="button" class="btn-ghost small" data-ext-act="data-export-current">导出当前对话</button>' +
      '<button type="button" class="btn-ghost small" data-ext-act="data-import">导入对话文件（Chatbox / DeepSeek / LAC）</button></div>' +
      '<div class="api-note">完整备份包含设置、对话、知识库索引、统计等（不含 backups 与日志）。恢复前会自动把当前核心文件备份到 数据目录/backups/pre-restore-时间戳；恢复后界面会自动刷新。导入对话支持 LAC 导出、Chatbox 导出、DeepSeek 导出 JSON。</div></section>' +

      '<section class="set-sec ext-sec" id="extSecSystem"><h3>系统与更新 <span class="h3-sub">开机启动 · 代理 · 自动更新 · 错误反馈 · 快捷键</span></h3>' +
      '<label class="switch-row"><span>开机自动启动 LAC（写入当前用户启动项）</span><input type="checkbox" id="extAutoLaunch"></label>' +
      '<div class="field-row"><label>网络代理</label><select id="extProxyMode"><option value="system">跟随系统代理（默认）</option><option value="off">不使用代理（直连）</option><option value="custom">自定义代理</option></select></div>' +
      '<div class="field-row"><label>自定义代理地址</label><input id="extProxyUrl" type="text" placeholder="如 http://127.0.0.1:7890（支持 http/https/socks5）"></div>' +
      '<label class="switch-row"><span>自动下载并安装更新（仅安装包版本适用；下载完成后静默启动安装程序）</span><input type="checkbox" id="extAutoUpdate"></label>' +
      '<div class="ext-skill-actions"><button type="button" class="btn-ghost small" data-ext-act="sys-update-download">立即下载并安装更新</button><button type="button" class="btn-ghost small" data-ext-act="data-error-report">反馈问题（打开 GitHub Issues）</button><button type="button" class="btn-ghost small" data-ext-act="shortcuts-show">查看快捷键</button></div>' +
      '<div id="extUpdateStatus" class="ext-hint"></div>' +
      '<div id="extSysInfo" class="ext-sys-info"></div></section>';
  }
  function setupSettingsExt() {
    if ($('#extSecAppearance')) return;
    const modal = $('#settingsModal .modal-body');
    if (!modal) return;
    const search = document.createElement('div');
    search.className = 'ext-set-search';
    search.innerHTML = '<input id="extSetSearch" type="text" placeholder="搜索设置项…（例如：代理、助手、知识库、更新）" autocomplete="off"><button type="button" id="extSetSearchClear" title="清空搜索">×</button>';
    modal.insertBefore(search, modal.firstChild);
    modal.insertAdjacentHTML('beforeend', settingsSectionHtml());

    // 搜索策略增加博查
    const wp = $('#setWebProvider');
    if (wp && !Array.from(wp.options).some(o => o.value === 'bocha')) {
      const op = document.createElement('option'); op.value = 'bocha'; op.textContent = '博查 BoCha（失败回退内置）';
      const builtinOpt = Array.from(wp.options).find(o => o.value === 'builtin');
      if (builtinOpt) wp.insertBefore(op, builtinOpt); else wp.appendChild(op);
    }
    $('#extSetSearch').addEventListener('input', e => {
      const q = String(e.target.value || '').trim().toLowerCase();
      $$('#settingsModal .modal-body > .set-sec').forEach(sec => {
        if (!sec.classList.contains('ext-sec') && sec.id !== 'kbSec' && sec.id !== 'webApiSec' && sec.id !== 'inferPrivacySec' && sec.id !== 'modelMgrSec' && sec.id !== 'ggufImportSec' && sec.id !== 'diagSec') {
          // 保持老分区也可被搜索
        }
        const hit = !q || String(sec.textContent || '').toLowerCase().includes(q);
        sec.classList.toggle('ext-search-hide', !hit);
      });
    });
    $('#extSetSearchClear').addEventListener('click', () => {
      const inp = $('#extSetSearch'); if (inp) { inp.value = ''; inp.dispatchEvent(new Event('input')); inp.focus(); }
    });
    const bgFile = $('#extSetBgFile');
    if (bgFile) bgFile.addEventListener('change', e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      if (f.size > 1.2 * 1024 * 1024) { toast('背景图片不能超过 1.2MB（避免设置文件过大）', 3200); e.target.value = ''; return; }
      const fr = new FileReader();
      fr.onload = () => { ext.bgDataUrl = String(fr.result || ''); updateBgPreview(); toast('已选择背景图，点「保存设置」后生效'); };
      fr.onerror = () => toast('读取图片失败');
      fr.readAsDataURL(f);
    });
    $('#extSetAccent').addEventListener('input', e => {
      const c = e.target.value; document.documentElement.style.setProperty('--accent', c);
      document.documentElement.style.setProperty('--accent-soft', hexToRgba(c, document.body.dataset.theme === 'dark' ? 0.2 : 0.12));
    });
    $('#extKbRerankProv').addEventListener('change', toggleRerankFields);
    $('#extVoiceEngine').addEventListener('change', toggleVoiceCloudFields);
  }
  function toggleRerankFields() {
    const p = $('#extKbRerankProv'); const box = $('.ext-rerank-fields');
    if (p && box) box.classList.toggle('ext-dim', p.value === 'local');
  }
  function toggleVoiceCloudFields() {
    const v = $('#extVoiceEngine'); const box = $('.ext-voice-cloud');
    if (v && box) box.classList.toggle('ext-dim', v.value !== 'cloud');
  }
  function updateBgPreview() {
    const prev = $('#extBgPreview');
    if (!prev) return;
    const s = L().S.settings;
    const url = ext.bgDataUrl !== undefined ? ext.bgDataUrl : (s.chat_bg || '');
    if (url) { prev.classList.remove('hidden'); prev.innerHTML = '<img src="' + url + '" alt="背景预览"><span>当前背景图</span>'; }
    else { prev.classList.add('hidden'); prev.innerHTML = ''; }
  }
  function fillSettingsExt() {
    const s = L().S.settings;
    const setVal = (id, v) => { const el = $('#' + id); if (el) el.value = v; };
    const setChk = (id, v) => { const el = $('#' + id); if (el) el.checked = !!v; };
    setVal('extSetLang', s.ui_language || 'zh-CN');
    setVal('extSetAccent', s.accent_color || '#2f6bff');
    setChk('extSetBubble', s.bubble_mode !== 'plain');
    setChk('extSetAvatars', s.show_avatars !== false);
    setVal('extSetFontSize', String(Number(s.font_size) > 0 ? Number(s.font_size) : 14));
    setChk('extSetCodeWrap', !!s.code_wrap);
    setChk('extSetQueue', s.queue_enabled !== false);
    setVal('extSetAutoCompactPrompt', s.auto_compact_prompt || '');
    ext.bgDataUrl = undefined;
    updateBgPreview();

    ext.copilotsDraft = clone(Array.isArray(s.copilots) ? s.copilots : []);
    ext.memDraft = clone(Array.isArray(s.global_memory) ? s.global_memory : []);
    ext.projectsDraft = clone(Array.isArray(s.projects) ? s.projects : []);
    ext.editingCopilot = ''; ext.editingProj = '';
    fillCopilotForm(null);
    renderCopilotDraftList();
    renderMemDraftList();
    renderProjectList();
    renderProjectListSettings();
    setVal('extSoulPersona', s.soul_persona || '');
    setVal('extSoulBoundaries', s.soul_boundaries || '');

    setVal('extBochaKey', s.bocha_api_key || '');
    setChk('extWebFetchOcr', !!s.web_fetch_ocr);

    setVal('extKbRerankProv', s.kb_rerank_provider || 'local');
    setVal('extKbRerankKey', s.kb_rerank_api_key || '');
    setVal('extKbRerankModel', s.kb_rerank_model || '');
    setVal('extKbParser', s.kb_parser || 'builtin');
    setVal('extMineruKey', s.mineru_api_key || '');
    toggleRerankFields();
    fillKbAdvancedSelects();

    setVal('extVoiceEngine', s.voice_engine || 'local');
    setVal('extCloudAsrUrl', s.cloud_asr_url || '');
    setVal('extCloudAsrKey', s.cloud_asr_key || '');
    setVal('extCloudAsrModel', s.cloud_asr_model || '');
    setChk('extAsrCorrect', s.asr_correct !== false);
    toggleVoiceCloudFields();

    setVal('extProxyMode', s.proxy_mode || 'system');
    setVal('extProxyUrl', s.proxy_url || '');
    setChk('extAutoLaunch', !!s.auto_launch);
    setChk('extAutoUpdate', !!s.auto_update);

    const up = $('#extUpdateStatus'); if (up) up.textContent = '';
    refreshSkills();
    loadKbAdv();
    loadUsage();
    loadSysInfo();
  }
  function setupSettingsSearchReset() {
    const inp = $('#extSetSearch');
    if (inp) inp.value = '';
    $$('#settingsModal .modal-body > .set-sec').forEach(sec => sec.classList.remove('ext-search-hide'));
  }
  window.__LAC_ON_OPEN_SETTINGS = function () {
    setupSettingsExt();
    setupSettingsSearchReset();
    fillSettingsExt();
  };
  window.__LAC_COLLECT_SETTINGS = function () {
    const s = L().S.settings;
    const g = id => $('#' + id);
    const val = (id, def) => g(id) ? g(id).value : def;
    const chk = (id, def) => g(id) ? !!g(id).checked : def;
    return {
      ui_language: val('extSetLang', s.ui_language || 'zh-CN') || 'zh-CN',
      accent_color: val('extSetAccent', s.accent_color || '#2f6bff') || '#2f6bff',
      bubble_mode: chk('extSetBubble', s.bubble_mode !== 'plain') ? 'bubble' : 'plain',
      show_avatars: chk('extSetAvatars', s.show_avatars !== false),
      font_size: Number(val('extSetFontSize', s.font_size || 14)) || 14,
      chat_bg: ext.bgDataUrl !== undefined ? ext.bgDataUrl : (s.chat_bg || ''),
      code_wrap: chk('extSetCodeWrap', !!s.code_wrap),
      queue_enabled: chk('extSetQueue', s.queue_enabled !== false),
      auto_compact_prompt: String(val('extSetAutoCompactPrompt', s.auto_compact_prompt || '') || '').trim(),
      copilots: clone(ext.copilotsDraft || []),
      global_memory: clone(ext.memDraft || []),
      projects: clone(ext.projectsDraft || []),
      soul_persona: String(val('extSoulPersona', s.soul_persona || '') || '').trim(),
      soul_boundaries: String(val('extSoulBoundaries', s.soul_boundaries || '') || '').trim(),
      bocha_api_key: String(val('extBochaKey', s.bocha_api_key || '') || '').trim(),
      web_fetch_ocr: chk('extWebFetchOcr', !!s.web_fetch_ocr),
      kb_rerank_provider: val('extKbRerankProv', s.kb_rerank_provider || 'local') || 'local',
      kb_rerank_api_key: String(val('extKbRerankKey', s.kb_rerank_api_key || '') || '').trim(),
      kb_rerank_model: String(val('extKbRerankModel', s.kb_rerank_model || '') || '').trim(),
      kb_parser: val('extKbParser', s.kb_parser || 'builtin') || 'builtin',
      mineru_api_key: String(val('extMineruKey', s.mineru_api_key || '') || '').trim(),
      kb_embed_model: g('extKbEmbed') ? (g('extKbEmbed').value || '') : (s.kb_embed_model || ''),
      kb_vision_model: g('extKbVision') ? (g('extKbVision').value || '') : (s.kb_vision_model || ''),
      voice_engine: val('extVoiceEngine', s.voice_engine || 'local') || 'local',
      cloud_asr_url: String(val('extCloudAsrUrl', s.cloud_asr_url || '') || '').trim(),
      cloud_asr_key: String(val('extCloudAsrKey', s.cloud_asr_key || '') || '').trim(),
      cloud_asr_model: String(val('extCloudAsrModel', s.cloud_asr_model || '') || '').trim(),
      asr_correct: chk('extAsrCorrect', s.asr_correct !== false),
      proxy_mode: val('extProxyMode', s.proxy_mode || 'system') || 'system',
      proxy_url: String(val('extProxyUrl', s.proxy_url || '') || '').trim(),
      auto_launch: chk('extAutoLaunch', !!s.auto_launch),
      auto_update: chk('extAutoUpdate', !!s.auto_update),
    };
  };
  window.__LAC_AFTER_SETTINGS_SAVED = function () {
    ext.bgDataUrl = undefined;
    applyAppearance();
    applyLanguage();
    refreshProjectFilterOptions();
    updateHeader();
    refreshSkills();
    updateCtxEstimate();
  };

  /* ---------- 助手 / 全局记忆 / 项目草稿列表 ---------- */
  function fillCopilotForm(cp) {
    const g = id => $('#' + id);
    if (!g('extCpName')) return;
    ext.editingCopilot = cp ? (cp.id || '') : '';
    g('extCpEditId').value = ext.editingCopilot;
    g('extCpIcon').value = cp ? (cp.icon || '🤖') : '';
    g('extCpName').value = cp ? (cp.name || '') : '';
    g('extCpDesc').value = cp ? (cp.description || '') : '';
    g('extCpPrompt').value = cp ? (cp.prompt || '') : '';
    g('extCpMem').value = cp ? (cp.memory || '') : '';
    const t = $('#extCpFormTitle'); if (t) t.textContent = cp ? '编辑助手：' + (cp.name || '') : '添加新助手';
  }
  function renderCopilotDraftList() {
    const box = $('#extCopilotList');
    if (!box) return;
    const list = ext.copilotsDraft || [];
    if (!list.length) { box.innerHTML = '<div class="ext-empty">还没有助手，点下面表单添加一个。</div>'; return; }
    box.innerHTML = list.map(cp => '<div class="ext-row"><div class="ext-row-main"><b>' + esc(cp.icon || '🤖') + ' ' + esc(cp.name || '助手') + '</b><small>' + esc(String(cp.description || cp.prompt || '').slice(0, 90)) + '</small></div>' +
      '<div class="ext-row-btns"><button type="button" class="btn-ghost small" data-ext-act="cp-edit" data-id="' + esc(cp.id) + '">编辑</button><button type="button" class="btn-ghost small danger" data-ext-act="cp-del" data-id="' + esc(cp.id) + '">删除</button></div></div>').join('');
  }
  function saveCopilotFromForm() {
    const g = id => $('#' + id);
    const name = ($('#extCpName') && $('#extCpName').value || '').trim();
    if (!name) { toast('请填写助手名称'); return; }
    const cp = {
      id: ext.editingCopilot || uid('cp'),
      icon: (($('#extCpIcon') && $('#extCpIcon').value || '').trim() || '🤖').slice(0, 4),
      name: name.slice(0, 30),
      description: ($('#extCpDesc') && $('#extCpDesc').value || '').trim().slice(0, 100),
      prompt: ($('#extCpPrompt') && $('#extCpPrompt').value || '').trim(),
      memory: ($('#extCpMem') && $('#extCpMem').value || '').trim(),
    };
    const i = (ext.copilotsDraft || []).findIndex(x => x.id === cp.id);
    if (i >= 0) ext.copilotsDraft[i] = cp; else { ext.copilotsDraft = ext.copilotsDraft || []; ext.copilotsDraft.push(cp); }
    fillCopilotForm(null);
    renderCopilotDraftList();
    toast('助手已写入草稿列表，点「保存设置」后生效');
  }
  function renderMemDraftList() {
    const box = $('#extMemList');
    if (!box) return;
    const list = ext.memDraft || [];
    if (!list.length) { box.innerHTML = '<div class="ext-empty">还没有全局记忆。</div>'; return; }
    box.innerHTML = list.map((m, i) => '<div class="ext-row"><div class="ext-row-main"><label class="ext-check-line"><input type="checkbox" data-mem-toggle="' + i + '" ' + (m.enabled !== false ? 'checked' : '') + '><span>' + esc(m.text || '') + '</span></label></div>' +
      '<div class="ext-row-btns"><button type="button" class="btn-ghost small danger" data-ext-act="mem-del" data-idx="' + i + '">删除</button></div></div>').join('');
  }
  function addMemDraft() {
    const inp = $('#extMemNew');
    const text = inp ? String(inp.value || '').trim() : '';
    if (!text) { toast('请输入记忆内容'); return; }
    ext.memDraft = ext.memDraft || [];
    ext.memDraft.push({ id: uid('mem'), text: text.slice(0, 300), enabled: true });
    if (inp) inp.value = '';
    renderMemDraftList();
    toast('已添加到全局记忆草稿，点「保存设置」后生效');
  }
  function renderProjectListSettings() {
    const box = $('#extProjListSettings');
    if (!box) return;
    const ps = ext.projectsDraft || [];
    const convs = L().S.conversations || [];
    if (!ps.length) { box.innerHTML = '<div class="ext-empty">还没有项目。</div>'; return; }
    box.innerHTML = ps.map(p => {
      const cnt = convs.filter(c => c.project_id === p.id).length;
      return '<div class="ext-row"><div class="ext-row-main"><b>📁 ' + esc(p.name || '项目') + '</b><small>' + esc(String(p.instructions || '').slice(0, 80) || '无固定指令') + '</small><span class="ext-badge">' + cnt + ' 个对话</span></div>' +
        '<div class="ext-row-btns"><button type="button" class="btn-ghost small" data-ext-act="proj-edit-s" data-id="' + esc(p.id) + '">编辑</button><button type="button" class="btn-ghost small danger" data-ext-act="proj-del-s" data-id="' + esc(p.id) + '">删除</button></div></div>';
    }).join('');
  }
  function addProjectFromForm(nameId, instrId, editId) {
    const name = ($('#' + nameId) && $('#' + nameId).value || '').trim();
    if (!name) { toast('请填写项目名称'); return; }
    const instr = ($('#' + instrId) && $('#' + instrId).value || '').trim();
    const eid = editId && $('#' + editId) ? $('#' + editId).value : '';
    ext.projectsDraft = ext.projectsDraft || [];
    if (eid) {
      const p = ext.projectsDraft.find(x => x.id === eid);
      if (p) { p.name = name.slice(0, 40); p.instructions = instr; }
    } else {
      ext.projectsDraft.push({ id: uid('proj'), name: name.slice(0, 40), instructions: instr });
    }
    if ($('#' + nameId)) $('#' + nameId).value = '';
    if ($('#' + instrId)) $('#' + instrId).value = '';
    if (editId && $('#' + editId)) $('#' + editId).value = '';
    renderProjectList(); renderProjectListSettings();
    persistProjectsDraft();
    toast('项目已保存');
  }

  /* ---------- 知识库高级选项 ---------- */
  async function loadKbAdv() {
    let r;
    try { r = await api().kb_advanced_options(); } catch (e) { r = null; }
    if (r && r.ok) { ext.kbAdv = r; fillKbAdvancedSelects(); }
  }
  function fillKbAdvancedSelects() {
    const r = ext.kbAdv; const s = L().S.settings;
    if (!r) return;
    const emb = $('#extKbEmbed');
    if (emb) {
      const cur = s.kb_embed_model || '';
      const list = Array.isArray(r.embed_models) ? r.embed_models.slice() : [];
      if (cur && !list.includes(cur)) list.unshift(cur);
      emb.innerHTML = '<option value="">默认（qwen3-embedding:0.6b）</option>' + list.map(m => '<option value="' + esc(m) + '">' + esc(m) + '</option>').join('');
      emb.value = cur;
    }
    const vis = $('#extKbVision');
    if (vis) {
      const cur = s.kb_vision_model || '';
      const list = Array.isArray(r.vision_models) ? r.vision_models.slice() : [];
      if (cur && !list.includes(cur)) list.unshift(cur);
      vis.innerHTML = '<option value="">关闭（只用内置 OCR）</option>' + list.map(m => '<option value="' + esc(m) + '">' + esc(m) + '</option>').join('');
      vis.value = cur;
    }
  }

  /* ============================================================
   * 技能中心
   * ============================================================ */
  async function refreshSkills() {
    let r;
    try { r = await api().list_skills(); } catch (e) { r = { ok: false, error: String(e) }; }
    if (!r || !r.ok) { const box = $('#extSkillList'); if (box) box.innerHTML = '<div class="ext-error">读取技能失败：' + esc((r && r.error) || '未知错误') + '</div>'; return; }
    ext.skills = Array.isArray(r.skills) ? r.skills : [];
    ext.skillSources = Array.isArray(r.sources) ? r.sources : [];
    const seen = {};
    ext.skills.forEach(s => { seen[s.id] = true; });
    ext.knownSkills = seen;
    renderSkillList();
    renderSkillMenu($('#input') && /^\/([^\s]{0,24})$/.exec($('#input').value || '') ? RegExp.$1 : '');
  }
  function renderSkillList() {
    const box = $('#extSkillList');
    if (!box) return;
    const srcMap = { builtin: '内置', data: '我的技能', claude: 'Claude Code 目录（只读）', agents: 'agents 目录（只读）' };
    const srcBox = $('#extSkillSources');
    if (srcBox) srcBox.textContent = '已安装 ' + ext.skills.length + ' 个技能' + (ext.skillSources && ext.skillSources.length ? '；可发现目录：' + ext.skillSources.map(s => (s.label || s.path || s)).join(' · ') : '') + '。输入框用 /技能id 调用，例如 /summarize。';
    const order = { data: 0, builtin: 1, claude: 2, agents: 3 };
    const list = ext.skills.slice().sort((a, b) => (order[a.source] === undefined ? 9 : order[a.source]) - (order[b.source] === undefined ? 9 : order[b.source]));
    if (!list.length) { box.innerHTML = '<div class="ext-empty">没有技能，点「新建技能」或导入。</div>'; return; }
    box.innerHTML = list.map(s => {
      const canEdit = !!s.editable;
      const canDelete = s.source === 'data';
      const btns = '<button type="button" class="btn-ghost small" data-ext-act="' + (canEdit ? 'skill-edit' : 'skill-view') + '" data-id="' + esc(s.id) + '">' + (canEdit ? '编辑' : '查看') + '</button>' +
        (canEdit ? '' : '<button type="button" class="btn-ghost small" data-ext-act="skill-view" data-id="' + esc(s.id) + '" title="内置/外部技能只读，可复制为自定义技能再改">复制</button>') +
        (canDelete ? '<button type="button" class="btn-ghost small danger" data-ext-act="skill-delete" data-id="' + esc(s.id) + '">删除</button>' : '');
      return '<div class="ext-skill-card' + (s.enabled ? '' : ' disabled') + '"><div class="ext-skill-ico">' + esc(s.icon || '🧩') + '</div><div class="ext-skill-main"><div class="ext-skill-name"><b>' + esc(s.name || s.id) + '</b><code>/' + esc(s.id) + '</code>' +
        '<span class="ext-badge">' + esc(srcMap[s.source] || s.source || '技能') + '</span>' + (s.category ? '<span class="ext-badge soft">' + esc(s.category) + '</span>' : '') + '</div>' +
        '<small>' + esc(s.description || '（无描述）') + '</small></div><div class="ext-skill-right"><label class="switch-row compact"><span>' + (s.enabled ? '启用' : '停用') + '</span><input type="checkbox" data-skill-toggle="' + esc(s.id) + '" ' + (s.enabled ? 'checked' : '') + '></label>' +
        '<div class="ext-row-btns">' + btns + '</div></div></div>';
    }).join('');
  }
  function openSkillEditor(skill, mode) {
    const isNew = mode === 'new';
    const ro = mode === 'view';
    const sk = skill || { id: '', name: '', description: '', icon: '🧩', category: '自定义', content: '' };
    ext.editingSkillCopy = clone(sk);
    const html = '<div class="ext-hint">' + (isNew ? '新建自定义技能会保存为 数据目录/skills/<id>/SKILL.md。' : (ro ? '内置 / 外部目录技能为只读；可以「复制为自定义技能」后再修改。' : '修改自定义技能会直接写入 数据目录/skills/<id>/SKILL.md。')) +
      ' 在对话里输入 <code>/' + esc(sk.id || '技能id') + '</code> 即可调用。</div>' +
      '<div class="ext-form-grid"><input id="extSkIcon" type="text" maxlength="4" placeholder="图标" value="' + esc(sk.icon || '🧩') + '" ' + (ro ? 'disabled' : '') + '>' +
      '<input id="extSkName" type="text" maxlength="30" placeholder="技能名称" value="' + esc(sk.name || '') + '" ' + (ro ? 'disabled' : '') + '>' +
      '<input id="extSkId" type="text" maxlength="40" placeholder="技能id（英文小写，如 my-skill）" value="' + esc(sk.id || '') + '" ' + (ro || mode === 'edit' ? 'disabled' : '') + '></div>' +
      '<input id="extSkDesc" type="text" maxlength="120" placeholder="一句话描述（技能菜单显示）" value="' + esc(sk.description || '') + '" ' + (ro ? 'disabled' : '') + '>' +
      '<div class="ext-form-grid"><input id="extSkCat" type="text" maxlength="20" placeholder="分类" value="' + esc(sk.category || '自定义') + '" ' + (ro ? 'disabled' : '') + '></div>' +
      '<textarea id="extSkContent" rows="16" placeholder="技能指令内容（告诉模型这个技能要怎么做；可包含步骤、输出格式、注意事项）" ' + (ro ? 'disabled' : '') + '>' + esc(sk.content || '') + '</textarea>';
    let foot = '<button type="button" class="btn-ghost" data-ext-act="ext-close">关闭</button>';
    if (ro) foot += '<button type="button" class="btn-primary" data-ext-act="skill-copy-custom">复制为自定义技能</button>';
    else foot += '<button type="button" class="btn-primary" data-ext-act="skill-save" data-mode="' + esc(mode) + '">保存技能</button>';
    openExtModal((isNew ? '新建技能' : (ro ? '查看技能：' : '编辑技能：')) + (sk.name || ''), html, foot, { wide: true });
  }
  async function saveSkillFromEditor(mode) {
    const name = ($('#extSkName') && $('#extSkName').value || '').trim();
    const content = ($('#extSkContent') && $('#extSkContent').value || '').trim();
    let id = ($('#extSkId') && $('#extSkId').value || '').trim();
    if (!name) { toast('请填写技能名称'); return; }
    if (!content) { toast('请填写技能指令内容'); return; }
    if (mode === 'new' && !id) id = '';
    let r;
    try {
      r = await api().save_skill({ id: id, name: name, icon: (($('#extSkIcon') && $('#extSkIcon').value || '').trim() || '🧩'), description: ($('#extSkDesc') && $('#extSkDesc').value || '').trim(), category: ($('#extSkCat') && $('#extSkCat').value || '').trim() || '自定义', content: content });
    } catch (e) { r = { ok: false, error: String(e) }; }
    if (!r || !r.ok) { toast('保存技能失败：' + ((r && r.error) || '未知错误'), 3600); return; }
    closeExtModal();
    await refreshSkills();
    toast('技能已保存：/' + (r.id || id));
  }
  async function importSkillFolder() {
    toast('请在弹出的窗口中选择技能文件夹…');
    let r; try { r = await api().import_skill_folder(); } catch (e) { r = { ok: false, error: String(e) }; }
    if (!r || r.canceled) return;
    if (!r.ok) { toast('导入失败：' + ((r && r.error) || '未知错误'), 3600); return; }
    await refreshSkills();
    toast('已导入 ' + (r.imported || []).length + ' 个技能：' + (r.imported || []).join('、'), 3200);
  }
  async function importSkillGithub() {
    const inp = $('#extSkillGhUrl');
    const url = inp ? String(inp.value || '').trim() : '';
    if (!url) { toast('请输入 GitHub 仓库地址'); return; }
    const btn = $('[data-ext-act="skill-import-github"]');
    if (btn) { btn.disabled = true; btn.textContent = '下载导入中…'; }
    let r; try { r = await api().import_skill_github(url); } catch (e) { r = { ok: false, error: String(e) }; }
    if (btn) { btn.disabled = false; btn.textContent = '从 GitHub 导入'; }
    if (!r || !r.ok) { toast('GitHub 导入失败：' + ((r && r.error) || '未知错误'), 4200); return; }
    if (inp) inp.value = '';
    await refreshSkills();
    toast('已从 GitHub 导入 ' + (r.imported || []).length + ' 个技能', 3200);
  }

  /* ============================================================
   * 用量统计
   * ============================================================ */
  async function loadUsage() {
    let r; try { r = await api().usage_stats(); } catch (e) { r = null; }
    if (r && r.ok) { ext.usage = r; renderUsage(r); }
    else { const box = $('#extUsageBox'); if (box) box.innerHTML = '<div class="ext-error">读取用量失败：' + esc((r && r.error) || '未知错误') + '</div>'; }
  }
  function renderUsage(r) {
    const box = $('#extUsageBox');
    if (!box) return;
    const t = r.total || {};
    const req = Number(t.requests) || 0, pt = Number(t.prompt_tokens) || 0, ct = Number(t.completion_tokens) || 0, ca = Number(t.cached_tokens) || 0;
    let html = '<div class="ext-usage-cards"><div class="ext-usage-card"><span>总请求</span><b>' + fmtNum(req) + '</b></div>' +
      '<div class="ext-usage-card"><span>输入 Tokens</span><b>' + fmtNum(pt) + '</b></div>' +
      '<div class="ext-usage-card"><span>输出 Tokens</span><b>' + fmtNum(ct) + '</b></div>' +
      '<div class="ext-usage-card"><span>命中缓存</span><b>' + fmtNum(ca) + '</b></div></div>';
    const bm = r.by_model || {};
    const bmKeys = Object.keys(bm).sort((a, b) => (Number(bm[b].total_tokens || 0) - Number(bm[a].total_tokens || 0)));
    html += '<div class="ext-sub-title">按模型</div>';
    if (!bmKeys.length) html += '<div class="ext-empty">暂无记录。完成一次回答后会自动记录用量。</div>';
    else html += '<table class="ext-table"><thead><tr><th>模型</th><th>请求</th><th>输入</th><th>输出</th></tr></thead><tbody>' + bmKeys.slice(0, 20).map(k => {
      const v = bm[k] || {};
      return '<tr><td>' + esc(k) + '</td><td>' + fmtNum(v.requests) + '</td><td>' + fmtNum(v.prompt_tokens) + '</td><td>' + fmtNum(v.completion_tokens) + '</td></tr>';
    }).join('') + '</tbody></table>';
    const bp = r.by_provider || {}; const bpKeys = Object.keys(bp);
    if (bpKeys.length) html += '<div class="ext-sub-title">按服务商</div><table class="ext-table"><thead><tr><th>服务商</th><th>请求</th><th>输入</th><th>输出</th></tr></thead><tbody>' + bpKeys.map(k => {
      const v = bp[k] || {};
      return '<tr><td>' + esc(k) + '</td><td>' + fmtNum(v.requests) + '</td><td>' + fmtNum(v.prompt_tokens) + '</td><td>' + fmtNum(v.completion_tokens) + '</td></tr>';
    }).join('') + '</tbody></table>';
    const bd = r.by_day || {}; const bdKeys = Object.keys(bd).sort().slice(-14);
    if (bdKeys.length) {
      const dayVals = {};
      let maxDay = 1;
      bdKeys.forEach(k => {
        const v = bd[k] || {};
        const tt = (Number(v.prompt_tokens) || 0) + (Number(v.completion_tokens) || 0);
        dayVals[k] = tt; if (tt > maxDay) maxDay = tt;
      });
      html += '<div class="ext-sub-title">最近使用天数</div><div class="ext-day-bars">' + bdKeys.map(k => {
        const tt = dayVals[k] || 0;
        const pct = Math.min(100, Math.max(2, Math.round(tt / maxDay * 100)));
        return '<div class="ext-day-row"><span>' + esc(k) + '</span><div class="ext-day-track"><i style="width:' + pct + '%"></i></div><b>' + fmtNum(tt) + '</b></div>';
      }).join('') + '</div>';
    }
    const rec = Array.isArray(r.recent) ? r.recent.slice(-8).reverse() : [];
    if (rec.length) {
      html += '<div class="ext-sub-title">最近记录</div><div class="ext-recent">' + rec.map(x => '<div class="ext-recent-row"><span>' + esc(x.time || '') + '</span><span>' + esc(x.model || '') + '</span><span>入 ' + fmtNum(x.prompt_tokens) + ' / 出 ' + fmtNum(x.completion_tokens) + '</span></div>').join('') + '</div>';
    }
    box.innerHTML = html;
  }

  /* ============================================================
   * 系统信息
   * ============================================================ */
  async function loadSysInfo() {
    let r; try { r = await api().ext_system_info(); } catch (e) { r = null; }
    if (r && r.ok) { ext.sysInfo = r; }
    const box = $('#extSysInfo');
    if (box) {
      if (!r || !r.ok) box.innerHTML = '<div class="ext-hint">系统信息不可用</div>';
      else box.innerHTML = '<div class="ext-sys-row"><span>版本</span><b>v' + esc(r.version || '') + '</b></div><div class="ext-sys-row"><span>系统</span><b>' + esc(r.os || '') + '</b></div><div class="ext-sys-row"><span>Python</span><b>' + esc(r.python || '') + '</b></div><div class="ext-sys-row"><span>数据目录</span><b>' + esc(r.data_dir || '') + '</b></div><div class="ext-sys-row"><span>运行模式</span><b>' + (r.portable ? 'U 盘便携 / 便携工作区' : '本机安装') + '</b></div>';
    }
  }
  function showShortcuts() {
    const rows = [
      ['Enter', '发送消息'], ['Shift + Enter', '输入框内换行'], ['Ctrl + K', '新建对话'],
      ['Ctrl + F', '在当前对话内搜索'], ['长按空格 1 秒', '开始语音输入，松开结束'], ['Esc', '关闭弹窗 / 取消搜索 / 取消录音'],
      ['点击/长按? 输入 /', '在消息开头输入 /技能id 调用技能（如 /summarize）'], ['F1', '打开本快捷键说明'],
    ];
    openExtModal('快捷键说明', '<table class="ext-table"><thead><tr><th>按键</th><th>功能</th></tr></thead><tbody>' + rows.map(r => '<tr><td><kbd>' + esc(r[0]) + '</kbd></td><td>' + esc(r[1]) + '</td></tr>').join('') + '</tbody></table>');
  }

  /* ============================================================
   * 外观 & 语言
   * ============================================================ */
  function applyAppearance() {
    if (!L()) return;
    const s = L().S.settings || {};
    const root = document.documentElement;
    const accent = s.accent_color || '#2f6bff';
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-2', accent);
    root.style.setProperty('--accent-soft', hexToRgba(accent, document.body.dataset.theme === 'dark' ? 0.2 : 0.12));
    document.body.classList.toggle('ext-plain-bubble', s.bubble_mode === 'plain');
    document.body.classList.toggle('ext-no-avatars', s.show_avatars === false);
    document.body.classList.toggle('ext-code-wrap', !!s.code_wrap);
    root.style.setProperty('--ext-chat-font-size', (Number(s.font_size) || 14) + 'px');
    const wrap = $('#messagesWrap');
    if (wrap) {
      if (s.chat_bg) {
        const ov = document.body.dataset.theme === 'dark' ? 'rgba(18,22,30,.86)' : 'rgba(255,255,255,.86)';
        wrap.style.backgroundImage = 'linear-gradient(' + ov + ',' + ov + '), url("' + s.chat_bg + '")';
        wrap.style.backgroundSize = 'cover';
        wrap.style.backgroundPosition = 'center';
        wrap.classList.add('has-chat-bg');
      } else {
        wrap.style.backgroundImage = ''; wrap.classList.remove('has-chat-bg');
      }
    }
    try { if (window.mermaid && window.mermaid.initialize) window.mermaid.initialize({ startOnLoad: false, securityLevel: 'loose', theme: document.body.dataset.theme === 'dark' ? 'dark' : 'default' }); } catch (e) { /* ignore */ }
  }
  window.__LAC_APPLY_APPEARANCE = applyAppearance;

  // 轻量界面翻译（仅翻译框架文字，不翻译消息内容与用户对话标题）
  const EN_DICT = {
    '设置': 'Settings', '新对话': 'New Chat', '搜索历史对话（标题 / 内容）…': 'Search chats (title / content)…',
    '全部项目': 'All projects', '未归项目': 'No project', '归档': 'Archive', '项目': 'Projects', '话题': 'Topics', '分支': 'Branches', '助手': 'Assistant',
    '对话模型': 'Chat Model', '模型管理': 'Model Manager', '推理与隐私': 'Inference & Privacy', '导入 GGUF 模型': 'Import GGUF Model',
    '知识库': 'Knowledge Base', '联网搜索 API': 'Web Search API', '第三方大模型': 'Third-party LLMs', '语音输入': 'Voice Input',
    '工作模式（Agent）': 'Work Mode (Agent)', '诊断、更新与提示词模板': 'Diagnostics, Updates & Templates',
    '界面与外观': 'Interface & Appearance', '助手搭档与全局记忆': 'Assistants & Global Memory', '技能中心（Skills）': 'Skills Center',
    '知识库高级选项': 'Knowledge Base Advanced', '搜索与网页抓取扩展': 'Search & Web Fetch Extensions', '语音输入增强': 'Voice Enhancements',
    'Token 用量统计': 'Token Usage', '数据备份与导入导出': 'Backup & Import/Export', '系统与更新': 'System & Updates',
    '保存设置': 'Save Settings', '取消': 'Cancel', '关闭': 'Close', '保存': 'Save', '删除': 'Delete', '编辑': 'Edit', '查看': 'View',
    '复制': 'Copy', '重试': 'Retry', '重新生成': 'Regenerate', '发送': 'Send', '停止生成': 'Stop', '模板': 'Templates', '技能': 'Skills',
    '思考 开': 'Think On', '思考 关': 'Think Off', '联网 开': 'Web On', '联网 关': 'Web Off', '工作 开': 'Work On', '工作 关': 'Work Off',
    '纯 CPU 开': 'CPU Only On', '纯 CPU 关': 'CPU Only Off', '性能': 'Monitor', '今天': 'Today', '昨天': 'Yesterday', '7 天内': 'Last 7 days', '更早': 'Earlier',
    '管理技能生态…': 'Manage skills…', '立即下载并安装更新': 'Download & install update', '查看快捷键': 'Shortcuts', '反馈问题（打开 GitHub Issues）': 'Report issue (GitHub)',
    '导出完整备份（.zip）': 'Export full backup (.zip)', '从备份恢复…': 'Restore backup…', '导出全部对话 JSON': 'Export all chats JSON', '导出当前对话': 'Export current chat',
    '导入对话文件（Chatbox / DeepSeek / LAC）': 'Import chats (Chatbox / DeepSeek / LAC)', '开始压缩（调用当前模型）': 'Start summarizing', '应用压缩': 'Apply summary',
    '＋ 新建技能': '＋ New Skill', '导入技能文件夹…': 'Import folder…', '打开技能目录': 'Open skills folder', '从 GitHub 导入': 'Import from GitHub',
    '管理助手…': 'Manage assistants…', '切换': 'Switch', '当前': 'Current', '当前话题': 'Current topic', '＋ 在这个话题下新建对话': '＋ New chat in this topic',
    '助手搭档': 'Assistant', '所属项目': 'Project', '对话名称': 'Chat name', '对话提示词': 'Chat prompt', '对话设置': 'Chat Settings',
    '刷新统计': 'Refresh', '重置统计': 'Reset', '刷新': 'Refresh', '清除背景': 'Clear background', '选择图片…': 'Choose image…',
  };
  const i18nReg = new WeakMap();
  function translateString(s) {
    if (!s) return s;
    const lead = (/^\s*/.exec(s) || [''])[0], trail = (/\s*$/.exec(s) || [''])[0];
    const core = s.trim();
    if (!core) return s;
    let en = EN_DICT[core];
    if (!en) {
      const rules = [
        [/^新对话$/, 'New Chat'], [/^对话设置$/, 'Chat Settings'], [/^(\d+) 条消息$/, '$1 messages'],
        [/^已归档 · (.+)$/, 'Archived · $1'], [/^待发送队列 (\d+) 条（当前回答结束后自动发送）$/, 'Queued ($1) · auto-send after current answer'],
        [/^上下文约 (.+)$/, 'Context ~$1'], [/^助手$/, 'Assistant'], [/^技能（点击插入.*$/, 'Skills (click to insert)'],
        [/^再点一次确认删除$/, 'Click again to confirm'], [/^确认删除？$/, 'Confirm delete?'],
        [/^已启用(.+)$/, 'Enabled$1'], [/^停用$/, 'Disabled'], [/^启用$/, 'Enabled'],
        [/^保存技能$/, 'Save skill'], [/^保存助手$/, 'Save assistant'], [/^保存项目$/, 'Save project'],
      ];
      for (const [re, rep] of rules) { if (re.test(core)) { en = core.replace(re, rep); break; } }
    }
    if (!en || en === core) return s;
    return lead + en + trail;
  }
  function applyLanguage() {
    const lang = (L().S.settings && L().S.settings.ui_language) || 'zh-CN';
    const en = lang === 'en';
    const root = document.body;
    const skipSel = '#msgList, #messages, .messages, .conv-item .c-title, .ext-skill-main small, .ext-row-main small, .ext-viewer-text, #extSetSearch, input, textarea';
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest('#msgList, #messages, .conv-item .c-title, .ext-viewer-text, textarea, option')) return NodeFilter.FILTER_REJECT;
        if (p.closest('[data-no-i18n]')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    let n; while ((n = walker.nextNode())) nodes.push(n);
    for (const node of nodes) {
      let rec = i18nReg.get(node);
      if (en) {
        if (!rec) {
          const orig = node.nodeValue;
          const tr = translateString(orig);
          if (tr !== orig) { rec = { zh: orig, en: tr }; i18nReg.set(node, rec); }
          else i18nReg.set(node, { zh: orig, en: orig });
        }
        if (rec && rec.en && node.nodeValue !== rec.en) node.nodeValue = rec.en;
      } else if (rec && node.nodeValue !== rec.zh) {
        node.nodeValue = rec.zh;
      }
    }
    // placeholder 翻译
    $$('input[placeholder], textarea[placeholder]').forEach(el => {
      const p = el.getAttribute('placeholder') || '';
      if (en) {
        if (el.dataset.zhPh === undefined) el.dataset.zhPh = p;
        const tr = translateString(p);
        if (tr && tr !== p) el.setAttribute('placeholder', tr);
      } else if (el.dataset.zhPh !== undefined) {
        el.setAttribute('placeholder', el.dataset.zhPh); delete el.dataset.zhPh;
      }
    });
  }
  let langTimer = null;
  function scheduleLanguage() {
    if (langTimer) return;
    langTimer = setTimeout(() => { langTimer = null; try { applyLanguage(); } catch (e) { /* ignore */ } }, 300);
  }

  /* ============================================================
   * Markdown 增强：KaTeX / Mermaid / highlight.js
   * ============================================================ */
  function enhanceRoot(root) {
    if (!root) root = document;
    // 数学公式
    $$('.math-fallback', root).forEach(el => {
      if (el.dataset.mathDone) return;
      if (window.katex) {
        try {
          window.katex.render(el.getAttribute('data-tex') || '', el, { displayMode: el.getAttribute('data-display') === '1', throwOnError: false, strict: 'ignore' });
          el.dataset.mathDone = '1';
          el.classList.remove('math-fallback');
        } catch (e) { /* 保留原文显示 */ }
      }
    });
    // Mermaid
    $$('.code-block', root).forEach(block => {
      const code = block.querySelector('code.language-mermaid');
      if (!code) return;
      if (block.dataset.mermaidReplaced) return;
      block.dataset.mermaidReplaced = '1';
      const raw = code.textContent || '';
      const div = document.createElement('div');
      div.className = 'ext-mermaid';
      div.textContent = raw;
      block.replaceWith(div);
      if (window.mermaid && window.mermaid.run) {
        try {
          window.mermaid.run({ nodes: [div] }).then(() => {
            try {
              const svg = div.querySelector('svg');
              if (svg) {
                const r = svg.getBoundingClientRect();
                if (r.width > 900) { svg.style.maxWidth = '100%'; svg.style.height = 'auto'; }
              }
            } catch (e2) { /* ignore */ }
          }).catch(err => {
            div.className = 'ext-mermaid ext-mermaid-error';
            div.textContent = 'Mermaid 渲染失败：' + (err && err.message ? err.message : err) + '\n\n' + raw;
          });
        } catch (e) { div.className = 'ext-mermaid ext-mermaid-error'; div.textContent = 'Mermaid 初始化失败：' + e; }
      } else {
        div.classList.add('ext-mermaid-pending');
      }
    });
    // 代码高亮
    if (window.hljs) {
      $$('.code-block pre code', root).forEach(el => {
        if (el.dataset.hlDone) return;
        const cls = Array.from(el.classList).find(c => c.indexOf('language-') === 0);
        const lang = cls ? cls.slice(9) : '';
        try {
          if (lang && window.hljs.getLanguage && window.hljs.getLanguage(lang)) {
            el.innerHTML = window.hljs.highlight(el.textContent || '', { language: lang, ignoreIllegals: true }).value;
            el.classList.add('hljs');
          } else {
            window.hljs.highlightElement(el);
          }
          el.dataset.hlDone = '1';
        } catch (e) { /* ignore */ }
      });
    }
  }
  let enhanceTimer = null;
  function enhanceAllDebounced() {
    if (enhanceTimer) return;
    enhanceTimer = setTimeout(() => { enhanceTimer = null; try { enhanceRoot($('#msgList') || document); } catch (e) { /* ignore */ } }, 120);
  }
  function setupObservers() {
    const list = $('#msgList');
    if (!list) return;
    const mo = new MutationObserver(() => { enhanceAllDebounced(); scheduleLanguage(); });
    mo.observe(list, { childList: true, subtree: true, characterData: true });
    const mo2 = new MutationObserver(() => { scheduleLanguage(); updateHeader(); });
    const sidebar = $('#convList'); if (sidebar) mo2.observe(sidebar, { childList: true });
    const mo3 = new MutationObserver(() => { scheduleLanguage(); });
    const modal = $('#settingsModal'); if (modal) mo3.observe(modal, { childList: true, subtree: true, characterData: true });
    const cm = $('#convModal'); if (cm) mo3.observe(cm, { childList: true, subtree: true, characterData: true });
    // 每 2 秒刷新上下文估算与头部计数（渲染函数在 app.js 内部调用时也能跟上）
    setInterval(() => { try { updateHeader(); updateCtxEstimate(); } catch (e) { /* ignore */ } }, 2000);
  }

  /* ============================================================
   * 全局事件：data-ext-act 点击分发
   * ============================================================ */
  async function onDocClick(e) {
    if (!L()) return;
    // 知识库查看原文
    const kv = e.target.closest('.kb-view-btn, [data-kb-view]');
    if (kv) { e.preventDefault(); e.stopPropagation(); openKbViewer(kv); return; }
    const b = e.target.closest('[data-ext-act]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const act = b.getAttribute('data-ext-act');
    const id = b.getAttribute('data-id') || '';
    switch (act) {
      case 'ext-close': closeExtModal(); break;
      case 'accent': {
        const c = b.getAttribute('data-color') || '#2f6bff';
        const inp = $('#extSetAccent'); if (inp) { inp.value = c; inp.dispatchEvent(new Event('input')); }
        break;
      }
      case 'appearance-bg-pick': { const f = $('#extSetBgFile'); if (f) f.click(); break; }
      case 'appearance-bg-clear': { ext.bgDataUrl = ''; const f = $('#extSetBgFile'); if (f) f.value = ''; updateBgPreview(); toast('已清除背景图，点「保存设置」后生效'); break; }

      case 'skill-refresh': await refreshSkills(); toast('技能列表已刷新', 1600); break;
      case 'skill-open-dir': { let r; try { r = await api().open_skills_dir(); } catch (err) { r = { ok: false, error: String(err) }; } if (r && r.ok) toast('已打开技能目录'); else toast('打开失败：' + ((r && r.error) || '未知错误')); break; }
      case 'skill-import-folder': await importSkillFolder(); break;
      case 'skill-import-github': await importSkillGithub(); break;
      case 'skill-new': openSkillEditor(null, 'new'); break;
      case 'skill-view': { const sk = (ext.skills || []).find(x => x.id === id); if (sk) openSkillEditor(sk, 'view'); break; }
      case 'skill-edit': { const sk = (ext.skills || []).find(x => x.id === id); if (sk) openSkillEditor(sk, 'edit'); break; }
      case 'skill-copy-custom': {
        const sk = ext.editingSkillCopy; if (!sk) break;
        openSkillEditor({ id: '', name: (sk.name || sk.id) + '（自定义）', icon: sk.icon || '🧩', description: sk.description || '', category: sk.category || '自定义', content: sk.content || '' }, 'new');
        break;
      }
      case 'skill-save': await saveSkillFromEditor(b.getAttribute('data-mode') || 'new'); break;
      case 'skill-delete': {
        const sk = (ext.skills || []).find(x => x.id === id); if (!sk) break;
        if (!window.confirm('确定删除自定义技能「' + (sk.name || id) + '」吗？会删除 数据目录/skills/' + id + ' 目录。')) break;
        let r; try { r = await api().delete_skill(id); } catch (err) { r = { ok: false, error: String(err) }; }
        if (!r || !r.ok) { toast('删除失败：' + ((r && r.error) || '未知错误')); break; }
        await refreshSkills(); toast('已删除技能');
        break;
      }

      case 'cp-edit': { const cp = (ext.copilotsDraft || []).find(x => x.id === id); if (cp) fillCopilotForm(cp); break; }
      case 'cp-del': { if (!window.confirm('从草稿列表删除这个助手？点「保存设置」后生效。')) break; ext.copilotsDraft = (ext.copilotsDraft || []).filter(x => x.id !== id); if (ext.editingCopilot === id) fillCopilotForm(null); renderCopilotDraftList(); break; }
      case 'cp-cancel': fillCopilotForm(null); break;
      case 'cp-save': saveCopilotFromForm(); break;
      case 'mem-add': addMemDraft(); break;
      case 'mem-del': { const i = Number(b.getAttribute('data-idx')); if (isFinite(i)) { ext.memDraft.splice(i, 1); renderMemDraftList(); } break; }

      case 'proj-add': addProjectFromForm('extProjName', 'extProjInstr', 'extProjEditId'); break;
      case 'proj-cancel': { if ($('#extProjName')) $('#extProjName').value = ''; if ($('#extProjInstr')) $('#extProjInstr').value = ''; if ($('#extProjEditId')) $('#extProjEditId').value = ''; break; }
      case 'proj-edit': { const p = (ext.projectsDraft || []).find(x => x.id === id); if (p) { $('#extProjName').value = p.name || ''; $('#extProjInstr').value = p.instructions || ''; $('#extProjEditId').value = p.id || ''; } break; }
      case 'proj-del': { if (!window.confirm('删除这个项目？（项目内对话不会删除，只会变为未归项目）')) break; ext.projectsDraft = (ext.projectsDraft || []).filter(x => x.id !== id); renderProjectList(); renderProjectListSettings(); persistProjectsDraft(); break; }
      case 'proj-add-s': addProjectFromForm('extProjNameS', 'extProjInstrS', 'extProjEditIdS'); break;
      case 'proj-cancel-s': { const a = $('#extProjNameS'), c = $('#extProjInstrS'), d = $('#extProjEditIdS'); if (a) a.value = ''; if (c) c.value = ''; if (d) d.value = ''; break; }
      case 'proj-edit-s': { const p = (ext.projectsDraft || []).find(x => x.id === id); if (p) { const a = $('#extProjNameS'), c = $('#extProjInstrS'), d = $('#extProjEditIdS'); if (a) a.value = p.name || ''; if (c) c.value = p.instructions || ''; if (d) d.value = p.id || ''; } break; }
      case 'proj-del-s': { if (!window.confirm('删除这个项目？（项目内对话不会删除）')) break; ext.projectsDraft = (ext.projectsDraft || []).filter(x => x.id !== id); renderProjectList(); renderProjectListSettings(); persistProjectsDraft(); break; }

      case 'usage-refresh': await loadUsage(); toast('用量统计已刷新', 1500); break;
      case 'usage-reset': { if (!window.confirm('确定重置全部 Token 用量统计吗？此操作不可撤销。')) break; let r; try { r = await api().usage_reset(); } catch (err) { r = { ok: false, error: String(err) }; } if (r && r.ok) { await loadUsage(); toast('已重置用量统计'); } else toast('重置失败：' + ((r && r.error) || '未知错误')); break; }

      case 'data-backup': { toast('正在打包备份，请在弹窗里选择保存位置…', 2400); let r; try { r = await api().export_full_backup(true); } catch (err) { r = { ok: false, error: String(err) }; } if (r && r.canceled) break; if (r && r.ok) toast('完整备份已保存（' + fmtNum(r.size || 0) + ' 字节）', 3000); else toast('备份失败：' + ((r && r.error) || '未知错误'), 3600); break; }
      case 'data-restore': { if (!window.confirm('从备份恢复会覆盖当前设置、对话与知识库索引（恢复前会自动备份当前核心文件）。确定继续吗？')) break; let r; try { r = await api().restore_backup(); } catch (err) { r = { ok: false, error: String(err) }; } if (!r || r.canceled) break; if (!r.ok) { toast('恢复失败：' + ((r && r.error) || '未知错误'), 4200); break; } toast('恢复成功，正在重新加载界面…', 3000); setTimeout(() => location.reload(), 900); break; }
      case 'data-export-all': { let r; try { r = await api().export_conversations_json(null); } catch (err) { r = { ok: false, error: String(err) }; } if (r && r.ok) toast('已导出全部对话 JSON'); else if (r && !r.canceled) toast('导出失败：' + ((r && r.error) || '未知错误')); break; }
      case 'data-export-current': { const conv = L().currentConv(); if (!conv) { toast('当前没有对话'); break; } let r; try { r = await api().export_conversations_json(conv.id); } catch (err) { r = { ok: false, error: String(err) }; } if (r && r.ok) toast('已导出当前对话'); else if (r && !r.canceled) toast('导出失败：' + ((r && r.error) || '未知错误')); break; }
      case 'data-import': { toast('请选择要导入的对话 JSON 文件…', 2000); let r; try { r = await api().import_chat_file(); } catch (err) { r = { ok: false, error: String(err) }; } if (!r || r.canceled) break; if (!r.ok) { toast('导入失败：' + ((r && r.error) || '未知错误'), 4200); break; } toast('已导入 ' + (r.imported || 0) + ' 个对话，正在刷新界面…', 3000); setTimeout(() => location.reload(), 900); break; }
      case 'data-error-report': { let r; try { r = await api().open_error_report(); } catch (err) { r = { ok: false, error: String(err) }; } if (r && r.ok) toast('已在浏览器打开 GitHub Issues 新建页'); else toast('打开失败：' + ((r && r.error) || '未知错误')); break; }

      case 'sys-update-download': {
        if (!window.confirm('将检查更新并下载安装包（安装程序启动后 LAC 可能会退出，建议先保存正在编辑的内容）。确定继续吗？')) break;
        const st = $('#extUpdateStatus'); if (st) st.textContent = '正在检查更新并获取安装包信息…';
        b.disabled = true;
        let r; try { r = await api().download_and_install_update(); } catch (err) { r = { ok: false, error: String(err) }; }
        b.disabled = false;
        if (!r || !r.ok) { if (st) st.textContent = '更新失败：' + ((r && r.error) || '未知错误'); toast('更新失败：' + ((r && r.error) || '未知错误'), 4200); }
        else { if (st) st.textContent = '安装程序已启动（版本 ' + (r.version || '') + '），正在静默安装…'; toast('更新安装程序已启动', 3200); }
        break;
      }
      case 'shortcuts-show': showShortcuts(); break;

      case 'compact-run': await runCompact(); break;
      case 'compact-apply': applyCompact(); break;
      case 'conv-clear-compact': clearConvCompact(); break;

      case 'branch-restore': restoreBranch(id); break;
      case 'branch-del': if (window.confirm('删除这个回答分支？')) deleteBranch(id); break;
      case 'topic-new': newTopic(); break;
      case 'topic-go': goTopic(id); break;
      case 'copilot-set': setCopilot(id); break;
      case 'copilot-manage': {
        closeExtModal();
        if (L().openSettings) L().openSettings();
        setTimeout(() => { const sec = $('#extSecAssistant'); if (sec) sec.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 160);
        break;
      }
      default: break;
    }
  }

  /* ============================================================
   * 全局 change / input 事件
   * ============================================================ */
  async function onDocChange(e) {
    if (!L()) return;
    const t = e.target;
    if (!t) return;
    if (t.matches('[data-skill-toggle]')) {
      const id = t.getAttribute('data-skill-toggle');
      let r; try { r = await api().toggle_skill(id, !!t.checked); } catch (err) { r = { ok: false, error: String(err) }; }
      if (!r || !r.ok) { toast('切换技能失败：' + ((r && r.error) || '未知错误')); t.checked = !t.checked; return; }
      await refreshSkills();
      toast(t.checked ? '已启用技能 /' + id : '已停用技能 /' + id, 1600);
      return;
    }
    if (t.matches('[data-mem-toggle]')) {
      const i = Number(t.getAttribute('data-mem-toggle'));
      if (ext.memDraft && ext.memDraft[i]) ext.memDraft[i].enabled = !!t.checked;
      return;
    }
  }

  /* ============================================================
   * 初始化
   * ============================================================ */
  function init() {
    ensureExtModal();
    setupSidebar();
    setupHeader();
    setupComposer();
    setupSettingsExt();
    setupObservers();
    document.addEventListener('click', onDocClick, false);
    document.addEventListener('change', onDocChange, false);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        const m = $('#extModal');
        if (m && !m.classList.contains('hidden')) { e.preventDefault(); e.stopPropagation(); closeExtModal(); return; }
        const sm = $('#skillMenu');
        if (sm && !sm.classList.contains('hidden')) { setSkillMenuOpen(false); ext.slashOpen = false; }
      }
      if (e.key === 'F1') {
        e.preventDefault();
        if ($('#settingsModal') && !$('#settingsModal').classList.contains('hidden')) { showShortcuts(); return; }
        showShortcuts();
      }
    }, true);
    applyAppearance();
    applyLanguage();
    refreshProjectFilterOptions();
    updateHeader();
    renderQueue();
    updateCtxEstimate();
    refreshSkills();
    loadKbAdv();
    renderSkillMenu('');
    try { enhanceRoot($('#msgList') || document); } catch (e) { /* ignore */ }
    applyLanguage();
  }

  function waitStart() {
    if (ext.ready) return;
    if (window.__LAC && window.__LAC.S && window.__LAC.S.booted && window.pywebview && window.pywebview.api) {
      ext.ready = true;
      try { init(); } catch (e) { console.error('LAC ext init failed', e); toast('扩展界面初始化失败：' + e, 4200); }
      return;
    }
    setTimeout(waitStart, 180);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', waitStart);
  else waitStart();
})();
