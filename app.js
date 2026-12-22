/**
 * timer - Study Timer & Exam / Reference Book Analytics PWA
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'timer_app_state_v2';
  const LEGACY_STORAGE_KEY = 'timer_app_state_v1';
  const SYNC_CONFIG_KEY = 'timer_sync_config_v1';
  const CLIENT_ID = 'client_' + Math.random().toString(36).slice(2, 10);
  const BOOK_NONE_ID = '__none__';

  const COLOR_PALETTE = [
    '#f6a8cf', '#9fc6f5', '#c4a6f2', '#ffc98f',
    '#9ddcc0', '#f5a3a3', '#8fd3ee', '#e2a8f0'
  ];

  const SEG_DIGITS = {
    '0': [1, 1, 1, 1, 1, 1, 0],
    '1': [0, 1, 1, 0, 0, 0, 0],
    '2': [1, 1, 0, 1, 1, 0, 1],
    '3': [1, 1, 1, 1, 0, 0, 1],
    '4': [0, 1, 1, 0, 0, 1, 1],
    '5': [1, 0, 1, 1, 0, 1, 1],
    '6': [1, 0, 1, 1, 1, 1, 1],
    '7': [1, 1, 1, 0, 0, 0, 0],
    '8': [1, 1, 1, 1, 1, 1, 1],
    '9': [1, 1, 1, 1, 0, 1, 1]
  };

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function formatLocalDate(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatLocalTime(d = new Date()) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatHoursMinutes(totalSec) {
    const totalMin = Math.floor(totalSec / 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }

  function formatJapaneseDuration(totalSec) {
    const totalMin = Math.round(totalSec / 60);
    if (totalMin < 60) return `${totalMin}分`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m > 0 ? `${h}時間${m}分` : `${h}時間`;
  }

  // Zero sample data! Clean initial state.
  function createDefaultState() {
    const now = Date.now();
    return {
      version: 2,
      updatedAt: now,
      settingsUpdatedAt: now,
      selectedExamId: '',
      selectedBookId: '',
      selectedPresetId: 'preset_50_10',
      settings: {
        soundEnabled: true,
        notifyEnabled: true,
        autoFullscreen: true,
        autoStartNext: true,
        dailyGoalMinutes: 180,
        alarmTone: 'musicbox',
        alarmVolume: 80,
        bgmType: 'off',
        bgmVolume: 60,
        bgmInBreak: false
      },
      exams: [],
      books: [],
      presets: [
        { id: 'preset_50_10', name: '集中 50分', focusMin: 50, breakMin: 10, sets: 3, longBreakMin: 20, updatedAt: now },
        { id: 'preset_25_5', name: 'ポモドーロ 25分', focusMin: 25, breakMin: 5, sets: 4, longBreakMin: 15, updatedAt: now },
        { id: 'preset_90_15', name: '試験本番 90分', focusMin: 90, breakMin: 15, sets: 2, longBreakMin: 20, updatedAt: now },
        { id: 'preset_15_3', name: '短時間 15分', focusMin: 15, breakMin: 3, sets: 4, longBreakMin: 10, updatedAt: now }
      ],
      sessions: []
    };
  }

  // ==================== STATE & CRDT MERGE ====================
  // 旧テーマの濃い色 → ゆめかわパステルに置き換え（表示用）
  const OLD_TO_PASTEL = {
    '#f5c430': '#f6a8cf', '#7dd3fc': '#9fc6f5', '#34d399': '#9ddcc0', '#a78bfa': '#c4a6f2',
    '#fb7185': '#f5a3a3', '#fb923c': '#ffc98f', '#38bdf8': '#8fd3ee', '#c084fc': '#e2a8f0'
  };
  function pastelizeColor(c) {
    return (c && OLD_TO_PASTEL[String(c).toLowerCase()]) || c;
  }
  function pastelizeState(st) {
    if (!st) return st;
    (st.exams || []).forEach((e) => { e.color = pastelizeColor(e.color); });
    (st.sessions || []).forEach((x) => {
      if (x.examColor) x.examColor = pastelizeColor(x.examColor);
      if (x.subjectColor) x.subjectColor = pastelizeColor(x.subjectColor);
    });
    return st;
  }

  let state = pastelizeState(loadState());
  let syncConfig = loadSyncConfig();
  let pendingAutoStartAfterModal = false;

  function loadState() {
    try {
      let raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        // Migrate real user sessions/exams if any existed in v1 (ignoring v1 default sample subjects)
        const v1Raw = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (v1Raw) {
          const v1 = JSON.parse(v1Raw);
          const def = createDefaultState();
          return {
            ...def,
            settings: { ...def.settings, ...(v1.settings || {}) },
            exams: Array.isArray(v1.exams) ? v1.exams.map((e, i) => ({
              color: COLOR_PALETTE[i % COLOR_PALETTE.length],
              ...e
            })) : [],
            books: [],
            presets: Array.isArray(v1.presets) && v1.presets.length ? v1.presets : def.presets,
            sessions: Array.isArray(v1.sessions) ? v1.sessions.map((s) => ({
              ...s,
              examName: s.examName || s.subjectName || '未分類',
              examColor: s.examColor || s.subjectColor || '#f6a8cf',
              bookName: s.bookName || '参考書なし'
            })) : []
          };
        }
        return createDefaultState();
      }
      const parsed = JSON.parse(raw);
      const def = createDefaultState();
      return {
        ...def,
        ...parsed,
        version: 2,
        settings: { ...def.settings, ...(parsed.settings || {}) },
        exams: Array.isArray(parsed.exams) ? parsed.exams : [],
        books: Array.isArray(parsed.books) ? parsed.books : [],
        presets: Array.isArray(parsed.presets) && parsed.presets.length ? parsed.presets : def.presets,
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : []
      };
    } catch (_) {
      return createDefaultState();
    }
  }

  function loadSyncConfig() {
    try {
      const raw = localStorage.getItem(SYNC_CONFIG_KEY);
      return raw ? JSON.parse(raw) : { cloudDbUrl: '', cloudRoomKey: '' };
    } catch (_) {
      return { cloudDbUrl: '', cloudRoomKey: '' };
    }
  }

  function saveSyncConfig() {
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(syncConfig));
  }

  function persistLocalOnly() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function saveAndSync() {
    state.updatedAt = Date.now();
    persistLocalOnly();
    pushStateToServers();
  }

  function mergeRecordArrays(arrA = [], arrB = []) {
    const map = new Map();
    for (const item of [...arrA, ...arrB]) {
      if (!item || !item.id) continue;
      const existing = map.get(item.id);
      if (!existing || (item.updatedAt || 0) >= (existing.updatedAt || 0)) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values());
  }

  function mergeStates(local, remote) {
    if (!remote || typeof remote !== 'object') return { merged: local, changed: false };
    const beforeJson = JSON.stringify(local);

    const useRemoteSettings = (remote.settingsUpdatedAt || 0) > (local.settingsUpdatedAt || 0);
    const mergedExams = mergeRecordArrays(local.exams, remote.exams);
    const mergedBooks = mergeRecordArrays(local.books, remote.books);
    const mergedPresets = mergeRecordArrays(local.presets, remote.presets);
    const mergedSessions = mergeRecordArrays(local.sessions, remote.sessions);

    const merged = {
      ...local,
      version: 2,
      updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0),
      settingsUpdatedAt: Math.max(local.settingsUpdatedAt || 0, remote.settingsUpdatedAt || 0),
      settings: useRemoteSettings ? { ...local.settings, ...(remote.settings || {}) } : local.settings,
      selectedExamId: (useRemoteSettings && remote.selectedExamId) ? remote.selectedExamId : local.selectedExamId,
      selectedBookId: (useRemoteSettings && remote.selectedBookId) ? remote.selectedBookId : local.selectedBookId,
      selectedPresetId: (useRemoteSettings && remote.selectedPresetId) ? remote.selectedPresetId : local.selectedPresetId,
      exams: mergedExams,
      books: mergedBooks,
      presets: mergedPresets,
      sessions: mergedSessions
    };

    const changed = JSON.stringify(merged) !== beforeJson;
    return { merged, changed };
  }

  // ==================== ACTIVE DATA GETTERS ====================
  function getActiveExams() {
    return state.exams
      .filter((e) => !e.deleted)
      .sort((a, b) => {
        if (a.date && b.date) return a.date.localeCompare(b.date);
        if (a.date) return -1;
        if (b.date) return 1;
        return (a.updatedAt || 0) - (b.updatedAt || 0);
      });
  }

  function getActiveBooks() {
    return state.books.filter((b) => !b.deleted);
  }

  function getBooksForExam(examId) {
    return getActiveBooks().filter((b) => !b.examId || b.examId === examId);
  }

  function getActivePresets() {
    const list = state.presets.filter((p) => !p.deleted);
    return list.length ? list : createDefaultState().presets;
  }

  function getCurrentPreset() {
    const list = getActivePresets();
    return list.find((p) => p.id === state.selectedPresetId) || list[0];
  }

  function getSelectedExam() {
    return getActiveExams().find((e) => e.id === state.selectedExamId) || null;
  }

  function getSelectedBook() {
    if (state.selectedBookId === BOOK_NONE_ID) {
      return { id: BOOK_NONE_ID, name: '参考書なし' };
    }
    return getActiveBooks().find((b) => b.id === state.selectedBookId) || null;
  }

  // ==================== TIMER RUNTIME ====================
  const timer = {
    isRunning: false,
    phase: 'focus',
    currentSet: 1,
    totalSets: 3,
    phaseDurationSec: 50 * 60,
    remainingSec: 50 * 60,
    phaseEndTimeMs: null,
    focusElapsedSec: 0,
    lastTickMs: null,
    sessionStartClock: null,
    sessionStartDate: null,
    intervalId: null,
    wakeLock: null,
    isFocusFullscreen: false,
    fsIdleTimer: null
  };

  let activeChartPeriod = 'daily';

  // ==================== WEB AUDIO SYNTHESIZER ====================
  let audioCtx = null;

  function ensureAudioUnlocked() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function playAlarmSound(forceTest = false) {
    if (!forceTest && !state.settings.soundEnabled) return;
    const ctx = ensureAudioUnlocked();
    if (!ctx) return;

    const vol = Math.max(0.05, Math.min(1, (state.settings.alarmVolume || 80) / 100));
    const tone = state.settings.alarmTone || 'musicbox';
    const now = ctx.currentTime;

    if (tone === 'musicbox') {
      // 🎀 オルゴール・きらきらメロディ（金属の櫛歯らしい透明な倍音）
      const melody = [
        [783.99, 0.00, 0.95], // G5
        [1046.50, 0.22, 1.05], // C6
        [1318.51, 0.44, 1.05], // E6
        [1567.98, 0.66, 1.25], // G6
        [1396.91, 0.96, 0.95], // F6
        [1318.51, 1.18, 1.05], // E6
        [1174.66, 1.40, 1.05], // D6
        [1046.50, 1.64, 1.75]  // C6
      ];
      melody.forEach(([freq, offset, dur]) => {
        const t0 = now + offset;
        [[1, 1.0], [2.756, 0.22], [5.404, 0.06]].forEach(([mult, amp]) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq * mult, t0);
          gain.gain.setValueAtTime(0.0001, t0);
          gain.gain.exponentialRampToValueAtTime(vol * 0.28 * amp, t0 + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur / Math.sqrt(mult));
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t0);
          osc.stop(t0 + dur + 0.05);
        });
      });
    } else if (tone === 'harp') {
      // ✨ 魔法のハープ＆ガラス風鈴（シャラララ〜ン♪ メジャー9thグリッサンド）
      const gliss = [523.25, 587.33, 659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98, 2093.00];
      gliss.forEach((freq, idx) => {
        const t0 = now + idx * 0.065;
        const dur = 1.65 + idx * 0.08;
        [[1, 1.0], [2, 0.3], [3, 0.1]].forEach(([mult, amp]) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = mult === 1 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq * mult, t0);
          gain.gain.setValueAtTime(0.0001, t0);
          gain.gain.exponentialRampToValueAtTime(vol * 0.22 * amp, t0 + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur / mult);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t0);
          osc.stop(t0 + dur + 0.06);
        });
      });
      // ガラス風鈴のきらめき余韻
      [2637.02, 3135.96].forEach((freq, i) => {
        const t0 = now + 0.62 + i * 0.18;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(vol * 0.09, t0 + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.5);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 1.55);
      });
    } else if (tone === 'digital') {
      const pattern = [0, 0.11, 0.22, 0.33, 0.72, 0.83, 0.94, 1.05];
      pattern.forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(2280, now + offset);
        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.exponentialRampToValueAtTime(vol * 0.45, now + offset + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.075);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.085);
      });
    } else if (tone === 'crystal') {
      [523.25, 659.25, 783.99, 987.77, 1174.66].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = now + idx * 0.11;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t0);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(vol * 0.32, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 1.2);
      });
    } else {
      [528, 1056, 1584].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime((vol * 0.4) / (i + 1), now + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2 - i * 0.4);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 2.3);
      });
    }

    if (navigator.vibrate) {
      try { navigator.vibrate([180, 90, 180, 90, 260]); } catch (_) {}
    }
  }

  // タップ時・小瓶チャリン時のささやかな星のチャイム音
  function playTinyStarChime() {
    if (!state.settings.soundEnabled) return;
    const ctx = ensureAudioUnlocked();
    if (!ctx) return;
    const vol = Math.max(0.04, Math.min(1, (state.settings.alarmVolume || 80) / 100)) * 0.14;
    const now = ctx.currentTime;
    [1318.51, 1975.53].forEach((f, idx) => {
      const t0 = now + idx * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.48);
    });
  }

  // ==================== FOCUS BGM (generated in-app, no audio files) ====================
  const BGM_LABELS = { off: 'オフ', brown: 'ブラウンノイズ', ocean: '波の音×ピアノ' };
  const bgm = { type: 'off', master: null, nodes: [], timers: [], previewTimer: null, previewing: false };

  function bgmTargetGain() {
    const v = Math.max(0, Math.min(100, Number(state.settings.bgmVolume ?? 60))) / 100;
    return v * v * 1.1 * (bgm.type === 'ocean' ? 2.2 : 1);
  }

  function makeNoiseBuffer(ctx, seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  function makeReverb(ctx, seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    const conv = ctx.createConvolver();
    conv.buffer = buf;
    return conv;
  }

  function bgmNoiseSource(ctx) {
    const src = ctx.createBufferSource();
    src.buffer = makeNoiseBuffer(ctx, 6);
    src.loop = true;
    src.start();
    bgm.nodes.push(src);
    return src;
  }

  // White noise -> leaky integrator = brown noise (deep, soft rumble)
  function bgmBrownChain(ctx) {
    const src = bgmNoiseSource(ctx);
    let integ;
    if (ctx.createIIRFilter) {
      integ = ctx.createIIRFilter([0.02], [1, -0.98]);
    } else {
      integ = ctx.createBiquadFilter();
      integ.type = 'lowpass';
      integ.frequency.value = 120;
    }
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 28;
    const g = ctx.createGain();
    g.gain.value = ctx.createIIRFilter ? 6 : 1.6;
    src.connect(integ); integ.connect(hp); hp.connect(g);
    bgm.nodes.push(integ, hp, g);
    return g;
  }

  function buildBrown(ctx, out) {
    bgmBrownChain(ctx).connect(out);
  }

  function buildOcean(ctx, out) {
    // --- Waves: filtered noise whose level and brightness swell like surf ---
    const wavesOut = ctx.createGain();
    wavesOut.gain.value = 1.8;
    wavesOut.connect(out);

    const bed = bgmBrownChain(ctx);
    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.1;
    bed.connect(bedGain); bedGain.connect(wavesOut);

    const src = bgmNoiseSource(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 400;
    lp.Q.value = 0.4;
    const swell = ctx.createGain();
    swell.gain.value = 0.02;
    src.connect(lp); lp.connect(swell); swell.connect(wavesOut);
    bgm.nodes.push(lp, swell, bedGain, wavesOut);

    let nextWave = ctx.currentTime + 0.2;
    function scheduleWaves() {
      const horizon = ctx.currentTime + 6;
      while (nextWave < horizon) {
        const t = nextWave;
        const rise = 2.4 + Math.random() * 1.8;
        const fall = 4.0 + Math.random() * 3.0;
        const peak = 0.22 + Math.random() * 0.16;
        swell.gain.setTargetAtTime(peak, t, rise / 3);
        lp.frequency.setTargetAtTime(1300 + Math.random() * 900, t, rise / 3);
        swell.gain.setTargetAtTime(0.025, t + rise, fall / 3);
        lp.frequency.setTargetAtTime(320 + Math.random() * 120, t + rise, fall / 3);
        nextWave = t + rise + fall * (0.75 + Math.random() * 0.35);
      }
    }

    // --- Soft generative piano (original, slow chords + sparse melody) ---
    const pianoOut = ctx.createGain();
    pianoOut.gain.value = 1.3;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2600;
    const reverb = makeReverb(ctx, 3.2);
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    const dry = ctx.createGain(); dry.gain.value = 0.6;
    pianoOut.connect(tone);
    tone.connect(dry); dry.connect(out);
    tone.connect(reverb); reverb.connect(wet); wet.connect(out);
    bgm.nodes.push(pianoOut, tone, reverb, wet, dry);

    const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
    // Fmaj7 - Em7 - Dm9 - Cmaj9 (gentle, calm)
    const chords = [
      { bass: 41, tones: [57, 60, 64, 65, 69, 72] },
      { bass: 40, tones: [55, 59, 62, 64, 67, 71] },
      { bass: 38, tones: [57, 60, 62, 64, 65, 69] },
      { bass: 36, tones: [55, 59, 60, 62, 64, 67] }
    ];
    const CHORD_LEN = 8.0;

    function note(n, t, vel, dur) {
      const f = midi(n);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(vel, t + 0.012);
      env.gain.exponentialRampToValueAtTime(vel * 0.35, t + 0.5);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      env.connect(pianoOut);
      [[1, 1], [2, 0.32], [3, 0.1], [4, 0.04]].forEach(([mult, amp]) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f * mult;
        o.detune.value = (Math.random() - 0.5) * 4;
        const a = ctx.createGain();
        a.gain.value = amp;
        o.connect(a); a.connect(env);
        o.start(t);
        o.stop(t + dur + 0.05);
      });
    }

    let chordIdx = 0;
    let nextChord = ctx.currentTime + 1.5;
    function schedulePiano() {
      const horizon = ctx.currentTime + 6;
      while (nextChord < horizon) {
        const c = chords[chordIdx % chords.length];
        const t0 = nextChord;
        note(c.bass, t0, 0.16, 7.5);
        note(c.bass + 12, t0 + 0.04, 0.07, 6.5);
        const count = 3 + Math.floor(Math.random() * 3);
        let t = t0 + 0.6 + Math.random() * 0.6;
        for (let i = 0; i < count && t < t0 + CHORD_LEN - 0.8; i++) {
          const n = c.tones[Math.floor(Math.random() * c.tones.length)] + (Math.random() < 0.3 ? 12 : 0);
          note(n, t, 0.05 + Math.random() * 0.05, 3.5 + Math.random() * 1.5);
          t += 0.9 + Math.random() * 1.6;
        }
        chordIdx += 1;
        nextChord = t0 + CHORD_LEN;
      }
    }

    const run = () => { scheduleWaves(); schedulePiano(); };
    run();
    bgm.timers.push(setInterval(run, 1000));
  }

  function stopBgmNow() {
    bgm.timers.forEach((id) => clearInterval(id));
    bgm.timers = [];
    const ctx = audioCtx;
    const oldMaster = bgm.master;
    const oldNodes = bgm.nodes;
    bgm.master = null;
    bgm.nodes = [];
    bgm.type = 'off';
    if (!ctx || !oldMaster) return;
    const now = ctx.currentTime;
    try {
      oldMaster.gain.cancelScheduledValues(now);
      oldMaster.gain.setValueAtTime(oldMaster.gain.value, now);
      oldMaster.gain.linearRampToValueAtTime(0, now + 1.2);
    } catch (_) {}
    setTimeout(() => {
      oldNodes.forEach((n) => { try { if (n.stop) n.stop(); } catch (_) {} try { n.disconnect(); } catch (_) {} });
      try { oldMaster.disconnect(); } catch (_) {}
    }, 1400);
  }

  function startBgm(type) {
    const ctx = ensureAudioUnlocked();
    if (!ctx) return;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}
    stopBgmNow();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    bgm.master = master;
    bgm.type = type;
    if (type === 'brown') buildBrown(ctx, master);
    else buildOcean(ctx, master);
    master.gain.linearRampToValueAtTime(bgmTargetGain(), ctx.currentTime + 2.0);
  }

  function desiredBgmType() {
    if (bgm.previewing) return bgm.type;
    const type = state.settings.bgmType || 'off';
    if (type === 'off' || !timer.isRunning) return 'off';
    if (timer.phase !== 'focus' && !state.settings.bgmInBreak) return 'off';
    return type;
  }

  function syncBgm() {
    if (bgm.previewing) return;
    const want = desiredBgmType();
    if (want === bgm.type) return;
    if (want === 'off') stopBgmNow();
    else startBgm(want);
  }

  function applyBgmVolume() {
    if (!bgm.master || !audioCtx) return;
    bgm.master.gain.setTargetAtTime(bgmTargetGain(), audioCtx.currentTime, 0.1);
  }

  function previewBgm(type) {
    clearTimeout(bgm.previewTimer);
    if (!type || type === 'off') {
      bgm.previewing = false;
      syncBgm();
      return;
    }
    if (timer.isRunning && desiredBgmType() === type) return;
    bgm.previewing = true;
    startBgm(type);
    bgm.previewTimer = setTimeout(() => {
      bgm.previewing = false;
      if (desiredBgmType() !== bgm.type) {
        const want = desiredBgmType();
        if (want === 'off') stopBgmNow(); else startBgm(want);
      }
    }, 8000);
  }

  function setBgmType(type, fromUser) {
    state.settings.bgmType = type;
    state.settingsUpdatedAt = Date.now();
    saveAndSync();
    syncBgmControls();
    if (bgm.previewing) { clearTimeout(bgm.previewTimer); bgm.previewing = false; }
    syncBgm();
    if (fromUser && !timer.isRunning && type !== 'off') previewBgm(type);
  }

  function syncBgmControls() {
    const type = state.settings.bgmType || 'off';
    const sel = document.getElementById('bgmTypeSelect');
    if (sel) sel.value = type;
    const vol = Number(state.settings.bgmVolume ?? 60);
    const range = document.getElementById('bgmVolumeRange');
    if (range) range.value = vol;
    const lbl = document.getElementById('bgmVolumeLabel');
    if (lbl) lbl.textContent = `${vol}%`;
    const br = document.getElementById('bgmInBreakToggle');
    if (br) br.checked = !!state.settings.bgmInBreak;
    const btn = document.getElementById('bgmCycleBtn');
    if (btn) {
      btn.classList.toggle('bgm-on', type !== 'off');
      btn.title = `BGM: ${BGM_LABELS[type] || 'オフ'}（タップで切替）`;
    }
  }

  function triggerNotification(title, body) {
    showToast(`${title} — ${body}`);
    if (!state.settings.notifyEnabled) return;
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body, icon: './icon-192.png', silent: false });
      } catch (_) {}
    }
  }

  function requestNotificationPermissionIfNeeded() {
    if (!state.settings.notifyEnabled) return;
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }

  // ==================== DUAL-RING SVG DIAL & 7-SEGMENT DISPLAY ====================
  const outerSegElements = [];
  const innerSegElements = [];

  function polarToCartesian(cx, cy, r, angleDegFromTop) {
    const rad = ((angleDegFromTop - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  function buildAnnularSectorPath(cx, cy, rInner, rOuter, startAngle, endAngle) {
    const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
    const p2 = polarToCartesian(cx, cy, rOuter, endAngle);
    const p3 = polarToCartesian(cx, cy, rInner, endAngle);
    const p4 = polarToCartesian(cx, cy, rInner, startAngle);
    return [
      `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
      `A ${rOuter} ${rOuter} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
      `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
      `A ${rInner} ${rInner} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
      'Z'
    ].join(' ');
  }

  function initDualRingDial() {
    const ns = 'http://www.w3.org/2000/svg';
    const labelsGroup = document.getElementById('dialScaleLabels');
    const outerGroup = document.getElementById('outerMinuteSegments');
    const innerGroup = document.getElementById('innerSecondSegments');

    labelsGroup.innerHTML = '';
    outerGroup.innerHTML = '';
    innerGroup.innerHTML = '';
    outerSegElements.length = 0;
    innerSegElements.length = 0;

    for (let i = 0; i < 12; i++) {
      const val = String(i * 5).padStart(2, '0');
      const angle = i * 30;
      const pos = polarToCartesian(250, 250, 208, angle);
      const txt = document.createElementNS(ns, 'text');
      txt.setAttribute('x', pos.x.toFixed(1));
      txt.setAttribute('y', (pos.y + 5.5).toFixed(1));
      txt.setAttribute('text-anchor', 'middle');
      txt.textContent = val;
      labelsGroup.appendChild(txt);
    }

    for (let i = 0; i < 60; i++) {
      const aStart = i * 6 + 0.68;
      const aEnd = (i + 1) * 6 - 0.68;

      const outerPath = document.createElementNS(ns, 'path');
      outerPath.setAttribute('d', buildAnnularSectorPath(250, 250, 165, 189, aStart, aEnd));
      outerPath.setAttribute('fill', '#191d26');
      outerGroup.appendChild(outerPath);
      outerSegElements.push(outerPath);

      const innerStart = i * 6 + 0.78;
      const innerEnd = (i + 1) * 6 - 0.78;
      const innerPath = document.createElementNS(ns, 'path');
      innerPath.setAttribute('d', buildAnnularSectorPath(250, 250, 140, 159, innerStart, innerEnd));
      innerPath.setAttribute('fill', '#171b23');
      innerGroup.appendChild(innerPath);
      innerSegElements.push(innerPath);
    }
  }

  const SEG_POLYS = [
    '5,0 33,0 29,5 9,5',
    '34,2 38,6 38,31 34,32 31,29 31,7',
    '34,34 38,35 38,60 34,64 31,59 31,37',
    '9,61 29,61 33,66 5,66',
    '4,34 7,37 7,59 4,64 0,60 0,35',
    '4,2 7,7 7,29 4,32 0,31 0,6',
    '5,33 9,30 29,30 33,33 29,36 9,36'
  ];

  function renderSevenSegmentClock(minStr, secStr, isBreak) {
    const ns = 'http://www.w3.org/2000/svg';
    const container = document.getElementById('sevenSegDisplay');
    container.innerHTML = '';

    const chars = [...minStr.split(''), ':', ...secStr.split('')];
    const digitW = chars.length > 5 ? 32 : 38;
    const gap = chars.length > 5 ? 7 : 9;
    const colonW = 12;
    const scale = chars.length > 5 ? 0.84 : 1;

    let totalW = 0;
    chars.forEach((ch, idx) => {
      totalW += ch === ':' ? colonW : digitW;
      if (idx < chars.length - 1) totalW += gap;
    });

    let cursorX = -totalW / 2;
    const yOffset = -33 * scale;
    const litColor = isBreak ? '#d9fff0' : '#f3f7ff';
    const ghostColor = 'rgba(255, 255, 255, 0.048)';

    const wrapper = document.createElementNS(ns, 'g');
    wrapper.setAttribute('transform', 'skewX(-4)');

    chars.forEach((ch) => {
      if (ch === ':') {
        [18, 42].forEach((cy) => {
          const dot = document.createElementNS(ns, 'rect');
          dot.setAttribute('x', (cursorX + 3).toFixed(1));
          dot.setAttribute('y', (yOffset + cy * scale).toFixed(1));
          dot.setAttribute('width', (5.5 * scale).toFixed(1));
          dot.setAttribute('height', (5.5 * scale).toFixed(1));
          dot.setAttribute('rx', '1.2');
          dot.setAttribute('fill', litColor);
          wrapper.appendChild(dot);
        });
        cursorX += colonW + gap;
      } else {
        const mask = SEG_DIGITS[ch] || [0, 0, 0, 0, 0, 0, 0];
        const dg = document.createElementNS(ns, 'g');
        dg.setAttribute('transform', `translate(${cursorX.toFixed(1)}, ${yOffset.toFixed(1)}) scale(${scale})`);
        SEG_POLYS.forEach((pts, sIdx) => {
          const poly = document.createElementNS(ns, 'polygon');
          poly.setAttribute('points', pts);
          poly.setAttribute('fill', mask[sIdx] === 1 ? litColor : ghostColor);
          dg.appendChild(poly);
        });
        wrapper.appendChild(dg);
        cursorX += digitW + gap;
      }
    });

    container.appendChild(wrapper);
  }

  function truncateStr(s, maxLen) {
    if (!s) return '';
    return s.length > maxLen ? s.slice(0, maxLen) + '…' : s;
  }

  // ==================== YUME THEME IMAGES (background / character) ====================
  const YUME_BG_KEY = 'timer_yume_bg';
  const YUME_CHARA_KEY = 'timer_yume_chara';

  const YUME_COMPANION_PRESETS = {
    moon: {
      name: 'お月さまキキララ',
      src: './theme/chara.webp',
      medallion: false,
      greet: 'いっしょに星をあつめよう★',
      focus: ['いっしょにがんばろう★', 'いい調子だよ♪', 'えらいね♡', '星があつまってきたよ✦', 'ファイト〜！✧'],
      twilight: ['もうすぐゴールだよ★', 'あと少し！がんばって♡', '星空がきれいだよ✦'],
      break: ['ひとやすみしよう☕', 'おつかれさま♡', 'めをやすめてね🌙', 'ゆっくり深呼吸しよう✦']
    },
    kikilala: {
      name: 'キキララ',
      src: './theme/kikilala.jpg?v=23',
      medallion: true,
      greet: '星に願いをこめて応援するよ★',
      focus: ['ふたごの星が光ってるよ✦', 'いっしょにがんばろう★', 'きらきら集中できてるね♡', 'えらいね♪'],
      twilight: ['もうすぐゴールだよ★', 'あと少し！星が待ってるよ✦', 'がんばってる姿が素敵♡'],
      break: ['お月さまでひとやすみ🌙', 'おつかれさま♡', 'ふんわり深呼吸しよう✦']
    },
    mymelody: {
      name: 'マイメロディ',
      src: './theme/mymelody.jpg?v=23',
      medallion: true,
      greet: 'マイペースでいっしょにがんばろ♡',
      focus: ['がんばっててえらいね♡', 'マイペースでいいんだよ♪', 'メロディも応援してるよ🎀', 'いい調子だよ★'],
      twilight: ['あとちょっとだよ♡', 'ゴールまでもう少し♪', 'すっごくがんばったね✦'],
      break: ['いっしょにひとやすみしよ♡', 'お茶でも飲もうね☕', 'ゆっくり休んでね🎀']
    },
    kitty: {
      name: 'キティ',
      src: './theme/kitty.jpg?v=23',
      medallion: true,
      greet: 'リボンパワーで応援するよ🎀',
      focus: ['いっしょにがんばろう🎀', 'その調子！すごいね★', '星があつまってきたよ✦', 'キティも応援してるよ♡'],
      twilight: ['もうすぐゴールだよ🎀', 'あと少し！ファイト〜♡', 'キラキラ輝いてるよ★'],
      break: ['おつかれさま♡', 'ちょっと休憩しようね☕', 'リフレッシュしよう🎀']
    },
    cinnamon: {
      name: 'シナモロール',
      src: './theme/cinnamon.jpg?v=23',
      medallion: true,
      greet: '雲の上から応援してるよ☁️',
      focus: ['ふわふわ集中しよう☁️', 'いいペースだね♪', '雲の上から見てるよ★', 'とってもえらいね♡'],
      twilight: ['あと少しだよ☁️', 'ゴールまでふわっとがんばろ★', '空がきれいだよ✦'],
      break: ['ふわふわ休憩しよう☁️', 'おつかれさま♪', 'のんびり休んでね♡']
    },
    kuromi: {
      name: 'クロミ',
      src: './theme/kuromi.jpg?v=23',
      medallion: true,
      greet: 'アタイが見守ってやるよ✦',
      focus: ['その調子！カッコいいじゃん★', 'アタイがついてるからね♡', 'ガンガン進めよっ✦', 'やるじゃん！えらいよ♪'],
      twilight: ['あと少し、やりきろっ★', 'ラストスパートだぞ✦', 'ゴールは目の前だよ♡'],
      break: ['ちゃんと休めよな🌙', 'おつかれ！よくやったじゃん♡', '息抜きも大事だぜ✦']
    }
  };

  function getActiveCompanionKey() {
    let saved = null;
    try { saved = localStorage.getItem(YUME_CHARA_KEY); } catch (_) {}
    if (!saved) return 'moon';
    if (saved === 'data:,') return 'hidden';
    if (saved.startsWith('preset:')) {
      const k = saved.slice(7);
      return YUME_COMPANION_PRESETS[k] ? k : 'moon';
    }
    return 'custom';
  }

  function syncCompanionPickerUI() {
    const active = getActiveCompanionKey();
    document.querySelectorAll('.companion-btn').forEach((btn) => {
      const isMatch = btn.dataset.companion === active;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });
    const labelEl = document.getElementById('companionCurrentName');
    if (labelEl) {
      if (YUME_COMPANION_PRESETS[active]) {
        labelEl.textContent = YUME_COMPANION_PRESETS[active].name;
      } else if (active === 'hidden') {
        labelEl.textContent = '非表示';
      } else {
        labelEl.textContent = 'マイ写真';
      }
    }
  }

  function applyYumeImages() {
    const bgEl = document.getElementById('yumeBg');
    const charaEl = document.getElementById('ygChara');
    let customBg = null, customChara = null;
    try { customBg = localStorage.getItem(YUME_BG_KEY); customChara = localStorage.getItem(YUME_CHARA_KEY); } catch (_) {}

    if (bgEl) {
      if (customBg) {
        const probe = new Image();
        probe.onload = () => {
          bgEl.style.setProperty('--yume-bg-image', `url("${customBg}")`);
          bgEl.classList.add('has-image');
        };
        probe.onerror = () => {
          bgEl.style.removeProperty('--yume-bg-image');
          bgEl.classList.remove('has-image');
        };
        probe.src = customBg;
      } else {
        bgEl.style.removeProperty('--yume-bg-image');
        bgEl.classList.remove('has-image');
      }
    }
    if (charaEl) {
      const wrap = document.getElementById('ygCharaWrap') || charaEl;
      const activeKey = getActiveCompanionKey();
      if (activeKey === 'hidden') {
        wrap.classList.add('hidden');
        charaEl.classList.remove('is-medallion');
      } else if (YUME_COMPANION_PRESETS[activeKey]) {
        const preset = YUME_COMPANION_PRESETS[activeKey];
        wrap.classList.remove('hidden');
        wrap.setAttribute('aria-label', `${preset.name}（タップするとぴょんと跳ねます）`);
        charaEl.classList.toggle('is-medallion', Boolean(preset.medallion));
        charaEl.onerror = () => wrap.classList.add('hidden');
        charaEl.src = preset.src;
      } else {
        wrap.classList.remove('hidden');
        wrap.setAttribute('aria-label', 'おともキャラ（タップするとぴょんと跳ねます）');
        charaEl.classList.remove('is-medallion');
        charaEl.onerror = () => wrap.classList.add('hidden');
        charaEl.src = customChara || './theme/chara.webp';
      }
    }
    syncCompanionPickerUI();
  }

  function readImageForTheme(file, maxSide, keepAlpha) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(keepAlpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.86));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
      img.src = url;
    });
  }

  // iPhone のホーム画面アプリで、連打・ピンチによる拡大を防ぐ
  (function preventIosZoom() {
    ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) =>
      document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
    document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
    let lastTouchEnd = 0;
    document.addEventListener('touchend', (e) => {
      const now = Date.now();
      if (now - lastTouchEnd <= 320) {
        const t = e.target;
        const tappable = t && t.closest && t.closest('button, a, input, select, textarea, label, [role="button"], #ygCharaWrap');
        if (tappable) {
          // ボタンなどは2回目のタップも効くようにしつつ、ズームだけ止める
          e.preventDefault();
          if (!/^(INPUT|SELECT|TEXTAREA)$/.test(tappable.tagName)) tappable.click();
        } else {
          e.preventDefault();
        }
      }
      lastTouchEnd = now;
    }, { passive: false });
  })();

  // 勉強が終わったときのお祝い：星のシャワー＋キキララが跳ねる
  function celebrateStarShower() {
    const old = document.querySelector('.star-shower');
    if (old) old.remove();
    const layer = document.createElement('div');
    layer.className = 'star-shower';
    const gems = ['#gemPink', '#gemGold', '#gemLav', '#gemAqua', '#gemRose', '#glint'];
    const NS = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < 46; i++) {
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '-7 -7 14 14');
      svg.setAttribute('class', 'shower-star');
      const u = document.createElementNS(NS, 'use');
      u.setAttribute('href', gems[i % gems.length]);
      svg.appendChild(u);
      const size = 16 + Math.random() * 22;
      svg.style.width = `${size}px`;
      svg.style.height = `${size}px`;
      svg.style.left = `${Math.random() * 100}%`;
      svg.style.setProperty('--drift', `${(Math.random() * 2 - 1) * 60}px`);
      svg.style.setProperty('--spin', `${Math.round((Math.random() * 2 - 1) * 540)}deg`);
      svg.style.animationDuration = `${(2.4 + Math.random() * 1.8).toFixed(2)}s`;
      svg.style.animationDelay = `${(Math.random() * 1.6).toFixed(2)}s`;
      layer.appendChild(svg);
    }
    document.body.appendChild(layer);
    const wrap = document.getElementById('ygCharaWrap');
    if (wrap) [0, 950, 1900].forEach((t) => setTimeout(() => wrap.click(), t));
    setTimeout(() => layer.remove(), 6500);
  }
  window.celebrateStarShower = celebrateStarShower;

  // キャラクターの応援吹き出しを表示
  let charaSpeechTimer = null;
  function showCharaSpeech(text, durationMs = 2400) {
    const el = document.getElementById('ygCharaSpeech');
    if (!el) return;
    el.textContent = text;
    el.classList.add('is-visible');
    clearTimeout(charaSpeechTimer);
    charaSpeechTimer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, durationMs);
  }

  // おともキャラをタップすると、ぴょんと跳ねて星がはじける＋キャラ別応援メッセージ
  function bindYumeCharaTap() {
    const wrap = document.getElementById('ygCharaWrap');
    if (!wrap) return;

    wrap.addEventListener('click', (e) => {
      e.stopPropagation();
      wrap.classList.remove('is-tapped');
      void wrap.offsetWidth;
      wrap.classList.add('is-tapped');
      playTinyStarChime();

      if (e.isTrusted) {
        const key = getActiveCompanionKey();
        const preset = YUME_COMPANION_PRESETS[key] || YUME_COMPANION_PRESETS.moon;
        const pool = timer.phase === 'break'
          ? preset.break
          : (document.body.classList.contains('yume-twilight') ? preset.twilight : preset.focus);
        showCharaSpeech(pool[Math.floor(Math.random() * pool.length)], 2200);
      }

      const burst = ['★', '♡', '✦', '★', '✧', '♡', '★'];
      burst.forEach((ch, i) => {
        const b = document.createElement('span');
        b.className = 'yc-burst';
        b.textContent = ch;
        const ang = (-150 + (120 / (burst.length - 1)) * i) * Math.PI / 180;
        const dist = 46 + Math.random() * 26;
        b.style.setProperty('--bx', `${Math.cos(ang) * dist}px`);
        b.style.setProperty('--by', `${Math.sin(ang) * dist}px`);
        b.style.color = ['#ffd6ea', '#f7a6cc', '#fff3b0', '#cfe6ff', '#e5d2ff'][i % 5];
        wrap.appendChild(b);
        setTimeout(() => b.remove(), 1000);
      });
      setTimeout(() => wrap.classList.remove('is-tapped'), 900);
    });
  }

  function bindYumeImageSettings() {
    bindYumeCharaTap();
    const pick = (inputId, key, maxSide, keepAlpha, label) => {
      const input = document.getElementById(inputId);
      if (!input) return;
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        try {
          const dataUrl = await readImageForTheme(file, maxSide, keepAlpha);
          localStorage.setItem(key, dataUrl);
          applyYumeImages();
          showToast(`${label}を変更しました`);
        } catch (_) {
          showToast('画像を保存できませんでした（もう少し小さい画像を選んでください）');
        }
      });
    };
    pick('yumeBgInput', YUME_BG_KEY, 1400, false, '背景');
    pick('yumeCharaInput', YUME_CHARA_KEY, 720, true, 'キャラクター');
    document.querySelectorAll('.companion-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.companion;
        if (!key || !YUME_COMPANION_PRESETS[key]) return;
        try {
          if (key === 'moon') localStorage.removeItem(YUME_CHARA_KEY);
          else localStorage.setItem(YUME_CHARA_KEY, `preset:${key}`);
        } catch (_) {}
        applyYumeImages();
        const preset = YUME_COMPANION_PRESETS[key];
        showToast(`おともキャラを「${preset.name}」にしました`);
        const wrap = document.getElementById('ygCharaWrap');
        if (wrap) {
          wrap.classList.remove('is-tapped');
          void wrap.offsetWidth;
          wrap.classList.add('is-tapped');
          setTimeout(() => wrap.classList.remove('is-tapped'), 900);
        }
        playTinyStarChime();
        showCharaSpeech(preset.greet, 2500);
      });
    });
    document.getElementById('yumeResetBtn')?.addEventListener('click', () => {
      try { localStorage.removeItem(YUME_BG_KEY); localStorage.removeItem(YUME_CHARA_KEY); } catch (_) {}
      applyYumeImages();
      showToast('きせかえ画像を元に戻しました');
    });
    document.getElementById('yumeCharaHideBtn')?.addEventListener('click', () => {
      try { localStorage.setItem(YUME_CHARA_KEY, 'data:,'); } catch (_) {}
      applyYumeImages();
      showToast('キャラクターを非表示にしました');
    });
  }

  // ==================== YUME DREAMY SKY MAGIC & TAP STARDUST ====================
  function initYumeSkyMagic() {
    const host = document.getElementById('yumeSkyMagic');
    if (!host || host.dataset.built) return;
    host.dataset.built = '1';

    const frag = document.createDocumentFragment();
    const bokehColors = [
      'rgba(255, 206, 236, 0.62)',
      'rgba(222, 198, 255, 0.58)',
      'rgba(196, 232, 255, 0.58)',
      'rgba(255, 240, 192, 0.56)',
      'rgba(255, 224, 244, 0.60)'
    ];
    for (let i = 0; i < 16; i++) {
      const orb = document.createElement('span');
      orb.className = 'yume-bokeh';
      const size = 16 + ((i * 11) % 32);
      const dur = 11 + ((i * 3.1) % 9);
      orb.style.width = `${size}px`;
      orb.style.height = `${size}px`;
      orb.style.left = `${3 + ((i * 6.7 + (i % 3) * 5) % 93)}%`;
      orb.style.top = `${12 + ((i * 12.7) % 80)}%`;
      orb.style.setProperty('--bk-col', bokehColors[i % bokehColors.length]);
      orb.style.setProperty('--dur', `${dur.toFixed(1)}s`);
      orb.style.setProperty('--delay', `${(-((i * 1.9) % dur)).toFixed(1)}s`);
      orb.style.setProperty('--op', (0.58 + (i % 4) * 0.09).toFixed(2));
      orb.style.setProperty('--dx', `${((i % 2 === 0 ? 1 : -1) * (12 + (i * 5) % 18))}px`);
      frag.appendChild(orb);
    }

    // 大・中・小・極小の星くずをバランスよく配置
    const starGlyphsBig = ['✦', '✧', '★', '✦', '♡'];
    const starGlyphsSmall = ['✦', '✧', '⋆', '★', '♡', '·'];
    const starColors = ['#ffffff', '#fff6c4', '#ffe0f2', '#e8dbff', '#daf0ff'];
    const addSkyStar = (idx, total, minPx, maxPx, glyphs, offsetSeed) => {
      const mote = document.createElement('span');
      mote.className = 'yume-star-mote';
      mote.textContent = glyphs[idx % glyphs.length];
      const dur = 2.2 + (((idx + offsetSeed) * 0.43) % 2.6);
      mote.style.left = `${2 + (((idx * 7.3 + offsetSeed * 13.1 + (idx % 4) * 3.7)) % 95)}%`;
      mote.style.top = `${3 + (((idx * 9.7 + offsetSeed * 5.3 + (idx % 3) * 4.1)) % 88)}%`;
      const span = Math.max(1, maxPx - minPx + 1);
      mote.style.fontSize = `${minPx + ((idx * 3 + offsetSeed) % span)}px`;
      mote.style.setProperty('--sm-col', starColors[(idx + offsetSeed) % starColors.length]);
      mote.style.setProperty('--dur', `${dur.toFixed(1)}s`);
      mote.style.setProperty('--delay', `${(-(((idx + offsetSeed) * 0.67) % dur)).toFixed(2)}s`);
      frag.appendChild(mote);
    };
    for (let i = 0; i < 7; i++) addSkyStar(i, 7, 18, 24, starGlyphsBig, 1);
    for (let i = 0; i < 14; i++) addSkyStar(i, 14, 11, 15, starGlyphsBig, 4);
    for (let i = 0; i < 28; i++) addSkyStar(i, 28, 5, 9, starGlyphsSmall, 9);

    const shooters = [
      { left: '8%', top: '10%', dur: '9s', delay: '1.2s' },
      { left: '44%', top: '6%', dur: '11.5s', delay: '4.8s' },
      { left: '22%', top: '22%', dur: '13.5s', delay: '8.4s' },
      { left: '58%', top: '16%', dur: '15s', delay: '11.8s' }
    ];
    shooters.forEach((s) => {
      const sh = document.createElement('span');
      sh.className = 'yume-shooting-star';
      sh.style.left = s.left;
      sh.style.top = s.top;
      sh.style.setProperty('--dur', s.dur);
      sh.style.setProperty('--delay', s.delay);
      frag.appendChild(sh);
    });

    // 空をひらひら舞うパステル蝶々（5羽）
    const skyButterflies = [
      { left: '12%', top: '30%', size: 26, c1: '#ffd0ec', c2: '#e2ccff', dur: '16s', delay: '-2s', dx: '52px' },
      { left: '78%', top: '24%', size: 22, c1: '#cceaff', c2: '#ffd4ec', dur: '19s', delay: '-7s', dx: '-48px' },
      { left: '22%', top: '68%', size: 18, c1: '#fff4be', c2: '#ffd0ec', dur: '15s', delay: '-11s', dx: '42px' },
      { left: '84%', top: '62%', size: 24, c1: '#e4ccff', c2: '#cceaff', dur: '21s', delay: '-4s', dx: '-44px' },
      { left: '48%', top: '16%', size: 16, c1: '#ffffff', c2: '#ffd8f0', dur: '17s', delay: '-9s', dx: '36px' }
    ];
    skyButterflies.forEach((b) => {
      const wrap = document.createElement('span');
      wrap.className = 'yume-sky-butterfly';
      wrap.style.left = b.left;
      wrap.style.top = b.top;
      wrap.style.width = `${b.size}px`;
      wrap.style.setProperty('--dur', b.dur);
      wrap.style.setProperty('--delay', b.delay);
      wrap.style.setProperty('--dx', b.dx);
      wrap.innerHTML = `<svg viewBox="-22 -16 44 34" aria-hidden="true">`
        + `<path d="M 0 0 C -8 -14 -20 -12 -18 -2 C -16 4 -8 4 0 1 Z" fill="${b.c1}" stroke="#ffffff" stroke-width="1.2" opacity="0.92"/>`
        + `<path d="M 0 1 C -10 2 -14 10 -8 13 C -3 15 0 8 0 2 Z" fill="${b.c2}" stroke="#ffffff" stroke-width="1" opacity="0.9"/>`
        + `<path d="M 0 0 C 8 -14 20 -12 18 -2 C 16 4 8 4 0 1 Z" fill="${b.c1}" stroke="#ffffff" stroke-width="1.2" opacity="0.92"/>`
        + `<path d="M 0 1 C 10 2 14 10 8 13 C 3 15 0 8 0 2 Z" fill="${b.c2}" stroke="#ffffff" stroke-width="1" opacity="0.9"/>`
        + `<ellipse cx="0" cy="2" rx="1.4" ry="5.2" fill="#ffffff"/>`
        + `</svg>`;
      frag.appendChild(wrap);
    });

    host.appendChild(frag);
  }

  function bindYumeTapStardust() {
    if (!document.body || document.body.dataset.yumeTapBound) return;
    document.body.dataset.yumeTapBound = '1';
    const glyphs = ['✦', '✧', '♡', '★'];
    const colors = ['#ff9fd2', '#c8a8ff', '#92d2ff', '#ffe08a', '#ffffff'];
    let lastTapAt = 0;

    document.addEventListener('pointerdown', (e) => {
      if (typeof e.clientX !== 'number' || typeof e.clientY !== 'number') return;
      if (e.target && e.target.closest && e.target.closest('#ygCharaWrap')) return;
      const now = Date.now();
      if (now - lastTapAt < 140) return;
      lastTapAt = now;

      for (let i = 0; i < 3; i++) {
        const sp = document.createElement('span');
        sp.className = 'yume-tap-mote';
        sp.textContent = glyphs[(now + i) % glyphs.length];
        sp.style.left = `${e.clientX}px`;
        sp.style.top = `${e.clientY}px`;
        sp.style.fontSize = `${11 + (i % 3) * 2}px`;
        sp.style.color = colors[(now + i * 2) % colors.length];
        const tx = ((i - 1) * 18) + Math.round((Math.random() - 0.5) * 16);
        const ty = -(18 + Math.round(Math.random() * 26));
        sp.style.setProperty('--tx', `${tx}px`);
        sp.style.setProperty('--ty', `${ty}px`);
        document.body.appendChild(sp);
        setTimeout(() => sp.remove(), 820);
      }
    }, { passive: true });
  }

  // ==================== YUME HOURGLASS & MAGIC STAR PHYSICS ====================
  const hourglassStars = {
    top: [],
    bottom: [],
    bottomPos: [],
    lastTop: -1,
    lastBot: -1,
    flavorKey: '',
    currentPalette: ['#gemPink', '#gemGold', '#gemLav', '#gemAqua', '#gemRose']
  };

  function hexToHue(hex) {
    if (!hex || typeof hex !== 'string') return null;
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return null;
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    if (d < 0.04) return null;
    let h = 0;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return ((h * 60) + 360) % 360;
  }

  function getFlavorPaletteForColor(hexColor, isBreak) {
    if (isBreak) {
      return { key: 'night', gems: ['#gemAqua', '#gemLav', '#gemGold', '#gemCream', '#gemAqua'] };
    }
    const h = hexToHue(hexColor);
    if (h === null) {
      return { key: 'rainbow', gems: ['#gemPink', '#gemGold', '#gemLav', '#gemAqua', '#gemRose'] };
    }
    if (h >= 315 || h < 20) {
      return { key: 'berry', gems: ['#gemPink', '#gemRose', '#gemCream', '#gemPink', '#gemGold'] };
    }
    if (h >= 20 && h < 75) {
      return { key: 'peach', gems: ['#gemPeach', '#gemGold', '#gemCream', '#gemRose', '#gemPeach'] };
    }
    if (h >= 75 && h < 175) {
      return { key: 'mint', gems: ['#gemMint', '#gemAqua', '#gemCream', '#gemMint', '#gemGold'] };
    }
    if (h >= 175 && h < 245) {
      return { key: 'soda', gems: ['#gemAqua', '#gemMint', '#gemCream', '#gemAqua', '#gemLav'] };
    }
    return { key: 'lavender', gems: ['#gemLav', '#gemPink', '#gemCream', '#gemLav', '#gemAqua'] };
  }

  function getPrimaryGemForColor(hexColor) {
    const pal = getFlavorPaletteForColor(hexColor, false);
    return pal.gems[0] || '#gemPink';
  }

  function emitWaistSparkles() {
    const container = document.getElementById('ygNeckSparkles');
    if (!container || container.childElementCount > 10) return;
    const NS = 'http://www.w3.org/2000/svg';
    const count = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const g = document.createElementNS(NS, 'use');
      g.setAttribute('href', i === 0 ? '#glint' : '#ygStar');
      g.setAttribute('class', 'yg-neck-spark');
      g.setAttribute('fill', ['#ffffff', '#fff3c4', '#ffd8ee', '#d6efff'][Math.floor(Math.random() * 4)]);
      const side = (Math.random() < 0.5 ? -1 : 1);
      const nx = side * (8 + Math.random() * 14);
      const ny = (Math.random() * 2 - 1.2) * 12;
      g.style.setProperty('--nx', `${nx.toFixed(1)}px`);
      g.style.setProperty('--ny', `${ny.toFixed(1)}px`);
      g.style.animationDelay = `${(i * 0.08).toFixed(2)}s`;
      container.appendChild(g);
      setTimeout(() => g.remove(), 1050);
    }
  }

  function emitLandingSparkle(x, y) {
    const container = document.getElementById('ygLandSparkles');
    if (!container || container.childElementCount > 10) return;
    const NS = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < 2; i++) {
      const sp = document.createElementNS(NS, 'use');
      sp.setAttribute('href', '#glint');
      sp.setAttribute('class', 'yg-land-spark');
      const ldx = (i === 0 ? -1 : 1) * (8 + Math.random() * 10);
      const ldy = -(6 + Math.random() * 10);
      sp.style.setProperty('--lx', `${x.toFixed(1)}px`);
      sp.style.setProperty('--ly', `${y.toFixed(1)}px`);
      sp.style.setProperty('--ldx', `${ldx.toFixed(1)}px`);
      sp.style.setProperty('--ldy', `${ldy.toFixed(1)}px`);
      container.appendChild(sp);
      setTimeout(() => sp.remove(), 800);
    }
  }

  function updateSkyProgression(r, isBreak) {
    if (isBreak) {
      document.body.classList.add('yume-night');
      document.body.classList.remove('yume-sky-mid', 'yume-twilight');
      return;
    }
    document.body.classList.remove('yume-night');
    const started = timer.isRunning || timer.remainingSec < timer.phaseDurationSec;
    const isTwilight = started && (timer.remainingSec <= 300 || r <= 0.15);
    const isMid = started && !isTwilight && r <= 0.55;
    document.body.classList.toggle('yume-twilight', isTwilight);
    document.body.classList.toggle('yume-sky-mid', isMid);
  }

  function renderHourglass(minStr, secStr, isBreak) {
    const svg = document.getElementById('hourglassSvg');
    if (!svg) return;
    const total = Math.max(1, timer.phaseDurationSec || 1);
    const r = Math.max(0, Math.min(1, timer.remainingSec / total)); // remaining ratio
    const NS = 'http://www.w3.org/2000/svg';
    const topField = document.getElementById('ygTopStarField');
    const botField = document.getElementById('ygBottomStarField');
    const stream = document.getElementById('ygStream');

    const selectedExam = getSelectedExam();
    const flavor = getFlavorPaletteForColor(selectedExam ? selectedExam.color : null, isBreak);
    hourglassStars.currentPalette = flavor.gems;
    const pickGem = () => {
      const g = hourglassStars.currentPalette;
      return g[Math.floor(Math.random() * g.length)];
    };

    if (!topField.dataset.built) {
      const TOP_D = 'M 89.2 70 C 58 74 53.2 112 60.4 138 C 70 170 115.6 182 122.8 203 L 137.2 203 C 144.4 182 190 170 199.6 138 C 206.8 112 202 74 170.8 70 Z';
      const ctx = document.createElement('canvas').getContext('2d');
      const bulb = new Path2D(TOP_D);
      const inside = (x, y, m) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].every(([dx, dy]) => ctx.isPointInPath(bulb, x + dx, y + dy));
      const pts = [];
      const step = 11.4;
      for (let row = 0, y = 199; y >= 81; row++, y -= step * 0.86) {
        for (let x = 53 + (row % 2) * step / 2; x <= 207; x += step) {
          const jx = x + (Math.random() - 0.5) * 4.4;
          const jy = y + (Math.random() - 0.5) * 4.4;
          const m = jy > 184 ? 2.2 : 4.8;
          if (inside(jx, jy, m)) pts.push({ x: jx, y: jy });
        }
      }
      const topOrder = pts.slice().sort((p, q) => (q.y + 0.32 * Math.abs(q.x - 130)) - (p.y + 0.32 * Math.abs(p.x - 130)));
      const botPts = pts.map((p) => ({ x: p.x + (Math.random() - 0.5) * 2.2, y: 406 - p.y }));
      const botOrder = botPts.sort((p, q) => (q.y - 0.32 * Math.abs(q.x - 130)) - (p.y - 0.32 * Math.abs(p.x - 130)));

      // 大きい星・中くらいの星・小さい星・ちび星を自然にミックス
      const pickStarScale = (idx) => {
        const mod = (idx * 7 + (idx % 3)) % 10;
        if (mod < 2) return 1.82 + Math.random() * 0.32;       // 大きい星
        if (mod < 5) return 1.24 + Math.random() * 0.34;       // 中くらいの星
        if (mod < 8) return 0.78 + Math.random() * 0.30;       // 小さい星
        return 0.50 + Math.random() * 0.22;                    // 極小こんぺいとう星
      };

      const mkTop = (p, idx) => {
        const u = document.createElementNS(NS, 'use');
        u.dataset.slot = String(idx % 5);
        u.setAttribute('href', flavor.gems[idx % 5]);
        u.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${Math.round(Math.random() * 72 - 36)}) scale(${pickStarScale(idx).toFixed(2)})`);
        topField.appendChild(u);
        return u;
      };
      // 下の星は<g>で位置固定し、中の<use>がぷるんとバウンドできるようにする
      const mkBot = (p, idx) => {
        const g = document.createElementNS(NS, 'g');
        g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${Math.round(Math.random() * 72 - 36)}) scale(${pickStarScale(idx + 3).toFixed(2)})`);
        const u = document.createElementNS(NS, 'use');
        u.dataset.slot = String((idx * 3 + 1) % 5);
        u.setAttribute('href', flavor.gems[(idx * 3 + 1) % 5]);
        g.appendChild(u);
        botField.appendChild(g);
        return { wrap: g, star: u };
      };

      hourglassStars.top = topOrder.map((p, idx) => mkTop(p, idx));
      hourglassStars.bottom = botOrder.map((p, idx) => mkBot(p, idx));
      hourglassStars.bottomPos = botOrder;
      hourglassStars.lastTop = -1;
      hourglassStars.lastBot = 0;
      hourglassStars.flavorKey = flavor.key;

      for (let i = 0; i < 10; i++) {
        const g = document.createElementNS(NS, 'use');
        g.setAttribute('href', '#glint');
        g.setAttribute('class', 'yg-glint-tw yg-glint-top');
        g.dataset.idx = String(Math.floor(Math.random() * topOrder.length));
        const p = topOrder[Number(g.dataset.idx)];
        const gs = [0.65, 0.95, 1.35][i % 3];
        g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${(p.y - 2).toFixed(1)}) scale(${gs})`);
        g.style.animationDelay = `${(-Math.random() * 3).toFixed(2)}s`;
        topField.appendChild(g);
      }
      topField.dataset.built = '1';
    }

    const starTotal = hourglassStars.top.length;
    const nTop = Math.round(starTotal * r);
    const nBot = starTotal - nTop;

    // 科目変更・休憩切替で星のフレーバー配色をチェンジ
    if (hourglassStars.flavorKey !== flavor.key) {
      hourglassStars.top.forEach((u) => {
        u.setAttribute('href', flavor.gems[Number(u.dataset.slot) % flavor.gems.length]);
      });
      hourglassStars.bottom.forEach(({ star }) => {
        star.setAttribute('href', flavor.gems[Number(star.dataset.slot) % flavor.gems.length]);
      });
      svg.classList.add('is-flavor-shift');
      setTimeout(() => svg.classList.remove('is-flavor-shift'), 680);
      hourglassStars.flavorKey = flavor.key;
    }

    // 残り時間に応じた空の移ろい（朝焼けピンク→ラベンダー→トワイライト→夜空）
    updateSkyProgression(r, isBreak);

    if (nTop !== hourglassStars.lastTop) {
      const prevBot = hourglassStars.lastBot >= 0 ? hourglassStars.lastBot : 0;
      hourglassStars.top.forEach((u, i) => { u.style.display = i < nTop ? '' : 'none'; });
      hourglassStars.bottom.forEach(({ wrap, star }, i) => {
        const visible = i < nBot;
        wrap.style.display = visible ? '' : 'none';
        if (visible && i >= prevBot && timer.isRunning && (nBot - prevBot) <= 4) {
          star.classList.remove('yg-star-pop');
          void star.getBoundingClientRect();
          star.classList.add('yg-star-pop');
          const pos = hourglassStars.bottomPos[i];
          if (pos) emitLandingSparkle(pos.x, pos.y);
        }
      });
      topField.querySelectorAll('.yg-glint-top').forEach((g) => { g.style.display = Number(g.dataset.idx) < nTop ? '' : 'none'; });
      hourglassStars.lastTop = nTop;
      hourglassStars.lastBot = nBot;
    }

    // 大小さまざまな星が落ちてくる＋くびれでの星屑きらめき＆着地バウンド
    if (!stream.dataset.built) {
      const fallSizes = [2.15, 1.38, 0.88, 1.72, 0.68];
      for (let i = 0; i < fallSizes.length; i++) {
        const u = document.createElementNS(NS, 'use');
        u.setAttribute('href', pickGem());
        u.setAttribute('class', 'yg-fall yg-fall-one');
        u.style.setProperty('--dx', `${(Math.random() * 2 - 1) * 8}px`);
        u.style.setProperty('--sx', `${((i % 3) - 1) * 1.4}px`);
        u.style.setProperty('--s', String(fallSizes[i]));
        u.style.setProperty('--spin', `${(i % 2 ? -1 : 1) * (170 + i * 24)}deg`);
        u.style.animationDuration = `${(2.45 + (i % 3) * 0.25).toFixed(2)}s`;
        u.style.animationDelay = `${(-i * 0.56).toFixed(2)}s`;
        u.addEventListener('animationiteration', () => {
          u.setAttribute('href', pickGem());
          u.style.setProperty('--dx', `${(Math.random() * 2 - 1) * 8}px`);
          if (i < 3 && timer.isRunning && hourglassStars.lastTop > 0) {
            emitWaistSparkles();
            const curBotIdx = Math.min(Math.max(0, hourglassStars.lastBot), hourglassStars.bottomPos.length - 1);
            const lp = hourglassStars.bottomPos[curBotIdx];
            if (lp) emitLandingSparkle(lp.x, lp.y);
          }
        });
        stream.appendChild(u);
      }
      stream.dataset.built = '1';
    }
    const landing = hourglassStars.bottomPos[Math.min(nBot, starTotal - 1)];
    const fallLen = Math.max(14, (landing ? landing.y : 330) - 203 - 4);
    stream.style.setProperty('--fall', `${fallLen.toFixed(1)}px`);
    stream.classList.toggle('is-flowing', !!timer.isRunning && nTop > 0);

    const stage = document.getElementById('yumeStage');
    stage.classList.toggle('is-break', isBreak);
    stage.classList.toggle('is-running', !!timer.isRunning);

    const minEl = document.getElementById('ygMin');
    const secEl = document.getElementById('ygSec');
    if (minEl && secEl) {
      minEl.textContent = minStr;
      secEl.textContent = secStr;
    } else {
      document.getElementById('ygTime').textContent = `${minStr}:${secStr}`;
    }

    const subjDot = document.getElementById('ygSubjectDot');
    if (subjDot && selectedExam && selectedExam.color && !isBreak) {
      subjDot.style.setProperty('--subject-dot-color', selectedExam.color);
    }
    const subj = document.getElementById('svgSubjectLabel');
    document.getElementById('ygSubject').textContent = isBreak ? '休憩タイム' : (subj ? subj.textContent : '');
    document.getElementById('ygSet').textContent = `${isBreak ? 'BREAK' : 'FOCUS'} · SET ${timer.currentSet}/${timer.totalSets}`;
    const cap = document.getElementById('svgTaskCaption');
    document.getElementById('ygCaption').textContent = cap ? cap.textContent : '';
  }

  // ==================== DREAMY WATERCOLOR SANRIO ART & AUTO-IMAGE SUPPORT ====================

  // Nano Banana 生成の高鮮明ゆめかわ5キャラ（すべて theme/ フォルダ内に800x800保存済み）
  const SANRIO_IMG_SRCS = {
    kuromi:   './theme/kuromi.jpg?v=23',
    mymelody: './theme/mymelody.jpg?v=23',
    kitty:    './theme/kitty.jpg?v=23',
    cinnamon: './theme/cinnamon.jpg?v=23',
    kikilala: './theme/kikilala.jpg?v=23'
  };
  const SANRIO_IMG_POS = {
    kuromi:   '50% 50%',
    mymelody: '50% 50%',
    kitty:    '50% 50%',
    cinnamon: '50% 50%',
    kikilala: '50% 50%'
  };
  const sanrioImgReady = { ...SANRIO_IMG_SRCS };

  function probeSanrioCustomImages() {
    // すでに theme/*.jpg を直接初期登録済み
  }

  // 100x100 キャンバス：添付5枚の正確な縦横比（横広のもちもち顔・大きな耳・リボン位置・体つき）を忠実再現
  const SANRIO_ART_PATHS = {
    // 1. クロミ（添付1枚目：大きく開いたひし形耳＋先端丸玉・横広のM字白顔・大きめピンクどくろ・2本まつげ・ピンク玉3つの襟）
    kuromi:
      // 大きく外へ開いた左右のひし形ずきん耳＋先端の濃い丸玉
      '<path d="M22 49 L9 39 L12 14 L38 34 Z" fill="#4f4944" stroke="#342d28" stroke-width="2.8" stroke-linejoin="round"/>'
      + '<circle cx="11" cy="13" r="5.3" fill="#4f4944" stroke="#342d28" stroke-width="2.6"/>'
      + '<path d="M78 49 L91 39 L88 14 L62 34 Z" fill="#4f4944" stroke="#342d28" stroke-width="2.8" stroke-linejoin="round"/>'
      + '<circle cx="89" cy="13" r="5.3" fill="#4f4944" stroke="#342d28" stroke-width="2.6"/>'
      // 横広でふっくらしたチャコールずきん
      + '<ellipse cx="50" cy="57" rx="33" ry="24.5" fill="#4f4944" stroke="#342d28" stroke-width="2.8"/>'
      // ギザギザ襟＋ピンク丸玉3つ（ずきんの下）
      + '<path d="M28 77 L34 86 L43 80 L50 88 L57 80 L66 86 L72 77 Z" fill="#4f4944" stroke="#342d28" stroke-width="2.4" stroke-linejoin="round"/>'
      + '<circle cx="34" cy="86.5" r="3.2" fill="#f7a4c2" stroke="#342d28" stroke-width="1.8"/>'
      + '<circle cx="50" cy="88.5" r="3.2" fill="#f7a4c2" stroke="#342d28" stroke-width="1.8"/>'
      + '<circle cx="66" cy="86.5" r="3.2" fill="#f7a4c2" stroke="#342d28" stroke-width="1.8"/>'
      // 横広で平べったいもちもち白顔（おでこV字カット）
      + '<path d="M23.5 62.5 C23.5 51.5 31.5 47.5 38.5 50.2 C43 52 47 54.5 50 57.5 C53 54.5 57 52 61.5 50.2 C68.5 47.5 76.5 51.5 76.5 62.5 C76.5 73.5 65 79.5 50 79.5 C35 79.5 23.5 73.5 23.5 62.5 Z" fill="#ffffff" stroke="#342d28" stroke-width="2.5" stroke-linejoin="round"/>'
      // 大きめピンクどくろ（縦楕円目＆3本歯）
      + '<g transform="translate(50 43)">'
      + '<path d="M-9.2 -0.8 C-9.2 -8 9.2 -8 9.2 -0.8 C9.2 3.2 6.8 5.2 4.8 5.8 L4.8 8.4 L2 8.4 L2 6.4 L0 6.4 L0 8.4 L-2 8.4 L-2 6.4 L-4.8 6.4 L-4.8 5.8 C-6.8 5.2 -9.2 3.2 -9.2 -0.8 Z" fill="#f6a2c0"/>'
      + '<ellipse cx="-3.5" cy="-0.4" rx="1.8" ry="2.7" fill="#4f4944"/>'
      + '<ellipse cx="3.5" cy="-0.4" rx="1.8" ry="2.7" fill="#4f4944"/>'
      + '</g>'
      // 目の下の淡ピンクチーク
      + '<ellipse cx="29.5" cy="70" rx="5.2" ry="3.2" fill="#ffd2df"/>'
      + '<ellipse cx="70.5" cy="70" rx="5.2" ry="3.2" fill="#ffd2df"/>'
      // 広め配置の縦楕円おめめ＋外側の上向き2本まつげ
      + '<ellipse cx="34.5" cy="63" rx="3.9" ry="5.3" fill="#342d28"/>'
      + '<path d="M31.6 58.6 L29.2 55.2 M34 57.8 L33.2 54.4" stroke="#342d28" stroke-width="2" stroke-linecap="round"/>'
      + '<ellipse cx="65.5" cy="63" rx="3.9" ry="5.3" fill="#342d28"/>'
      + '<path d="M68.4 58.6 L70.8 55.2 M66 57.8 L66.8 54.4" stroke="#342d28" stroke-width="2" stroke-linecap="round"/>'
      // ピンクの丸鼻＆にっこり口
      + '<ellipse cx="50" cy="67" rx="2.7" ry="1.9" fill="#f7a4c2" stroke="#342d28" stroke-width="1.8"/>'
      + '<path d="M45.2 71.5 Q50 75.5 54.8 71.5" fill="none" stroke="#342d28" stroke-width="2.2" stroke-linecap="round"/>',

    // 2. マイメロディ（添付2枚目：太め茶色線・左の太く丸い立ち耳＆左リボン・右のまんまる垂れ耳・横広白顔）
    mymelody:
      // 左の太くて丸い立ち耳
      '<path d="M29 47 C18 27 21 8 33 10 C45 12 49 28 49 41 Z" fill="#ffa8bc" stroke="#5a3826" stroke-width="3" stroke-linejoin="round"/>'
      // 右のまんまる垂れ耳（1本のきれいなカーブ線）
      + '<path d="M49 40 C51 20 66 14 78 24 C86 31 84 46 72 48 C63 49.5 56 46 52 43 Z" fill="#ffa8bc" stroke="#5a3826" stroke-width="3" stroke-linejoin="round"/>'
      + '<path d="M59 31 C60.5 39 67 45 74 46" fill="none" stroke="#5a3826" stroke-width="2.6" stroke-linecap="round"/>'
      // ふっくら横広のピンクずきん
      + '<path d="M17 65 C17 44 29 37 50 37 C71 37 83 44 83 65 C83 80 70 86.5 50 86.5 C30 86.5 17 80 17 65 Z" fill="#ffa8bc" stroke="#5a3826" stroke-width="3"/>'
      // 横広でもちもちの白いお顔
      + '<ellipse cx="50" cy="68.5" rx="24.5" ry="16" fill="#ffffff" stroke="#5a3826" stroke-width="2.8"/>'
      // 外側ほっぺの丸いピンクチーク
      + '<ellipse cx="30.5" cy="74" rx="4.4" ry="3.2" fill="#ffc9d7"/>'
      + '<ellipse cx="69.5" cy="74" rx="4.4" ry="3.2" fill="#ffc9d7"/>'
      // 広め配置の茶色い縦楕円おめめ
      + '<ellipse cx="35.8" cy="67.5" rx="3.5" ry="5.3" fill="#5a3826"/>'
      + '<ellipse cx="64.2" cy="67.5" rx="3.5" ry="5.3" fill="#5a3826"/>'
      // 黄色い丸鼻＆ちいさな笑顔
      + '<ellipse cx="50" cy="71.2" rx="2.9" ry="2.1" fill="#ffe266" stroke="#5a3826" stroke-width="2"/>'
      + '<path d="M45.8 76 Q50 79.4 54.2 76" fill="none" stroke="#5a3826" stroke-width="2.4" stroke-linecap="round"/>'
      // 左耳の根元の淡ピンクぷっくりリボン
      + '<g transform="translate(32 41) rotate(-12)">'
      + '<path d="M-3 0 C-11 -10 -19 -6 -17 3 C-15 11 -7.5 10 -2.5 2.5 Z" fill="#ffd2df" stroke="#5a3826" stroke-width="2.6" stroke-linejoin="round"/>'
      + '<path d="M3 0 C11 -10 19 -6 17 3 C15 11 7.5 10 2.5 2.5 Z" fill="#ffd2df" stroke="#5a3826" stroke-width="2.6" stroke-linejoin="round"/>'
      + '<path d="M-6.5 0.5 L-9.5 1.5 M6.5 0.5 L9.5 1.5" stroke="#5a3826" stroke-width="2.2" stroke-linecap="round"/>'
      + '<ellipse cx="0" cy="1.2" rx="4" ry="4.4" fill="#ffd2df" stroke="#5a3826" stroke-width="2.6"/>'
      + '</g>',

    // 3. キティ（添付3枚目：横広の平べったい白顔・短く丸い耳・右耳の特大ピンク立体リボン・口なし・3本ひげ）
    kitty:
      // 横広（幅62×高さ44）のキティ丸顔＋短く丸みのある左右耳
      '<path d="M21 44 C18.5 26 25 20.5 38 32 Q50 30 62 32 C75 20.5 81.5 26 79 44 C85 50 85.5 60 79 68.5 C72.5 76 62 79 50 79 C38 79 27.5 76 21 68.5 C14.5 60 15 50 21 44 Z" fill="#ffffff" stroke="#221918" stroke-width="3.1" stroke-linejoin="round"/>'
      // 左右3本ずつのくっきりひげ
      + '<path d="M6 52 L20 53.5 M7 60 L20.5 59.2 M10 68 L22.5 64.5" fill="none" stroke="#221918" stroke-width="2.7" stroke-linecap="round"/>'
      + '<path d="M94 52 L80 53.5 M93 60 L79.5 59.2 M90 68 L77.5 64.5" fill="none" stroke="#221918" stroke-width="2.7" stroke-linecap="round"/>'
      // 低め＆広め配置の黒い縦楕円おめめ
      + '<ellipse cx="33" cy="58.5" rx="3" ry="4.2" fill="#221918"/>'
      + '<ellipse cx="67" cy="58.5" rx="3" ry="4.2" fill="#221918"/>'
      // 真ん中の枠線つき黄色い横楕円お鼻（口なし）
      + '<ellipse cx="50" cy="64" rx="4.2" ry="2.9" fill="#ffd95e" stroke="#221918" stroke-width="2.4"/>'
      // 右耳の上の特大ピンク立体リボン（内側くぼみ＆大きめ丸結び目）
      + '<g transform="translate(67 35) rotate(30)">'
      + '<path d="M-3.5 0 C-12 -14 -24 -10.5 -22.5 1.8 C-21 13 -10.5 12.5 -3.5 3.5 Z" fill="#ff9ec2" stroke="#221918" stroke-width="2.8" stroke-linejoin="round"/>'
      + '<path d="M3.5 0 C12 -14 24 -10.5 22.5 1.8 C21 13 10.5 12.5 3.5 3.5 Z" fill="#ff9ec2" stroke="#221918" stroke-width="2.8" stroke-linejoin="round"/>'
      + '<ellipse cx="-9" cy="1.2" rx="3.8" ry="5" fill="#ff9ec2" stroke="#221918" stroke-width="2.3"/>'
      + '<ellipse cx="9" cy="1.2" rx="3.8" ry="5" fill="#ff9ec2" stroke="#221918" stroke-width="2.3"/>'
      + '<circle cx="0" cy="1.2" r="7" fill="#ff9ec2" stroke="#221918" stroke-width="2.8"/>'
      + '</g>',

    // 4. シナモロール（添付4枚目：超横長のふわふわ耳＋ぺたんこもちもち顔＋ちいさな体＆両手＆くるんしっぽ）
    cinnamon:
      // 左下のくるんとしたシナモンロールしっぽ
      '<path d="M36 62 C25 62 23 76 34 78 C41 79 43 70 37 69 C33.5 68.5 32.5 73 36 73.5" fill="#ffffff" stroke="#a6805c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
      // ちいさな白い体＆ちいさな両足
      + '<path d="M39 59 C34 65 34 76 38 80 C40 82 43 81 44 79 Q50 80.5 56 79 C57 81 60 82 62 80 C66 76 66 65 61 59 Z" fill="#ffffff" stroke="#a6805c" stroke-width="2.6" stroke-linejoin="round"/>'
      // 横に超大きく伸びる真っ白な垂れ耳＋平べったいもちもち顔（一体シルエット）
      + '<path d="M37 40 C26 37 6 38 4 47 C2.5 56 14 60 30 53 C31 61 40 63.5 50 63.5 C60 63.5 69 61 70 53 C86 60 97.5 56 96 47 C94 38 74 37 63 40 C58 36 54.5 35 50 35 C45.5 35 42 36 37 40 Z" fill="#ffffff" stroke="#a6805c" stroke-width="2.6" stroke-linejoin="round"/>'
      // ほっぺの横長ピンクチーク
      + '<ellipse cx="36.5" cy="56.8" rx="4.4" ry="2.4" fill="#ffc4d9"/>'
      + '<ellipse cx="63.5" cy="56.8" rx="4.4" ry="2.4" fill="#ffc4d9"/>'
      // 鮮やかな空色の縦楕円おめめ
      + '<ellipse cx="39.8" cy="50.5" rx="2.2" ry="3.4" fill="#22b8f6"/>'
      + '<ellipse cx="60.2" cy="50.5" rx="2.2" ry="3.4" fill="#22b8f6"/>'
      // ちいさな ω 口
      + '<path d="M46.2 53.5 Q48.1 56.2 50 53.7 Q51.9 56.2 53.8 53.5" fill="none" stroke="#a6805c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'
      // おなか前にちょこんと揃えた両手
      + '<path d="M42.5 66 C41.5 61 45 59.5 47 63.2 M57.5 66 C58.5 61 55 59.5 53 63.2" fill="#ffffff" stroke="#a6805c" stroke-width="2.3" stroke-linecap="round"/>',

    // 5. キキララ（添付5枚目：左ピンクロングのララ＆右ミント水色ボブのキキ・超横広の丸い赤ちゃん顔・5つ波前髪・青線）
    kikilala:
      // 左：ララ（ふんわりピンクロングヘア＋右上の2房ぴょこ毛）
      '<g>'
      + '<path d="M12 60 C5 66 8 78 18 76 C26 81 42 79 49 69 C53 60 52 42 47 30 C41 19 22 18 13 30 C6 39 6 52 12 60 Z" fill="#ffb8d6" stroke="#1c5894" stroke-width="2.6" stroke-linejoin="round"/>'
      + '<path d="M33 21 C33 15 39 15 38.5 21 C43 17.5 46 21 40 24.5" fill="#ffb8d6" stroke="#1c5894" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>'
      // ララの横広ちび顔＋小さな両耳
      + '<path d="M13 56 C10 56 10 62 13.5 62 C16 68.5 22.5 71.5 29.5 71.5 C36.5 71.5 43 68.5 45.5 62 C49 62 49 56 46 56 C44 47 15 47 13 56 Z" fill="#ffe8d8" stroke="#1c5894" stroke-width="2.4" stroke-linejoin="round"/>'
      // ララの5つ波前髪
      + '<path d="M13 55 Q17.5 50.5 21 55 Q25 49.5 29.5 55 Q34 49.5 38 55 Q41.5 50.5 46 55 C46 41 39 32 29.5 32 C20 32 13 41 13 55 Z" fill="#ffb8d6" stroke="#1c5894" stroke-width="2.3" stroke-linejoin="round"/>'
      + '<circle cx="20.5" cy="60.5" r="2.6" fill="#1c5894"/>'
      + '<circle cx="38.5" cy="60.5" r="2.6" fill="#1c5894"/>'
      + '<path d="M26 65 Q29.5 68.2 33 65" fill="none" stroke="#1c5894" stroke-width="2.2" stroke-linecap="round"/>'
      + '</g>'
      // 右：キキ（ふんわりミント水色ボブ＋左上の2房ぴょこ毛）
      + '<g>'
      + '<path d="M49 53 C47 36 55 22 70 22 C85 22 93 36 90 54 C88 64 80 70 69 70 C58 70 50 63 49 53 Z" fill="#98dce0" stroke="#1c5894" stroke-width="2.6" stroke-linejoin="round"/>'
      + '<path d="M55 27 C51 21 56 17.5 59.5 23 C59 18.5 65 18.5 62.5 24.5" fill="#98dce0" stroke="#1c5894" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>'
      // キキの横広ちび顔＋小さな両耳
      + '<path d="M53 56 C50 56 50 62 53.5 62 C56 68.5 62.5 71.5 69.5 71.5 C76.5 71.5 83 68.5 85.5 62 C89 62 89 56 86 56 C84 47 55 47 53 56 Z" fill="#ffe8d8" stroke="#1c5894" stroke-width="2.4" stroke-linejoin="round"/>'
      // キキの5つ波前髪
      + '<path d="M53 55 Q57.5 50.5 61 55 Q65 49.5 69.5 55 Q74 49.5 78 55 Q81.5 50.5 86 55 C86 41 79 32 69.5 32 C60 32 53 41 53 55 Z" fill="#98dce0" stroke="#1c5894" stroke-width="2.3" stroke-linejoin="round"/>'
      + '<circle cx="60.5" cy="60.5" r="2.6" fill="#1c5894"/>'
      + '<circle cx="78.5" cy="60.5" r="2.6" fill="#1c5894"/>'
      + '<path d="M66 65 Q69.5 68.2 73 65" fill="none" stroke="#1c5894" stroke-width="2.2" stroke-linecap="round"/>'
      + '</g>'
  };

  function sanrioIconHtml(key) {
    if (sanrioImgReady[key]) {
      const pos = SANRIO_IMG_POS[key] || '50% 50%';
      return `<img class="sanrio-mini-icon is-photo" src="${sanrioImgReady[key]}" alt="" style="object-position:${pos}" draggable="false" />`;
    }
    const inner = SANRIO_ART_PATHS[key];
    if (!inner) return '';
    return `<svg class="sanrio-mini-icon" viewBox="0 0 100 100" aria-hidden="true">${inner}</svg>`;
  }

  // 星座座標は中央の 100x100 キャラ星図（translate(86, 12) scale(1.88)）の輪郭に精密一致
  const YUME_CONSTELLATIONS = [
    {
      id: 'kitty', icon: 'kitty', name: 'キティ座', sub: 'リボンキャット',
      stars: [[131, 57], [180, 78], [214, 78], [236, 119], [212, 155], [148, 155], [124, 119]],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 0]]
    },
    {
      id: 'mymelody', icon: 'mymelody', name: 'マイメロ座', sub: 'ピンクずきん',
      stars: [[141, 29], [144, 89], [210, 48], [238, 78], [240, 132], [180, 172], [120, 132]],
      edges: [[0, 1], [1, 6], [6, 5], [5, 4], [4, 3], [3, 2], [2, 1]]
    },
    {
      id: 'cinnamon', icon: 'cinnamon', name: 'シナモン座', sub: 'ふわふわ雲耳',
      stars: [[97, 102], [150, 89], [180, 83], [210, 89], [263, 108], [203, 129], [157, 129]],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4], [1, 6], [6, 5], [5, 3]]
    },
    {
      id: 'kuromi', icon: 'kuromi', name: 'クロミ座', sub: '小悪魔ずきん',
      stars: [[107, 35], [152, 70], [180, 93], [208, 70], [253, 35], [238, 127], [122, 127]],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 0], [1, 6], [3, 5]]
    },
    {
      id: 'kikilala', icon: 'kikilala', name: 'キキララ座', sub: 'ゆめ双子星',
      stars: [[150, 51], [109, 119], [141, 145], [180, 102], [210, 55], [251, 119], [218, 145]],
      edges: [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 5], [5, 6], [6, 3]]
    }
  ];

  let constellationPreviewIdx = null;
  let lastConstellationArgs = null;

  function getMondayStrForDate(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return '';
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3) return '';
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return formatLocalDate(d);
  }

  function getConstellationIndexForWeek(mondayStr) {
    const parts = (mondayStr || '').split('-').map(Number);
    if (parts.length !== 3) return 0;
    const ms = Date.UTC(parts[0], parts[1] - 1, parts[2]) - Date.UTC(2024, 0, 1);
    const weeks = Math.floor(ms / (7 * 86400000));
    return ((weeks % YUME_CONSTELLATIONS.length) + YUME_CONSTELLATIONS.length) % YUME_CONSTELLATIONS.length;
  }

  function drawConstellationIntoSvg(svgEl, constellation, litCount, opts) {
    if (!svgEl) return;
    const NS = 'http://www.w3.org/2000/svg';
    const isSkyBg = !!(opts && opts.isSkyBg);
    svgEl.innerHTML = '';

    const root = document.createElementNS(NS, 'g');
    if (isSkyBg) {
      root.setAttribute('transform', 'translate(540 16) scale(1.02)');
    }

    const total = constellation.stars.length;
    const clampedLit = Math.min(total, Math.max(0, litCount));

    // 分析カード内は天の川ネビュラ＋繊細レース枠＋高精細キャラのホログラム星図イラストを描画
    if (!isSkyBg) {
      const decor = document.createElementNS(NS, 'g');
      decor.innerHTML =
        // 淡い天の川ネビュラ光
        '<ellipse cx="120" cy="78" rx="115" ry="62" fill="url(#srConstNebula1)" transform="rotate(-14 120 78)"/>'
        + '<ellipse cx="246" cy="136" rx="118" ry="64" fill="url(#srConstNebula2)" transform="rotate(-14 246 136)"/>'
        // 天球の点線レースリング
        + '<circle cx="180" cy="105" r="88" fill="none" stroke="rgba(255,234,252,0.22)" stroke-width="1.2" stroke-dasharray="2 7" stroke-linecap="round"/>'
        + '<circle cx="180" cy="105" r="78" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="0.9"/>'
        // 四隅のゴールドパール装飾コーナー
        + '<path d="M14 28 L14 14 L28 14 M346 28 L346 14 L332 14 M14 182 L14 196 L28 196 M346 182 L346 196 L332 196" fill="none" stroke="rgba(255,238,252,0.45)" stroke-width="1.3" stroke-linecap="round"/>'
        + '<circle cx="14" cy="14" r="2.2" fill="#fff4c4" opacity="0.85"/><circle cx="346" cy="14" r="2.2" fill="#ffd8f0" opacity="0.85"/>'
        + '<circle cx="14" cy="196" r="2.2" fill="#cce8ff" opacity="0.85"/><circle cx="346" cy="196" r="2.2" fill="#fff4c4" opacity="0.85"/>';
      root.appendChild(decor);

      // 背景の大小きらめく星くず（22個）
      const bgPts = [
        [34, 34, 1.5], [64, 52, 1.0], [312, 34, 1.5], [332, 86, 1.1], [42, 168, 1.4],
        [324, 172, 1.4], [224, 24, 1.1], [148, 190, 1.1], [286, 184, 1.0], [52, 112, 1.2],
        [308, 128, 1.1], [126, 20, 1.2], [254, 42, 1.1], [86, 184, 1.0], [74, 86, 0.9],
        [286, 72, 1.0], [66, 146, 0.9], [294, 152, 1.0]
      ];
      bgPts.forEach(([x, y, r], idx) => {
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('cx', String(x));
        dot.setAttribute('cy', String(y));
        dot.setAttribute('r', String(r));
        dot.setAttribute('fill', idx % 3 === 0 ? '#ffe0f4' : (idx % 3 === 1 ? '#ffffff' : '#d8ecff'));
        dot.setAttribute('opacity', '0.68');
        root.appendChild(dot);
      });
      // 背景の小さな4芒星きらめき
      [[48, 66, 5], [316, 62, 4.5], [304, 160, 4], [58, 154, 4]].forEach(([x, y, s]) => {
        const sp = document.createElementNS(NS, 'path');
        sp.setAttribute('d', `M ${x} ${y - s} Q ${x + 0.8} ${y - 0.8} ${x + s} ${y} Q ${x + 0.8} ${y + 0.8} ${x} ${y + s} Q ${x - 0.8} ${y + 0.8} ${x - s} ${y} Q ${x - 0.8} ${y - 0.8} ${x} ${y - s} Z`);
        sp.setAttribute('fill', '#ffffff');
        sp.setAttribute('opacity', '0.78');
        root.appendChild(sp);
      });

      // 中央にサンリオキャラの実物画像をクリスタル円メダリオンで投影（完成するとキラキラ全開！）
      const photoSrc = sanrioImgReady[constellation.icon];
      const art = SANRIO_ART_PATHS[constellation.icon];
      const portOp = clampedLit >= total ? '0.96' : (0.64 + (clampedLit / total) * 0.30).toFixed(2);
      if (photoSrc) {
        const cpId = `constClip_${constellation.id}`;
        const defs = document.createElementNS(NS, 'defs');
        defs.innerHTML = `<clipPath id="${cpId}"><circle cx="180" cy="105" r="70"/></clipPath>`;
        root.appendChild(defs);
        const outerHalo = document.createElementNS(NS, 'circle');
        outerHalo.setAttribute('cx', '180');
        outerHalo.setAttribute('cy', '105');
        outerHalo.setAttribute('r', '76');
        outerHalo.setAttribute('fill', 'rgba(255, 232, 250, 0.22)');
        root.appendChild(outerHalo);
        const imgEl = document.createElementNS(NS, 'image');
        imgEl.setAttribute('href', photoSrc);
        imgEl.setAttribute('x', '110');
        imgEl.setAttribute('y', '35');
        imgEl.setAttribute('width', '140');
        imgEl.setAttribute('height', '140');
        imgEl.setAttribute('preserveAspectRatio', 'xMidYMid slice');
        imgEl.setAttribute('clip-path', `url(#${cpId})`);
        imgEl.setAttribute('opacity', portOp);
        imgEl.setAttribute('class', 'constellation-portrait');
        root.appendChild(imgEl);
        const ring = document.createElementNS(NS, 'circle');
        ring.setAttribute('cx', '180');
        ring.setAttribute('cy', '105');
        ring.setAttribute('r', '70.5');
        ring.setAttribute('fill', 'none');
        ring.setAttribute('stroke', 'rgba(255, 244, 255, 0.85)');
        ring.setAttribute('stroke-width', '2.2');
        root.appendChild(ring);
      } else if (art) {
        const portraitG = document.createElementNS(NS, 'g');
        portraitG.setAttribute('class', 'constellation-portrait');
        portraitG.setAttribute('transform', 'translate(86 12) scale(1.88)');
        portraitG.setAttribute('opacity', portOp);
        portraitG.innerHTML = art;
        root.appendChild(portraitG);
      }
    }

    // 星座のライン（未点灯は淡い点線、両方点灯したら二重の光線ビーム）
    constellation.edges.forEach(([a, b]) => {
      const [x1, y1] = constellation.stars[a];
      const [x2, y2] = constellation.stars[b];
      const bothLit = a < clampedLit && b < clampedLit;

      if (bothLit) {
        const glow = document.createElementNS(NS, 'line');
        glow.setAttribute('x1', String(x1));
        glow.setAttribute('y1', String(y1));
        glow.setAttribute('x2', String(x2));
        glow.setAttribute('y2', String(y2));
        glow.setAttribute('stroke', '#ffe2f6');
        glow.setAttribute('stroke-width', isSkyBg ? '5' : '5.5');
        glow.setAttribute('stroke-linecap', 'round');
        glow.setAttribute('opacity', '0.35');
        root.appendChild(glow);
      }

      const line = document.createElementNS(NS, 'line');
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      line.setAttribute('stroke-linecap', 'round');

      if (bothLit) {
        line.setAttribute('stroke', '#fff9dc');
        line.setAttribute('stroke-width', isSkyBg ? '2.2' : '2.3');
        line.setAttribute('opacity', '0.96');
        if (isSkyBg) line.setAttribute('filter', 'url(#ySoftGlow)');
      } else {
        line.setAttribute('stroke', '#ffffff');
        line.setAttribute('stroke-width', '1.2');
        line.setAttribute('stroke-dasharray', '3 5');
        line.setAttribute('opacity', isSkyBg ? '0.28' : '0.42');
      }
      root.appendChild(line);
    });

    // 星（点灯済みは二重ハロー＋輝く4芒星、次の星は脈動クリスタルリング、未点灯は上品な星粒）
    const starColors = ['#fff7c4', '#ffd8f0', '#ffffff', '#d8f0ff', '#ffe2f2', '#fff4c2', '#e4d6ff'];
    constellation.stars.forEach(([x, y], i) => {
      const isLit = i < clampedLit;
      const isNext = i === clampedLit && clampedLit < total;

      if (isLit) {
        const halo = document.createElementNS(NS, 'circle');
        halo.setAttribute('cx', String(x));
        halo.setAttribute('cy', String(y));
        halo.setAttribute('r', isSkyBg ? '12' : '13');
        halo.setAttribute('fill', starColors[i % starColors.length]);
        halo.setAttribute('opacity', '0.36');
        root.appendChild(halo);

        const flare = document.createElementNS(NS, 'path');
        const sz = isSkyBg ? 9.5 : 11;
        flare.setAttribute('d', `M ${x} ${y - sz} Q ${x + 1.6} ${y - 1.6} ${x + sz} ${y} Q ${x + 1.6} ${y + 1.6} ${x} ${y + sz} Q ${x - 1.6} ${y + 1.6} ${x - sz} ${y} Q ${x - 1.6} ${y - 1.6} ${x} ${y - sz} Z`);
        flare.setAttribute('fill', '#ffffff');
        flare.setAttribute('stroke', starColors[i % starColors.length]);
        flare.setAttribute('stroke-width', '0.8');
        flare.setAttribute('class', 'constellation-star-lit');
        flare.style.animationDelay = `${(i * 0.35).toFixed(2)}s`;
        if (isSkyBg) flare.setAttribute('filter', 'url(#ySoftGlow)');
        root.appendChild(flare);
      } else if (isNext) {
        const ring = document.createElementNS(NS, 'circle');
        ring.setAttribute('cx', String(x));
        ring.setAttribute('cy', String(y));
        ring.setAttribute('r', isSkyBg ? '7.5' : '9');
        ring.setAttribute('fill', 'rgba(255,232,248,0.16)');
        ring.setAttribute('stroke', '#ffe2f6');
        ring.setAttribute('stroke-width', '1.5');
        ring.setAttribute('stroke-dasharray', '2.5 3');
        ring.setAttribute('class', 'constellation-star-next');
        root.appendChild(ring);

        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('cx', String(x));
        dot.setAttribute('cy', String(y));
        dot.setAttribute('r', '3.4');
        dot.setAttribute('fill', '#ffffff');
        dot.setAttribute('opacity', '0.94');
        root.appendChild(dot);
      } else {
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('cx', String(x));
        dot.setAttribute('cy', String(y));
        dot.setAttribute('r', '2.8');
        dot.setAttribute('fill', '#ffffff');
        dot.setAttribute('opacity', isSkyBg ? '0.35' : '0.55');
        root.appendChild(dot);
      }
    });

    svgEl.appendChild(root);
  }

  function renderWeeklyConstellation(allSessions, thisWeekMon, weekCount) {
    lastConstellationArgs = { allSessions, thisWeekMon, weekCount };
    const weekIdx = getConstellationIndexForWeek(thisWeekMon);
    const activeIdx = constellationPreviewIdx !== null ? constellationPreviewIdx : weekIdx;
    const weekConst = YUME_CONSTELLATIONS[weekIdx];
    const shown = YUME_CONSTELLATIONS[activeIdx];
    const isShowingWeek = activeIdx === weekIdx;

    // 歴代の完成済み星座を集計
    const weekCounts = {};
    allSessions.forEach((s) => {
      const mon = getMondayStrForDate(s.date);
      if (mon) weekCounts[mon] = (weekCounts[mon] || 0) + 1;
    });
    const completedIds = new Set();
    Object.keys(weekCounts).forEach((mon) => {
      const c = YUME_CONSTELLATIONS[getConstellationIndexForWeek(mon)];
      if (weekCounts[mon] >= c.stars.length) completedIds.add(c.id);
    });

    const weekTotal = weekConst.stars.length;
    const weekLit = Math.min(weekTotal, weekCount);
    const shownTotal = shown.stars.length;
    const shownLit = isShowingWeek ? weekLit : (completedIds.has(shown.id) ? shownTotal : 0);
    const isComplete = shownLit >= shownTotal;

    // 1. 背景の空には今週のサンリオ星座を描画
    const skyEl = document.getElementById('yumeSkyConstellation');
    if (skyEl) {
      drawConstellationIntoSvg(skyEl, weekConst, weekLit, { isSkyBg: true });
    }

    // 2. 分析タブのゆめ星座カードを描画（タップで他キャラ星座のプレビューも可）
    const cardSvg = document.getElementById('analyticsConstellationSvg');
    if (cardSvg) {
      drawConstellationIntoSvg(cardSvg, shown, shownLit, { isSkyBg: false });
    }

    const stage = document.getElementById('constellationSkyStage');
    if (stage) stage.classList.toggle('is-complete', isComplete);

    const skyLabel = document.getElementById('constellationSkyLabel');
    if (skyLabel) skyLabel.innerHTML = `${sanrioIconHtml(shown.icon)}<span>${shown.name}</span>`;

    const badge = document.getElementById('constellationWeekBadge');
    if (badge) badge.textContent = weekLit >= weekTotal ? `✨ ${weekConst.name} 完成！` : `今週 ${weekLit} / ${weekTotal} ★ 接続`;

    const nameEl = document.getElementById('constellationName');
    if (nameEl) nameEl.innerHTML = `${sanrioIconHtml(shown.icon)}<span>${shown.name}（${shown.sub}）</span>`;

    const headEl = document.getElementById('constellationHeadline');
    if (headEl) {
      if (!isShowingWeek) {
        headEl.textContent = completedIds.has(shown.id)
          ? `★ 完成済みの「${shown.name}」です♪（今週は「${weekConst.name}」に挑戦中）`
          : `プレビュー中✦ 週が替わると「${shown.name}」が登場します（今週は「${weekConst.name}」）`;
      } else if (isComplete) {
        headEl.textContent = `✨ 今週の「${shown.name}」が完成しました！夜空でキラキラ輝いています♪`;
      } else if (shownLit > 0) {
        headEl.textContent = `${shownLit} 個の星がつながりました！あと ${shownTotal - shownLit} セットで「${shown.name}」が完成します✦`;
      } else {
        headEl.textContent = `1セット完了するたびに星が1つずつ光って「${shown.name}」がつながります✦`;
      }
    }

    const bar = document.getElementById('constellationProgressBar');
    if (bar) bar.style.width = `${Math.round((weekLit / weekTotal) * 100)}%`;

    const shelf = document.getElementById('constellationShelf');
    if (shelf) {
      shelf.innerHTML = YUME_CONSTELLATIONS.map((c, i) => {
        const isCur = i === weekIdx;
        const isSelected = i === activeIdx;
        const isDone = completedIds.has(c.id);
        const cls = ['constellation-chip', isCur ? 'is-current' : '', isSelected ? 'is-selected' : '', isDone ? 'is-done' : ''].filter(Boolean).join(' ');
        const mark = isDone ? ' ★' : (isCur ? ' ✦今週' : '');
        return `<button type="button" class="${cls}" data-cidx="${i}">${sanrioIconHtml(c.icon)}<span>${c.name}${mark}</span></button>`;
      }).join('');
      shelf.querySelectorAll('.constellation-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextIdx = Number(btn.dataset.cidx);
          constellationPreviewIdx = nextIdx === weekIdx ? null : nextIdx;
          if (lastConstellationArgs) {
            renderWeeklyConstellation(lastConstellationArgs.allSessions, lastConstellationArgs.thisWeekMon, lastConstellationArgs.weekCount);
          }
        });
      });
    }
  }

  function updateDialVisuals() {
    saveTimerSnapshot();
    syncBgm();
    const rem = Math.max(0, timer.remainingSec);
    const mins = Math.floor(rem / 60);
    const secs = rem % 60;
    const isBreak = timer.phase === 'break';

    const minStr = mins >= 100 ? String(mins) : String(mins).padStart(2, '0');
    const secStr = String(secs).padStart(2, '0');

    renderSevenSegmentClock(minStr, secStr, isBreak);

    const baseOuterColor = isBreak ? '#34d399' : '#f6a8cf';
    const lapOuterColor = isBreak ? '#a7f3d0' : '#fff3a8';
    const unlitOuter = '#191d26';

    for (let i = 0; i < 60; i++) {
      let color = unlitOuter;
      if (mins > 60) color = i < (mins - 60) ? lapOuterColor : baseOuterColor;
      else if (i < mins) color = baseOuterColor;
      outerSegElements[i].setAttribute('fill', color);
    }

    const litInner = isBreak ? '#99f6e4' : '#b8e3f8';
    const unlitInner = '#171b23';
    for (let i = 0; i < 60; i++) {
      innerSegElements[i].setAttribute('fill', i < secs ? litInner : unlitInner);
    }

    const exam = getSelectedExam();
    const book = getSelectedBook();
    const subjLabel = document.getElementById('svgSubjectLabel');

    if (isBreak) {
      subjLabel.textContent = 'BREAK · 休憩タイム';
      subjLabel.style.fill = '#34d399';
    } else if (exam) {
      subjLabel.textContent = truncateStr(exam.name, 13);
      subjLabel.style.fill = exam.color || '#ffe169';
    } else {
      subjLabel.textContent = '科目を選択';
      subjLabel.style.fill = '#9ca6ba';
    }

    document.getElementById('svgRepeatLabel').textContent = `REPEAT · SET ${timer.currentSet}/${timer.totalSets}`;

    const taskVal = (document.getElementById('taskInput').value || '').trim();
    let caption = '';
    if (isBreak) {
      caption = '目を休めてリフレッシュ';
    } else if (book && book.id !== BOOK_NONE_ID) {
      caption = taskVal ? `${book.name} · ${taskVal}` : book.name;
    } else if (taskVal) {
      caption = taskVal;
    }
    document.getElementById('svgTaskCaption').textContent = truncateStr(caption, 18);

    document.getElementById('housingModeBadge').textContent = isBreak ? 'BREAK MODE' : 'FOCUS CYCLE';
    renderHourglass(minStr, secStr, isBreak);

    if (timer.isRunning) {
      document.title = `${minStr}:${secStr} · ${isBreak ? '休憩' : (exam ? exam.name : '集中')} | timer`;
    } else {
      document.title = 'timer';
    }

    renderCycleTimeline();

    const btn = document.getElementById('startPauseBtn');
    const playIcon = document.getElementById('playIcon');
    const pauseIcon = document.getElementById('pauseIcon');
    const label = document.getElementById('startPauseLabel');
    if (timer.isRunning) {
      btn.classList.add('is-running');
      playIcon.classList.add('hidden');
      pauseIcon.classList.remove('hidden');
      label.textContent = '一時停止';
    } else {
      btn.classList.remove('is-running');
      playIcon.classList.remove('hidden');
      pauseIcon.classList.add('hidden');
      label.textContent = timer.remainingSec < timer.phaseDurationSec ? '再開する' : (isBreak ? '休憩スタート' : '集中スタート');
    }

    const finishBtn = document.getElementById('finishSaveBtn');
    if (timer.phase === 'focus' && timer.focusElapsedSec >= 10) {
      finishBtn.classList.remove('hidden');
    } else {
      finishBtn.classList.add('hidden');
    }
  }

  // ==================== PRE-START SELECTION GUARD & TIMER ENGINE ====================
  function ensureExamAndBookBeforeStart() {
    if (timer.phase !== 'focus') return true;

    const exams = getActiveExams();
    if (exams.length === 0) {
      pendingAutoStartAfterModal = true;
      openQuickExamModal();
      showToast('最初に勉強する「科目」を1つ登録してください');
      return false;
    }

    const exam = getSelectedExam();
    const book = getSelectedBook();
    if (!exam || !book) {
      openPreStartModal();
      return false;
    }
    return true;
  }

  function openPreStartModal() {
    const exams = getActiveExams();
    const examSel = document.getElementById('preStartExamSelect');
    examSel.innerHTML = exams.map((e) =>
      `<option value="${e.id}" ${e.id === state.selectedExamId ? 'selected' : ''}>${escapeHtml(e.name)}</option>`
    ).join('');

    populatePreStartBookSelect(examSel.value);
    document.getElementById('preStartModal').classList.remove('hidden');
  }

  function populatePreStartBookSelect(examId) {
    const books = getBooksForExam(examId);
    const bookSel = document.getElementById('preStartBookSelect');
    const options = books.map((b) =>
      `<option value="${b.id}" ${b.id === state.selectedBookId ? 'selected' : ''}>📖 ${escapeHtml(b.name)}</option>`
    );
    options.push(`<option value="${BOOK_NONE_ID}" ${state.selectedBookId === BOOK_NONE_ID ? 'selected' : ''}>参考書なし（演習・その他）</option>`);
    bookSel.innerHTML = options.join('');
  }

  function loadPresetIntoTimer(resetSet = true) {
    stopTimerLoop();
    const preset = getCurrentPreset();
    timer.totalSets = Math.max(1, Number(preset.sets) || 1);
    if (resetSet) {
      timer.currentSet = 1;
      timer.phase = 'focus';
    }
    const mins = timer.phase === 'focus'
      ? preset.focusMin
      : (timer.currentSet === timer.totalSets && preset.longBreakMin > 0 ? preset.longBreakMin : preset.breakMin);

    timer.phaseDurationSec = Math.max(1, Number(mins) || 25) * 60;
    timer.remainingSec = timer.phaseDurationSec;
    timer.focusElapsedSec = 0;
    timer.sessionStartClock = null;
    timer.sessionStartDate = null;
    updateDialVisuals();
  }

  function startTimer(fromAutoTransition = false) {
    if (!fromAutoTransition && !ensureExamAndBookBeforeStart()) {
      return;
    }

    ensureAudioUnlocked();
    requestNotificationPermissionIfNeeded();

    if (timer.isRunning) return;
    timer.isRunning = true;
    const now = Date.now();
    timer.lastTickMs = now;
    timer.phaseEndTimeMs = now + timer.remainingSec * 1000;

    if (timer.phase === 'focus' && !timer.sessionStartClock) {
      const startedAt = new Date();
      timer.sessionStartClock = formatLocalTime(startedAt);
      timer.sessionStartDate = formatLocalDate(startedAt);
    }

    acquireWakeLock();

    if (!fromAutoTransition && state.settings.autoFullscreen && !timer.isFocusFullscreen) {
      enterFocusFullscreen();
    }

    stopTimerLoop(true);
    timer.intervalId = setInterval(tickTimer, 250);
    updateDialVisuals();
  }

  function pauseTimer() {
    if (!timer.isRunning) return;
    syncElapsedBeforePause();
    stopTimerLoop();
    releaseWakeLock();
    updateDialVisuals();
  }

  // 画面を閉じている間に終了時刻を過ぎても、終了後の時間は勉強時間に数えない
  function addFocusElapsedUntil(now) {
    const until = timer.phaseEndTimeMs ? Math.min(now, timer.phaseEndTimeMs) : now;
    if (timer.phase === 'focus' && timer.lastTickMs) {
      timer.focusElapsedSec += Math.max(0, until - timer.lastTickMs) / 1000;
    }
    timer.lastTickMs = now;
  }

  function syncElapsedBeforePause() {
    if (!timer.isRunning) return;
    const now = Date.now();
    addFocusElapsedUntil(now);
    if (timer.phaseEndTimeMs) {
      timer.remainingSec = Math.max(0, Math.ceil((timer.phaseEndTimeMs - now) / 1000));
    }
  }

  function stopTimerLoop(keepRunningFlag = false) {
    if (timer.intervalId) {
      clearInterval(timer.intervalId);
      timer.intervalId = null;
    }
    if (!keepRunningFlag) {
      timer.isRunning = false;
      timer.phaseEndTimeMs = null;
      timer.lastTickMs = null;
    }
  }

  function tickTimer() {
    if (!timer.isRunning || !timer.phaseEndTimeMs) return;
    const now = Date.now();
    addFocusElapsedUntil(now);

    const nextRem = Math.max(0, Math.ceil((timer.phaseEndTimeMs - now) / 1000));
    if (nextRem !== timer.remainingSec) {
      timer.remainingSec = nextRem;
      updateDialVisuals();
    }

    if (nextRem <= 0) {
      handlePhaseTimeUp();
    }
  }

  function recordFocusSession(durationSeconds, endMs = Date.now()) {
    const cleanSec = Math.round(durationSeconds);
    if (cleanSec < 10) return;

    const exam = getSelectedExam() || getActiveExams()[0];
    const book = getSelectedBook();
    const preset = getCurrentPreset();
    const taskVal = (document.getElementById('taskInput').value || '').trim();

    const examName = exam ? exam.name : '未分類';
    const examColor = exam ? (exam.color || '#f6a8cf') : '#f6a8cf';
    const bookName = (book && book.id !== BOOK_NONE_ID) ? book.name : '参考書なし';

    state.sessions.push({
      id: uid('sess'),
      // 日付をまたいだ勉強は、始めた日の記録にする
      date: timer.sessionStartDate || formatLocalDate(new Date(endMs)),
      startTime: timer.sessionStartClock || formatLocalTime(new Date(endMs)),
      examId: exam ? exam.id : '',
      examName,
      examColor,
      bookId: book ? book.id : BOOK_NONE_ID,
      bookName,
      task: taskVal,
      durationSec: cleanSec,
      presetName: preset ? preset.name : 'timer',
      updatedAt: Date.now()
    });

    saveAndSync();
    refreshAllViews();
  }

  function triggerSmoothFinishFlip() {
    const svg = document.getElementById('hourglassSvg');
    if (!svg) return;
    svg.classList.remove('is-finish-flip');
    requestAnimationFrame(() => {
      svg.classList.add('is-finish-flip');
      setTimeout(() => svg.classList.remove('is-finish-flip'), 1100);
    });
  }

  function handlePhaseTimeUp() {
    const endedAtMs = timer.phaseEndTimeMs || Date.now();
    stopTimerLoop();
    playAlarmSound(false);
    triggerSmoothFinishFlip();
    const preset = getCurrentPreset();

    if (timer.phase === 'focus') {
      const recordedSec = Math.max(timer.phaseDurationSec, Math.round(timer.focusElapsedSec));
      recordFocusSession(recordedSec, endedAtMs);
      timer.focusElapsedSec = 0;
      timer.sessionStartClock = null;
      timer.sessionStartDate = null;

      const isFinalSet = timer.currentSet >= timer.totalSets;
      const breakMinutes = (isFinalSet && preset.longBreakMin > 0) ? preset.longBreakMin : preset.breakMin;

      celebrateStarShower();
      showCharaSpeech('やったね！星座の星が1つ光ったよ★', 3400);
      triggerNotification(
        `勉強セット ${timer.currentSet}/${timer.totalSets} 完了！`,
        `${preset.focusMin}分の勉強を記録しました。${breakMinutes}分間の休憩に入ります。`
      );

      timer.phase = 'break';
      timer.phaseDurationSec = Math.max(1, breakMinutes) * 60;
      timer.remainingSec = timer.phaseDurationSec;
      updateDialVisuals();

      if (state.settings.autoStartNext) startTimer(true);
    } else {
      if (timer.currentSet < timer.totalSets) {
        timer.currentSet += 1;
        timer.phase = 'focus';
        timer.phaseDurationSec = Math.max(1, preset.focusMin) * 60;
        timer.remainingSec = timer.phaseDurationSec;
        timer.focusElapsedSec = 0;
        timer.sessionStartClock = null;
        timer.sessionStartDate = null;

        showCharaSpeech('つぎのセットもいっしょにがんばろう✦', 3000);
        triggerNotification('休憩終了！', `セット ${timer.currentSet}/${timer.totalSets} の勉強を開始します。`);
        updateDialVisuals();

        if (state.settings.autoStartNext) startTimer(true);
      } else {
        triggerNotification(
          `🎉 全 ${timer.totalSets} セット完了！`,
          'すべての勉強サイクルが完了し、科目・参考書別に記録されました。'
        );
        timer.currentSet = 1;
        timer.phase = 'focus';
        timer.phaseDurationSec = Math.max(1, preset.focusMin) * 60;
        timer.remainingSec = timer.phaseDurationSec;
        timer.focusElapsedSec = 0;
        releaseWakeLock();
        updateDialVisuals();
      }
    }
  }

  // リセットやサイクル変更で、計測した時間を黙って消さないための確認
  const UNSAVED_ASK_SEC = 30;

  function getUnsavedFocusSec() {
    if (timer.phase !== 'focus') return 0;
    if (timer.isRunning) tickTimer();
    // tickTimer の中で終了時刻になると、記録されて休憩に進んでいる
    if (timer.phase !== 'focus') return 0;
    return Math.min(timer.phaseDurationSec, Math.round(timer.focusElapsedSec));
  }

  function confirmUnsavedThen(next) {
    const sec = getUnsavedFocusSec();
    if (sec < UNSAVED_ASK_SEC) {
      next();
      return;
    }
    const modal = document.getElementById('unsavedModal');
    const exam = getSelectedExam();
    document.getElementById('unsavedModalDesc').textContent =
      `「${exam ? exam.name : '未分類'}」を ${formatJapaneseDuration(sec)} 計測しています。記録に残しますか？`;
    const close = () => modal.classList.add('hidden');
    document.getElementById('unsavedSaveBtn').onclick = () => {
      close();
      const latest = getUnsavedFocusSec();
      if (latest > 0) {
        recordFocusSession(latest);
        showToast(`勉強時間（${formatJapaneseDuration(latest)}）を記録しました！`);
      }
      next();
    };
    document.getElementById('unsavedDiscardBtn').onclick = () => { close(); next(); };
    document.getElementById('unsavedBackBtn').onclick = close;
    modal.classList.remove('hidden');
  }

  function finishAndSaveEarly() {
    syncElapsedBeforePause();
    const elapsed = Math.min(timer.phaseDurationSec, Math.round(timer.focusElapsedSec));
    if (elapsed >= 10) {
      recordFocusSession(elapsed);
      showToast(`勉強時間（${formatJapaneseDuration(elapsed)}）を記録しました！`);
    }
    loadPresetIntoTimer(true);
    if (timer.isFocusFullscreen) exitFocusFullscreen();
  }

  function skipToNextPhase() {
    syncElapsedBeforePause();
    if (timer.phase === 'focus' && timer.focusElapsedSec >= 30) {
      recordFocusSession(Math.round(timer.focusElapsedSec));
      showToast(`勉強時間（${formatJapaneseDuration(timer.focusElapsedSec)}）を記録して次へ進みます`);
    }
    stopTimerLoop();
    const preset = getCurrentPreset();
    if (timer.phase === 'focus') {
      timer.phase = 'break';
      const bMin = (timer.currentSet >= timer.totalSets && preset.longBreakMin > 0) ? preset.longBreakMin : preset.breakMin;
      timer.phaseDurationSec = Math.max(1, bMin) * 60;
    } else {
      timer.phase = 'focus';
      timer.currentSet = timer.currentSet < timer.totalSets ? timer.currentSet + 1 : 1;
      timer.phaseDurationSec = Math.max(1, preset.focusMin) * 60;
    }
    timer.remainingSec = timer.phaseDurationSec;
    timer.focusElapsedSec = 0;
    timer.sessionStartClock = null;
    timer.sessionStartDate = null;
    showCharaSpeech(timer.phase === 'break' ? 'ひとやすみしよう☕' : 'さあ集中スタート✦', 2400);
    updateDialVisuals();
  }

  // ==================== 計測中の状態の保存と再開 ====================
  // iPhone がアプリを裏で終了させても、開き直したときに続きから計測できるようにする
  const TIMER_SNAPSHOT_KEY = 'timer_running_snapshot_v1';
  let snapshotReady = false;

  function saveTimerSnapshot() {
    if (!snapshotReady) return;
    try {
      const untouched = !timer.isRunning && timer.phase === 'focus' && timer.currentSet === 1 &&
        timer.focusElapsedSec === 0 && timer.remainingSec === timer.phaseDurationSec;
      if (untouched) {
        localStorage.removeItem(TIMER_SNAPSHOT_KEY);
        return;
      }
      localStorage.setItem(TIMER_SNAPSHOT_KEY, JSON.stringify({
        isRunning: timer.isRunning,
        phase: timer.phase,
        currentSet: timer.currentSet,
        totalSets: timer.totalSets,
        phaseDurationSec: timer.phaseDurationSec,
        remainingSec: timer.remainingSec,
        phaseEndTimeMs: timer.phaseEndTimeMs,
        focusElapsedSec: timer.focusElapsedSec,
        lastTickMs: timer.lastTickMs,
        sessionStartClock: timer.sessionStartClock,
        sessionStartDate: timer.sessionStartDate,
        examId: state.selectedExamId,
        bookId: state.selectedBookId,
        presetId: state.selectedPresetId,
        task: document.getElementById('taskInput').value || ''
      }));
    } catch (_) {}
  }

  function readTimerSnapshot() {
    try {
      const s = JSON.parse(localStorage.getItem(TIMER_SNAPSHOT_KEY) || 'null');
      const ok = s && (s.phase === 'focus' || s.phase === 'break') &&
        s.phaseDurationSec > 0 && s.remainingSec >= 0 && s.focusElapsedSec >= 0 &&
        (!s.isRunning || (s.phaseEndTimeMs > 0 && s.lastTickMs > 0));
      return ok ? s : null;
    } catch (_) {
      return null;
    }
  }

  function setupPhase(phase, setNo) {
    const preset = getCurrentPreset();
    timer.phase = phase;
    timer.currentSet = setNo;
    const isFinalSet = setNo >= timer.totalSets;
    const mins = phase === 'focus'
      ? preset.focusMin
      : ((isFinalSet && preset.longBreakMin > 0) ? preset.longBreakMin : preset.breakMin);
    timer.phaseDurationSec = Math.max(1, Number(mins) || 1) * 60;
    timer.remainingSec = timer.phaseDurationSec;
    timer.focusElapsedSec = 0;
    timer.sessionStartClock = null;
    timer.sessionStartDate = null;
  }

  function restoreTimerSnapshot() {
    const s = readTimerSnapshot();
    if (!s || timer.isRunning) {
      snapshotReady = true;
      saveTimerSnapshot();
      return;
    }

    if (getActiveExams().some((e) => e.id === s.examId)) state.selectedExamId = s.examId;
    if (s.bookId === BOOK_NONE_ID || getActiveBooks().some((b) => b.id === s.bookId)) state.selectedBookId = s.bookId;
    if (getActivePresets().some((p) => p.id === s.presetId)) state.selectedPresetId = s.presetId;
    const taskInput = document.getElementById('taskInput');
    if (s.task) {
      taskInput.value = s.task;
      document.getElementById('clearTaskBtn').classList.remove('hidden');
    }
    timer.phase = s.phase;
    timer.currentSet = s.currentSet;
    timer.totalSets = s.totalSets;
    timer.phaseDurationSec = s.phaseDurationSec;
    timer.remainingSec = s.remainingSec;
    timer.focusElapsedSec = s.focusElapsedSec;
    timer.sessionStartClock = s.sessionStartClock;
    timer.sessionStartDate = s.sessionStartDate || null;

    const now = Date.now();
    if (!s.isRunning) {
      snapshotReady = true;
      refreshAllViews();
      showToast('一時停止中の計測を元に戻しました');
    } else if (now < s.phaseEndTimeMs) {
      if (s.phase === 'focus') timer.focusElapsedSec += Math.max(0, now - s.lastTickMs) / 1000;
      timer.remainingSec = Math.ceil((s.phaseEndTimeMs - now) / 1000);
      snapshotReady = true;
      refreshAllViews();
      startTimer(true);
      if (state.settings.autoFullscreen) enterFocusFullscreen();
      showToast('計測の続きから再開しました');
    } else if (s.phase === 'break') {
      const wasFinal = s.currentSet >= s.totalSets;
      setupPhase('focus', wasFinal ? 1 : s.currentSet + 1);
      snapshotReady = true;
      refreshAllViews();
      showToast('休憩は終わっています。準備ができたらスタートしてね');
    } else {
      // 選び終わるまで保存データは残す（ここで閉じても、次に開いたときにもう一度きく）
      refreshAllViews();
      askHowToRecord(s);
    }
  }

  function askHowToRecord(s) {
    const modal = document.getElementById('resumeModal');
    const fullSec = Math.max(s.phaseDurationSec, Math.round(s.focusElapsedSec));
    const partialSec = Math.round(s.focusElapsedSec);
    const exam = getSelectedExam();
    const endDate = new Date(s.phaseEndTimeMs);
    document.getElementById('resumeModalDesc').textContent =
      `${(s.sessionStartDate || formatLocalDate(endDate)).replace(/-/g, '/')} ${s.sessionStartClock || ''}〜「${exam ? exam.name : '未分類'}」の計測中にアプリが閉じて、そのまま終了時刻（${formatLocalTime(endDate)}）を過ぎました。どう記録しますか？`;
    const fullBtn = document.getElementById('resumeFullBtn');
    const partialBtn = document.getElementById('resumePartialBtn');
    fullBtn.textContent = `最後まで勉強した（${formatJapaneseDuration(fullSec)}）`;
    partialBtn.textContent = `閉じたところまで（${formatJapaneseDuration(partialSec)}）`;
    partialBtn.classList.toggle('hidden', partialSec < 10);

    const finish = (sec, endMs, completed) => {
      modal.classList.add('hidden');
      snapshotReady = true;
      if (sec > 0) {
        recordFocusSession(sec, endMs);
        showToast(`勉強時間（${formatJapaneseDuration(sec)}）を記録しました！`);
      }
      setupPhase(completed ? 'break' : 'focus', s.currentSet);
      updateDialVisuals();
    };
    fullBtn.onclick = () => finish(fullSec, s.phaseEndTimeMs, true);
    partialBtn.onclick = () => finish(partialSec, s.lastTickMs, false);
    document.getElementById('resumeDiscardBtn').onclick = () => finish(0, 0, false);
    modal.classList.remove('hidden');
  }

  // 同じアプリを2つの画面で開いたとき、同じ計測を二重に再開・記録しないようにする
  function initTimerSnapshot(retry = true) {
    if (!navigator.locks) {
      restoreTimerSnapshot();
      return;
    }
    navigator.locks.request('timer-main-window', { ifAvailable: true }, (lock) => {
      if (!lock) {
        if (retry) setTimeout(() => initTimerSnapshot(false), 500);
        return undefined;
      }
      restoreTimerSnapshot();
      return new Promise(() => {});
    }).catch(() => {});
  }

  function saveSnapshotOnLeave() {
    if (timer.isRunning) tickTimer();
    saveTimerSnapshot();
  }
  window.addEventListener('pagehide', saveSnapshotOnLeave);

  // ==================== FULLSCREEN & WAKE LOCK ====================
  async function acquireWakeLock() {
    if ('wakeLock' in navigator && !timer.wakeLock) {
      try {
        timer.wakeLock = await navigator.wakeLock.request('screen');
        timer.wakeLock.addEventListener('release', () => { timer.wakeLock = null; });
      } catch (_) {}
    }
  }

  function releaseWakeLock() {
    if (timer.wakeLock) {
      timer.wakeLock.release().catch(() => {});
      timer.wakeLock = null;
    }
  }

  function enterFocusFullscreen() {
    timer.isFocusFullscreen = true;
    document.body.classList.add('is-focus-fullscreen');
    document.getElementById('enterFsIcon').classList.add('hidden');
    document.getElementById('exitFsIcon').classList.remove('hidden');

    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    bumpFullscreenActivity();
  }

  function exitFocusFullscreen() {
    timer.isFocusFullscreen = false;
    document.body.classList.remove('is-focus-fullscreen', 'fs-idle');
    document.getElementById('enterFsIcon').classList.remove('hidden');
    document.getElementById('exitFsIcon').classList.add('hidden');
    if (timer.fsIdleTimer) clearTimeout(timer.fsIdleTimer);

    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  function bumpFullscreenActivity() {
    if (!timer.isFocusFullscreen) return;
    document.body.classList.remove('fs-idle');
    if (timer.fsIdleTimer) clearTimeout(timer.fsIdleTimer);
    if (timer.isRunning) {
      timer.fsIdleTimer = setTimeout(() => {
        if (timer.isFocusFullscreen && timer.isRunning) {
          document.body.classList.add('fs-idle');
        }
      }, 2600);
    }
  }

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && timer.isFocusFullscreen) exitFocusFullscreen();
  });

  ['mousemove', 'mousedown', 'touchstart', 'keydown'].forEach((evtName) => {
    window.addEventListener(evtName, (e) => {
      if (evtName === 'keydown' && e.key === 'Escape' && timer.isFocusFullscreen) {
        exitFocusFullscreen();
        return;
      }
      if (timer.isFocusFullscreen) bumpFullscreenActivity();
    }, { passive: true });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && timer.isRunning) {
      tickTimer();
      acquireWakeLock();
    } else if (document.visibilityState === 'hidden') {
      saveSnapshotOnLeave();
    }
  });

  // 自動で再開したときも終了音が鳴るように、最初のタップで音を使えるようにする
  document.addEventListener('pointerup', () => { if (timer.isRunning) ensureAudioUnlocked(); }, { passive: true });

  // ==================== RENDERING: EXAM CHIPS & REFERENCE BOOK CHIPS ====================
  function calcDaysUntil(dateStr) {
    if (!dateStr) return null;
    const todayStr = formatLocalDate(new Date());
    const t0 = new Date(todayStr + 'T00:00:00');
    const t1 = new Date(dateStr + 'T00:00:00');
    return Math.round((t1 - t0) / 86400000);
  }

  function renderExamAndBookSelectors() {
    const exams = getActiveExams();
    if (state.selectedExamId && !exams.some((e) => e.id === state.selectedExamId)) {
      state.selectedExamId = exams[0] ? exams[0].id : '';
    }

    // 1. Exam Chips on Timer Card
    const examWrap = document.getElementById('examChipsContainer');
    examWrap.innerHTML = '';

    if (exams.length === 0) {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'add-chip-inline';
      addBtn.textContent = '＋ 最初の科目を登録する';
      addBtn.addEventListener('click', openQuickExamModal);
      examWrap.appendChild(addBtn);
    } else {
      exams.forEach((ex) => {
        const diff = calcDaysUntil(ex.date);
        const dayTag = diff != null ? (diff > 0 ? `あと${diff}日` : (diff === 0 ? '当日!' : '')) : '';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'subject-chip' + (ex.id === state.selectedExamId ? ' active' : '');
        btn.style.setProperty('--chip-color', ex.color || '#f6a8cf');
        btn.innerHTML = `<span class="dot" style="background:${ex.color || '#f6a8cf'}"></span><span>${escapeHtml(ex.name)}</span>${dayTag ? `<span class="chip-sub">${dayTag}</span>` : ''}`;
        btn.addEventListener('click', () => {
          state.selectedExamId = ex.id;
          // Validate book belongs to this exam
          const validBooks = getBooksForExam(ex.id);
          if (state.selectedBookId !== BOOK_NONE_ID && !validBooks.some((b) => b.id === state.selectedBookId)) {
            state.selectedBookId = validBooks.length === 1 ? validBooks[0].id : '';
          }
          state.settingsUpdatedAt = Date.now();
          saveAndSync();
          renderExamAndBookSelectors();
          updateDialVisuals();
        });
        examWrap.appendChild(btn);
      });
    }

    // 2. Reference Book Chips on Timer Card
    const bookWrap = document.getElementById('bookChipsContainer');
    bookWrap.innerHTML = '';
    const availableBooks = getBooksForExam(state.selectedExamId);

    if (state.selectedBookId && state.selectedBookId !== BOOK_NONE_ID && !availableBooks.some((b) => b.id === state.selectedBookId)) {
      state.selectedBookId = '';
    }

    availableBooks.forEach((bk) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'subject-chip' + (bk.id === state.selectedBookId ? ' active' : '');
      btn.style.setProperty('--chip-color', '#7dd3fc');
      btn.innerHTML = `<span>📖 ${escapeHtml(bk.name)}</span>`;
      btn.addEventListener('click', () => {
        state.selectedBookId = bk.id;
        state.settingsUpdatedAt = Date.now();
        saveAndSync();
        renderExamAndBookSelectors();
        updateDialVisuals();
      });
      bookWrap.appendChild(btn);
    });

    // "No reference book" option
    const noneBtn = document.createElement('button');
    noneBtn.type = 'button';
    noneBtn.className = 'subject-chip' + (state.selectedBookId === BOOK_NONE_ID ? ' active' : '');
    noneBtn.style.setProperty('--chip-color', '#94a3b8');
    noneBtn.innerHTML = '<span>参考書なし（演習・その他）</span>';
    noneBtn.addEventListener('click', () => {
      state.selectedBookId = BOOK_NONE_ID;
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
      renderExamAndBookSelectors();
      updateDialVisuals();
    });
    bookWrap.appendChild(noneBtn);

    if (availableBooks.length === 0) {
      const addBookBtn = document.createElement('button');
      addBookBtn.type = 'button';
      addBookBtn.className = 'add-chip-inline';
      addBookBtn.style.borderColor = 'rgba(125,211,252,0.45)';
      addBookBtn.style.color = '#cceeff';
      addBookBtn.textContent = '＋ 参考書を登録する';
      addBookBtn.addEventListener('click', openQuickBookModal);
      bookWrap.appendChild(addBookBtn);
    }

    populateDropdowns(exams);
  }

  function populateDropdowns(exams) {
    const allBooks = getActiveBooks();

    // Settings Book Form Exam Select
    const bookExamSel = document.getElementById('bookExamSelect');
    const prevBe = bookExamSel.value;
    bookExamSel.innerHTML = '<option value="">すべての科目で共通</option>' +
      exams.map((e) => `<option value="${e.id}">${escapeHtml(e.name)}</option>`).join('');
    if ([...bookExamSel.options].some((o) => o.value === prevBe)) bookExamSel.value = prevBe;
    else if (state.selectedExamId) bookExamSel.value = state.selectedExamId;

    // Analytics Book Filter by Exam
    const bookFilterSel = document.getElementById('bookExamFilterSelect');
    const prevBf = bookFilterSel.value || 'all';
    bookFilterSel.innerHTML = '<option value="all">すべての科目</option>' +
      exams.map((e) => `<option value="${escapeHtml(e.name)}">${escapeHtml(e.name)}</option>`).join('');
    if ([...bookFilterSel.options].some((o) => o.value === prevBf)) bookFilterSel.value = prevBf;

    // Log filters
    const logExamSel = document.getElementById('logExamFilter');
    const prevLe = logExamSel.value || 'all';
    logExamSel.innerHTML = '<option value="all">すべての科目</option>' +
      exams.map((e) => `<option value="${escapeHtml(e.name)}">${escapeHtml(e.name)}</option>`).join('');
    if ([...logExamSel.options].some((o) => o.value === prevLe)) logExamSel.value = prevLe;

    const logBookSel = document.getElementById('logBookFilter');
    const prevLb = logBookSel.value || 'all';
    logBookSel.innerHTML = '<option value="all">すべての参考書</option>' +
      allBooks.map((b) => `<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`).join('') +
      '<option value="参考書なし">参考書なし</option>';
    if ([...logBookSel.options].some((o) => o.value === prevLb)) logBookSel.value = prevLb;

    // Manual Log Modal selects
    const manExamSel = document.getElementById('manualExamSelect');
    manExamSel.innerHTML = exams.length
      ? exams.map((e) => `<option value="${e.id}">${escapeHtml(e.name)}</option>`).join('')
      : '<option value="">未分類（先に科目の登録を推奨）</option>';
    if (state.selectedExamId && exams.some((e) => e.id === state.selectedExamId)) {
      manExamSel.value = state.selectedExamId;
    }
    populateManualBookSelect(manExamSel.value);
  }

  function populateManualBookSelect(examId) {
    const books = getBooksForExam(examId);
    const manBookSel = document.getElementById('manualBookSelect');
    manBookSel.innerHTML = books.map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('') +
      `<option value="${BOOK_NONE_ID}">参考書なし（演習・その他）</option>`;
  }

  function renderRecentTaskChips() {
    const container = document.getElementById('recentTaskChips');
    const seen = new Set();
    const recent = [];
    const activeSessions = state.sessions.filter((s) => !s.deleted).slice().reverse();
    for (const s of activeSessions) {
      const t = (s.task || '').trim();
      if (t && !seen.has(t)) {
        seen.add(t);
        recent.push(t);
        if (recent.length >= 4) break;
      }
    }
    container.innerHTML = '';
    recent.forEach((taskText) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'recent-task-pill';
      chip.textContent = '↺ ' + taskText;
      chip.addEventListener('click', () => {
        const inp = document.getElementById('taskInput');
        inp.value = taskText;
        document.getElementById('clearTaskBtn').classList.remove('hidden');
        updateDialVisuals();
      });
      container.appendChild(chip);
    });
  }

  function renderPresets() {
    const presets = getActivePresets();
    if (!presets.some((p) => p.id === state.selectedPresetId)) {
      state.selectedPresetId = presets[0].id;
    }

    const container = document.getElementById('presetListContainer');
    container.innerHTML = '';

    presets.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'preset-card' + (p.id === state.selectedPresetId ? ' active' : '');
      card.innerHTML = `
        <div class="preset-card-top">
          <span class="preset-name">${escapeHtml(p.name)}</span>
          <button type="button" class="preset-edit-btn" title="編集">✎</button>
        </div>
        <div class="preset-spec">${p.focusMin}分 ⇄ 休${p.breakMin}分</div>
        <div class="preset-sets">${p.sets}セット${p.longBreakMin > 0 ? ` · 長休${p.longBreakMin}分` : ''}</div>
      `;

      card.addEventListener('click', (e) => {
        if (e.target.closest('.preset-edit-btn')) {
          openPresetModal(p);
          return;
        }
        if (timer.isRunning) {
          showToast('タイマー停止中にサイクルを変更できます');
          return;
        }
        confirmUnsavedThen(() => {
          state.selectedPresetId = p.id;
          state.settingsUpdatedAt = Date.now();
          saveAndSync();
          loadPresetIntoTimer(true);
          renderPresets();
        });
      });
      container.appendChild(card);
    });

    renderCycleTimeline();
  }

  function renderCycleTimeline() {
    const preset = getCurrentPreset();
    const container = document.getElementById('cycleTimelinePreview');
    if (!preset) return;
    const steps = [];
    for (let s = 1; s <= preset.sets; s++) {
      const isFocusCurrent = timer.phase === 'focus' && timer.currentSet === s;
      const isFocusDone = s < timer.currentSet || (s === timer.currentSet && timer.phase === 'break');
      steps.push(`<div class="flow-step focus-step ${isFocusCurrent ? 'current' : ''} ${isFocusDone ? 'done' : ''}">勉${preset.focusMin}m</div>`);

      const bMin = (s === preset.sets && preset.longBreakMin > 0) ? preset.longBreakMin : preset.breakMin;
      const isBreakCurrent = timer.phase === 'break' && timer.currentSet === s;
      const isBreakDone = s < timer.currentSet;
      steps.push(`<div class="flow-step break-step ${isBreakCurrent ? 'current' : ''} ${isBreakDone ? 'done' : ''}">休${bMin}m</div>`);
    }
    container.innerHTML = steps.join('');
  }

  // ==================== EXAMS & BOOKS SETTINGS LISTS ====================
  // 科目・参考書の削除。勉強記録は消えない。「元に戻す」で選択中だった状態も戻す
  function deleteWithUndo(listName, id) {
    const target = state[listName].find((x) => x.id === id);
    if (!target || target.deleted) return;
    const prevSelected = { examId: state.selectedExamId, bookId: state.selectedBookId };
    const setDeleted = (deleted) => {
      // 同期でデータが入れ替わっていることがあるので、毎回さがし直す
      const item = state[listName].find((x) => x.id === id);
      if (!item) return;
      item.deleted = deleted;
      item.updatedAt = Date.now();
      if (!deleted) {
        state.selectedExamId = prevSelected.examId;
        state.selectedBookId = prevSelected.bookId;
      }
      state.settingsUpdatedAt = Date.now();
      refreshAllViews();
      saveAndSync();
      renderQuickExamList();
      renderQuickBookList();
    };
    setDeleted(true);
    showToast(`${listName === 'exams' ? '科目' : '参考書'}「${target.name}」を削除しました`, {
      label: '元に戻す',
      onClick: () => setDeleted(false)
    });
  }

  function renderExamsAndBooksManagement() {
    const exams = getActiveExams();
    const books = getActiveBooks();
    const sessions = state.sessions.filter((s) => !s.deleted);

    const primary = exams.find((e) => e.isPrimary) || exams.find((e) => e.date) || exams[0] || null;
    const pillLabel = document.getElementById('examPillLabel');
    const pillDays = document.getElementById('examPillDays');
    const heroBadge = document.getElementById('analyticsExamCountdown');
    const heroTitle = document.getElementById('analyticsExamTitle');
    const heroPace = document.getElementById('analyticsExamPace');

    if (primary) {
      const examStudiedHours = sessions
        .filter((s) => s.examId === primary.id || (s.examName || s.subjectName) === primary.name)
        .reduce((acc, s) => acc + (s.durationSec || 0), 0) / 3600;

      if (primary.date) {
        const diff = calcDaysUntil(primary.date);
        const dayText = diff > 0 ? `あと${diff}日` : (diff === 0 ? '当日!' : '終了');
        const dBadge = diff > 0 ? `D-${diff}` : (diff === 0 ? 'D-DAY' : `D+${Math.abs(diff)}`);

        pillLabel.textContent = primary.name;
        pillDays.textContent = dayText;
        heroBadge.textContent = dBadge;
        heroTitle.textContent = `${primary.name}（${primary.date.replace(/-/g, '/')}）まで ${dayText}`;

        if (primary.targetHours > 0 && diff > 0) {
          const remHours = Math.max(0, primary.targetHours - examStudiedHours);
          heroPace.textContent = `累計 ${examStudiedHours.toFixed(1)}h / 目標 ${primary.targetHours}h（残り1日あたり ${(remHours / diff).toFixed(1)}時間 ペース）`;
        } else {
          heroPace.textContent = `この科目の累計勉強時間: ${examStudiedHours.toFixed(1)}時間`;
        }
      } else {
        pillLabel.textContent = primary.name;
        pillDays.textContent = `${examStudiedHours.toFixed(1)}h`;
        heroBadge.textContent = `${examStudiedHours.toFixed(1)}h`;
        heroTitle.textContent = `🎓 ${primary.name}`;
        heroPace.textContent = primary.targetHours > 0
          ? `目標 ${primary.targetHours}時間 中 ${examStudiedHours.toFixed(1)}時間 完了（試験日を設定すると残り日数も表示）`
          : '試験日が決まったら設定タブから日付を追加できます';
      }
    } else {
      pillLabel.textContent = '科目・試験日';
      pillDays.textContent = '+ 設定';
      heroBadge.textContent = 'D---';
      heroTitle.textContent = '科目を登録してカウントダウンと勉強時間を管理';
      heroPace.textContent = '「＋ 科目を追加」から登録できます';
    }

    // Settings Exam List
    const examListEl = document.getElementById('examListContainer');
    if (!exams.length) {
      examListEl.innerHTML = '<div class="empty-state">登録された科目はまだありません</div>';
    } else {
      examListEl.innerHTML = '';
      exams.forEach((ex) => {
        const diff = ex.date ? calcDaysUntil(ex.date) : null;
        const dStr = diff != null ? (diff > 0 ? `あと ${diff} 日` : (diff === 0 ? '当日！' : '終了')) : '日付未設定';
        const studiedSec = sessions
          .filter((s) => s.examId === ex.id || (s.examName || s.subjectName) === ex.name)
          .reduce((acc, s) => acc + (s.durationSec || 0), 0);
        const isPrim = primary && primary.id === ex.id;

        const row = document.createElement('div');
        row.className = 'exam-item-card' + (isPrim ? ' is-primary' : '');
        row.innerHTML = `
          <div class="exam-item-left">
            <span style="width:12px;height:12px;border-radius:50%;background:${ex.color || '#f6a8cf'};flex-shrink:0"></span>
            <div>
              <strong>${escapeHtml(ex.name)}</strong>
              <div style="font-size:0.75rem;color:var(--text-sub)">
                ${ex.date ? ex.date.replace(/-/g, '/') + ` (${dStr})` : '試験日未設定'}
                · 累計 ${formatJapaneseDuration(studiedSec)}
                ${ex.targetHours ? ` / 目標${ex.targetHours}h` : ''}
              </div>
            </div>
          </div>
          <div class="btn-row">
            ${!isPrim ? '<button type="button" class="mini-action-btn pin-exam">ヘッダー表示</button>' : '<span class="today-mini-stat">メイン</span>'}
            <button type="button" class="log-del-btn del-exam" title="削除">🗑</button>
          </div>
        `;
        const pinBtn = row.querySelector('.pin-exam');
        if (pinBtn) {
          pinBtn.addEventListener('click', () => {
            state.exams.forEach((it) => { it.isPrimary = it.id === ex.id; it.updatedAt = Date.now(); });
            saveAndSync();
            refreshAllViews();
          });
        }
        row.querySelector('.del-exam').addEventListener('click', () => {
          deleteWithUndo('exams', ex.id);
        });
        examListEl.appendChild(row);
      });
    }

    // Settings Book List
    const bookListEl = document.getElementById('bookListContainer');
    if (!books.length) {
      bookListEl.innerHTML = '<div class="empty-state">登録された参考書はまだありません</div>';
    } else {
      bookListEl.innerHTML = '';
      books.forEach((bk) => {
        const linkedExam = exams.find((e) => e.id === bk.examId);
        const studiedSec = sessions
          .filter((s) => s.bookId === bk.id || s.bookName === bk.name)
          .reduce((acc, s) => acc + (s.durationSec || 0), 0);

        const row = document.createElement('div');
        row.className = 'exam-item-card';
        row.innerHTML = `
          <div class="exam-item-left">
            <span>📖</span>
            <div>
              <strong>${escapeHtml(bk.name)}</strong>
              <div style="font-size:0.75rem;color:var(--text-sub)">
                対象: ${linkedExam ? escapeHtml(linkedExam.name) : 'すべての科目共通'}
                · 累計 ${formatJapaneseDuration(studiedSec)}
              </div>
            </div>
          </div>
          <button type="button" class="log-del-btn del-book" title="削除">🗑</button>
        `;
        row.querySelector('.del-book').addEventListener('click', () => {
          deleteWithUndo('books', bk.id);
        });
        bookListEl.appendChild(row);
      });
    }
  }

  // ==================== ANALYTICS DASHBOARD ====================
  function getWeekMondayStr(dateObj) {
    const d = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return formatLocalDate(d);
  }

  function renderAnalytics() {
    const sessions = state.sessions.filter((s) => !s.deleted);
    const now = new Date();
    const todayStr = formatLocalDate(now);
    const thisWeekMon = getWeekMondayStr(now);
    const lastWeekDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
    const lastWeekMon = getWeekMondayStr(lastWeekDate);
    const thisMonthPrefix = todayStr.slice(0, 7);

    let todaySec = 0, todaySets = 0;
    let weekSec = 0, lastWeekSec = 0;
    let monthSec = 0, monthSets = 0;
    let totalSec = 0;
    const monthStudyDays = new Set();
    const dayTotalsMap = new Map();

    sessions.forEach((s) => {
      const sec = Number(s.durationSec) || 0;
      totalSec += sec;
      dayTotalsMap.set(s.date, (dayTotalsMap.get(s.date) || 0) + sec);

      if (s.date === todayStr) { todaySec += sec; todaySets++; }
      if (s.date >= thisWeekMon && s.date <= todayStr) weekSec += sec;
      else if (s.date >= lastWeekMon && s.date < thisWeekMon) lastWeekSec += sec;
      if (s.date && s.date.startsWith(thisMonthPrefix)) {
        monthSec += sec;
        monthSets++;
        monthStudyDays.add(s.date);
      }
    });

    document.getElementById('todayMiniStat').textContent = `今日 ${formatJapaneseDuration(todaySec)}`;

    const goalSec = Math.max(10, Number(state.settings.dailyGoalMinutes) || 180) * 60;
    const goalPct = Math.min(999, Math.round((todaySec / goalSec) * 100));
    document.getElementById('kpiTodayTime').textContent = formatHoursMinutes(todaySec);
    document.getElementById('kpiTodayGoalPct').textContent = `${goalPct}%`;
    document.getElementById('kpiTodayBar').style.width = `${Math.min(100, goalPct)}%`;
    document.getElementById('kpiTodayFoot').textContent = `目標 ${formatJapaneseDuration(goalSec)} / ${todaySets}セット`;

    document.getElementById('kpiWeekTime').textContent = formatHoursMinutes(weekSec);
    const dayOfWeekIndex = ((now.getDay() + 6) % 7) + 1;
    document.getElementById('kpiWeekFoot').textContent = `1日平均 ${formatJapaneseDuration(weekSec / dayOfWeekIndex)}`;
    if (lastWeekSec > 0) {
      const diffPct = Math.round(((weekSec - lastWeekSec) / lastWeekSec) * 100);
      document.getElementById('kpiWeekDiff').textContent = `先週比 ${diffPct >= 0 ? '+' : ''}${diffPct}%`;
    } else {
      document.getElementById('kpiWeekDiff').textContent = '今週';
    }

    document.getElementById('kpiMonthTime').textContent = formatHoursMinutes(monthSec);
    document.getElementById('kpiMonthDays').textContent = `${monthStudyDays.size}日`;
    document.getElementById('kpiMonthFoot').textContent = `完了セット: ${monthSets}回`;

    const { currentStreak, bestStreak } = computeStreaks(dayTotalsMap, todayStr);
    const peakLabel = computePeakTimeLabel(sessions);
    document.getElementById('kpiTotalTime').textContent = formatHoursMinutes(totalSec);
    document.getElementById('kpiStreakBadge').textContent = `🔥 ${currentStreak}日`;
    document.getElementById('kpiTotalFoot').textContent = `最長: ${bestStreak}日 · ピーク: ${peakLabel}`;

    renderPeriodBarChart(sessions);
    renderExamBreakdown(sessions);
    renderBookBreakdown(sessions);
    const weekSetCount = sessions.filter((s) => s.date >= thisWeekMon && s.date <= todayStr).length;
    renderWeeklyConstellation(sessions, thisWeekMon, weekSetCount);
    renderHeatmap(dayTotalsMap);
    renderTimeOfDayChart(sessions);
    renderStudyLogList(sessions);
  }

  function computeStreaks(dayTotalsMap, todayStr) {
    let currentStreak = 0;
    const cursor = new Date(todayStr + 'T00:00:00');
    if (!dayTotalsMap.get(todayStr)) cursor.setDate(cursor.getDate() - 1);
    while (dayTotalsMap.get(formatLocalDate(cursor)) > 0) {
      currentStreak++;
      cursor.setDate(cursor.getDate() - 1);
    }

    const sortedDays = Array.from(dayTotalsMap.keys()).filter((d) => dayTotalsMap.get(d) > 0).sort();
    let bestStreak = 0, run = 0, prevMs = null;
    sortedDays.forEach((d) => {
      const ms = new Date(d + 'T00:00:00').getTime();
      if (prevMs !== null && Math.round((ms - prevMs) / 86400000) === 1) run++;
      else run = 1;
      if (run > bestStreak) bestStreak = run;
      prevMs = ms;
    });
    return { currentStreak, bestStreak };
  }

  function computePeakTimeLabel(sessions) {
    if (!sessions.length) return '--';
    const buckets = { '朝': 0, '昼': 0, '夕方': 0, '夜': 0 };
    sessions.forEach((s) => {
      const hr = parseInt((s.startTime || '12:00').split(':')[0], 10);
      if (hr >= 5 && hr < 12) buckets['朝'] += s.durationSec;
      else if (hr >= 12 && hr < 17) buckets['昼'] += s.durationSec;
      else if (hr >= 17 && hr < 21) buckets['夕方'] += s.durationSec;
      else buckets['夜'] += s.durationSec;
    });
    return Object.entries(buckets).sort((a, b) => b[1] - a[1])[0][0];
  }

  function renderPeriodBarChart(sessions) {
    const container = document.getElementById('periodBarChart');
    container.classList.toggle('is-daily', activeChartPeriod === 'daily');

    const exams = getActiveExams();
    const colorMap = new Map(exams.map((e) => [e.name, e.color || '#f6a8cf']));
    const now = new Date();
    const todayStr = formatLocalDate(now);
    const buckets = [];

    if (activeChartPeriod === 'daily') {
      for (let i = 13; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const key = formatLocalDate(d);
        buckets.push({ key, label: `${d.getMonth() + 1}/${d.getDate()}`, isCurrent: key === todayStr, byExam: {}, totalSec: 0 });
      }
      const bMap = new Map(buckets.map((b) => [b.key, b]));
      sessions.forEach((s) => {
        const b = bMap.get(s.date);
        if (b) {
          const name = s.examName || s.subjectName || '未分類';
          b.byExam[name] = (b.byExam[name] || 0) + s.durationSec;
          b.totalSec += s.durationSec;
        }
      });
    } else if (activeChartPeriod === 'weekly') {
      const curMon = new Date(getWeekMondayStr(now) + 'T00:00:00');
      for (let w = 7; w >= 0; w--) {
        const d = new Date(curMon.getFullYear(), curMon.getMonth(), curMon.getDate() - w * 7);
        const key = formatLocalDate(d);
        buckets.push({ key, label: `${d.getMonth() + 1}/${d.getDate()}~`, isCurrent: w === 0, byExam: {}, totalSec: 0 });
      }
      const bMap = new Map(buckets.map((b) => [b.key, b]));
      sessions.forEach((s) => {
        if (!s.date) return;
        const mon = getWeekMondayStr(new Date(s.date + 'T00:00:00'));
        const b = bMap.get(mon);
        if (b) {
          const name = s.examName || s.subjectName || '未分類';
          b.byExam[name] = (b.byExam[name] || 0) + s.durationSec;
          b.totalSec += s.durationSec;
        }
      });
    } else {
      for (let m = 11; m >= 0; m--) {
        const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        buckets.push({ key, label: `${d.getMonth() + 1}月`, isCurrent: m === 0, byExam: {}, totalSec: 0 });
      }
      const bMap = new Map(buckets.map((b) => [b.key, b]));
      sessions.forEach((s) => {
        if (!s.date) return;
        const b = bMap.get(s.date.slice(0, 7));
        if (b) {
          const name = s.examName || s.subjectName || '未分類';
          b.byExam[name] = (b.byExam[name] || 0) + s.durationSec;
          b.totalSec += s.durationSec;
        }
      });
    }

    const maxSec = Math.max(3600, ...buckets.map((b) => b.totalSec));
    container.innerHTML = buckets.map((b) => {
      const heightPx = Math.max(2, Math.round((b.totalSec / maxSec) * 145));
      const topText = b.totalSec > 0
        ? (b.totalSec >= 3600 ? `${(b.totalSec / 3600).toFixed(1)}h` : `${Math.round(b.totalSec / 60)}m`)
        : '';

      const segHtml = Object.entries(b.byExam).map(([eName, sec]) => {
        const segPx = Math.max(2, Math.round((sec / b.totalSec) * heightPx));
        const col = colorMap.get(eName) || '#f6a8cf';
        return `<div class="bar-seg" style="height:${segPx}px;background:${col}" title="${escapeHtml(eName)}: ${formatJapaneseDuration(sec)}"></div>`;
      }).join('');

      return `
        <div class="bar-col ${b.isCurrent ? 'is-today' : ''}">
          <span class="bar-val-top">${topText}</span>
          <div class="bar-stack" style="height:${b.totalSec > 0 ? heightPx : 3}px">${segHtml}</div>
          <span class="bar-x-label">${b.label}</span>
        </div>
      `;
    }).join('');
  }

  // Breakdown 1: By Exam / Qualification
  function renderExamBreakdown(sessions) {
    const range = document.getElementById('examRangeSelect').value;
    const now = new Date();
    const todayStr = formatLocalDate(now);
    const weekMon = getWeekMondayStr(now);
    const monthPre = todayStr.slice(0, 7);

    const filtered = sessions.filter((s) => {
      if (range === 'today') return s.date === todayStr;
      if (range === 'week') return s.date >= weekMon;
      if (range === 'month') return (s.date || '').startsWith(monthPre);
      return true;
    });

    const exams = getActiveExams();
    const examMetaMap = new Map(exams.map((e) => [e.name, e]));
    const totals = new Map();
    const setCounts = new Map();
    let grandTotal = 0;

    // Seed registered exams so user sees all registered qualifications even at 0m
    exams.forEach((e) => {
      totals.set(e.name, 0);
      setCounts.set(e.name, 0);
    });

    filtered.forEach((s) => {
      const name = s.examName || s.subjectName || '未分類';
      totals.set(name, (totals.get(name) || 0) + s.durationSec);
      setCounts.set(name, (setCounts.get(name) || 0) + 1);
      grandTotal += s.durationSec;
    });

    const donutWrap = document.getElementById('examDonutWrap');
    const rankList = document.getElementById('examRankList');

    if (totals.size === 0) {
      donutWrap.innerHTML = `
        <svg viewBox="0 0 120 120" width="132" height="132">
          <circle cx="60" cy="60" r="46" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="14"/>
          <text x="60" y="64" text-anchor="middle" fill="#687387" font-size="11.5" font-weight="600">科目未登録</text>
        </svg>`;
      rankList.innerHTML = '<div class="empty-state" style="padding:10px">科目を登録して勉強を始めると、科目ごとの合計時間が算出されます</div>';
      return;
    }

    const entries = Array.from(totals.entries()).sort((a, b) => b[1] - a[1]);
    const r = 46;
    const circ = 2 * Math.PI * r;
    let offset = 0;

    const circlesXml = grandTotal > 0
      ? entries.filter(([, sec]) => sec > 0).map(([name, sec], idx) => {
          const frac = sec / grandTotal;
          const dash = frac * circ;
          const meta = examMetaMap.get(name);
          const col = (meta && meta.color) || COLOR_PALETTE[idx % COLOR_PALETTE.length];
          const svgSeg = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${col}" stroke-width="14"
            stroke-dasharray="${dash.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
            transform="rotate(-90 60 60)"/>`;
          offset += dash;
          return svgSeg;
        }).join('')
      : `<circle cx="60" cy="60" r="${r}" fill="none" stroke="rgba(190,160,232,0.22)" stroke-width="14"/>`;

    donutWrap.innerHTML = `
      <svg viewBox="0 0 120 120" width="136" height="136">
        ${circlesXml}
        <text x="60" y="58" text-anchor="middle" fill="#7a5aa6" font-family="Quicksand, Inter, sans-serif" font-size="15" font-weight="700">${(grandTotal / 3600).toFixed(1)}h</text>
        <text x="60" y="73" text-anchor="middle" fill="#a593c4" font-size="9.5">合計時間</text>
      </svg>
    `;

    rankList.innerHTML = entries.map(([name, sec], idx) => {
      const pct = grandTotal > 0 ? Math.round((sec / grandTotal) * 100) : 0;
      const sets = setCounts.get(name) || 0;
      const meta = examMetaMap.get(name);
      const col = (meta && meta.color) || COLOR_PALETTE[idx % COLOR_PALETTE.length];
      const diff = meta && meta.date ? calcDaysUntil(meta.date) : null;
      const dayBadge = diff != null ? (diff > 0 ? ` · あと${diff}日` : (diff === 0 ? ' · 当日!' : '')) : '';

      return `
        <div class="subj-rank-item">
          <div class="subj-rank-top">
            <span class="subj-rank-name">
              <span style="width:9px;height:9px;border-radius:50%;background:${col};flex-shrink:0"></span>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(name)}</span>
            </span>
            <span class="subj-rank-meta">${formatJapaneseDuration(sec)} (${sets}回${dayBadge})</span>
          </div>
          <div class="subj-rank-bar"><div class="subj-rank-fill" style="width:${pct}%;background:${col}"></div></div>
        </div>
      `;
    }).join('');
  }

  // Breakdown 2: By Reference Book
  function renderBookBreakdown(sessions) {
    const examFilterName = document.getElementById('bookExamFilterSelect').value;
    const rankList = document.getElementById('bookRankList');
    const exams = getActiveExams();
    const books = getActiveBooks();

    const filtered = sessions.filter((s) => {
      if (examFilterName && examFilterName !== 'all') {
        return (s.examName || s.subjectName) === examFilterName;
      }
      return true;
    });

    const totals = new Map(); // bookName -> { sec, sets, examName }

    // Seed registered books matching filter
    books.forEach((b) => {
      const linkedExam = exams.find((e) => e.id === b.examId);
      const linkedName = linkedExam ? linkedExam.name : '共通';
      if (examFilterName === 'all' || linkedName === examFilterName || !b.examId) {
        totals.set(b.name, { sec: 0, sets: 0, examLabel: linkedName });
      }
    });

    let maxBookSec = 0;
    filtered.forEach((s) => {
      const bName = s.bookName || '参考書なし';
      const cur = totals.get(bName) || { sec: 0, sets: 0, examLabel: s.examName || s.subjectName || '' };
      cur.sec += s.durationSec;
      cur.sets += 1;
      if (!cur.examLabel && (s.examName || s.subjectName)) cur.examLabel = s.examName || s.subjectName;
      totals.set(bName, cur);
      if (cur.sec > maxBookSec) maxBookSec = cur.sec;
    });

    if (totals.size === 0) {
      rankList.innerHTML = '<div class="empty-state" style="padding:16px">参考書を登録して勉強すると、各参考書ごとの勉強時間がここに表示されます</div>';
      return;
    }

    const entries = Array.from(totals.entries()).sort((a, b) => b[1].sec - a[1].sec);
    const denom = Math.max(60, maxBookSec);

    rankList.innerHTML = entries.map(([bName, info]) => {
      const barPct = info.sec > 0 ? Math.max(4, Math.round((info.sec / denom) * 100)) : 0;
      return `
        <div class="subj-rank-item">
          <div class="subj-rank-top">
            <span class="subj-rank-name">
              <span>📖</span>
              <span class="rank-book">${escapeHtml(bName)}</span>
              ${info.examLabel ? `<span class="rank-exam">[${escapeHtml(info.examLabel)}]</span>` : ''}
            </span>
            <span class="subj-rank-meta">${formatJapaneseDuration(info.sec)} (${info.sets}回)</span>
          </div>
          <div class="subj-rank-bar"><div class="subj-rank-fill" style="width:${barPct}%;background:linear-gradient(90deg, #38bdf8, #a78bfa)"></div></div>
        </div>
      `;
    }).join('');
  }

  function renderHeatmap(dayTotalsMap) {
    const wrap = document.getElementById('studyHeatmap');
    const now = new Date();
    const curMon = new Date(getWeekMondayStr(now) + 'T00:00:00');
    const startMon = new Date(curMon.getFullYear(), curMon.getMonth(), curMon.getDate() - 11 * 7);

    let html = '';
    for (let w = 0; w < 12; w++) {
      html += '<div class="hm-week-col">';
      for (let d = 0; d < 7; d++) {
        const cellDate = new Date(startMon.getFullYear(), startMon.getMonth(), startMon.getDate() + w * 7 + d);
        const dStr = formatLocalDate(cellDate);
        const mins = Math.round((dayTotalsMap.get(dStr) || 0) / 60);
        let lv = 'hm-lv0';
        if (mins >= 180) lv = 'hm-lv4';
        else if (mins >= 100) lv = 'hm-lv3';
        else if (mins >= 45) lv = 'hm-lv2';
        else if (mins > 0) lv = 'hm-lv1';
        html += `<div class="hm-cell ${lv}" title="${dStr.replace(/-/g, '/')}: ${mins}分"></div>`;
      }
      html += '</div>';
    }
    wrap.innerHTML = html;
  }

  function renderTimeOfDayChart(sessions) {
    const container = document.getElementById('timeOfDayChart');
    const slots = [
      { icon: 'cinnamon', label: '朝 (5-11時)', sec: 0 },
      { icon: 'mymelody', label: '昼 (12-16時)', sec: 0 },
      { icon: 'kikilala', label: '夕方 (17-20時)', sec: 0 },
      { icon: 'kuromi',   label: '夜 (21-4時)', sec: 0 }
    ];
    sessions.forEach((s) => {
      const hr = parseInt((s.startTime || '12:00').split(':')[0], 10);
      if (hr >= 5 && hr < 12) slots[0].sec += s.durationSec;
      else if (hr >= 12 && hr < 17) slots[1].sec += s.durationSec;
      else if (hr >= 17 && hr < 21) slots[2].sec += s.durationSec;
      else slots[3].sec += s.durationSec;
    });

    const maxSec = Math.max(60, ...slots.map((s) => s.sec));
    container.innerHTML = slots.map((sl) => {
      const pct = Math.round((sl.sec / maxSec) * 100);
      return `
        <div class="tod-row">
          <span class="tod-label-sanrio">${sanrioIconHtml(sl.icon)}<span>${sl.label}</span></span>
          <div class="tod-track"><div class="tod-fill" style="width:${pct}%"></div></div>
          <span class="tod-time">${formatJapaneseDuration(sl.sec)}</span>
        </div>
      `;
    }).join('');
  }

  function setSessionDeleted(id, deleted) {
    const target = state.sessions.find((x) => x.id === id);
    if (!target) return;
    target.deleted = deleted;
    target.updatedAt = Date.now();
    saveAndSync();
    refreshAllViews();
  }

  // 手動追加と編集で同じ画面を使う（editId があれば編集）
  let editingSessionId = null;

  function openManualLogModal(editId = null) {
    const s = editId ? state.sessions.find((x) => x.id === editId && !x.deleted) : null;
    editingSessionId = s ? s.id : null;
    const examSel = document.getElementById('manualExamSelect');
    const bookSel = document.getElementById('manualBookSelect');
    populateDropdowns(getActiveExams());
    document.getElementById('manualLogTitle').textContent = s ? '勉強記録を編集' : '勉強記録を手動で追加';
    document.getElementById('manualLogSubmitBtn').textContent = s ? '変更を保存' : '記録を追加';
    document.getElementById('manualDateInput').value = s ? s.date : formatLocalDate(new Date());
    document.getElementById('manualMinutesInput').value = s ? Math.max(1, Math.round(s.durationSec / 60)) : 50;
    document.getElementById('manualTaskInput').value = s ? (s.task || '') : '';
    if (s) {
      // 登録から消した科目・参考書の記録でも、元の名前のまま残せるようにする
      const selectOrKeep = (sel, id, label) => {
        if (id && [...sel.options].some((o) => o.value === id)) {
          sel.value = id;
        } else {
          sel.insertAdjacentHTML('afterbegin', `<option value="${KEEP_ORIGINAL}">${escapeHtml(label)}</option>`);
          sel.value = KEEP_ORIGINAL;
        }
      };
      selectOrKeep(examSel, s.examId, s.examName || s.subjectName || '未分類');
      populateManualBookSelect(examSel.value);
      selectOrKeep(bookSel, s.bookId, s.bookName || '参考書なし');
    }
    document.getElementById('manualLogModal').classList.remove('hidden');
  }
  const KEEP_ORIGINAL = '__keep__';

  function renderStudyLogList(sessions) {
    const listEl = document.getElementById('studyLogList');
    const examFilter = document.getElementById('logExamFilter').value;
    const bookFilter = document.getElementById('logBookFilter').value;
    const query = (document.getElementById('logSearchInput').value || '').trim().toLowerCase();

    const filtered = sessions
      .filter((s) => {
        const eName = s.examName || s.subjectName || '未分類';
        const bName = s.bookName || '参考書なし';
        if (examFilter && examFilter !== 'all' && eName !== examFilter) return false;
        if (bookFilter && bookFilter !== 'all' && bName !== bookFilter) return false;
        if (query) {
          const hay = `${eName} ${bName} ${s.task || ''} ${s.date || ''}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.date + (b.startTime || '') + b.updatedAt).localeCompare(a.date + (a.startTime || '') + a.updatedAt));

    if (!filtered.length) {
      listEl.innerHTML = '<div class="empty-state">勉強記録はまだありません。タイマーで勉強を完了するとここに自動記録されます。</div>';
      return;
    }

    listEl.innerHTML = '';
    filtered.slice(0, 150).forEach((s) => {
      const eName = s.examName || s.subjectName || '未分類';
      const bName = s.bookName || '参考書なし';
      const col = s.examColor || s.subjectColor || '#f6a8cf';
      const item = document.createElement('div');
      item.className = 'log-item';
      item.innerHTML = `
        <div class="log-left">
          <span class="log-color-bar" style="background:${col}"></span>
          <div class="log-main-info">
            <div class="log-top-line">
              <span class="log-subj-badge" style="color:${col}">🎓 ${escapeHtml(eName)}</span>
              <span class="log-book-badge">📖 ${escapeHtml(bName)}</span>
              <span class="log-date-str">${escapeHtml((s.date || '').replace(/-/g, '/'))} ${escapeHtml(s.startTime || '')}</span>
            </div>
            ${s.task ? `<div class="log-task-text">${escapeHtml(s.task)}</div>` : ''}
          </div>
        </div>
        <div class="log-right">
          <span class="log-duration">${formatJapaneseDuration(s.durationSec)}</span>
          <button type="button" class="log-del-btn log-edit-btn" title="編集" aria-label="この記録を編集">✏️</button>
          <button type="button" class="log-del-btn log-remove-btn" title="削除" aria-label="この記録を削除">🗑</button>
        </div>
      `;
      item.querySelector('.log-edit-btn').addEventListener('click', () => openManualLogModal(s.id));
      item.querySelector('.log-remove-btn').addEventListener('click', () => {
        setSessionDeleted(s.id, true);
        showToast(`「${eName}」${formatJapaneseDuration(s.durationSec)} を削除しました`, {
          label: '元に戻す',
          onClick: () => setSessionDeleted(s.id, false)
        });
      });
      listEl.appendChild(item);
    });
  }

  // ==================== REAL-TIME SYNC & 1-CLICK MOBILE TUNNEL ====================
  const syncRuntime = {
    lanAvailable: false,
    lanEventSource: null,
    cloudConnected: false,
    cloudPollTimer: null
  };

  // GitHub Pages の公開版には同期サーバーがないので、PC同期の案内を隠してバックアップだけ見せる
  // （?public をつけると、PC版でも公開版の見え方を確認できる）
  const IS_PUBLIC_SITE = /\.github\.io$/.test(location.hostname) || new URLSearchParams(location.search).has('public');

  function applyPublicMode() {
    if (!IS_PUBLIC_SITE) return;
    document.body.classList.add('is-public-site');
    document.getElementById('syncCardTitle').textContent = '勉強記録のバックアップ';
    document.querySelectorAll('[data-public-text]').forEach((el) => { el.textContent = el.dataset.publicText; });
    document.getElementById('syncStatusBtn').title = '勉強記録のバックアップ';
    // すでにクラウド同期を使っている人には、その設定欄だけ残す
    document.getElementById('cloudSyncBox').classList.toggle('pc-sync-only', !getCloudEndpoint());
  }

  function updateSyncStatusUI() {
    const dot = document.getElementById('syncDot');
    const txt = document.getElementById('syncStatusText');
    const badge = document.getElementById('settingsSyncStateBadge');

    if (syncRuntime.lanAvailable || syncRuntime.cloudConnected) {
      dot.className = 'sync-dot online';
      txt.textContent = '同期中';
      badge.textContent = syncRuntime.lanAvailable && syncRuntime.cloudConnected
        ? '🟢 Wi-Fi & クラウド同期中'
        : (syncRuntime.lanAvailable ? '🟢 PC⇄iPhone 自動同期中' : '🟢 クラウド自動同期中');
    } else {
      dot.className = 'sync-dot';
      txt.textContent = IS_PUBLIC_SITE ? 'バックアップ' : '同期設定';
      badge.textContent = '⚪ この端末に自動保存中';
    }
  }

  async function initLanSync() {
    if (location.protocol === 'file:') {
      renderLanPanelOffline();
      updateSyncStatusUI();
      return;
    }

    try {
      const res = await fetch('./api/info', { cache: 'no-store' });
      if (!res.ok) throw new Error('No local sync API');
      const info = await res.json();
      syncRuntime.lanAvailable = true;
      renderLanAndMobilePanels(info);
      updateSyncStatusUI();

      await pullFromLan();

      if ('EventSource' in window) {
        const es = new EventSource(`./api/events?clientId=${CLIENT_ID}`);
        syncRuntime.lanEventSource = es;
        es.onmessage = (ev) => {
          try {
            const payload = JSON.parse(ev.data);
            if (payload && payload.sender !== CLIENT_ID && payload.state) {
              applyIncomingRemoteState(payload.state);
            }
          } catch (_) {}
        };
      }

      setInterval(() => {
        if (document.visibilityState === 'visible') pullFromLan();
      }, 4000);
    } catch (_) {
      syncRuntime.lanAvailable = false;
      renderLanPanelOffline();
      updateSyncStatusUI();
    }
  }

  function renderLanAndMobilePanels(info) {
    // 1. Home Wi-Fi QR
    const qrBox = document.getElementById('lanQrBox');
    const statusLine = document.getElementById('lanServerStatusLine');
    const urlList = document.getElementById('lanUrlList');
    const wifiUrl = info.wifiUrl || (info.urls && info.urls[0]) || location.origin;

    statusLine.textContent = '🟢 同期サーバー稼働中（黒い画面なしでバックグラウンド動作中）';
    document.getElementById('stopServerBtn').classList.remove('hidden');
    if (info.qrSvg) {
      qrBox.innerHTML = info.qrSvg;
      qrBox.classList.remove('hidden');
    }
    urlList.innerHTML = buildCopyUrlPillHtml(wifiUrl);

    // 2. Tailscale Fixed Mobile QR (if PC has 100.x.x.x)
    const tsPanel = document.getElementById('tailscalePanel');
    if (info.tailscaleUrl) {
      tsPanel.classList.remove('hidden');
      document.getElementById('tailscaleQrBox').innerHTML = info.tailscaleQrSvg || '';
      document.getElementById('tailscaleUrlWrap').innerHTML = buildCopyUrlPillHtml(info.tailscaleUrl);
    } else {
      tsPanel.classList.add('hidden');
    }

    // 3. Active Cloudflare Mobile Tunnel (if running)
    if (info.tunnelUrl) {
      showTunnelActiveUI(info.tunnelUrl, info.tunnelQrSvg);
    }
  }

  function buildCopyUrlPillHtml(url) {
    const safe = escapeHtml(url);
    return `
      <div class="lan-url-pill">
        <span>${safe}</span>
        <button type="button" class="mini-action-btn" onclick="navigator.clipboard && navigator.clipboard.writeText('${safe}')">コピー</button>
      </div>
    `;
  }

  function showTunnelActiveUI(tunnelUrl, tunnelQrSvg) {
    document.getElementById('tunnelResultPanel').classList.remove('hidden');
    document.getElementById('stopTunnelBtn').classList.remove('hidden');
    document.getElementById('startTunnelBtn').textContent = '🔄 外出先URLを再確認';
    if (tunnelQrSvg) {
      document.getElementById('tunnelQrBox').innerHTML = tunnelQrSvg;
    }
    document.getElementById('tunnelUrlPillWrap').innerHTML = buildCopyUrlPillHtml(tunnelUrl);
  }

  function renderLanPanelOffline() {
    document.getElementById('lanQrBox').classList.add('hidden');
    document.getElementById('stopServerBtn').classList.add('hidden');
    document.getElementById('lanServerStatusLine').textContent = '💡 フォルダ内の「timerを起動.vbs」から開くと、PC・iPhone自動同期と外出先ワンクリック接続が使えます';
    document.getElementById('lanUrlList').innerHTML = '';
  }

  async function pullFromLan() {
    if (!syncRuntime.lanAvailable) return;
    try {
      const res = await fetch('./api/state', { cache: 'no-store' });
      if (!res.ok) return;
      const remote = await res.json();
      if (remote && remote.version) {
        const { merged, changed } = mergeStates(state, remote);
        if (changed) {
          state = pastelizeState(merged);
          persistLocalOnly();
          refreshAllViews();
        }
        if ((state.updatedAt || 0) > (remote.updatedAt || 0)) {
          pushToLan();
        }
      } else {
        pushToLan();
      }
    } catch (_) {}
  }

  async function pushToLan() {
    if (!syncRuntime.lanAvailable) return;
    try {
      await fetch(`./api/state?clientId=${CLIENT_ID}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state)
      });
    } catch (_) {}
  }

  function getCloudEndpoint() {
    const base = (syncConfig.cloudDbUrl || '').trim().replace(/\/+$/, '');
    const room = (syncConfig.cloudRoomKey || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
    if (!base || !room) return null;
    return `${base}/timer_rooms/${room}.json`;
  }

  async function initCloudSync() {
    if (syncRuntime.cloudPollTimer) {
      clearInterval(syncRuntime.cloudPollTimer);
      syncRuntime.cloudPollTimer = null;
    }
    const endpoint = getCloudEndpoint();
    if (!endpoint) {
      syncRuntime.cloudConnected = false;
      updateSyncStatusUI();
      return;
    }
    try {
      await pullFromCloud(true);
      syncRuntime.cloudConnected = true;
      updateSyncStatusUI();
      syncRuntime.cloudPollTimer = setInterval(() => {
        if (document.visibilityState === 'visible') pullFromCloud(false);
      }, 4500);
    } catch (_) {
      syncRuntime.cloudConnected = false;
      updateSyncStatusUI();
      showToast('クラウドURLへの接続を確認できませんでした');
    }
  }

  async function pullFromCloud(pushIfNewer = false) {
    const endpoint = getCloudEndpoint();
    if (!endpoint) return;
    const res = await fetch(endpoint, { cache: 'no-store' });
    if (!res.ok) throw new Error('Cloud fetch failed');
    const remote = await res.json();
    if (remote && remote.version) {
      const { merged, changed } = mergeStates(state, remote);
      if (changed) {
        state = pastelizeState(merged);
        persistLocalOnly();
        refreshAllViews();
      }
      if (pushIfNewer || changed) await pushToCloud();
    } else {
      await pushToCloud();
    }
  }

  async function pushToCloud() {
    const endpoint = getCloudEndpoint();
    if (!endpoint) return;
    try {
      await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state)
      });
    } catch (_) {}
  }

  function applyIncomingRemoteState(remoteState) {
    const { merged, changed } = mergeStates(state, remoteState);
    if (changed) {
      state = pastelizeState(merged);
      persistLocalOnly();
      refreshAllViews();
    }
  }

  function pushStateToServers() {
    if (syncRuntime.lanAvailable) pushToLan();
    if (syncRuntime.cloudConnected) pushToCloud();
  }

  // ==================== QUICK MODALS: EXAM, BOOK, PRESET ====================
  function openQuickExamModal() {
    document.getElementById('quickExamModal').classList.remove('hidden');
    renderQuickExamSwatches();
    renderQuickExamList();
    setTimeout(() => document.getElementById('qExamName').focus(), 60);
  }

  function renderQuickExamSwatches() {
    const wrap = document.getElementById('quickExamSwatches');
    const hiddenColor = document.getElementById('qExamColor');
    wrap.innerHTML = '';
    COLOR_PALETTE.forEach((hex) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'swatch-dot' + (hiddenColor.value.toLowerCase() === hex.toLowerCase() ? ' selected' : '');
      dot.style.background = hex;
      dot.addEventListener('click', () => {
        hiddenColor.value = hex;
        renderQuickExamSwatches();
      });
      wrap.appendChild(dot);
    });
  }

  function renderQuickExamList() {
    const exams = getActiveExams();
    const wrap = document.getElementById('quickExamManagerList');
    if (!exams.length) {
      wrap.innerHTML = '';
      return;
    }
    wrap.innerHTML = exams.map((e) => `
      <div class="manager-row">
        <div style="display:flex;align-items:center;gap:8px">
          <span style="width:10px;height:10px;border-radius:50%;background:${e.color || '#f6a8cf'}"></span>
          <strong>${escapeHtml(e.name)}</strong>
          ${e.date ? `<span style="font-size:0.74rem;color:var(--text-muted)">${e.date.replace(/-/g, '/')}</span>` : ''}
        </div>
        <button type="button" class="log-del-btn" data-del-exam="${e.id}" aria-label="削除">🗑</button>
      </div>
    `).join('');
    wrap.querySelectorAll('[data-del-exam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        deleteWithUndo('exams', btn.dataset.delExam);
      });
    });
  }

  function openQuickBookModal() {
    const exams = getActiveExams();
    const sel = document.getElementById('qBookExamSelect');
    sel.innerHTML = '<option value="">すべての科目で共通</option>' +
      exams.map((e) => `<option value="${e.id}" ${e.id === state.selectedExamId ? 'selected' : ''}>${escapeHtml(e.name)}</option>`).join('');
    document.getElementById('quickBookModal').classList.remove('hidden');
    renderQuickBookList();
    setTimeout(() => document.getElementById('qBookName').focus(), 60);
  }

  function renderQuickBookList() {
    const books = getActiveBooks();
    const exams = getActiveExams();
    const wrap = document.getElementById('quickBookManagerList');
    if (!books.length) {
      wrap.innerHTML = '';
      return;
    }
    wrap.innerHTML = books.map((b) => {
      const ex = exams.find((e) => e.id === b.examId);
      return `
        <div class="manager-row">
          <div>
            <strong>📖 ${escapeHtml(b.name)}</strong>
            <span style="font-size:0.73rem;color:var(--text-muted);margin-left:6px">${ex ? escapeHtml(ex.name) : '共通'}</span>
          </div>
          <button type="button" class="log-del-btn" data-del-book="${b.id}" aria-label="削除">🗑</button>
        </div>
      `;
    }).join('');
    wrap.querySelectorAll('[data-del-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        deleteWithUndo('books', btn.dataset.delBook);
      });
    });
  }

  function openPresetModal(preset = null) {
    document.getElementById('presetModal').classList.remove('hidden');
    document.getElementById('presetModalTitle').textContent = preset ? 'サイクルを編集' : '新しいサイクルを作成';
    document.getElementById('editPresetId').value = preset ? preset.id : '';
    document.getElementById('presetNameInput').value = preset ? preset.name : '';
    document.getElementById('presetFocusMin').value = preset ? preset.focusMin : 50;
    document.getElementById('presetBreakMin').value = preset ? preset.breakMin : 10;
    document.getElementById('presetSetsCount').value = preset ? preset.sets : 3;
    document.getElementById('presetLongBreakMin').value = preset ? preset.longBreakMin : 15;

    const delBtn = document.getElementById('deletePresetBtn');
    if (preset && getActivePresets().length > 1) delBtn.classList.remove('hidden');
    else delBtn.classList.add('hidden');
  }

  // ==================== HELPERS & EVENTS ====================
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg, action) {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    const close = () => {
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 280);
    };
    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        btn.disabled = true;
        action.onClick();
        close();
      });
      el.appendChild(btn);
    }
    container.appendChild(el);
    setTimeout(close, action ? 8000 : 3400);
  }

  function switchTab(tabName) {
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tabName}`);
    });
    document.querySelectorAll('.nav-tab, .mob-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    if (tabName === 'analytics') renderAnalytics();
  }

  function syncSettingsInputsFromState() {
    document.getElementById('soundToggle').checked = !!state.settings.soundEnabled;
    document.getElementById('notifyToggle').checked = !!state.settings.notifyEnabled;
    document.getElementById('autoFullscreenToggle').checked = !!state.settings.autoFullscreen;
    document.getElementById('autoStartNextToggle').checked = state.settings.autoStartNext !== false;
    document.getElementById('dailyGoalInput').value = state.settings.dailyGoalMinutes || 180;
    document.getElementById('alarmToneSelect').value = state.settings.alarmTone || 'musicbox';
    document.getElementById('alarmVolumeRange').value = state.settings.alarmVolume || 80;
    document.getElementById('alarmVolumeLabel').textContent = `${state.settings.alarmVolume || 80}%`;
    syncBgmControls();

    document.getElementById('cloudDbUrlInput').value = syncConfig.cloudDbUrl || '';
    document.getElementById('cloudRoomKeyInput').value = syncConfig.cloudRoomKey || '';
  }

  function refreshAllViews() {
    syncSettingsInputsFromState();
    renderExamAndBookSelectors();
    renderRecentTaskChips();
    renderPresets();
    renderExamsAndBooksManagement();
    renderAnalytics();
    updateDialVisuals();
  }

  function addNewExamRecord(name, date, targetHours, color) {
    const isFirst = getActiveExams().length === 0;
    const newExam = {
      id: uid('exam'),
      name,
      date: date || '',
      targetHours: Number(targetHours) || 0,
      color: color || COLOR_PALETTE[getActiveExams().length % COLOR_PALETTE.length],
      isPrimary: isFirst || Boolean(date),
      updatedAt: Date.now()
    };
    if (newExam.isPrimary) {
      state.exams.forEach((e) => { e.isPrimary = false; });
    }
    state.exams.push(newExam);
    state.selectedExamId = newExam.id;
    state.settingsUpdatedAt = Date.now();
    saveAndSync();
    refreshAllViews();
    return newExam;
  }

  function addNewBookRecord(name, examId) {
    const newBook = {
      id: uid('book'),
      name,
      examId: examId || '',
      updatedAt: Date.now()
    };
    state.books.push(newBook);
    state.selectedBookId = newBook.id;
    state.settingsUpdatedAt = Date.now();
    saveAndSync();
    refreshAllViews();
    return newBook;
  }

  // ==================== バックアップの復元 ====================
  const BACKUP_LISTS = ['exams', 'books', 'presets', 'sessions'];

  function isValidBackup(data) {
    return Boolean(data) && typeof data === 'object' && Array.isArray(data.exams) && Array.isArray(data.sessions) &&
      BACKUP_LISTS.every((k) => data[k] === undefined || Array.isArray(data[k]));
  }

  // バックアップと同じ内容に戻す。同期している端末にも正しく伝わるように、
  // バックアップにないものは「削除」、あるものは「今更新した」ことにする
  function replaceStateWith(backup) {
    const now = Date.now();
    const next = { ...state, settings: { ...state.settings, ...(backup.settings || {}) } };
    BACKUP_LISTS.forEach((k) => {
      if (!Array.isArray(backup[k])) return;
      const items = backup[k].filter((x) => x && x.id).sort((x, y) => (x.updatedAt || 0) - (y.updatedAt || 0));
      const ids = new Set(items.map((x) => x.id));
      next[k] = [
        ...items.map((x, i) => ({ ...x, updatedAt: now + i })),
        ...state[k].filter((x) => !ids.has(x.id)).map((x) => ({ ...x, deleted: true, updatedAt: now }))
      ];
    });
    ['selectedExamId', 'selectedBookId'].forEach((k) => { if (backup[k] !== undefined) next[k] = backup[k]; });
    // 計測の途中でサイクルが変わらないように、止まっているときだけサイクルの選択も戻す
    const timerIdle = !timer.isRunning && timer.focusElapsedSec === 0;
    if (timerIdle && backup.selectedPresetId) next.selectedPresetId = backup.selectedPresetId;
    next.settingsUpdatedAt = now;
    state = pastelizeState(next);
    saveAndSync();
    refreshAllViews();
    if (timerIdle && timer.phase === 'focus' && timer.currentSet === 1) loadPresetIntoTimer(true);
  }

  function chooseHowToRestore(backup) {
    const count = (list) => list.filter((x) => x && !x.deleted).length;
    const before = JSON.parse(JSON.stringify(state));
    const replace = () => {
      replaceStateWith(backup);
      showToast('バックアップの内容に戻しました', {
        label: '元に戻す',
        onClick: () => replaceStateWith(before)
      });
    };
    // 記録も科目もない端末（機種変更のあとなど）では、聞かずにそのまま復元する
    if (count(state.sessions) === 0 && count(state.exams) === 0) {
      replaceStateWith(backup);
      showToast('バックアップを復元しました！');
      return;
    }
    const modal = document.getElementById('restoreModal');
    const close = () => modal.classList.add('hidden');
    document.getElementById('restoreModalDesc').textContent =
      `バックアップには ${count(backup.sessions)} 件、今のアプリには ${count(state.sessions)} 件の勉強記録があります。`;
    document.getElementById('restoreMergeBtn').onclick = () => {
      close();
      state = pastelizeState(mergeStates(state, backup).merged);
      saveAndSync();
      refreshAllViews();
      showToast('今の記録にバックアップを足しました！');
    };
    document.getElementById('restoreReplaceBtn').onclick = () => { close(); replace(); };
    document.getElementById('restoreCancelBtn').onclick = close;
    modal.classList.remove('hidden');
  }

  function bindEvents() {
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('examHeaderPill').addEventListener('click', () => {
      switchTab('settings');
      document.getElementById('examNameInput').focus();
    });
    document.getElementById('syncStatusBtn').addEventListener('click', () => {
      switchTab('settings');
      document.getElementById('syncCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    // Timer transport
    document.getElementById('startPauseBtn').addEventListener('click', () => {
      if (timer.isRunning) pauseTimer();
      else startTimer(false);
    });
    document.getElementById('resetTimerBtn').addEventListener('click', () => confirmUnsavedThen(() => loadPresetIntoTimer(true)));
    document.getElementById('finishSaveBtn').addEventListener('click', () => finishAndSaveEarly());
    document.getElementById('skipPhaseBtn').addEventListener('click', () => skipToNextPhase());
    document.getElementById('fullscreenToggleBtn').addEventListener('click', () => {
      if (timer.isFocusFullscreen) exitFocusFullscreen();
      else enterFocusFullscreen();
    });

    // Task memo input
    const taskInput = document.getElementById('taskInput');
    const clearTaskBtn = document.getElementById('clearTaskBtn');
    taskInput.addEventListener('input', () => {
      clearTaskBtn.classList.toggle('hidden', !taskInput.value);
      updateDialVisuals();
    });
    clearTaskBtn.addEventListener('click', () => {
      taskInput.value = '';
      clearTaskBtn.classList.add('hidden');
      updateDialVisuals();
    });

    // Quick Exam & Book Modals from Timer Tab
    document.getElementById('ygSubjectBtn')?.addEventListener('click', () => {
      if (timer.isRunning) return;
      pendingAutoStartAfterModal = false;
      openQuickExamModal();
    });
    document.getElementById('openExamModalBtn').addEventListener('click', () => {
      pendingAutoStartAfterModal = false;
      openQuickExamModal();
    });
    document.getElementById('openBookModalBtn').addEventListener('click', openQuickBookModal);

    document.getElementById('quickExamForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('qExamName').value.trim();
      const date = document.getElementById('qExamDate').value;
      const target = document.getElementById('qExamTarget').value;
      const color = document.getElementById('qExamColor').value;
      if (!name) return;

      addNewExamRecord(name, date, target, color);
      document.getElementById('qExamName').value = '';
      document.getElementById('qExamDate').value = '';
      document.getElementById('qExamTarget').value = '';
      document.getElementById('quickExamModal').classList.add('hidden');
      showToast(`科目「${name}」を選択しました`);

      if (pendingAutoStartAfterModal) {
        pendingAutoStartAfterModal = false;
        if (!getSelectedBook()) openPreStartModal();
      }
    });

    document.getElementById('quickBookForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('qBookName').value.trim();
      const examId = document.getElementById('qBookExamSelect').value;
      if (!name) return;

      addNewBookRecord(name, examId);
      document.getElementById('qBookName').value = '';
      document.getElementById('quickBookModal').classList.add('hidden');
      showToast(`参考書「${name}」を選択しました`);
    });

    // Pre-Start Selection Modal
    document.getElementById('preStartExamSelect').addEventListener('change', (e) => {
      populatePreStartBookSelect(e.target.value);
    });
    document.getElementById('preStartAddExamLink').addEventListener('click', () => {
      document.getElementById('preStartModal').classList.add('hidden');
      pendingAutoStartAfterModal = true;
      openQuickExamModal();
    });
    document.getElementById('preStartAddBookLink').addEventListener('click', () => {
      state.selectedExamId = document.getElementById('preStartExamSelect').value;
      document.getElementById('preStartModal').classList.add('hidden');
      openQuickBookModal();
    });
    document.getElementById('confirmPreStartBtn').addEventListener('click', () => {
      const exId = document.getElementById('preStartExamSelect').value;
      const bkId = document.getElementById('preStartBookSelect').value;
      if (!exId || !bkId) return;
      state.selectedExamId = exId;
      state.selectedBookId = bkId;
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
      refreshAllViews();
      document.getElementById('preStartModal').classList.add('hidden');
      startTimer(false);
    });

    // Settings Tab Exam & Book Forms
    document.getElementById('examForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('examNameInput').value.trim();
      const date = document.getElementById('examDateInput').value;
      const target = document.getElementById('examTargetHoursInput').value;
      const color = document.getElementById('examColorInput').value;
      if (!name) return;
      addNewExamRecord(name, date, target, color);
      document.getElementById('examNameInput').value = '';
      document.getElementById('examDateInput').value = '';
      document.getElementById('examTargetHoursInput').value = '';
      showToast(`科目「${name}」を追加しました`);
    });

    document.getElementById('bookForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('bookNameInput').value.trim();
      const examId = document.getElementById('bookExamSelect').value;
      if (!name) return;
      addNewBookRecord(name, examId);
      document.getElementById('bookNameInput').value = '';
      showToast(`参考書「${name}」を追加しました`);
    });

    // 1-Click Out-of-Home Mobile Tunnel Button
    document.getElementById('startTunnelBtn').addEventListener('click', async () => {
      if (!syncRuntime.lanAvailable) {
        showToast('PCの「timerを起動.vbs」から開いた状態で実行してください');
        return;
      }
      const btn = document.getElementById('startTunnelBtn');
      const origText = btn.textContent;
      btn.disabled = true;
      btn.textContent = '⏳ 外出先用URLを発行中...（数秒お待ちください）';
      try {
        const res = await fetch('./api/tunnel', { method: 'POST' });
        const data = await res.json();
        if (data && data.ok && data.tunnelUrl) {
          showTunnelActiveUI(data.tunnelUrl, data.tunnelQrSvg);
          showToast('外出先4G/5G対応のURLとQRコードを発行しました！');
        } else {
          showToast('トンネル発行エラー: ' + ((data && data.error) || '通信を確認してください'));
          btn.textContent = origText;
        }
      } catch (_) {
        showToast('サーバーと通信できませんでした');
        btn.textContent = origText;
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById('stopTunnelBtn').addEventListener('click', async () => {
      try {
        await fetch('./api/tunnel', { method: 'DELETE' });
      } catch (_) {}
      document.getElementById('tunnelResultPanel').classList.add('hidden');
      document.getElementById('stopTunnelBtn').classList.add('hidden');
      document.getElementById('startTunnelBtn').textContent = '🌐 外出先用URL・QRをワンクリック発行';
      showToast('外出先用トンネルを停止しました');
    });

    // Quick toggles
    document.getElementById('soundToggle').addEventListener('change', (e) => {
      state.settings.soundEnabled = e.target.checked;
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
    });
    document.getElementById('notifyToggle').addEventListener('change', (e) => {
      state.settings.notifyEnabled = e.target.checked;
      if (e.target.checked) requestNotificationPermissionIfNeeded();
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
    });
    document.getElementById('autoFullscreenToggle').addEventListener('change', (e) => {
      state.settings.autoFullscreen = e.target.checked;
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
    });
    document.getElementById('testSoundMiniBtn').addEventListener('click', () => playAlarmSound(true));
    bindYumeImageSettings();
    applyYumeImages();
    document.getElementById('bgmTypeSelect')?.addEventListener('change', (e) => setBgmType(e.target.value, true));
    document.getElementById('bgmTestBtn')?.addEventListener('click', () => {
      const t = state.settings.bgmType && state.settings.bgmType !== 'off' ? state.settings.bgmType : 'ocean';
      previewBgm(t);
    });
    document.getElementById('bgmCycleBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const order = ['off', 'brown', 'ocean'];
      const cur = state.settings.bgmType || 'off';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      setBgmType(next, false);
      showToast(`🎧 BGM: ${BGM_LABELS[next]}${next !== 'off' && !timer.isRunning ? '（タイマー開始で再生）' : ''}`);
    });
    document.getElementById('bgmVolumeRange')?.addEventListener('input', (e) => {
      state.settings.bgmVolume = Number(e.target.value);
      document.getElementById('bgmVolumeLabel').textContent = `${state.settings.bgmVolume}%`;
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
      applyBgmVolume();
    });
    document.getElementById('bgmInBreakToggle')?.addEventListener('change', (e) => {
      state.settings.bgmInBreak = e.target.checked;
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
      syncBgm();
    });
    document.getElementById('testAlarmBtn').addEventListener('click', () => playAlarmSound(true));

    // Preset Modal
    document.getElementById('newPresetBtn').addEventListener('click', () => openPresetModal(null));
    document.getElementById('presetForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const editId = document.getElementById('editPresetId').value;
      const name = document.getElementById('presetNameInput').value.trim();
      const focusMin = Math.max(1, Number(document.getElementById('presetFocusMin').value) || 25);
      const breakMin = Math.max(1, Number(document.getElementById('presetBreakMin').value) || 5);
      const sets = Math.max(1, Number(document.getElementById('presetSetsCount').value) || 3);
      const longBreakMin = Math.max(0, Number(document.getElementById('presetLongBreakMin').value) || 0);

      // 計測に使っていないサイクルの編集なら、止めてある計測はそのまま残す
      const resetsTimer = !timer.isRunning && (!editId || editId === state.selectedPresetId);
      const apply = () => {
        if (editId) {
          const target = state.presets.find((p) => p.id === editId);
          if (target) Object.assign(target, { name, focusMin, breakMin, sets, longBreakMin, updatedAt: Date.now() });
        } else {
          const created = { id: uid('preset'), name, focusMin, breakMin, sets, longBreakMin, updatedAt: Date.now() };
          state.presets.push(created);
          state.selectedPresetId = created.id;
        }
        saveAndSync();
        document.getElementById('presetModal').classList.add('hidden');
        if (resetsTimer) loadPresetIntoTimer(true);
        renderPresets();
        showToast(`サイクル「${name}」を保存しました`);
      };
      if (resetsTimer) confirmUnsavedThen(apply);
      else apply();
    });

    document.getElementById('deletePresetBtn').addEventListener('click', () => {
      const editId = document.getElementById('editPresetId').value;
      const target = state.presets.find((p) => p.id === editId);
      if (target && getActivePresets().length > 1) {
        const isSelected = editId === state.selectedPresetId;
        const resetsTimer = !timer.isRunning && isSelected;
        const apply = () => {
          target.deleted = true;
          target.updatedAt = Date.now();
          if (isSelected) state.selectedPresetId = getActivePresets()[0].id;
          saveAndSync();
          document.getElementById('presetModal').classList.add('hidden');
          if (resetsTimer) loadPresetIntoTimer(true);
          renderPresets();
        };
        if (resetsTimer) confirmUnsavedThen(apply);
        else apply();
      }
    });

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => document.getElementById(btn.dataset.close).classList.add('hidden'));
    });

    // Analytics filters
    document.querySelectorAll('#chartPeriodTabs .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#chartPeriodTabs .seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        activeChartPeriod = btn.dataset.period;
        renderAnalytics();
      });
    });
    document.getElementById('examRangeSelect').addEventListener('change', () => renderAnalytics());
    document.getElementById('bookExamFilterSelect').addEventListener('change', () => renderAnalytics());
    document.getElementById('logExamFilter').addEventListener('change', () => renderAnalytics());
    document.getElementById('logBookFilter').addEventListener('change', () => renderAnalytics());
    document.getElementById('logSearchInput').addEventListener('input', () => renderAnalytics());

    // Excel Export
    document.getElementById('exportExcelBtn').addEventListener('click', () => {
      window.TimerExcelExporter.downloadStudyExcel(state);
      showToast('科目別・参考書別集計付き Excel (.xlsx) を出力しました！');
    });

    // Manual Log Modal
    document.getElementById('openManualLogBtn').addEventListener('click', () => openManualLogModal());
    document.getElementById('manualExamSelect').addEventListener('change', (e) => {
      populateManualBookSelect(e.target.value);
    });
    document.getElementById('manualLogForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const date = document.getElementById('manualDateInput').value;
      const mins = Math.max(1, Number(document.getElementById('manualMinutesInput').value) || 30);
      const exId = document.getElementById('manualExamSelect').value;
      const bkId = document.getElementById('manualBookSelect').value;
      const task = document.getElementById('manualTaskInput').value.trim();

      const exam = getActiveExams().find((x) => x.id === exId);
      const book = bkId === BOOK_NONE_ID ? null : getActiveBooks().find((b) => b.id === bkId);

      if (editingSessionId) {
        const target = state.sessions.find((x) => x.id === editingSessionId);
        editingSessionId = null;
        if (target) {
          target.date = date;
          // 分を変えていなければ、元の秒数をそのまま残す
          if (mins !== Math.max(1, Math.round(target.durationSec / 60))) target.durationSec = Math.round(mins * 60);
          if (exId !== KEEP_ORIGINAL) {
            target.examId = exam ? exam.id : '';
            target.examName = exam ? exam.name : '未分類';
            target.examColor = exam ? exam.color : '#f6a8cf';
          }
          if (bkId !== KEEP_ORIGINAL) {
            target.bookId = book ? book.id : BOOK_NONE_ID;
            target.bookName = book ? book.name : '参考書なし';
          }
          target.task = task;
          target.updatedAt = Date.now();
        }
        document.getElementById('manualTaskInput').value = '';
        document.getElementById('manualLogModal').classList.add('hidden');
        saveAndSync();
        refreshAllViews();
        showToast('勉強記録を変更しました！');
        return;
      }

      state.sessions.push({
        id: uid('sess'),
        date,
        startTime: formatLocalTime(new Date()),
        examId: exam ? exam.id : '',
        examName: exam ? exam.name : '未分類',
        examColor: exam ? exam.color : '#f6a8cf',
        bookId: book ? book.id : BOOK_NONE_ID,
        bookName: book ? book.name : '参考書なし',
        task,
        durationSec: Math.round(mins * 60),
        presetName: '手動記録',
        updatedAt: Date.now()
      });
      document.getElementById('manualTaskInput').value = '';
      document.getElementById('manualLogModal').classList.add('hidden');
      saveAndSync();
      refreshAllViews();
      showToast('勉強記録を追加しました！');
    });

    // Preferences
    document.getElementById('dailyGoalInput').addEventListener('change', (e) => {
      state.settings.dailyGoalMinutes = Math.max(10, Number(e.target.value) || 180);
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
      renderAnalytics();
    });
    document.getElementById('alarmToneSelect').addEventListener('change', (e) => {
      state.settings.alarmTone = e.target.value;
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
      playAlarmSound(true);
    });
    document.getElementById('alarmVolumeRange').addEventListener('input', (e) => {
      const v = Number(e.target.value) || 80;
      state.settings.alarmVolume = v;
      document.getElementById('alarmVolumeLabel').textContent = `${v}%`;
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
    });
    document.getElementById('autoStartNextToggle').addEventListener('change', (e) => {
      state.settings.autoStartNext = e.target.checked;
      state.settingsUpdatedAt = Date.now();
      saveAndSync();
    });

    // Cloud Sync
    document.getElementById('saveCloudSyncBtn').addEventListener('click', () => {
      syncConfig.cloudDbUrl = document.getElementById('cloudDbUrlInput').value.trim();
      syncConfig.cloudRoomKey = document.getElementById('cloudRoomKeyInput').value.trim();
      saveSyncConfig();
      initCloudSync().then(() => {
        if (syncRuntime.cloudConnected) showToast('クラウドリアルタイム同期を開始しました！');
      });
    });
    document.getElementById('disconnectCloudBtn').addEventListener('click', () => {
      syncConfig = { cloudDbUrl: '', cloudRoomKey: '' };
      saveSyncConfig();
      syncSettingsInputsFromState();
      initCloudSync();
      showToast('クラウド同期を解除しました');
    });

    // Backup JSON & Server Stop
    document.getElementById('stopServerBtn').addEventListener('click', async () => {
      try {
        await fetch('./api/shutdown', { method: 'POST' });
      } catch (_) {}
      syncRuntime.lanAvailable = false;
      renderLanPanelOffline();
      updateSyncStatusUI();
      showToast('バックグラウンド同期サーバーを停止しました');
    });

    document.getElementById('exportJsonBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `timer_backup_${formatLocalDate(new Date())}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 500);
    });
    document.getElementById('importJsonInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(String(reader.result));
          if (!isValidBackup(imported)) throw new Error('Not a timer backup');
          chooseHowToRestore(imported);
        } catch (_) {
          showToast('このファイルは timer のバックアップとして読み込めませんでした');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });
  }

  function init() {
    initYumeSkyMagic();
    bindYumeTapStardust();
    probeSanrioCustomImages();
    initDualRingDial();
    bindEvents();
    loadPresetIntoTimer(true);
    refreshAllViews();
    applyPublicMode();
    initTimerSnapshot();
    initLanSync();
    if (syncConfig.cloudDbUrl && syncConfig.cloudRoomKey) {
      initCloudSync();
    }
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
