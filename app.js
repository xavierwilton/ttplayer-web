/* ==========================================================================
   千千静听 · 经典复刻
   纯原生 JavaScript，零依赖、零构建、零网络请求
   ========================================================================== */
(() => {
  'use strict';

  /* ------------------------------ 常量 ------------------------------ */
  const AUDIO_EXTENSIONS = new Set(['mp3', 'flac', 'wav', 'ogg']);
  const STORAGE_KEY = 'qianqian-tingting.player.v1';
  const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const EQ_FREQ_LABELS = ['31', '62', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'];
  const EQ_MIN = -12;
  const EQ_MAX = 12;
  const EQ_PRESETS = {
    pop: { label: '流行', gains: [-1, 0, 1, 2, 3, 2, 1, 0, 1, 2] },
    rock: { label: '摇滚', gains: [4, 3, 2, 0, -1, -1, 1, 2, 3, 4] },
    vocal: { label: '人声', gains: [-3, -2, -1, 1, 3, 4, 3, 2, 0, -1] },
    acoustic: { label: '原声', gains: [2, 2, 1, 0, 0, 1, 2, 2, 1, 1] }
  };
  const REPEAT_MODES = [
    { id: 'list', label: '列表循环', icon: '#i-repeat' },
    { id: 'one', label: '单曲循环', icon: '#i-repeat-one' },
    { id: 'random', label: '随机播放', icon: '#i-shuffle' }
  ];
  const DURATION_TIMEOUT_MS = 20000;

  /* 文件夹导入：File System Access + IndexedDB 记住授权 */
  const FSA_SUPPORTED = typeof window.showDirectoryPicker === 'function';
  const HANDLE_DB_NAME = 'qianqian-tingting.handles';
  const HANDLE_STORE_NAME = 'folders';
  const HANDLE_KEY = 'music-folder';
  const FOLDER_MAX_DEPTH = 4;
  const FOLDER_MAX_FILES = 5000;
  const REDUCED_MOTION = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------ DOM ------------------------------ */
  const $ = (id) => document.getElementById(id);
  const els = {
    appWindow: $('appWindow'),
    audio: $('audio'),
    nowCard: $('nowCard'),
    disc: $('disc'),
    playStateLabel: $('playStateLabel'),
    nowTitle: $('nowTitle'),
    nowFormat: $('nowFormat'),
    nowMetaText: $('nowMetaText'),
    spectrum: $('spectrum'),
    pickLyricsBtn: $('pickLyricsBtn'),
    lyricInput: $('lyricInput'),
    lyricsBody: $('lyricsBody'),
    lyricsEmpty: $('lyricsEmpty'),
    lyricsEmptyHint: $('lyricsEmptyHint'),
    lyricsList: $('lyricsList'),
    lyricsMeta: $('lyricsMeta'),
    lyricsCounter: $('lyricsCounter'),
    playlistStats: $('playlistStats'),
    searchInput: $('searchInput'),
    clearSearchBtn: $('clearSearchBtn'),
    addFilesBtn: $('addFilesBtn'),
    folderBtn: $('folderBtn'),
    folderBtnText: $('folderBtnText'),
    clearPlaylistBtn: $('clearPlaylistBtn'),
    fileInput: $('fileInput'),
    playlistBody: $('playlistBody'),
    trackList: $('trackList'),
    playlistEmpty: $('playlistEmpty'),
    emptyAddBtn: $('emptyAddBtn'),
    searchEmpty: $('searchEmpty'),
    resetSearchBtn: $('resetSearchBtn'),
    prevBtn: $('prevBtn'),
    playBtn: $('playBtn'),
    nextBtn: $('nextBtn'),
    controlTitle: $('controlTitle'),
    currentTime: $('currentTime'),
    progressSlider: $('progressSlider'),
    totalTime: $('totalTime'),
    modeBtn: $('modeBtn'),
    modeIconUse: $('modeIconUse'),
    modeLabel: $('modeLabel'),
    muteBtn: $('muteBtn'),
    volumeSlider: $('volumeSlider'),
    eqToggleBtn: $('eqToggleBtn'),
    eqPanel: $('eqPanel'),
    eqEnableBtn: $('eqEnableBtn'),
    eqSwitchText: $('eqSwitchText'),
    eqCloseBtn: $('eqCloseBtn'),
    eqCustomTag: $('eqCustomTag'),
    eqResetBtn: $('eqResetBtn'),
    eqBoard: $('eqBoard'),
    toastStack: $('toastStack'),
    dropOverlay: $('dropOverlay')
  };
  const audio = els.audio;

  /* ------------------------------ 状态 ------------------------------ */
  const state = {
    tracks: [],
    currentId: null,
    playing: false,
    pausedByUser: false,
    seeking: false,
    search: '',
    repeatMode: 'list',
    shuffleHistory: [],
    activeLyricEntry: -1,
    volume: 0.8,
    muted: false,
    eq: {
      enabled: true,
      preset: 'pop',
      gains: [...EQ_PRESETS.pop.gains]
    },
    eqPanelOpen: false
  };

  let trackSeq = 0;
  const eqControls = [];
  let audioCtx = null;
  let mediaSource = null;
  let eqFilters = [];
  let analyser = null;
  let analyserData = null;
  let volumeGain = null;

  /* ------------------------------ 小工具 ------------------------------ */
  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function pad2(number) {
    return String(number).padStart(2, '0');
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const total = Math.floor(seconds + 0.000001);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(secs)}` : `${pad2(minutes)}:${pad2(secs)}`;
  }

  function stripExtension(name) {
    return String(name).replace(/\.[^.]+$/, '') || String(name);
  }

  function getExtension(name) {
    const index = String(name).lastIndexOf('.');
    return index > -1 ? String(name).slice(index + 1).toLowerCase() : '';
  }

  function isAudioFile(file) {
    return AUDIO_EXTENSIONS.has(getExtension(file.name));
  }

  function isLrcFile(file) {
    return getExtension(file.name) === 'lrc';
  }

  function setRangeFill(slider, percent) {
    slider.style.setProperty('--fill', `${clamp(percent, 0, 100).toFixed(2)}%`);
  }

  function getMode() {
    return REPEAT_MODES.find((mode) => mode.id === state.repeatMode) || REPEAT_MODES[0];
  }

  function getCurrentTrack() {
    if (!state.currentId) return null;
    return state.tracks.find((track) => track.id === state.currentId) || null;
  }

  function getCurrentIndex() {
    if (!state.currentId) return -1;
    return state.tracks.findIndex((track) => track.id === state.currentId);
  }

  function getVisibleTracks() {
    const keyword = state.search.trim().toLowerCase();
    if (!keyword) return state.tracks.slice();
    return state.tracks.filter((track) => track.name.toLowerCase().includes(keyword));
  }

  /* ------------------------------ 轻提示 ------------------------------ */
  let lastToast = { message: '', time: 0 };

  function toast(message, type = 'info', duration = 2800) {
    const now = performance.now();
    if (message === lastToast.message && now - lastToast.time < 600) return;
    lastToast = { message, time: now };

    while (els.toastStack.children.length >= 3) {
      els.toastStack.firstElementChild.remove();
    }

    const iconId = type === 'success' ? 'i-check' : type === 'error' ? 'i-alert' : 'i-info';
    const item = document.createElement('div');
    item.className = `toast is-${type}`;
    item.innerHTML = `<span class="toast-icon" aria-hidden="true"><svg class="icon"><use href="#${iconId}"></use></svg></span><span class="toast-message"></span>`;
    item.querySelector('.toast-message').textContent = message;
    els.toastStack.appendChild(item);

    let dismissed = false;
    const dismiss = () => {
      if (dismissed || !item.isConnected) return;
      dismissed = true;
      item.classList.add('is-leaving');
      let removed = false;
      const remove = () => {
        if (removed) return;
        removed = true;
        item.remove();
      };
      item.addEventListener('animationend', remove, { once: true });
      window.setTimeout(remove, 320);
    };
    window.setTimeout(dismiss, duration);
  }

  /* ------------------------------ 本地设置持久化 ------------------------------ */
  function loadSettings() {
    let saved = null;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (error) {
      saved = null;
    }
    if (!saved || typeof saved !== 'object') return;

    if (Number.isFinite(saved.volume)) state.volume = clamp(saved.volume, 0, 1);
    if (typeof saved.muted === 'boolean') state.muted = saved.muted;
    if (REPEAT_MODES.some((mode) => mode.id === saved.repeatMode)) {
      state.repeatMode = saved.repeatMode;
    }

    const savedEq = saved.eq;
    if (!savedEq || typeof savedEq !== 'object') return;

    state.eq.enabled = savedEq.enabled !== false;
    const presetIsKnown = Object.prototype.hasOwnProperty.call(EQ_PRESETS, savedEq.preset);
    let preset = presetIsKnown ? savedEq.preset : 'custom';
    let gains = Array.isArray(savedEq.gains) && savedEq.gains.length === EQ_FREQUENCIES.length
      ? savedEq.gains.map((value) => clamp(Math.round(Number(value) || 0), EQ_MIN, EQ_MAX))
      : null;

    if (!gains) {
      gains = presetIsKnown ? [...EQ_PRESETS[preset].gains] : new Array(EQ_FREQUENCIES.length).fill(0);
    } else if (presetIsKnown) {
      const presetGains = EQ_PRESETS[preset].gains;
      if (gains.some((value, index) => value !== presetGains[index])) preset = 'custom';
    }

    state.eq.preset = preset;
    state.eq.gains = gains;
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        volume: state.volume,
        muted: state.muted,
        repeatMode: state.repeatMode,
        eq: {
          enabled: state.eq.enabled,
          preset: state.eq.preset,
          gains: state.eq.gains
        }
      }));
    } catch (error) {
      /* 隐私模式或禁用 localStorage 时静默忽略，不影响播放 */
    }
  }

  /* ------------------------------ 音量与 Web Audio ------------------------------ */
  function effectiveVolume() {
    return state.muted ? 0 : state.volume;
  }

  function applyVolume() {
    const value = effectiveVolume();
    if (audioCtx && volumeGain) {
      volumeGain.gain.value = value;
      audio.volume = 1;
    } else {
      audio.volume = clamp(value, 0, 1);
    }

    const percent = Math.round(state.volume * 100);
    els.volumeSlider.value = String(percent);
    setRangeFill(els.volumeSlider, percent);
    const group = els.muteBtn.closest('.volume-group');
    if (group) group.classList.toggle('is-muted', state.muted);
    els.muteBtn.setAttribute('aria-label', state.muted ? '取消静音' : '静音');
    els.muteBtn.title = state.muted ? '取消静音' : '静音';
  }

  function initAudioGraph() {
    if (audioCtx) return true;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;

    try {
      const ctx = new AudioContextClass();
      const source = ctx.createMediaElementSource(audio);
      let node = source;

      const filters = EQ_FREQUENCIES.map((frequency, index) => {
        const filter = ctx.createBiquadFilter();
        if (index === 0) {
          filter.type = 'lowshelf';
        } else if (index === EQ_FREQUENCIES.length - 1) {
          filter.type = 'highshelf';
        } else {
          filter.type = 'peaking';
          filter.Q.value = 1.1;
        }
        filter.frequency.value = frequency;
        filter.gain.value = 0;
        node.connect(filter);
        node = filter;
        return filter;
      });

      const nextAnalyser = ctx.createAnalyser();
      nextAnalyser.fftSize = 512;
      nextAnalyser.smoothingTimeConstant = 0.82;
      nextAnalyser.minDecibels = -88;
      nextAnalyser.maxDecibels = -18;

      const nextGain = ctx.createGain();
      node.connect(nextAnalyser);
      nextAnalyser.connect(nextGain);
      nextGain.connect(ctx.destination);

      audioCtx = ctx;
      mediaSource = source;
      eqFilters = filters;
      analyser = nextAnalyser;
      volumeGain = nextGain;
      analyserData = new Uint8Array(nextAnalyser.frequencyBinCount);

      applyEqToFilters();
      applyVolume();
      return true;
    } catch (error) {
      return false;
    }
  }

  function resumeAudioContext() {
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function applyEqToFilters() {
    if (!eqFilters.length) return;
    eqFilters.forEach((filter, index) => {
      filter.gain.value = state.eq.enabled ? state.eq.gains[index] : 0;
    });
  }

  /* ------------------------------ 均衡器 UI ------------------------------ */
  function formatDb(value) {
    return value > 0 ? `+${value}` : String(value);
  }

  function buildEqBoard() {
    const fragment = document.createDocumentFragment();

    EQ_FREQUENCIES.forEach((frequency, index) => {
      const band = document.createElement('div');
      band.className = 'eq-band';

      const valueEl = document.createElement('span');
      valueEl.className = 'eq-value';
      valueEl.textContent = '0';

      const wrap = document.createElement('div');
      wrap.className = 'eq-slider-wrap';

      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'range-slider eq-slider';
      input.min = String(EQ_MIN);
      input.max = String(EQ_MAX);
      input.step = '1';
      input.value = '0';
      input.dataset.band = String(index);
      input.setAttribute('aria-label', `${frequency >= 1000 ? `${frequency / 1000} kHz` : `${frequency} Hz`} 频段增益`);
      input.title = '双击归零';

      const freqEl = document.createElement('span');
      freqEl.className = 'eq-freq';
      freqEl.textContent = EQ_FREQ_LABELS[index];

      wrap.appendChild(input);
      band.append(valueEl, wrap, freqEl);
      fragment.appendChild(band);
      eqControls.push({ band, valueEl, input });
    });

    els.eqBoard.replaceChildren(fragment);
  }

  function syncEqUI() {
    const enabled = state.eq.enabled;

    eqControls.forEach((control, index) => {
      const gain = state.eq.gains[index];
      control.input.value = String(gain);
      control.input.disabled = !enabled;
      control.valueEl.textContent = formatDb(gain);
      control.band.classList.toggle('is-boost', gain > 0);
      control.band.classList.toggle('is-cut', gain < 0);
      setRangeFill(control.input, ((gain - EQ_MIN) / (EQ_MAX - EQ_MIN)) * 100);
    });

    els.eqBoard.classList.toggle('is-bypassed', !enabled);
    els.eqBoard.setAttribute('aria-disabled', String(!enabled));

    document.querySelectorAll('.preset-btn').forEach((button) => {
      const presetId = button.dataset.preset;
      button.classList.toggle('is-active', state.eq.preset === presetId);
      button.setAttribute('aria-pressed', String(state.eq.preset === presetId));
      button.disabled = !enabled;
    });
    els.eqCustomTag.hidden = !(enabled && state.eq.preset === 'custom');

    els.eqEnableBtn.setAttribute('aria-checked', String(enabled));
    els.eqSwitchText.textContent = enabled ? '已开启' : '已关闭';
    els.eqToggleBtn.classList.toggle('is-active', enabled);
    els.eqResetBtn.disabled = !enabled;
  }

  function setEqEnabled(enabled, options = {}) {
    state.eq.enabled = Boolean(enabled);
    applyEqToFilters();
    syncEqUI();
    if (!options.silent) {
      toast(state.eq.enabled ? '均衡器已开启' : '均衡器已关闭（直通）', 'info', 1800);
    }
    if (!options.fromLoad) saveSettings();
  }

  function applyEqPreset(presetId) {
    const preset = EQ_PRESETS[presetId];
    if (!preset) return;
    state.eq.gains = [...preset.gains];
    state.eq.preset = presetId;
    if (!state.eq.enabled) state.eq.enabled = true;
    applyEqToFilters();
    syncEqUI();
    saveSettings();
    toast(`均衡器预设：${preset.label}`, 'info', 1600);
  }

  function updateEqGain(index, rawValue) {
    const value = clamp(Math.round(Number(rawValue) || 0), EQ_MIN, EQ_MAX);
    state.eq.gains[index] = value;
    state.eq.preset = 'custom';
    applyEqToFilters();
    syncEqUI();
    saveSettings();
  }

  function resetEq() {
    state.eq.gains = new Array(EQ_FREQUENCIES.length).fill(0);
    state.eq.preset = 'custom';
    applyEqToFilters();
    syncEqUI();
    saveSettings();
    toast('均衡器已重置为平直', 'info', 1600);
  }

  function syncEqPanel() {
    const open = state.eqPanelOpen;
    els.eqPanel.classList.toggle('is-open', open);
    els.eqPanel.setAttribute('aria-hidden', String(!open));
    els.eqPanel.inert = !open;
    if (open) els.eqPanel.removeAttribute('inert');
    else els.eqPanel.setAttribute('inert', '');
    els.eqToggleBtn.setAttribute('aria-expanded', String(open));
  }

  function setEqPanelOpen(open, options = {}) {
    const next = Boolean(open);
    const wasOpen = state.eqPanelOpen;
    state.eqPanelOpen = next;
    syncEqPanel();
    if (next) {
      els.eqToggleBtn.setAttribute('aria-expanded', 'true');
    } else if (wasOpen && options.returnFocus) {
      els.eqToggleBtn.focus({ preventScroll: true });
    }
  }

  function ellipsize(text, max = 26) {
    const value = String(text);
    return value.length > max ? `${value.slice(0, max - 1)}…` : value;
  }

  /* ------------------------------ LRC 歌词 ------------------------------ */
  function decodeLyricBuffer(buffer) {
    const bytes = new Uint8Array(buffer);

    if (bytes.length >= 2) {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        try {
          return new TextDecoder('utf-16le').decode(buffer).replace(/^\uFEFF/, '');
        } catch (error) { /* 继续尝试 UTF-8 */ }
      }
      if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        try {
          return new TextDecoder('utf-16be').decode(buffer).replace(/^\uFEFF/, '');
        } catch (error) { /* 继续尝试 UTF-8 */ }
      }
    }

    let text = '';
    try {
      text = new TextDecoder('utf-8').decode(buffer);
    } catch (error) {
      text = '';
    }
    text = text.replace(/^\uFEFF/, '');

    // 许多中文 LRC 仍是 GBK/GB18030 编码：UTF-8 解码出现替换符时回退
    if (text.includes('\uFFFD')) {
      try {
        const fallback = new TextDecoder('gb18030').decode(buffer).replace(/^\uFEFF/, '');
        const badCount = (value) => (value.match(/\uFFFD/g) || []).length;
        if (fallback && badCount(fallback) < badCount(text)) return fallback;
      } catch (error) { /* 浏览器不支持 gb18030 时保持原结果 */ }
    }

    return text;
  }

  function parseLrc(text) {
    const source = String(text || '').replace(/^\uFEFF/, '');
    const rawLines = source.split(/\r\n|\n|\r/);
    const meta = {};
    let offsetMs = 0;
    const rows = [];

    const timeRegex = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
    const metaRegex = /^\[(ti|ar|al|by|offset|re|ve|length|au|tool):([\s\S]*)\]\s*$/i;
    const wordTimeRegex = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;

    rawLines.forEach((rawLine) => {
      const line = rawLine.trim();
      if (!line) return;

      const metaMatch = line.match(metaRegex);
      if (metaMatch) {
        const key = metaMatch[1].toLowerCase();
        const value = metaMatch[2].trim();
        if (key === 'offset') {
          const parsed = Number.parseInt(value, 10);
          if (Number.isFinite(parsed)) offsetMs = parsed;
        } else {
          meta[key] = value;
        }
        return;
      }

      timeRegex.lastIndex = 0;
      const times = [];
      let match = timeRegex.exec(line);
      while (match !== null) {
        const minutes = Number.parseInt(match[1], 10);
        const seconds = Number.parseInt(match[2], 10);
        const fraction = match[3] || '';
        let millis = 0;
        if (fraction.length === 1) millis = Number.parseInt(fraction, 10) * 100;
        else if (fraction.length === 2) millis = Number.parseInt(fraction, 10) * 10;
        else if (fraction.length === 3) millis = Number.parseInt(fraction, 10);

        if (Number.isFinite(minutes) && Number.isFinite(seconds) && seconds <= 59) {
          times.push(minutes * 60 + seconds + millis / 1000);
        }
        match = timeRegex.exec(line);
      }

      if (!times.length) return;

      const content = line
        .replace(wordTimeRegex, '')
        .replace(timeRegex, '')
        .trim();

      times.forEach((time) => {
        rows.push({ time, text: content, order: rows.length });
      });
    });

    if (!rows.length) {
      return { ok: false, error: '未找到形如 [00:12.34] 的有效时间标签' };
    }

    rows.forEach((row) => {
      // LRC 标准：offset 为正表示歌词整体提前，因此这里减去偏移量
      row.time = Math.max(0, Math.round((row.time - offsetMs / 1000) * 1000) / 1000);
    });
    rows.sort((a, b) => a.time - b.time || a.order - b.order);

    const entries = [];
    rows.forEach((row) => {
      const last = entries[entries.length - 1];
      if (last && Math.abs(last.time - row.time) < 0.006) {
        // 同一时间戳的多行（如原文 + 翻译）合并为一组，一起高亮
        if (last.lines[last.lines.length - 1] !== row.text) last.lines.push(row.text);
      } else {
        entries.push({ time: row.time, lines: [row.text] });
      }
    });

    return {
      ok: true,
      lyrics: {
        entries,
        meta,
        offsetMs,
        fileName: ''
      }
    };
  }

  async function readLyricsFile(file) {
    if (!file) return { ok: false, error: '未选择文件' };
    if (file.size === 0) return { ok: false, error: '歌词文件是空的' };

    let buffer = null;
    try {
      buffer = await file.arrayBuffer();
    } catch (error) {
      try {
        buffer = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error || new Error('read failed'));
          reader.readAsArrayBuffer(file);
        });
      } catch (readError) {
        return { ok: false, error: '无法读取该歌词文件' };
      }
    }

    const text = decodeLyricBuffer(buffer);
    if (!text.trim()) return { ok: false, error: '歌词文件是空的' };

    const parsed = parseLrc(text);
    if (!parsed.ok) return parsed;
    parsed.lyrics.fileName = file.name;
    return parsed;
  }

  async function applyLyricsFile(file, options = {}) {
    const announce = options.announce !== false;
    const track = options.track || getCurrentTrack();
    if (!track) {
      if (announce) toast('请先添加并选中一首歌曲，再加载歌词', 'error');
      return { ok: false, error: 'no-track' };
    }

    const result = await readLyricsFile(file);
    if (!result.ok) {
      if (announce) toast(`歌词加载失败：${result.error}`, 'error', 3400);
      return result;
    }

    result.lyrics.fileName = file.name;
    track.lyrics = result.lyrics;

    if (state.currentId === track.id) {
      renderLyrics();
      renderPlaylist();
      syncNowCard();
    } else {
      renderPlaylist();
    }

    if (announce) {
      toast(`已为「${ellipsize(stripExtension(track.name))}」加载歌词`, 'success');
    }
    return result;
  }

  function findTrackByLyricsName(fileName) {
    const base = stripExtension(fileName).toLowerCase();
    if (!base) return null;
    return state.tracks.find(
      (track) => stripExtension(track.name).toLowerCase() === base,
    ) || null;
  }

  async function applyLyricsByFileName(lrcFiles) {
    const matched = [];
    const unmatched = [];

    lrcFiles.forEach((file) => {
      const target = findTrackByLyricsName(file.name);
      if (target) matched.push({ file, target });
      else unmatched.push(file);
    });

    for (const item of matched) {
      await applyLyricsFile(item.file, { track: item.target, announce: false });
    }

    if (matched.length === 1) {
      toast(`已为「${ellipsize(stripExtension(matched[0].target.name))}」匹配歌词`, 'success');
    } else if (matched.length > 1) {
      toast(`已为 ${matched.length} 首歌按同名匹配歌词`, 'success');
    }

    if (unmatched.length === 1) {
      await applyLyricsFile(unmatched[0]);
    } else if (unmatched.length > 1) {
      toast(`${unmatched.length} 份歌词没有同名歌曲，已跳过`, 'info', 3000);
    }
  }

  function renderLyrics() {
    const track = getCurrentTrack();
    const lyrics = track && track.lyrics;
    state.activeLyricEntry = -1;

    els.lyricsList.replaceChildren();
    els.lyricsMeta.textContent = '';
    els.lyricsMeta.title = '';
    els.lyricsCounter.textContent = '';

    if (!lyrics || !lyrics.entries.length) {
      els.lyricsList.hidden = true;
      els.lyricsEmpty.hidden = false;
      els.lyricsEmptyHint.textContent = track
        ? '把 .lrc 文件拖到窗口，或点击「加载歌词」'
        : '添加歌曲后，可为当前歌曲加载 LRC 歌词';
      return;
    }

    els.lyricsEmpty.hidden = true;
    els.lyricsList.hidden = false;

    const meta = lyrics.meta || {};
    const metaParts = [];
    if (meta.ti) metaParts.push(meta.ti);
    if (meta.ar) metaParts.push(meta.ar);
    const metaText = metaParts.join(' · ') || stripExtension(lyrics.fileName || '');
    els.lyricsMeta.textContent = metaText;
    els.lyricsMeta.title = metaText;

    const fragment = document.createDocumentFragment();
    lyrics.entries.forEach((entry, entryIndex) => {
      entry.lines.forEach((lineText) => {
        const line = document.createElement('button');
        line.type = 'button';
        line.className = 'lyric-line';
        line.dataset.entry = String(entryIndex);
        line.dataset.time = String(entry.time);
        line.title = `点击跳转到 ${formatTime(entry.time)}`;
        if (lineText) {
          line.textContent = lineText;
        } else {
          line.classList.add('is-instrumental');
          line.textContent = '♪';
          line.setAttribute('aria-label', `间奏，点击跳转到 ${formatTime(entry.time)}`);
        }
        fragment.appendChild(line);
      });
    });

    els.lyricsList.appendChild(fragment);
    els.lyricsList.scrollTop = 0;
    updateLyrics(Number.isFinite(audio.currentTime) ? audio.currentTime : 0, {
      force: true,
      instant: true
    });
  }

  function findLyricEntry(entries, time) {
    let low = 0;
    let high = entries.length - 1;
    let found = -1;
    const threshold = time + 0.05;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (entries[middle].time <= threshold) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return found;
  }

  function updateLyrics(time, options = {}) {
    const track = getCurrentTrack();
    if (!track || !track.lyrics || els.lyricsList.hidden) return;

    const entries = track.lyrics.entries;
    const index = findLyricEntry(entries, Number.isFinite(time) ? time : 0);
    const changed = index !== state.activeLyricEntry;
    if (!changed && !options.force) return;
    state.activeLyricEntry = index;

    const lineNodes = els.lyricsList.children;
    let firstActive = null;
    let lastActive = null;

    for (let i = 0; i < lineNodes.length; i += 1) {
      const line = lineNodes[i];
      const entryIndex = Number(line.dataset.entry);
      const isActive = entryIndex === index;
      line.classList.toggle('is-active', isActive);
      line.classList.toggle('is-past', index >= 0 && entryIndex < index);
      if (isActive) {
        line.setAttribute('aria-current', 'true');
        if (!firstActive) firstActive = line;
        lastActive = line;
      } else {
        line.removeAttribute('aria-current');
      }
    }

    els.lyricsCounter.textContent = `${index >= 0 ? index + 1 : 0} / ${entries.length}`;

    if (!changed && !options.force) return;

    const container = els.lyricsList;
    if (!firstActive) {
      if (container.scrollTop !== 0) {
        if (options.instant || REDUCED_MOTION) container.scrollTop = 0;
        else container.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    const top = firstActive.offsetTop;
    const bottom = lastActive.offsetTop + lastActive.offsetHeight;
    const target = Math.max(0, (top + bottom) / 2 - container.clientHeight / 2);
    if (Math.abs(container.scrollTop - target) > 1) {
      if (options.instant || REDUCED_MOTION) container.scrollTop = target;
      else container.scrollTo({ top: target, behavior: 'smooth' });
    }
  }

  function seekTo(seconds) {
    const track = getCurrentTrack();
    if (!track) return;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) {
      toast('音频尚未就绪，请稍候再试', 'info', 1600);
      return;
    }
    const target = clamp(seconds, 0, Math.max(0, audio.duration - 0.05));
    try {
      audio.currentTime = target;
    } catch (error) {
      return;
    }
    updateLyrics(target, { instant: true, force: true });
    updateProgressUI();
  }

  /* ------------------------------ 正在播放 / 进度 ------------------------------ */
  function syncNowCard() {
    const track = getCurrentTrack();
    const hasTrack = Boolean(track);

    els.nowCard.classList.toggle('is-empty', !hasTrack);
    els.nowCard.classList.toggle('is-playing', hasTrack && state.playing);
    els.nowCard.classList.toggle('is-paused', hasTrack && !state.playing);
    els.disc.classList.toggle('is-playing', hasTrack && state.playing);
    els.playBtn.classList.toggle('is-playing', hasTrack && state.playing);

    const playLabel = state.playing ? '暂停（空格）' : '播放（空格）';
    els.playBtn.setAttribute('aria-label', playLabel);
    els.playBtn.title = playLabel;

    if (hasTrack) {
      const title = stripExtension(track.name);
      els.playStateLabel.textContent = state.playing
        ? '正在播放'
        : (state.pausedByUser ? '已暂停' : '准备就绪');
      els.nowTitle.textContent = title;
      els.nowTitle.title = track.name;
      els.nowFormat.hidden = false;
      els.nowFormat.textContent = (track.ext || 'audio').toUpperCase();

      if (track.error) {
        els.nowMetaText.textContent = '无法播放 · 请检查文件格式';
      } else if (track.durationState === 'ready' && Number.isFinite(track.duration)) {
        els.nowMetaText.textContent = `${formatTime(track.duration)} · 本地文件`;
      } else if (track.durationState === 'error') {
        els.nowMetaText.textContent = '时长未知 · 本地文件';
      } else {
        els.nowMetaText.textContent = '正在读取时长…';
      }

      els.controlTitle.textContent = track.name;
      els.controlTitle.title = track.name;
      els.controlTitle.classList.remove('is-empty');
      document.title = `${state.playing ? '▶ ' : ''}${title} · 千千静听`;
    } else {
      els.playStateLabel.textContent = '等待播放';
      els.nowTitle.textContent = '未在播放';
      els.nowTitle.title = '未在播放';
      els.nowFormat.hidden = true;
      els.nowFormat.textContent = '';
      els.nowMetaText.textContent = '添加音乐后开始聆听';
      els.controlTitle.textContent = '未在播放';
      els.controlTitle.title = '';
      els.controlTitle.classList.add('is-empty');
      document.title = '千千静听 · 经典复刻';
    }
  }

  function syncPlaybackUI() {
    syncNowCard();
    renderPlaylist();
  }

  function updateProgressUI() {
    if (state.seeking) return;
    const track = getCurrentTrack();
    const mediaReady = Boolean(track)
      && Number.isFinite(audio.duration)
      && audio.duration > 0
      && audio.readyState >= 1;

    let duration = 0;
    if (mediaReady) duration = audio.duration;
    else if (track && track.durationState === 'ready' && Number.isFinite(track.duration)) duration = track.duration;

    const current = mediaReady ? clamp(audio.currentTime || 0, 0, audio.duration) : 0;
    const value = mediaReady ? Math.round((current / audio.duration) * 1000) : 0;

    els.progressSlider.disabled = !mediaReady;
    els.progressSlider.value = String(value);
    setRangeFill(els.progressSlider, value / 10);
    els.currentTime.textContent = formatTime(current);
    els.totalTime.textContent = formatTime(duration);
  }

  /* ------------------------------ 播放列表渲染 ------------------------------ */
  function fillDurationElement(element, track) {
    element.classList.remove('is-loading', 'is-error');
    if (track.durationState === 'ready' && Number.isFinite(track.duration)) {
      element.textContent = formatTime(track.duration);
    } else if (track.durationState === 'loading') {
      element.textContent = '读取中';
      element.classList.add('is-loading');
    } else {
      element.textContent = '--:--';
      element.classList.add('is-error');
    }
  }

  function updateStats() {
    const total = state.tracks.length;
    const visibleCount = getVisibleTracks().length;
    const keyword = state.search.trim();

    if (!total) {
      els.playlistStats.textContent = '0 首';
    } else if (keyword) {
      els.playlistStats.textContent = `显示 ${visibleCount} / ${total} 首`;
    } else {
      let totalDuration = 0;
      let readyCount = 0;
      state.tracks.forEach((track) => {
        if (track.durationState === 'ready' && Number.isFinite(track.duration)) {
          totalDuration += track.duration;
          readyCount += 1;
        }
      });
      els.playlistStats.textContent = readyCount
        ? `${total} 首 · ${formatTime(totalDuration)}`
        : `${total} 首`;
    }

    els.clearPlaylistBtn.disabled = total === 0;
    els.clearSearchBtn.hidden = state.search.length === 0;
  }

  function makeRowButton(action, iconId, label, disabled, title) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'row-btn';
    button.dataset.action = action;
    button.disabled = Boolean(disabled);
    button.setAttribute('aria-label', label);
    button.title = title;
    button.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#${iconId}"></use></svg>`;
    return button;
  }

  function createTrackRow(track, visibleIndex, isFirst, isLast) {
    const isCurrent = track.id === state.currentId;
    const item = document.createElement('li');
    item.className = 'track-item'
      + (isCurrent ? ' is-current' : '')
      + (track.error ? ' has-error' : '');
    item.dataset.trackId = track.id;
    item.setAttribute('role', 'listitem');
    if (isCurrent) item.setAttribute('aria-current', 'true');

    const indexEl = document.createElement('span');
    indexEl.className = 'track-index';
    indexEl.setAttribute('aria-hidden', 'true');
    if (isCurrent && state.playing) {
      indexEl.innerHTML = '<span class="mini-eq"><i></i><i></i><i></i></span>';
    } else if (isCurrent) {
      indexEl.innerHTML = '<svg class="icon"><use href="#i-play"></use></svg>';
    } else {
      indexEl.textContent = visibleIndex < 99 ? pad2(visibleIndex + 1) : String(visibleIndex + 1);
    }

    const nameButton = document.createElement('button');
    nameButton.type = 'button';
    nameButton.className = 'track-name-btn';
    nameButton.dataset.action = 'play';
    nameButton.title = isCurrent
      ? `当前：${track.name}（点击继续播放）`
      : `播放：${track.name}`;

    const nameText = document.createElement('span');
    nameText.className = 'track-name-text';
    nameText.textContent = track.name;
    nameButton.appendChild(nameText);

    if (track.lyrics) {
      const lyricChip = document.createElement('span');
      lyricChip.className = 'track-chip chip-lyric';
      lyricChip.textContent = '词';
      lyricChip.title = `已加载歌词：${track.lyrics.fileName || 'LRC'}`;
      nameButton.appendChild(lyricChip);
    }

    if (track.error) {
      const errorChip = document.createElement('span');
      errorChip.className = 'track-chip chip-error';
      errorChip.textContent = '无法播放';
      errorChip.title = '该文件无法播放，可能格式不受支持或文件已损坏';
      nameButton.appendChild(errorChip);
    }

    const timeEl = document.createElement('span');
    timeEl.className = 'track-time';
    fillDurationElement(timeEl, track);

    const actions = document.createElement('div');
    actions.className = 'track-actions';
    actions.append(
      makeRowButton(
        'up',
        'i-chevron-up',
        `上移：${track.name}`,
        isFirst,
        isFirst ? '已在当前列表最前' : '上移'
      ),
      makeRowButton(
        'down',
        'i-chevron-down',
        `下移：${track.name}`,
        isLast,
        isLast ? '已在当前列表最后' : '下移'
      ),
      makeRowButton('remove', 'i-trash', `删除：${track.name}`, false, '从列表移除')
    );

    item.append(indexEl, nameButton, timeEl, actions);
    return item;
  }

  function renderPlaylist(options = {}) {
    const { scrollCurrent = false, resetScroll = false } = options;
    const body = els.playlistBody;
    const previousScroll = body.scrollTop;
    const visible = getVisibleTracks();
    const hasTracks = state.tracks.length > 0;

    els.playlistEmpty.hidden = hasTracks;
    els.searchEmpty.hidden = !hasTracks || visible.length > 0;
    els.trackList.hidden = visible.length === 0;

    const fragment = document.createDocumentFragment();
    visible.forEach((track, index) => {
      fragment.appendChild(createTrackRow(track, index, index === 0, index === visible.length - 1));
    });
    els.trackList.replaceChildren(fragment);
    updateStats();

    if (!hasTracks || visible.length === 0) {
      body.scrollTop = 0;
      return;
    }
    if (resetScroll) {
      body.scrollTop = 0;
      return;
    }

    body.scrollTop = previousScroll;

    if (scrollCurrent && state.currentId) {
      const row = els.trackList.querySelector(`.track-item[data-track-id="${state.currentId}"]`);
      if (row) {
        const top = row.offsetTop;
        const bottom = top + row.offsetHeight;
        if (top < body.scrollTop) {
          body.scrollTop = Math.max(0, top - 6);
        } else if (bottom > body.scrollTop + body.clientHeight) {
          body.scrollTop = bottom - body.clientHeight + 6;
        }
      }
    }
  }

  /* ------------------------------ 添加 / 元数据 ------------------------------ */
  function createTrack(file) {
    trackSeq += 1;
    return {
      id: `t${trackSeq}-${Date.now().toString(36)}`,
      name: file.name,
      size: file.size,
      ext: getExtension(file.name),
      url: URL.createObjectURL(file),
      duration: NaN,
      durationState: 'loading',
      error: false,
      lyrics: null
    };
  }

  function onTrackDurationSettled(track) {
    if (!state.tracks.includes(track)) return;
    const row = els.trackList.querySelector(`.track-item[data-track-id="${track.id}"]`);
    if (row) {
      const timeEl = row.querySelector('.track-time');
      if (timeEl) fillDurationElement(timeEl, track);
    }
    updateStats();
    if (track.id === state.currentId) {
      syncNowCard();
      updateProgressUI();
    }
  }

  function probeTrackDuration(track) {
    const probe = new Audio();
    probe.preload = 'metadata';
    let settled = false;
    let timer = 0;

    const cleanup = () => {
      window.clearTimeout(timer);
      probe.onloadedmetadata = null;
      probe.onerror = null;
      try {
        probe.removeAttribute('src');
        probe.load();
      } catch (error) { /* 忽略探测器的清理异常 */ }
    };

    const finish = (duration) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!state.tracks.includes(track)) return;
      if (Number.isFinite(duration) && duration > 0) {
        track.duration = duration;
        track.durationState = 'ready';
      } else {
        track.durationState = 'error';
      }
      onTrackDurationSettled(track);
    };

    timer = window.setTimeout(() => finish(NaN), DURATION_TIMEOUT_MS);
    probe.onloadedmetadata = () => finish(probe.duration);
    probe.onerror = () => finish(NaN);
    probe.src = track.url;
    try {
      probe.load();
    } catch (error) {
      finish(NaN);
    }
  }

  async function addFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const audioFiles = files.filter(isAudioFile);
    const lrcFiles = files.filter(isLrcFile);
    const ignoredCount = files.length - audioFiles.length - lrcFiles.length;
    const hadCurrent = Boolean(getCurrentTrack());
    const added = [];

    audioFiles.forEach((file) => {
      const track = createTrack(file);
      state.tracks.push(track);
      added.push(track);
      probeTrackDuration(track);
    });

    if (!hadCurrent && added.length) {
      activateTrack(added[0], { autoplay: false, recordHistory: false });
    } else {
      renderPlaylist();
      updateStats();
    }

    if (added.length) {
      const base = added.length === 1
        ? `已添加「${ellipsize(stripExtension(added[0].name))}」`
        : `已添加 ${added.length} 首歌曲`;
      toast(base, 'success');
    }

    if (lrcFiles.length) {
      await applyLyricsByFileName(lrcFiles);
    }

    if (ignoredCount && !added.length && !lrcFiles.length) {
      toast('没有可导入的文件：支持 MP3 / FLAC / WAV / OGG 音频与 .lrc 歌词', 'error', 3600);
    } else if (ignoredCount) {
      toast(`已忽略 ${ignoredCount} 个不支持的文件`, 'info', 2600);
    }
  }

  /* ---------------------- 文件夹导入（File System Access） ---------------------- */
  /* 只有在 HTTPS 或 localhost 这类安全上下文里，Chrome/Edge 才提供目录选择器。
     句柄（FileSystemDirectoryHandle）可结构化克隆进 IndexedDB，于是下次打开
     网页还能认出「上次那个文件夹」，只需再点一次授权即可重建列表。 */
  let handleDbPromise = null;
  let pendingFolderHandle = null;

  function openHandleDB() {
    if (handleDbPromise) return handleDbPromise;
    handleDbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('indexedDB 不可用'));
        return;
      }
      let request;
      try {
        request = indexedDB.open(HANDLE_DB_NAME, 1);
      } catch (error) {
        reject(error);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) {
          db.createObjectStore(HANDLE_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('打开 IndexedDB 失败'));
    });
    return handleDbPromise;
  }

  async function saveFolderHandle(handle) {
    try {
      const db = await openHandleDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
        tx.objectStore(HANDLE_STORE_NAME).put(handle, HANDLE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } catch (error) {
      /* 隐私模式或浏览器拒绝持久化句柄：本次播放不受影响，只是下次要重新选 */
    }
  }

  async function loadFolderHandle() {
    try {
      const db = await openHandleDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
        const request = tx.objectStore(HANDLE_STORE_NAME).get(HANDLE_KEY);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
    } catch (error) {
      return null;
    }
  }

  async function ensureFolderPermission(handle, interactive) {
    const options = { mode: 'read' };
    try {
      if (typeof handle.queryPermission === 'function') {
        const current = await handle.queryPermission(options);
        if (current === 'granted') return true;
        if (!interactive) return false;
      }
      if (interactive && typeof handle.requestPermission === 'function') {
        return (await handle.requestPermission(options)) === 'granted';
      }
    } catch (error) {
      return false;
    }
    /* 老实现没有权限查询接口时，授权随选择动作一并给出 */
    return interactive;
  }

  async function collectFolderFiles(rootHandle) {
    const files = [];
    let truncated = false;

    async function walk(dirHandle, depth) {
      if (truncated) return;
      let entries;
      try {
        entries = dirHandle.values();
      } catch (error) {
        return;
      }
      for await (const entry of entries) {
        if (files.length >= FOLDER_MAX_FILES) {
          truncated = true;
          return;
        }
        if (entry.name.startsWith('.')) continue;
        if (entry.kind === 'file') {
          const ext = getExtension(entry.name);
          if (!AUDIO_EXTENSIONS.has(ext) && ext !== 'lrc') continue;
          try {
            files.push(await entry.getFile());
          } catch (error) {
            /* 单个文件读不出来就跳过，不连累整个文件夹 */
          }
        } else if (entry.kind === 'directory' && depth < FOLDER_MAX_DEPTH) {
          await walk(entry, depth + 1);
        }
      }
    }

    await walk(rootHandle, 0);
    return { files, truncated };
  }

  function updateFolderButton(folderName, needsPermission) {
    if (!els.folderBtn) return;
    if (!FSA_SUPPORTED) {
      els.folderBtn.hidden = true;
      return;
    }
    els.folderBtn.hidden = false;
    if (!folderName) {
      els.folderBtnText.textContent = '选文件夹';
      els.folderBtn.classList.remove('is-remembered');
      els.folderBtn.title = '授权整个音乐文件夹，自动扫描其中的音频与歌词';
      return;
    }
    const short = ellipsize(folderName, 11);
    els.folderBtnText.textContent = needsPermission ? `继续「${short}」` : `已载入「${short}」`;
    els.folderBtn.classList.add('is-remembered');
    els.folderBtn.title = needsPermission
      ? '点击确认权限，重新扫描这个文件夹里的音乐'
      : '当前音乐来自这个文件夹，点击可换一个文件夹';
  }

  async function importFolder(handle) {
    if (!handle) return false;
    if (!(await ensureFolderPermission(handle, true))) {
      toast('没有获得该文件夹的读取权限', 'info', 3200);
      return false;
    }

    toast('正在扫描文件夹…', 'info', 2000);
    const { files, truncated } = await collectFolderFiles(handle);
    if (!files.length) {
      toast('这个文件夹里没有找到 MP3 / FLAC / WAV / OGG 音频', 'error', 3600);
      return false;
    }

    files.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    await addFiles(files);

    if (truncated) {
      toast(`文件太多，本次只导入了前 ${FOLDER_MAX_FILES} 个文件`, 'info', 3600);
    }

    pendingFolderHandle = handle;
    await saveFolderHandle(handle);
    updateFolderButton(handle.name, false);
    return true;
  }

  async function onFolderButtonClick() {
    if (!FSA_SUPPORTED) return;

    if (pendingFolderHandle && !state.tracks.length) {
      if (await importFolder(pendingFolderHandle)) return;
    }

    let handle;
    try {
      handle = await window.showDirectoryPicker({ id: 'qianqian-tingting-music', mode: 'read' });
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      toast(`无法打开文件夹选择器：${error && error.message ? error.message : '未知错误'}`, 'error', 3600);
      return;
    }
    await importFolder(handle);
  }

  async function restoreFolderOnStartup() {
    if (!FSA_SUPPORTED) return;
    const handle = await loadFolderHandle();
    if (!handle) return;
    pendingFolderHandle = handle;

    if (await ensureFolderPermission(handle, false)) {
      /* 上次的授权仍然有效，直接静默重建列表 */
      await importFolder(handle);
      return;
    }
    updateFolderButton(handle.name, true);
  }

  /* ------------------------------ 播放控制 ------------------------------ */
  function rememberShuffle(trackId) {
    if (!trackId) return;
    if (state.shuffleHistory[state.shuffleHistory.length - 1] === trackId) return;
    state.shuffleHistory.push(trackId);
    if (state.shuffleHistory.length > 100) state.shuffleHistory.shift();
  }

  function pickRandomTrack(excludeId) {
    const total = state.tracks.length;
    if (total === 0) return null;
    if (total === 1) return state.tracks[0];
    if (total === 2) {
      return state.tracks.find((track) => track.id !== excludeId) || state.tracks[0];
    }
    let candidate = null;
    let guard = 0;
    do {
      candidate = state.tracks[Math.floor(Math.random() * total)];
      guard += 1;
    } while (candidate && candidate.id === excludeId && guard < 30);
    if (candidate && candidate.id === excludeId) {
      const index = state.tracks.findIndex((track) => track.id === excludeId);
      candidate = state.tracks[(index + 1) % total];
    }
    return candidate;
  }

  function markTrackError(track) {
    if (!track || track.error) return;
    track.error = true;
    if (state.currentId === track.id) {
      state.playing = false;
      state.pausedByUser = false;
    }
    syncNowCard();
    renderPlaylist();
    updateProgressUI();
    toast(`无法播放「${ellipsize(stripExtension(track.name))}」：格式不受支持或文件已损坏`, 'error', 3800);
  }

  function handlePlayRejection(error) {
    const name = error && error.name ? String(error.name) : '';
    if (name === 'AbortError') return;

    const track = getCurrentTrack();
    if (name === 'NotAllowedError') {
      state.playing = false;
      state.pausedByUser = true;
      syncPlaybackUI();
      toast('浏览器阻止了自动播放，请点击播放按钮或按空格继续', 'info', 3200);
      return;
    }
    if (name === 'NotSupportedError' && track) {
      markTrackError(track);
      return;
    }
    if (track) {
      state.playing = false;
      state.pausedByUser = true;
      syncPlaybackUI();
    }
    toast(`播放失败：${error && error.message ? error.message : '未知错误'}`, 'error', 3400);
  }

  function playCurrent() {
    const track = getCurrentTrack();
    if (!track) {
      if (state.tracks.length) {
        activateTrack(state.tracks[0], { autoplay: true, recordHistory: false });
      } else {
        toast('播放列表为空，先添加音乐吧', 'info');
      }
      return;
    }

    initAudioGraph();
    resumeAudioContext();

    const needsReload = !audio.src || audio.src !== track.url || Boolean(audio.error);
    if (needsReload) {
      track.error = false;
      audio.src = track.url;
      try {
        audio.load();
      } catch (error) { /* 忽略加载异常，交给 error 事件处理 */ }
      syncNowCard();
      renderPlaylist();
    }

    if (audio.ended || (Number.isFinite(audio.duration) && audio.duration > 0
      && audio.currentTime >= audio.duration - 0.02)) {
      try {
        audio.currentTime = 0;
      } catch (error) { /* 忽略 */ }
    }

    state.pausedByUser = false;
    let promise;
    try {
      promise = audio.play();
    } catch (error) {
      handlePlayRejection(error);
      return;
    }
    if (promise && typeof promise.catch === 'function') {
      promise.catch(handlePlayRejection);
    }
  }

  function activateTrack(track, options = {}) {
    if (!track) return;
    const autoplay = Boolean(options.autoplay);
    const recordHistory = options.recordHistory !== false;
    const previous = getCurrentTrack();

    if (previous && previous.id === track.id) {
      if (autoplay) {
        state.pausedByUser = false;
        playCurrent();
      }
      return;
    }

    if (recordHistory && previous && state.repeatMode === 'random') {
      rememberShuffle(previous.id);
    }

    state.currentId = track.id;
    track.error = false;
    state.playing = false;
    state.pausedByUser = false;
    state.seeking = false;
    state.activeLyricEntry = -1;
    els.progressSlider.classList.remove('is-seeking');

    audio.pause();
    audio.src = track.url;
    try {
      audio.load();
    } catch (error) { /* 交给 error 事件处理 */ }

    syncNowCard();
    renderLyrics();
    renderPlaylist({ scrollCurrent: true });
    updateProgressUI();

    if (autoplay) playCurrent();
  }

  function togglePlay() {
    const track = getCurrentTrack();
    if (!track) {
      if (state.tracks.length) {
        activateTrack(state.tracks[0], { autoplay: true, recordHistory: false });
      } else {
        toast('播放列表为空，先添加音乐吧', 'info');
      }
      return;
    }

    if (audio.paused || audio.ended) {
      state.pausedByUser = false;
      playCurrent();
    } else {
      state.pausedByUser = true;
      audio.pause();
    }
  }

  function restartCurrent() {
    const track = getCurrentTrack();
    if (!track) return;
    state.pausedByUser = false;
    try {
      audio.currentTime = 0;
    } catch (error) { /* 忽略 */ }
    updateLyrics(0, { instant: true, force: true });
    updateProgressUI();
    playCurrent();
  }

  function nextTrack() {
    if (!state.tracks.length) {
      toast('播放列表为空，先添加音乐吧', 'info');
      return;
    }
    if (state.repeatMode === 'random') {
      const current = getCurrentTrack();
      const target = pickRandomTrack(current ? current.id : null);
      if (target) activateTrack(target, { autoplay: true });
      return;
    }
    const index = getCurrentIndex();
    const total = state.tracks.length;
    const targetIndex = index < 0 ? 0 : (index + 1) % total;
    activateTrack(state.tracks[targetIndex], { autoplay: true });
  }

  function previousTrack() {
    if (!state.tracks.length) {
      toast('播放列表为空，先添加音乐吧', 'info');
      return;
    }
    const current = getCurrentTrack();
    if (state.repeatMode === 'random') {
      let previousId = null;
      while (state.shuffleHistory.length) {
        const candidate = state.shuffleHistory.pop();
        if (state.tracks.some((track) => track.id === candidate)) {
          previousId = candidate;
          break;
        }
      }
      const target = previousId
        ? state.tracks.find((track) => track.id === previousId)
        : pickRandomTrack(current ? current.id : null);
      if (target) activateTrack(target, { autoplay: true, recordHistory: false });
      return;
    }
    const index = getCurrentIndex();
    const total = state.tracks.length;
    let targetIndex;
    if (index < 0) targetIndex = 0;
    else if (index === 0) targetIndex = total - 1;
    else targetIndex = index - 1;
    activateTrack(state.tracks[targetIndex], { autoplay: true });
  }

  function handleTrackEnded() {
    const track = getCurrentTrack();
    if (!track) return;

    if (state.repeatMode === 'one' || state.tracks.length <= 1) {
      restartCurrent();
      return;
    }
    if (state.repeatMode === 'random') {
      const target = pickRandomTrack(track.id);
      if (target) activateTrack(target, { autoplay: true });
      return;
    }
    const index = getCurrentIndex();
    const target = state.tracks[(index + 1) % state.tracks.length];
    activateTrack(target, { autoplay: true });
  }

  /* ------------------------------ 播放列表操作 ------------------------------ */
  function syncEmptyState() {
    state.currentId = null;
    state.playing = false;
    state.pausedByUser = false;
    state.seeking = false;
    state.activeLyricEntry = -1;
    state.shuffleHistory = [];
    state.search = '';
    els.searchInput.value = '';
    els.clearSearchBtn.hidden = true;
    els.progressSlider.classList.remove('is-seeking');

    syncNowCard();
    renderLyrics();
    renderPlaylist({ resetScroll: true });
    updateProgressUI();
  }

  function clearPlaylist() {
    if (!state.tracks.length) {
      toast('播放列表已经是空的', 'info', 1600);
      return;
    }
    const count = state.tracks.length;

    audio.pause();
    state.currentId = null;
    audio.removeAttribute('src');
    try {
      audio.load();
    } catch (error) { /* 忽略 */ }

    state.tracks.forEach((track) => URL.revokeObjectURL(track.url));
    state.tracks = [];
    syncEmptyState();
    updateFolderButton(pendingFolderHandle ? pendingFolderHandle.name : null, Boolean(pendingFolderHandle));
    toast(`播放列表已清空（${count} 首）`, 'info', 2000);
  }

  function removeTrack(trackId) {
    const index = state.tracks.findIndex((track) => track.id === trackId);
    if (index < 0) return;
    const track = state.tracks[index];
    const wasCurrent = state.currentId === trackId;
    const wasPlaying = wasCurrent && state.playing;

    state.shuffleHistory = state.shuffleHistory.filter((id) => id !== trackId);

    if (!wasCurrent) {
      state.tracks.splice(index, 1);
      URL.revokeObjectURL(track.url);
      renderPlaylist();
      updateStats();
      toast(`已移除「${ellipsize(stripExtension(track.name))}」`, 'info', 1900);
      return;
    }

    audio.pause();
    state.currentId = null;
    state.playing = false;
    state.pausedByUser = false;
    state.seeking = false;
    state.activeLyricEntry = -1;
    audio.removeAttribute('src');
    try {
      audio.load();
    } catch (error) { /* 忽略 */ }

    state.tracks.splice(index, 1);
    URL.revokeObjectURL(track.url);

    if (!state.tracks.length) {
      syncEmptyState();
    } else {
      const nextTrack = state.tracks[Math.min(index, state.tracks.length - 1)];
      activateTrack(nextTrack, { autoplay: wasPlaying, recordHistory: false });
    }
    toast(`已移除「${ellipsize(stripExtension(track.name))}」`, 'info', 1900);
  }

  function moveTrack(trackId, direction) {
    const visible = getVisibleTracks();
    const visibleIndex = visible.findIndex((track) => track.id === trackId);
    if (visibleIndex < 0) return;
    const swapVisibleIndex = visibleIndex + direction;
    if (swapVisibleIndex < 0 || swapVisibleIndex >= visible.length) return;

    const track = visible[visibleIndex];
    const other = visible[swapVisibleIndex];
    const fullIndex = state.tracks.indexOf(track);
    const otherFullIndex = state.tracks.indexOf(other);
    if (fullIndex < 0 || otherFullIndex < 0) return;

    state.tracks[fullIndex] = other;
    state.tracks[otherFullIndex] = track;
    renderPlaylist();
  }

  function clearSearch(options = {}) {
    const hadValue = state.search.length > 0 || els.searchInput.value.length > 0;
    state.search = '';
    els.searchInput.value = '';
    if (hadValue) renderPlaylist({ resetScroll: true });
    if (options.focus) els.searchInput.focus();
  }

  function syncModeUI() {
    const mode = getMode();
    els.modeLabel.textContent = mode.label;
    els.modeIconUse.setAttribute('href', mode.icon);
    els.modeBtn.title = `当前：${mode.label}（点击切换播放模式）`;
    els.modeBtn.setAttribute('aria-label', `播放模式：${mode.label}，点击切换`);
  }

  function cycleMode() {
    const index = REPEAT_MODES.findIndex((mode) => mode.id === state.repeatMode);
    const next = REPEAT_MODES[(index + 1) % REPEAT_MODES.length];
    state.repeatMode = next.id;
    state.shuffleHistory = [];
    syncModeUI();
    saveSettings();
    toast(`播放模式：${next.label}`, 'info', 1700);
  }

  /* ------------------------------ 频谱可视化 ------------------------------ */
  const spectrum = {
    ctx: null,
    width: 0,
    height: 0,
    dpr: 1,
    levels: [],
    lastDraw: 0,
    rafId: 0
  };

  function resizeSpectrum() {
    if (!spectrum.ctx) return;
    const rect = els.spectrum.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    spectrum.width = rect.width;
    spectrum.height = rect.height;
    spectrum.dpr = dpr;
    const pixelWidth = Math.max(1, Math.round(rect.width * dpr));
    const pixelHeight = Math.max(1, Math.round(rect.height * dpr));
    if (els.spectrum.width !== pixelWidth) els.spectrum.width = pixelWidth;
    if (els.spectrum.height !== pixelHeight) els.spectrum.height = pixelHeight;
  }

  function drawSpectrum(now, dt) {
    const ctx = spectrum.ctx;
    if (!ctx || spectrum.width < 4 || spectrum.height < 4) return;

    const width = spectrum.width;
    const height = spectrum.height;
    const dpr = spectrum.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const count = spectrum.levels.length;
    const padX = 8;
    const topPad = 9;
    const baseY = height - 3;
    const maxBarHeight = Math.max(4, baseY - topPad);
    const slot = (width - padX * 2) / count;
    const barWidth = clamp(slot * 0.56, 2, 5);

    let active = Boolean(analyser && analyserData && state.playing && !audio.paused && getCurrentTrack());
    if (active) {
      try {
        analyser.getByteFrequencyData(analyserData);
      } catch (error) {
        active = false;
      }
    }

    const gradient = ctx.createLinearGradient(0, baseY, 0, baseY - maxBarHeight);
    gradient.addColorStop(0, '#1c50bd');
    gradient.addColorStop(0.36, '#2a83e4');
    gradient.addColorStop(0.68, '#4cc3ff');
    gradient.addColorStop(0.9, '#ffc46a');
    gradient.addColorStop(1, '#ff9a2e');

    ctx.save();
    ctx.fillStyle = 'rgba(104, 152, 232, 0.16)';
    ctx.fillRect(padX, baseY + 0.5, width - padX * 2, 1);
    ctx.restore();

    const binCount = analyserData ? analyserData.length : 0;
    const smooth = dt / 33.3;
    const attack = clamp(0.58 * smooth, 0.12, 0.92);
    const release = clamp(0.16 * smooth, 0.03, 0.5);

    ctx.save();
    ctx.fillStyle = gradient;
    ctx.globalAlpha = active ? 0.96 : 0.68;
    if (active) {
      ctx.shadowColor = 'rgba(64, 164, 255, 0.34)';
      ctx.shadowBlur = 5;
    }

    for (let i = 0; i < count; i += 1) {
      const t = i / (count - 1);
      const envelope = Math.pow(Math.sin(Math.PI * (i + 0.5) / count), 0.5);
      let target = 0.06;

      if (active && binCount) {
        const bin = Math.min(
          binCount - 1,
          Math.max(1, Math.floor(Math.pow(t, 1.72) * (binCount * 0.62)))
        );
        const spread = Math.max(1, Math.round(bin * 0.08));
        let sum = 0;
        let samples = 0;
        const from = Math.max(0, bin - spread);
        const to = Math.min(binCount - 1, bin + spread);
        for (let b = from; b <= to; b += 1) {
          sum += analyserData[b];
          samples += 1;
        }
        const normalized = samples ? (sum / samples) / 255 : 0;
        target = clamp(Math.pow(normalized, 1.22) * 1.34 * (0.72 + 0.28 * envelope), 0, 1);
      } else if (REDUCED_MOTION) {
        target = 0.07 + 0.11 * envelope;
      } else {
        const wave = 0.105
          + 0.055 * Math.sin(now / 640 + i * 0.57)
          + 0.03 * Math.sin(now / 980 + i * 1.13);
        target = clamp(wave * envelope + 0.03, 0.025, 0.26);
      }

      const current = spectrum.levels[i];
      const next = target > current
        ? current + (target - current) * attack
        : current + (target - current) * release;
      spectrum.levels[i] = clamp(next, 0, 1);

      const barHeight = Math.max(2, spectrum.levels[i] * maxBarHeight);
      const x = padX + i * slot + (slot - barWidth) / 2;
      const y = baseY - barHeight;
      const radius = Math.min(2, barWidth / 2);
      if (typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, [radius, radius, 1, 1]);
        ctx.fill();
      } else {
        ctx.fillRect(x, y, barWidth, barHeight);
      }
    }
    ctx.restore();
  }

  function initSpectrum() {
    if (!els.spectrum) return;
    spectrum.ctx = els.spectrum.getContext('2d');
    if (!spectrum.ctx) return;
    spectrum.levels = new Array(30).fill(0.08);
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(resizeSpectrum);
      observer.observe(els.spectrum);
    } else {
      window.addEventListener('resize', resizeSpectrum);
    }
    resizeSpectrum();

    const loop = (now) => {
      spectrum.rafId = window.requestAnimationFrame(loop);
      if (document.hidden) return;
      if (now - spectrum.lastDraw < 30) return;
      const dt = spectrum.lastDraw ? Math.min(90, now - spectrum.lastDraw) : 33;
      spectrum.lastDraw = now;
      drawSpectrum(now, dt);
    };
    spectrum.rafId = window.requestAnimationFrame(loop);
  }

  /* ------------------------------ 音频事件 ------------------------------ */
  function bindAudioEvents() {
    audio.addEventListener('play', () => {
      state.playing = true;
      state.pausedByUser = false;
      syncPlaybackUI();
    });

    audio.addEventListener('pause', () => {
      state.playing = false;
      syncPlaybackUI();
    });

    audio.addEventListener('ended', handleTrackEnded);

    audio.addEventListener('timeupdate', () => {
      // 拖动进度条期间保持预览位置，避免实际播放进度把预览和歌词高亮拉回去
      if (state.seeking) return;
      updateProgressUI();
      updateLyrics(audio.currentTime);
    });

    audio.addEventListener('loadedmetadata', () => {
      const track = getCurrentTrack();
      if (track && Number.isFinite(audio.duration) && audio.duration > 0) {
        if (track.durationState !== 'ready'
          || Math.abs((Number.isFinite(track.duration) ? track.duration : 0) - audio.duration) > 0.01) {
          track.duration = audio.duration;
          track.durationState = 'ready';
          onTrackDurationSettled(track);
        }
      }
      updateProgressUI();
      updateLyrics(audio.currentTime, { force: true });
    });

    audio.addEventListener('durationchange', updateProgressUI);

    audio.addEventListener('seeked', () => {
      updateProgressUI();
      updateLyrics(audio.currentTime, { force: true });
    });

    audio.addEventListener('error', () => {
      const track = getCurrentTrack();
      if (!track || !audio.src || !audio.error) return;
      markTrackError(track);
    });
  }

  /* ------------------------------ 事件绑定 ------------------------------ */
  function bindProgressEvents() {
    els.progressSlider.addEventListener('input', () => {
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
      state.seeking = true;
      els.progressSlider.classList.add('is-seeking');
      const value = clamp(Number(els.progressSlider.value), 0, 1000);
      const current = (value / 1000) * audio.duration;
      els.currentTime.textContent = formatTime(current);
      setRangeFill(els.progressSlider, value / 10);
      updateLyrics(current, { instant: true });
    });

    els.progressSlider.addEventListener('change', () => {
      state.seeking = false;
      els.progressSlider.classList.remove('is-seeking');
      if (getCurrentTrack() && Number.isFinite(audio.duration) && audio.duration > 0) {
        const value = clamp(Number(els.progressSlider.value), 0, 1000);
        const target = clamp((value / 1000) * audio.duration, 0, Math.max(0, audio.duration - 0.03));
        try {
          audio.currentTime = target;
        } catch (error) { /* 忽略 */ }
        updateLyrics(target, { instant: true, force: true });
      }
      updateProgressUI();
    });

    const cancelSeeking = () => {
      if (!state.seeking) return;
      state.seeking = false;
      els.progressSlider.classList.remove('is-seeking');
      updateProgressUI();
      updateLyrics(audio.currentTime, { instant: true, force: true });
    };
    els.progressSlider.addEventListener('pointercancel', cancelSeeking);
    els.progressSlider.addEventListener('blur', cancelSeeking);
  }

  function bindUiEvents() {
    // 播放控制
    els.playBtn.addEventListener('click', togglePlay);
    els.prevBtn.addEventListener('click', previousTrack);
    els.nextBtn.addEventListener('click', nextTrack);
    els.modeBtn.addEventListener('click', cycleMode);

    // 音量
    els.volumeSlider.addEventListener('input', () => {
      state.volume = clamp(Number(els.volumeSlider.value) / 100, 0, 1);
      state.muted = false;
      applyVolume();
    });
    els.volumeSlider.addEventListener('change', saveSettings);
    els.muteBtn.addEventListener('click', () => {
      if (!state.muted) {
        state.muted = true;
      } else {
        state.muted = false;
        if (state.volume < 0.01) state.volume = 0.5;
      }
      applyVolume();
      saveSettings();
    });

    // 添加音乐 / 清空 / 搜索
    const openMusicPicker = () => els.fileInput.click();
    els.addFilesBtn.addEventListener('click', openMusicPicker);
    els.folderBtn.addEventListener('click', onFolderButtonClick);
    els.emptyAddBtn.addEventListener('click', openMusicPicker);
    els.fileInput.addEventListener('change', () => {
      const files = Array.from(els.fileInput.files || []);
      els.fileInput.value = '';
      if (files.length) addFiles(files);
    });
    els.clearPlaylistBtn.addEventListener('click', clearPlaylist);

    els.searchInput.addEventListener('input', (event) => {
      if (event.isComposing) return;
      state.search = els.searchInput.value;
      renderPlaylist({ resetScroll: true });
    });
    els.searchInput.addEventListener('compositionend', () => {
      state.search = els.searchInput.value;
      renderPlaylist({ resetScroll: true });
    });
    els.clearSearchBtn.addEventListener('click', () => clearSearch({ focus: true }));
    els.resetSearchBtn.addEventListener('click', () => clearSearch({ focus: true }));

    // 歌曲行（事件委托）
    els.trackList.addEventListener('click', (event) => {
      const row = event.target.closest('.track-item');
      if (!row || !els.trackList.contains(row)) return;
      const trackId = row.dataset.trackId;
      const actionButton = event.target.closest('button[data-action]');
      const action = actionButton ? actionButton.dataset.action : 'row';

      if (action === 'up') {
        moveTrack(trackId, -1);
        return;
      }
      if (action === 'down') {
        moveTrack(trackId, 1);
        return;
      }
      if (action === 'remove') {
        removeTrack(trackId);
        return;
      }

      const track = state.tracks.find((item) => item.id === trackId);
      if (track) activateTrack(track, { autoplay: true });
    });

    // 歌词
    els.pickLyricsBtn.addEventListener('click', () => {
      if (!getCurrentTrack()) {
        toast('请先添加并选中一首歌曲，再加载歌词', 'error');
        return;
      }
      els.lyricInput.click();
    });
    els.lyricInput.addEventListener('change', () => {
      const file = els.lyricInput.files && els.lyricInput.files[0];
      els.lyricInput.value = '';
      if (file) applyLyricsFile(file);
    });
    els.lyricsList.addEventListener('click', (event) => {
      const line = event.target.closest('.lyric-line');
      if (!line) return;
      const time = Number(line.dataset.time);
      if (Number.isFinite(time)) seekTo(time);
    });

    // 均衡器
    els.eqToggleBtn.addEventListener('click', () => setEqPanelOpen(!state.eqPanelOpen));
    els.eqCloseBtn.addEventListener('click', () => setEqPanelOpen(false, { returnFocus: true }));
    els.eqEnableBtn.addEventListener('click', () => setEqEnabled(!state.eq.enabled));
    document.querySelectorAll('.preset-btn').forEach((button) => {
      button.addEventListener('click', () => applyEqPreset(button.dataset.preset));
    });
    els.eqBoard.addEventListener('input', (event) => {
      const input = event.target.closest('.eq-slider');
      if (!input) return;
      updateEqGain(Number(input.dataset.band), input.value);
    });
    els.eqBoard.addEventListener('dblclick', (event) => {
      const input = event.target.closest('.eq-slider');
      if (!input || input.disabled) return;
      updateEqGain(Number(input.dataset.band), 0);
    });
    els.eqResetBtn.addEventListener('click', resetEq);
  }

  function isTypingTarget(target) {
    if (!(target instanceof Element)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
      const type = (target.getAttribute('type') || 'text').toLowerCase();
      return !['range', 'button', 'checkbox', 'radio', 'file'].includes(type);
    }
    return false;
  }

  function isRangeInput(target) {
    return target instanceof HTMLInputElement && target.type === 'range';
  }

  function bindKeyboardEvents() {
    window.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.isComposing) return;
      const target = event.target;
      const key = event.key;

      if (key === 'Escape' || key === 'Esc') {
        if (state.eqPanelOpen) {
          event.preventDefault();
          setEqPanelOpen(false, { returnFocus: true });
          return;
        }
        if (target === els.searchInput) {
          if (els.searchInput.value) {
            event.preventDefault();
            clearSearch({ focus: true });
          } else {
            els.searchInput.blur();
          }
        }
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(target)) return;

      const isSpace = key === ' ' || key === 'Spacebar' || event.code === 'Space';
      if (isSpace) {
        event.preventDefault();
        if (!event.repeat) togglePlay();
        return;
      }

      if (key === 'ArrowLeft' || key === 'ArrowUp') {
        if (isRangeInput(target)) return;
        event.preventDefault();
        previousTrack();
        return;
      }

      if (key === 'ArrowRight' || key === 'ArrowDown') {
        if (isRangeInput(target)) return;
        event.preventDefault();
        nextTrack();
      }
    });
  }

  function hasFilePayload(event) {
    const transfer = event.dataTransfer;
    if (!transfer || !transfer.types) return false;
    for (let i = 0; i < transfer.types.length; i += 1) {
      if (transfer.types[i] === 'Files') return true;
    }
    return false;
  }

  function bindDragAndDrop() {
    let dragDepth = 0;

    const showOverlay = () => {
      els.dropOverlay.classList.add('is-visible');
      els.dropOverlay.setAttribute('aria-hidden', 'false');
    };
    const hideOverlay = () => {
      dragDepth = 0;
      els.dropOverlay.classList.remove('is-visible');
      els.dropOverlay.setAttribute('aria-hidden', 'true');
    };

    window.addEventListener('dragenter', (event) => {
      if (!hasFilePayload(event)) return;
      event.preventDefault();
      dragDepth += 1;
      showOverlay();
    });

    window.addEventListener('dragover', (event) => {
      if (!hasFilePayload(event) && dragDepth === 0) return;
      event.preventDefault();
      if (dragDepth === 0) dragDepth = 1;
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      if (!els.dropOverlay.classList.contains('is-visible')) showOverlay();
    });

    window.addEventListener('dragleave', (event) => {
      if (dragDepth === 0) return;
      event.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        els.dropOverlay.classList.remove('is-visible');
        els.dropOverlay.setAttribute('aria-hidden', 'true');
      }
    });

    window.addEventListener('drop', (event) => {
      if (!hasFilePayload(event) && dragDepth === 0) return;
      event.preventDefault();
      hideOverlay();
      const files = event.dataTransfer ? event.dataTransfer.files : null;
      if (files && files.length) addFiles(files);
    });

    window.addEventListener('blur', () => {
      if (dragDepth > 0) hideOverlay();
    });
  }

  /* ------------------------------ 启动 ------------------------------ */
  function init() {
    loadSettings();
    buildEqBoard();
    bindAudioEvents();
    bindProgressEvents();
    bindUiEvents();
    bindKeyboardEvents();
    bindDragAndDrop();

    syncModeUI();
    applyVolume();
    syncEqUI();
    syncEqPanel();
    syncNowCard();
    renderLyrics();
    renderPlaylist();
    updateProgressUI();
    initSpectrum();
    updateFolderButton(null);
    restoreFolderOnStartup();
  }

  init();
})();
