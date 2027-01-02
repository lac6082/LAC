/* ============================================================
 * QwenTalk — 前端逻辑（类豆包风格 · 本地语音对话）
 * ============================================================ */
(function () {
  'use strict';

  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const api = () => window.pywebview.api;

  const ASR_OPTIONS = [
    { id: 'frozenlab/qwen3-asr:0.6b', label: 'Qwen3-ASR 0.6B · 固定模型（约 1GB 显存）' },
  ];

  const DEFAULT_SETTINGS = {
    ollama_url: 'http://127.0.0.1:11434',
    chat_model: '',
    temperature: 0.7,
    system_prompt: '你是一个乐于助人的中文 AI 助手。回答准确、清晰，必要时使用 Markdown 排版。',
    asr_model: 'frozenlab/qwen3-asr:0.6b',
    mic_device: null,
    auto_send: false,
    theme: 'light',
    show_thinking: true,
    enable_thinking: true, // 深度思考开关（顶部「思考」按钮）
    web_search: true, // 联网搜索开关（顶部「联网」按钮）
    web_search_api_key: '', // 联网搜索 API Key（LangSearch）；留空 = 使用内置 Bing + 360 联网搜索
    web_freshness: 'noLimit', // 联网搜索时间筛选（LangSearch 生效）
    web_site: '', // 联网搜索限定站点（可选，如 gov.cn）
    cpu_only: false, // 纯 CPU 推理开关（顶部知识库右边的「纯 CPU」按钮）
    work_mode: false, // 工作模式开关（顶部「工作」按钮）：Agent 工具调用，读写工作文件夹
    work_dir: '', // 工作文件夹；留空 = 程序所在目录（D:\APP）
    work_allow_cmd: false, // 是否允许运行 PowerShell 命令（设置里开启）
    work_confirm: true, // 改动类操作前先让用户确认
    // ---- 第三方大模型 API（直连服务商，只填服务商 + 密钥；与后端 THIRD_API_PRESETS 保持一致）----
    third_apis: [], // [{id, preset, name, base_url, api_key, models}]；preset=custom 时才用 base_url
    // ---- 知识库与对话记忆 ----
    memory_mode: 'hybrid', // context=纯上下文；hybrid=上下文+历史对话库；history=纯历史对话库
    knowledge_bases: [],   // 后端维护的知识库列表
    active_kb_ids: [],     // 顶部「知识库」按钮当前勾选的外部知识库 id
    kb_ignore_dirs: '',    // 知识库额外忽略的文件夹名（逗号分隔）
    kb_max_file_mb: 80,    // 知识库单文件大小上限（MB）
    kb_exts: '',           // 知识库只读取这些扩展名（逗号分隔，留空=全部支持类型）
    web_provider: 'auto',  // 搜索策略：auto/langsearch/builtin/tavily/serper/searxng
    tavily_api_key: '',
    serper_api_key: '',
    searxng_url: '',
    web_query_rewrite: true,
    kb_hybrid: true,
    model_params: {},      // 每个模型的专属参数 {model: {temperature, num_ctx, system_prompt}}
    model_keep_alive: '15m',
    idle_unload_minutes: 0,
    auto_cpu_fallback: true,
    cpu_threads: 0,
    pinned_models: [],
    auto_preload_models: [],
    block_third_api: false,
    warn_third_api: true,
    prompt_templates: [],
    export_include_thinking: false,
    export_include_sources: false,
    auto_check_update: true,
  };

  // 常见第三方大模型服务商：接口地址内置，用户不用填地址
  const TP_PRESETS = [
    { id: 'deepseek', name: 'DeepSeek（深度求索）', base: 'https://api.deepseek.com/v1', hint: 'deepseek-chat, deepseek-reasoner' },
    { id: 'dashscope', name: '通义千问（阿里云百炼）', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', hint: 'qwen-plus, qwen-max, qwen-turbo' },
    { id: 'moonshot', name: 'Kimi（月之暗面）', base: 'https://api.moonshot.cn/v1', hint: 'kimi-latest, moonshot-v1-8k' },
    { id: 'zhipu', name: '智谱 GLM（BigModel）', base: 'https://open.bigmodel.cn/api/paas/v4', hint: 'glm-4-plus, glm-4-flash, glm-4-air' },
    { id: 'siliconflow', name: '硅基流动 SiliconFlow', base: 'https://api.siliconflow.cn/v1', hint: 'deepseek-ai/DeepSeek-V3, Qwen/Qwen2.5-72B-Instruct' },
    { id: 'ark', name: '豆包 · 火山方舟', base: 'https://ark.cn-beijing.volces.com/api/v3', hint: '推理接入点 ID，如 ep-2025xxxx-xxxx' },
    { id: 'openai', name: 'OpenAI', base: 'https://api.openai.com/v1', hint: 'gpt-4o, gpt-4o-mini' },
    { id: 'hunyuan', name: '腾讯混元', base: 'https://api.hunyuan.cloud.tencent.com/v1', hint: 'hunyuan-turbos-latest, hunyuan-large' },
    { id: 'baichuan', name: '百川智能', base: 'https://api.baichuan-ai.com/v1', hint: 'Baichuan4, Baichuan3-Turbo' },
    { id: 'minimax', name: 'MiniMax', base: 'https://api.minimax.chat/v1', hint: 'abab6.5s-chat' },
    { id: 'stepfun', name: '阶跃星辰 StepFun', base: 'https://api.stepfun.com/v1', hint: 'step-2-16k, step-1-8k' },
    { id: 'custom', name: '自定义（自己填接口地址）', base: '', hint: '模型名，逗号分隔' },
  ];
  function tpPreset(id) {
    return TP_PRESETS.find(p => p.id === id) || TP_PRESETS[TP_PRESETS.length - 1];
  }

  const STORE_KEY = 'qwentalk.ui.v1'; // 仅存侧边栏折叠状态等 UI 偏好

  const S = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    conversations: [],
    currentId: null,
    models: [],
    mics: [],
    ollamaAlive: false,
    streaming: false,
    recording: false,
    transcribing: false,
    recSource: null,
    recTimer: null,
    recStartTs: 0,
    recAutoStop: null,
    pulling: null,
    booted: false,
    saveTimer: null,
    stickBottom: true, // 是否跟随流式输出自动滚到底部（用户向上滚后置 false）
    asrInfo: null, // 后端 asr_info()：auto 模式下按对话模型体量匹配出的语音模型
    asrWarm: null, // 后端 asr_warm_status()：语音模型是否已经载入 GPU（loading/ready/error）
    delArmedId: null, // 删除对话的第一下：进入「确认删除？」状态，再点一次才真删
    delTimer: null,
    msgSelMode: false, // 消息批量删除模式（像相册批量选图）：点消息上的「删除」进入
    msgSelIds: new Set(),
    convEditingId: null, // 对话设置弹窗正在编辑哪个对话
    convModeBefore: 'hybrid', // 打开对话设置前的记忆模式（取消时恢复）
    pendingFiles: [], // 输入框里还没发送的导入文件（图片 / 文档 / 工作模式文件）
    ctxLimits: {}, // 模型 key -> 后端算出的 {max_tokens, recommended_tokens, ...}
    ctxLimitPending: {}, // 模型 key -> Promise（避免并发重复请求）
    kbBusy: false, // 正在添加/重建知识库
    kbMenuOpen: false,
    kbPollTimer: null, // 知识库生成进度轮询
    embedPresent: null, // 向量模型是否已安装
    embedModel: '',
    sidebarPrefCollapsed: false, // 宽屏下用户偏好的侧栏折叠状态（窄窗口自动折叠不改它）
    sidebarReady: false,
    convQuery: '', // 侧边栏历史对话搜索关键词
    editingMsgId: null, // 正在编辑重发的用户消息 id
    vramInfo: null, // {vram_total_mb, vram_free_mb} 用于模型菜单显存适配提示
    convFavOnly: false, // 侧边栏只看收藏
    convFind: { open: false, q: '', ids: [], idx: -1 },
    tplDraft: [], // 设置弹窗里正在编辑的提示词模板副本
    modelAdvice: {}, // model key -> 后端 model_advice 结果
    diagResult: null,
    mpDraft: null, // 设置弹窗里正在编辑的「模型专属参数」副本
    mpDraftPrevModel: '',
  };

  const DEFAULT_CONV_WINDOW = 8192; // 兜底值：拿不到后端上限时使用
  const FALLBACK_CTX_LIMIT = { max_tokens: 8192, recommended_tokens: 4096, note: '' };

  /* ---------------- DOM refs ---------------- */
  const appEl = $('#app');
  const convListEl = $('#convList');
  const welcomeEl = $('#welcome');
  const msgListEl = $('#msgList');
  const messagesEl = $('#messages');
  const msgRailEl = $('#msgRail');
  const msgRailTrackEl = $('#msgRailTrack');
  const sideScrimEl = $('#sideScrim');
  const msgSelBar = $('#msgSelBar');
  const msgSelCount = $('#msgSelCount');
  const btnMsgSelAll = $('#btnMsgSelAll');
  const btnMsgSelCancel = $('#btnMsgSelCancel');
  const btnMsgSelDelete = $('#btnMsgSelDelete');
  const chatTitleEl = $('#chatTitle');
  const modelSelect = $('#modelSelect');
  const modelPill = $('#modelPill');
  const modelBtn = $('#modelBtn');
  const modelBtnName = $('#modelBtnName');
  const modelMenu = $('#modelMenu');
  const inputEl = $('#input');
  const btnSend = $('#btnSend');
  const btnStop = $('#btnStop');
  const btnImport = $('#btnImport');
  const attachList = $('#attachList');
  const micBtn = $('#micBtn');
  const voicePanel = $('#voicePanel');
  const vpRec = $('#vpRec');
  const vpTrans = $('#vpTrans');
  const vpTransText = $('#vpTransText');
  const vpTimer = $('#vpTimer');
  const footInfo = $('#footInfo');
  const settingsModal = $('#settingsModal');
  const convModal = $('#convModal');
  const convNameEl = $('#convName');
  const convPromptEl = $('#convPrompt');
  const convWindowEl = $('#convWindow');
  const convWinStatEl = $('#convWinStat');
  const convLimitInfoEl = $('#convLimitInfo');
  const convLimitMetaEl = $('#convLimitMeta');
  const convPresetRow = $('#convPresetRow');
  const toastEl = $('#toast');
  const ollamaStatus = $('#ollamaStatus');
  const asrCard = $('#asrCard');
  const asrDot = $('#asrDot');
  const asrStatusText = $('#asrStatusText');
  const asrProgress = $('#asrProgress');
  const asrBarFill = $('#asrBarFill');
  const asrPct = $('#asrPct');
  const btnDownloadAsr = $('#btnDownloadAsr');
  const setAsrModel = $('#setAsrModel');
  const setChatModel = $('#setChatModel');
  const setMic = $('#setMic');
  // 第三方大模型设置控件
  const tpListEl = $('#tpList');
  const btnAddTp = $('#btnAddTp');
  const btnTestApi = $('#btnTestApi');
  const apiTestResult = $('#apiTestResult');
  // 设置 -> 导入 GGUF 模型
  const ggufImportSec = $('#ggufImportSec');
  const ggufStorageNote = $('#ggufStorageNote');
  const ggufShareLinks = $('#ggufShareLinks');
  const ggufDropZone = $('#ggufDropZone');
  const btnPickGgufFiles = $('#btnPickGgufFiles');
  const btnPickGgufFolder = $('#btnPickGgufFolder');
  // 知识库与对话记忆
  const btnKb = $('#btnKb');
  const kbWrap = $('#kbWrap');
  const kbMenu = $('#kbMenu');
  const kbListEl = $('#kbList');
  const kbNewNameEl = $('#kbNewName');
  const btnPickKbFolder = $('#btnPickKbFolder');
  let ggufPollTimer = null;
  let ggufPollInFlight = false;
  let ggufLastDoneModel = '';
  let ggufLogsSig = '';

  /* ---------------- 性能监测（右侧面板） ---------------- */
  const MON = { timer: null, busy: false, hist: [], data: null, visible: true };

  function fmtMBtoGB(mb) { return (Number(mb || 0) / 1024); }

  function expiresLeftText(iso, cpuMode) {
    if (!iso) return '';
    const t = Date.parse(iso);
    if (isNaN(t)) return '';
    const diff = (t - Date.now()) / 1000;
    if (diff <= 0) return '';
    const store = cpuMode ? '内存' : '显存';
    if (diff > 365 * 86400) return cpuMode ? '常驻内存（不会自动释放）' : '常驻显存（不会自动释放）'; // keep_alive = -1
    if (diff < 120) return `约 ${Math.round(diff)} 秒后释放${store}`;
    if (diff < 3600) return `约 ${Math.round(diff / 60)} 分钟后释放${store}`;
    return `约 ${(diff / 3600).toFixed(1)} 小时后释放${store}`;
  }

  function setMonitorVisible(v, silent) {
    MON.visible = !!v;
    const apiMode = typeof isApiModel === 'function' && isApiModel(currentModel());
    appEl.classList.toggle('monitor-off', !MON.visible || apiMode);
    const btn = $('#btnMonitor');
    if (btn) btn.classList.toggle('on', MON.visible);
    if (!silent) saveUiPrefs({ monitor: MON.visible });
    if (MON.visible && !apiMode) {
      startMonitor();
      requestAnimationFrame(() => drawChart());
    } else {
      stopMonitor();
    }
  }

  function startMonitor() {
    if (MON.timer) return;
    pollMonitor();
    MON.timer = setInterval(pollMonitor, 1200);
  }

  function stopMonitor() {
    if (MON.timer) {
      clearInterval(MON.timer);
      MON.timer = null;
    }
  }

  async function pollMonitor() {
    if (MON.busy || !MON.visible || isApiModel(currentModel())) return;
    MON.busy = true;
    let s;
    try { s = await api().gpu_stats(); } catch (e) { s = { ok: false, error: String(e) }; }
    MON.busy = false;
    if (!MON.visible) return;
    MON.data = s;
    renderMonitor(s);
  }

  function fmtEtaText(sec) {
    if (sec == null) return '';
    sec = Math.max(0, Math.round(sec));
    if (sec <= 1) return '即将加载完成';
    if (sec < 60) return `预计 ${sec} 秒后加载完毕`;
    const m = Math.floor(sec / 60), s = sec % 60;
    if (m < 60) return s ? `预计 ${m} 分 ${s} 秒后加载完毕` : `预计 ${m} 分钟后加载完毕`;
    return `预计约 ${(sec / 3600).toFixed(1)} 小时后加载完毕`;
  }

  function renderLoadingModels(s, cpuMode) {
    const box = $('#monLoading');
    const cnt = $('#monLoadCount');
    if (!box) return;
    const list = (s && s.loading) || [];
    if (cnt) cnt.textContent = list.length + ' 个';
    if (!list.length) {
      const where = cpuMode ? '内存' : '显存';
      box.innerHTML = `<div class="mm-empty">当前没有正在加载的模型<small>模型载入${where}时会显示在这里，并给出预计剩余时间</small></div>`;
      return;
    }
    box.innerHTML = list.map(m => {
      const isAsr = m.kind === 'asr';
      const tag = `<span class="mm-tag${isAsr ? ' asr' : ''}">${isAsr ? '语音模型' : '对话模型'}</span>`;
      const eta = fmtEtaText(m.eta);
      const pct = m.percent == null ? 0 : Math.max(2, Math.min(100, m.percent));
      const sizeGB = (m.size || 0) / 1073741824;
      const elapsed = Math.max(0, Math.round(m.elapsed || 0));
      const speedTxt = (m.speed_mbps != null && m.speed_mbps > 0)
        ? ` · 实测 ${Number(m.speed_mbps).toFixed(1)} MB/s` : '';
      const pctTxt = m.percent == null ? '' : ` · 已读取 ${Math.min(99, Math.round(m.percent))}%`;
      const sizeTxt = sizeGB > 0 ? ` · 模型 ${sizeGB.toFixed(1)} GB` : '';
      return `<div class="mm-item loading">
        <div class="mm-ico">${AI_LOGO}</div>
        <div class="mm-main">
          <div class="mm-name">${esc(m.model)}${tag}</div>
          <div class="mm-progress"><div class="mm-progress-fill${isAsr ? ' asr' : ''}" style="width:${pct}%"></div></div>
          <div class="mm-meta"><b class="mm-eta">${esc(eta || '正在实测加载速度…')}</b></div>
          <div class="mm-meta">已加载 ${elapsed} 秒${speedTxt}${pctTxt}${sizeTxt}</div>
        </div>
      </div>`;
    }).join('');
  }

  function setMonitorModeLabels(cpuMode) {
    const set = (id, txt) => { const el = $('#' + id); if (el) el.textContent = txt; };
    set('monLabelUtil', cpuMode ? 'CPU 利用率' : 'GPU 利用率');
    set('monLabelMem', cpuMode ? '内存占用' : '显存占用');
    set('monLabelPower', cpuMode ? 'CPU 功耗' : '功耗');
    set('monLabelTemp', cpuMode ? 'CPU 风扇' : '温度');
    set('monModelsTitle', cpuMode ? '内存中的模型' : '显存中的大模型');
    set('monLegendUtil', cpuMode ? 'CPU 利用率' : '利用率');
    set('monLegendPower', cpuMode ? 'CPU 功耗' : '功耗');
    const appsSec = $('#monAppsSec');
    if (appsSec) appsSec.classList.toggle('hidden', cpuMode);
    const procSec = $('#monMemProcSec');
    if (procSec) procSec.classList.toggle('hidden', !cpuMode);
  }

  function renderMemProcesses(mp) {
    const box = $('#monProcs');
    if (!box) return;
    const countEl = $('#monProcCount');
    const hintEl = $('#monProcHint');
    const list = (mp && mp.processes) || [];
    if (!mp || mp.ok === false) {
      if (countEl) countEl.textContent = '--';
      if (hintEl) hintEl.textContent = '已排除系统必要进程、LAC 本身和 Ollama 服务';
      box.innerHTML = `<div class="mm-empty bad">读取程序列表失败${mp && mp.error ? '：' + esc(mp.error) : ''}</div>`;
      return;
    }
    if (countEl) countEl.textContent = list.length + ' 个';
    if (hintEl) {
      const total = Number(mp.listed_mb || 0);
      const pct = Number(mp.listed_percent || 0);
      const totalTxt = total >= 1024 ? (total / 1024).toFixed(1) + ' GB' : Math.round(total) + ' MB';
      const pctTxt = pct >= 10 ? pct.toFixed(0) + '%' : pct.toFixed(1) + '%';
      hintEl.textContent = `共占用 ${totalTxt}（占内存 ${pctTxt}）；已排除系统必要进程、LAC 和 Ollama`;
    }
    if (!list.length) {
      box.innerHTML = '<div class="mm-empty">没有可关闭的非系统程序<small>当前内存主要被系统或 Ollama 模型占用</small></div>';
      return;
    }
    box.innerHTML = list.map(p => {
      const mb = Number(p.memory_mb || 0);
      const pct = Number(p.memory_percent || 0);
      const memTxt = mb >= 1024 ? (mb / 1024).toFixed(2) + ' GB' : Math.round(mb) + ' MB';
      const pctTxt = pct >= 10 ? pct.toFixed(0) + '%' : (pct >= 1 ? pct.toFixed(1) + '%' : pct.toFixed(2) + '%');
      const cnt = Number(p.count || 0) > 1 ? ` <span class="mon-proc-cnt">×${Number(p.count)}</span>` : '';
      return `<div class="mon-proc-row">
        <div class="mon-proc-main">
          <div class="mon-proc-name" title="${esc(p.exe || p.name || '')}">${esc(p.name || '')}${cnt}</div>
          <div class="mon-proc-meta">${memTxt} · 占内存 <b>${pctTxt}</b></div>
        </div>
        <button type="button" class="mon-proc-kill" data-proc-kill="${esc(p.name || '')}" title="结束这个程序并释放内存">结束</button>
      </div>`;
    }).join('');
  }

  function renderCpuMonitor(s) {
    const live = $('#monLive');
    const c = s && s.cpu;
    if (!s || !s.ok || !c) {
      live.className = 'mon-live bad';
      ['monUtil', 'monMem', 'monPower', 'monTemp'].forEach(id => { const el = $('#' + id); if (el) el.textContent = '--'; });
      ['monUtilBar', 'monMemBar', 'monPowerBar', 'monTempBar'].forEach(id => { const el = $('#' + id); if (el) el.style.width = '0%'; });
      $('#monGpuName').textContent = (s && s.error) ? '读取失败：' + s.error : '无法读取 CPU 状态';
      $('#monModels').innerHTML = `<div class="mm-empty bad">读取 CPU 状态失败${s && s.error ? '：' + esc(s.error) : ''}</div>`;
      $('#monModelCount').textContent = '--';
      const ab = $('#btnCpuAdmin');
      if (ab) ab.classList.toggle('hidden', !!(s && s.is_admin));
      renderMemProcesses(s && s.mem_processes);
      return;
    }
    live.className = 'mon-live ok';
    const adminBtn = $('#btnCpuAdmin');
    if (adminBtn) adminBtn.classList.toggle('hidden', !!(c.sensor_ok || c.is_admin));
    const coreTxt = c.cores ? ` · ${c.cores} 核 ${c.threads} 线程` : (c.threads ? ` · ${c.threads} 线程` : '');
    $('#monGpuName').textContent = (c.name || 'CPU') + coreTxt + ' · 纯 CPU 推理';

    // CPU 利用率
    const util = Math.min(100, Math.max(0, c.util == null ? 0 : Number(c.util)));
    $('#monUtil').innerHTML = Math.round(util) + '<span>%</span>';
    $('#monUtilBar').style.width = util + '%';
    $('#monUtilSub').textContent = (c.cores ? `${c.cores} 核 ${c.threads} 线程` : 'CPU') + ' · 模型在内存中运行';

    // 内存占用
    const memTotal = Number(c.mem_total_mb || 0);
    const memUsed = Number(c.mem_used_mb || 0);
    const memPct = c.mem_percent == null ? 0 : Number(c.mem_percent);
    $('#monMem').innerHTML = (memUsed / 1024).toFixed(1) + '<span>GB</span>';
    $('#monMemBar').style.width = Math.min(100, Math.max(0, memPct)) + '%';
    $('#monMemSub').textContent = '共 ' + (memTotal / 1024).toFixed(0) + ' GB · 已用 ' + Math.round(memPct) + '%';

    // CPU 功耗
    const pw = (c.power == null || isNaN(Number(c.power))) ? null : Number(c.power);
    const pl = Number(c.power_limit || 125) || 125;
    if (pw == null) {
      $('#monPower').innerHTML = '--';
      $('#monPowerBar').style.width = '0%';
      $('#monPowerSub').textContent = c.is_admin ? '当前传感器读不到 CPU 功耗' : '点上方按钮以管理员重启后可读取 CPU 功耗';
    } else {
      $('#monPower').innerHTML = pw.toFixed(1) + '<span>W</span>';
      $('#monPowerBar').style.width = Math.min(100, Math.max(0, pw / pl * 100)) + '%';
      $('#monPowerSub').textContent = c.power_estimated
        ? '按占用率估算（非传感器）'
        : ('参考上限 ' + pl.toFixed(0) + ' W · ' + Math.round(pw / pl * 100) + '%');
    }

    // CPU 风扇（主显示转速；传感器不可用时显示 --）
    const temp = (c.temp == null || isNaN(Number(c.temp))) ? null : Number(c.temp);
    const tempTxt = temp == null ? 'CPU 温度 --' : `CPU 温度 ${Math.round(temp)} °C`;
    if (c.fan != null && !isNaN(Number(c.fan))) {
      const fan = Math.max(0, Number(c.fan));
      $('#monTemp').innerHTML = Math.round(fan) + '<span>RPM</span>';
      $('#monTempBar').style.width = Math.min(100, fan / 2000 * 100) + '%';
      $('#monTempSub').textContent = tempTxt + ' · 风扇转速';
    } else if (c.fan_percent != null && !isNaN(Number(c.fan_percent))) {
      const fp = Math.max(0, Math.min(100, Number(c.fan_percent)));
      $('#monTemp').innerHTML = Math.round(fp) + '<span>%</span>';
      $('#monTempBar').style.width = fp + '%';
      $('#monTempSub').textContent = tempTxt + ' · 风扇';
    } else {
      $('#monTemp').innerHTML = '--';
      $('#monTempBar').style.width = '0%';
      $('#monTempSub').textContent = tempTxt + (c.is_admin ? ' · 当前传感器读不到风扇' : ' · 点上方按钮以管理员重启后可读取风扇');
    }

    // 历史趋势（保留最近 60 个采样点）
    MON.hist.push({ u: util, p: pw == null ? 0 : Math.min(100, pw / pl * 100) });
    if (MON.hist.length > 60) MON.hist.shift();
    drawChart();

    // 内存中的模型（来自 Ollama /api/ps；纯 CPU 模式下 size_vram 为 0，模型常驻内存）
    const models = s.models || [];
    $('#monModelCount').textContent = models.length + ' 个';
    if (!models.length) {
      let hint = '发送消息或语音输入后，Ollama 会把模型载入内存';
      if (!s.ollama_alive) hint = 'Ollama 未连接';
      $('#monModels').innerHTML = `<div class="mm-empty">内存中暂无已加载的模型<small>${esc(hint)}</small></div>`;
    } else {
      const cur = currentModel();
      $('#monModels').innerHTML = models.map(m => {
        const totalBytes = Number(m.size || 0);
        const vramBytes = Number(m.size_vram || 0);
        let ramBytes = Math.max(0, totalBytes - vramBytes);
        if (ramBytes <= 0) ramBytes = totalBytes;
        const ramGB = ramBytes / 1073741824;
        const sizeGB = totalBytes / 1073741824;
        const share = memTotal ? (ramBytes / 1048576 / memTotal * 100) : 0;
        const isCur = m.name === cur;
        const isAsr = /asr/i.test(m.name || '');
        const tags = (isAsr ? '<span class="mm-tag asr">语音模型 · 常驻内存</span>' : '')
          + (isCur ? '<span class="mm-tag">当前对话模型</span>' : '');
        const left = expiresLeftText(m.expires_at, true);
        return `<div class="mm-item${isCur ? ' active' : ''}">
          <div class="mm-ico">${AI_LOGO}</div>
          <div class="mm-main">
            <div class="mm-name">${esc(m.name)}${tags}</div>
            <div class="mm-meta">内存 ${ramGB.toFixed(1)} GB（占内存 ${share.toFixed(0)}%）· 模型 ${sizeGB.toFixed(1)} GB${left ? ' · ' + left : ''}</div>
          </div>
        </div>`;
      }).join('');
    }
    renderMemProcesses(s.mem_processes);
  }

  function renderMonitor(s) {
    const cpuMode = !!(s && s.cpu_only);
    renderLoadingModels(s, cpuMode);
    setMonitorModeLabels(cpuMode);
    if (cpuMode) { renderCpuMonitor(s); return; }
    const live = $('#monLive');
    const g = s && s.gpu;
    if (!s || !s.ok || !g) {
      live.className = 'mon-live bad';
      ['monUtil', 'monMem', 'monPower', 'monTemp'].forEach(id => { const el = $('#' + id); if (el) el.textContent = '--'; });
      ['monUtilBar', 'monMemBar', 'monPowerBar', 'monTempBar'].forEach(id => { const el = $('#' + id); if (el) el.style.width = '0%'; });
      $('#monGpuName').textContent = (s && s.error) ? '读取失败：' + s.error : '无法读取显卡状态';
      $('#monModels').innerHTML = `<div class="mm-empty bad">读取显卡状态失败${s && s.error ? '：' + esc(s.error) : ''}</div>`;
      $('#monModelCount').textContent = '--';
      $('#monApps').textContent = '--';
      return;
    }
    live.className = 'mon-live ok';
    $('#monGpuName').textContent = g.name + (s.gpu_count > 1 ? ' · GPU ' + g.index : '');

    // GPU 利用率
    const util = Math.min(100, Math.max(0, g.util_gpu == null ? 0 : g.util_gpu));
    $('#monUtil').innerHTML = Math.round(util) + '<span>%</span>';
    $('#monUtilBar').style.width = util + '%';
    $('#monUtilSub').textContent = '控制器 ' + (g.util_mem == null ? '--' : Math.round(g.util_mem) + '%') + (g.pstate ? ' · ' + g.pstate : '');

    // 显存
    const memTotal = g.mem_total || 8192;
    const memUsed = g.mem_used || 0;
    const memPct = memTotal ? (memUsed / memTotal * 100) : 0;
    $('#monMem').innerHTML = (memUsed / 1024).toFixed(1) + '<span>GB</span>';
    $('#monMemBar').style.width = Math.min(100, memPct) + '%';
    $('#monMemSub').textContent = '共 ' + (memTotal / 1024).toFixed(0) + ' GB · 已用 ' + memPct.toFixed(0) + '%';

    // 功耗
    const pw = g.power == null ? 0 : g.power;
    const pl = g.power_limit == null ? 0 : g.power_limit;
    $('#monPower').innerHTML = pw.toFixed(1) + '<span>W</span>';
    $('#monPowerBar').style.width = pl ? Math.min(100, pw / pl * 100) + '%' : '0%';
    $('#monPowerSub').textContent = '上限 ' + (pl ? pl.toFixed(0) + ' W' : '--') + (pl ? ' · ' + Math.round(pw / pl * 100) + '%' : '');

    // 温度
    const temp = g.temp == null ? 0 : g.temp;
    $('#monTemp').innerHTML = Math.round(temp) + '<span>°C</span>';
    $('#monTempBar').style.width = Math.min(100, Math.max(0, temp)) + '%';
    $('#monTempSub').textContent = '风扇 ' + (g.fan == null ? '--' : Math.round(g.fan) + '%');

    // 历史趋势（保留最近 60 个采样点）
    MON.hist.push({ u: util, p: pl ? Math.min(100, pw / pl * 100) : 0 });
    if (MON.hist.length > 60) MON.hist.shift();
    drawChart();

    // 显存中的大模型（来自 Ollama /api/ps）
    const models = s.models || [];
    $('#monModelCount').textContent = models.length + ' 个';
    if (!models.length) {
      let hint = '发送消息或语音输入后，Ollama 会把模型载入显存';
      if (!s.ollama_alive) hint = 'Ollama 未连接';
      else if (memPct > 60) hint = '当前显存占用较高，但不是 Ollama 加载的模型';
      $('#monModels').innerHTML = `<div class="mm-empty">显存中暂无已加载的模型<small>${esc(hint)}</small></div>`;
    } else {
      const cur = currentModel();
      $('#monModels').innerHTML = models.map(m => {
        const vramGB = (m.size_vram || 0) / 1073741824;
        const sizeGB = (m.size || 0) / 1073741824;
        const share = memTotal ? ((m.size_vram || 0) / 1048576 / memTotal * 100) : 0;
        const isCur = m.name === cur;
        const isAsr = /asr/i.test(m.name || '');
        const tags = (isAsr ? '<span class="mm-tag asr">语音模型 · 常驻显存</span>' : '')
          + (isCur ? '<span class="mm-tag">当前对话模型</span>' : '');
        const left = expiresLeftText(m.expires_at, false);
        return `<div class="mm-item${isCur ? ' active' : ''}">
          <div class="mm-ico">${AI_LOGO}</div>
          <div class="mm-main">
            <div class="mm-name">${esc(m.name)}${tags}</div>
            <div class="mm-meta">显存 ${vramGB.toFixed(1)} GB（占显存 ${share.toFixed(0)}%）· 模型 ${sizeGB.toFixed(1)} GB${left ? ' · ' + left : ''}</div>
          </div>
        </div>`;
      }).join('');
    }

    // 其他占用 GPU 的进程
    const apps = (s.apps || []).filter(a => a && a.name);
    if (!apps.length) {
      $('#monApps').textContent = '暂无其他使用 GPU 的进程';
    } else {
      $('#monApps').innerHTML = apps.slice(0, 6).map(a =>
        `<div class="mon-app-row"><span>${esc(a.name)}</span><span>${a.memory != null ? Math.round(a.memory) + ' MB' : 'PID ' + esc(a.pid)}</span></div>`
      ).join('');
    }
  }

  function drawChart() {
    const c = $('#monChart');
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const w = Math.max(120, Math.floor(rect.width) - 4);
    const h = 72;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const n = 60, padX = 2, padY = 6;
    const xAt = i => padX + (i / (n - 1)) * (w - padX * 2);
    const yAt = v => padY + (1 - Math.min(100, Math.max(0, v)) / 100) * (h - padY * 2);

    ctx.strokeStyle = 'rgba(140,150,170,.18)';
    ctx.lineWidth = 1;
    [0, 50, 100].forEach(v => {
      ctx.beginPath(); ctx.moveTo(0, yAt(v)); ctx.lineTo(w, yAt(v)); ctx.stroke();
    });

    const hist = MON.hist;
    if (!hist.length) return;
    const arr = new Array(n).fill(null);
    const off = n - hist.length;
    hist.forEach((pt, i) => { arr[off + i] = pt; });

    function series(key, color, fill) {
      ctx.beginPath();
      let started = false, firstI = -1, lastI = -1;
      arr.forEach((pt, i) => {
        if (!pt) return;
        const x = xAt(i), y = yAt(pt[key]);
        if (!started) { ctx.moveTo(x, y); started = true; firstI = i; } else ctx.lineTo(x, y);
        lastI = i;
      });
      ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.stroke();
      if (fill && firstI >= 0) {
        ctx.lineTo(xAt(lastI), h - padY);
        ctx.lineTo(xAt(firstI), h - padY);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      }
    }
    series('u', '#4c7dff', 'rgba(76,125,255,.12)');
    series('p', '#f59e0b', null);

    const last = arr[n - 1];
    if (last) {
      ctx.beginPath();
      ctx.arc(xAt(n - 1), yAt(last.u), 2.6, 0, Math.PI * 2);
      ctx.fillStyle = '#4c7dff';
      ctx.fill();
    }
  }

  /* ============================================================
   * 小工具
   * ============================================================ */
  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms || 2600);
  }

  function fmtSize(bytes) {
    if (!bytes) return '';
    const gb = bytes / 1024 / 1024 / 1024;
    return gb >= 1 ? gb.toFixed(1) + ' GB' : Math.round(bytes / 1024 / 1024) + ' MB';
  }

  function fmtTime(ts) {
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  }

  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
        return;
      }
    } catch (e) { /* ignore */ }
    fallbackCopy(text);
  }
  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    } catch (e) { /* ignore */ }
  }

  /* ============================================================
   * Markdown 渲染（轻量 · 流式安全）
   * ============================================================ */
  function inlineMd(s) {
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" data-link="$2">$1</a>');
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" data-link="$2">$2</a>');
    return s;
  }

  const BLOCK_START = /^(#{1,4})\s+|^\s*([-*+]\s+|\d+[.)]\s+|>\s?)/;

  function renderTextBlocks(text) {
    const lines = String(text || '').split('\n');
    let out = '';
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }

      let m = line.match(/^(#{1,4})\s+(.*)$/);
      if (m) {
        const lv = Math.min(m[1].length + 1, 4);
        out += `<h${lv}>${inlineMd(esc(m[2]))}</h${lv}>`;
        i++;
        continue;
      }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out += '<hr/>'; i++; continue; }

      if (/^\s*>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          buf.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out += `<blockquote>${renderTextBlocks(buf.join('\n'))}</blockquote>`;
        continue;
      }

      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
          i++;
        }
        out += '<ul>' + items.map(t => `<li>${inlineMd(esc(t))}</li>`).join('') + '</ul>';
        continue;
      }

      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
          i++;
        }
        out += '<ol>' + items.map(t => `<li>${inlineMd(esc(t))}</li>`).join('') + '</ol>';
        continue;
      }

      // 普通段落
      const para = [line];
      i++;
      while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])) {
        para.push(lines[i]);
        i++;
      }
      out += `<p>${para.map(t => inlineMd(esc(t))).join('<br/>')}</p>`;
    }
    return out;
  }

  function mdToHtml(src) {
    let raw = String(src || '');
    // 数学公式保护：先替换为占位符，避免 Markdown 转义破坏反斜杠/花括号；渲染后由 ext.js 用 KaTeX 排版
    const mathStore = [];
    raw = raw.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)/g, (mm, a, b, c) => {
      const tex = (a !== undefined ? a : (b !== undefined ? b : c)) || '';
      const disp = (a !== undefined || b !== undefined) ? '1' : '0';
      const idx = mathStore.length;
      mathStore.push({ tex, disp });
      return '@@LAC_MATH_' + idx + '@@';
    });
    const parts = raw.split('```');
    let out = '';
    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 0) {
        out += renderTextBlocks(parts[i]);
      } else {
        let code = parts[i];
        let lang = '';
        const nl = code.indexOf('\n');
        if (nl >= 0) {
          lang = code.slice(0, nl).trim();
          code = code.slice(nl + 1);
        }
        const safeLang = String(lang || '').replace(/[^a-zA-Z0-9_+#.-]/g, '').toLowerCase();
        out += `<div class="code-block"><div class="code-head"><span class="code-lang">${esc(lang || '代码')}</span><span class="code-btns"><button class="code-copy" type="button" data-act="copycode">复制</button><button class="code-copy" type="button" data-act="savecode">保存</button><button class="code-copy" type="button" data-act="savecodework" title="保存到工作文件夹的「代码」子目录">工作夹</button></span></div><pre><code${safeLang ? ` class="language-${esc(safeLang)}"` : ''}>${esc(code.replace(/\n$/, ''))}</code></pre></div>`;
      }
    }
    if (mathStore.length) {
      out = out.replace(/@@LAC_MATH_(\d+)@@/g, (mm, idx) => {
        const it = mathStore[Number(idx)];
        if (!it) return '';
        const cls = it.disp === '1' ? 'math-fallback math-display' : 'math-fallback';
        return `<span class="${cls}" data-tex="${esc(it.tex)}" data-display="${it.disp}">${esc(it.tex)}</span>`;
      });
    }
    return out;
  }

  /* ============================================================
   * 主题 & 本地 UI 偏好
   * ============================================================ */
  function loadUiPrefs() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveUiPrefs(patch) {
    try {
      const cur = loadUiPrefs();
      Object.assign(cur, patch || {});
      localStorage.setItem(STORE_KEY, JSON.stringify(cur));
    } catch (e) { /* ignore */ }
  }

  function applyTheme() {
    const theme = S.settings.theme === 'dark' ? 'dark' : 'light';
    document.body.dataset.theme = theme;
    if (window.__LAC_APPLY_APPEARANCE) {
      try { window.__LAC_APPLY_APPEARANCE(); } catch (e) { /* ignore */ }
    }
  }

  /* ---------------- 响应式布局：窄窗口自动收起侧栏，宽屏恢复用户偏好 ---------------- */
  function isNarrowLayout() { return window.innerWidth <= 960; }
  function setSidebarCollapsed(v, persist) {
    appEl.classList.toggle('collapsed', !!v);
    if (persist) {
      S.sidebarPrefCollapsed = !!v;
      saveUiPrefs({ collapsed: !!v });
    }
  }
  function applyResponsiveLayout() {
    if (!S.sidebarReady) return;
    const narrow = isNarrowLayout();
    const wasNarrow = appEl.classList.contains('narrow-layout');
    appEl.classList.toggle('narrow-layout', narrow);
    if (narrow) {
      if (!wasNarrow) setSidebarCollapsed(true, false);
    } else if (wasNarrow) {
      setSidebarCollapsed(!!S.sidebarPrefCollapsed, false);
    }
  }
  function closeSidebarIfNarrow() {
    if (isNarrowLayout()) setSidebarCollapsed(true, false);
  }

  /* ============================================================
   * 会话数据
   * ============================================================ */
  function currentConv() {
    if (!S.currentId) return null;
    return S.conversations.find(c => c.id === S.currentId) || null;
  }

  function newConversation(activate, extra) {
    const conv = {
      id: uid('c'),
      title: '新对话',
      prompt: '', // 对话提示词：发送时自动加在每一条用户消息前面（仅模型可见）
      context_window: null, // 上下文滑动窗口（token）；null = 使用当前模型算出的推荐值
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    if (extra && typeof extra === 'object') Object.assign(conv, extra);
    S.conversations.unshift(conv);
    if (activate !== false) {
      S.msgSelMode = false;
      S.msgSelIds = new Set();
      msgListEl.classList.remove('sel-mode');
      updateMsgSelBar();
      S.currentId = conv.id;
      closeConvFind();
      renderSidebar();
      renderMessages(true);
      restoreDraft(conv.id);
      inputEl.focus();
    }
    scheduleSave();
    return conv;
  }

  /* ---------------- 对话上下文：按轮滑动的 token 窗口 ---------------- */
  // 粗略估算 token 数：汉字约 0.7 token/字，其余字符约 4 字符/token，每条消息加 4 个格式开销
  function estimateTokens(text) {
    const s = String(text || '');
    if (!s) return 0;
    let cjk = 0, other = 0;
    for (const ch of s) {
      const cp = ch.codePointAt(0);
      if ((cp >= 0x2E80 && cp <= 0x9FFF) || (cp >= 0xF900 && cp <= 0xFAFF) || (cp >= 0xFF00 && cp <= 0xFFEF) || (cp >= 0x3000 && cp <= 0x303F)) cjk++;
      else other++;
    }
    return Math.ceil(cjk * 0.7 + other / 4) + 4;
  }

  // 把消息按「每一次助手输出」切成轮次：每轮 = 该次回答之前的所有用户消息 + 这一次助手回答；末尾尚未回答的用户消息单独算最新一轮
  // 发给后端的附件只带模型需要的字段（不带界面缩略图 thumb，避免 base64 来回传）
  function packAttachment(a) {
    if (!a) return null;
    return {
      name: a.name || '文件', kind: a.kind || 'text', mime: a.mime || '',
      size: a.size || 0, path: a.path || '', text: a.text || '',
      chars: a.chars || 0, truncated: !!a.truncated, work_path: a.work_path || '',
      duration: a.duration || 0,
    };
  }
  function attachmentsTokens(atts) {
    let n = 0;
    for (const a of (atts || [])) {
      if (a.kind === 'image') n += 800; // 一张图按约 800 token 粗估
      else if (a.kind === 'audio') {
        // 音频按秒粗估（16k 语音约 25 token/秒，加上模型格式化开销），上限 1800
        const sec = Number(a.duration) || 0;
        n += Math.min(1800, 200 + Math.ceil(sec * 25));
      }
      else n += estimateTokens(a.text || '') + 24;
    }
    return n;
  }
  function buildContextRounds(messages) {
    const rounds = [];
    let cur = [];
    for (const m of (messages || [])) {
      const atts = Array.isArray(m.attachments) ? m.attachments : [];
      if (m.role === 'user' && (m.content || atts.length)) {
        const um = { role: 'user', content: m.content || '', tokens: estimateTokens(m.content) + attachmentsTokens(atts) };
        if (atts.length) um.attachments = atts;
        cur.push(um);
      } else if (m.role === 'assistant' && m.content) {
        cur.push({ role: 'assistant', content: m.content, tokens: estimateTokens(m.content) });
        rounds.push(cur);
        cur = [];
      }
    }
    if (cur.length) rounds.push(cur);
    return rounds;
  }

  function storedWindowOf(conv) {
    if (!conv) return null;
    const raw = conv.context_window;
    if (raw === undefined || raw === null || raw === '') return null;
    const n = Number(raw);
    if (!isFinite(n) || n <= 0) return null;
    return Math.floor(n);
  }

  function memoryMode() {
    const m = S.settings && S.settings.memory_mode;
    return (m === 'context' || m === 'hybrid' || m === 'history') ? m : 'hybrid';
  }
  function memoryModeLabel(m) {
    m = m || memoryMode();
    return m === 'context' ? '纯上下文' : (m === 'history' ? '纯历史知识库' : '混合模式');
  }
  function localKbs() {
    return Array.isArray(S.settings && S.settings.knowledge_bases) ? S.settings.knowledge_bases : [];
  }
  function activeKbIds() {
    return Array.isArray(S.settings && S.settings.active_kb_ids) ? S.settings.active_kb_ids : [];
  }
  function kbNameOf(id) {
    const kb = localKbs().find(k => k.id === id);
    return kb ? (kb.name || '未命名') : '';
  }

  function ctxLimitOf(key) {
    const c = S.ctxLimits[key || currentModel()];
    if (c && Number(c.max_tokens) > 0) return c;
    return FALLBACK_CTX_LIMIT;
  }

  // 从后端拿当前模型 + 实时显存 + 记忆模式 + 启用知识库算出的上下文上限 / 推荐值（缓存 60 秒）
  async function loadContextLimit(key, force) {
    key = key || currentModel();
    if (!key) return FALLBACK_CTX_LIMIT;
    const cached = S.ctxLimits[key];
    if (cached && !force && Date.now() - (cached._ts || 0) < 60000) return cached;
    if (S.ctxLimitPending[key] && !force) return S.ctxLimitPending[key];
    const p = (async () => {
      try {
        const res = await api().model_context_limits(key, memoryMode(), activeKbIds());
        if (res && res.ok !== false && Number(res.max_tokens) > 0) {
          res.max_tokens = Math.max(1, Math.floor(Number(res.max_tokens)));
          res.recommended_tokens = Math.max(1, Math.min(Number(res.recommended_tokens) || res.max_tokens, res.max_tokens));
          res._ts = Date.now();
          S.ctxLimits[key] = res;
          return res;
        }
      } catch (e) { /* ignore */ }
      return ctxLimitOf(key);
    })();
    S.ctxLimitPending[key] = p;
    try { return await p; } finally { if (S.ctxLimitPending[key] === p) delete S.ctxLimitPending[key]; }
  }

  // 对话实际生效的窗口：没设置 → 用当前模型的推荐值；自定义超过上限 → 自动按上限算
  function convWindowOf(conv, key) {
    const lim = ctxLimitOf(key || currentModel());
    const raw = storedWindowOf(conv);
    if (raw === null) {
      const mpCtx = Number(modelParamOf(key || currentModel()).num_ctx);
      if (isFinite(mpCtx) && mpCtx > 0) return Math.min(Math.floor(mpCtx), lim.max_tokens || Math.floor(mpCtx));
      return lim.recommended_tokens || DEFAULT_CONV_WINDOW;
    }
    return Math.min(raw, lim.max_tokens || raw);
  }

  // 切换模型 / 改语音模型后：已有对话里超过新上限的自定义数字，自动改成新上限并保存
  async function clampConversationsToContextLimit(key, force) {
    const lim = await loadContextLimit(key || currentModel(), force);
    let changed = false;
    for (const c of S.conversations) {
      const raw = storedWindowOf(c);
      if (raw !== null && raw > lim.max_tokens) {
        c.context_window = lim.max_tokens;
        changed = true;
      }
    }
    if (changed) scheduleSave();
    if (S.convEditingId && !convModal.classList.contains('hidden')) {
      renderConvSettingsLimit();
      const curTxt = String(convWindowEl.value || '').trim();
      const n = Number(curTxt);
      if (curTxt !== '' && isFinite(n) && n > lim.max_tokens) convWindowEl.value = String(lim.max_tokens);
      refreshConvWindowStat();
    }
    return lim;
  }

  // 把一组消息压缩成简短的抽取式摘要（长对话自动压缩 / 继承其他对话记忆用，不额外消耗模型调用）
  function buildConversationDigest(msgs, maxChars) {
    maxChars = maxChars || 2400;
    const bits = [];
    for (const m of (msgs || [])) {
      if (!m || !m.content) continue;
      const txt = String(m.content).replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      if (m.role === 'user') bits.push('用户问：' + (txt.length > 160 ? txt.slice(0, 160) + '…' : txt));
      else if (m.role === 'assistant') bits.push('助手答：' + (txt.length > 220 ? txt.slice(0, 220) + '…' : txt));
    }
    let out = bits.join('\n');
    if (out.length > maxChars) out = out.slice(0, maxChars - 1) + '…';
    return out;
  }
  function memorySummaryFor(conv, ctx) {
    const parts = [];
    if (ctx && ctx.droppedRounds > 0) {
      const rounds = buildContextRounds(conv.messages);
      const kept = Math.max(0, Number(ctx.keptRounds) || 0);
      const dropped = rounds.slice(0, Math.max(0, rounds.length - kept));
      if (dropped.length) {
        const dg = buildConversationDigest(dropped.flat(), 2200);
        if (dg) parts.push('【当前对话早期内容自动压缩摘要（共 ' + dropped.length + ' 轮）】\n' + dg);
      }
    }
    const sentText = ((ctx && ctx.msgs) || []).map(x => String((x && x.content) || '')).join('\n');
    const pins = (conv.messages || []).filter(m => m && m.pinned && m.content && !sentText.includes(String(m.content).slice(0, 100)));
    if (pins.length) {
      parts.push('【用户置顶的重要消息】\n' + pins.slice(-6).map(m => (m.role === 'user' ? '用户：' : '助手：') + String(m.content).slice(0, 500)).join('\n'));
    }
    return parts.join('\n\n');
  }
  function inheritedSummaryFor(conv) {
    if (!conv || !conv.inherit_id) return '';
    const src = S.conversations.find(c => c.id === conv.inherit_id && c.id !== conv.id);
    if (!src) return '';
    const dg = buildConversationDigest(src.messages || [], 2800);
    if (!dg) return '';
    return '来自对话《' + (src.title || '历史对话') + '》：\n' + dg;
  }

  // 把一组消息压缩成简短的抽取式摘要（长对话自动压缩 / 继承其他对话记忆用，不额外消耗模型调用）
  function buildConversationDigest(msgs, maxChars) {
    maxChars = maxChars || 2400;
    const bits = [];
    for (const m of (msgs || [])) {
      if (!m || !m.content) continue;
      const txt = String(m.content).replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      if (m.role === 'user') bits.push('用户问：' + (txt.length > 160 ? txt.slice(0, 160) + '…' : txt));
      else if (m.role === 'assistant') bits.push('助手答：' + (txt.length > 220 ? txt.slice(0, 220) + '…' : txt));
    }
    let out = bits.join('\n');
    if (out.length > maxChars) out = out.slice(0, maxChars - 1) + '…';
    return out;
  }
  function memorySummaryFor(conv, ctx) {
    const parts = [];
    if (conv && conv.manual_compact && conv.manual_compact.summary) {
      parts.push('【手动压缩摘要（对话中期内容，已由用户确认保留）】\n' + String(conv.manual_compact.summary));
    }
    if (ctx && ctx.droppedRounds > 0) {
      const rounds = buildContextRounds(conv.messages);
      const kept = Math.max(0, Number(ctx.keptRounds) || 0);
      const dropped = rounds.slice(0, Math.max(0, rounds.length - kept));
      if (dropped.length) {
        const dg = buildConversationDigest(dropped.flat(), 2200);
        if (dg) parts.push('【当前对话早期内容自动压缩摘要（共 ' + dropped.length + ' 轮）】\n' + dg);
      }
    }
    const sentText = ((ctx && ctx.msgs) || []).map(x => String((x && x.content) || '')).join('\n');
    const pins = (conv.messages || []).filter(m => m && m.pinned && m.content && !sentText.includes(String(m.content).slice(0, 100)));
    if (pins.length) {
      parts.push('【用户置顶的重要消息】\n' + pins.slice(-6).map(m => (m.role === 'user' ? '用户：' : '助手：') + String(m.content).slice(0, 500)).join('\n'));
    }
    return parts.join('\n\n');
  }
  function inheritedSummaryFor(conv) {
    if (!conv || !conv.inherit_id) return '';
    const src = S.conversations.find(c => c.id === conv.inherit_id && c.id !== conv.id);
    if (!src) return '';
    const dg = buildConversationDigest(src.messages || [], 2800);
    if (!dg) return '';
    return '来自对话《' + (src.title || '历史对话') + '》：\n' + dg;
  }

  // 按滑动窗口挑选要发给模型的上下文：从最新一轮往前累加，再加一轮就会超过窗口时，更早的轮次整轮舍去
  function roundMsgOut(x) {
    const o = { role: x.role, content: x.content };
    if (x.attachments && x.attachments.length) o.attachments = x.attachments.map(packAttachment).filter(Boolean);
    return o;
  }
  function selectContextMsgs(conv) {
    let allMsgs = (conv && conv.messages) || [];
    // 手动压缩：只保留压缩锚点之后的消息（锚点及更早内容用 manual_compact.summary 代替）
    if (conv && conv.manual_compact && conv.manual_compact.anchor_id) {
      const ai = allMsgs.findIndex(m => m && m.id === conv.manual_compact.anchor_id);
      if (ai >= 0) allMsgs = allMsgs.slice(ai + 1);
    }
    const rounds = buildContextRounds(allMsgs);
    const win = convWindowOf(conv);
    const totalTokens = rounds.reduce((s, r) => s + r.reduce((a, x) => a + x.tokens, 0), 0);
    // 纯历史知识库模式：不把旧的显存上下文发给模型，只发送本轮最新的用户问题；历史靠后端检索
    // 外接 API 模型不适用该模式：上下文只在本地按对话窗口正常保存和发送
    if (memoryMode() === 'history' && !isApiModel(currentModel())) {
      const lastUsers = [];
      for (let i = rounds.length - 1; i >= 0 && !lastUsers.length; i--) {
        for (let j = rounds[i].length - 1; j >= 0; j--) {
          if (rounds[i][j].role === 'user') { lastUsers.push(rounds[i][j]); break; }
        }
      }
      const one = lastUsers.slice(0, 1);
      const used = one.reduce((a, x) => a + x.tokens, 0);
      return {
        msgs: one.map(roundMsgOut), totalTokens, usedTokens: used,
        keptRounds: (rounds.length && one.length) ? 1 : 0, totalRounds: rounds.length,
        droppedRounds: rounds.length ? Math.max(0, rounds.length - 1) : 0, limit: win, historyOnly: true,
      };
    }
    if (!win) {
      return {
        msgs: rounds.flat().map(roundMsgOut),
        totalTokens, usedTokens: totalTokens, keptRounds: rounds.length, totalRounds: rounds.length, droppedRounds: 0, limit: 0,
      };
    }
    const keptIdx = [];
    let used = 0;
    for (let i = rounds.length - 1; i >= 0; i--) {
      const rt = rounds[i].reduce((a, x) => a + x.tokens, 0);
      if (used + rt > win) {
        if (keptIdx.length === 0) { keptIdx.unshift(i); used += rt; } // 最新一轮本身超窗口也必须保留（当前问题要发出去）
        break;
      }
      keptIdx.unshift(i);
      used += rt;
    }
    const msgs = [];
    for (const i of keptIdx) for (const x of rounds[i]) msgs.push(roundMsgOut(x));
    return { msgs, totalTokens, usedTokens: used, keptRounds: keptIdx.length, totalRounds: rounds.length, droppedRounds: rounds.length - keptIdx.length, limit: win };
  }

  function fmtTok(n) {
    n = Number(n) || 0;
    return n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n);
  }

  // 对话设置弹窗里的实时预览文字
  function convWindowPreview(conv, win, isDefault) {
    const rounds = buildContextRounds(conv && conv.messages);
    const total = rounds.reduce((s, r) => s + r.reduce((a, x) => a + x.tokens, 0), 0);
    if (!rounds.length) return '这个对话还没有消息。';
    const tag = isDefault === undefined ? '' : (isDefault ? '默认推荐值' : '自定义');
    if (!win) return `当前共 ${rounds.length} 轮，约 ${fmtTok(total)} tokens。`;
    const kept = [];
    let used = 0;
    for (let i = rounds.length - 1; i >= 0; i--) {
      const rt = rounds[i].reduce((a, x) => a + x.tokens, 0);
      if (used + rt > win) {
        if (kept.length === 0) { kept.unshift(i); used += rt; }
        break;
      }
      kept.unshift(i); used += rt;
    }
    const drop = rounds.length - kept.length;
    return `当前共 ${rounds.length} 轮、约 ${fmtTok(total)} tokens；按 ${win} 窗口${tag ? '（' + tag + '）' : ''}将保留最近 ${kept.length} 轮（约 ${fmtTok(used)} tokens）` +
      (drop > 0 ? `，更早的 ${drop} 轮整轮舍去。` : '，没有轮次被舍去。');
  }

  function deleteConversation(id) {
    const idx = S.conversations.findIndex(c => c.id === id);
    if (idx < 0) return;
    if (S.streaming && S.currentId === id) {
      try { api().chat_stop_now(); } catch (e) { /* ignore */ }
    }
    S.conversations.splice(idx, 1);
    S.delArmedId = null;
    if (S.currentId === id) {
      S.msgSelMode = false;
      S.msgSelIds = new Set();
      msgListEl.classList.remove('sel-mode');
      S.currentId = S.conversations.length ? S.conversations[0].id : null;
      renderMessages(true);
    }
    updateMsgSelBar();
    renderSidebar();
    scheduleSave();
  }

  // 删除确认：第一下只把按钮变成「确认删除？」，3 秒内再点一下才真删
  function armDeleteConversation(id) {
    clearTimeout(S.delTimer);
    S.delArmedId = id;
    S.delTimer = setTimeout(() => {
      if (S.delArmedId === id) {
        S.delArmedId = null;
        renderSidebar();
      }
    }, 3000);
    renderSidebar();
  }

  function disarmDelete() {
    if (!S.delArmedId) return;
    clearTimeout(S.delTimer);
    S.delArmedId = null;
    renderSidebar();
  }

  /* ---------------- 单个对话设置弹窗 ---------------- */
  // 把当前模型的上限 / 推荐值、计算依据和快捷按钮画到弹窗里
  function renderConvSettingsLimit() {
    const conv = S.conversations.find(c => c.id === S.convEditingId);
    if (!conv) return null;
    const key = currentModel();
    const lim = ctxLimitOf(key);
    const apiMode = isApiModel(key);
    if (convLimitInfoEl) {
      convLimitInfoEl.innerHTML =
        `<span>当前模型 <b>${esc(modelDisplayName(key) || key || '未选择')}</b></span>` +
        (apiMode
          ? `<span>外接 API · <b>上下文仅在本地保存</b></span>`
          : `<span>记忆模式 <b>${esc(lim.memory_mode_label || memoryModeLabel())}</b></span>`) +
        `<span>上限 <b>${lim.max_tokens}</b> tokens</span>` +
        `<span>推荐 <b>${lim.recommended_tokens}</b> tokens</span>`;
    }
    if (convLimitMetaEl) {
      const bits = [];
      if (lim.vram_total_mb) bits.push(`显卡总显存 ${Number(lim.vram_total_gb || (lim.vram_total_mb / 1024)).toFixed(1)} GB`);
      if (lim.vram_used_mb) bits.push(`实时占用 ${(Number(lim.vram_used_mb) / 1024).toFixed(1)} GB`);
      if (lim.model_vram_est_mb && lim.fits_vram !== false) bits.push(`模型约 ${(Number(lim.model_vram_est_mb) / 1024).toFixed(1)} GB`);
      if (lim.asr_model) bits.push(`语音模型 ${/0\.6b/i.test(lim.asr_model) ? '0.6B' : (/1\.7b/i.test(lim.asr_model) ? '1.7B' : '已预留')} ${(Number(lim.asr_reserve_mb || 0) / 1024).toFixed(1)} GB`);
      if (Number(lim.embed_reserve_mb) > 0) bits.push(`向量模型 ${(Number(lim.embed_reserve_mb) / 1024).toFixed(1)} GB`);
      if (lim.note) bits.push(lim.note);
      convLimitMetaEl.textContent = bits.join(' · ');
    }
    const modeNote = document.getElementById('convModeNote');
    if (modeNote) {
      const mode = lim.memory_mode || memoryMode();
      if (apiMode) {
        modeNote.textContent = '外接 API 模型：不检索本地历史对话知识库，也不使用外部知识库和回答评价；上下文只按本对话的上下文窗口在本地保存和发送，联网搜索仍按顶部「联网」开关执行。';
      } else if (mode === 'history') {
        modeNote.textContent = '纯历史知识库模式：不发送旧的显存上下文，只把本轮最新问题发给模型；上下文窗口用于「本轮问题 + 检索到的历史/知识库/联网资料 + 回答」。向量模型会预留约 1.0 GB 显存，所以推荐值和上限比纯上下文模式低；切换到混合/纯上下文模式后会自动重新计算。';
      } else if (mode === 'hybrid') {
        modeNote.textContent = '混合模式：本次对话的显存上下文 + 历史对话知识库一起使用；向量模型预留约 1.0 GB 显存，推荐值和上限已按实时显存自动扣减。检索顺序固定为「历史对话知识库 → 外部知识库 → 联网」，所有可用层都会检索一遍。';
      } else {
        modeNote.textContent = (Number(lim.embed_reserve_mb) > 0)
          ? '纯上下文模式：历史对话只使用当前显存上下文；因为启用了外部知识库，仍会为向量模型预留约 1.0 GB 显存，上限已按实时显存自动扣减。外部知识库和联网照常检索。'
          : '纯上下文模式：历史对话只使用当前显存上下文，不检索历史对话库，也不需要向量模型预留显存；如果启用了外部知识库，仍会检索知识库并预留向量模型显存，联网照常检索。';
      }
    }
    convWindowEl.max = String(lim.max_tokens);
    convWindowEl.placeholder = `留空使用推荐值：${lim.recommended_tokens}`;
    if (convPresetRow) {
      const max = lim.max_tokens, rec = lim.recommended_tokens;
      const items = [{ v: '', label: `默认推荐 ${rec}` }];
      [4096, 8192, 16384, 32768].forEach(v => {
        if (v <= max && v !== rec) items.push({ v: String(v), label: String(v) });
      });
      if (max !== rec && !items.some(x => x.v === String(max))) items.push({ v: String(max), label: `上限 ${max}` });
      convPresetRow.innerHTML = items.map(x =>
        `<button class="preset-btn" data-win="${esc(x.v)}" type="button">${esc(x.label)}</button>`).join('');
    }
    return { conv, lim, raw: storedWindowOf(conv) };
  }

  function refreshConvWindowStat() {
    const conv = S.conversations.find(c => c.id === S.convEditingId);
    if (!conv) return;
    const lim = ctxLimitOf(currentModel());
    const rawTxt = String(convWindowEl.value || '').trim();
    const n = Number(rawTxt);
    const isDefault = (rawTxt === '' || !isFinite(n) || n <= 0);
    const effective = isDefault ? lim.recommended_tokens : Math.min(Math.floor(n), lim.max_tokens);
    convWinStatEl.textContent = convWindowPreview(conv, effective, isDefault);
  }

  function convMemModeNoteText(mode) {
    if (mode === 'context') {
      return '纯上下文模式：不检索历史对话库，也不需要为它加载向量模型（除非启用了外部知识库）；外部知识库和联网照常检索。';
    }
    if (mode === 'history') {
      return '纯历史知识库模式：不发送旧的显存上下文，只带本轮问题；固定顺序「历史对话知识库 → 外部知识库 → 联网」全部检索一遍。';
    }
    return '默认混合模式：本次上下文 + 历史对话知识库一起用；固定顺序「历史对话知识库 → 外部知识库 → 联网」全部检索一遍。';
  }

  function updateConvMemModeNote(mode) {
    const el = $('#convMemModeNote');
    if (el) el.textContent = convMemModeNoteText(mode || memoryMode());
  }

  function openConvSettings(id) {
    const conv = S.conversations.find(c => c.id === id);
    if (!conv) return;
    S.convEditingId = id;
    S.convModeBefore = memoryMode();
    const apiMode = isApiModel(currentModel());
    const modeBlock = $('#convMemModeBlock');
    if (modeBlock) modeBlock.classList.toggle('hidden', apiMode);
    $$('input[name="kbMemoryMode"]').forEach(r => { r.checked = (r.value === S.convModeBefore); });
    updateConvMemModeNote(S.convModeBefore);
    convNameEl.value = conv.title || '';
    convPromptEl.value = conv.prompt || '';
    if ($('#convTags')) $('#convTags').value = Array.isArray(conv.tags) ? conv.tags.join(', ') : '';
    if ($('#convFavorite')) $('#convFavorite').checked = !!conv.favorite;
    const inh = $('#convInherit');
    if (inh) {
      const opts = ['<option value="">不继承其他对话</option>'];
      S.conversations.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).forEach(c => {
        if (c.id === id) return;
        opts.push(`<option value="${esc(c.id)}">${esc(c.title || '新对话')}（${(c.messages || []).length} 条消息）</option>`);
      });
      inh.innerHTML = opts.join('');
      inh.value = conv.inherit_id || '';
    }
    if ($('#convExportThinking')) $('#convExportThinking').checked = !!S.settings.export_include_thinking;
    if ($('#convExportSources')) $('#convExportSources').checked = !!S.settings.export_include_sources;
    const histBlock = $('#convHistoryScopeBlock');
    if (histBlock) histBlock.classList.toggle('hidden', apiMode);
    const csh = $('#convSkipHistory');
    if (csh) csh.checked = !!conv.skip_history;
    const chc = $('#convHistoryCross');
    if (chc) chc.checked = !!conv.history_cross;
    const raw = storedWindowOf(conv);
    const lim = ctxLimitOf(currentModel());
    convWindowEl.value = raw === null ? '' : String(Math.min(raw, lim.max_tokens));
    renderConvSettingsLimit();
    refreshConvWindowStat();
    convModal.classList.remove('hidden');
    if (window.__LAC_FILL_CONV_SETTINGS) {
      try { window.__LAC_FILL_CONV_SETTINGS(conv); } catch (e) { /* ignore */ }
    }
    convNameEl.focus();
    // 后台再刷一遍（显卡 / 模型 / 语音模型可能变化）
    loadContextLimit(currentModel(), true).then((lim2) => {
      if (S.convEditingId !== id || convModal.classList.contains('hidden')) return;
      renderConvSettingsLimit();
      const curTxt = String(convWindowEl.value || '').trim();
      const n = Number(curTxt);
      if (curTxt !== '' && isFinite(n) && n > lim2.max_tokens) convWindowEl.value = String(lim2.max_tokens);
      refreshConvWindowStat();
    });
  }

  function closeConvSettings(revertMode) {
    if (revertMode !== false && S.convEditingId && S.settings.memory_mode !== S.convModeBefore) {
      S.settings.memory_mode = S.convModeBefore;
      S.ctxLimits = {};
      S.ctxLimitPending = {};
      updateKbBtn();
      loadContextLimit(currentModel(), true).catch(() => {});
    }
    convModal.classList.add('hidden');
    S.convEditingId = null;
  }

  async function saveConvSettings() {
    const conv = S.conversations.find(c => c.id === S.convEditingId);
    if (!conv) { closeConvSettings(false); return; }
    const selectedMode = (($$('input[name="kbMemoryMode"]').find(r => r.checked) || {}).value) || memoryMode();
    const beforeMode = S.convModeBefore || memoryMode();
    const modeChanged = selectedMode !== beforeMode;
    if (modeChanged) {
      S.settings.memory_mode = selectedMode;
      let res;
      try { res = await api().save_settings(Object.assign({}, S.settings, { memory_mode: selectedMode })); }
      catch (e) { res = { ok: false, error: String(e) }; }
      if (!res || !res.ok) {
        S.settings.memory_mode = beforeMode;
        $$('input[name="kbMemoryMode"]').forEach(r => { r.checked = (r.value === beforeMode); });
        updateConvMemModeNote(beforeMode);
        updateKbBtn();
        toast('保存记忆模式失败：' + ((res && res.error) || '未知错误'), 4000);
        return;
      }
      S.settings = Object.assign({}, S.settings, res.settings || { memory_mode: selectedMode });
      S.ctxLimits = {};
      S.ctxLimitPending = {};
      updateKbBtn();
      await loadContextLimit(currentModel(), true);
    }
    const name = (convNameEl.value || '').trim();
    conv.title = name || '新对话';
    conv.titleManual = !!(name && name !== '新对话');
    conv.prompt = convPromptEl.value || '';
    if ($('#convTags')) {
      const rawTags = String($('#convTags').value || '').split(/[,，;；]/).map(x => x.trim()).filter(Boolean);
      conv.tags = Array.from(new Set(rawTags)).slice(0, 12);
    }
    if ($('#convFavorite')) conv.favorite = !!$('#convFavorite').checked;
    if ($('#convInherit')) { conv.inherit_id = $('#convInherit').value || ''; if (!conv.inherit_id) delete conv.inherit_id; }
    if ($('#convExportThinking')) S.settings.export_include_thinking = !!$('#convExportThinking').checked;
    if ($('#convExportSources')) S.settings.export_include_sources = !!$('#convExportSources').checked;
    persistSettingsQuietly();
    if ($('#convSkipHistory')) conv.skip_history = !!$('#convSkipHistory').checked;
    if ($('#convHistoryCross')) conv.history_cross = !!$('#convHistoryCross').checked;
    if (window.__LAC_COLLECT_CONV_SETTINGS) {
      try { window.__LAC_COLLECT_CONV_SETTINGS(conv); } catch (e) { /* ignore */ }
    }
    const raw = String(convWindowEl.value || '').trim();
    const n = Number(raw);
    const lim = ctxLimitOf(currentModel());
    let effective = lim.recommended_tokens;
    let clamped = false;
    if (raw === '' || !isFinite(n) || n <= 0) {
      conv.context_window = null; // 留空 = 跟随当前模型的默认推荐值
    } else {
      effective = Math.floor(n);
      if (effective > lim.max_tokens) { effective = lim.max_tokens; clamped = true; }
      conv.context_window = effective;
    }
    closeConvSettings(false);
    renderSidebar();
    renderMessages(false); // 只刷新标题，不动滚动位置
    scheduleSave();
    if (modeChanged) await clampConversationsToContextLimit(currentModel(), true);
    if (clamped) {
      toast(`超过当前模型上限，已自动调整为 ${effective} tokens`);
    } else if (modeChanged) {
      toast(`记忆模式已切换为「${memoryModeLabel()}」，上下文窗口 ${effective} tokens`);
    } else {
      toast(`对话设置已保存（上下文窗口 ${effective} tokens）`);
    }
  }

  function scheduleSave() {
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(() => {
      try { api().save_conversations(S.conversations); } catch (e) { /* ignore */ }
    }, 350);
  }

  /* ---------------- 输入框草稿：切对话 / 意外关闭后自动恢复 ---------------- */
  const DRAFTS_KEY = 'qwentalk.drafts.v1';
  function loadDrafts() {
    try { const o = JSON.parse(localStorage.getItem(DRAFTS_KEY) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
  }
  function saveDraft(convId, text) {
    if (!convId) return;
    try {
      const d = loadDrafts();
      if (text && String(text).trim()) d[convId] = String(text);
      else delete d[convId];
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(d));
    } catch (e) { /* ignore */ }
  }
  function clearDraft(convId) {
    if (!convId) return;
    try { const d = loadDrafts(); if (convId in d) { delete d[convId]; localStorage.setItem(DRAFTS_KEY, JSON.stringify(d)); } } catch (e) { /* ignore */ }
  }
  function restoreDraft(convId) {
    if (!inputEl || S.editingMsgId) return;
    let text = '';
    try { text = loadDrafts()[convId || '__new__'] || ''; } catch (e) { text = ''; }
    inputEl.value = text;
    autoResize();
    updateSendBtn();
  }

  /* ---------------- 对话内搜索（Ctrl+F） ---------------- */
  function escRegExp(x) { return String(x || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function clearFindHighlights() {
    const marks = (S.convFind && S.convFind.marks) || [];
    for (const mk of marks) {
      try {
        if (mk && mk.parentNode) { mk.parentNode.replaceChild(document.createTextNode(mk.textContent || ''), mk); mk.parentNode.normalize(); }
      } catch (e) { /* ignore */ }
    }
    if (S.convFind) { S.convFind.marks = []; S.convFind.idx = -1; }
    if (msgListEl) msgListEl.querySelectorAll('.find-current, .find-hit').forEach(el => el.classList.remove('find-current', 'find-hit'));
  }
  function updateFindCount() {
    const c = $('#convFindCount');
    if (!c) return;
    const n = (S.convFind && S.convFind.marks ? S.convFind.marks.length : 0);
    if (!n) { c.textContent = S.convFind && S.convFind.q ? '0 / 0' : '0 / 0'; return; }
    c.textContent = `${(S.convFind.idx >= 0 ? S.convFind.idx + 1 : 1)} / ${n}`;
  }
  function applyFindHighlights() {
    clearFindHighlights();
    const q = (S.convFind && S.convFind.q ? String(S.convFind.q) : '').trim();
    if (!q || !msgListEl) { updateFindCount(); return; }
    const re = new RegExp(escRegExp(q), 'gi');
    const nodes = [];
    const walker = document.createTreeWalker(msgListEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest('button, .code-head, .msg-actions, .ver-ctl, .ver-compare-grid .ver-col-head, summary, .conv-find-bar, .ag-cf-btns')) return NodeFilter.FILTER_REJECT;
        if (!p.closest('.md, .bubble, .think-body, .kb-hit-text')) return NodeFilter.FILTER_REJECT;
        re.lastIndex = 0;
        return re.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const marks = [];
    for (const node of nodes) {
      const text = node.nodeValue || '';
      const frag = document.createDocumentFragment();
      let last = 0, m;
      re.lastIndex = 0;
      while ((m = re.exec(text))) {
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        const mk = document.createElement('mark');
        mk.className = 'find-mark';
        mk.textContent = m[0];
        frag.appendChild(mk);
        marks.push(mk);
        last = m.index + m[0].length;
        if (!m[0].length) re.lastIndex++;
      }
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      try { node.parentNode.replaceChild(frag, node); } catch (e) { /* ignore */ }
    }
    S.convFind.marks = marks;
    const prevIdx = Number(S.convFind.idx);
    if (marks.length && prevIdx >= 0 && prevIdx < marks.length) {
      S.convFind.idx = prevIdx;
      marks[prevIdx].classList.add('find-current');
    } else {
      S.convFind.idx = marks.length ? 0 : -1;
      if (marks.length) marks[0].classList.add('find-current');
    }
    updateFindCount();
  }
  function gotoConvFind(step) {
    const marks = (S.convFind && S.convFind.marks) || [];
    if (!marks.length) { toast('没有找到匹配内容'); return; }
    let idx = Number(S.convFind.idx);
    idx = (idx < 0) ? 0 : (((idx + step) % marks.length) + marks.length) % marks.length;
    marks.forEach((mk, i) => mk.classList.toggle('find-current', i === idx));
    S.convFind.idx = idx;
    updateFindCount();
    try { marks[idx].scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { try { marks[idx].scrollIntoView(); } catch (e2) {} }
  }
  function openConvFind() {
    const bar = $('#convFindBar');
    if (!bar) return;
    S.convFind.open = true;
    bar.classList.remove('hidden');
    const inp = $('#convFindInput');
    if (inp) { inp.focus(); inp.select(); }
  }
  function closeConvFind() {
    const bar = $('#convFindBar');
    if (bar) bar.classList.add('hidden');
    S.convFind.open = false;
    S.convFind.q = '';
    const inp = $('#convFindInput');
    if (inp) inp.value = '';
    clearFindHighlights();
    updateFindCount();
  }

  /* ---------------- 提示词模板 ---------------- */
  function renderPromptMenu() {
    const el = $('#promptMenu');
    if (!el) return;
    const list = Array.isArray(S.settings.prompt_templates) ? S.settings.prompt_templates : [];
    let html = '<div class="pm-head">提示词模板</div>';
    if (!list.length) html += '<div class="pm-empty">还没有模板，点下方「管理模板」添加</div>';
    else html += list.map((t, i) => `<button type="button" class="pm-item" data-tpl-idx="${i}"><b>${esc(t.name || '模板')}</b><small>${esc(String(t.content || '').slice(0, 70))}</small></button>`).join('');
    html += '<button type="button" class="pm-manage" data-pm-manage="1">管理模板…</button>';
    el.innerHTML = html;
  }
  function renderTplDraft() {
    const box = $('#promptTplList');
    if (!box) return;
    const list = Array.isArray(S.tplDraft) ? S.tplDraft : [];
    if (!list.length) { box.innerHTML = '<div class="api-note">还没有模板，在下方输入名称和内容后点「添加模板」。</div>'; return; }
    box.innerHTML = list.map((t, i) => `<div class="tpl-row" data-tpl-i="${i}">
      <input class="tpl-name-input" type="text" maxlength="30" placeholder="模板名称" value="${esc(t.name || '')}">
      <input class="tpl-content-input" type="text" maxlength="300" placeholder="模板内容" value="${esc(t.content || '')}">
      <button type="button" class="btn-ghost small tpl-del" data-tpl-del="${i}" title="删除这个模板">删除</button>
    </div>`).join('');
  }
  function insertTemplateText(txt) {
    const v = inputEl.value || '';
    const s0 = (typeof inputEl.selectionStart === 'number') ? inputEl.selectionStart : v.length;
    const e0 = (typeof inputEl.selectionEnd === 'number') ? inputEl.selectionEnd : v.length;
    inputEl.value = v.slice(0, s0) + txt + v.slice(e0);
    const pos = s0 + String(txt).length;
    try { inputEl.setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
    inputEl.focus();
    autoResize();
    updateSendBtn();
    if (S.currentId && !S.editingMsgId) saveDraft(S.currentId, inputEl.value);
  }

  /* ---------------- 模型专属参数 / 显存建议 ---------------- */
  function populateMpModels() {
    const sel = $('#mpModelSelect');
    if (!sel) return;
    const cur = currentModel();
    const list = chatModels().filter(m => m.local !== false || modelKey(m) === cur);
    const now = list.slice(0, 1).filter(() => true); // 保持顺序
    sel.innerHTML = list.map(m => `<option value="${esc(modelKey(m))}">${esc(modelDisplayName(modelKey(m)))}${m.local === false ? '（云端 API）' : ''}</option>`).join('');
    if (!list.some(m => modelKey(m) === cur) && cur) {
      sel.insertAdjacentHTML('beforeend', `<option value="${esc(cur)}">${esc(modelDisplayName(cur))}</option>`);
    }
    sel.value = cur || (list[0] ? modelKey(list[0]) : '');
  }
  function commitMpDraft(model) {
    if (!model || !$('#mpTemp')) return;
    if (!S.mpDraft || typeof S.mpDraft !== 'object') S.mpDraft = {};
    const tempRaw = String($('#mpTemp').value || '').trim();
    const ctxRaw = String($('#mpCtx').value || '').trim();
    const sysRaw = String($('#mpSystem').value || '').trim();
    const obj = {};
    if (tempRaw !== '' && isFinite(Number(tempRaw))) obj.temperature = Math.max(0, Math.min(2, Number(tempRaw)));
    if (ctxRaw !== '' && isFinite(Number(ctxRaw)) && Number(ctxRaw) > 0) obj.num_ctx = Math.max(512, Math.floor(Number(ctxRaw)));
    if (sysRaw) obj.system_prompt = sysRaw;
    if (Object.keys(obj).length) S.mpDraft[model] = obj;
    else delete S.mpDraft[model];
  }
  async function refreshMpAdvice(model) {
    const box = $('#mpAdvice');
    const btnCpu = $('#btnAdviceCpu');
    if (!box) return;
    if (!model) { box.textContent = ''; return; }
    box.textContent = '正在分析显存与上下文建议…';
    if (btnCpu) btnCpu.classList.add('hidden');
    let r;
    try { r = await api().model_advice(model); } catch (e) { r = { ok: false, error: String(e) }; }
    const sel = $('#mpModelSelect');
    if (sel && sel.value !== model) return;
    if (!r || !r.ok) { box.textContent = '获取建议失败：' + ((r && r.error) || '未知错误'); return; }
    S.modelAdvice[model] = r;
    box.textContent = (r.advice || '') + (r.quant_tip ? ' ' + r.quant_tip : '') +
      (r.recommended_ctx ? `（推荐上下文 ${r.recommended_ctx} tokens / 上限 ${r.max_ctx}）` : '');
    if (btnCpu) {
      btnCpu.classList.toggle('hidden', !r.suggest_cpu);
      btnCpu.dataset.model = model;
    }
    const btnApply = $('#btnApplyMpAdvice');
    if (btnApply) btnApply.disabled = !r.recommended_ctx;
  }
  function renderMpFields(model) {
    const p = (S.mpDraft && S.mpDraft[model]) || {};
    if ($('#mpTemp')) $('#mpTemp').value = (p.temperature !== undefined && p.temperature !== null && p.temperature !== '') ? String(p.temperature) : '';
    if ($('#mpCtx')) $('#mpCtx').value = (p.num_ctx !== undefined && p.num_ctx !== null && p.num_ctx !== '') ? String(p.num_ctx) : '';
    if ($('#mpSystem')) $('#mpSystem').value = p.system_prompt || '';
    refreshMpAdvice(model);
  }

  /* ---------------- 自检 / 日志 / 诊断包 / 更新 ---------------- */
  function diagChecksHtml(checks) {
    return (checks || []).map(c => {
      const fixBtn = (!c.ok && c.fix === 'start_ollama') ? '<button type="button" class="btn-ghost small diag-fix" data-fix="start_ollama">启动 Ollama</button>'
        : ((!c.ok && c.fix === 'open_settings') ? '<span class="diag-fix-note">请到设置修改</span>' : '');
      return `<div class="diag-row ${c.ok ? 'ok' : 'bad'}"><span class="diag-ico">${c.ok ? '✓' : '✗'}</span><div class="diag-main"><b>${esc(c.label || '')}</b><small>${esc(c.detail || '')}</small></div>${fixBtn}</div>`;
    }).join('');
  }
  function renderDiagResult(r) {
    const box = $('#diagResult');
    if (!box) return;
    if (!r || !r.ok) { box.innerHTML = '<span class="bad">自检失败：' + esc((r && r.error) || '未知错误') + '</span>'; return; }
    S.diagResult = r;
    const miss = Array.isArray(r.missing) ? r.missing : [];
    box.innerHTML = `<div class="diag-sum">${miss.length ? ('发现 ' + miss.length + ' 项需要处理') : '全部通过'} · v${esc(r.version || '')} · ${esc(r.timestamp || '')}</div><div class="diag-list">${diagChecksHtml(r.checks)}</div>`;
  }
  async function runDiagUI(showToast) {
    const box = $('#diagResult');
    if (box) box.textContent = '正在自检…';
    let r;
    try { r = await api().run_diagnostics(); } catch (e) { r = { ok: false, error: String(e) }; }
    renderDiagResult(r);
    if (showToast) toast(r && r.ok ? ((r.missing && r.missing.length) ? '自检完成，有项目需要处理' : '自检全部通过') : '自检失败', 2600);
    showDiagBanner(r, null);
    return r;
  }
  function showDiagBanner(diag, upd) {
    const el = $('#diagBanner');
    if (!el) return;
    const miss = (diag && Array.isArray(diag.missing)) ? diag.missing : [];
    const hasUpd = !!(upd && upd.ok && upd.has_update);
    if (!miss.length && !hasUpd) { el.classList.add('hidden'); el.innerHTML = ''; return; }
    const parts = [];
    if (hasUpd) parts.push(`<span class="db-item">⬆ ${esc(upd.message || '发现新版本')} <button type="button" class="btn-ghost small" data-diag-act="update-link" data-url="${esc(upd.url || 'https://github.com/lac6082/LAC/releases')}">查看更新</button></span>`);
    if (miss.length) {
      const canStartOllama = ((diag.checks || []).some(c => !c.ok && c.fix === 'start_ollama'));
      parts.push(`<span class="db-item">⚠ 启动自检：${miss.length} 项需要处理（${esc(miss.join('、'))}） <button type="button" class="btn-ghost small" data-diag-act="open-diag">查看详情</button>${canStartOllama ? ' <button type="button" class="btn-ghost small" data-diag-act="start-ollama">启动 Ollama</button>' : ''}</span>`);
    }
    el.innerHTML = parts.join('') + '<button type="button" class="icon-btn db-close" data-diag-act="close" title="关闭提示">×</button>';
    el.classList.remove('hidden');
  }
  async function runStartupChecks() {
    let diag = null, upd = null;
    try { diag = await api().run_diagnostics(); } catch (e) { diag = null; }
    if (S.settings.auto_check_update !== false) {
      try { upd = await api().check_update(); } catch (e) { upd = null; }
    }
    showDiagBanner(diag, upd);
  }

  function makeTitle(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return '新对话';
    return t.length > 20 ? t.slice(0, 20) + '…' : t;
  }

  /* ============================================================
   * 渲染：侧边栏
   * ============================================================ */
  const CONV_SVG = '<svg class="c-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-8 8H5l-2 2V12a8 8 0 018-8h2a8 8 0 018 8z"/></svg>';
  const CONV_SET_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.2a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.2a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3h.1a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.2a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9v.1a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.2a1.7 1.7 0 00-1.4 1z"/></svg>';

  function dayGroup(ts) {
    const now = new Date();
    const d = new Date(ts);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (ts >= startOfToday) return '今天';
    if (ts >= startOfToday - 86400000) return '昨天';
    if (ts >= startOfToday - 86400000 * 7) return '7 天内';
    return '更早';
  }

  function renderSidebar() {
    let list = S.conversations.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (S.convFavOnly) list = list.filter(c => !!c.favorite);
    list = list.filter(c => S.convArchiveView ? !!c.archived : !c.archived);
    const projects = Array.isArray(S.settings && S.settings.projects) ? S.settings.projects : [];
    const pf = String(S.projectFilter || '');
    if (pf) {
      if (pf === '__none') list = list.filter(c => !c.project_id);
      else list = list.filter(c => c.project_id === pf);
    }
    const q = String(S.convQuery || '').trim().toLowerCase();
    if (q) {
      list = list.filter(c => {
        const hay = [c.title || ''].concat(Array.isArray(c.tags) ? c.tags : []).concat((c.messages || []).map(m => m && m.content ? String(m.content) : '')).join('\n').toLowerCase();
        return hay.includes(q);
      });
    }
    if (!list.length) {
      convListEl.innerHTML = q ? '<div class="conv-group-title">没有找到匹配的对话</div>'
        : (S.convArchiveView ? '<div class="conv-group-title">归档里还没有对话</div>'
        : (S.convFavOnly ? '<div class="conv-group-title">还没有收藏的对话（在对话设置里勾选收藏）</div>'
        : (pf ? '<div class="conv-group-title">这个项目下还没有对话</div>' : '<div class="conv-group-title">还没有对话</div>')));
      return;
    }
    const threadCount = {};
    for (const c of S.conversations) {
      const root = c.thread_root || c.id;
      threadCount[root] = (threadCount[root] || 0) + 1;
    }
    const fmtDate = (ts) => {
      try {
        const d = new Date(ts || Date.now());
        return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      } catch (e) { return ''; }
    };
    let html = '';
    let lastGroup = '';
    for (const c of list) {
      const g = dayGroup(c.updatedAt || c.createdAt || Date.now());
      if (g !== lastGroup) {
        html += `<div class="conv-group-title">${esc(S.convArchiveView ? '已归档 · ' + g : g)}</div>`;
        lastGroup = g;
      }
      const active = c.id === S.currentId ? ' active' : '';
      const armed = c.id === S.delArmedId;
      const tags = Array.isArray(c.tags) ? c.tags : [];
      const tagHtml = tags.length ? `<span class="c-tags">${tags.slice(0, 4).map(t => `<span class="c-tag">${esc(t)}</span>`).join('')}</span>` : '';
      const proj = c.project_id ? projects.find(p => p.id === c.project_id) : null;
      const metaBits = [];
      if (proj) metaBits.push(`<span class="c-proj">📁 ${esc(proj.name || '项目')}</span>`);
      const root = c.thread_root || c.id;
      if (threadCount[root] > 1) metaBits.push('<span class="c-thread-tag">话题</span>');
      if (c.createdAt) metaBits.push(`<span class="c-date">${esc(fmtDate(c.createdAt))}</span>`);
      const metaHtml = metaBits.length ? `<span class="c-meta">${metaBits.join('')}</span>` : '';
      const archLabel = c.archived ? '取消归档' : '归档';
      html += `<div class="conv-item${active}${armed ? ' del-armed' : ''}${c.favorite ? ' is-fav' : ''}" data-id="${esc(c.id)}" title="${esc(c.title || '新对话')}">
        ${CONV_SVG}
        <span class="c-main"><span class="c-title">${esc(c.title || '新对话')}</span>${metaHtml}${tagHtml}</span>
        <button class="c-fav${c.favorite ? ' on' : ''}" data-fav="${esc(c.id)}" title="${c.favorite ? '取消收藏' : '收藏对话'}">${c.favorite ? '★' : '☆'}</button>
        <button class="c-arch${c.archived ? ' on' : ''}" data-arch="${esc(c.id)}" title="${archLabel}">${c.archived ? '↩' : '🗄'}</button>
        <button class="c-set" data-set="${esc(c.id)}" title="对话设置（名称 / 提示词 / 上下文窗口）">${CONV_SET_SVG}</button>
        <button class="c-del${armed ? ' armed' : ''}" data-del="${esc(c.id)}" title="${armed ? '再点一次确认删除' : '删除对话（需再点一次确认）'}">${armed ? '确认删除？' : '×'}</button>
      </div>`;
    }
    convListEl.innerHTML = html;
  }

  /* ============================================================
   * 渲染：消息区
   * ============================================================ */
  const AI_LOGO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M12 3.5 C6.9 3.5 3 6.9 3 11.2 C3 13.6 4.3 15.7 6.4 17.1 L5.6 20.9 L9.8 19.1 C10.5 19.3 11.2 19.4 12 19.4 C17.1 19.4 21 16 21 11.4 C21 6.9 17.1 3.5 12 3.5 Z" fill="#fff"/><rect x="8.3" y="9.4" width="1.8" height="4.2" rx="0.9" fill="#6a5cff"/><rect x="11.1" y="7.6" width="1.8" height="7.4" rx="0.9" fill="#6a5cff"/><rect x="13.9" y="9.4" width="1.8" height="4.2" rx="0.9" fill="#6a5cff"/></svg>';

  function hostOf(u) {
    try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  // 联网搜索资料区（搜索中显示进度；拿到结果后显示来源链接列表；失败时显示原因）
  function searchMetaHtml(s) {
    if (!s) return '';
    const bits = [];
    if (s.engine) bits.push('来源：' + s.engine);
    if (s.cached) bits.push('命中 10 分钟缓存');
    if (s.site) bits.push('限定站点：' + s.site);
    const fr = { noLimit: '', oneDay: '仅一天内', oneWeek: '一周内', oneMonth: '一个月内', oneYear: '一年内' }[s.freshness || 'noLimit'];
    if (fr) bits.push('时间：' + fr);
    if (s.fallback) bits.push('回退原因：' + s.fallback);
    if (s.note) bits.push(s.note);
    return bits.length ? `<div class="sr-meta">${esc(bits.join(' · '))}</div>` : '';
  }
  function searchBoxHtml(m) {
    const s = m.search || {};
    const rs = s.results || [];
    if (rs.length) {
      const qline = (s.queries && s.queries.length)
        ? `<div class="sr-head sr-queries"><span class="sr-ico">🔍</span> 搜索词：${esc(s.queries.join(' ｜ '))}</div>` : '';
      const items = rs.map((r, i) =>
        `<a class="sr-item" href="${esc(r.url)}" data-link="${esc(r.url)}" title="${esc(r.title || '')}\n${esc(r.url)}"><span class="sr-idx">${i + 1}</span><span class="sr-title">${esc(r.title || r.url)}</span><span class="sr-src">${esc(hostOf(r.url))}</span></a>`
      ).join('');
      return `<div class="sr-list">${qline}${searchMetaHtml(s)}${items}</div>`;
    }
    if (s.status) {
      const q = (s.queries && s.queries.length) ? `（搜索词：${s.queries.join(' ｜ ')}）` : '';
      return `<div class="sr-head${s.error ? ' err' : ' searching'}"><span class="sr-ico">🔍</span> ${esc(s.status)}<span class="sr-queries-inline">${esc(q)}</span></div>${searchMetaHtml(s)}`;
    }
    return '';
  }

  // 知识库检索资料区（按层展示：历史对话知识库 / 外部知识库；每层都显示命中数或空结果）
  function kbBoxHtml(m) {
    const kb = m.kb;
    if (!kb) return '';
    const layers = Array.isArray(kb.layers) ? kb.layers : [];
    let html = '';
    if (kb.status) {
      html += `<div class="sr-head${kb.error ? ' err' : ' searching'}"><span class="sr-ico">📚</span> ${esc(kb.status)}</div>`;
    }
    for (const l of layers) {
      const hits = Array.isArray(l.hits) ? l.hits : [];
      const st = l.status || (hits.length ? 'found' : 'empty');
      const icon = st === 'found' ? '✓' : (st === 'error' ? '✗' : (st === 'skipped' ? '↷' : '–'));
      const cls = st === 'error' ? 'err' : (st === 'empty' || st === 'skipped' ? 'empty' : '');
      html += `<div class="kb-layer ${cls}"><div class="kb-layer-head"><span class="kb-layer-ico">${icon}</span><span class="kb-layer-name">${esc(l.label || '知识库')}</span><span class="kb-layer-cnt">${st === 'skipped' ? '已跳过' : (hits.length + ' 条')}</span>${l.message ? `<span class="kb-layer-msg">${esc(l.message)}</span>` : ''}</div>`;
      if (hits.length) {
        html += '<div class="kb-hits">' + hits.map((h, i) => {
          const sc = (typeof h.score === 'number' && isFinite(h.score)) ? h.score.toFixed(2) : '';
          const loc = h.file ? `<div class="kb-hit-file">📄 ${esc(h.file)}${h.section ? ` · ${esc(h.section)}` : ''}${h.chunk !== undefined ? ` · 第 ${Number(h.chunk || 0) + 1} 段` : ''}</div>` : '';
          const matchTag = h.match ? `<span class="kb-hit-match">${esc(h.match)}</span>` : '';
          const viewAttrs = [];
          if (h.msg_id) viewAttrs.push(`data-kb-msg="${esc(h.msg_id)}"`);
          if (h.kb_id) viewAttrs.push(`data-kb-id="${esc(h.kb_id)}"`);
          if (h.file) viewAttrs.push(`data-kb-file="${esc(h.file)}"`);
          if (h.chunk !== undefined) viewAttrs.push(`data-kb-chunk="${esc(h.chunk)}"`);
          const viewBtn = viewAttrs.length ? `<button type="button" class="kb-view-btn" ${viewAttrs.join(' ')} title="查看命中内容前后的原文">查看原文</button>` : '';
          return `<details class="kb-hit"><summary><span class="kb-hit-idx">${i + 1}</span><span class="kb-hit-src">${esc(h.source || '知识库')}</span>${sc ? `<span class="kb-hit-score">${sc}</span>` : ''}${matchTag}</summary>${loc}<div class="kb-hit-text">${esc(h.text || '')}</div><div class="kb-hit-foot">${viewBtn}</div></details>`;
        }).join('') + '</div>';
      }
      html += '</div>';
    }
    return html ? `<div class="kb-box">${html}</div>` : '';
  }

  const STEP_ICON = { ok: '✓', error: '✗', denied: '⊘', running: '…' };

  // 工作模式：工具步骤列表 + 需要用户确认的操作卡片
  function stepsHtml(m) {
    const steps = m.steps || [];
    let html = '';
    if (steps.length) {
      html += '<div class="ag-steps">' + steps.map(s => {
        const icon = STEP_ICON[s.status] || '•';
        const res = s.result ? `<div class="ag-res">${esc(s.result)}</div>` : '';
        return `<div class="ag-step ${esc(s.status || 'running')}"><span class="ag-ico">${icon}</span><span class="ag-main"><span class="ag-title">${esc(s.title || s.tool || '工具')}</span> <span class="ag-detail">${esc(s.detail || '')}</span>${res}</span></div>`;
      }).join('') + '</div>';
    }
    const cf = m.confirm;
    if (cf) {
      if (cf.status === 'pending') {
        html += `<div class="ag-confirm"><div class="ag-cf-title">⚠ 需要你确认：${esc(cf.title || '修改操作')} <span class="ag-cf-detail">${esc(cf.detail || '')}</span></div>` +
          (cf.preview ? `<pre class="ag-cf-preview">${esc(cf.preview)}</pre>` : '') +
          `<div class="ag-cf-btns"><button class="ac-btn allow" type="button" data-confirm-act="allow">允许执行</button><button class="ac-btn deny" type="button" data-confirm-act="deny">拒绝</button></div></div>`;
      } else {
        html += `<div class="ag-confirm done ${esc(cf.status)}"><div class="ag-cf-title">${cf.status === 'allowed' ? '✓ 已允许' : '⊘ 已拒绝'}：${esc(cf.title || '')} <span class="ag-cf-detail">${esc(cf.detail || '')}</span></div></div>`;
      }
    }
    return html;
  }

  // 思考过程与参考资料合并成一个折叠框的公共判定
  function metaParts(m) {
    const hasSteps = !!((m.steps && m.steps.length) || m.confirm);
    const kbLayers = (m.kb && Array.isArray(m.kb.layers)) ? m.kb.layers : [];
    const hasKb = !!(m.kb && (kbLayers.length || m.kb.status));
    const hasSearch = !!(m.search && ((m.search.results && m.search.results.length) || m.search.status));
    const hasThink = !!(m.thinking && S.settings.show_thinking);
    const kbHits = kbLayers.reduce((s, l) => s + ((l.hits && l.hits.length) || 0), 0);
    const parts = [];
    if (hasSteps) parts.push('工作步骤');
    if (hasKb) parts.push('知识库检索');
    if (hasSearch) parts.push('联网搜索');
    if (hasThink) parts.push('思考过程');
    const label = parts.join(' + ') || '思考过程';
    let meta = '';
    if (hasSteps) meta += `<span class="think-meta">${(m.steps || []).length} 步</span>`;
    if (hasKb) meta += `<span class="think-meta">知识库 ${kbHits} 条</span>`;
    if (hasSearch && m.search.results && m.search.results.length) meta += `<span class="think-meta">${m.search.results.length} 条资料</span>`;
    if (hasThink) meta += `<span class="think-meta">${m.thinking.length} 字符</span>`;
    return { hasSteps, hasKb, hasSearch, hasThink, label, meta };
  }

  function feedbackRowHtml(m) {
    if (!m || m.role !== 'assistant' || !m.content || m.error) return '';
    // 外接 API 模型及其生成的回答不启用「正确 / 有误」评价
    if (isApiModel(currentModel()) || isApiModel(m.model)) return '';
    const fb = m.feedback === 'good' ? 'good' : (m.feedback === 'bad' ? 'bad' : '');
    const tag = fb === 'bad'
      ? '<span class="msg-feed-tag bad">已标记有误 · 不参与知识库检索</span>'
      : (fb === 'good' ? '<span class="msg-feed-tag good">已标记正确</span>' : '');
    return `<span class="fb-inline">
      <button type="button" class="act-btn fb-btn fb-good${fb === 'good' ? ' active' : ''}" data-act="fb-good" aria-pressed="${fb === 'good'}" title="这个回答正确（再点一次可取消标记）">正确</button>
      <button type="button" class="act-btn fb-btn fb-bad${fb === 'bad' ? ' active' : ''}" data-act="fb-bad" aria-pressed="${fb === 'bad'}" title="这个回答有误：不会进入历史对话知识库，已索引的也不会被引用（再点一次可取消标记）">有误</button>
      ${tag}
    </span>`;
  }

  function msgHtml(m, isLast) {
    if (m.role === 'user') {
      const atts = Array.isArray(m.attachments) ? m.attachments : [];
      const attHtml = atts.map(a => {
        if (a.kind === 'image' && a.thumb) {
          return `<div class="msg-att-img" title="${esc(a.name || '图片')}"><img src="${a.thumb}" alt="${esc(a.name || '图片')}"></div>`;
        }
        const ico = a.kind === 'audio' ? '🎵' : '📄';
        const label = a.kind === 'audio'
          ? `${a.name || '音频'}${a.duration ? `（${a.duration} 秒）` : ''}`
          : `${a.name || '文件'}${a.truncated ? '（节选）' : ''}`;
        const tip = a.kind === 'image' ? (a.name || '图片') : (a.work_path ? `${a.name}（工作文件夹：${a.work_path}）` : (a.name || '文件'));
        return `<span class="msg-att-file" title="${esc(tip)}">${ico} ${esc(label)}</span>`;
      }).join('');
      const body = esc(m.content).replace(/\n/g, '<br/>');
      const selCls = S.msgSelMode ? (S.msgSelIds.has(m.id) ? ' selected' : '') : '';
      const pinTag = m.pinned ? '<div class="pin-tag">📌 已置顶（长对话会自动带入摘要）</div>' : '';
      return `<div class="msg user${selCls}${m.pinned ? ' is-pinned' : ''}" id="${esc(m.id)}">
        <div class="msg-main user-main">
          <div class="bubble">${pinTag}${body}${attHtml ? `<div class="msg-atts">${attHtml}</div>` : ''}</div>
          <div class="msg-actions user-actions"><button class="act-btn${m.pinned ? ' active' : ''}" data-act="pin" type="button" title="${m.pinned ? '取消置顶' : '置顶这条消息：长对话压缩时仍会带入模型'}">${m.pinned ? '取消置顶' : '置顶'}</button><button class="act-btn" data-act="edit" type="button" title="修改这条消息并重新回答">编辑</button><button class="act-btn act-del" data-act="delsel" type="button" title="删除消息（可批量选择）">删除</button></div>
        </div>
        <div class="avatar user-avatar">我</div>
      </div>`;
    }

    let thinkHtml = '';
    const mp = metaParts(m);
    if (mp.hasSteps || mp.hasKb || mp.hasSearch || mp.hasThink) {
      // 生成中默认展开；说完（thinkDone）后自动折叠；用户手动点过则尊重用户选择
      const thinkOpen = m.thinkUserToggled ? !!m.thinkOpen : m.thinkDone === false;
      thinkHtml = `<details class="think-box"${thinkOpen || (m.confirm && m.confirm.status === 'pending') ? ' open' : ''}><summary><span class="think-ico">✦</span> ${mp.label} ${mp.meta}</summary><div class="tb-content"><div class="tb-steps">${mp.hasSteps ? stepsHtml(m) : ''}</div><div class="tb-search">${mp.hasKb ? kbBoxHtml(m) : ''}${mp.hasSearch ? searchBoxHtml(m) : ''}</div><div class="think-body">${mp.hasThink ? esc(m.thinking) : ''}</div></div></details>`;
    }

    let bodyHtml;
    if (!m.content && m.error) {
      bodyHtml = '';
    } else if (!m.content) {
      bodyHtml = '<div class="md"><span class="typing-dots"><i></i><i></i><i></i></span></div>';
    } else {
      bodyHtml = `<div class="md">${mdToHtml(m.content)}${m.stopped ? '<span class="stopped-tag">已停止</span>' : ''}</div>`;
    }

    const notices = Array.isArray(m.notices) ? m.notices : [];
    const noticeHtml = notices.length
      ? `<div class="notice-box">${notices.map(t => `<div>ℹ ${esc(t)}</div>`).join('')}</div>` : '';
    const errHtml = m.error
      ? `<div class="err-box">⚠ ${esc(m.error)}<div class="err-actions"><button class="act-btn" data-act="regen" type="button">重试</button><button class="act-btn" data-act="retry-short" type="button" title="把本次上下文缩小一半再重试">缩短上下文重试</button><button class="act-btn" data-act="pick-model" type="button">换个模型</button></div></div>`
      : '';

    const stats = m.stats || {};
    let statHtml = '';
    if (stats.eval_count || stats.tps || stats.elapsed_ms || stats.first_token_ms) {
      const sec = (stats.eval_duration || 0) / 1e9;
      const tps = stats.tps ? Number(stats.tps).toFixed(1) : (stats.eval_count && sec > 0 ? (stats.eval_count / sec).toFixed(1) : '');
      const bits = [];
      if (stats.first_token_ms) bits.push(`首字 ${(Number(stats.first_token_ms) / 1000).toFixed(2)}s`);
      if (stats.eval_count) bits.push(`${stats.eval_count} tokens`);
      if (tps) bits.push(`${tps} tok/s`);
      if (stats.elapsed_ms) bits.push(`总耗时 ${(Number(stats.elapsed_ms) / 1000).toFixed(1)}s`);
      if (stats.cpu_only) bits.push('纯 CPU');
      statHtml += `<span class="msg-stat"><span>${esc(bits.join(' · '))}</span></span>`;
    }
    if (m.ctxInfo && m.ctxInfo.historyOnly) {
      statHtml += `<span class="msg-stat ctx-cut" title="纯历史知识库模式：不发送旧的显存上下文，只把本轮最新问题发给模型，历史靠检索历史对话知识库">纯历史知识库 · 仅发送本轮问题</span>`;
    } else if (m.ctxInfo && m.ctxInfo.droppedRounds > 0) {
      statHtml += `<span class="msg-stat ctx-cut" title="本对话历史超过 ${m.ctxInfo.limit} tokens，这次发送最近 ${m.ctxInfo.keptRounds}/${m.ctxInfo.totalRounds} 轮；更早的 ${m.ctxInfo.droppedRounds} 轮已自动压缩成摘要作为记忆带入（设置里可关闭自动压缩）">上下文取最近 ${m.ctxInfo.keptRounds}/${m.ctxInfo.totalRounds} 轮 · 早期已压缩为摘要</span>`;
    }

    // 多版本切换 / 左右对比（最后一条回答重新生成时自动保留旧版本）
    let verHtml = '';
    let compareHtml = '';
    if (Array.isArray(m.versions) && m.versions.length) {
      const verCount = Math.max(m.versions.length, ((m.verIdx === undefined ? m.versions.length - 1 : m.verIdx) + 1));
      const curVi = (m.verIdx === undefined ? m.versions.length - 1 : m.verIdx);
      if (verCount > 1) {
        const canPrev = !S.streaming && curVi > 0 && !!m.versions[curVi - 1];
        const canNext = !S.streaming && curVi < verCount - 1 && !!m.versions[curVi + 1];
        verHtml = `<div class="ver-ctl" title="每次点「重新生成」都会保留旧回答，可切换对比不同版本">
          <button type="button" class="act-btn" data-act="ver-prev" ${canPrev ? '' : 'disabled'}>‹ 上一版</button>
          <span class="ver-pos">版本 ${curVi + 1}/${verCount}${m.versions[curVi] ? '' : '（生成中…）'}</span>
          <button type="button" class="act-btn" data-act="ver-next" ${canNext ? '' : 'disabled'}>下一版 ›</button>
          <button type="button" class="act-btn${m.compareOpen ? ' active' : ''}" data-act="ver-compare" ${S.streaming ? 'disabled' : ''}>${m.compareOpen ? '收起对比' : '并排对比'}</button>
        </div>`;
        if (m.compareOpen) {
          const cols = [];
          for (let vi = 0; vi < verCount; vi++) {
            const v = m.versions[vi];
            if (!v) continue;
            const vstat = v.stats || {};
            const vinfoline = `${v.model ? esc(modelDisplayName(v.model)) : ''}${vstat.eval_count ? ` · ${vstat.eval_count} tokens` : ''}${vstat.tps ? ` · ${Number(vstat.tps).toFixed(1)} tok/s` : ''}`;
            const body = v.error && !v.content ? `<div class="err-box">⚠ ${esc(v.error)}</div>` : (v.content ? `<div class="md">${mdToHtml(v.content)}</div>` : '<div class="md"><span class="typing-dots"><i></i><i></i><i></i></span></div>');
            cols.push(`<div class="ver-col${vi === curVi ? ' current' : ''}"><div class="ver-col-head"><b>版本 ${vi + 1}</b>${vi === curVi ? '<span class="ver-badge">当前</span>' : ''}<span class="ver-col-meta">${vinfoline}</span></div><div class="ver-col-body">${body}</div></div>`);
          }
          compareHtml = `<div class="ver-compare-grid">${cols.join('')}</div>`;
        }
      }
    }

    let actions = '';
    actions += feedbackRowHtml(m);
    actions += `<button class="act-btn${m.pinned ? ' active' : ''}" data-act="pin" type="button" title="${m.pinned ? '取消置顶' : '置顶这条回答：长对话压缩时仍会带入模型'}">${m.pinned ? '取消置顶' : '置顶'}</button>`;
    if (m.content) actions += '<button class="act-btn" data-act="copy" type="button">复制</button>';
    if (m.content && !S.streaming) actions += '<button class="act-btn" data-act="continue" type="button" title="让模型接着这条回答继续往下写">继续生成</button>';
    if (m.content && !S.streaming) actions += '<button class="act-btn" data-act="summarize" type="button" title="用简洁要点总结这条回答">摘要本条</button>';
    if (m.content && !S.streaming) actions += '<button class="act-btn" data-act="compact-here" type="button" title="把到这里为止的对话压缩成摘要，之后只带摘要和后面的新消息">压缩到此处</button>';
    if (!S.streaming) actions += '<button class="act-btn" data-act="regen" type="button" title="从这条回答重新生成">重新生成</button>';
    actions += '<button class="act-btn act-del" data-act="delsel" type="button" title="删除消息（可批量选择）">删除</button>';

    const selCls = S.msgSelMode ? (S.msgSelIds.has(m.id) ? ' selected' : '') : '';
    return `<div class="msg assistant${selCls}${m.pinned ? ' is-pinned' : ''}" id="${esc(m.id)}">
      <div class="avatar ai-avatar">${AI_LOGO}</div>
      <div class="msg-main">
        ${m.pinned ? '<div class="pin-tag">📌 已置顶（长对话会自动带入摘要）</div>' : ''}
        ${thinkHtml}
        ${noticeHtml}
        ${verHtml}
        ${compareHtml}
        ${bodyHtml}
        ${errHtml}
        <div class="msg-actions">${actions}${m.model ? `<span class="msg-model" title="${esc(modelSource(m.model) || '本机 Ollama')}">${esc(modelDisplayName(m.model))}${modelSource(m.model) ? ' · ' + esc(modelSource(m.model)) : ''}</span>` : ''}${statHtml}</div>
      </div>
    </div>`;
  }

  function renderMessages(forceBottom) {
    const conv = currentConv();
    const has = !!(conv && conv.messages.length);
    welcomeEl.classList.toggle('hidden', has);
    chatTitleEl.textContent = conv ? (conv.title || '新对话') : '新对话';
    if (!has) {
      msgListEl.innerHTML = '';
      messagesEl.scrollTop = 0;
      S.msgSelMode = false;
      S.msgSelIds = new Set();
      msgListEl.classList.remove('sel-mode');
      updateMsgSelBar();
      scheduleRailUpdate(true);
      return;
    }
    const keepTop = messagesEl.scrollTop;
    const msgs = conv.messages;
    if (S.msgSelMode) {
      // 只保留当前对话里还存在的选中项
      const ids = new Set(msgs.map(m => m.id));
      S.msgSelIds = new Set([...S.msgSelIds].filter(id => ids.has(id)));
    }
    msgListEl.classList.toggle('sel-mode', !!S.msgSelMode);
    msgListEl.innerHTML = msgs.map((m, i) => msgHtml(m, i === msgs.length - 1)).join('');
    updateMsgSelBar();
    const toBottom = forceBottom === true ? true : (forceBottom === false ? false : S.stickBottom);
    if (toBottom) scrollToBottom();
    else messagesEl.scrollTop = keepTop;
    captureMessageAnchor();
    scheduleRailUpdate(true);
    if (S.convFind && S.convFind.open && S.convFind.q) applyFindHighlights();
  }

  /* ---------------- 消息批量删除（像相册批量选图） ---------------- */
  function updateMsgSelBar() {
    if (!msgSelBar) return;
    msgSelBar.classList.toggle('hidden', !S.msgSelMode);
    const n = S.msgSelIds ? S.msgSelIds.size : 0;
    if (msgSelCount) msgSelCount.textContent = `已选 ${n} 条`;
    if (btnMsgSelDelete) btnMsgSelDelete.disabled = n === 0;
    const conv = currentConv();
    if (btnMsgSelAll) btnMsgSelAll.textContent = (conv && n >= conv.messages.length && conv.messages.length) ? '取消全选' : '全选';
  }

  function enterMsgSelMode() {
    if (S.streaming) { toast('正在生成中，请先停止再删除对话'); return; }
    const conv = currentConv();
    if (!conv || !conv.messages.length) { toast('当前没有可删除的对话内容'); return; }
    S.msgSelMode = true;
    S.msgSelIds = new Set();
    msgListEl.classList.add('sel-mode');
    renderMessages(false);
    updateMsgSelBar();
    toast('选择要删除的消息，选好后点「删除所选」', 2600);
  }

  function exitMsgSelMode(rerender) {
    const was = S.msgSelMode || (S.msgSelIds && S.msgSelIds.size);
    S.msgSelMode = false;
    S.msgSelIds = new Set();
    msgListEl.classList.remove('sel-mode');
    if (was && rerender !== false) renderMessages(false);
    updateMsgSelBar();
  }

  function toggleMsgSel(id) {
    if (!S.msgSelMode) return;
    if (S.msgSelIds.has(id)) S.msgSelIds.delete(id);
    else S.msgSelIds.add(id);
    const el = document.getElementById(id);
    if (el) el.classList.toggle('selected', S.msgSelIds.has(id));
    updateMsgSelBar();
  }

  function toggleMsgSelAll() {
    const conv = currentConv();
    if (!conv) return;
    if (S.msgSelIds.size >= conv.messages.length) S.msgSelIds = new Set();
    else S.msgSelIds = new Set(conv.messages.map(m => m.id));
    renderMessages(false);
    updateMsgSelBar();
  }

  function deleteSelectedMsgs() {
    const conv = currentConv();
    if (!conv || !S.msgSelIds.size) return;
    const ids = new Set(S.msgSelIds);
    const before = conv.messages.length;
    conv.messages = conv.messages.filter(m => !ids.has(m.id));
    const removed = before - conv.messages.length;
    conv.updatedAt = Date.now();
    S.msgSelMode = false;
    S.msgSelIds = new Set();
    S.stickBottom = true;
    msgListEl.classList.remove('sel-mode');
    renderSidebar();
    renderMessages(true);
    updateMsgSelBar();
    scheduleSave();
    toast(`已删除 ${removed} 条对话内容`);
  }

  let lastScrollTop = 0;

  function scrollToBottom() {
    S.stickBottom = true;
    messagesEl.scrollTop = messagesEl.scrollHeight;
    lastScrollTop = messagesEl.scrollTop;
  }

  function isNearBottom() {
    return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 140;
  }

  // 记录用户的滚动意图：向上滚离底部就停止自动跟随，滚回底部自动恢复
  function bindMessageScroll() {
    messagesEl.addEventListener('scroll', () => {
      const top = messagesEl.scrollTop;
      const atBottom = messagesEl.scrollHeight - top - messagesEl.clientHeight <= 24;
      if (top < lastScrollTop - 1 && !atBottom) S.stickBottom = false;
      else if (atBottom) S.stickBottom = true;
      lastScrollTop = top;
      captureMessageAnchor();
      scheduleRailUpdate(false);
    }, { passive: true });
    messagesEl.addEventListener('wheel', (e) => {
      if (e.deltaY < 0) S.stickBottom = false; // 滚轮往上 = 明确要看上面的内容
    }, { passive: true });
    messagesEl.addEventListener('keydown', (e) => {
      if (['PageUp', 'ArrowUp', 'Home'].includes(e.key)) S.stickBottom = false;
    });
    messagesEl.addEventListener('touchmove', () => { S.stickBottom = false; }, { passive: true });
    messagesEl.addEventListener('touchend', () => { S.stickBottom = isNearBottom(); }, { passive: true });
  }

  /* ---------------- 右侧对话短杠导航（类豆包）：每条用户提问 1 杠、每条 AI 回答 1 杠 ---------------- */
  const MSG_RAIL = { raf: 0, force: false, sig: '', active: -1 };
  const MSG_VIEW = { anchorId: '', anchorOffset: 0, fixRaf: 0 };

  // 记录当前阅读位置对应的消息（窗口缩放 / 行数重排时用来保持阅读位置不跳走）
  function captureMessageAnchor() {
    if (!messagesEl || !msgListEl) return;
    if (S.stickBottom) { MSG_VIEW.anchorId = ''; MSG_VIEW.anchorOffset = 0; return; }
    const mr = messagesEl.getBoundingClientRect();
    const nodes = msgListEl.children;
    for (let i = 0; i < nodes.length; i++) {
      const r = nodes[i].getBoundingClientRect();
      if (r.bottom > mr.top + 2) {
        MSG_VIEW.anchorId = nodes[i].id || '';
        MSG_VIEW.anchorOffset = r.top - mr.top;
        return;
      }
    }
    MSG_VIEW.anchorId = '';
    MSG_VIEW.anchorOffset = 0;
  }

  // 窗口宽高变化 / 面板开合导致消息换行数变化后：在底部就继续贴底，看历史则保持原消息在原高度
  function keepMessagePositionAfterReflow() {
    if (!messagesEl || !msgListEl || !msgListEl.children.length) {
      scheduleRailUpdate(true);
      return;
    }
    if (S.stickBottom) {
      messagesEl.scrollTop = messagesEl.scrollHeight;
      lastScrollTop = messagesEl.scrollTop;
      scheduleRailUpdate(true);
      return;
    }
    const id = MSG_VIEW.anchorId;
    if (id) {
      const el = document.getElementById(id);
      if (el) {
        const mr = messagesEl.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const delta = (r.top - mr.top) - MSG_VIEW.anchorOffset;
        if (Math.abs(delta) >= 0.5) {
          const maxTop = Math.max(0, messagesEl.scrollHeight - messagesEl.clientHeight);
          const next = Math.max(0, Math.min(maxTop, messagesEl.scrollTop + delta));
          if (Math.abs(next - messagesEl.scrollTop) >= 0.5) {
            messagesEl.scrollTop = next;
            lastScrollTop = messagesEl.scrollTop;
          }
        }
      }
    }
    scheduleRailUpdate(true);
  }

  function scheduleReflowFix() {
    if (MSG_VIEW.fixRaf) return;
    MSG_VIEW.fixRaf = requestAnimationFrame(() => {
      MSG_VIEW.fixRaf = 0;
      keepMessagePositionAfterReflow();
    });
  }

  function railSnippet(m) {
    let t = String((m && m.content) || '')
      .replace(/```[\s\S]*?```/g, ' [代码] ')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[#>*_~|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!t && m && Array.isArray(m.attachments) && m.attachments.length) {
      t = `[${m.attachments.length} 个附件]`;
    }
    if (!t) t = m && m.role === 'assistant' ? '（无文字回答）' : '（无文字）';
    return t.length > 48 ? t.slice(0, 48) + '…' : t;
  }

  function computeRailActive(n) {
    if (!n) return 0;
    if (messagesEl.scrollTop + messagesEl.clientHeight >= messagesEl.scrollHeight - 12) return n - 1;
    if (messagesEl.scrollTop <= 24) return 0;
    const mr = messagesEl.getBoundingClientRect();
    const refY = mr.top + Math.min(150, messagesEl.clientHeight * 0.3);
    let active = 0;
    const nodes = msgListEl.children;
    for (let i = 0; i < nodes.length && i < n; i++) {
      const r = nodes[i].getBoundingClientRect();
      if (r.top <= refY + 4) active = i;
      else break;
    }
    return Math.min(active, n - 1);
  }

  function renderMsgRail(force) {
    if (!msgRailEl || !msgRailTrackEl) return;
    const conv = currentConv();
    const msgs = (conv && conv.messages) || [];
    if (!msgs.length) {
      msgRailEl.classList.add('hidden');
      msgRailTrackEl.innerHTML = '';
      msgRailTrackEl.style.top = '';
      MSG_RAIL.sig = '';
      MSG_RAIL.active = -1;
      return;
    }
    msgRailEl.classList.remove('hidden');
    const railH = msgRailEl.clientHeight;
    if (railH < 80) return; // 布局尚未完成时由后续 resize/render 触发
    const n = msgs.length;
    const RAIL_MAX = 28;
    const step = 12; // 短杠间距固定 12px（更紧凑，接近豆包）：杠多杠少密度都不变
    const active = computeRailActive(n);
    const hiddenBefore = n > RAIL_MAX;
    const renderStart = hiddenBefore ? n - RAIL_MAX : 0; // 超过 28 条时隐藏前面的旧杠，只显示最后 28 条
    const renderEnd = n - 1;
    const count = renderEnd - renderStart + 1;
    // 不足 28 条（以及满 28 条）整组垂直居中；超过 28 条时同样让这 28 条居中
    const top = Math.max(4, Math.round((railH - count * step) / 2));
    const sig = [conv.id, n, renderStart, renderEnd, step, top, hiddenBefore ? 1 : 0].join('|');
    if (force || sig !== MSG_RAIL.sig) {
      let html = '';
      const fadeCount = 6;
      for (let i = renderStart; i <= renderEnd; i++) {
        const m = msgs[i] || {};
        const role = m.role === 'user' ? 'user' : 'assistant';
        const label = `${i + 1}. ${role === 'user' ? '你' : 'AI'}：${railSnippet(m)}`;
        // 超过 28 条时，最上面（最旧、靠隐藏边缘）的 6 条颜色稍微变淡，向下渐回正常
        const pos = i - renderStart;
        const alpha = (hiddenBefore && pos < fadeCount)
          ? (0.72 + 0.28 * (pos / (fadeCount - 1))).toFixed(2)
          : '1';
        html += `<button type="button" class="msg-rail-tick ${role}${i === active ? ' active' : ''}" data-idx="${i}" title="${esc(label)}" aria-label="${esc(label)}" style="height:${step}px;--tick-alpha:${alpha}"></button>`;
      }
      msgRailTrackEl.innerHTML = html;
      msgRailTrackEl.style.top = top + 'px';
      MSG_RAIL.sig = sig;
      MSG_RAIL.active = active;
    } else if (MSG_RAIL.active !== active) {
      for (const t of msgRailTrackEl.children) {
        t.classList.toggle('active', Number(t.dataset.idx) === active);
      }
      MSG_RAIL.active = active;
    }
  }

  function scheduleRailUpdate(force) {
    if (!msgRailEl) return;
    if (force) MSG_RAIL.force = true;
    if (MSG_RAIL.raf) return;
    MSG_RAIL.raf = requestAnimationFrame(() => {
      MSG_RAIL.raf = 0;
      const f = MSG_RAIL.force;
      MSG_RAIL.force = false;
      renderMsgRail(f);
    });
  }

  function scrollToRailIndex(idx) {
    const conv = currentConv();
    const m = conv && conv.messages[idx];
    if (!m) return;
    const el = document.getElementById(m.id);
    if (!el) return;
    const mr = messagesEl.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const raw = messagesEl.scrollTop + (er.top - mr.top) - 18;
    const maxTop = Math.max(0, messagesEl.scrollHeight - messagesEl.clientHeight);
    messagesEl.scrollTo({ top: Math.max(0, Math.min(maxTop, raw)), behavior: 'smooth' });
  }

  /* 流式增量：原地更新最后一条 assistant 消息（不整表重绘） */
  let rafPending = false;
  function scheduleStreamPatch() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      patchStreamingMsg();
    });
  }

  function patchStreamingMsg() {
    const conv = currentConv();
    if (!conv) return;
    const m = conv.messages[conv.messages.length - 1];
    if (!m || m.role !== 'assistant') return;
    m._verDirty = true;
    const el = document.getElementById(m.id);
    if (!el) return;
    const main = el.querySelector('.msg-main');
    if (!main) return;

    // 思考过程 + 参考资料：合并成一个折叠框（生成中默认展开；用户手动点过则不强制展开）
    let tb = main.querySelector('.think-box');
    const mp = metaParts(m);
    if (mp.hasSteps || mp.hasKb || mp.hasSearch || mp.hasThink) {
      if (!tb) {
        const wantOpen = m.thinkUserToggled ? !!m.thinkOpen : m.thinkDone === false;
        tb = document.createElement('details');
        tb.className = 'think-box';
        if (wantOpen) tb.setAttribute('open', '');
        tb.innerHTML = '<summary><span class="think-ico">✦</span> <span class="tb-label"></span><span class="tb-meta"></span></summary><div class="tb-content"><div class="tb-steps"></div><div class="tb-search"></div><div class="think-body"></div></div>';
        main.insertBefore(tb, main.firstChild);
      }
      // 有等待用户确认的操作时强制展开，避免用户看不到确认按钮
      if (m.confirm && m.confirm.status === 'pending' && !tb.open) tb.setAttribute('open', '');
      const labelEl = tb.querySelector('.tb-label');
      if (labelEl) labelEl.textContent = mp.label;
      const metaEl = tb.querySelector('.tb-meta');
      if (metaEl) metaEl.innerHTML = mp.meta;
      const stEl = tb.querySelector('.tb-steps');
      if (stEl) {
        const stHtml = mp.hasSteps ? stepsHtml(m) : '';
        if (stEl.innerHTML !== stHtml) stEl.innerHTML = stHtml;
      }
      const srEl = tb.querySelector('.tb-search');
      if (srEl) {
        const sHtml = (mp.hasKb ? kbBoxHtml(m) : '') + (mp.hasSearch ? searchBoxHtml(m) : '');
        if (srEl.innerHTML !== sHtml) srEl.innerHTML = sHtml;
      }
      const body = tb.querySelector('.think-body');
      if (body) {
        const near = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
        const txt = mp.hasThink ? m.thinking : '';
        if (body.textContent !== txt) body.textContent = txt;
        if (near) body.scrollTop = body.scrollHeight;
      }
    } else if (tb) {
      tb.remove();
    }

    // 正文
    const md = main.querySelector('.md');
    if (md) {
      if (m.content) md.innerHTML = mdToHtml(m.content);
      else if (!md.querySelector('.typing-dots')) md.innerHTML = '<span class="typing-dots"><i></i><i></i><i></i></span>';
    }

    if (S.stickBottom) {
      messagesEl.scrollTop = messagesEl.scrollHeight;
      lastScrollTop = messagesEl.scrollTop;
    }
  }

  /* ============================================================
   * 模型下拉 / Ollama 状态
   * ============================================================ */
  function isChatModel(m) {
    if (!m || !m.name) return false;
    if (m.chat === false || m.is_asr || m.is_embed) return false;
    if (/asr|embed/i.test(m.name)) return false;
    return true;
  }
  function modelParamOf(model) {
    const mp = S.settings && S.settings.model_params;
    if (!mp || typeof mp !== 'object') return {};
    const v = mp[model || ''];
    return (v && typeof v === 'object') ? v : {};
  }
  function effectiveTemperature(model) {
    const v = modelParamOf(model).temperature;
    return (v !== undefined && v !== null && v !== '' && isFinite(Number(v))) ? Number(v) : Number(S.settings.temperature);
  }
  function effectiveSystemPrompt(model) {
    const v = modelParamOf(model).system_prompt;
    return (typeof v === 'string' && v.trim()) ? v : (S.settings.system_prompt || '');
  }
  function chatModels() {
    let list = S.models.filter(isChatModel);
    if (S.settings.block_third_api) list = list.filter(m => m.local !== false);
    // 按提供商分组保持顺序稳定，每组内把「常用模型」置顶
    const pinned = Array.isArray(S.settings.pinned_models) ? S.settings.pinned_models : [];
    const groups = [], gmap = {};
    for (const m of list) {
      const gid = m.local === false ? ('api:' + (m.provider || m.provider_name || '')) : 'local';
      if (!gmap[gid]) { gmap[gid] = []; groups.push(gmap[gid]); }
      gmap[gid].push(m);
    }
    const out = [];
    for (const g of groups) {
      const gs = g.slice().sort((a, b) => {
        const pa = pinned.includes(modelKey(a)) ? 0 : 1;
        const pb = pinned.includes(modelKey(b)) ? 0 : 1;
        return pa - pb;
      });
      out.push(...gs);
    }
    return out;
  }
  // 模型的唯一标识：本机 Ollama 模型就是模型名；API 模型是 api|<服务商>|<远程模型名>
  function modelKey(m) { return (m && (m.id || m.name)) || ''; }
  function findModel(key) {
    if (!key) return null;
    return S.models.find(x => modelKey(x) === key) || S.models.find(x => x.name === key) || null;
  }
  // 页面上展示的模型名（API 模型去掉 api|服务商| 前缀，只显示远程模型名）
  function modelDisplayName(key) {
    const m = findModel(key);
    if (m) return m.name || key || '';
    const s = String(key || '');
    if (s.startsWith('api|')) { const p = s.split('|'); return p.slice(2).join('|') || s; }
    return s;
  }
  function modelSource(key) {
    const m = findModel(key);
    return (m && m.local === false) ? (m.provider_name || 'API') : '';
  }

  // 当前模型能力：只有可对话的模型才可能支持 思考 / 联网 / 工作
  // thinkAuto = API 模型的思考由模型自身决定（OpenAI 兼容接口无法可靠开关），按钮显示「思考 自动」
  function modelCaps(key) {
    const m = findModel(key);
    const chat = isChatModel(m);
    const auto = chat && !!(m && m.thinking) && m.think_ctrl === false;
    return {
      chat: chat,
      thinking: chat && !!(m && m.thinking),
      thinkAuto: auto,
      web: chat && !!(m && m.web !== false), // 联网搜索 = 搜索资料后注入上下文，任意对话模型可用
      work: chat && !!(m && m.tools),
      vision: chat && !!(m && m.vision), // 看图（视觉理解）：可以导入图片提问
      audio: chat && !!(m && m.audio), // 听音频（音频输入）：可以导入音频提问
    };
  }

  // 统一绘制顶部开关按钮：supported=false → 灰显虚线边框 + 「不支持」，不可开启
  function paintChip(btn, supported, on, label, tipOn, tipOff, tipNo) {
    if (!btn) return;
    btn.classList.toggle('on', supported && on);
    btn.classList.toggle('think-off', supported && !on);
    btn.classList.toggle('unsupported', !supported);
    btn.setAttribute('aria-disabled', supported ? 'false' : 'true');
    const txt = btn.querySelector('span');
    if (txt) txt.textContent = supported ? `${label} ${on ? '开' : '关'}` : `${label} 不支持`;
    btn.title = supported ? (on ? tipOn : tipOff) : tipNo;
  }

  function currentModel() {
    return modelSelect.value || S.settings.chat_model || '';
  }

  // 是否是外接 API 模型：外接 API 模式下不启用本地知识库/历史对话库/记忆模式/回答评价，上下文仅在本地保存
  function isApiModel(key) {
    const k = String(key || currentModel() || '');
    if (!k) return false;
    if (k.startsWith('api|')) return true;
    const m = findModel(k);
    return !!(m && m.local === false);
  }

  const PREFERRED_MODELS = ['qwen3:8b', 'qwen3:8b-nothink', 'qwen3:8b-think', 'qwen3:14b', 'qwen3:4b', 'qwen2.5:7b', 'llama3.1:8b', 'gemma4:e4b'];
  function pickDefaultModel(chats) {
    for (const p of PREFERRED_MODELS) {
      const m = chats.find(x => x.name === p && x.local !== false);
      if (m) return modelKey(m);
    }
    const q = chats.find(x => /qwen/i.test(x.name || '') && x.local !== false);
    return q ? modelKey(q) : (chats.length ? modelKey(chats[0]) : '');
  }

  /* ---------- 模型下拉菜单：每行带「详情」展开按钮，展开看简介与支持的能力 ---------- */
  const MODEL_INTROS = [
    { re: /^qwen3:8b/i, text: '通义千问 3 代 8B 通用对话模型，默认主力：中文理解与推理均衡，支持深度思考，8GB 显存可流畅运行。' },
    { re: /^qwen3:14b/i, text: '通义千问 3 代 14B 旗舰款：复杂推理、写作和代码质量更好，但 8GB 显存放不下，会有一部分跑到内存，速度明显变慢。' },
    { re: /^qwen3:4b/i, text: '通义千问 3 代 4B 轻量款：占用小、响应快，支持深度思考，适合日常问答和小显存场景。' },
    { re: /^qwen3-vl/i, text: '通义千问 3 视觉理解模型（8B）：除了文字对话还能“看图”，可以发图片让它识别、描述或回答关于图片的问题。' },
    { re: /^qwen3-embedding/i, text: '文本向量化模型：只能把文字转成向量，不能对话。' },
    { re: /^qwen2\.5:7b/i, text: '通义千问 2.5 代 7B 通用模型：中文稳定、支持工具调用；没有深度思考模式，回答更直接。' },
    { re: /^qwen2\.5:3b/i, text: '通义千问 2.5 代 3B 小模型：体积小、速度快、显存占用低，适合简单问答和快速草稿。' },
    { re: /^llama3\.1/i, text: 'Meta Llama 3.1 8B 通用模型：英文写作和逻辑推理表现不错，中文也可用；支持工具调用，没有深度思考模式。' },
    { re: /^phi4-mini/i, text: '微软 Phi-4 mini（3.8B）：体量小但数学和推理不弱，支持工具调用，没有深度思考模式。' },
    { re: /^gemma4:e4b-vision/i, text: 'Google Gemma 4 多模态版：支持看图、听音频输入，也支持深度思考和工具调用，综合能力均衡。' },
    { re: /^gemma4/i, text: 'Google Gemma 4 轻量多模态架构（约 7.5B 参数）：支持深度思考和工具调用，综合能力均衡。' },
    { re: /^novel-writer/i, text: '小说 / 网文写作向的微调模型（7.6B）：擅长续写、润色和网文风格创作，支持工具调用，没有深度思考模式。' },
    { re: /^elisnovel/i, text: '14B 小说写作向微调模型（q4_k 量化）：长文写作和文风表现较好，支持深度思考与工具调用，但占显存多、速度偏慢。' },
  ];
  // API 模型（One API / 第三方）的简介：按远程模型名模糊匹配
  const API_INTROS = [
    { re: /deepseek[-_ ]?r1|deepseek[-_ ]?reasoner/i, text: 'DeepSeek 推理模型（R1 / Reasoner）：回答前会自动进行长链条推理，数学、代码、逻辑题很强；思考由模型自动进行，不支持函数工具调用。' },
    { re: /deepseek/i, text: 'DeepSeek 通用对话模型（V3 / Chat 系列）：中文写作、问答、代码能力均衡，支持函数工具调用；由 API 服务商在云端运行，不占本机显存。' },
    { re: /qwen3.*(max|plus|235b|32b|30b)|qwq/i, text: '通义千问 3 系列大参数模型：综合能力强，部分型号支持深度思考与工具调用，由 API 服务商在云端运行。' },
    { re: /qwen|qwq/i, text: '通义千问（Qwen）系列 API 模型：中文理解和写作能力好，具体是否支持深度思考 / 工具调用取决于型号，由 API 服务商在云端运行。' },
    { re: /gpt-4o|gpt-4\.1|chatgpt-4o/i, text: 'OpenAI GPT-4o 系列多模态模型：文字、图片理解都很强，支持工具调用，由 API 服务商在云端运行。' },
    { re: /gpt-5|^o1|^o3|^o4/i, text: 'OpenAI 推理系列模型：回答前自动进行内部推理，复杂问题表现好；由 API 服务商在云端运行。' },
    { re: /^gpt/i, text: 'OpenAI GPT 系列模型：综合通用能力强，支持工具调用，由 API 服务商在云端运行。' },
    { re: /claude/i, text: 'Anthropic Claude 系列模型：长文写作、代码和指令遵循能力强，由 API 服务商在云端运行。' },
    { re: /gemini/i, text: 'Google Gemini 系列模型：多模态与长上下文能力好，由 API 服务商在云端运行。' },
    { re: /glm|chatglm/i, text: '智谱 GLM 系列模型：中文对话与工具调用表现稳定，由 API 服务商在云端运行。' },
    { re: /kimi|moonshot/i, text: '月之暗面 Kimi（Moonshot）系列模型：长文本阅读与中文写作突出，由 API 服务商在云端运行。' },
    { re: /doubao|ep-.*(doubao)?/i, text: '字节豆包（Doubao）系列模型：中文对话与创作均衡，由 API 服务商在云端运行。' },
    { re: /grok/i, text: 'xAI Grok 系列模型：通用推理与实时信息能力较强，由 API 服务商在云端运行。' },
    { re: /glm|ernie|hunyuan|baichuan|minimax|yi-|spark/i, text: '国产大模型 API：中文对话能力好，由 API 服务商在云端运行，不占本机显存。' },
  ];
  function modelIntro(m) {
    const nm = m.name || '';
    if (m.local !== false) {
      for (const it of MODEL_INTROS) if (it.re.test(nm)) return it.text;
      const fam = m.family || '未知架构';
      return `${fam} 家族的对话模型，参数量约 ${m.params || '未知'}${m.quant ? '（' + m.quant + ' 量化）' : ''}，可进行文字对话。`;
    }
    for (const it of API_INTROS) if (it.re.test(nm)) {
      return it.text + `（来源：${m.provider_name || 'API'}；思考 / 工具能力为按模型名推断，仅供参考。）`;
    }
    return `来自「${m.provider_name || 'API'}」的 API 模型「${nm}」，通过 OpenAI 兼容接口在云端运行，不占本机显存。是否支持深度思考 / 工具调用为按模型名推断，仅供参考。`;
  }
  // 能力标签：前三个对应顶部三个开关（不支持的也列出来，灰显打 ✕），视觉 / 音频只在支持时列出
  function modelCapTags(m) {
    const caps = modelCaps(modelKey(m));
    const list = [
      { label: caps.thinkAuto ? '深度思考（模型自动）' : '深度思考', on: caps.thinking },
      { label: '联网搜索', on: caps.web },
      { label: '工作模式（工具调用）', on: caps.work },
    ];
    if (m.vision) list.push({ label: '看图（视觉理解）', on: true });
    if (m.audio) list.push({ label: '听音频（音频输入）', on: true });
    return list;
  }

  const mmExpanded = new Set(); // 已展开「详情」的模型（key = modelKey(m)）
  const MM_CHEV = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';

  function vramFitInfo(m) {
    if (!m || m.local === false || !S.vramInfo || !(Number(S.vramInfo.vram_total_mb) > 0)) return null;
    const sizeMB = (Number(m.size) || 0) / 1048576;
    if (!sizeMB) return null;
    const total = Number(S.vramInfo.vram_total_mb);
    const free = Number(S.vramInfo.vram_free_mb) || 0;
    const gb = x => (x / 1024).toFixed(1) + ' GB';
    if (sizeMB <= free) return { cls: 'ok', text: `显存充足：模型 ${gb(sizeMB)}，当前可用 ${gb(free)}` };
    if (sizeMB <= total) return { cls: 'warn', text: `显存可能不足：模型 ${gb(sizeMB)}，当前可用 ${gb(free)} / 共 ${gb(total)}；可能部分卸载到内存变慢` };
    return { cls: 'bad', text: `显存不够：模型 ${gb(sizeMB)} > 共 ${gb(total)}，会卸载到内存 / CPU 运行，速度较慢` };
  }
  function vramFitHtml(m) {
    const f = vramFitInfo(m);
    return f ? `<p class="mk-fit ${f.cls}">${esc(f.text)}</p>` : '';
  }
  function refreshVramSummary() {
    if (!api() || !api().vram_summary) return Promise.resolve();
    return api().vram_summary().then(r => {
      if (r && r.ok) { S.vramInfo = r; renderModelMenu(); renderModelManager(); }
    }).catch(() => {});
  }
  function renderModelMenu() {
    if (!modelMenu) return;
    const chats = chatModels();
    const cur = currentModel();
    if (modelBtnName) {
      const src = modelSource(cur);
      modelBtnName.textContent = (modelDisplayName(cur) || '未选择模型') + (src ? ` · ${src}` : '');
    }
    if (!chats.length) {
      modelMenu.innerHTML = '<div class="mk-empty">未找到对话模型（请确认 Ollama 已启动，或在「设置 → API 接入」里填好 One API / 第三方 API）</div>';
      return;
    }
    // 菜单按「提供商」分组：先本机 Ollama，再每个第三方提供商各自一组（标题显示提供商名字）
    let lastGrp = '';
    modelMenu.innerHTML = chats.map(m => {
      const name = m.name || '';
      const key = modelKey(m);
      const grp = m.local === false ? ('api:' + (m.provider || m.provider_name || '')) : 'local';
      let sep = '';
      if (grp !== lastGrp) {
        lastGrp = grp;
        sep = grp === 'local'
          ? '<div class="mk-sep">本机 Ollama · 直接调用</div>'
          : `<div class="mk-sep">${esc(m.provider_name || '第三方 API')} · 第三方 API</div>`;
      }
      const active = key === cur;
      const open = mmExpanded.has(key);
      const badge = ''; // 提供商名字已经在分组标题里显示，行内不再重复徽章
      const capsHtml = modelCapTags(m).map(c => `<span class="mk-cap${c.on ? '' : ' off'}">${c.on ? '✓' : '✕'} ${esc(c.label)}</span>`).join('');
      const meta = [];
      if (m.local !== false) {
        if (m.params) meta.push(`参数 ${m.params}`);
        if (m.family) meta.push(`架构 ${m.family}`);
        if (m.quant) meta.push(`量化 ${m.quant}`);
        if (m.size) meta.push(`文件 ${fmtSize(m.size)}`);
      } else {
        meta.push(`来源 ${m.provider_name || 'API'}`);
        meta.push('云端 API · 不占本机显存');
      }
      return `${sep}<div class="mk-item${active ? ' active' : ''}${open ? ' open' : ''}" data-model="${esc(key)}">
        <div class="mk-row" role="option" aria-selected="${active ? 'true' : 'false'}" title="点击切换到 ${esc(name)}">
          <span class="mk-name">${esc(name)}</span>${badge}
          ${active ? '<span class="mk-check">✓ 使用中</span>' : ''}
          <button type="button" class="mk-expand" title="展开 / 收起：模型简介与支持的能力" aria-expanded="${open ? 'true' : 'false'}">详情${MM_CHEV}</button>
        </div>
        <div class="mk-detail">
          <p class="mk-desc">${esc(modelIntro(m))}</p>
          ${meta.length ? `<p class="mk-meta">${esc(meta.join(' · '))}</p>` : ''}
          ${vramFitHtml(m)}
          <div class="mk-caps">${capsHtml}</div>
        </div>
      </div>`;
    }).join('');
  }

  function setModelMenuOpen(open) {
    if (!modelMenu) return;
    if (open && !mmExpanded.has('__inited')) {
      mmExpanded.add('__inited');
      const cur = currentModel();
      if (cur) mmExpanded.add(cur); // 首次打开自动展开当前模型的详情
    }
    if (open) { renderModelMenu(); refreshVramSummary(); }
    modelMenu.classList.toggle('hidden', !open);
    if (modelPill) modelPill.classList.toggle('open', open);
    if (modelBtn) modelBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function fillModelSelects() {
    const chats = chatModels();
    // 下拉列表按「提供商」分组显示：本机 Ollama 一组，每个第三方提供商各一组（组名 = 提供商名字）
    const groups = [];
    const gmap = {};
    const opt = m => `<option value="${esc(modelKey(m))}">${esc(m.name)}</option>`;
    for (const m of chats) {
      const gid = m.local === false ? ('api:' + (m.provider || m.provider_name || '')) : 'local';
      const glabel = m.local === false ? `${m.provider_name || '第三方 API'}（第三方 API）` : '本机 Ollama（直接调用）';
      if (!gmap[gid]) { gmap[gid] = { label: glabel, items: [] }; groups.push(gmap[gid]); }
      gmap[gid].items.push(m);
    }
    const opts = groups.map(g => `<optgroup label="${esc(g.label)}">${g.items.map(opt).join('')}</optgroup>`).join('');
    modelSelect.innerHTML = opts || '<option value="">未找到对话模型</option>';

    let sel = S.settings.chat_model;
    if (!sel || !chats.some(m => modelKey(m) === sel)) sel = pickDefaultModel(chats);
    modelSelect.value = sel;
    S.settings.chat_model = sel;

    // 设置弹窗中的默认模型
    setChatModel.innerHTML = opts || '<option value="">未找到对话模型</option>';
    setChatModel.value = sel;
    renderModelMenu();
    updateThinkBtn();
    updateWebBtn();
    updateWorkBtn();
    updateKbBtn();
    applyApiModeUi();
  }

  // 顶部「联网」按钮：点击切换开 / 关（存进设置）；当前模型不支持时灰显「不支持」，点了只提示不切换
  function updateWebBtn() {
    const btn = $('#btnWeb');
    if (!btn) return;
    const key = currentModel();
    const caps = modelCaps(key);
    const on = S.settings.web_search !== false;
    paintChip(btn, caps.web, on, '联网',
      '联网搜索：已开启 —— 回答前先搜索最新网页资料，更准但慢几秒；点击关闭',
      '联网搜索：已关闭 —— 只用模型自身知识回答，更快；点击开启',
      `当前模型 ${modelDisplayName(key) || '（未选）'} 不支持联网搜索，无法开启`);
  }

  function isCpuOnly() {
    return !!(S.settings && S.settings.cpu_only);
  }

  // 顶部「纯 CPU」按钮：点击切换纯 CPU / 显卡推理（存进设置；后端切换时会卸载当前已加载模型并按新模式重载）
  function updateCpuBtn() {
    const btn = $('#btnCpu');
    if (!btn) return;
    const on = !!S.settings.cpu_only;
    paintChip(btn, true, on, '纯 CPU',
      '纯 CPU 推理：已开启 —— 模型载入内存并用 CPU 计算，不占用显卡（速度较慢）；点击关闭恢复显卡推理',
      '纯 CPU 推理：已关闭 —— 使用显卡推理；点击开启后模型改用内存和 CPU 计算，不占用显卡',
      '');
  }

  // 外接 API 模型：顶部「知识库 / 纯 CPU / 联网 / 性能」按钮和右侧性能面板都隐藏；切回本地模型后恢复
  function applyApiModeUi() {
    const apiMode = isApiModel(currentModel());
    const cpuBtn = $('#btnCpu');
    if (cpuBtn) cpuBtn.classList.toggle('hidden', apiMode);
    updateCpuBtn();
    const webBtn = $('#btnWeb');
    if (webBtn) webBtn.classList.toggle('hidden', apiMode);
    const monBtn = $('#btnMonitor');
    if (monBtn) monBtn.classList.toggle('hidden', apiMode);
    if (apiMode) {
      stopMonitor();
      appEl.classList.add('monitor-off');
      if (S.kbMenuOpen) setKbMenuOpen(false);
    } else {
      appEl.classList.toggle('monitor-off', !MON.visible);
      if (MON.visible) {
        startMonitor();
        requestAnimationFrame(() => drawChart());
      }
    }
  }

  // 顶部「工作」按钮：工作模式（Agent 工具调用）开 / 关；当前模型不支持工具调用时灰显「不支持」，不能开启
  function updateWorkBtn() {
    const btn = $('#btnWork');
    if (!btn) return;
    const key = currentModel();
    const caps = modelCaps(key);
    const on = !!S.settings.work_mode;
    const dir = S.settings.work_dir || S.defaultWorkDir || '程序所在目录';
    paintChip(btn, caps.work, on, '工作',
      `工作模式：已开启 —— 模型可调用工具读写工作文件夹（${dir}）；改动前会请求你确认。点击关闭`,
      `工作模式：已关闭 —— 仅普通对话。点击开启后模型可调用工具读写工作文件夹（${dir}）`,
      `当前模型 ${modelDisplayName(key) || '（未选）'} 不支持工具调用（tools），工作模式无法开启`);
  }

  // 顶部「思考」按钮：点击切换开 / 关（存进设置）；当前模型没有思考模式时灰显「不支持」，不能开启
  // API 模型（deepseek-reasoner 等）：思考由模型自动决定，按钮显示「思考 自动」，不可切换
  function updateThinkBtn() {
    const btn = $('#btnThink');
    if (!btn) return;
    const key = currentModel();
    const caps = modelCaps(key);
    const on = !!S.settings.enable_thinking;
    paintChip(btn, caps.thinking, on, '思考',
      '深度思考：已开启 —— 回答前先推理，更准但更慢；点击关闭',
      '深度思考：已关闭 —— 直接作答，更快；点击开启',
      `当前模型 ${modelDisplayName(key) || '（未选）'} 没有思考模式，不支持深度思考`);
    if (caps.thinkAuto) {
      btn.classList.add('on');
      btn.classList.remove('think-off', 'unsupported');
      btn.setAttribute('aria-disabled', 'true');
      const txt = btn.querySelector('span');
      if (txt) txt.textContent = '思考 自动';
      btn.title = `当前模型 ${modelDisplayName(key)} 来自 API：是否深度思考由模型自身决定（例如 deepseek-reasoner 会自动思考），无法用按钮开关`;
    }
  }

  function localChatCount() { return chatModels().filter(m => m.local !== false).length; }
  function apiChatCount() { return chatModels().filter(m => m.local === false).length; }

  function setOllamaStatus(alive, errText) {
    S.ollamaAlive = !!alive;
    ollamaStatus.classList.remove('ok', 'bad');
    const localN = localChatCount(), apiN = apiChatCount();
    if (alive) {
      ollamaStatus.classList.add('ok');
      ollamaStatus.querySelector('.txt').textContent =
        `Ollama 已连接 · ${localN} 个模型` + (apiN ? ` · API ${apiN} 个` : '');
    } else if (apiN > 0) {
      ollamaStatus.classList.add('ok');
      ollamaStatus.querySelector('.txt').textContent = `Ollama 未连接 · API ${apiN} 个模型可用`;
    } else {
      ollamaStatus.classList.add('bad');
      ollamaStatus.querySelector('.txt').textContent = errText || 'Ollama 未连接';
    }
  }

  async function refreshModels(silent) {
    let res;
    try {
      res = await api().ping_ollama();
    } catch (e) {
      res = { ok: false, models: [] };
    }
    const models = (res && res.models) || [];
    const alive = !!(res && (res.ollama_alive !== undefined ? res.ollama_alive : res.ok));
    const any = !!(res && (res.ok || models.length));
    if (any) {
      S.models = models;
      fillModelSelects();
      setOllamaStatus(alive);
    } else {
      S.models = [];
      fillModelSelects();
      setOllamaStatus(false, 'Ollama 未连接，请先启动 Ollama');
      if (!silent) toast('无法连接 Ollama，请确认 Ollama 正在运行（或在设置里配置 API）');
    }
    renderAsrCard();
    return any;
  }

  /* ============================================================
   * 输入框状态
   * ============================================================ */
  function autoResize() {
    inputEl.style.height = 'auto';
    const h = Math.min(inputEl.scrollHeight, 200);
    inputEl.style.height = Math.max(h, 24) + 'px';
  }

  function updateSendBtn() {
    const hasText = inputEl.value.trim().length > 0;
    const hasFiles = !!(S.pendingFiles && S.pendingFiles.length);
    btnSend.disabled = !(hasText || hasFiles) || S.streaming || S.recording || S.transcribing;
    btnStop.classList.toggle('hidden', !S.streaming);
    btnSend.classList.toggle('hidden', S.streaming);
  }

  function updateComposerState() {
    updateSendBtn();
    updateImportBtn();
  }

  /* ---------------- 导入文件 / 图片（附件条） ---------------- */
  function renderPendingFiles() {
    if (!attachList) return;
    const list = S.pendingFiles || [];
    attachList.classList.toggle('hidden', list.length === 0);
    attachList.innerHTML = list.map((a, i) => {
      const isImg = a.kind === 'image';
      const isAudio = a.kind === 'audio';
      const thumb = isImg && a.thumb
        ? `<img class="ac-thumb" src="${a.thumb}" alt="">`
        : `<span class="ac-ico">${isImg ? '🖼' : (isAudio ? '🎵' : '📄')}</span>`;
      let meta = '图片';
      if (isAudio) {
        const parts = [];
        if (a.duration) parts.push(`音频 · ${a.duration} 秒`);
        else parts.push('音频');
        if (a.work_path) parts.push('已放入工作文件夹');
        meta = parts.join(' · ');
      } else if (!isImg) {
        const parts = [];
        if (a.chars) parts.push(a.chars + ' 字' + (a.truncated ? '（仅取前段）' : ''));
        else parts.push('文件');
        if (a.work_path) parts.push('已放入工作文件夹');
        meta = parts.join(' · ');
      }
      return `<div class="attach-chip" title="${esc(a.name || '')}">
        ${thumb}
        <div class="ac-text"><div class="ac-name">${esc(a.name || '文件')}</div><div class="ac-meta">${esc(meta)}</div></div>
        <button class="ac-x" type="button" data-rm="${i}" title="移除">×</button>
      </div>`;
    }).join('');
    updateImportBtn();
  }

  function updateImportBtn() {
    if (!btnImport) return;
    const model = currentModel();
    const caps = modelCaps(model || '');
    const list = S.pendingFiles || [];
    let tip = '导入文件：文档 / Office / PDF / 代码任意对话模型可读；图片需要模型支持看图（vision），音频需要模型支持听音频（audio）。也可以把文件直接拖到输入框里。';
    if (!model || !caps.chat) tip = '请先选择一个对话模型，再导入文件';
    else if (!caps.vision && !caps.audio) tip = `当前模型 ${modelDisplayName(model)} 不支持图片和音频，可导入文档 / 代码 / Office / PDF；需要看图或听音频请切换到 qwen3-vl:8b 或 gemma4:e4b-vision`;
    else if (!caps.vision) tip = `当前模型 ${modelDisplayName(model)} 不支持看图，但可以导入音频和文档；要导入图片请切换到视觉模型（如 qwen3-vl:8b / gemma4:e4b-vision）`;
    else if (!caps.audio) tip = `当前模型 ${modelDisplayName(model)} 支持看图，但不支持音频输入；可导入图片和文档，听音频请切换到 gemma4:e4b-vision`;
    else if (caps.work && S.settings.work_mode) tip = '导入文件/图片/音频：当前「工作」模式开启，文件会同时复制到工作文件夹的「导入文件」子目录；也可以直接把文件拖到输入框';
    btnImport.title = tip;
    btnImport.disabled = S.streaming;
    const span = btnImport.querySelector('span');
    if (span) span.textContent = list.length ? `文件(${list.length})` : '文件';
  }

  function addPendingImportItems(items) {
    const slots = Math.max(0, 8 - (S.pendingFiles || []).length);
    let added = 0;
    for (const it of (items || [])) {
      if ((S.pendingFiles || []).length >= 8) break;
      S.pendingFiles.push(it); added++;
    }
    return { added, skipped: Math.max(0, (items || []).length - added), slots };
  }

  // 后端通过 WebView2 原生 drop 事件拿到本地路径并完成导入后推送到这里
  function handleDroppedImport(ev) {
    if (!ev) return;
    const items = Array.isArray(ev.items) ? ev.items : [];
    const errs = Array.isArray(ev.errors) ? ev.errors : [];
    if (S.streaming) { toast('正在生成中，等回答结束后再拖入文件'); return; }
    const { added, skipped } = addPendingImportItems(items);
    const notes = [];
    if (errs.length) {
      const names = errs.slice(0, 4).map(e => typeof e === 'string' ? e : (e && e.name ? `${e.name}：${e.error}` : (e && e.error ? e.error : String(e)))).join('；');
      notes.push('部分文件未导入 —— ' + names + (errs.length > 4 ? ` 等 ${errs.length} 个` : ''));
    }
    if (added) {
      notes.push(`已导入 ${added} 个文件` + (ev.work_mode ? '，并已放入工作文件夹「导入文件」' : '') + (skipped ? `（超出上限的 ${skipped} 个未加入）` : ''));
    }
    if (notes.length) toast(notes.join('；'), errs.length ? 5500 : 3000);
    renderPendingFiles();
    updateSendBtn();
    if (added) inputEl.focus();
  }

  async function doImportFiles() {
    if (S.streaming) { toast('正在生成中，等回答结束后再导入文件'); return; }
    const model = currentModel();
    const caps = modelCaps(model || '');
    if (!model || !caps.chat) { toast('请先选择一个对话模型（右上角），再导入文件'); return; }
    if ((S.pendingFiles || []).length >= 8) { toast('一条消息最多附带 8 个文件'); return; }
    let res;
    try { res = await api().pick_import_files(); }
    catch (e) { res = { ok: false, error: String(e) }; }
    if (!res || !res.ok) {
      if (res && res.error) toast('打开文件选择框失败：' + res.error, 4000);
      return;
    }
    const paths = res.paths || [];
    if (!paths.length) return; // 用户取消
    const workMode = !!(caps.work && S.settings.work_mode); // 工作模式开启：文件同时复制到工作文件夹
    const allowImages = !!caps.vision; // 当前模型不支持看图：图片会被拒绝并提示
    const allowAudio = !!caps.audio;   // 当前模型不支持听音频：音频会被拒绝并提示
    let r;
    try { r = await api().import_files(paths, workMode, allowImages, allowAudio, model); }
    catch (e) { r = { ok: false, error: String(e) }; }
    if (!r || r.error) { toast('导入失败：' + ((r && r.error) || '未知错误'), 4000); return; }
    const { added } = addPendingImportItems(r.items || []);
    const errs = r.errors || [];
    if (errs.length) {
      const names = errs.slice(0, 4).map(e => typeof e === 'string' ? e : (e && e.name ? `${e.name}：${e.error}` : (e && e.error ? e.error : String(e)))).join('；');
      toast('部分文件未导入 —— ' + names + (errs.length > 4 ? ` 等 ${errs.length} 个` : ''), 5000);
    } else if (added) {
      toast(`已导入 ${added} 个文件` + (workMode ? '，并已放入工作文件夹「导入文件」' : ''), 2600);
    }
    renderPendingFiles();
    updateSendBtn();
    if (added) inputEl.focus();
  }

  /* ============================================================
   * 发送 / 流式对话
   * ============================================================ */
  async function sendMessage() {
    const text = inputEl.value.trim();
    const pending = (S.pendingFiles || []).slice();
    if (!text && !pending.length) return;
    if (S.streaming) {
      if (S.editingMsgId) { toast('正在生成中，请稍候再编辑消息'); return; }
      if (S.settings.queue_enabled === false) { toast('正在生成中，请稍候或先停止'); return; }
      S.queuedMsgs = Array.isArray(S.queuedMsgs) ? S.queuedMsgs : [];
      S.queuedMsgs.push({ id: uid('q'), text: text, files: JSON.parse(JSON.stringify(pending)), queuedAt: Date.now(), convId: S.currentId || '' });
      inputEl.value = '';
      clearDraft(S.currentId);
      S.pendingFiles = [];
      renderPendingFiles();
      autoResize();
      updateSendBtn();
      if (window.__LAC_RENDER_QUEUE) { try { window.__LAC_RENDER_QUEUE(); } catch (e) { /* ignore */ } }
      toast('已加入发送队列，当前回答结束后自动发送（共 ' + S.queuedMsgs.length + ' 条）', 2400);
      return;
    }
    if (S.recording || S.transcribing) return;

    const model = currentModel();
    if (!model) { toast('请先选择一个对话模型（右上角）'); return; }
    // 开关按当前模型能力生效：模型不支持的（思考 / 联网 / 工作）一律按关闭处理
    const mcaps = modelCaps(model);
    if (!mcaps.chat) { toast(`当前模型 ${modelDisplayName(model)} 不能对话，请换一个对话模型（右上角）`, 3500); return; }
    if (pending.some(a => a.kind === 'image') && !mcaps.vision) {
      toast(`当前模型 ${modelDisplayName(model)} 不支持看图，请先移除图片，或切换到 qwen3-vl:8b / gemma4:e4b-vision`, 4200);
      return;
    }
    if (pending.some(a => a.kind === 'audio') && !mcaps.audio) {
      toast(`当前模型 ${modelDisplayName(model)} 不支持音频输入（听音频），请先移除音频，或切换到 gemma4:e4b-vision 等支持音频的模型`, 4200);
      return;
    }
    if (isApiModel(model)) {
      if (S.settings.block_third_api) { toast('已开启「禁止上传对话内容到第三方 API」，请切换本机模型或到设置里关闭该开关', 4200); return; }
      if (S.settings.warn_third_api !== false) {
        let ok = true;
        try { ok = window.confirm(`本次消息将发送给第三方服务「${modelSource(model) || 'API'}」（模型：${modelDisplayName(model)}）。\n云端服务会收到你的提问和上下文，确定继续发送吗？`); } catch (e) { ok = true; }
        if (!ok) return;
      }
    }
    if (S.settings.chat_model !== model) {
      S.settings.chat_model = model;
      persistSettingsQuietly();
    }

    let conv = currentConv();
    if (!conv) {
      conv = newConversation(false);
      S.currentId = conv.id;
    }
    const hasImg = pending.some(a => a.kind === 'image');
    const hasAudio = pending.some(a => a.kind === 'audio');
    // 只发了文件/图片/音频没打字：给一个默认指令，模型才知道要干什么
    const msgText = text || (hasImg ? '请看看我导入的图片。' : (hasAudio ? '请听一下我导入的音频。' : '请阅读我导入的文件。'));
    if (!conv.messages.length && !conv.titleManual) conv.title = makeTitle(text || (pending[0] ? pending[0].name : msgText));

    const userMsg = { id: uid('m'), role: 'user', content: msgText, time: Date.now() };
    if (pending.length) userMsg.attachments = pending;
    if (S.editingMsgId) {
      const editIdx = conv.messages.findIndex(m => m.id === S.editingMsgId);
      if (editIdx >= 0) {
        // 回答分支：编辑消息重新生成前，把被替换掉的旧消息尾部保存成一个可恢复的分支快照
        const cutMsgs = conv.messages.slice(editIdx);
        if (cutMsgs.length) {
          conv.branches = Array.isArray(conv.branches) ? conv.branches : [];
          const firstText = String((cutMsgs[0] && cutMsgs[0].content) || '').replace(/\s+/g, ' ').slice(0, 30);
          conv.branches.unshift({
            id: uid('br'), at: Date.now(), editedMsgId: S.editingMsgId,
            title: (firstText || '分支') + '（' + cutMsgs.length + ' 条）',
            messages: JSON.parse(JSON.stringify(cutMsgs)),
          });
          conv.branches = conv.branches.slice(0, 10);
        }
        conv.messages.splice(editIdx); // 保留被编辑消息之前的内容，之后的全部丢弃并重新生成
      }
      S.editingMsgId = null;
      const banner = $('#editBanner');
      if (banner) banner.classList.add('hidden');
    }
    conv.messages.push(userMsg);
    if (!conv.skip_history) conv.skip_history = false;
    if (!conv.history_cross) conv.history_cross = false;
    conv.updatedAt = Date.now();
    inputEl.value = '';
    clearDraft(S.currentId);
    S.pendingFiles = [];
    renderPendingFiles();
    autoResize();
    updateSendBtn();

    // 按本对话设置的滑动窗口挑选上下文（没设置则用当前模型的推荐值；超过上限自动按上限）
    await loadContextLimit(model);
    const rawWin = storedWindowOf(conv);
    if (rawWin !== null && rawWin > ctxLimitOf(model).max_tokens) {
      conv.context_window = ctxLimitOf(model).max_tokens;
      scheduleSave();
    }
    const ctx = selectContextMsgs(conv);
    await runAssistant(conv, ctx);
  }

  async function runAssistant(conv, ctx, opts) {
    opts = opts || {};
    let contextMsgs = Array.isArray(ctx) ? ctx : (ctx && ctx.msgs) || [];
    const ctxInfo = (!Array.isArray(ctx) && ctx) ? ctx : null;
    const model = currentModel();
    let winForRequest = (ctxInfo && ctxInfo.limit) || convWindowOf(conv, model);
    if (opts.shorten) {
      // 缩短上下文重试：只保留最后一条用户消息（及其附件），并把上下文窗口砍半
      const lastUserIdx = (() => { for (let i = contextMsgs.length - 1; i >= 0; i--) if (contextMsgs[i] && contextMsgs[i].role === 'user') return i; return -1; })();
      contextMsgs = lastUserIdx >= 0 ? [contextMsgs[lastUserIdx]] : contextMsgs.slice(-1);
      winForRequest = Math.max(1024, Math.min(winForRequest || 2048, Math.floor((Number(winForRequest) || 4096) / 2)));
    }
    if (opts.extraInstruction) {
      contextMsgs = contextMsgs.concat([{ role: 'user', content: opts.extraInstruction }]);
    }
    let assistant;
    const ctxSummaryInfo = ctxInfo || { msgs: contextMsgs, droppedRounds: 0, keptRounds: 0 };
    const newCtxInfo = ctxInfo ? {
      keptRounds: ctxInfo.keptRounds, totalRounds: ctxInfo.totalRounds, droppedRounds: ctxInfo.droppedRounds,
      usedTokens: ctxInfo.usedTokens, limit: ctxInfo.limit, historyOnly: !!ctxInfo.historyOnly,
    } : null;
    if (opts.reuseAssistant && opts.reuseAssistant.role === 'assistant') {
      assistant = opts.reuseAssistant;
      const keepVersions = Array.isArray(assistant.versions) ? assistant.versions : null;
      const keepVerIdx = assistant.verIdx;
      const keepCompare = assistant.compareOpen;
      delete assistant.feedback;
      Object.assign(assistant, {
        content: '', thinking: '', thinkDone: false, model: model, time: Date.now(),
        search: null, kb: null, notices: [], steps: [], confirm: null, error: '', stopped: false, stats: {},
        ctxInfo: newCtxInfo,
      });
      if (keepVersions) { assistant.versions = keepVersions; assistant.verIdx = keepVerIdx; }
      else { delete assistant.versions; delete assistant.verIdx; }
      assistant.compareOpen = !!keepCompare;
    } else {
      assistant = {
        id: uid('m'),
        role: 'assistant',
        content: '',
        thinking: '',
        thinkDone: false, // 生成中：思考框展开；完成置 true 后自动折叠
        model: model,
        time: Date.now(),
        search: null, // 联网搜索：{status, results, error}
        kb: null, // 知识库检索：{status, layers:[{key,label,hits,count,status,message}], error}
        notices: [], // 自动重试 / 保护提示
        steps: [], // 工作模式：工具步骤列表 {id, tool, title, detail, status, result}
        confirm: null, // 工作模式：等待用户确认的操作 {id, title, detail, preview, status}
        ctxInfo: newCtxInfo,
      };
      conv.messages.push(assistant);
    }
    conv.updatedAt = Date.now();
    S.streaming = true;
    updateComposerState();
    renderSidebar();
    renderMessages(true);

    let res;
    const apiMode = isApiModel(model);
    const memorySummary = opts.shorten ? '' : memorySummaryFor(conv, ctxSummaryInfo);
    const inheritedSummary = inheritedSummaryFor(conv);
    const payload = {
      model: model,
      conversation_id: conv.id,
      messages: contextMsgs,
      temperature: effectiveTemperature(model),
      system: effectiveSystemPrompt(model),
      context_window: winForRequest,
      skip_history: !!conv.skip_history, // 本轮不检索历史对话知识库
      history_cross: !!conv.history_cross, // 是否允许跨对话检索历史（默认只当前对话）
      memory_summary: memorySummary || undefined,
      inherited_summary: inheritedSummary || undefined,
    };
    if (conv.work_dir) payload.work_dir = conv.work_dir; // 2.7：每对话独立工作文件夹
    if (opts.skipRetrieval) payload.skip_retrieval = true;
    if (opts.extraInstruction) payload.extra_instruction = opts.extraInstruction;
    if (opts.shorten) winForRequest = payload.context_window;
    // 外接 API 模型：不携带记忆模式/知识库配置，上下文只在本地保存和发送
    if (!apiMode) {
      payload.memory_mode = memoryMode();
      // 会话级知识库选择：conv.kb_ids 为数组时覆盖全局选择（[] = 本会话不启用外部知识库）；未设置则跟随全局
      payload.active_kb_ids = (Array.isArray(conv.kb_ids) ? conv.kb_ids.slice() : activeKbIds().slice());
    }
    if (conv.copilot_id) payload.copilot_id = conv.copilot_id;
    if (conv.project_id) payload.project_id = conv.project_id;
    const convPrompt = (conv.prompt || '').trim();
    if (convPrompt) payload.conv_prompt = convPrompt; // 对话提示词：后端自动加在每一条用户消息前面
    const caps = modelCaps(model);
    if (caps.thinking && !caps.thinkAuto) payload.think = opts.shorten ? false : !!S.settings.enable_thinking; // 只有支持思考且可开关的模型才传 think（API 模型由服务端自行决定）
    // 只是导入文件/图片没打字时自动带的默认指令 → 不去联网搜“请看看我导入的图片”这种话
    const lastUserMsg = [...conv.messages].reverse().find(m => m.role === 'user');
    const autoAttachOnly = !!(lastUserMsg && Array.isArray(lastUserMsg.attachments) && lastUserMsg.attachments.length &&
      (lastUserMsg.content === '请看看我导入的图片。' || lastUserMsg.content === '请阅读我导入的文件。'));
    if (caps.web && S.settings.web_search !== false && !autoAttachOnly && !opts.shorten && !opts.extraInstruction) payload.web_search = true; // 联网搜索：回答前先搜网页资料
    if (caps.work && S.settings.work_mode) payload.work_mode = true; // 工作模式：Agent 工具调用（读写工作文件夹）
    try {
      res = await api().chat_start(payload);
    } catch (e) {
      res = { ok: false, error: String(e) };
    }
    if (!res || !res.ok) {
      assistant.error = (res && res.error) || '启动生成失败';
      finishStream(true);
    }
  }

  function versionSnapshot(m) {
    let search = null, kb = null;
    try { search = m.search ? JSON.parse(JSON.stringify(m.search)) : null; } catch (e) { search = m.search || null; }
    try { kb = m.kb ? JSON.parse(JSON.stringify(m.kb)) : null; } catch (e) { kb = m.kb || null; }
    return {
      content: m.content || '', thinking: m.thinking || '', stats: JSON.parse(JSON.stringify(m.stats || {})),
      model: m.model || '', time: m.time || Date.now(), search, kb,
      notices: Array.isArray(m.notices) ? m.notices.slice() : [], stopped: !!m.stopped, error: m.error || '',
    };
  }
  function applyVersionSnapshot(m, v) {
    if (!v) return;
    m.content = v.content || '';
    m.thinking = v.thinking || '';
    m.stats = JSON.parse(JSON.stringify(v.stats || {}));
    m.model = v.model || m.model;
    m.time = v.time || m.time;
    m.search = v.search ? JSON.parse(JSON.stringify(v.search)) : null;
    m.kb = v.kb ? JSON.parse(JSON.stringify(v.kb)) : null;
    m.notices = Array.isArray(v.notices) ? v.notices.slice() : [];
    m.stopped = !!v.stopped;
    m.error = v.error || '';
  }
  function switchVersion(m, dir) {
    if (!m || !Array.isArray(m.versions) || m.versions.length < 2 || S.streaming) return;
    const cur = (m.verIdx === undefined ? m.versions.length - 1 : m.verIdx);
    const target = Math.max(0, Math.min(m.versions.length - 1, cur + dir));
    if (target === cur || !m.versions[target]) return;
    if (!m.versions[cur] || m._verDirty) m.versions[cur] = versionSnapshot(m);
    applyVersionSnapshot(m, m.versions[target]);
    m.verIdx = target;
    m._verDirty = false;
    scheduleSave();
    renderMessages(false);
    toast(`已切换到版本 ${target + 1}/${m.versions.length}`, 1800);
  }

  async function regenerate(msgId, shorten) {
    const conv = currentConv();
    if (!conv || S.streaming) return;
    let reuseAssistant = null;
    if (msgId) {
      const idx = conv.messages.findIndex(m => m.id === msgId && m.role === 'assistant');
      if (idx >= 0) {
        const target = conv.messages[idx];
        if (idx === conv.messages.length - 1 && !shorten) {
          // 最后一条回答重新生成：保留旧版本，支持多版本切换与左右对比
          let versions = Array.isArray(target.versions) ? target.versions.map(v => JSON.parse(JSON.stringify(v))) : [];
          if (!versions.length) {
            versions.push(versionSnapshot(target));
          } else {
            const ci = (target.verIdx === undefined ? versions.length - 1 : target.verIdx);
            if (ci >= 0 && ci < versions.length && (target._verDirty || !versions[ci])) versions[ci] = versionSnapshot(target);
          }
          target.versions = versions;
          target.verIdx = versions.length; // 新版本占位，完成后写入
          target._verDirty = false;
          target.compareOpen = false;
          reuseAssistant = target;
        } else {
          conv.messages.splice(idx); // 从这条回答起（含后续）全部丢弃重新生成
        }
      }
    } else if (conv.messages.length && conv.messages[conv.messages.length - 1].role === 'assistant') {
      conv.messages.pop();
    }
    if (!conv.messages.some(m => m.role === 'user' && (m.content || (m.attachments && m.attachments.length)))) { renderMessages(); return; }
    const model = currentModel();
    await loadContextLimit(model);
    const rawWin = storedWindowOf(conv);
    if (rawWin !== null && rawWin > ctxLimitOf(model).max_tokens) {
      conv.context_window = ctxLimitOf(model).max_tokens;
      scheduleSave();
    }
    if (reuseAssistant) {
      const baseConv = Object.assign({}, conv, { messages: conv.messages.slice(0, -1) });
      await runAssistant(conv, selectContextMsgs(baseConv), { reuseAssistant: reuseAssistant });
    } else {
      await runAssistant(conv, selectContextMsgs(conv), shorten ? { shorten: true, skipRetrieval: true } : {});
    }
  }

  function startEditMessage(msgId) {
    const conv = currentConv();
    if (!conv || S.streaming) return;
    const m = conv.messages.find(x => x.id === msgId && x.role === 'user');
    if (!m) return;
    S.editingMsgId = msgId;
    inputEl.value = m.content || '';
    S.pendingFiles = Array.isArray(m.attachments) ? JSON.parse(JSON.stringify(m.attachments)) : [];
    renderPendingFiles();
    const banner = $('#editBanner');
    if (banner) banner.classList.remove('hidden');
    autoResize();
    updateSendBtn();
    inputEl.focus();
    toast('正在编辑历史消息：发送后会替换原消息并重新回答，之后的消息会重新生成', 3500);
  }

  function cancelEditMessage() {
    S.editingMsgId = null;
    const banner = $('#editBanner');
    if (banner) banner.classList.add('hidden');
    inputEl.value = '';
    S.pendingFiles = [];
    renderPendingFiles();
    autoResize();
    updateSendBtn();
  }

  async function runContinueOrSummarize(kind, msgId) {
    const conv = currentConv();
    if (!conv || S.streaming) return;
    const idx = conv.messages.findIndex(m => m.id === msgId && m.role === 'assistant');
    if (idx < 0) return;
    const target = conv.messages[idx];
    if (!target.content) { toast('这条回答没有内容可继续/总结'); return; }
    const model = currentModel();
    await loadContextLimit(model);
    const ctx = conv.messages.slice(0, idx + 1);
    if (kind === 'continue') {
      await runAssistant(conv, ctx, {
        skipRetrieval: true,
        extraInstruction: '请紧接着你上一条回答继续往下写（承接最后一个字继续，不要重复已经写过的内容，不要重新开头）。直接输出续写内容。',
      });
    } else {
      await runAssistant(conv, ctx, {
        skipRetrieval: true,
        extraInstruction: '请用简洁的要点概括你上一条回答的核心内容（5 条以内），不要补充新内容。',
      });
    }
  }

  function finishStream(isError) {
    S.streaming = false;
    btnStop.disabled = false;
    btnStop.title = '停止生成';
    updateComposerState();
    const conv = currentConv();
    if (conv) {
      conv.updatedAt = Date.now();
      // 回答说完：最后一条 assistant 的思考过程小框标记完成 → 自动折叠（用户手动展开过的保持原样）
      const last = conv.messages[conv.messages.length - 1];
      if (last && last.role === 'assistant') {
        last.thinkDone = true;
        if (Array.isArray(last.versions) && last.versions.length) {
          const vi = (last.verIdx === undefined ? last.versions.length - 1 : last.verIdx);
          last.versions[vi] = versionSnapshot(last);
          last._verDirty = false;
        }
      }
    }
    scheduleSave();
    renderSidebar();
    renderMessages(); // 跟随 S.stickBottom：在底部则滚到底并折叠思考框，用户上滚则保持阅读位置
    if (window.__LAC_ON_STREAM_FINISH) { try { window.__LAC_ON_STREAM_FINISH(isError); } catch (e) { /* ignore */ } }
    setTimeout(() => {
      if (window.__LAC_DRAIN_QUEUE) { try { window.__LAC_DRAIN_QUEUE(); } catch (e) { /* ignore */ } }
    }, 260);
  }

  /* Python 侧通过 evaluate_js 调用的全局回调 */
  window.__chatEvent = function (ev) {
    if (!ev) return;
    if (ev.type === 'dropped_import') { handleDroppedImport(ev); return; }
    const conv = currentConv();
    if (!conv || !conv.messages.length) return;
    const m = conv.messages[conv.messages.length - 1];
    if (!m || m.role !== 'assistant') return;

    if (ev.type === 'delta') {
      m.content = (m.content || '') + (ev.content || '');
      scheduleStreamPatch();
    } else if (ev.type === 'notice') {
      m.notices = Array.isArray(m.notices) ? m.notices : [];
      if (ev.content) m.notices.push(ev.content);
      scheduleStreamPatch();
    } else if (ev.type === 'search_status') {
      m.search = { status: ev.status || '正在联网搜索…', results: [], error: false };
      scheduleStreamPatch();
    } else if (ev.type === 'search_results') {
      m.search = {
        status: '', queries: ev.queries || [], results: ev.results || [], error: false,
        engine: ev.engine || '', cached: !!ev.cached, site: ev.site || '', freshness: ev.freshness || '',
        fallback: ev.fallback || '', note: ev.note || '',
      };
      scheduleStreamPatch();
    } else if (ev.type === 'search_error') {
      m.search = {
        status: ev.status || '联网搜索失败，改用模型自身知识回答', results: [], error: true,
        engine: ev.engine || '', cached: !!ev.cached, site: ev.site || '', freshness: ev.freshness || '',
        fallback: ev.fallback || '', note: ev.note || '',
      };
      scheduleStreamPatch();
    } else if (ev.type === 'search_empty') {
      // 搜到的结果和问题对不上（相关性没过关）→ 不展示任何资料，只说明没搜到相关内容
      m.search = {
        status: ev.status || '没有搜到与这个问题相关的资料，已改用模型自身知识回答', queries: ev.queries || [], results: [], error: true,
        engine: ev.engine || '', cached: !!ev.cached, site: ev.site || '', freshness: ev.freshness || '',
        fallback: ev.fallback || '', note: ev.note || '',
      };
      scheduleStreamPatch();
    } else if (ev.type === 'search_clear') {
      // 模型判断本次不需要联网搜索 → 去掉“正在分析问题…”的占位
      m.search = null;
      scheduleStreamPatch();
    } else if (ev.type === 'kb_status') {
      m.kb = m.kb || { status: '', layers: [], error: false };
      m.kb.status = ev.status || '正在检索知识库…';
      m.kb.error = false;
      scheduleStreamPatch();
    } else if (ev.type === 'kb_layer') {
      m.kb = m.kb || { status: '', layers: [], error: false };
      if (!Array.isArray(m.kb.layers)) m.kb.layers = [];
      const layer = ev.layer || {};
      const idx = m.kb.layers.findIndex(x => x.key === layer.key);
      if (idx >= 0) m.kb.layers[idx] = layer; else m.kb.layers.push(layer);
      scheduleStreamPatch();
    } else if (ev.type === 'kb_results') {
      m.kb = m.kb || { status: '', layers: [], error: false };
      // 保留前面收到的 hits，只更新层摘要
      const prev = {};
      for (const l of (m.kb.layers || [])) prev[l.key] = l;
      m.kb.layers = (ev.layers || []).map(l => Object.assign({}, prev[l.key] || {}, l));
      m.kb.status = '';
      m.kb.memory_mode = ev.memory_mode || memoryMode();
      scheduleStreamPatch();
    } else if (ev.type === 'kb_error') {
      m.kb = m.kb || { status: '', layers: [], error: false };
      m.kb.status = ev.status || '知识库检索失败';
      m.kb.error = true;
      scheduleStreamPatch();
    } else if (ev.type === 'kb_clear') {
      m.kb = null;
      scheduleStreamPatch();
    } else if (ev.type === 'reset') {
      // 工作模式：模型先输出了一段过渡文字接着决定调用工具 → 清掉已显示的过渡内容
      m.content = '';
      m.thinking = '';
      scheduleStreamPatch();
    } else if (ev.type === 'agent_step') {
      m.steps = m.steps || [];
      let rec = m.steps.find(x => x.id === ev.id);
      if (!rec) { rec = { id: ev.id }; m.steps.push(rec); }
      rec.tool = ev.tool; rec.title = ev.title; rec.detail = ev.detail; rec.status = ev.status;
      if (ev.result !== undefined) rec.result = ev.result;
      if (ev.status && ev.status !== 'running' && m.confirm && m.confirm.id === ev.id && m.confirm.status === 'pending') {
        m.confirm.status = (ev.status === 'denied') ? 'denied' : 'allowed';
      }
      scheduleStreamPatch();
    } else if (ev.type === 'agent_confirm') {
      m.confirm = { id: ev.id, title: ev.title, detail: ev.detail, preview: ev.preview || '', status: 'pending' };
      scheduleStreamPatch();
    } else if (ev.type === 'thinking') {
      m.thinking = (m.thinking || '') + (ev.content || '');
      scheduleStreamPatch();
    } else if (ev.type === 'error') {
      m.error = ev.error || '生成出错';
      patchStreamingMsg();
      finishStream(true);
    } else if (ev.type === 'done') {
      if (ev.stopped) m.stopped = true;
      if (ev.stats) m.stats = ev.stats;
      if (!m.content && !m.error) m.error = ev.stopped ? '已停止生成' : '模型没有返回内容';
      // Token 用量统计（仅统计模型实际返回了用量的轮次）
      if (ev.stats) {
        try {
          api().usage_record({
            model: m.model || currentModel(),
            prompt_eval_count: ev.stats.prompt_eval_count || ev.stats.prompt_tokens || 0,
            eval_count: ev.stats.eval_count || ev.stats.completion_tokens || 0,
            cached_tokens: ev.stats.cached_tokens || ev.stats.prompt_tokens_details && ev.stats.prompt_tokens_details.cached_tokens || 0,
          }).catch(() => {});
        } catch (e) { /* ignore */ }
      }
      if (window.__LAC_AFTER_DONE) { try { window.__LAC_AFTER_DONE(m); } catch (e) { /* ignore */ } }
      finishStream(false);
    }
  };

  window.__pullEvent = function (ev) {
    if (!ev) return;
    if (ev.type === 'progress') {
      S.pulling = ev.model;
      asrProgress.classList.remove('hidden');
      asrBarFill.style.width = (ev.percent || 0) + '%';
      asrPct.textContent = (ev.percent || 0) + '%';
      asrDot.className = 'asr-dot';
      asrStatusText.textContent = `正在下载语音模型… ${fmtSize(ev.total || 0)}（${ev.status || ''}）`;
      btnDownloadAsr.classList.add('hidden');
    } else if (ev.type === 'done') {
      S.pulling = null;
      asrProgress.classList.add('hidden');
      toast('语音模型下载完成，可以开始说话了');
      refreshModels(true).then(() => refreshAsrInfo());
    } else if (ev.type === 'error') {
      S.pulling = null;
      asrProgress.classList.add('hidden');
      toast('语音模型下载失败：' + (ev.error || '未知错误'), 3600);
      renderAsrCard();
    }
  };

  /* 停止生成 */
  async function stopGeneration() {
    if (!S.streaming) return;
    try { await api().chat_stop_now(); } catch (e) { /* ignore */ }
    btnStop.disabled = true;
    setTimeout(() => { btnStop.disabled = false; }, 1200);
  }

  /* ============================================================
   * 语音：录音 / 转写
   * ============================================================ */
  const space = { down: false, timer: null, recording: false };

  function setVoicePanel(state) {
    if (!state) {
      voicePanel.classList.add('hidden');
      return;
    }
    voicePanel.classList.remove('hidden');
    vpRec.classList.toggle('hidden', state !== 'recording');
    vpTrans.classList.toggle('hidden', state !== 'transcribing');
    if (state === 'transcribing' && vpTransText) {
      const st = S.asrWarm && S.asrWarm.state;
      vpTransText.textContent = st === 'loading'
        ? '正在从 U 盘加载语音模型（首次约 1–2 分钟），加载完会自动转写…'
        : '正在用 Qwen3-ASR 转写…';
    }
  }

  function fmtDur(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  function tickTimer() {
    vpTimer.textContent = fmtDur(Date.now() - S.recStartTs);
  }

  async function beginRecording(source) {
    if (S.recording || S.transcribing) return;
    if (S.streaming) { toast('正在生成回复，请稍候再说话'); return; }

    let res;
    try { res = await api().rec_start(); } catch (e) { res = { ok: false, error: String(e) }; }
    if (!res || !res.ok) {
      toast((res && res.error) || '无法打开麦克风', 3200);
      return;
    }
    // 长按空格期间用户已经松手：立即取消这次录音
    if (source === 'space' && !space.down) {
      try { await api().rec_cancel(); } catch (e2) { /* ignore */ }
      return;
    }
    if (res.fallback && source === 'space') toast('所选麦克风不可用，已改用系统默认麦克风');

    S.recording = true;
    S.recSource = source;
    space.recording = source === 'space';
    micBtn.classList.add('recording');
    setVoicePanel('recording');
    S.recStartTs = Date.now();
    vpTimer.textContent = '00:00';
    clearInterval(S.recTimer);
    S.recTimer = setInterval(tickTimer, 200);
    clearTimeout(S.recAutoStop);
    S.recAutoStop = setTimeout(() => { if (S.recording) finishRecording(); }, 55000);
    updateSendBtn();
  }

  async function finishRecording() {
    if (!S.recording) return;
    S.recording = false;
    space.recording = false;
    clearInterval(S.recTimer);
    clearTimeout(S.recAutoStop);
    micBtn.classList.remove('recording');
    S.transcribing = true;
    updateSendBtn();
    setVoicePanel('transcribing');

    let res;
    try { res = await api().rec_stop(); } catch (e) { res = { ok: false, error: String(e) }; }
    S.transcribing = false;
    setVoicePanel(null);
    updateSendBtn();

    if (!res || !res.ok) {
      if (res && res.error) toast(res.error, 3000);
      inputEl.focus();
      return;
    }
    insertTextAtCursor(res.text || '');
    if (S.settings.auto_send && inputEl.value.trim() && !S.streaming) {
      sendMessage();
    }
  }

  async function cancelRecording() {
    if (!S.recording) return;
    S.recording = false;
    space.recording = false;
    clearInterval(S.recTimer);
    clearTimeout(S.recAutoStop);
    micBtn.classList.remove('recording');
    try { await api().rec_cancel(); } catch (e) { /* ignore */ }
    setVoicePanel(null);
    updateSendBtn();
    toast('已取消录音');
  }

  function insertTextAtCursor(t) {
    if (!t) return;
    const start = inputEl.selectionStart == null ? inputEl.value.length : inputEl.selectionStart;
    const end = inputEl.selectionEnd == null ? inputEl.value.length : inputEl.selectionEnd;
    const before = inputEl.value.slice(0, start);
    const after = inputEl.value.slice(end);
    let ins = t;
    if (t.trim() && /[A-Za-z0-9]$/.test(before)) ins = ' ' + ins;
    inputEl.value = before + ins + after;
    const pos = (before + ins).length;
    try { inputEl.selectionStart = inputEl.selectionEnd = pos; } catch (e) { /* ignore */ }
    inputEl.focus();
    autoResize();
    updateSendBtn();
  }

  /* Python 侧的语音事件（录音已真正开始） */
  window.__voiceEvent = function (ev) {
    /* 目前录音开始由 rec_start 返回值确认，此回调保留用于提示 */
    if (ev && ev.type === 'started') { /* noop */ }
  };

  /* ============================================================
   * 空格键：长按说话 / 短按输入空格
   * ============================================================ */
  function isEditableTarget() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
      const type = (el.type || 'text').toLowerCase();
      return !['checkbox', 'radio', 'range', 'button', 'submit', 'file'].includes(type);
    }
    return !!el.isContentEditable;
  }

  function modalOpen() {
    return !settingsModal.classList.contains('hidden');
  }

  function onKeyDown(e) {
    // Esc：优先关弹窗 / 取消录音 / 关闭对话内搜索
    if (e.key === 'Escape') {
      if (S.recording) { e.preventDefault(); cancelRecording(); return; }
      if (modalOpen()) { e.preventDefault(); closeSettings(); return; }
      if (S.msgSelMode) { e.preventDefault(); exitMsgSelMode(true); return; }
      if (S.convFind && S.convFind.open) { e.preventDefault(); closeConvFind(); return; }
      const pm = $('#promptMenu');
      if (pm && !pm.classList.contains('hidden')) { e.preventDefault(); pm.classList.add('hidden'); return; }
    }

    // Ctrl+F 当前对话内搜索
    if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
      if (modalOpen()) return;
      e.preventDefault();
      openConvFind();
      return;
    }

    // Ctrl+K 新对话
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (!S.streaming) { newConversation(true); closeSidebarIfNarrow(); }
      return;
    }

    if (e.code !== 'Space' || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.isComposing || e.keyCode === 229) return; // 中文输入法组合态
    if (modalOpen()) return;
    if (isEditableTarget() && document.activeElement !== inputEl) return;
    if (S.transcribing) { e.preventDefault(); return; }

    e.preventDefault(); // 阻止空格落入输入框
    if (e.repeat) return;
    if (S.streaming) return;

    if (!S.recording && !S.transcribing) {
      space.down = true;
      clearTimeout(space.timer);
      space.timer = setTimeout(() => {
        if (space.down) beginRecording('space');
      }, 1000); // 长按空格 1 秒后才开始录音，短于 1 秒仍按普通空格输入
    }
  }

  function onKeyUp(e) {
    if (e.code !== 'Space') return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (modalOpen()) return;
    if (!space.down && !space.recording) return;
    if (isEditableTarget() && document.activeElement !== inputEl) return;

    e.preventDefault();
    clearTimeout(space.timer);
    space.down = false;
    if (space.recording) {
      space.recording = false;
      finishRecording();
    } else {
      // 短按：正常输入一个空格（聚焦输入框）
      if (document.activeElement === inputEl) {
        insertTextAtCursor(' ');
      } else if (inputEl.value.length) {
        inputEl.focus();
        insertTextAtCursor(' ');
      }
    }
  }

  function onWindowBlur() {
    // 长按中窗口失焦：结束录音，避免一直录
    space.down = false;
    clearTimeout(space.timer);
    if (space.recording) {
      space.recording = false;
      finishRecording();
    }
  }

  /* ============================================================
   * 设置弹窗
   * ============================================================ */
  function buildAsrSelectOptions() {
    // GitHub 分享版固定只支持 Qwen3-ASR 0.6B，不提供 1.7B / auto 选项
    const cur = 'frozenlab/qwen3-asr:0.6b';
    setAsrModel.innerHTML = ASR_OPTIONS.map(o => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join('');
    setAsrModel.value = cur;
    setAsrModel.disabled = true;
  }

  function buildMicSelectOptions() {
    const cur = S.settings.mic_device;
    let html = '<option value="">系统默认麦克风</option>';
    for (const m of S.mics) {
      const def = m.default ? '（系统默认）' : '';
      html += `<option value="${m.index}">${esc(m.name)}${def}${m.hostapi ? ' · ' + esc(m.hostapi) : ''}</option>`;
    }
    setMic.innerHTML = html;
    setMic.value = cur == null ? '' : String(cur);
    if (setMic.value === '' && cur != null) setMic.value = '';
  }

  function renderGgufLogs(logs) {
    const box = $('#ggufLog');
    if (!box) return;
    const list = Array.isArray(logs) ? logs : [];
    const sig = list.map(x => `${x.t || ''}|${x.kind || ''}|${x.text || ''}`).join('\n');
    if (sig === ggufLogsSig) return;
    ggufLogsSig = sig;
    if (!list.length) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
    box.innerHTML = list.map(item => {
      const kind = item.kind || 'info';
      const cls = kind === 'bad' ? 'err' : (kind === 'ok' ? 'ok' : (kind === 'warn' ? 'warn' : ''));
      return `<div class="gguf-log-line ${cls}">[${esc(item.t || '')}] ${esc(item.text || '')}</div>`;
    }).join('');
    if (nearBottom) box.scrollTop = box.scrollHeight;
  }

  function renderGgufStatus(st) {
    if (!ggufImportSec) return;
    ggufImportSec.classList.remove('hidden');
    const running = !!(st && st.running);
    const kind = (st && st.kind) || 'idle';
    const statusText = (st && st.status) || '等待拖入模型文件…';
    const pct = st && st.percent != null ? Number(st.percent) : -1;
    const dot = $('#ggufDot');
    const txt = $('#ggufStatusText');
    const pctEl = $('#ggufPct');
    const prog = $('#ggufProgress');
    const fill = $('#ggufBarFill');
    if (dot) dot.className = 'asr-dot' + (running ? ' gguf-dot-run' : (kind === 'ok' ? ' ok' : (kind === 'bad' ? ' bad' : '')));
    if (txt) txt.textContent = statusText;
    if (running && pct >= 0) {
      if (prog) prog.classList.remove('hidden');
      if (pctEl) pctEl.textContent = Math.round(pct) + '%';
      if (fill) fill.style.width = Math.max(2, Math.min(100, pct)) + '%';
    } else {
      if (prog) prog.classList.add('hidden');
      if (pctEl) pctEl.textContent = '';
      if (fill) fill.style.width = '0%';
    }
    const result = $('#ggufResult');
    const modelEl = $('#ggufResultModel');
    const cmdEl = $('#ggufResultCmd');
    if (result) {
      if (!running && kind === 'ok' && st && st.last_model) {
        result.classList.remove('hidden');
        if (modelEl) modelEl.textContent = st.last_model;
        if (cmdEl) cmdEl.textContent = st.last_command || ('ollama run ' + st.last_model);
      } else if (running || kind === 'bad') {
        result.classList.add('hidden');
      }
    }
    renderGgufLogs(st && st.logs);
  }

  async function refreshModelsAfterGgufImport() {
    const prevSel = setChatModel ? setChatModel.value : '';
    try { await refreshModels(true); } catch (e) { /* ignore */ }
    if (setChatModel && prevSel) {
      const has = Array.from(setChatModel.options || []).some(o => o.value === prevSel);
      if (has) setChatModel.value = prevSel;
    }
  }

  async function applyGgufState(st) {
    renderGgufStatus(st);
    if (!st) return;
    if (!st.running && st.kind === 'ok' && st.last_model && st.last_model !== ggufLastDoneModel) {
      ggufLastDoneModel = st.last_model;
      await refreshModelsAfterGgufImport();
    }
  }

  async function pollGgufStatus() {
    if (ggufPollInFlight) return;
    ggufPollInFlight = true;
    let st = null;
    try { st = await api().gguf_import_status(); } catch (e) { st = null; }
    ggufPollInFlight = false;
    if (st) await applyGgufState(st);
    if (st && st.running) {
      if (!ggufPollTimer) {
        ggufPollTimer = setTimeout(() => { ggufPollTimer = null; pollGgufStatus(); }, 450);
      }
    }
  }

  function ensureGgufPolling() {
    if (ggufPollTimer || ggufPollInFlight) return;
    pollGgufStatus();
  }

  async function startGgufImportPaths(paths) {
    if (!paths || !paths.length) return;
    let res = null;
    try { res = await api().start_gguf_import(paths); } catch (e) { res = { ok: false, error: String(e) }; }
    if (res && res.state) await applyGgufState(res.state);
    if (!res || !res.ok) {
      const msg = (res && res.error) || '无法开始导入';
      toast('GGUF 导入失败：' + msg);
      return;
    }
    toast('已开始导入 ' + (res.queued || paths.length) + ' 个模型');
    ensureGgufPolling();
  }

  async function pickGgufFiles() {
    if (!api()) return;
    let res = null;
    try { res = await api().pick_gguf_files(); } catch (e) { res = { ok: false, error: String(e) }; }
    if (!res || !res.ok) {
      if (res && res.error) toast('选择文件失败：' + res.error);
      return;
    }
    if (res.paths && res.paths.length) startGgufImportPaths(res.paths);
  }

  async function pickGgufFolder() {
    if (!api()) return;
    let res = null;
    try { res = await api().pick_gguf_folder(); } catch (e) { res = { ok: false, error: String(e) }; }
    if (!res || !res.ok) {
      if (res && res.error) toast('选择文件夹失败：' + res.error);
      return;
    }
    if (res.paths && res.paths.length) startGgufImportPaths(res.paths);
  }

  function bindGgufDragDropUI() {
    if (!ggufDropZone) return;
    const hasFiles = (e) => {
      try {
        const dt = e && e.dataTransfer;
        if (!dt) return false;
        if (dt.types && Array.from(dt.types).includes('Files')) return true;
        return !!(dt.files && dt.files.length);
      } catch (err) { return false; }
    };
    ['dragenter', 'dragover'].forEach(evt => {
      ggufDropZone.addEventListener(evt, (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'copy'; } catch (err) { /* ignore */ }
        ggufDropZone.classList.add('drag');
      });
    });
    ggufDropZone.addEventListener('dragleave', (e) => {
      if (!ggufDropZone.contains(e.relatedTarget || null)) ggufDropZone.classList.remove('drag');
    });
    // 注意：这里只阻止 WebView 默认打开文件，不阻止冒泡；真正的文件路径由 Python 端 WebView2 drop 事件处理
    ggufDropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      ggufDropZone.classList.remove('drag');
    });
    window.addEventListener('dragover', (e) => {
      if (hasFiles(e)) e.preventDefault();
    });
    window.addEventListener('drop', (e) => {
      if (hasFiles(e)) {
        e.preventDefault();
        ggufDropZone.classList.remove('drag');
      }
    });
  }

  // 对话输入框拖入文件：JS 只负责高亮和阻止 WebView 直接打开文件；真正的本地路径由 Python 端 WebView2 drop 事件处理
  function bindComposerDropUI() {
    const comp = $('#composer');
    if (!comp || comp.dataset.dropBound) return;
    comp.dataset.dropBound = '1';
    const hasFiles = (e) => {
      try {
        const dt = e && e.dataTransfer;
        if (!dt) return false;
        if (dt.types && Array.from(dt.types).includes('Files')) return true;
        return !!(dt.files && dt.files.length);
      } catch (err) { return false; }
    };
    let depth = 0;
    const clear = () => { depth = 0; comp.classList.remove('drag-over'); };
    ['dragenter', 'dragover'].forEach(evt => {
      comp.addEventListener(evt, (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'copy'; } catch (err) { /* ignore */ }
        if (evt === 'dragenter') depth++;
        comp.classList.add('drag-over');
      });
    });
    comp.addEventListener('dragleave', (e) => {
      if (!comp.contains(e.relatedTarget || null)) clear();
    });
    comp.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      clear();
    });
    window.addEventListener('drop', () => clear());
    window.addEventListener('dragend', () => clear());
  }

  /* ---------------- 知识库与对话记忆 ---------------- */
  function kbStatusLabel(kb) {
    const st = kb && kb.status;
    if (st === 'indexing' && kb.paused) return { cls: 'warn', text: `已暂停 ${Number(kb.progress) || 0}%` };
    if (st === 'ready') return { cls: 'ok', text: '已就绪' };
    if (st === 'ready_lexical') return { cls: 'warn', text: '关键词模式' };
    if (st === 'indexing') return { cls: 'run', text: `生成中 ${Number(kb.progress) || 0}%` };
    if (st === 'error') return { cls: 'bad', text: '生成失败' };
    if (st === 'interrupted') return { cls: 'bad', text: '已中断' };
    return { cls: '', text: '待生成' };
  }

  function renderKbList() {
    if (!kbListEl) return;
    const kbs = localKbs();
    if (!kbs.length) {
      kbListEl.innerHTML = '<div class="kb-empty">还没有知识库。选一个文件夹，LAC 会自动读取里面的文档并生成向量索引。</div>';
      updateKbBtn();
      return;
    }
    const active = activeKbIds();
    kbListEl.innerHTML = kbs.map(kb => {
      const st = kbStatusLabel(kb);
      const on = active.includes(kb.id);
      const pct = Math.max(0, Math.min(100, Number(kb.progress) || 0));
      const meta = [];
      if (kb.doc_count) meta.push(`${kb.doc_count} 个文件`);
      if (kb.chunk_count) meta.push(`${kb.chunk_count} 个文本块`);
      if (kb.has_vectors === false && kb.status === 'ready_lexical') meta.push('未生成向量');
      const failed = Array.isArray(kb.failed_files) ? kb.failed_files : [];
      const failedHtml = failed.length ? `<details class="kb-failed"><summary>${failed.length} 个文件未能读取 / 已跳过</summary><ul>${failed.slice(0, 50).map(x => `<li>${esc((x && x.file) || String(x))}${(x && x.reason) ? '：' + esc(x.reason) : ''}</li>`).join('')}</ul></details>` : '';
      return `<div class="kb-row" data-kb-id="${esc(kb.id)}">
        <div class="kb-row-main">
          <div class="kb-row-title"><b>${esc(kb.name || '未命名')}</b><span class="kb-badge ${st.cls}">${esc(st.text)}</span>${meta.length ? `<span class="kb-row-meta">${esc(meta.join(' · '))}</span>` : ''}</div>
          <div class="kb-row-path" title="${esc(kb.path || '')}">${esc(kb.path || '')}</div>
          <div class="kb-row-msg">${esc(kb.message || (kb.error ? '生成失败：' + kb.error : ''))}</div>
          ${kb.status === 'indexing' ? `<div class="kb-progress"><div class="fill" style="width:${pct}%"></div></div>` : ''}
          ${failedHtml}
        </div>
        <div class="kb-row-actions">
          <label class="kb-active-label" title="勾选后，顶部「知识库」按钮默认启用它"><input type="checkbox" class="kb-active-cb" ${on ? 'checked' : ''}><span>启用</span></label>
          ${kb.status === 'indexing' ? `<button type="button" class="btn-ghost small kb-pause" title="${kb.paused ? '继续生成索引' : '暂停生成索引（保留当前进度）'}">${kb.paused ? '▶ 继续' : '⏸ 暂停'}</button><button type="button" class="btn-ghost small kb-cancel" title="取消本次生成，保留上一次可用的索引">取消</button>` : ''}
          <button type="button" class="btn-ghost small kb-rebuild" title="重新读取文件夹并生成向量索引">${kb.status === 'indexing' ? '重新生成' : '重建'}</button>
          <button type="button" class="btn-ghost small kb-del" title="从知识库列表删除（不会删除原文件夹）">删除</button>
        </div>
      </div>`;
    }).join('');
    updateKbBtn();
  }

  function applyKbData(res) {
    if (!res || !res.ok) return;
    const prevStatus = {};
    for (const k of localKbs()) prevStatus[k.id] = k.status;
    const kbs = Array.isArray(res.knowledge_bases) ? res.knowledge_bases : [];
    S.settings.knowledge_bases = kbs;
    const ids = new Set(kbs.map(k => k.id));
    S.settings.active_kb_ids = (res.active_kb_ids || activeKbIds()).filter(id => ids.has(id));
    if (res.memory_mode) S.settings.memory_mode = res.memory_mode;
    S.embedPresent = !!res.embed_present;
    S.embedModel = res.embed_model || '';
    updateKbBtn();
    if (settingsModal && !settingsModal.classList.contains('hidden')) renderKbList();
    const finished = kbs.some(k => prevStatus[k.id] === 'indexing' && k.status !== 'indexing');
    if (finished && S.booted && currentModel()) {
      S.ctxLimits = {};
      S.ctxLimitPending = {};
      clampConversationsToContextLimit(currentModel(), true);
    }
  }

  async function refreshKbData() {
    try {
      const res = await api().list_knowledge_bases();
      applyKbData(res);
      return res;
    } catch (e) { return null; }
  }

  function ensureKbPolling() {
    if (S.kbPollTimer) { clearTimeout(S.kbPollTimer); S.kbPollTimer = null; }
    if (!localKbs().some(k => k.status === 'indexing')) return;
    S.kbPollTimer = setTimeout(async () => {
      S.kbPollTimer = null;
      await refreshKbData();
      ensureKbPolling();
    }, 1200);
  }

  function updateKbBtn() {
    if (!btnKb) return;
    const apiMode = isApiModel(currentModel());
    if (kbWrap) kbWrap.classList.toggle('hidden', apiMode);
    if (apiMode) {
      if (S.kbMenuOpen) setKbMenuOpen(false);
      return;
    }
    const kbs = localKbs();
    const active = activeKbIds().filter(id => kbs.some(k => k.id === id));
    const anyOn = active.length > 0;
    btnKb.classList.toggle('on', anyOn);
    btnKb.classList.toggle('think-off', !anyOn);
    const span = btnKb.querySelector('span');
    let label = '知识库 关';
    if (anyOn) {
      if (active.length === 1) {
        const nm = kbNameOf(active[0]) || '知识库';
        label = `知识库 ${nm.length > 6 ? nm.slice(0, 6) + '…' : nm}`;
      } else {
        label = `知识库 ${active.length}`;
      }
    }
    if (span) span.textContent = label;
    btnKb.title = `当前记忆模式：${memoryModeLabel()}；外部知识库：${anyOn ? active.map(kbNameOf).join('、') : '未启用（回答前仍会按记忆模式检索历史对话库和联网）'}`;
    if (S.kbMenuOpen) renderKbMenu();
  }

  function renderKbMenu() {
    if (!kbMenu) return;
    const kbs = localKbs();
    const active = activeKbIds();
    if (!kbs.length) {
      kbMenu.innerHTML = '<div class="kb-menu-empty">还没有外部知识库。<br><button type="button" class="btn-primary small" id="btnKbGoSettings">去设置里添加文件夹</button></div>';
      return;
    }
    const items = kbs.map(kb => {
      const on = active.includes(kb.id);
      const st = kbStatusLabel(kb);
      return `<label class="kb-menu-item${kb.status === 'indexing' ? ' disabled' : ''}">
        <input type="checkbox" data-kb-toggle="${esc(kb.id)}" ${on ? 'checked' : ''} ${kb.status === 'indexing' ? 'disabled' : ''}>
        <span class="kb-mi-main"><b>${esc(kb.name || '未命名')}</b><small>${esc(st.text)} · ${Number(kb.chunk_count) || 0} 块</small></span>
      </label>`;
    }).join('');
    kbMenu.innerHTML = `<div class="kb-menu-head">选择本次启用的外部知识库<span>${esc(memoryModeLabel())}</span></div>` +
      items +
      '<div class="kb-menu-foot">固定顺序：历史对话知识库 → 外部知识库 → 联网<br>所有可用层都会全部检索一遍，不会提前跳过</div>' +
      '<button type="button" class="btn-ghost small kb-menu-set" id="btnKbMenuSettings">管理知识库 / 记忆模式</button>';
  }

  function setKbMenuOpen(open) {
    S.kbMenuOpen = !!open;
    if (kbMenu) {
      if (open) renderKbMenu();
      kbMenu.classList.toggle('hidden', !open);
    }
    if (btnKb) btnKb.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  async function persistSettingsNow() {
    try {
      const res = await api().save_settings(S.settings);
      if (res && res.ok && res.settings) {
        S.settings = Object.assign({}, S.settings, res.settings);
      }
    } catch (e) { /* ignore */ }
    updateKbBtn();
  }

  async function onKbSelectionChanged() {
    await persistSettingsNow();
    S.ctxLimits = {};
    S.ctxLimitPending = {};
    await clampConversationsToContextLimit(currentModel(), true);
    if (S.convEditingId && !convModal.classList.contains('hidden')) {
      renderConvSettingsLimit();
      refreshConvWindowStat();
    }
  }

  async function pickAndAddKb() {
    if (S.kbBusy) return;
    S.kbBusy = true;
    if (btnPickKbFolder) btnPickKbFolder.disabled = true;
    try {
      let res;
      try { res = await api().pick_knowledge_folder(); }
      catch (e) { res = { ok: false, error: String(e) }; }
      if (!res || !res.ok) {
        if (res && res.error) toast('打开文件夹选择框失败：' + res.error, 4000);
        return;
      }
      const path = (res.paths || [])[0];
      if (!path) return; // 用户取消
      const name = kbNewNameEl ? kbNewNameEl.value.trim() : '';
      let add;
      try { add = await api().add_knowledge_base(path, name); }
      catch (e) { add = { ok: false, error: String(e) }; }
      if (!add || !add.ok) {
        toast('添加知识库失败：' + ((add && add.error) || '未知错误'), 4500);
        return;
      }
      if (kbNewNameEl) kbNewNameEl.value = '';
      await refreshKbData();
      renderKbList();
      ensureKbPolling();
      S.ctxLimits = {};
      S.ctxLimitPending = {};
      clampConversationsToContextLimit(currentModel(), true);
      toast(`已加入知识库《${(add.kb && add.kb.name) || '未命名'}》，正在后台生成向量索引…`, 3200);
    } finally {
      S.kbBusy = false;
      if (btnPickKbFolder) btnPickKbFolder.disabled = false;
    }
  }

  function renderModelManager() {
    const box = $('#modelMgrList');
    if (!box) return;
    const list = (S.models || []).filter(m => m.local !== false && m.chat !== false && !m.is_asr && !m.is_embed);
    const wav = $('#modelMgrVram');
    if (wav) {
      if (S.vramInfo && Number(S.vramInfo.vram_total_mb) > 0) {
        wav.textContent = `显存：可用 ${(Number(S.vramInfo.vram_free_mb) / 1024).toFixed(1)} GB / 共 ${(Number(S.vramInfo.vram_total_mb) / 1024).toFixed(1)} GB`;
      } else wav.textContent = '';
    }
    if (!list.length) { box.innerHTML = '<div class="api-note">没有找到本机 Ollama 对话模型</div>'; return; }
    box.innerHTML = list.map(m => {
      const nm = m.name || '';
      const cur = modelKey(m) === currentModel();
      const f = vramFitInfo(m);
      const meta = [m.params ? `参数 ${m.params}` : '', m.quant ? `量化 ${m.quant}` : '', m.size ? fmtSize(m.size) : ''].filter(Boolean).join(' · ');
      const lock = cur ? '当前对话模型不能删除（先切换模型）' : '';
      const btn = lock
        ? `<span class="mmgr-lock" title="${esc(lock)}">使用中</span>`
        : `<button type="button" class="btn-ghost small mmgr-del" data-del-model="${esc(nm)}">删除</button>`;
      const pinned = (Array.isArray(S.settings.pinned_models) ? S.settings.pinned_models : []).includes(nm);
      const autoP = (Array.isArray(S.settings.auto_preload_models) ? S.settings.auto_preload_models : []).includes(nm);
      return `<div class="mmgr-row"><div class="mmgr-main"><b>${esc(nm)}${pinned ? ' <span class="pin-star" title="常用模型：已置顶到模型菜单前面">★</span>' : ''}</b><small>${esc(meta)}</small>${f ? `<small class="mk-fit ${f.cls}">${esc(f.text)}</small>` : ''}</div><div class="mmgr-btns">
        <button type="button" class="btn-ghost small mmgr-pin${pinned ? ' on' : ''}" data-pin-model="${esc(nm)}" title="${pinned ? '取消置顶' : '置顶到模型菜单最前面'}">${pinned ? '★ 已置顶' : '☆ 置顶'}</button>
        <button type="button" class="btn-ghost small mmgr-preload" data-preload-model="${esc(nm)}" title="立即把模型预加载到显存/内存，避免首次提问久等">预加载</button>
        <label class="mmgr-auto" title="打开 LAC 时自动预加载这个模型"><input type="checkbox" class="mmgr-autop" data-auto-model="${esc(nm)}" ${autoP ? 'checked' : ''}><span>启动预加载</span></label>
        ${btn}</div></div>`;
    }).join('');
  }
  function refreshModelManager() {
    renderModelManager();
    if (!api() || !api().vram_summary) return;
    api().vram_summary().then(r => {
      if (r && r.ok) { S.vramInfo = r; renderModelManager(); }
    }).catch(() => {});
  }

  function openSettings() {
    $('#setOllamaUrl').value = S.settings.ollama_url || '';
    buildAsrSelectOptions();
    buildMicSelectOptions();
    setChatModel.value = S.settings.chat_model || '';
    const temp = Number(S.settings.temperature);
    $('#setTemp').value = isNaN(temp) ? 0.7 : temp;
    $('#setTempVal').textContent = (isNaN(temp) ? 0.7 : temp).toFixed(2).replace(/0$/, '');
    $('#setSystem').value = S.settings.system_prompt || '';
    $('#setAutoSend').checked = !!S.settings.auto_send;
    $('#setShowThinking').checked = !!S.settings.show_thinking;
    const wsak = $('#setWebSearchApiKey');
    if (wsak) wsak.value = S.settings.web_search_api_key || '';
    if ($('#setWebFreshness')) $('#setWebFreshness').value = S.settings.web_freshness || 'noLimit';
    if ($('#setWebSite')) $('#setWebSite').value = S.settings.web_site || '';
    if ($('#setKbIgnoreDirs')) $('#setKbIgnoreDirs').value = S.settings.kb_ignore_dirs || '';
    if ($('#setKbMaxFileMb')) $('#setKbMaxFileMb').value = S.settings.kb_max_file_mb || 80;
    if ($('#setKbExts')) $('#setKbExts').value = S.settings.kb_exts || '';
    if ($('#setKbHybrid')) $('#setKbHybrid').checked = S.settings.kb_hybrid !== false;
    if ($('#setWebProvider')) $('#setWebProvider').value = S.settings.web_provider || 'auto';
    if ($('#setTavilyKey')) $('#setTavilyKey').value = S.settings.tavily_api_key || '';
    if ($('#setSerperKey')) $('#setSerperKey').value = S.settings.serper_api_key || '';
    if ($('#setSearxngUrl')) $('#setSearxngUrl').value = S.settings.searxng_url || '';
    if ($('#setWebRewrite')) $('#setWebRewrite').checked = S.settings.web_query_rewrite !== false;
    if ($('#setKeepAlive')) $('#setKeepAlive').value = S.settings.model_keep_alive || '15m';
    if ($('#setIdleUnload')) $('#setIdleUnload').value = Number(S.settings.idle_unload_minutes) > 0 ? S.settings.idle_unload_minutes : '';
    if ($('#setCpuThreads')) $('#setCpuThreads').value = Number(S.settings.cpu_threads) > 0 ? S.settings.cpu_threads : '';
    if ($('#setAutoCpuFallback')) $('#setAutoCpuFallback').checked = S.settings.auto_cpu_fallback !== false;
    if ($('#setBlockThirdApi')) $('#setBlockThirdApi').checked = !!S.settings.block_third_api;
    if ($('#setWarnThirdApi')) $('#setWarnThirdApi').checked = S.settings.warn_third_api !== false;
    if ($('#setAutoCheckUpdate')) $('#setAutoCheckUpdate').checked = S.settings.auto_check_update !== false;
    // 模型专属参数
    S.mpDraft = JSON.parse(JSON.stringify(S.settings.model_params && typeof S.settings.model_params === 'object' ? S.settings.model_params : {}));
    populateMpModels();
    const mps = $('#mpModelSelect');
    if (mps && mps.value) { S.mpDraftPrevModel = mps.value; renderMpFields(mps.value); }
    // 提示词模板编辑副本
    S.tplDraft = JSON.parse(JSON.stringify(Array.isArray(S.settings.prompt_templates) ? S.settings.prompt_templates : []));
    renderTplDraft();
    refreshModelManager();
    if (refreshModels) refreshModels(true).then(() => { renderModelManager(); refreshVramSummary(); }).catch(() => {});
    $('#setTheme').value = S.settings.theme === 'dark' ? 'dark' : 'light';
    const swd = $('#setWorkDir');
    if (swd) {
      swd.value = S.settings.work_dir || '';
      swd.placeholder = '留空 = 程序所在目录（' + (S.defaultWorkDir || 'D:\\APP') + '）';
    }
    if ($('#setWorkCmd')) $('#setWorkCmd').checked = !!S.settings.work_allow_cmd;
    if ($('#setWorkConfirm')) $('#setWorkConfirm').checked = S.settings.work_confirm !== false;
    // 知识库（对话记忆模式已移到「对话设置」里选择；外接 API 模型不显示本地知识库设置）
    const kbSec = $('#kbSec');
    if (kbSec) kbSec.classList.toggle('hidden', isApiModel(currentModel()));
    if (kbNewNameEl) kbNewNameEl.value = '';
    renderKbList();
    refreshKbData().then(() => { renderKbList(); ensureKbPolling(); });
    ensureKbPolling();
    renderTpRows(S.settings.third_apis || []);
    if (apiTestResult) { apiTestResult.textContent = ''; apiTestResult.className = 'api-test-result'; }
    if (btnTestApi) btnTestApi.disabled = false;
    const dd = $('#setDataDir');
    if (dd) dd.textContent = S.dataDir || '--';
    if (ggufShareLinks) ggufShareLinks.classList.toggle('hidden', !S.shareEdition);
    settingsModal.classList.remove('hidden');
    if (window.__LAC_ON_OPEN_SETTINGS) { try { window.__LAC_ON_OPEN_SETTINGS(); } catch (e) { /* ignore */ } }
    refreshAsrInfo();
    ensureGgufPolling();
    // 同步进行中的下载状态
    try {
      api().pull_status().then(r => {
        const st = r && r.state;
        if (st && st.model && st.status && st.status !== 'success' && !S.pulling) {
          S.pulling = st.model;
          renderAsrCard();
        }
      }).catch(() => {});
    } catch (e) { /* ignore */ }
  }

  function closeSettings() {
    settingsModal.classList.add('hidden');
  }

  /* ---------- 第三方大模型：选服务商 + 填密钥（接口地址内置，不用手填） + 测试连接 ---------- */
  function newTpId() {
    return 'tp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function addTpRow(tp) {
    if (!tpListEl) return;
    tp = tp || {};
    const presetId = tp.preset || 'deepseek';
    const preset = tpPreset(presetId);
    const row = document.createElement('div');
    row.className = 'tp-row';
    row.dataset.tpId = tp.id || '';
    const opts = TP_PRESETS.map(p => `<option value="${esc(p.id)}"${p.id === preset.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    row.innerHTML = `
      <div class="tp-line">
        <select class="tp-preset" title="选择大模型服务商">${opts}</select>
        <button type="button" class="tp-del btn-ghost small" title="删除这个第三方服务商">删除</button>
      </div>
      <input class="tp-key" type="password" placeholder="API 密钥（在该服务商官网申请，如 sk-…）" value="${esc(tp.api_key || '')}" autocomplete="off">
      <input class="tp-url" type="text" placeholder="接口地址（OpenAI 兼容），如 https://api.deepseek.com/v1" value="${esc(tp.base_url || '')}">
      <input class="tp-models" type="text" placeholder="可选：手动填模型名，逗号分隔（如 ${esc(preset.hint || 'deepseek-chat')}；接口拉不到模型列表时用）" value="${esc(tp.models || '')}">
      <div class="tp-endpoint"></div>
    `;
    const sel = row.querySelector('.tp-preset');
    const urlEl = row.querySelector('.tp-url');
    const mdEl = row.querySelector('.tp-models');
    const epEl = row.querySelector('.tp-endpoint');
    const syncPreset = () => {
      const p = tpPreset(sel.value);
      const isCustom = p.id === 'custom';
      urlEl.classList.toggle('hidden', !isCustom);
      if (!isCustom) urlEl.value = '';
      mdEl.placeholder = '可选：手动填模型名，逗号分隔（如 ' + (p.hint || 'deepseek-chat') + '；接口拉不到模型列表时用）';
      epEl.textContent = isCustom ? '请填写该服务的 OpenAI 兼容接口地址（如 https://…/v1）' : '接口地址已内置：' + p.base + '（无需填写）';
    };
    sel.addEventListener('change', syncPreset);
    syncPreset();
    const del = row.querySelector('.tp-del');
    if (del) del.addEventListener('click', () => row.remove());
    tpListEl.appendChild(row);
  }
  function renderTpRows(list) {
    if (!tpListEl) return;
    tpListEl.innerHTML = '';
    (Array.isArray(list) ? list : []).forEach(tp => addTpRow(tp || {}));
    if (!tpListEl.children.length && btnAddTp) {
      // 没有添加任何服务商时给一句提示
      const empty = document.createElement('div');
      empty.className = 'tp-empty';
      empty.textContent = '未添加第三方服务商 —— 当前只使用本机 Ollama 的模型。需要云端大模型时点右上角「＋ 添加」。';
      tpListEl.appendChild(empty);
    }
  }
  function readTpRows() {
    if (!tpListEl) return [];
    const used = new Set();
    return $$('.tp-row', tpListEl).map((row) => {
      const preset = (row.querySelector('.tp-preset').value || 'custom');
      const isCustom = preset === 'custom';
      const base_url = isCustom ? (row.querySelector('.tp-url').value || '').trim() : '';
      const api_key = (row.querySelector('.tp-key').value || '').trim();
      const models = (row.querySelector('.tp-models').value || '').trim();
      let id = row.dataset.tpId || '';
      if (!id || used.has(id)) { id = newTpId(); row.dataset.tpId = id; }
      used.add(id);
      return { id, preset, base_url, api_key, models };
    }).filter(p => p.preset !== 'custom' || p.base_url);
  }

  async function testApiConnection() {
    if (btnTestApi) btnTestApi.disabled = true;
    if (apiTestResult) { apiTestResult.textContent = '正在保存并测试连接…'; apiTestResult.className = 'api-test-result'; }
    const saved = await saveSettings({ keepOpen: true, silent: true });
    if (!saved) {
      if (btnTestApi) btnTestApi.disabled = false;
      if (apiTestResult) { apiTestResult.textContent = '保存设置失败，无法测试'; apiTestResult.className = 'api-test-result bad'; }
      return;
    }
    let res;
    try { res = await api().probe_apis(); } catch (e) { res = { ok: false, error: String(e) }; }
    if (btnTestApi) btnTestApi.disabled = false;
    const results = (res && res.results) || [];
    if (!results.length) {
      if (apiTestResult) { apiTestResult.textContent = '还没有添加任何第三方服务商（点「＋ 添加」先选服务商并填密钥）'; apiTestResult.className = 'api-test-result bad'; }
      return;
    }
    S.models = (res && res.models) || S.models;
    fillModelSelects();
    setOllamaStatus(S.ollamaAlive);
    renderAsrCard();
    const parts = results.map(r => r.ok
      ? `${r.name} ✓ 连接成功，拉取到 ${r.count} 个模型${r.count ? '（如 ' + (r.models || []).slice(0, 3).join('、') + '）' : ''}`
      : `${r.name} ✗ ${r.error}`);
    const allOk = results.every(r => r.ok);
    if (apiTestResult) {
      apiTestResult.textContent = (allOk ? '连接成功：' : '部分失败：') + parts.join('；');
      apiTestResult.className = 'api-test-result ' + (allOk ? 'ok' : 'bad');
    }
    toast(allOk ? '连接测试成功，模型列表已刷新' : '连接测试有失败项，请看设置里的提示');
  }

  async function saveSettings(opts) {
    opts = opts || {};
    const chkVal = (id, def) => { const el = $(id); return el ? !!el.checked : !!def; };
    if (S.mpDraft && $('#mpModelSelect') && $('#mpModelSelect').value) commitMpDraft($('#mpModelSelect').value);
    let mic = setMic.value;
    mic = mic === '' ? null : Number(mic);
    const temp = Number($('#setTemp').value);
    let extSet = {};
    if (window.__LAC_COLLECT_SETTINGS) {
      try { extSet = window.__LAC_COLLECT_SETTINGS() || {}; } catch (e) { extSet = {}; }
    }
    const next = Object.assign({}, S.settings, extSet, {
      ollama_url: ($('#setOllamaUrl').value || '').trim() || 'http://127.0.0.1:11434',
      chat_model: setChatModel.value || S.settings.chat_model,
      temperature: isNaN(temp) ? 0.7 : temp,
      system_prompt: $('#setSystem').value || '',
      asr_model: setAsrModel.value || S.settings.asr_model,
      mic_device: (mic === null || isNaN(mic)) ? null : mic,
      auto_send: $('#setAutoSend').checked,
      show_thinking: $('#setShowThinking').checked,
      web_search_api_key: $('#setWebSearchApiKey') ? ($('#setWebSearchApiKey').value || '').trim() : (S.settings.web_search_api_key || ''),
      web_freshness: $('#setWebFreshness') ? ($('#setWebFreshness').value || 'noLimit') : (S.settings.web_freshness || 'noLimit'),
      web_site: $('#setWebSite') ? ($('#setWebSite').value || '').trim() : (S.settings.web_site || ''),
      kb_ignore_dirs: $('#setKbIgnoreDirs') ? ($('#setKbIgnoreDirs').value || '').trim() : (S.settings.kb_ignore_dirs || ''),
      kb_max_file_mb: (() => { const v = Number($('#setKbMaxFileMb') ? $('#setKbMaxFileMb').value : (S.settings.kb_max_file_mb || 80)); return isFinite(v) ? Math.max(1, Math.min(2048, v)) : 80; })(),
      kb_exts: $('#setKbExts') ? ($('#setKbExts').value || '').trim() : (S.settings.kb_exts || ''),
      kb_hybrid: chkVal('#setKbHybrid', S.settings.kb_hybrid !== false),
      web_provider: $('#setWebProvider') ? ($('#setWebProvider').value || 'auto') : (S.settings.web_provider || 'auto'),
      tavily_api_key: $('#setTavilyKey') ? String($('#setTavilyKey').value || '').trim() : (S.settings.tavily_api_key || ''),
      serper_api_key: $('#setSerperKey') ? String($('#setSerperKey').value || '').trim() : (S.settings.serper_api_key || ''),
      searxng_url: $('#setSearxngUrl') ? String($('#setSearxngUrl').value || '').trim() : (S.settings.searxng_url || ''),
      web_query_rewrite: chkVal('#setWebRewrite', S.settings.web_query_rewrite !== false),
      model_params: (S.mpDraft && typeof S.mpDraft === 'object') ? S.mpDraft : (S.settings.model_params || {}),
      model_keep_alive: $('#setKeepAlive') ? ($('#setKeepAlive').value || '15m') : (S.settings.model_keep_alive || '15m'),
      idle_unload_minutes: (() => { const el = $('#setIdleUnload'); const v = Number(el ? el.value : (S.settings.idle_unload_minutes || 0)); return isFinite(v) ? Math.max(0, Math.min(720, Math.floor(v))) : 0; })(),
      auto_cpu_fallback: chkVal('#setAutoCpuFallback', S.settings.auto_cpu_fallback !== false),
      cpu_threads: (() => { const el = $('#setCpuThreads'); const v = Number(el ? el.value : (S.settings.cpu_threads || 0)); return isFinite(v) ? Math.max(0, Math.min(256, Math.floor(v))) : 0; })(),
      block_third_api: chkVal('#setBlockThirdApi', S.settings.block_third_api),
      warn_third_api: chkVal('#setWarnThirdApi', S.settings.warn_third_api !== false),
      prompt_templates: Array.isArray(S.tplDraft) ? S.tplDraft.map(t => ({ id: t.id || ('tpl' + Date.now().toString(36)), name: String(t.name || '').trim() || '未命名模板', content: String(t.content || '') })) : (S.settings.prompt_templates || []),
      auto_check_update: chkVal('#setAutoCheckUpdate', S.settings.auto_check_update !== false),
      theme: $('#setTheme').value === 'dark' ? 'dark' : 'light',
      work_dir: $('#setWorkDir') ? ($('#setWorkDir').value || '').trim() : (S.settings.work_dir || ''),
      work_allow_cmd: $('#setWorkCmd') ? $('#setWorkCmd').checked : !!S.settings.work_allow_cmd,
      work_confirm: $('#setWorkConfirm') ? $('#setWorkConfirm').checked : S.settings.work_confirm !== false,
      // 知识库与对话记忆（记忆模式在「对话设置」里选择并即时保存，这里保持当前值）
      memory_mode: S.settings.memory_mode || 'hybrid',
      active_kb_ids: activeKbIds().slice(),
      // 第三方大模型（选服务商 + 填密钥即可；本机 Ollama 直接调用，与这里无关）
      third_apis: tpListEl ? readTpRows() : (S.settings.third_apis || []),
    });
    delete next.oneapi_url;
    delete next.oneapi_key;

    let res;
    try { res = await api().save_settings(next); } catch (e) { res = { ok: false, error: String(e) }; }
    if (!res || !res.ok) {
      toast('保存设置失败：' + ((res && res.error) || '未知错误'));
      return false;
    }
    S.settings = res.settings || next;
    S.modelAdvice = {};
    applyTheme();
    if (window.__LAC_AFTER_SETTINGS_SAVED) { try { window.__LAC_AFTER_SETTINGS_SAVED(); } catch (e) { /* ignore */ } }
    if (!opts.keepOpen) {
      closeSettings();
      if (!opts.silent) toast('设置已保存');
    }
    await refreshModels(true);
    fillModelSelects();
    persistSettingsQuietly();
    renderPromptMenu();
    await refreshAsrInfo();
    await refreshKbData();
    // 语音模型 / 对话模型 / 记忆模式 / 知识库可能变了 → 重新按实时显存计算上下文上限，并收敛已有对话
    S.ctxLimits = {};
    S.ctxLimitPending = {};
    updateKbBtn();
    updateCpuBtn();
    updateFootAsr();
    applyApiModeUi();
    await clampConversationsToContextLimit(S.settings.chat_model || currentModel(), true);
    // 刷新当前视图（主题/思考显示可能变化）
    renderSidebar();
    renderMessages(false);
    return true;
  }

  function persistSettingsQuietly() {
    try { api().save_settings(S.settings); } catch (e) { /* ignore */ }
  }

  /* ASR 状态卡片 */
  function asrPolicy() {
    return (setAsrModel && setAsrModel.value) || S.settings.asr_model || 'auto';
  }

  // 实际使用的语音模型：auto 时取后端按对话模型体量匹配的结果（大模型→0.6B，小模型→1.7B）
  function selectedAsrModel() {
    const v = asrPolicy();
    if (v !== 'auto') return v;
    return (S.asrInfo && S.asrInfo.model) || 'frozenlab/qwen3-asr:1.7b';
  }

  let asrWarmPoll = null;
  function updateFootAsr() {
    if (!footInfo) return;
    const st = S.asrWarm && S.asrWarm.state;
    if (st === 'loading') {
      footInfo.textContent = '语音模型加载中（首次从 U 盘读取约 1–2 分钟，请稍候）…';
    } else if (st === 'error') {
      footInfo.textContent = '语音模型加载失败：' + String((S.asrWarm && S.asrWarm.error) || '请检查 U 盘 Ollama');
    } else {
      footInfo.textContent = '本地模型 · 语音识别 Qwen3-ASR · 全程离线' + (isCpuOnly() ? ' · 纯 CPU 推理' : '');
    }
  }
  function scheduleAsrWarmPoll() {
    if (asrWarmPoll) { clearTimeout(asrWarmPoll); asrWarmPoll = null; }
    if (!S.asrWarm || S.asrWarm.state !== 'loading') return;
    asrWarmPoll = setTimeout(async () => {
      asrWarmPoll = null;
      try {
        const res = await api().asr_warm_status();
        if (res && res.ok && res.state) S.asrWarm = res.state;
      } catch (e) { /* ignore */ }
      renderAsrCard();
      updateFootAsr();
      scheduleAsrWarmPoll();
    }, 1500);
  }
  async function refreshAsrWarm() {
    try {
      const res = await api().asr_warm_status();
      if (res && res.ok && res.state) S.asrWarm = res.state;
    } catch (e) { /* ignore */ }
    renderAsrCard();
    updateFootAsr();
    scheduleAsrWarmPoll();
  }

  async function refreshAsrInfo() {
    try {
      const res = await api().asr_info(modelDisplayName(currentModel()), asrPolicy());
      if (res && res.ok) S.asrInfo = res;
    } catch (e) { /* ignore */ }
    if (typeof renderAsrCard === 'function') renderAsrCard();
    if (typeof refreshAsrWarm === 'function') refreshAsrWarm();
  }

  function renderAsrCard() {
    const policy = asrPolicy();
    const model = selectedAsrModel();
    const opt = ASR_OPTIONS.find(o => o.id === model);
    const shownName = opt ? opt.label.split(' · ')[0] : model;
    const present = S.models.some(m => m.name === model);

    asrProgress.classList.toggle('hidden', !(S.pulling && S.pulling === model));
    btnDownloadAsr.classList.add('hidden');

    if (!S.ollamaAlive) {
      asrDot.className = 'asr-dot bad';
      asrStatusText.textContent = 'Ollama 未连接，无法使用语音识别';
      return;
    }
    if (S.pulling === model) {
      asrDot.className = 'asr-dot';
      asrStatusText.textContent = '正在下载语音模型…';
      return;
    }
    if (present) {
      const info = S.models.find(m => m.name === model) || {};
      const warmSt = S.asrWarm && S.asrWarm.state;
      if (warmSt === 'loading') {
        asrDot.className = 'asr-dot';
        asrStatusText.textContent = `正在加载语音模型 · ${shownName}（首次从 U 盘读取约 1–2 分钟，请稍候…）`;
        return;
      }
      if (warmSt === 'error') {
        asrDot.className = 'asr-dot bad';
        asrStatusText.textContent = `语音模型加载失败：${(S.asrWarm && S.asrWarm.error) || '请检查 Ollama'}`;
        return;
      }
      asrDot.className = 'asr-dot ok';
      let autoTip = '';
      if (policy === 'auto') {
        const chat = (S.asrInfo && S.asrInfo.chat_model) || modelDisplayName(currentModel()) || '';
        const sz = S.asrInfo && S.asrInfo.chat_size_gb ? ` ${S.asrInfo.chat_size_gb}GB` : '';
        autoTip = ` · 自动匹配：${chat || '当前模型'}${sz} → ${model.includes('0.6b') ? '0.6B' : '1.7B'}`;
      }
      asrStatusText.textContent = `已就绪 · ${shownName}（本地离线${info.size ? ' · ' + fmtSize(info.size) : ''}）${autoTip}`;
    } else {
      asrDot.className = 'asr-dot bad';
      asrStatusText.textContent = `尚未下载 ${shownName}，下载后即可离线语音转文字`;
      btnDownloadAsr.classList.remove('hidden');
      btnDownloadAsr.textContent = `下载语音模型（约 ${model.includes('0.6b') ? '1.0 GB' : '2.5 GB'}）`;
      btnDownloadAsr.disabled = false;
    }
  }

  async function downloadAsr() {
    const model = selectedAsrModel();
    if (!S.ollamaAlive) { toast('Ollama 未连接'); return; }
    btnDownloadAsr.disabled = true;
    let res;
    try { res = await api().pull_model(model); } catch (e) { res = { ok: false, error: String(e) }; }
    if (!res || !res.ok) {
      btnDownloadAsr.disabled = false;
      toast((res && res.error) || '无法开始下载');
      return;
    }
    S.pulling = model;
    asrProgress.classList.remove('hidden');
    asrBarFill.style.width = '0%';
    asrPct.textContent = '0%';
    asrStatusText.textContent = '正在下载语音模型…';
    btnDownloadAsr.classList.add('hidden');
  }

  /* ============================================================
   * 事件绑定
   * ============================================================ */
  function bindEvents() {
    // 侧边栏
    $('#btnNew').addEventListener('click', () => {
      if (S.editingMsgId) cancelEditMessage();
      if (!S.streaming) newConversation(true);
      closeSidebarIfNarrow();
    });
    const convSearchEl = $('#convSearch');
    if (convSearchEl) {
      convSearchEl.addEventListener('input', () => {
        S.convQuery = convSearchEl.value || '';
        renderSidebar();
      });
      convSearchEl.addEventListener('keydown', (e) => { e.stopPropagation(); });
    }
    const convSearchClear = $('#convSearchClear');
    if (convSearchClear) convSearchClear.addEventListener('click', () => {
      S.convQuery = '';
      if (convSearchEl) { convSearchEl.value = ''; convSearchEl.focus(); }
      renderSidebar();
    });
    const convFavFilter = $('#convFavFilter');
    if (convFavFilter) convFavFilter.addEventListener('click', () => {
      S.convFavOnly = !S.convFavOnly;
      convFavFilter.classList.toggle('on', S.convFavOnly);
      convFavFilter.title = S.convFavOnly ? '正在只看收藏，点击显示全部对话' : '只看收藏的对话';
      renderSidebar();
      if (S.convFavOnly) toast('只看收藏的对话（再点 ★ 恢复全部）', 2000);
    });
    const btnEditCancel = $('#btnEditCancel');
    if (btnEditCancel) btnEditCancel.addEventListener('click', cancelEditMessage);
    // 导出对话 Markdown / TXT
    const doExport = async (fmt) => {
      const id = S.convEditingId || S.currentId;
      const conv = S.conversations.find(c => c.id === id);
      if (!conv) { toast('当前没有可导出的对话'); return; }
      if (!conv.messages || !conv.messages.length) { toast('这个对话还没有内容'); return; }
      const th = $('#convExportThinking');
      const so = $('#convExportSources');
      const includeThinking = th ? !!th.checked : !!S.settings.export_include_thinking;
      const includeSources = so ? !!so.checked : !!S.settings.export_include_sources;
      let r;
      try { r = await api().export_conversation(conv.id, fmt, includeThinking, includeSources); }
      catch (e) { r = { ok: false, error: String(e) }; }
      const fmtName = { md: ' Markdown', txt: ' TXT', docx: ' Word', pdf: ' PDF' }[fmt] || (' ' + fmt);
      if (r && r.ok) toast(`已导出${fmtName}：${r.path}`, 3600);
      else if (r && r.canceled) { /* 用户取消 */ }
      else toast('导出失败：' + ((r && r.error) || '未知错误'), 4000);
    };
    const btnExportMd = $('#btnExportMd');
    if (btnExportMd) btnExportMd.addEventListener('click', () => doExport('md'));
    const btnExportTxt = $('#btnExportTxt');
    if (btnExportTxt) btnExportTxt.addEventListener('click', () => doExport('txt'));
    const btnExportDocx = $('#btnExportDocx');
    if (btnExportDocx) btnExportDocx.addEventListener('click', () => doExport('docx'));
    const btnExportPdf = $('#btnExportPdf');
    if (btnExportPdf) btnExportPdf.addEventListener('click', () => doExport('pdf'));
    const btnOpenWorkFolder = $('#btnOpenWorkFolder');
    if (btnOpenWorkFolder) btnOpenWorkFolder.addEventListener('click', async () => {
      try { await api().open_in_explorer(''); } catch (e) { toast('打开失败：' + e); }
    });
    // 对话框内搜索
    const btnConvFind = $('#btnConvFind');
    if (btnConvFind) btnConvFind.addEventListener('click', () => { if (S.convFind.open) closeConvFind(); else openConvFind(); });
    const cfInput = $('#convFindInput');
    if (cfInput) {
      cfInput.addEventListener('input', () => {
        S.convFind.q = cfInput.value || '';
        clearFindHighlights();
        if (!S.convFind.q.trim()) { updateFindCount(); return; }
        applyFindHighlights();
        S.convFind.idx = -1;
        if ((S.convFind.marks || []).length) gotoConvFind(1);
      });
      cfInput.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); gotoConvFind(e.shiftKey ? -1 : 1); }
        else if (e.key === 'Escape') { e.preventDefault(); closeConvFind(); }
      });
    }
    const cfPrev = $('#convFindPrev');
    if (cfPrev) cfPrev.addEventListener('click', () => gotoConvFind(-1));
    const cfNext = $('#convFindNext');
    if (cfNext) cfNext.addEventListener('click', () => gotoConvFind(1));
    const cfClose = $('#convFindClose');
    if (cfClose) cfClose.addEventListener('click', closeConvFind);
    // CPU 管理员重启按钮
    const btnCpuAdmin = $('#btnCpuAdmin');
    if (btnCpuAdmin) btnCpuAdmin.addEventListener('click', async () => {
      if (btnCpuAdmin.dataset.busy) return;
      btnCpuAdmin.dataset.busy = '1';
      const old = btnCpuAdmin.textContent;
      btnCpuAdmin.textContent = '正在请求管理员权限…';
      let r;
      try { r = await api().restart_as_admin(); } catch (e) { r = { ok: false, error: String(e) }; }
      if (r && r.ok) {
        toast('正在以管理员身份重新启动 LAC，稍等几秒会自动打开…', 4000);
      } else {
        delete btnCpuAdmin.dataset.busy;
        btnCpuAdmin.textContent = old;
        toast('管理员重启失败：' + ((r && r.error) || '未知错误'), 4500);
      }
    });
    // 纯 CPU 面板：内存中的程序列表 / 刷新 / 结束程序
    const monProcsEl = $('#monProcs');
    if (monProcsEl) monProcsEl.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('[data-proc-kill]');
      if (!btn || btn.disabled) return;
      const pname = btn.dataset.procKill || '';
      if (!pname) return;
      const ok = window.confirm(`确定结束「${pname}」吗？\n\n未保存的内容会丢失，正在运行的任务也会中断。\n结束成功后它的内存会被释放。`);
      if (!ok) return;
      const oldTxt = btn.textContent;
      btn.disabled = true;
      btn.textContent = '…';
      let r;
      try { r = await api().kill_memory_process(pname); } catch (e) { r = { ok: false, error: String(e) }; }
      if (r && r.ok) {
        toast(r.message || ('已关闭 ' + pname), 3500);
      } else {
        toast('关闭失败：' + ((r && r.error) || '未知错误'), 4500);
        btn.disabled = false;
        btn.textContent = oldTxt;
      }
      pollMonitor();
    });
    const btnMemProcRefresh = $('#btnMemProcRefresh');
    if (btnMemProcRefresh) btnMemProcRefresh.addEventListener('click', () => pollMonitor());

    // 设置 -> 模型管理
    const btnModelCheck = $('#btnModelCheck');
    const modelCheckResult = $('#modelCheckResult');
    if (btnModelCheck) btnModelCheck.addEventListener('click', async () => {
      btnModelCheck.disabled = true;
      const old = btnModelCheck.textContent;
      btnModelCheck.textContent = '正在体检…';
      let r;
      try { r = await api().check_models(); } catch (e) { r = { ok: false, error: String(e) }; }
      btnModelCheck.disabled = false;
      btnModelCheck.textContent = old;
      if (!r || !r.ok) {
        if (modelCheckResult) modelCheckResult.innerHTML = `<span class="bad">体检失败：${esc((r && r.error) || '未知错误')}</span>`;
        return;
      }
      if (modelCheckResult) {
        modelCheckResult.innerHTML = (r.checks || []).map(c => `<div class="${c.ok ? 'ok' : 'bad'}">${c.ok ? '✓' : '✗'} <b>${esc(c.label)}</b>：${esc(c.detail)}</div>`).join('') +
          `<div>本机共 ${Number(r.model_count || 0)} 个模型，占用 ${Number(r.total_size_gb || 0)} GB${r.missing && r.missing.length ? '；缺少：' + esc(r.missing.join('、')) : '；全部就绪'}</div>`;
      }
      toast((r.missing && r.missing.length) ? ('体检完成：有 ' + r.missing.length + ' 项缺失') : '模型体检完成：全部就绪');
    });
    const btnUnloadModels = $('#btnUnloadModels');
    if (btnUnloadModels) btnUnloadModels.addEventListener('click', async () => {
      if (btnUnloadModels.disabled) return;
      btnUnloadModels.disabled = true;
      const old = btnUnloadModels.textContent;
      btnUnloadModels.textContent = '正在释放…';
      let r;
      try { r = await api().unload_models(); } catch (e) { r = { ok: false, error: String(e) }; }
      btnUnloadModels.disabled = false;
      btnUnloadModels.textContent = old;
      if (!r || !r.ok) { toast('释放失败：' + ((r && r.error) || '未知错误')); return; }
      const ul = r.unloaded || [];
      toast(ul.length ? ('已释放：' + ul.join('、')) : '当前没有已加载的对话模型需要释放（语音/向量模型保持常驻）', 3500);
      refreshVramSummary();
    });
    const modelMgrList = $('#modelMgrList');
    if (modelMgrList) modelMgrList.addEventListener('click', async (e) => {
      const pinBtn = e.target.closest('.mmgr-pin');
      if (pinBtn) {
        const nm = pinBtn.getAttribute('data-pin-model') || '';
        if (!nm) return;
        const arr = Array.isArray(S.settings.pinned_models) ? S.settings.pinned_models.slice() : [];
        const i = arr.indexOf(nm);
        if (i >= 0) arr.splice(i, 1); else arr.unshift(nm);
        S.settings.pinned_models = arr;
        await persistSettingsNow();
        renderModelManager();
        renderModelMenu();
        toast(i >= 0 ? '已取消置顶：' + nm : '已置顶到模型菜单前面：' + nm);
        return;
      }
      const preBtn = e.target.closest('.mmgr-preload');
      if (preBtn) {
        const nm = preBtn.getAttribute('data-preload-model') || '';
        if (!nm || preBtn.dataset.busy) return;
        preBtn.dataset.busy = '1';
        const old = preBtn.textContent;
        preBtn.textContent = '加载中…';
        let r;
        try { r = await api().preload_model(nm); } catch (err) { r = { ok: false, error: String(err) }; }
        delete preBtn.dataset.busy;
        preBtn.textContent = old;
        if (r && r.ok) { toast(r.message || '预加载完成', 3200); refreshVramSummary(); }
        else toast((r && r.error) || '预加载失败', 4000);
        return;
      }
      const btn = e.target.closest('.mmgr-del');
      if (!btn) return;
      const nm = btn.getAttribute('data-del-model') || '';
      if (!nm) return;
      if (btn.dataset.armed !== '1') {
        btn.dataset.armed = '1';
        btn.textContent = '确认删除？';
        btn.classList.add('danger');
        setTimeout(() => {
          if (!document.body.contains(btn)) return;
          btn.dataset.armed = '';
          btn.textContent = '删除';
          btn.classList.remove('danger');
        }, 3500);
        return;
      }
      btn.disabled = true;
      let r;
      try { r = await api().delete_model(nm); } catch (err) { r = { ok: false, error: String(err) }; }
      if (!r || !r.ok) {
        btn.disabled = false;
        btn.textContent = '删除';
        btn.dataset.armed = '';
        btn.classList.remove('danger');
        toast('删除失败：' + ((r && r.error) || '未知错误'), 4000);
        return;
      }
      toast('已删除模型：' + nm);
      await refreshModels(true);
      renderModelManager();
      refreshVramSummary();
    });
    if (modelMgrList) modelMgrList.addEventListener('change', async (e) => {
      const cb = e.target.closest('.mmgr-autop');
      if (!cb) return;
      const nm = cb.getAttribute('data-auto-model') || '';
      if (!nm) return;
      const arr = Array.isArray(S.settings.auto_preload_models) ? S.settings.auto_preload_models.slice() : [];
      const i = arr.indexOf(nm);
      if (cb.checked && i < 0) arr.push(nm);
      if (!cb.checked && i >= 0) arr.splice(i, 1);
      S.settings.auto_preload_models = arr;
      await persistSettingsNow();
      toast(cb.checked ? `已设置：启动 LAC 时自动预加载 ${nm}` : `已取消自动预加载 ${nm}`);
    });
    // 设置 -> 模型专属参数 / 提示词模板 / 自检 / 日志 / 更新
    const mpSel = $('#mpModelSelect');
    if (mpSel) mpSel.addEventListener('change', () => {
      if (S.mpDraftPrevModel) commitMpDraft(S.mpDraftPrevModel);
      S.mpDraftPrevModel = mpSel.value;
      renderMpFields(mpSel.value);
    });
    const btnApplyMpAdvice = $('#btnApplyMpAdvice');
    if (btnApplyMpAdvice) btnApplyMpAdvice.addEventListener('click', () => {
      const model = mpSel ? mpSel.value : '';
      const adv = S.modelAdvice[model];
      if (!adv || !adv.recommended_ctx) { toast('还没有拿到模型建议，请稍等'); return; }
      if ($('#mpCtx')) $('#mpCtx').value = String(adv.recommended_ctx);
      toast(`已填入推荐上下文 ${adv.recommended_ctx} tokens（点保存生效）`);
    });
    const btnAdviceCpu = $('#btnAdviceCpu');
    if (btnAdviceCpu) btnAdviceCpu.addEventListener('click', async () => {
      S.settings.cpu_only = true;
      await persistSettingsNow();
      updateCpuBtn(); updateFootAsr();
      toast('已开启纯 CPU 推理，关闭设置后生效');
    });
    const btnAddTpl = $('#btnAddTpl');
    if (btnAddTpl) btnAddTpl.addEventListener('click', () => {
      const nameEl = $('#tplNewName'), contEl = $('#tplNewContent');
      const name = nameEl ? nameEl.value.trim() : '';
      const content = contEl ? contEl.value.trim() : '';
      if (!name || !content) { toast('请填写模板名称和模板内容'); return; }
      if (!Array.isArray(S.tplDraft)) S.tplDraft = [];
      S.tplDraft.push({ id: 'tpl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, content });
      if (nameEl) nameEl.value = '';
      if (contEl) contEl.value = '';
      renderTplDraft();
    });
    const tplList = $('#promptTplList');
    if (tplList) {
      tplList.addEventListener('click', (e) => {
        const del = e.target.closest('[data-tpl-del]');
        if (!del) return;
        const i = Number(del.getAttribute('data-tpl-del'));
        if (Array.isArray(S.tplDraft) && i >= 0 && i < S.tplDraft.length) { S.tplDraft.splice(i, 1); renderTplDraft(); }
      });
      tplList.addEventListener('input', (e) => {
        const row = e.target.closest('.tpl-row');
        if (!row) return;
        const i = Number(row.dataset.tplI);
        if (!Array.isArray(S.tplDraft) || !(i >= 0 && i < S.tplDraft.length)) return;
        if (e.target.classList.contains('tpl-name-input')) S.tplDraft[i].name = e.target.value || '';
        else if (e.target.classList.contains('tpl-content-input')) S.tplDraft[i].content = e.target.value || '';
      });
    }
    const btnDiagRun = $('#btnDiagRun');
    if (btnDiagRun) btnDiagRun.addEventListener('click', () => runDiagUI(true));
    const btnLogs = $('#btnLogs');
    if (btnLogs) btnLogs.addEventListener('click', async () => {
      const lv = $('#logView');
      if (!lv) return;
      let r;
      try { r = await api().get_logs(400); } catch (e) { r = { ok: false, error: String(e) }; }
      lv.classList.remove('hidden');
      if (r && r.ok) lv.textContent = r.text || '（日志为空）';
      else lv.textContent = '读取日志失败：' + ((r && r.error) || '未知错误');
      lv.scrollTop = lv.scrollHeight;
    });
    const btnExportDiag = $('#btnExportDiag');
    if (btnExportDiag) btnExportDiag.addEventListener('click', async () => {
      let r;
      try { r = await api().export_diagnostics(); } catch (e) { r = { ok: false, error: String(e) }; }
      if (r && r.ok) toast('诊断包已导出：' + r.path, 4000);
      else if (r && r.canceled) { /* 取消 */ }
      else toast('导出诊断包失败：' + ((r && r.error) || '未知错误'), 4000);
    });
    const btnCheckUpdate = $('#btnCheckUpdate');
    if (btnCheckUpdate) btnCheckUpdate.addEventListener('click', async () => {
      btnCheckUpdate.disabled = true;
      const old = btnCheckUpdate.textContent;
      btnCheckUpdate.textContent = '检查中…';
      let r;
      try { r = await api().check_update(); } catch (e) { r = { ok: false, error: String(e) }; }
      btnCheckUpdate.disabled = false;
      btnCheckUpdate.textContent = old;
      if (r && r.ok) {
        toast(r.message || (r.has_update ? `发现新版本 v${r.latest}` : '已是最新版本'), 4500);
        if (r.has_update) showDiagBanner({ missing: [] }, r);
        const box = $('#diagResult');
        if (box) box.innerHTML = `<div class="diag-sum">更新检查：${esc(r.message || '')}${r.has_update ? ` <button type="button" class="btn-ghost small" data-upd-url="${esc(r.url || 'https://github.com/lac6082/LAC/releases')}">打开发布页</button>` : ''}</div>`;
      } else toast((r && r.error) || '检查更新失败', 4500);
    });
    const diagResultBox = $('#diagResult');
    if (diagResultBox) diagResultBox.addEventListener('click', async (e) => {
      const fix = e.target.closest('.diag-fix');
      if (fix) {
        fix.disabled = true;
        const old = fix.textContent;
        fix.textContent = '启动中…';
        let r;
        try { r = await api().start_ollama_now(); } catch (err) { r = { ok: false, error: String(err) }; }
        fix.disabled = false;
        fix.textContent = old;
        toast((r && r.ok) ? (r.message || '已启动') : ((r && r.error) || '启动失败'), 4000);
        if (r && r.ok) { await refreshModels(true); runDiagUI(false); }
        return;
      }
      const updBtn = e.target.closest('[data-upd-url]');
      if (updBtn) { try { await api().open_link(updBtn.getAttribute('data-upd-url')); } catch (err) { /* ignore */ } }
    });
    const diagBannerEl = $('#diagBanner');
    if (diagBannerEl) diagBannerEl.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-diag-act]');
      if (!btn) return;
      const act = btn.getAttribute('data-diag-act');
      if (act === 'close') { diagBannerEl.classList.add('hidden'); return; }
      if (act === 'update-link') { try { await api().open_link(btn.getAttribute('data-url') || 'https://github.com/lac6082/LAC/releases'); } catch (err) {} return; }
      if (act === 'start-ollama') {
        btn.disabled = true;
        let r;
        try { r = await api().start_ollama_now(); } catch (err) { r = { ok: false, error: String(err) }; }
        toast((r && r.ok) ? (r.message || 'Ollama 已启动') : ((r && r.error) || '启动失败'), 4000);
        if (r && r.ok) { await refreshModels(true); runStartupChecks(); }
        return;
      }
      if (act === 'open-diag') { openSettings(); setTimeout(() => { const sec = $('#diagSec'); if (sec) sec.scrollIntoView({ block: 'start' }); runDiagUI(false); }, 60); }
    });
    // 输入框下方提示词模板菜单
    const btnPromptLib = $('#btnPromptLib');
    const promptMenuEl = $('#promptMenu');
    if (btnPromptLib && promptMenuEl) {
      btnPromptLib.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = promptMenuEl.classList.contains('hidden');
        if (open) renderPromptMenu();
        promptMenuEl.classList.toggle('hidden', !open);
      });
      promptMenuEl.addEventListener('click', (e) => {
        const item = e.target.closest('.pm-item');
        if (item) {
          const i = Number(item.getAttribute('data-tpl-idx'));
          const list = Array.isArray(S.settings.prompt_templates) ? S.settings.prompt_templates : [];
          const tpl = list[i];
          if (tpl && tpl.content) {
            const txt = String(tpl.content);
            insertTemplateText(txt.endsWith('\n') ? txt : txt + '\n');
          }
          promptMenuEl.classList.add('hidden');
          return;
        }
        if (e.target.closest('[data-pm-manage]')) {
          promptMenuEl.classList.add('hidden');
          openSettings();
          setTimeout(() => { const sec = $('#diagSec'); if (sec) sec.scrollIntoView({ block: 'start' }); }, 60);
        }
      });
      document.addEventListener('mousedown', (e) => {
        if (promptMenuEl.classList.contains('hidden')) return;
        if (promptMenuEl.contains(e.target) || btnPromptLib.contains(e.target)) return;
        promptMenuEl.classList.add('hidden');
      });
    }
    $('#btnCollapse').addEventListener('click', () => {
      setSidebarCollapsed(true, !isNarrowLayout());
    });
    $('#btnMenu').addEventListener('click', () => {
      const next = !appEl.classList.contains('collapsed');
      setSidebarCollapsed(next, !isNarrowLayout());
    });
    if (sideScrimEl) sideScrimEl.addEventListener('click', () => setSidebarCollapsed(true, false));
    $('#btnSettings').addEventListener('click', () => { closeSidebarIfNarrow(); openSettings(); });

    // 顶部「知识库」选择按钮 + 下拉菜单
    if (btnKb) {
      btnKb.addEventListener('click', (e) => {
        e.stopPropagation();
        setKbMenuOpen(!S.kbMenuOpen);
      });
    }
    if (kbMenu) {
      kbMenu.addEventListener('change', async (e) => {
        const cb = e.target.closest('input[data-kb-toggle]');
        if (!cb) return;
        const id = cb.getAttribute('data-kb-toggle');
        const set = new Set(activeKbIds());
        if (cb.checked) set.add(id); else set.delete(id);
        S.settings.active_kb_ids = Array.from(set);
        updateKbBtn();
        await onKbSelectionChanged();
      });
      kbMenu.addEventListener('click', (e) => {
        if (e.target.closest('#btnKbGoSettings') || e.target.closest('#btnKbMenuSettings')) {
          setKbMenuOpen(false);
          openSettings();
        }
      });
    }
    document.addEventListener('mousedown', (e) => {
      if (!S.kbMenuOpen || !kbWrap) return;
      if (!kbWrap.contains(e.target)) setKbMenuOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && S.kbMenuOpen) setKbMenuOpen(false);
    });

    // 设置 -> 知识库与对话记忆
    if (btnPickKbFolder) btnPickKbFolder.addEventListener('click', pickAndAddKb);
    if (kbListEl) {
      kbListEl.addEventListener('click', async (e) => {
        const row = e.target.closest('.kb-row');
        if (!row) return;
        const id = row.getAttribute('data-kb-id');
        if (!id) return;
        if (e.target.closest('.kb-pause')) {
          const btn = e.target.closest('.kb-pause');
          if (btn.disabled) return;
          const kb = localKbs().find(k => k.id === id);
          const willPause = !(kb && kb.paused);
          btn.disabled = true;
          let r;
          try { r = await api().pause_knowledge_base(id, willPause); } catch (err) { r = { ok: false, error: String(err) }; }
          btn.disabled = false;
          if (!r || !r.ok) { toast('操作失败：' + ((r && r.error) || '未知错误')); return; }
          await refreshKbData(); renderKbList(); ensureKbPolling();
          toast(willPause ? '已暂停知识库生成，可随时点「继续」' : '已继续生成知识库索引…');
        } else if (e.target.closest('.kb-cancel')) {
          const btn = e.target.closest('.kb-cancel');
          if (btn.disabled) return;
          btn.disabled = true;
          let r;
          try { r = await api().cancel_knowledge_rebuild(id); } catch (err) { r = { ok: false, error: String(err) }; }
          btn.disabled = false;
          if (!r || !r.ok) { toast('取消失败：' + ((r && r.error) || '未知错误')); return; }
          await refreshKbData(); renderKbList(); ensureKbPolling();
          toast('已取消本次重建，旧索引保留可用');
        } else if (e.target.closest('.kb-rebuild')) {
          const btn = e.target.closest('.kb-rebuild');
          if (btn.disabled) return;
          btn.disabled = true;
          let r;
          try { r = await api().rebuild_knowledge_base(id); } catch (err) { r = { ok: false, error: String(err) }; }
          btn.disabled = false;
          if (!r || !r.ok) { toast('重新生成失败：' + ((r && r.error) || '未知错误')); return; }
          await refreshKbData();
          renderKbList();
          ensureKbPolling();
          toast('已开始重新生成知识库索引…');
        } else if (e.target.closest('.kb-del')) {
          const btn = e.target.closest('.kb-del');
          if (row.dataset.armed !== '1') {
            row.dataset.armed = '1';
            btn.textContent = '确认删除？';
            btn.classList.add('danger');
            setTimeout(() => {
              if (!document.body.contains(row)) return;
              row.dataset.armed = '';
              btn.textContent = '删除';
              btn.classList.remove('danger');
            }, 3000);
            return;
          }
          btn.disabled = true;
          let r;
          try { r = await api().remove_knowledge_base(id); } catch (err) { r = { ok: false, error: String(err) }; }
          if (!r || !r.ok) { btn.disabled = false; toast('删除失败：' + ((r && r.error) || '未知错误')); return; }
          await refreshKbData();
          renderKbList();
          S.ctxLimits = {};
          S.ctxLimitPending = {};
          await clampConversationsToContextLimit(currentModel(), true);
          toast('已删除知识库（原文件夹没有动）');
        }
      });
      kbListEl.addEventListener('change', async (e) => {
        const cb = e.target.closest('.kb-active-cb');
        if (!cb) return;
        const row = cb.closest('.kb-row');
        const id = row && row.getAttribute('data-kb-id');
        if (!id) return;
        const set = new Set(activeKbIds());
        if (cb.checked) set.add(id); else set.delete(id);
        S.settings.active_kb_ids = Array.from(set);
        await onKbSelectionChanged();
      });
    }
    $$('input[name="kbMemoryMode"]').forEach(r => {
      r.addEventListener('change', async () => {
        if (!r.checked) return;
        const v = r.value || 'hybrid';
        const inConv = !!(S.convEditingId && !convModal.classList.contains('hidden'));
        if (!inConv) return;
        updateConvMemModeNote(v);
        // 先在当前弹窗里预览该模式对应的上下文上限；点「保存」才真正写入设置，取消会恢复原模式
        S.settings.memory_mode = v;
        S.ctxLimits = {};
        S.ctxLimitPending = {};
        updateKbBtn();
        const lim = await loadContextLimit(currentModel(), true);
        if (!S.convEditingId || convModal.classList.contains('hidden') || memoryMode() !== v) return;
        renderConvSettingsLimit();
        const curTxt = String(convWindowEl.value || '').trim();
        const n = Number(curTxt);
        if (curTxt !== '' && isFinite(n) && n > lim.max_tokens) convWindowEl.value = String(lim.max_tokens);
        refreshConvWindowStat();
      });
    });

    convListEl.addEventListener('click', (e) => {
      const arch = e.target.closest('[data-arch]');
      if (arch) {
        e.stopPropagation();
        if (S.delArmedId) disarmDelete();
        const id = arch.getAttribute('data-arch');
        const c = S.conversations.find(x => x.id === id);
        if (c) {
          c.archived = !c.archived;
          if (c.archived && S.currentId === id) {
            // 当前对话被归档：仍保持当前界面，但侧栏隐藏它
          }
          scheduleSave();
          renderSidebar();
          if (window.__LAC_ON_ARCHIVE_CHANGED) { try { window.__LAC_ON_ARCHIVE_CHANGED(c); } catch (err) { /* ignore */ } }
          toast(c.archived ? '已归档对话（可在侧栏「归档」里查看和恢复）' : '已取消归档', 2600);
        }
        return;
      }
      const fav = e.target.closest('[data-fav]');
      if (fav) {
        e.stopPropagation();
        if (S.delArmedId) disarmDelete();
        const id = fav.getAttribute('data-fav');
        const c = S.conversations.find(x => x.id === id);
        if (c) {
          c.favorite = !c.favorite;
          scheduleSave();
          renderSidebar();
          toast(c.favorite ? '已收藏对话' : '已取消收藏', 1600);
        }
        return;
      }
      const set = e.target.closest('[data-set]');
      if (set) {
        e.stopPropagation();
        if (S.delArmedId) disarmDelete();
        openConvSettings(set.getAttribute('data-set'));
        return;
      }
      const del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        const id = del.getAttribute('data-del');
        if (S.delArmedId === id) {
          clearTimeout(S.delTimer);
          S.delArmedId = null;
          deleteConversation(id);
        } else {
          armDeleteConversation(id); // 第一下：只进入「确认删除？」状态，不删
        }
        return;
      }
      const item = e.target.closest('.conv-item');
      if (!item) return;
      if (S.delArmedId) { disarmDelete(); return; } // 点了别处 → 取消删除确认
      const id = item.getAttribute('data-id');
      if (id === S.currentId) { closeSidebarIfNarrow(); return; }
      if (S.streaming) { toast('正在生成中，请稍候再切换对话'); return; }
      if (S.editingMsgId) cancelEditMessage();
      if (S.msgSelMode) exitMsgSelMode(false);
      S.currentId = id;
      closeConvFind();
      renderSidebar();
      renderMessages(true);
      restoreDraft(id);
      closeSidebarIfNarrow();
    });

    // 单个对话设置（顶部标题旁的齿轮按钮 + 弹窗）
    $('#btnConvSettings').addEventListener('click', () => {
      const conv = currentConv();
      if (!conv) { toast('当前没有对话，先发一条消息或点「新对话」'); return; }
      openConvSettings(conv.id);
    });
    $('#btnConvClose').addEventListener('click', () => closeConvSettings(true));
    $('#btnConvCancel').addEventListener('click', () => closeConvSettings(true));
    $('#btnConvSave').addEventListener('click', saveConvSettings);
    convModal.addEventListener('mousedown', (e) => { if (e.target === convModal) closeConvSettings(true); });
    // 对话设置里的上下文输入：超过当前模型上限时自动改成上限；留空 = 默认推荐值
    convWindowEl.addEventListener('input', refreshConvWindowStat);
    convWindowEl.addEventListener('change', () => {
      const lim = ctxLimitOf(currentModel());
      const rawTxt = String(convWindowEl.value || '').trim();
      const n = Number(rawTxt);
      if (rawTxt !== '' && isFinite(n) && n > lim.max_tokens) {
        convWindowEl.value = String(lim.max_tokens);
        toast(`超过当前模型上限，已自动调整为 ${lim.max_tokens} tokens`);
      }
      refreshConvWindowStat();
    });
    if (convPresetRow) {
      convPresetRow.addEventListener('click', (e) => {
        const btn = e.target.closest('.preset-btn');
        if (!btn) return;
        convWindowEl.value = btn.getAttribute('data-win') || '';
        convWindowEl.dispatchEvent(new Event('input'));
      });
    }

    // 模型切换：重新计算当前模型的 思考 / 联网 / 工作 能力，不支持的按钮立刻变为灰显「不支持」
    modelSelect.addEventListener('change', () => {
      S.settings.chat_model = modelSelect.value;
      persistSettingsQuietly();
      renderModelMenu();
      const newModelKey = S.settings.chat_model;
      clampConversationsToContextLimit(newModelKey, true).then((lim) => {
        if (!lim || !lim.max_tokens) return;
        // 对话设置弹窗如果正开着，立即刷新为新模型的上限/推荐值
        if (S.convEditingId && !convModal.classList.contains('hidden')) renderConvSettingsLimit();
      });
      updateThinkBtn();
      updateCpuBtn();
      updateWebBtn();
      updateWorkBtn();
      updateImportBtn();
      updateKbBtn(); // 外接 API 模型隐藏顶部「知识库」按钮；本地模型恢复显示
      applyApiModeUi(); // 外接 API 模型隐藏顶部「联网 / 性能」按钮与右侧性能面板
      renderMessages(false); // 刷新回答下方的「正确 / 有误」评价按钮（API 模型隐藏）
      refreshAsrInfo(); // 换了大/小模型 → 语音模型自动匹配切换，后端会重新预热
      if (MON.visible && !isApiModel(newModelKey)) pollMonitor();
    });

    // 自定义模型下拉：点击胶囊开 / 关菜单；每行「详情」按钮展开简介与能力；点行本身切换模型
    if (modelBtn) {
      modelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setModelMenuOpen(modelMenu.classList.contains('hidden'));
      });
    }
    if (modelMenu) {
      modelMenu.addEventListener('click', (e) => {
        const exp = e.target.closest('.mk-expand');
        if (exp) {
          e.stopPropagation();
          const item = exp.closest('.mk-item');
          const name = item && item.getAttribute('data-model');
          if (!name) return;
          const willOpen = !mmExpanded.has(name);
          if (willOpen) mmExpanded.add(name); else mmExpanded.delete(name);
          item.classList.toggle('open', willOpen);
          exp.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
          return;
        }
        const item = e.target.closest('.mk-item');
        if (!item) return;
        // 只点「模型名那一行」或通过辅助功能直接触发整行时切换；点简介正文不切换
        if (!e.target.closest('.mk-row') && e.target !== item) return;
        const name = item.getAttribute('data-model');
        if (!name) return;
        if (modelSelect.value !== name) {
          modelSelect.value = name;
          modelSelect.dispatchEvent(new Event('change'));
        }
        setModelMenuOpen(false);
      });
    }
    document.addEventListener('mousedown', (e) => {
      if (!modelPill || !modelMenu || modelMenu.classList.contains('hidden')) return;
      if (!modelPill.contains(e.target)) setModelMenuOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modelMenu && !modelMenu.classList.contains('hidden')) setModelMenuOpen(false);
    });

    // 深度思考开关
    const btnThink = $('#btnThink');
    if (btnThink) {
      btnThink.addEventListener('click', () => {
        const key = currentModel();
        const caps = modelCaps(key);
        const dn = modelDisplayName(key) || '（未选）';
        if (caps.thinkAuto) {
          toast(`当前模型 ${dn} 来自 API 服务：是否深度思考由模型自身决定（如 deepseek-reasoner 会自动思考），无法用按钮开关`, 4000);
          return;
        }
        if (!caps.thinking) {
          toast(`当前模型 ${dn} 不支持深度思考，无法开启；请换用支持思考的模型（如 qwen3:8b / qwen3:4b / qwen3:14b）`, 3500);
          return;
        }
        S.settings.enable_thinking = !S.settings.enable_thinking;
        persistSettingsQuietly();
        updateThinkBtn();
        toast(S.settings.enable_thinking ? '已开启深度思考：回答前会先推理（较慢）' : '已关闭深度思考：直接作答（更快）');
      });
    }

    // 联网搜索开关
    const btnWeb = $('#btnWeb');
    if (btnWeb) {
      btnWeb.addEventListener('click', () => {
        const key = currentModel();
        const caps = modelCaps(key);
        const dn = modelDisplayName(key) || '（未选）';
        if (!caps.web) {
          toast(`当前模型 ${dn} 不支持联网搜索，无法开启`, 3500);
          return;
        }
        S.settings.web_search = !(S.settings.web_search !== false);
        persistSettingsQuietly();
        updateWebBtn();
        toast(S.settings.web_search ? '已开启联网搜索：回答前会先查最新网页资料（慢几秒）' : '已关闭联网搜索：只用模型自身知识回答（更快）');
      });
    }

    // 纯 CPU 推理开关
    const btnCpu = $('#btnCpu');
    if (btnCpu) {
      btnCpu.addEventListener('click', async () => {
        if (btnCpu.dataset.busy) return;
        btnCpu.dataset.busy = '1';
        const turningOn = !S.settings.cpu_only;
        const prev = !!S.settings.cpu_only;
        S.settings.cpu_only = turningOn;
        updateCpuBtn();
        let res;
        try { res = await api().save_settings(Object.assign({}, S.settings)); } catch (e) { res = { ok: false, error: String(e) }; }
        delete btnCpu.dataset.busy;
        if (!res || !res.ok) {
          S.settings.cpu_only = prev;
          updateCpuBtn();
          toast('切换失败：' + ((res && res.error) || '未知错误'));
          return;
        }
        S.settings = res.settings || S.settings;
        updateCpuBtn();
        updateFootAsr();
        MON.hist = [];
        if (MON.visible && !isApiModel(currentModel())) pollMonitor();
        toast(turningOn
          ? '已开启纯 CPU 推理：模型将载入内存用 CPU 计算，不占用显卡（速度较慢）；正在切换模型'
          : '已关闭纯 CPU 推理：恢复显卡推理；正在切换模型', 3600);
      });
    }

    // 工作模式开关
    const btnWork = $('#btnWork');
    if (btnWork) {
      btnWork.addEventListener('click', () => {
        const key = currentModel();
        const caps = modelCaps(key);
        const dn = modelDisplayName(key) || '（未选）';
        if (!caps.work) {
          toast(`当前模型 ${dn} 不支持工具调用（tools），工作模式无法开启；请换用 qwen3:8b / llama3.1:8b / qwen2.5:7b 等支持 tools 的模型`, 4000);
          return;
        }
        const turningOn = !S.settings.work_mode;
        S.settings.work_mode = turningOn;
        persistSettingsQuietly();
        updateWorkBtn();
        updateImportBtn();
        const dir = S.settings.work_dir || S.defaultWorkDir || '程序所在目录';
        toast(turningOn ? `已开启工作模式：模型可以读写工作文件夹（${dir}），改动前会先征求你确认` : '已关闭工作模式：恢复普通对话');
      });
    }

    // 性能监测面板
    $('#btnMonitor').addEventListener('click', () => setMonitorVisible(!MON.visible));
    $('#btnMonitorClose').addEventListener('click', () => setMonitorVisible(false));
    let layoutRaf = 0;
    window.addEventListener('resize', () => {
      if (layoutRaf) return;
      layoutRaf = requestAnimationFrame(() => {
        layoutRaf = 0;
        applyResponsiveLayout();
        scheduleReflowFix();
        scheduleRailUpdate(true);
        if (MON.visible) drawChart();
      });
    });
    if (window.ResizeObserver && messagesEl) {
      new ResizeObserver(() => {
        scheduleReflowFix();
        scheduleRailUpdate(true);
      }).observe(messagesEl);
    }
    // 右侧对话短杠导航：点击跳到对应消息
    if (msgRailEl) {
      msgRailEl.addEventListener('click', (e) => {
        const tick = e.target.closest('.msg-rail-tick');
        if (!tick) return;
        const idx = Number(tick.getAttribute('data-idx'));
        if (Number.isFinite(idx)) scrollToRailIndex(idx);
      });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopMonitor();
      else if (MON.visible) startMonitor();
    });

    // 输入框
    inputEl.addEventListener('input', () => {
      autoResize(); updateSendBtn();
      if (!S.editingMsgId && S.currentId) saveDraft(S.currentId, inputEl.value);
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        sendMessage();
      }
    });
    btnSend.addEventListener('click', sendMessage);
    btnStop.addEventListener('click', stopGeneration);

    // 导入文件 / 图片按钮
    if (btnImport) btnImport.addEventListener('click', doImportFiles);
    if (attachList) {
      attachList.addEventListener('click', (e) => {
        const x = e.target.closest('.ac-x');
        if (!x) return;
        const idx = Number(x.getAttribute('data-rm'));
        if (isFinite(idx) && idx >= 0 && idx < S.pendingFiles.length) {
          S.pendingFiles.splice(idx, 1);
          renderPendingFiles();
          updateSendBtn();
        }
      });
    }

    // 麦克风按钮：点一下开始，再点一下结束
    micBtn.addEventListener('click', () => {
      if (S.recording) finishRecording();
      else beginRecording('click');
    });

    // 欢迎页推荐
    welcomeEl.addEventListener('click', (e) => {
      const s = e.target.closest('.suggest');
      if (!s || S.streaming) return;
      inputEl.value = s.getAttribute('data-prompt') || '';
      autoResize();
      updateSendBtn();
      sendMessage();
    });

    // 消息区滚动：上滚后不再被流式输出拉回底部
    bindMessageScroll();

    // 思考框：用户手动点开后（或手动折叠后）记住选择，自动折叠不再覆盖
    msgListEl.addEventListener('click', (e) => {
      const sum = e.target.closest('.think-box > summary');
      if (!sum) return;
      const tb = sum.parentElement;
      const msgEl = tb && tb.closest('.msg');
      const conv = currentConv();
      if (!msgEl || !conv) return;
      const m = conv.messages.find(x => x.id === msgEl.id);
      if (!m) return;
      // 浏览器默认动作在 click 之后切换 open，等一拍再读
      setTimeout(() => {
        m.thinkUserToggled = true;
        m.thinkOpen = !!tb.open;
      }, 0);
    });

    // 消息区：复制 / 代码复制 / 重新生成 / 链接 / 批量删除
    msgListEl.addEventListener('click', (e) => {
      // 批量删除模式：点消息任意位置 = 选中 / 取消选中
      if (S.msgSelMode) {
        e.preventDefault();
        const mEl = e.target.closest('.msg');
        if (mEl && mEl.id) toggleMsgSel(mEl.id);
        return;
      }
      // 工作模式的「允许执行 / 拒绝」确认按钮
      const cfBtn = e.target.closest('[data-confirm-act]');
      if (cfBtn) {
        const msgEl = cfBtn.closest('.msg');
        const conv = currentConv();
        const m = conv && msgEl ? conv.messages.find(x => x.id === msgEl.id) : null;
        if (m && m.confirm && m.confirm.status === 'pending') {
          const allow = cfBtn.getAttribute('data-confirm-act') === 'allow';
          m.confirm.status = allow ? 'allowed' : 'denied';
          try { api().agent_confirm(m.confirm.id, allow); } catch (err) { /* ignore */ }
          patchStreamingMsg();
        }
        return;
      }
      const link = e.target.closest('a[data-link]');
      if (link) {
        e.preventDefault();
        try { api().open_link(link.getAttribute('data-link')); } catch (err) { /* ignore */ }
        return;
      }
      const codeCopy = e.target.closest('[data-act="copycode"]');
      if (codeCopy) {
        const pre = codeCopy.closest('.code-block').querySelector('pre code');
        if (pre) {
          copyText(pre.textContent || '');
          codeCopy.textContent = '已复制';
          setTimeout(() => { codeCopy.textContent = '复制'; }, 1200);
        }
        return;
      }
      const codeSave = e.target.closest('[data-act="savecode"]');
      if (codeSave) {
        const block = codeSave.closest('.code-block');
        const pre = block ? block.querySelector('pre code') : null;
        const langEl = block ? block.querySelector('.code-lang') : null;
        const code = pre ? (pre.textContent || '') : '';
        if (!code) return;
        (async () => {
          let r;
          try { r = await api().save_code_file(code, langEl ? langEl.textContent || '' : ''); }
          catch (err) { r = { ok: false, error: String(err) }; }
          if (r && r.ok) {
            codeSave.textContent = '已保存';
            toast('代码已保存到：' + r.path, 3500);
            setTimeout(() => { codeSave.textContent = '保存'; }, 1500);
          } else if (r && r.canceled) {
            // 用户取消另存为
          } else {
            toast('保存失败：' + ((r && r.error) || '未知错误'));
          }
        })();
        return;
      }
      const codeWork = e.target.closest('[data-act="savecodework"]');
      if (codeWork) {
        const block = codeWork.closest('.code-block');
        const pre = block ? block.querySelector('pre code') : null;
        const langEl = block ? block.querySelector('.code-lang') : null;
        const code = pre ? (pre.textContent || '') : '';
        if (!code) return;
        (async () => {
          let r;
          try { r = await api().save_code_to_work(code, langEl ? (langEl.textContent || '') : '', '', false); }
          catch (err) { r = { ok: false, error: String(err) }; }
          if (r && r.ok) {
            codeWork.textContent = '已存工作夹';
            toast('已保存到工作文件夹：' + r.path, 3800);
            setTimeout(() => { codeWork.textContent = '工作夹'; }, 1600);
          } else if (r && r.exists) {
            let ok = false;
            try { ok = window.confirm((r.error || '文件已存在，是否覆盖？') + '\n' + (r.path || '')); } catch (err) { ok = false; }
            if (ok) {
              try { r = await api().save_code_to_work(code, langEl ? (langEl.textContent || '') : '', '', true); } catch (err) { r = { ok: false, error: String(err) }; }
              if (r && r.ok) { toast('已覆盖保存到工作文件夹：' + r.path, 3800); }
              else toast('保存失败：' + ((r && r.error) || '未知错误'));
            }
          } else {
            toast('保存失败：' + ((r && r.error) || '未知错误'));
          }
        })();
        return;
      }
      const fbBtn = e.target.closest('.fb-btn');
      if (fbBtn) {
        const msgEl = fbBtn.closest('.msg');
        const conv = currentConv();
        if (!msgEl || !conv) return;
        const m = conv.messages.find(x => x.id === msgEl.id);
        if (!m || m.role !== 'assistant') return;
        const want = fbBtn.getAttribute('data-act') === 'fb-good' ? 'good' : 'bad';
        m.feedback = (m.feedback === want) ? null : want;
        const row = msgEl.querySelector('.fb-inline');
        if (row) row.outerHTML = feedbackRowHtml(m);
        // 立即保存给后端，确保紧接着的下一问在检索历史对话知识库时已经排除这条错误回答
        clearTimeout(S.saveTimer);
        try { api().save_conversations(S.conversations); } catch (err) { /* ignore */ }
        if (m.feedback === 'bad') toast('已标记有误：这条回答不会进入历史对话知识库，也不会被引用', 3200);
        else if (m.feedback === 'good') toast('已标记为正确');
        else toast('已取消评价');
        return;
      }
      const act = e.target.closest('.act-btn');
      if (!act) return;
      const msgEl = act.closest('.msg');
      const conv = currentConv();
      if (!msgEl || !conv) return;
      const m = conv.messages.find(x => x.id === msgEl.id);
      if (!m) return;
      const a = act.getAttribute('data-act');
      if (a === 'copy' && m.content) {
        copyText(m.content);
        act.textContent = '已复制';
        setTimeout(() => { act.textContent = '复制'; }, 1200);
      } else if (a === 'regen') {
        regenerate(m.role === 'assistant' ? m.id : undefined, false);
      } else if (a === 'retry-short') {
        regenerate(m.id, true);
      } else if (a === 'pick-model') {
        toast('在右上角模型下拉里换一个模型后，再点「重试」');
        try { modelSelect.focus(); modelSelect.click(); } catch (err) { /* ignore */ }
      } else if (a === 'edit') {
        if (m.role === 'user') startEditMessage(m.id);
      } else if (a === 'continue') {
        if (m.role === 'assistant') runContinueOrSummarize('continue', m.id);
      } else if (a === 'summarize') {
        if (m.role === 'assistant') runContinueOrSummarize('summarize', m.id);
      } else if (a === 'compact-here') {
        if (window.__LAC_COMPACT_HERE) { try { window.__LAC_COMPACT_HERE(m.id); } catch (e) { toast('打开压缩窗口失败：' + e); } }
      } else if (a === 'delsel') {
        enterMsgSelMode();
      } else if (a === 'pin') {
        m.pinned = !m.pinned;
        scheduleSave();
        renderMessages(false);
        toast(m.pinned ? '已置顶：长对话压缩时仍会带入模型' : '已取消置顶', 2000);
      } else if (a === 'ver-prev') {
        switchVersion(m, -1);
      } else if (a === 'ver-next') {
        switchVersion(m, 1);
      } else if (a === 'ver-compare') {
        if (S.streaming) return;
        m.compareOpen = !m.compareOpen;
        renderMessages(false);
      }
    });

    // 消息批量删除工具条
    if (msgSelBar) {
      btnMsgSelAll.addEventListener('click', toggleMsgSelAll);
      btnMsgSelCancel.addEventListener('click', () => exitMsgSelMode(true));
      btnMsgSelDelete.addEventListener('click', deleteSelectedMsgs);
    }

    // 键盘
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onWindowBlur);

    // 设置弹窗
    $('#btnSettingsClose').addEventListener('click', closeSettings);
    $('#btnSettingsCancel').addEventListener('click', closeSettings);
    $('#btnSettingsSave').addEventListener('click', () => saveSettings());
    const btnQuitPortable = $('#btnQuitPortable');
    if (btnQuitPortable) btnQuitPortable.addEventListener('click', async () => {
      if (btnQuitPortable.dataset.busy) return;
      btnQuitPortable.dataset.busy = '1';
      const txt = btnQuitPortable.querySelector('span');
      if (txt) txt.textContent = '正在退出…';
      btnQuitPortable.disabled = true;
      try { await api().quit_all(); } catch (e) {}
    });
    if (btnAddTp) btnAddTp.addEventListener('click', () => {
      const emptyEl = $('.tp-empty', tpListEl);
      if (emptyEl) emptyEl.remove();
      addTpRow({});
      if (apiTestResult) { apiTestResult.textContent = ''; apiTestResult.className = 'api-test-result'; }
      const rows = $$('.tp-row', tpListEl);
      const last = rows[rows.length - 1];
      if (last) { const keyEl = last.querySelector('.tp-key'); if (keyEl) keyEl.focus(); }
    });
    if (btnTestApi) btnTestApi.addEventListener('click', testApiConnection);
    settingsModal.addEventListener('mousedown', (e) => {
      if (e.target === settingsModal) closeSettings();
    });
    $('#setTemp').addEventListener('input', () => {
      const v = Number($('#setTemp').value);
      $('#setTempVal').textContent = v.toFixed(2).replace(/0$/, '');
    });
    setAsrModel.addEventListener('change', () => { refreshAsrInfo(); });
    btnDownloadAsr.addEventListener('click', downloadAsr);

    // 设置 -> 导入 GGUF 模型
    if (btnPickGgufFiles) btnPickGgufFiles.addEventListener('click', pickGgufFiles);
    if (btnPickGgufFolder) btnPickGgufFolder.addEventListener('click', pickGgufFolder);
    if (ggufShareLinks) {
      ggufShareLinks.querySelectorAll('.gguf-source-link').forEach(btn => {
        btn.addEventListener('click', () => {
          const url = btn.dataset.url || '';
          if (url) api().open_link(url);
        });
      });
    }
    const btnCopyGgufCmd = $('#btnCopyGgufCmd');
    if (btnCopyGgufCmd) btnCopyGgufCmd.addEventListener('click', () => {
      const cmdEl = $('#ggufResultCmd');
      if (!cmdEl) return;
      copyText(cmdEl.textContent || '');
      btnCopyGgufCmd.textContent = '已复制';
      setTimeout(() => { btnCopyGgufCmd.textContent = '复制命令'; }, 1200);
    });
    bindGgufDragDropUI();
    bindComposerDropUI();
  }

  /* ============================================================
   * 启动
   * ============================================================ */
  async function boot() {
    if (S.booted) return;
    if (!api()) return;
    S.booted = true;

    bindEvents();

    // 恢复 UI 偏好
    const prefs = loadUiPrefs();
    S.sidebarPrefCollapsed = !!prefs.collapsed;
    S.sidebarReady = true;
    setSidebarCollapsed(S.sidebarPrefCollapsed, false);
    applyResponsiveLayout();

    let b;
    try {
      console.log('QwenTalk boot: requesting bootstrap');
      b = await api().get_bootstrap();
      console.log('QwenTalk boot: bootstrap ok, models=' + ((b && b.models) || []).length);
    } catch (e) {
      console.log('QwenTalk boot failed: ' + e);
      toast('初始化失败：' + e, 4000);
      return;
    }

    S.settings = Object.assign({}, DEFAULT_SETTINGS, b.settings || {});
    if (b.display_name) {
      document.title = b.display_name;
      const brandB = document.querySelector('.brand-text b');
      if (brandB) brandB.textContent = b.display_name;
    }
    S.conversations = Array.isArray(b.conversations) ? b.conversations : [];
    S.models = b.models || [];
    S.mics = b.mics || [];
    S.ollamaAlive = !!b.ollama_alive;
    S.dataDir = b.data_dir || '';
    S.defaultWorkDir = b.default_work_dir || '';
    S.asrInfo = b.asr_info || null;
    S.asrWarm = b.asr_warm || null;
    S.portable = !!b.portable;
    S.shareEdition = !!b.share_edition;
    const quitPortableBtn = $('#btnQuitPortable');
    if (quitPortableBtn) quitPortableBtn.classList.toggle('hidden', !S.portable);
    if (ggufStorageNote) ggufStorageNote.classList.toggle('hidden', !S.portable);
    if (ggufShareLinks) ggufShareLinks.classList.toggle('hidden', !S.shareEdition);
    if (ggufImportSec) ggufImportSec.classList.remove('hidden');
    ensureGgufPolling();
    updateCpuBtn();
    updateFootAsr();
    updateWebBtn();
    updateWorkBtn();
    updateKbBtn();
    refreshKbData().then(() => { ensureKbPolling(); });
    updateImportBtn();
    renderPendingFiles();

    // 修复会话数据缺失字段
    for (const c of S.conversations) {
      if (!Array.isArray(c.messages)) c.messages = [];
      if (!c.id) c.id = uid('c');
      if (!c.title) c.title = '新对话';
      if (typeof c.prompt !== 'string') c.prompt = '';
      if (c.context_window === undefined || c.context_window === null || c.context_window === '' || isNaN(Number(c.context_window)) || Number(c.context_window) <= 0) c.context_window = null;
      else c.context_window = Math.floor(Number(c.context_window));
      for (const m of c.messages) {
        if (!m.id) m.id = uid('m');
      }
    }

    applyTheme();

    // 默认模型
    const chats = chatModels();
    if (!S.settings.chat_model || !chats.some(m => modelKey(m) === S.settings.chat_model)) {
      S.settings.chat_model = pickDefaultModel(chats);
      persistSettingsQuietly();
    }
    fillModelSelects();
    if (S.ollamaAlive) setOllamaStatus(true);
    else setOllamaStatus(false, 'Ollama 未连接，请先启动 Ollama');
    // 启动后按当前模型 + 显卡显存计算上下文上限/推荐值，并把超过上限的旧对话自动收敛
    loadContextLimit(S.settings.chat_model).then((lim) => clampConversationsToContextLimit(S.settings.chat_model, false));

    buildAsrSelectOptions();
    buildMicSelectOptions();

    S.currentId = S.conversations.length
      ? S.conversations.slice().sort((a, b2) => (b2.updatedAt || 0) - (a.updatedAt || 0))[0].id
      : null;

    renderSidebar();
    renderMessages(true);
    restoreDraft(S.currentId);
    renderPromptMenu();
    renderAsrCard();
    refreshAsrWarm();
    updateSendBtn();
    autoResize();
    inputEl.focus();

    // 右侧性能监测（默认显示，可收起）
    setMonitorVisible(prefs.monitor !== false, true);

    if (!S.ollamaAlive) {
      // 过一会儿再试一次（用户可能刚启动 Ollama）
      setTimeout(() => { refreshModels(true); }, 4000);
    }
    // 后台启动自检 + 自动检查更新（只提示，不阻塞界面）
    setTimeout(() => { runStartupChecks(); }, 1800);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (window.pywebview && window.pywebview.api) boot();
      else window.addEventListener('pywebviewready', boot);
    });
  } else {
    if (window.pywebview && window.pywebview.api) boot();
    else window.addEventListener('pywebviewready', boot);
  }

  // 供扩展界面脚本 ext.js 调用（2.6 新增功能：技能 / 项目 / 归档 / 话题 / 分支 / 队列 / 压缩 / 设置扩展）
  window.__LAC = {
    S: S,
    api: function () { return api(); },
    esc: esc,
    uid: uid,
    toast: toast,
    copyText: copyText,
    currentConv: currentConv,
    currentModel: currentModel,
    modelDisplayName: modelDisplayName,
    modelKey: modelKey,
    modelCaps: modelCaps,
    isApiModel: isApiModel,
    newConversation: newConversation,
    renderSidebar: renderSidebar,
    renderMessages: renderMessages,
    scheduleSave: scheduleSave,
    selectContextMsgs: selectContextMsgs,
    buildContextRounds: buildContextRounds,
    estimateTokens: estimateTokens,
    applyTheme: applyTheme,
    persistSettingsQuietly: persistSettingsQuietly,
    refreshKbData: refreshKbData,
    renderKbList: renderKbList,
    ensureKbPolling: ensureKbPolling,
    sendMessage: sendMessage,
    renderPendingFiles: renderPendingFiles,
    autoResize: autoResize,
    updateSendBtn: updateSendBtn,
    clearDraft: clearDraft,
    restoreDraft: restoreDraft,
    openConvSettings: openConvSettings,
    closeConvSettings: closeConvSettings,
    openSettings: openSettings,
    closeSettings: closeSettings,
    saveSettings: saveSettings,
    convWindowOf: convWindowOf,
    ctxLimitOf: ctxLimitOf,
    storedWindowOf: storedWindowOf,
    memoryMode: memoryMode,
    loadContextLimit: loadContextLimit,
    updateKbBtn: updateKbBtn,
    closeConvFind: closeConvFind,
    closeSidebarIfNarrow: closeSidebarIfNarrow,
    cancelEditMessage: cancelEditMessage,
    getInputEl: function () { return inputEl; },
    getPendingFiles: function () { return S.pendingFiles || []; },
    setPendingFiles: function (arr) { S.pendingFiles = Array.isArray(arr) ? arr : []; },
    getActiveKbIds: function () { return activeKbIds(); },
  };
})();