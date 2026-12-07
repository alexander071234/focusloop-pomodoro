/* =========================================================================
   FocusLoop — Zero-Friction Study Loop & OTA Frontend Engine (v1.0.0)
   ========================================================================= */
(function () {
  "use strict";

  const BUNDLE_CODE = 1;
  const BUNDLE_VERSION = "1.0.0";
  const SR_INTERVALS = [1, 4, 7, 14]; // 1·4·7·14 Spaced Repetition Curve
  const PASS_STAGES = {
    "1-2": {
      label: "1~2회독 · 흐름",
      guide: "완벽히 적지 마세요! 방금 본 파트의 큰 목차나 기억나는 핵심 단어 3개만 던져보세요."
    },
    "3-5": {
      label: "3~5회독 · 핵심",
      guide: "책을 덮고 방금 공부한 핵심 원리·요건·연결고리를 토해내듯 적어보세요."
    },
    "6+": {
      label: "6+회독 · 약점",
      guide: "여전히 헷갈리거나 실전 시험장에서 실수할 것 같은 함정 포인트 1가지만 압축하세요."
    }
  };
  const PASS_ORDER = ["1-2", "3-5", "6+"];

  const hasNative = typeof window.FocusNative !== "undefined";

  // ---------------- Default Store Schema ----------------
  function createDefaultStore() {
    return {
      schemaVersion: 1,
      settings: {
        theme: "amoled", // "amoled" | "sepia"
        preset: "50-10", // "25-5" | "50-10" | "custom" | "stopwatch"
        customFocusMin: 40,
        customBreakMin: 10,
        soundPreset: "none", // "none" | "rain" | "library" | "brown"
        soundVolume: 45,
        flipToFocus: false,
        hideSeconds: false
      },
      current: {
        subjectIndex: 0,
        topicText: "",
        activeTaskId: "",
        activeReviewId: "",
        consecutiveSprintCount: 0,
        lastCompletedSubjectId: "",
        downshiftSuggested: false
      },
      subjects: [
        { id: "subj_1", name: "전공 핵심이론", color: "#689F84", passStage: "1-2", totalSec: 0, sessions: 0 },
        { id: "subj_2", name: "기출 · 문제풀이", color: "#6E8AA8", passStage: "3-5", totalSec: 0, sessions: 0 },
        { id: "subj_3", name: "암기 · 오답압축", color: "#C9974D", passStage: "1-2", totalSec: 0, sessions: 0 }
      ],
      tasks: [],
      reviews: [], // { id, subjectId, subjectName, topic, passStage, lastBlurt, stepIndex, intervalDays, dueDateKey, urgent, completedCount, updatedAt }
      sessions: [], // { id, startedAt, endedAt, dateKey, subjectId, subjectName, topic, passStage, durationSec, focusQuality, evalResult, blurtText, distractions }
      parkingLot: [] // { id, text, createdAt }
    };
  }

  let store = loadInitialStore();
  let timerState = {
    phase: "IDLE", // IDLE | FOCUS | BLURT_PENDING | BREAK
    timerMode: "POMODORO",
    studyMode: "EXAM",
    isPaused: false,
    totalSeconds: 3000,
    elapsedSeconds: 0,
    remainingSeconds: 3000,
    breakDurationSeconds: 600,
    completedFocusSeconds: 0,
    sessionId: "",
    startedAtEpochMs: 0,
    subjectId: "",
    subjectName: "",
    taskTitle: "",
    passStage: "1-2",
    distractionCount: 0
  };

  // Browser-only fallback timer when running outside Android APK
  let browserFallbackInterval = null;

  // Active Focus UI State
  let controlsHideTimeout = null;
  let holdAnimFrame = null;
  let holdStartMs = 0;
  const HOLD_DURATION_MS = 1500;

  // Blurting Modal State
  let blurtOpenedForSessionId = "";
  let blurtOpenedAtMs = 0;
  let blurtElapsedTicker = null;
  let selectedFocusQuality = "high";
  let nativeImeOpen = false;
  let textareaFocused = false;

  // ---------------- Storage Helpers ----------------
  function loadInitialStore() {
    try {
      let raw = "";
      if (hasNative && window.FocusNative.loadStore) {
        raw = window.FocusNative.loadStore() || "";
      }
      if (!raw) {
        raw = localStorage.getItem("focusloop_store_v1") || "";
      }
      if (raw) {
        const parsed = JSON.parse(raw);
        const def = createDefaultStore();
        return {
          ...def,
          ...parsed,
          settings: { ...def.settings, ...(parsed.settings || {}) },
          current: { ...def.current, ...(parsed.current || {}) },
          subjects: Array.isArray(parsed.subjects) && parsed.subjects.length > 0 ? parsed.subjects : def.subjects,
          tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
          reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          parkingLot: Array.isArray(parsed.parkingLot) ? parsed.parkingLot : []
        };
      }
    } catch (_) {}
    return createDefaultStore();
  }

  function persistStore() {
    try {
      const serialized = JSON.stringify(store);
      localStorage.setItem("focusloop_store_v1", serialized);
      if (hasNative && window.FocusNative.saveStore) {
        window.FocusNative.saveStore(serialized);
      }
    } catch (_) {}
  }

  function haptic(kind) {
    if (hasNative && window.FocusNative.haptic) {
      window.FocusNative.haptic(kind || "tick");
    }
  }

  function showToast(msg, durationMs) {
    const bar = document.getElementById("toastBar");
    if (!bar) return;
    bar.textContent = msg;
    bar.classList.remove("hidden");
    clearTimeout(bar._hideTimer);
    bar._hideTimer = setTimeout(() => {
      bar.classList.add("hidden");
    }, durationMs || 2800);
  }

  function getTodayDateKey(offsetDays) {
    const d = new Date();
    if (offsetDays) d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatMMSS(sec, hideSec) {
    const safe = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    if (hideSec) {
      return `${Math.max(1, Math.ceil(safe / 60))}m`;
    }
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function formatHumanDuration(totalSec) {
    const mins = Math.floor((totalSec || 0) / 60);
    if (mins < 60) return `${mins}분`;
    const h = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${h}시간 ${rem}분` : `${h}시간`;
  }

  function getCurrentSubject() {
    if (!store.subjects.length) {
      store.subjects = createDefaultStore().subjects;
    }
    const idx = Math.max(0, Math.min(store.current.subjectIndex || 0, store.subjects.length - 1));
    store.current.subjectIndex = idx;
    return store.subjects[idx];
  }

  function getPresetDurations() {
    const p = store.settings.preset;
    if (p === "25-5") {
      return { focusSec: 25 * 60, breakSec: 5 * 60, timerMode: "POMODORO", studyMode: "SPRINT", tag: "진입 스프린트 호흡" };
    }
    if (p === "custom") {
      const fm = Math.max(1, Math.min(180, Number(store.settings.customFocusMin) || 40));
      const bm = Math.max(1, Math.min(60, Number(store.settings.customBreakMin) || 10));
      return { focusSec: fm * 60, breakSec: bm * 60, timerMode: "POMODORO", studyMode: "CUSTOM", tag: `커스텀 ${fm}/${bm} 호흡` };
    }
    if (p === "stopwatch") {
      return { focusSec: 0, breakSec: 5 * 60, timerMode: "STOPWATCH", studyMode: "FLOW", tag: "자유 몰입 스톱워치" };
    }
    return { focusSec: 50 * 60, breakSec: 10 * 60, timerMode: "POMODORO", studyMode: "EXAM", tag: "장기 시험 실전 호흡" };
  }

  // ---------------- Theme & Chrome Sync ----------------
  function applyTheme(themeName) {
    const t = themeName === "sepia" ? "sepia" : "amoled";
    store.settings.theme = t;
    document.documentElement.setAttribute("data-theme", t);
    document.querySelectorAll("[data-theme-pick]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-theme-pick") === t);
    });
    if (hasNative && window.FocusNative.setThemeChrome) {
      if (t === "sepia") {
        window.FocusNative.setThemeChrome("#F3EDE0", true);
      } else {
        window.FocusNative.setThemeChrome("#000000", false);
      }
    }
    persistStore();
  }

  // ---------------- Solid Spoiler Long-Press Peek Helper ----------------
  function bindSpoilerPeek(maskEl) {
    if (!maskEl || maskEl._spoilerBound) return;
    maskEl._spoilerBound = true;
    const startPeek = (e) => {
      e.preventDefault();
      maskEl.classList.add("peeking");
      haptic("tick");
    };
    const endPeek = () => {
      maskEl.classList.remove("peeking");
    };
    maskEl.addEventListener("pointerdown", startPeek);
    maskEl.addEventListener("pointerup", endPeek);
    maskEl.addEventListener("pointerleave", endPeek);
    maskEl.addEventListener("pointercancel", endPeek);
  }

  // ---------------- Render Home / Launchpad ----------------
  function getDueReviews() {
    const today = getTodayDateKey(0);
    return store.reviews
      .filter((r) => !r.mastered && r.dueDateKey <= today)
      .sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || a.dueDateKey.localeCompare(b.dueDateKey));
  }

  function renderLaunchpad() {
    const due = getDueReviews();
    const duePill = document.getElementById("btnDueBadge");
    const dueText = document.getElementById("duePillText");
    const navBadge = document.getElementById("navReviewBadge");

    dueText.textContent = due.length > 0 ? `오늘 복습 ${due.length}개 대기` : "오늘 복습 완료";
    duePill.classList.toggle("has-due", due.length > 0);
    if (due.length > 0) {
      navBadge.textContent = String(due.length);
      navBadge.classList.remove("hidden");
    } else {
      navBadge.classList.add("hidden");
    }

    // Sound indicator
    document.getElementById("soundActiveDot").classList.toggle("hidden", store.settings.soundPreset === "none");

    // Presets & Ring
    const cfg = getPresetDurations();
    document.getElementById("studyModeLabel").textContent = cfg.tag;
    document.getElementById("launchTimeDisplay").textContent =
      cfg.timerMode === "STOPWATCH" ? "00:00" : formatMMSS(cfg.focusSec, false);
    document.getElementById("launchBreakHint").textContent =
      cfg.timerMode === "STOPWATCH"
        ? "자유 측정 후 90초 블러팅 연결"
        : `집중 후 블러팅 · ${Math.round(cfg.breakSec / 60)}분 휴식`;

    document.querySelectorAll(".preset-chip").forEach((chip) => {
      chip.classList.toggle("active", chip.getAttribute("data-preset") === store.settings.preset);
    });

    // Subject Switcher
    const subj = getCurrentSubject();
    document.getElementById("currentSubjDot").style.backgroundColor = subj.color || "#689F84";
    document.getElementById("currentSubjName").textContent = subj.name;
    const stageInfo = PASS_STAGES[subj.passStage] || PASS_STAGES["1-2"];
    document.getElementById("btnPassStageChip").textContent = stageInfo.label;

    const topicText = store.current.topicText
      ? `단원: ${store.current.topicText}`
      : "탭하여 세부 단원 입력 · 좌우로 교차 과목 전환";
    document.getElementById("currentTaskSub").textContent = topicText;

    // Flip button state
    document.getElementById("btnFlipToggle").classList.toggle("active", !!store.settings.flipToFocus);

    // Smart Nudge (Adaptive Mode Shifting or Interleaving)
    renderSmartNudge(subj);
  }

  function renderSmartNudge(currentSubj) {
    const card = document.getElementById("smartNudgeCard");
    const txt = document.getElementById("smartNudgeText");
    const btn = document.getElementById("btnSmartNudgeAction");

    // 1. Downshift suggestion after early stop on 50/10
    if (store.current.downshiftSuggested && store.settings.preset === "50-10") {
      txt.textContent = "워밍업이 필요하신가요? 부담 없는 25/5 스프린트로 낮춰 이어갈까요?";
      btn.textContent = "25/5 전환";
      btn.onclick = () => {
        store.settings.preset = "25-5";
        store.current.downshiftSuggested = false;
        haptic("tick");
        persistStore();
        renderLaunchpad();
      };
      card.classList.remove("hidden");
      return;
    }

    // 2. Upshift suggestion after 2 consecutive 25/5 sprints
    if (store.current.consecutiveSprintCount >= 2 && store.settings.preset === "25-5") {
      txt.textContent = "집중 흐름이 올라왔어요! 다음 세션은 실전 호흡 50/10 모드로 확장할까요?";
      btn.textContent = "50/10 확장";
      btn.onclick = () => {
        store.settings.preset = "50-10";
        store.current.consecutiveSprintCount = 0;
        haptic("tick");
        persistStore();
        renderLaunchpad();
      };
      card.classList.remove("hidden");
      return;
    }

    // 3. Interleaving suggestion when same subject is selected consecutively
    if (
      store.subjects.length >= 2 &&
      store.current.lastCompletedSubjectId &&
      store.current.lastCompletedSubjectId === currentSubj.id
    ) {
      const nextIdx = (store.current.subjectIndex + 1) % store.subjects.length;
      const altSubj = store.subjects[nextIdx];
      txt.textContent = `직전 [${currentSubj.name}] 학습 완료 · 뇌 환기를 위해 [${altSubj.name}] 교차 학습할까요?`;
      btn.textContent = "교차 전환";
      btn.onclick = () => {
        store.current.subjectIndex = nextIdx;
        store.current.topicText = "";
        store.current.activeTaskId = "";
        store.current.activeReviewId = "";
        haptic("tick");
        persistStore();
        renderLaunchpad();
      };
      card.classList.remove("hidden");
      return;
    }

    card.classList.add("hidden");
  }

  // ---------------- Start / Control Timer ----------------
  function startFocusNow(overrideOpts) {
    const subj = overrideOpts?.subject || getCurrentSubject();
    const cfg = getPresetDurations();
    const topic = overrideOpts?.topic !== undefined ? overrideOpts.topic : store.current.topicText;
    const sessionId = "sess_" + Date.now();

    store.current.downshiftSuggested = false;
    persistStore();

    const payload = {
      sessionId,
      timerMode: overrideOpts?.timerMode || cfg.timerMode,
      studyMode: overrideOpts?.studyMode || cfg.studyMode,
      durationSeconds: overrideOpts?.durationSeconds !== undefined
        ? overrideOpts.durationSeconds
        : (cfg.timerMode === "STOPWATCH" ? 14400 : cfg.focusSec),
      breakSeconds: overrideOpts?.breakSeconds !== undefined ? overrideOpts.breakSeconds : cfg.breakSec,
      subjectId: subj.id,
      subjectName: subj.name,
      taskTitle: topic || "",
      passStage: subj.passStage || "1-2",
      soundPreset: overrideOpts?.soundPreset !== undefined ? overrideOpts.soundPreset : store.settings.soundPreset,
      soundVolume: (Number(store.settings.soundVolume) || 45) / 100
    };

    haptic("medium");

    if (hasNative && window.FocusNative.startFocus) {
      window.FocusNative.setImmersiveFocus(true);
      window.FocusNative.startFocus(JSON.stringify(payload));
    } else {
      startBrowserFallbackTimer("FOCUS", payload);
    }
  }

  function startBrowserFallbackTimer(phaseName, payload) {
    clearInterval(browserFallbackInterval);
    if (phaseName === "FOCUS") {
      timerState = {
        phase: "FOCUS",
        timerMode: payload.timerMode,
        studyMode: payload.studyMode,
        isPaused: false,
        totalSeconds: payload.durationSeconds,
        elapsedSeconds: 0,
        remainingSeconds: payload.durationSeconds,
        breakDurationSeconds: payload.breakSeconds,
        completedFocusSeconds: 0,
        sessionId: payload.sessionId,
        startedAtEpochMs: Date.now(),
        subjectId: payload.subjectId,
        subjectName: payload.subjectName,
        taskTitle: payload.taskTitle,
        passStage: payload.passStage,
        distractionCount: 0
      };
    } else if (phaseName === "BREAK") {
      timerState.phase = "BREAK";
      timerState.timerMode = "POMODORO";
      timerState.isPaused = false;
      timerState.totalSeconds = payload.breakSeconds;
      timerState.elapsedSeconds = 0;
      timerState.remainingSeconds = payload.breakSeconds;
    }
    syncUiWithTimerState(timerState);

    browserFallbackInterval = setInterval(() => {
      if (timerState.isPaused) return;
      timerState.elapsedSeconds += 1;
      if (timerState.timerMode === "STOPWATCH" && timerState.phase === "FOCUS") {
        timerState.remainingSeconds = timerState.elapsedSeconds;
      } else {
        timerState.remainingSeconds = Math.max(0, timerState.totalSeconds - timerState.elapsedSeconds);
        if (timerState.remainingSeconds <= 0) {
          clearInterval(browserFallbackInterval);
          if (timerState.phase === "FOCUS") {
            timerState.completedFocusSeconds = timerState.totalSeconds;
            timerState.phase = "BLURT_PENDING";
          } else {
            timerState.phase = "IDLE";
          }
        }
      }
      syncUiWithTimerState(timerState);
    }, 1000);
  }

  // ---------------- Sync UI with Native Timer State ----------------
  function syncUiWithTimerState(state) {
    if (!state || !state.phase) return;
    const prevDistractions = timerState.distractionCount || 0;
    timerState = { ...timerState, ...state };

    if ((timerState.distractionCount || 0) > prevDistractions && timerState.phase === "FOCUS") {
      showToast(`앱 이탈 감지 (${timerState.distractionCount}회) · 다시 호흡을 가다듬고 집중해 보세요`);
    }

    const activeOverlay = document.getElementById("activeFocusOverlay");
    const blurtModal = document.getElementById("blurtModal");

    if (timerState.phase === "FOCUS" || timerState.phase === "BREAK") {
      blurtModal.classList.add("hidden");
      stopBlurtTicker();
      activeOverlay.classList.remove("hidden");
      renderActiveFocusOverlay();
    } else if (timerState.phase === "BLURT_PENDING") {
      activeOverlay.classList.add("hidden");
      if (hasNative && window.FocusNative.setImmersiveFocus) {
        window.FocusNative.setImmersiveFocus(false);
      }
      if (
        (timerState.studyMode === "CH_VIDEO" || timerState.studyMode === "CH_CBT") &&
        typeof window.__onComhwalSessionEnded === "function"
      ) {
        window.__onComhwalSessionEnded(timerState);
      } else {
        openBlurtModalIfNeeded();
      }
    } else {
      // IDLE
      activeOverlay.classList.add("hidden");
      blurtModal.classList.add("hidden");
      stopBlurtTicker();
      if (hasNative && window.FocusNative.setImmersiveFocus) {
        window.FocusNative.setImmersiveFocus(false);
      }
      renderLaunchpad();
    }
  }

  function renderActiveFocusOverlay() {
    const isBreak = timerState.phase === "BREAK";
    const phaseBadge = document.getElementById("activePhaseBadge");
    const subjMeta = document.getElementById("activeSubjMeta");
    const taskCap = document.getElementById("activeTaskTitle");
    const digits = document.getElementById("activeTimeDigits");
    const bar = document.getElementById("activeProgressBar");
    const btnPause = document.getElementById("btnPauseResume");
    const holdLabel = document.getElementById("earlyFinishLabel");

    phaseBadge.textContent = isBreak ? "뇌 회복 휴식" : timerState.isPaused ? "일시정지" : "몰입 중";
    const stageLabel = (PASS_STAGES[timerState.passStage] || PASS_STAGES["1-2"]).label;
    subjMeta.textContent = isBreak ? "스마트폰 대신 눈을 쉬게 해주세요" : `${timerState.subjectName} · ${stageLabel}`;
    taskCap.textContent = isBreak ? "휴식 후 다음 인터리빙 세션으로 자동 연결됩니다" : timerState.taskTitle || "";

    const displaySec =
      timerState.timerMode === "STOPWATCH" && !isBreak
        ? timerState.elapsedSeconds
        : timerState.remainingSeconds;
    digits.textContent = formatMMSS(displaySec, store.settings.hideSeconds && !isBreak);

    if (timerState.timerMode === "STOPWATCH" && !isBreak) {
      bar.style.width = `${Math.min(100, ((timerState.elapsedSeconds % 3000) / 3000) * 100)}%`;
    } else {
      const pct = timerState.totalSeconds > 0
        ? Math.min(100, Math.max(0, (timerState.elapsedSeconds / timerState.totalSeconds) * 100))
        : 0;
      bar.style.width = `${pct}%`;
    }

    btnPause.textContent = timerState.isPaused ? "이어하기" : "일시정지";
    holdLabel.textContent = isBreak ? "길게 눌러 휴식 건너뛰기" : "길게 눌러 종료";

    // Visual Critic Fix #5: Burn-in pixel shift ONLY every 5 minutes (300s), +/-3px max
    const fiveMinSlot = Math.floor((timerState.elapsedSeconds || 0) / 300);
    const offsets = [
      [0, 0],
      [2, -2],
      [-2, 2],
      [3, 1],
      [-3, -1]
    ];
    const [dx, dy] = offsets[fiveMinSlot % offsets.length];
    document.getElementById("burnInShiftContainer").style.transform = `translate(${dx}px, ${dy}px)`;

    // Update parking count badge
    const pChip = document.getElementById("parkingCountChip");
    if (store.parkingLot.length > 0) {
      pChip.textContent = String(store.parkingLot.length);
      pChip.classList.remove("hidden");
    } else {
      pChip.classList.add("hidden");
    }
  }

  function revealActiveControlsTemporarily() {
    const bar = document.getElementById("activeControlsBar");
    bar.classList.remove("dimmed");
    clearTimeout(controlsHideTimeout);
    if (!timerState.isPaused) {
      controlsHideTimeout = setTimeout(() => {
        bar.classList.add("dimmed");
      }, 3600);
    }
  }

  // ---------------- Screen 3: 2-Step IME-Safe Blurting & Spaced Repetition ----------------
  function updateBlurtImeStepUi() {
    const isTyping = nativeImeOpen || textareaFocused;
    document.getElementById("blurtImeActionRow").classList.toggle("hidden", !isTyping);
    document.getElementById("blurtEvalPanel").classList.toggle("hidden", isTyping);
  }

  function openBlurtModalIfNeeded() {
    const modal = document.getElementById("blurtModal");
    if (blurtOpenedForSessionId === timerState.sessionId && !modal.classList.contains("hidden")) {
      return;
    }
    blurtOpenedForSessionId = timerState.sessionId;
    blurtOpenedAtMs = Date.now();
    selectedFocusQuality = (timerState.distractionCount || 0) >= 2 ? "mid" : "high";

    const stageKey = timerState.passStage || "1-2";
    const stageInfo = PASS_STAGES[stageKey] || PASS_STAGES["1-2"];
    document.getElementById("blurtStageTag").textContent = `인출 골든타임 · ${stageInfo.label}`;
    const topicSuffix = timerState.taskTitle ? ` — ${timerState.taskTitle}` : "";
    document.getElementById("blurtSubjectTitle").textContent = `${timerState.subjectName}${topicSuffix}`;
    document.getElementById("blurtPromptGuide").textContent = stageInfo.guide;

    const textarea = document.getElementById("blurtTextarea");
    textarea.value = "";

    // Check if previous blurt exists for same subject (+ topic if present)
    const prevMatch = findPreviousBlurt(timerState.subjectId, timerState.taskTitle);
    const prevBox = document.getElementById("prevBlurtBox");
    if (prevMatch) {
      document.getElementById("prevBlurtContent").textContent = prevMatch;
      const spoiler = document.getElementById("prevBlurtSpoiler");
      spoiler.classList.remove("peeking");
      bindSpoilerPeek(spoiler);
      prevBox.classList.remove("hidden");
    } else {
      prevBox.classList.add("hidden");
    }

    // Update dynamic interval hints if continuing an existing review item
    const existingRev = findExistingReviewCard(timerState.subjectId, timerState.taskTitle);
    const curStep = existingRev ? existingRev.stepIndex : -1;
    const hardDays = curStep >= 1 ? SR_INTERVALS[curStep] : 4;
    const easyDays = curStep >= 0 ? (SR_INTERVALS[Math.min(curStep + 1, SR_INTERVALS.length - 1)]) : 7;
    document.getElementById("evalHardSub").textContent = `${hardDays}일 뒤 (D+${hardDays})`;
    document.getElementById("evalEasySub").textContent =
      curStep >= SR_INTERVALS.length - 1 ? "회독 마스터 완료" : `${easyDays}일 뒤 (D+${easyDays})`;

    document.querySelectorAll(".fq-chip").forEach((c) => {
      c.classList.toggle("active", c.getAttribute("data-fq") === selectedFocusQuality);
    });

    textareaFocused = false;
    updateBlurtImeStepUi();
    modal.classList.remove("hidden");

    stopBlurtTicker();
    document.getElementById("blurtElapsedChip").textContent = "00:00";
    blurtElapsedTicker = setInterval(() => {
      const sec = Math.floor((Date.now() - blurtOpenedAtMs) / 1000);
      document.getElementById("blurtElapsedChip").textContent = formatMMSS(sec, false);
    }, 1000);
  }

  function stopBlurtTicker() {
    if (blurtElapsedTicker) {
      clearInterval(blurtElapsedTicker);
      blurtElapsedTicker = null;
    }
  }

  function findPreviousBlurt(subjectId, topic) {
    const cleanTopic = (topic || "").trim();
    for (let i = store.sessions.length - 1; i >= 0; i--) {
      const s = store.sessions[i];
      if (s.subjectId === subjectId && s.blurtText && s.blurtText.trim()) {
        if (!cleanTopic || s.topic === cleanTopic) {
          return s.blurtText.trim();
        }
      }
    }
    return "";
  }

  function findExistingReviewCard(subjectId, topic) {
    if (store.current.activeReviewId) {
      const byId = store.reviews.find((r) => r.id === store.current.activeReviewId);
      if (byId) return byId;
    }
    const cleanTopic = (topic || "").trim() || "핵심 개념 인출";
    return store.reviews.find((r) => r.subjectId === subjectId && r.topic === cleanTopic && !r.mastered);
  }

  function finalizeBlurtAndTransition(evalChoice, skipped) {
    const blurtText = document.getElementById("blurtTextarea").value.trim();
    const durationSec = Math.max(1, timerState.completedFocusSeconds || timerState.elapsedSeconds || 60);
    const topicLabel = (timerState.taskTitle || store.current.topicText || "").trim() || `${timerState.subjectName} 핵심 학습`;

    // 1. Update Subject cumulative stats
    const subj = store.subjects.find((s) => s.id === timerState.subjectId) || getCurrentSubject();
    subj.totalSec = (subj.totalSec || 0) + durationSec;
    subj.sessions = (subj.sessions || 0) + 1;

    // 2. Adaptive mode tracking
    if (store.settings.preset === "25-5" && durationSec >= 20 * 60) {
      store.current.consecutiveSprintCount = (store.current.consecutiveSprintCount || 0) + 1;
    } else if (store.settings.preset === "50-10" && durationSec < 35 * 60) {
      store.current.downshiftSuggested = true;
    }
    store.current.lastCompletedSubjectId = subj.id;

    // 3. Mark linked task progress if active
    if (store.current.activeTaskId) {
      const t = store.tasks.find((item) => item.id === store.current.activeTaskId);
      if (t) {
        t.donePomos = (t.donePomos || 0) + 1;
        if (t.donePomos >= (t.estPomos || 1)) {
          t.completed = true;
        }
      }
    }

    // 4. Record session history
    store.sessions.push({
      id: timerState.sessionId || "sess_" + Date.now(),
      startedAt: timerState.startedAtEpochMs || Date.now() - durationSec * 1000,
      endedAt: Date.now(),
      dateKey: getTodayDateKey(0),
      subjectId: subj.id,
      subjectName: subj.name,
      topic: topicLabel,
      passStage: timerState.passStage || subj.passStage || "1-2",
      durationSec,
      focusQuality: selectedFocusQuality,
      evalResult: skipped ? "skipped" : evalChoice,
      blurtText,
      distractions: timerState.distractionCount || 0
    });

    // 5. Schedule 1·4·7·14 Spaced Repetition Queue (unless skipped with empty blurt)
    let toastMsg = "세션이 기록되었습니다 · 휴식을 시작합니다";
    if (!skipped) {
      let card = findExistingReviewCard(subj.id, topicLabel);
      let nextStepIdx = 0;
      let nextInterval = 1;
      let mastered = false;
      let urgent = false;

      const curStep = card ? card.stepIndex : -1;
      if (evalChoice === "again") {
        nextStepIdx = 0;
        nextInterval = SR_INTERVALS[0]; // D+1
        urgent = true;
      } else if (evalChoice === "hard") {
        nextStepIdx = curStep >= 1 ? curStep : 1;
        nextInterval = SR_INTERVALS[nextStepIdx]; // D+4 or repeat current
      } else {
        // easy
        if (curStep >= SR_INTERVALS.length - 1) {
          mastered = true;
          nextStepIdx = SR_INTERVALS.length - 1;
          nextInterval = 14;
        } else {
          nextStepIdx = curStep < 0 ? 2 : Math.min(curStep + 1, SR_INTERVALS.length - 1);
          nextInterval = SR_INTERVALS[nextStepIdx]; // D+7 or D+14
        }
      }

      const dueDateKey = getTodayDateKey(nextInterval);
      if (card) {
        card.stepIndex = nextStepIdx;
        card.intervalDays = nextInterval;
        card.dueDateKey = dueDateKey;
        card.urgent = urgent;
        card.mastered = mastered;
        card.passStage = subj.passStage;
        if (blurtText) card.lastBlurt = blurtText;
        card.completedCount = (card.completedCount || 0) + 1;
        card.updatedAt = Date.now();
      } else {
        store.reviews.push({
          id: "rev_" + Date.now(),
          subjectId: subj.id,
          subjectName: subj.name,
          topic: topicLabel,
          passStage: subj.passStage,
          lastBlurt: blurtText || `(${topicLabel} 인출 체크 완료)`,
          stepIndex: nextStepIdx,
          intervalDays: nextInterval,
          dueDateKey,
          urgent,
          mastered,
          completedCount: 1,
          updatedAt: Date.now()
        });
      }

      toastMsg = mastered
        ? `[${topicLabel}] 14일 간격 반복 마스터 완료! 휴식을 시작합니다`
        : `[${topicLabel}] D+${nextInterval} 복습 큐 예약됨 · 휴식 시작`;
    }

    store.current.activeReviewId = "";
    persistStore();
    renderAllViews();

    haptic("success");
    showToast(toastMsg, 3200);

    const breakSec = timerState.breakDurationSeconds || getPresetDurations().breakSec || 300;
    if (hasNative && window.FocusNative.startBreak) {
      window.FocusNative.startBreak(breakSec);
    } else {
      startBrowserFallbackTimer("BREAK", { breakSeconds: breakSec });
    }
  }

  // ---------------- Render Tab 2: Review Queue & Tasks ----------------
  function renderReviewAndTasks() {
    const today = getTodayDateKey(0);
    const dueList = getDueReviews();
    const upcomingList = store.reviews
      .filter((r) => !r.mastered && r.dueDateKey > today)
      .sort((a, b) => a.dueDateKey.localeCompare(b.dueDateKey));

    document.getElementById("reviewCountBadge").textContent = `${dueList.length}건`;
    const qContainer = document.getElementById("reviewQueueList");
    qContainer.innerHTML = "";

    if (dueList.length === 0) {
      qContainer.innerHTML = `<div class="empty-box">오늘 도래한 간격 반복 복습이 없습니다.<br/>집중 세션 후 블러팅을 평가하면 1·4·7·14일 주기로 자동 등록됩니다.</div>`;
    } else {
      dueList.forEach((rev) => {
        const el = document.createElement("div");
        el.className = "review-item";
        el.innerHTML = `
          <div class="review-top">
            <div class="review-badges">
              <span class="interval-badge ${rev.urgent ? "urgent" : ""}">${rev.urgent ? "D+1 긴급" : `D+${rev.intervalDays} 복습`}</span>
              <span class="review-subj">${escapeHtml(rev.subjectName)} · ${escapeHtml(rev.topic)}</span>
            </div>
            <button type="button" class="btn-start-mini">▶ 복습 시작</button>
          </div>
          <div class="spoiler-mask" tabindex="0">
            <span class="spoiler-cover-label">길게 눌러 지난 블러팅 키워드 확인 (셀프 테스트)</span>
            <span class="spoiler-secret">${escapeHtml(rev.lastBlurt || "메모 없음")}</span>
          </div>
        `;
        bindSpoilerPeek(el.querySelector(".spoiler-mask"));
        el.querySelector(".btn-start-mini").addEventListener("click", () => {
          const sIdx = store.subjects.findIndex((s) => s.id === rev.subjectId);
          if (sIdx >= 0) store.current.subjectIndex = sIdx;
          store.current.topicText = rev.topic;
          store.current.activeReviewId = rev.id;
          store.current.activeTaskId = "";
          persistStore();
          switchTab("viewTimer");
          startFocusNow({ subject: store.subjects[Math.max(0, sIdx)], topic: rev.topic });
        });
        qContainer.appendChild(el);
      });
    }

    // Upcoming list
    const upContainer = document.getElementById("upcomingReviewList");
    upContainer.innerHTML = "";
    if (upcomingList.length === 0) {
      upContainer.innerHTML = `<div class="empty-box">예정된 향후 복습 일정이 없습니다.</div>`;
    } else {
      upcomingList.forEach((rev) => {
        const row = document.createElement("div");
        row.className = "task-item";
        row.innerHTML = `
          <div class="task-info">
            <div class="task-title">${escapeHtml(rev.subjectName)} — ${escapeHtml(rev.topic)}</div>
            <div class="task-meta">예정일: ${rev.dueDateKey} (D+${rev.intervalDays} 주기)</div>
          </div>
        `;
        upContainer.appendChild(row);
      });
    }

    // Populate task subject dropdown
    const sel = document.getElementById("taskSubjectSelect");
    const prevVal = sel.value;
    sel.innerHTML = "";
    store.subjects.forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = s.name;
      sel.appendChild(opt);
    });
    if (prevVal && store.subjects.some((s) => s.id === prevVal)) {
      sel.value = prevVal;
    }

    // Render Today Tasks
    const tContainer = document.getElementById("todayTaskList");
    tContainer.innerHTML = "";
    const doneCount = store.tasks.filter((t) => t.completed).length;
    document.getElementById("taskProgressBadge").textContent = `${doneCount} / ${store.tasks.length}`;

    if (store.tasks.length === 0) {
      tContainer.innerHTML = `<div class="empty-box">오늘 끝낼 학습 단원이나 문제풀이 범위를 추가해 보세요.</div>`;
    } else {
      store.tasks.forEach((task) => {
        const subj = store.subjects.find((s) => s.id === task.subjectId) || store.subjects[0];
        const row = document.createElement("div");
        row.className = `task-item ${task.completed ? "done" : ""}`;
        row.innerHTML = `
          <div class="task-left">
            <input type="checkbox" class="task-check" ${task.completed ? "checked" : ""} aria-label="완료 체크" />
            <div class="task-info">
              <div class="task-title">${escapeHtml(task.title)}</div>
              <div class="task-meta">${escapeHtml(subj ? subj.name : "과목")} · 🍅 ${task.donePomos || 0}/${task.estPomos || 1}</div>
            </div>
          </div>
          <div class="task-actions">
            ${!task.completed ? `<button type="button" class="btn-start-mini">시작</button>` : ""}
            <button type="button" class="btn-del-mini" aria-label="삭제">✕</button>
          </div>
        `;
        row.querySelector(".task-check").addEventListener("change", (e) => {
          task.completed = e.target.checked;
          haptic("tick");
          persistStore();
          renderReviewAndTasks();
        });
        const startBtn = row.querySelector(".btn-start-mini");
        if (startBtn) {
          startBtn.addEventListener("click", () => {
            const sIdx = store.subjects.findIndex((s) => s.id === task.subjectId);
            if (sIdx >= 0) store.current.subjectIndex = sIdx;
            store.current.topicText = task.title;
            store.current.activeTaskId = task.id;
            store.current.activeReviewId = "";
            persistStore();
            switchTab("viewTimer");
            startFocusNow({ subject: subj, topic: task.title });
          });
        }
        row.querySelector(".btn-del-mini").addEventListener("click", () => {
          store.tasks = store.tasks.filter((t) => t.id !== task.id);
          persistStore();
          renderReviewAndTasks();
        });
        tContainer.appendChild(row);
      });
    }
  }

  // ---------------- Render Tab 3: Stats & OTA Settings ----------------
  function renderStatsAndSettings() {
    const todayKey = getTodayDateKey(0);
    const weekThresholdKey = getTodayDateKey(-6);

    const todaySessions = store.sessions.filter((s) => s.dateKey === todayKey);
    const weekSessions = store.sessions.filter((s) => s.dateKey >= weekThresholdKey);

    const todaySec = todaySessions.reduce((acc, s) => acc + (s.durationSec || 0), 0);
    const weekSec = weekSessions.reduce((acc, s) => acc + (s.durationSec || 0), 0);

    document.getElementById("statTodayTime").textContent = formatHumanDuration(todaySec);
    document.getElementById("statTodaySessions").textContent = `${todaySessions.length} 세션 완료`;
    document.getElementById("statWeekTime").textContent = formatHumanDuration(weekSec);

    // Effective focus rate (high=100%, mid=70%, low=35%)
    if (store.sessions.length > 0) {
      let weightedSec = 0;
      let totalAllSec = 0;
      store.sessions.forEach((s) => {
        const sec = s.durationSec || 0;
        totalAllSec += sec;
        const w = s.focusQuality === "high" ? 1.0 : s.focusQuality === "mid" ? 0.72 : 0.38;
        weightedSec += sec * w;
      });
      const effPct = totalAllSec > 0 ? Math.round((weightedSec / totalAllSec) * 100) : 0;
      document.getElementById("statEffectiveRate").textContent = `${effPct}%`;
    } else {
      document.getElementById("statEffectiveRate").textContent = "--%";
    }

    // Active recall success rate
    const evaluated = store.sessions.filter((s) => s.evalResult && s.evalResult !== "skipped");
    document.getElementById("statBlurtsCount").textContent = `누적 인출 ${evaluated.length}회`;
    if (evaluated.length > 0) {
      const recalled = evaluated.filter((s) => s.evalResult === "easy" || s.evalResult === "hard").length;
      document.getElementById("statRecallRate").textContent = `${Math.round((recalled / evaluated.length) * 100)}%`;
    } else {
      document.getElementById("statRecallRate").textContent = "--%";
    }

    // Subject distribution
    const subjBox = document.getElementById("subjectStatsList");
    subjBox.innerHTML = "";
    const maxSubjSec = Math.max(1, ...store.subjects.map((s) => s.totalSec || 0));
    store.subjects.forEach((s) => {
      const pct = s.totalSec ? Math.round((s.totalSec / maxSubjSec) * 100) : 0;
      const stageLabel = (PASS_STAGES[s.passStage] || PASS_STAGES["1-2"]).label;
      const item = document.createElement("div");
      item.className = "subj-bar-row";
      item.innerHTML = `
        <div class="subj-bar-head">
          <span><strong>${escapeHtml(s.name)}</strong> · ${stageLabel}</span>
          <span>${formatHumanDuration(s.totalSec || 0)}</span>
        </div>
        <div class="subj-bar-track">
          <div class="subj-bar-fill" style="width:${pct}%; background:${s.color || "var(--accent)"}"></div>
        </div>
      `;
      subjBox.appendChild(item);
    });

    // Recent session & blurting log
    const logBox = document.getElementById("sessionLogList");
    logBox.innerHTML = "";
    const recent = store.sessions.slice(-10).reverse();
    if (recent.length === 0) {
      logBox.innerHTML = `<div class="empty-box">아직 완료된 포모도로 세션이 없습니다.</div>`;
    } else {
      recent.forEach((s) => {
        const dt = new Date(s.endedAt || Date.now());
        const hm = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
        const fqText = s.focusQuality === "high" ? "고밀도 몰입" : s.focusQuality === "mid" ? "보통" : "산만함";
        const row = document.createElement("div");
        row.className = "log-item";
        row.innerHTML = `
          <div class="log-head">
            <span>${escapeHtml(s.subjectName)} · ${escapeHtml(s.topic || "")}</span>
            <span>${formatHumanDuration(s.durationSec)}</span>
          </div>
          <div class="log-meta">${s.dateKey} ${hm} 종료 · ${fqText}${s.distractions ? ` · 이탈 ${s.distractions}회` : ""}</div>
          ${s.blurtText ? `<div class="log-blurt">${escapeHtml(s.blurtText)}</div>` : ""}
        `;
        logBox.appendChild(row);
      });
    }

    // Settings controls sync
    document.getElementById("chkHideSeconds").checked = !!store.settings.hideSeconds;
    refreshOtaStatusText();
  }

  function refreshOtaStatusText() {
    const desc = document.getElementById("otaStatusDesc");
    const banner = document.getElementById("otaReadyBanner");
    if (!hasNative || !window.FocusNative.getOtaStatus) {
      desc.textContent = `웹 번들 v${BUNDLE_VERSION} (브라우저 미리보기 모드)`;
      return;
    }
    try {
      const info = JSON.parse(window.FocusNative.getOtaStatus());
      if (info.stagedBundleCode > info.activeBundleCode) {
        desc.textContent = `새 업데이트 v${info.stagedBundleVersion} 다운로드 완료 (재설치 없이 즉시 적용 가능)`;
        document.getElementById("otaBannerMsg").textContent =
          `새 학습 번들 v${info.stagedBundleVersion} 준비됨 (APK 재설치 없음)`;
        if (timerState.phase === "IDLE") {
          banner.classList.remove("hidden");
        }
      } else {
        banner.classList.add("hidden");
        desc.textContent = `네이티브 v${info.nativeVersionName} · OTA 번들 v${info.activeBundleVersion} (최신 상태)`;
      }
    } catch (_) {}
  }

  // ---------------- Bottom Sheets & Subject Manager ----------------
  function openSheet(sheetId) {
    document.getElementById("modalBackdrop").classList.remove("hidden");
    document.querySelectorAll(".bottom-sheet").forEach((el) => {
      el.classList.toggle("hidden", el.id !== sheetId);
    });
    if (sheetId === "sheetParking") renderParkingList();
    if (sheetId === "sheetSubjects") renderSubjectManagerSheet();
    if (sheetId === "sheetSound") syncSoundSheetUi();
  }

  function closeAllSheets() {
    document.getElementById("modalBackdrop").classList.add("hidden");
    document.querySelectorAll(".bottom-sheet").forEach((el) => el.classList.add("hidden"));
  }

  function syncSoundSheetUi() {
    document.querySelectorAll(".sound-card").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-sound") === store.settings.soundPreset);
    });
    document.getElementById("soundVolumeRange").value = store.settings.soundVolume || 45;
  }

  function renderParkingList() {
    const box = document.getElementById("parkingList");
    box.innerHTML = "";
    if (store.parkingLot.length === 0) {
      box.innerHTML = `<div class="empty-box">파킹해 둔 잡념이나 검색 키워드가 없습니다.</div>`;
      return;
    }
    store.parkingLot.slice().reverse().forEach((item) => {
      const row = document.createElement("div");
      row.className = "task-item";
      row.innerHTML = `
        <div class="task-title">${escapeHtml(item.text)}</div>
        <button type="button" class="btn-del-mini" aria-label="지우기">✕</button>
      `;
      row.querySelector(".btn-del-mini").addEventListener("click", () => {
        store.parkingLot = store.parkingLot.filter((p) => p.id !== item.id);
        persistStore();
        renderParkingList();
        renderActiveFocusOverlay();
      });
      box.appendChild(row);
    });
  }

  function renderSubjectManagerSheet() {
    document.getElementById("inputCurrentTopic").value = store.current.topicText || "";
    const box = document.getElementById("subjectManageList");
    box.innerHTML = "";
    const curSubj = getCurrentSubject();
    store.subjects.forEach((s, idx) => {
      const stageLabel = (PASS_STAGES[s.passStage] || PASS_STAGES["1-2"]).label;
      const row = document.createElement("div");
      row.className = "task-item";
      row.innerHTML = `
        <div class="task-left">
          <span class="subj-dot" style="background:${s.color}"></span>
          <div class="task-info">
            <div class="task-title">${escapeHtml(s.name)} ${s.id === curSubj.id ? "✓" : ""}</div>
            <div class="task-meta">${stageLabel}</div>
          </div>
        </div>
        <div class="task-actions">
          <button type="button" class="btn-ghost-sm btn-pick-subj">선택</button>
          ${store.subjects.length > 1 ? `<button type="button" class="btn-del-mini" aria-label="과목 삭제">✕</button>` : ""}
        </div>
      `;
      row.querySelector(".btn-pick-subj").addEventListener("click", () => {
        store.current.subjectIndex = idx;
        store.current.topicText = document.getElementById("inputCurrentTopic").value.trim();
        haptic("tick");
        persistStore();
        renderAllViews();
        closeAllSheets();
      });
      const delBtn = row.querySelector(".btn-del-mini");
      if (delBtn) {
        delBtn.addEventListener("click", () => {
          store.subjects = store.subjects.filter((item) => item.id !== s.id);
          store.current.subjectIndex = 0;
          persistStore();
          renderSubjectManagerSheet();
          renderAllViews();
        });
      }
      box.appendChild(row);
    });
  }

  function switchTab(tabId) {
    document.querySelectorAll(".tab-view").forEach((v) => {
      v.classList.toggle("active", v.id === tabId);
    });
    document.querySelectorAll(".nav-tab").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-tab") === tabId);
    });
    if (tabId === "viewTimer") renderLaunchpad();
    if (tabId === "viewComhwal" && typeof window.__renderComhwalView === "function") window.__renderComhwalView();
    if (tabId === "viewReview") renderReviewAndTasks();
    if (tabId === "viewStats") renderStatsAndSettings();
  }

  function renderAllViews() {
    renderLaunchpad();
    if (typeof window.__renderComhwalView === "function") window.__renderComhwalView();
    renderReviewAndTasks();
    renderStatsAndSettings();
  }

  window.FocusAppBridge = {
    getStore: () => store,
    saveStore: persistStore,
    startCustomSession: (opts) => startFocusNow(opts),
    finishToBreak: (breakSec) => {
      if (hasNative && window.FocusNative.startBreak) {
        window.FocusNative.startBreak(breakSec || 300);
      } else {
        startBrowserFallbackTimer("BREAK", { breakSeconds: breakSec || 300 });
      }
    },
    resetTimerToIdle: () => {
      if (hasNative && window.FocusNative.resetTimer) {
        window.FocusNative.resetTimer();
      } else {
        clearInterval(browserFallbackInterval);
        timerState.phase = "IDLE";
        syncUiWithTimerState(timerState);
      }
    },
    openSheet,
    closeAllSheets,
    showToast,
    haptic,
    getTodayDateKey,
    escapeHtml,
    renderAllViews,
    switchTab
  };

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ---------------- Event Wiring ----------------
  function bindEvents() {
    // Bottom navigation
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        haptic("tick");
        switchTab(btn.getAttribute("data-tab"));
      });
    });

    // Top bar actions
    document.getElementById("btnDueBadge").addEventListener("click", () => {
      haptic("tick");
      switchTab("viewReview");
    });

    document.getElementById("btnSoundQuick").addEventListener("click", () => openSheet("sheetSound"));
    document.getElementById("btnActiveSound").addEventListener("click", (e) => {
      e.stopPropagation();
      openSheet("sheetSound");
    });

    document.getElementById("btnThemeQuick").addEventListener("click", () => {
      haptic("tick");
      applyTheme(store.settings.theme === "amoled" ? "sepia" : "amoled");
    });

    document.querySelectorAll("[data-theme-pick]").forEach((btn) => {
      btn.addEventListener("click", () => {
        haptic("tick");
        applyTheme(btn.getAttribute("data-theme-pick"));
      });
    });

    // Preset chips
    document.querySelectorAll(".preset-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const p = chip.getAttribute("data-preset");
        haptic("tick");
        if (p === "custom") {
          document.getElementById("inputCustomFocusMin").value = store.settings.customFocusMin || 40;
          document.getElementById("inputCustomBreakMin").value = store.settings.customBreakMin || 10;
          openSheet("sheetCustomTimer");
        } else {
          store.settings.preset = p;
          persistStore();
          renderLaunchpad();
        }
      });
    });

    document.getElementById("btnSaveCustomTimer").addEventListener("click", () => {
      const fm = Math.max(1, Math.min(180, Number(document.getElementById("inputCustomFocusMin").value) || 40));
      const bm = Math.max(1, Math.min(60, Number(document.getElementById("inputCustomBreakMin").value) || 10));
      store.settings.customFocusMin = fm;
      store.settings.customBreakMin = bm;
      store.settings.preset = "custom";
      persistStore();
      renderLaunchpad();
      closeAllSheets();
    });

    // Interleaving Subject Switcher (Tap + Swipe with 24px safe inset)
    const cycleSubject = (dir) => {
      if (store.subjects.length < 2) return;
      const len = store.subjects.length;
      store.current.subjectIndex = (store.current.subjectIndex + dir + len) % len;
      store.current.topicText = "";
      store.current.activeTaskId = "";
      store.current.activeReviewId = "";
      haptic("tick");
      persistStore();
      renderLaunchpad();
    };

    document.getElementById("btnPrevSubject").addEventListener("click", () => cycleSubject(-1));
    document.getElementById("btnNextSubject").addEventListener("click", () => cycleSubject(1));

    const switcherCard = document.getElementById("subjectSwitcherCard");
    let touchStartX = 0;
    switcherCard.addEventListener("touchstart", (e) => {
      touchStartX = e.changedTouches[0].clientX;
    }, { passive: true });
    switcherCard.addEventListener("touchend", (e) => {
      const dx = e.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) > 42) {
        cycleSubject(dx < 0 ? 1 : -1);
      }
    }, { passive: true });

    // Cycle Pass Stage (1~2 -> 3~5 -> 6+)
    document.getElementById("btnPassStageChip").addEventListener("click", (e) => {
      e.stopPropagation();
      const subj = getCurrentSubject();
      const idx = PASS_ORDER.indexOf(subj.passStage || "1-2");
      subj.passStage = PASS_ORDER[(idx + 1) % PASS_ORDER.length];
      haptic("tick");
      persistStore();
      renderAllViews();
    });

    document.getElementById("subjCenterTap").addEventListener("click", () => openSheet("sheetSubjects"));
    document.getElementById("btnAddSubjectModal").addEventListener("click", () => openSheet("sheetSubjects"));

    document.getElementById("inputCurrentTopic").addEventListener("change", (e) => {
      store.current.topicText = e.target.value.trim();
      persistStore();
      renderLaunchpad();
    });

    // Add new subject
    document.getElementById("formAddSubject").addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = document.getElementById("inputNewSubjectName");
      const name = inp.value.trim();
      if (!name) return;
      const palette = ["#689F84", "#6E8AA8", "#C9974D", "#9C73A8", "#B87465", "#5D9B9B"];
      const color = palette[store.subjects.length % palette.length];
      store.subjects.push({
        id: "subj_" + Date.now(),
        name,
        color,
        passStage: "1-2",
        totalSec: 0,
        sessions: 0
      });
      store.current.subjectIndex = store.subjects.length - 1;
      inp.value = "";
      haptic("tick");
      persistStore();
      renderSubjectManagerSheet();
      renderAllViews();
    });

    // Start Focus CTA & Flip-to-Focus Toggle
    document.getElementById("btnStartFocus").addEventListener("click", () => startFocusNow());

    document.getElementById("btnFlipToggle").addEventListener("click", () => {
      store.settings.flipToFocus = !store.settings.flipToFocus;
      haptic("tick");
      if (hasNative && window.FocusNative.setFlipToFocusEnabled) {
        window.FocusNative.setFlipToFocusEnabled(store.settings.flipToFocus);
      }
      persistStore();
      renderLaunchpad();
      showToast(
        store.settings.flipToFocus
          ? "폰 뒤집기 자동 집중 ON · 책상에 뒤집어 놓으면 바로 시작됩니다"
          : "폰 뒤집기 자동 집중 OFF"
      );
    });

    // Active Focus Overlay tap-to-reveal & controls
    document.getElementById("activeFocusOverlay").addEventListener("click", () => {
      revealActiveControlsTemporarily();
    });

    document.getElementById("btnPauseResume").addEventListener("click", (e) => {
      e.stopPropagation();
      haptic("tick");
      if (timerState.isPaused) {
        if (hasNative) window.FocusNative.resumeTimer();
        else timerState.isPaused = false;
      } else {
        if (hasNative) window.FocusNative.pauseTimer();
        else timerState.isPaused = true;
      }
      syncUiWithTimerState(timerState);
      revealActiveControlsTemporarily();
    });

    // Visual Critic Fix #5: 1.5s Long-Press Early Finish with live fill gauge & haptic
    const btnHold = document.getElementById("btnEarlyFinishHold");
    const holdFill = document.getElementById("earlyFinishFill");

    const cancelHold = () => {
      if (holdAnimFrame) cancelAnimationFrame(holdAnimFrame);
      holdAnimFrame = null;
      holdStartMs = 0;
      holdFill.style.width = "0%";
    };

    const startHold = (e) => {
      e.stopPropagation();
      e.preventDefault();
      clearTimeout(controlsHideTimeout);
      holdStartMs = performance.now();
      haptic("tick");

      const step = (now) => {
        if (!holdStartMs) return;
        const pct = Math.min(100, ((now - holdStartMs) / HOLD_DURATION_MS) * 100);
        holdFill.style.width = `${pct}%`;
        if (pct >= 100) {
          cancelHold();
          haptic("medium");
          if (timerState.phase === "BREAK") {
            if (hasNative) window.FocusNative.resetTimer();
            else {
              clearInterval(browserFallbackInterval);
              timerState.phase = "IDLE";
              syncUiWithTimerState(timerState);
            }
          } else {
            // Early finish FOCUS
            const openBlurt = (timerState.elapsedSeconds || 0) >= 45;
            if (!openBlurt && store.settings.preset === "50-10") {
              store.current.downshiftSuggested = true;
              persistStore();
            }
            if (hasNative) {
              window.FocusNative.finishEarly(openBlurt);
            } else {
              clearInterval(browserFallbackInterval);
              if (openBlurt) {
                timerState.completedFocusSeconds = timerState.elapsedSeconds;
                timerState.phase = "BLURT_PENDING";
              } else {
                timerState.phase = "IDLE";
              }
              syncUiWithTimerState(timerState);
            }
          }
          return;
        }
        holdAnimFrame = requestAnimationFrame(step);
      };
      holdAnimFrame = requestAnimationFrame(step);
    };

    btnHold.addEventListener("pointerdown", startHold);
    btnHold.addEventListener("pointerup", cancelHold);
    btnHold.addEventListener("pointerleave", cancelHold);
    btnHold.addEventListener("pointercancel", cancelHold);

    // Parking Lot
    document.getElementById("btnOpenParking").addEventListener("click", (e) => {
      e.stopPropagation();
      openSheet("sheetParking");
      setTimeout(() => document.getElementById("inputParkingText").focus(), 80);
    });

    document.getElementById("formParking").addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = document.getElementById("inputParkingText");
      const val = inp.value.trim();
      if (!val) return;
      store.parkingLot.push({ id: "pk_" + Date.now(), text: val, createdAt: Date.now() });
      inp.value = "";
      haptic("tick");
      persistStore();
      renderParkingList();
      renderActiveFocusOverlay();
    });

    // Blurting Modal 2-Step IME Separation
    const blurtTa = document.getElementById("blurtTextarea");
    blurtTa.addEventListener("focus", () => {
      textareaFocused = true;
      updateBlurtImeStepUi();
    });
    blurtTa.addEventListener("blur", () => {
      textareaFocused = false;
      setTimeout(updateBlurtImeStepUi, 80);
    });

    document.getElementById("btnFinishTypingBlurt").addEventListener("click", () => {
      textareaFocused = false;
      blurtTa.blur();
      haptic("tick");
      updateBlurtImeStepUi();
    });

    document.querySelectorAll(".fq-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        selectedFocusQuality = chip.getAttribute("data-fq");
        haptic("tick");
        document.querySelectorAll(".fq-chip").forEach((c) => {
          c.classList.toggle("active", c === chip);
        });
      });
    });

    document.querySelectorAll(".btn-eval").forEach((btn) => {
      btn.addEventListener("click", () => {
        const choice = btn.getAttribute("data-eval");
        finalizeBlurtAndTransition(choice, false);
      });
    });

    document.getElementById("btnSkipBlurt").addEventListener("click", () => {
      blurtTa.blur();
      finalizeBlurtAndTransition("skipped", true);
    });

    // Add Task Form
    document.getElementById("formAddTask").addEventListener("submit", (e) => {
      e.preventDefault();
      const titleInp = document.getElementById("taskTitleInput");
      const title = titleInp.value.trim();
      if (!title) return;
      const subjectId = document.getElementById("taskSubjectSelect").value || getCurrentSubject().id;
      const estPomos = Number(document.getElementById("taskPomoEst").value) || 2;
      store.tasks.unshift({
        id: "task_" + Date.now(),
        subjectId,
        title,
        estPomos,
        donePomos: 0,
        completed: false,
        createdAt: Date.now()
      });
      titleInp.value = "";
      haptic("tick");
      persistStore();
      renderReviewAndTasks();
    });

    // Ambient Sound Sheet
    document.querySelectorAll(".sound-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = btn.getAttribute("data-sound");
        store.settings.soundPreset = preset;
        haptic("tick");
        syncSoundSheetUi();
        persistStore();
        renderLaunchpad();
        if (hasNative && window.FocusNative.setAmbientSound) {
          window.FocusNative.setAmbientSound(preset, (store.settings.soundVolume || 45) / 100);
        }
      });
    });

    document.getElementById("soundVolumeRange").addEventListener("input", (e) => {
      store.settings.soundVolume = Number(e.target.value) || 45;
      persistStore();
      if (hasNative && window.FocusNative.setAmbientSound) {
        window.FocusNative.setAmbientSound(store.settings.soundPreset, store.settings.soundVolume / 100);
      }
    });

    // Settings: Hide Seconds, OTA Check/Apply, Backup Export/Import
    document.getElementById("chkHideSeconds").addEventListener("change", (e) => {
      store.settings.hideSeconds = e.target.checked;
      persistStore();
      renderActiveFocusOverlay();
    });

    document.getElementById("btnCheckOta").addEventListener("click", () => {
      haptic("tick");
      if (!hasNative || !window.FocusNative.checkOtaNow) {
        showToast("안드로이드 앱 환경에서 네트워크 OTA 확인이 실행됩니다");
        return;
      }
      document.getElementById("otaStatusDesc").textContent = "원격 OTA 매니페스트 확인 중...";
      window.FocusNative.checkOtaNow();
    });

    document.getElementById("btnApplyOtaNow").addEventListener("click", () => {
      if (timerState.phase !== "IDLE") {
        showToast("집중 세션 종료 후 안전하게 적용됩니다");
        return;
      }
      if (hasNative && window.FocusNative.applyStagedOta) {
        const ok = window.FocusNative.applyStagedOta();
        if (!ok) showToast("적용 가능한 대기 업데이트가 없습니다");
      }
    });

    document.getElementById("btnExportBackup").addEventListener("click", () => {
      const json = JSON.stringify(store, null, 2);
      if (hasNative && window.FocusNative.exportBackupJson) {
        window.FocusNative.exportBackupJson(json);
      } else {
        const blob = new Blob([json], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `FocusLoop_Backup_${getTodayDateKey(0)}.json`;
        a.click();
      }
    });

    document.getElementById("btnImportBackup").addEventListener("click", () => {
      if (hasNative && window.FocusNative.importBackupJson) {
        window.FocusNative.importBackupJson();
      } else {
        showToast("안드로이드 기기에서 JSON 백업 파일을 선택해 복원합니다");
      }
    });

    // Close bottom sheets
    document.querySelectorAll("[data-close-sheet]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!document.getElementById("sheetSubjects").classList.contains("hidden")) {
          store.current.topicText = document.getElementById("inputCurrentTopic").value.trim();
          persistStore();
          renderLaunchpad();
        }
        closeAllSheets();
      });
    });

    document.getElementById("modalBackdrop").addEventListener("click", (e) => {
      if (e.target.id === "modalBackdrop") closeAllSheets();
    });
  }

  // ---------------- Native Bridge Global Callbacks ----------------
  window.__onNativeTimerState = function (state) {
    syncUiWithTimerState(state);
  };

  window.__onNativeImeChanged = function (isVisible) {
    nativeImeOpen = !!isVisible;
    updateBlurtImeStepUi();
  };

  window.__onNativeFlipEvent = function (evt) {
    if (!evt || !store.settings.flipToFocus) return;
    if (evt.type === "FACE_DOWN") {
      if (timerState.phase === "IDLE") {
        startFocusNow();
      } else if (timerState.phase === "FOCUS" && timerState.isPaused) {
        if (hasNative) window.FocusNative.resumeTimer();
      }
    } else if (evt.type === "PICKED_UP") {
      if (timerState.phase === "FOCUS" && !timerState.isPaused) {
        showToast("스마트폰을 들어 올렸습니다 · 다시 뒤집어 몰입을 이어가세요");
      }
    }
  };

  window.__onNativeOtaStatus = function (res) {
    refreshOtaStatusText();
    if (!res) return;
    if (res.status === "staged_ready") {
      showToast(`새 기능 업데이트(v${res.stagedVersion}) 다운로드 완료 · 재설치 없이 적용 가능`);
    } else if (res.status === "up_to_date") {
      showToast(`이미 최신 학습 번들(v${res.activeVersion || BUNDLE_VERSION})입니다`);
    } else if (res.status === "error") {
      showToast(`OTA 확인 오류: ${res.message || "다시 시도해 주세요"}`);
    }
  };

  window.__onNativeOtaRollback = function () {
    showToast("번들 부팅 보호 작동: 이전 안정 버전으로 자동 복구되었습니다", 3500);
  };

  window.__onNativeBackupExported = function (res) {
    showToast(res && res.success ? "학습 데이터 JSON 백업이 저장되었습니다" : "백업 저장 실패");
  };

  window.__onNativeBackupImported = function (res) {
    if (res && res.success) {
      store = loadInitialStore();
      applyTheme(store.settings.theme);
      renderAllViews();
      showToast("학습 백업 데이터가 성공적으로 복원되었습니다");
    } else {
      showToast("백업 복원 실패: 올바른 JSON 파일인지 확인해 주세요");
    }
  };

  window.__onNativeBackPressed = function () {
    if (!document.getElementById("modalBackdrop").classList.contains("hidden")) {
      closeAllSheets();
      return;
    }
    if (timerState.phase === "FOCUS" || timerState.phase === "BREAK") {
      revealActiveControlsTemporarily();
      showToast("집중 종료는 [길게 눌러 종료] 버튼을 1.5초간 눌러주세요");
      return;
    }
    if (timerState.phase === "BLURT_PENDING") {
      if (textareaFocused || nativeImeOpen) {
        document.getElementById("blurtTextarea").blur();
        return;
      }
      showToast("인출 난이도를 선택하거나 우상단 [건너뛰고 휴식]을 눌러주세요");
      return;
    }
    const activeTab = document.querySelector(".tab-view.active");
    if (activeTab && activeTab.id !== "viewTimer") {
      switchTab("viewTimer");
      return;
    }
    if (hasNative && window.FocusNative.minimizeApp) {
      window.FocusNative.minimizeApp();
    }
  };

  // ---------------- Boot ----------------
  function boot() {
    applyTheme(store.settings.theme);
    bindEvents();
    renderAllViews();

    if (hasNative) {
      if (store.settings.flipToFocus && window.FocusNative.setFlipToFocusEnabled) {
        window.FocusNative.setFlipToFocusEnabled(true);
      }
      if (window.FocusNative.getTimerState) {
        try {
          const initial = JSON.parse(window.FocusNative.getTimerState());
          if (initial && initial.phase) syncUiWithTimerState(initial);
        } catch (_) {}
      }
      // Signal 5-second OTA Health-Check Watchdog that app booted cleanly!
      if (window.FocusNative.onAppReady) {
        window.FocusNative.onAppReady();
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
