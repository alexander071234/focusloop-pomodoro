/* =========================================================================
   FocusLoop — Comhwal 1st Grade Written Exam (2026 Playlist, 53 Lectures)
   Plan A Dual Exam Dates: 1st = 2026-12-16 (Wed), 2nd = 2026-12-19 (Sat)
   ========================================================================= */
(function () {
  "use strict";

  const PLAYLIST_VERSION = 2; // 53 real playlist lectures
  const EXAM_DATE_1 = "2026-12-16";
  const EXAM_DATE_2 = "2026-12-19";

  // Exact 53 lectures from PLw6GYDGzN0lHFfwYnc0WOUQaq159rgSRG
  // [subjectCode, title, durationSeconds, isPastExam]
  const PLAYLIST_53 = [
    [0, "0. OT (오리엔테이션)", 12 * 60 + 3, false],
    [0, "0. OT_앱(APP) 출시", 9 * 60 + 17, false],
    [0, "0. OT_추가문제", 6 * 60 + 6, false],
    [1, "1.1 중앙처리장치", 18 * 60 + 41, false],
    [1, "1.2 주기억장치", 19 * 60 + 57, false],
    [1, "1.3 기타기억장치", 8 * 60 + 41, false],
    [1, "1.4 운영체제", 22 * 60 + 55, false],
    [1, "1.5 자료의 표현", 27 * 60 + 25, false],
    [1, "1.6 Windows 10", 40 * 60 + 45, false],
    [1, "1.7 소프트웨어", 24 * 60 + 28, false],
    [1, "1.8 인터넷 주소 관련", 30 * 60 + 12, false],
    [1, "1.9 네트워크", 43 * 60 + 8, false],
    [1, "1.10 멀티미디어", 31 * 60 + 33, false],
    [2, "2.1 입력 및 편집", 27 * 60 + 8, false],
    [2, "2.2 워크시트", 36 * 60 + 11, false],
    [2, "2.3 셀 서식", 32 * 60 + 7, false],
    [2, "2.4 함수(1)", 55 * 60 + 17, false],
    [2, "2.5 함수(2)", 35 * 60 + 44, false],
    [2, "2.6 함수(3)", 66 * 60 + 17, false],
    [2, "2.6 함수(3) - XMATCH함수", 17 * 60 + 49, false],
    [2, "2.7 데이터 관리(1)", 34 * 60 + 7, false],
    [2, "2.8 데이터 관리(2)", 29 * 60 + 57, false],
    [2, "2.9 차트", 33 * 60 + 3, false],
    [2, "2.10 인쇄", 24 * 60 + 32, false],
    [2, "2.11 매크로&VBA", 39 * 60 + 21, false],
    [3, "3.1 데이터베이스", 32 * 60 + 9, false],
    [3, "3.2 테이블(1)", 59 * 60 + 5, false],
    [3, "3.3 테이블(2)", 29 * 60 + 28, false],
    [3, "3.4 쿼리(1)", 51 * 60 + 3, false],
    [3, "3.5 쿼리(2)", 43 * 60 + 35, false],
    [3, "3.6 폼(1)", 43 * 60 + 9, false],
    [3, "3.7 폼(2)", 35 * 60 + 30, false],
    [3, "3.8 보고서(1)", 38 * 60 + 54, false],
    [3, "3.9 보고서(2)", 35 * 60 + 59, false],
    [3, "3.10 매크로 및 프로그래밍(VBA)", 34 * 60 + 43, false],
    [4, "1.1 기출문제 1회(1과목)", 95 * 60 + 16, true],
    [4, "1.2 기출문제 1회(2과목)", 105 * 60 + 54, true],
    [4, "1.3 기출문제 1회(3과목)", 84 * 60 + 20, true],
    [4, "2.1 기출문제 2회(1과목)", 82 * 60 + 18, true],
    [4, "2.2 기출문제 2회(2과목)", 122 * 60 + 7, true],
    [4, "2.3 기출문제 2회(3과목)", 77 * 60 + 59, true],
    [4, "3.1 기출문제 3회(1과목)", 75 * 60 + 14, true],
    [4, "3.2 기출문제 3회(2과목)", 105 * 60 + 26, true],
    [4, "3.3 기출문제 3회(3과목)", 75 * 60 + 29, true],
    [4, "4.1 기출문제 4회(1과목)", 75 * 60 + 17, true],
    [4, "4.2 기출문제 4회(2과목)", 86 * 60 + 32, true],
    [4, "4.3 기출문제 4회(3과목)", 54 * 60 + 31, true],
    [4, "5.1 기출문제 5회(1과목)", 51 * 60 + 44, true],
    [4, "5.2 기출문제 5회(2과목)", 66 * 60 + 23, true],
    [4, "5.3 기출문제 5회(3과목)", 55 * 60 + 25, true],
    [4, "6.1 기출문제 6회(1과목)", 57 * 60 + 28, true],
    [4, "6.2 기출문제 6회(2과목)", 77 * 60 + 19, true],
    [4, "6.3 기출문제 6회(3과목)", 46 * 60 + 35, true]
  ];

  const SUBJ_TAG = {
    0: "OT",
    1: "1과목",
    2: "2과목",
    3: "3과목",
    4: "기출"
  };

  let currentFilter = "all";
  let lastHandledSessionId = "";
  let activeBlockLectureIds = [];

  function buildPlaylistLectures() {
    return PLAYLIST_53.map((row, idx) => ({
      id: `ch53_${idx + 1}`,
      num: idx + 1,
      subject: row[0],
      title: row[1],
      durationSec: row[2],
      isPast: row[3],
      status: "todo" // "todo" | "done" | "star"
    }));
  }

  function ensureComhwalStore() {
    const bridge = window.FocusAppBridge;
    if (!bridge) return null;
    const store = bridge.getStore();

    if (!store.comhwal || store.comhwal.playlistVersion !== PLAYLIST_VERSION) {
      const prevScores = (store.comhwal && Array.isArray(store.comhwal.cbtScores)) ? store.comhwal.cbtScores : [];
      store.comhwal = {
        playlistVersion: PLAYLIST_VERSION,
        examDate1: EXAM_DATE_1,
        examDate2: EXAM_DATE_2,
        speed: 1.5,
        consecutiveVideoCount: 0,
        lectures: buildPlaylistLectures(),
        cbtScores: prevScores
      };
      bridge.saveStore();
    }
    return store.comhwal;
  }

  function calcDDayDiff(examDateStr) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const parts = (examDateStr || EXAM_DATE_1).split("-");
    const target = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  }

  function fmtMinLabel(sec) {
    const m = Math.max(1, Math.round(sec / 60));
    if (m < 60) return `${m}분`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r > 0 ? `${h}시간 ${r}분` : `${h}시간`;
  }

  function fmtDurClock(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  /**
   * Plan A Smart Block Bundler:
   * Bundles upcoming uncompleted concept lectures (up to ~48 mins at selected speed)
   * or switches to 20m CBT + 20m excerpt mode for past exams.
   */
  function computeNextBlock(ch) {
    const speed = Number(ch.speed) || 1.5;
    const todoConcepts = ch.lectures.filter((l) => !l.isPast && l.status === "todo");
    const todoPast = ch.lectures.filter((l) => l.isPast && l.status === "todo");

    if (todoConcepts.length > 0) {
      const picked = [];
      let sumAdjSec = 0;
      for (let i = 0; i < todoConcepts.length; i++) {
        const lec = todoConcepts[i];
        const adj = Math.round(lec.durationSec / speed);
        if (picked.length === 0) {
          picked.push(lec);
          sumAdjSec += adj;
          // If a single lecture is already >= 30 mins at current speed, take it alone
          if (sumAdjSec >= 30 * 60) break;
        } else if (sumAdjSec + adj <= 48 * 60 && picked.length < 3) {
          picked.push(lec);
          sumAdjSec += adj;
        } else {
          break;
        }
      }
      const focusMin = Math.max(10, Math.round(sumAdjSec / 60));
      const breakMin = focusMin >= 35 ? 8 : 5;
      return {
        kind: "CONCEPT",
        lectures: picked,
        focusSec: focusMin * 60,
        breakSec: breakMin * 60,
        focusMin,
        breakMin
      };
    }

    if (todoPast.length > 0) {
      return {
        kind: "PAST_EXCERPT",
        lectures: [todoPast[0]],
        focusSec: 20 * 60,
        breakSec: 7 * 60,
        focusMin: 20,
        breakMin: 7
      };
    }

    return {
      kind: "REVIEW",
      lectures: [],
      focusSec: 25 * 60,
      breakSec: 5 * 60,
      focusMin: 25,
      breakMin: 5
    };
  }

  function renderComhwalView() {
    const bridge = window.FocusAppBridge;
    if (!bridge) return;
    const ch = ensureComhwalStore();
    if (!ch) return;

    const speed = Number(ch.speed) || 1.5;

    // 1. Dual D-Day (12/16 & 12/19) & Speed Buttons
    const d1 = calcDDayDiff(ch.examDate1);
    const d2 = calcDDayDiff(ch.examDate2);
    document.getElementById("chDDay1Badge").textContent = d1 > 0 ? `1차 D-${d1}` : d1 === 0 ? "1차 D-DAY" : "1차 완료";
    document.getElementById("chDDay2Badge").textContent = d2 > 0 ? `2차 D-${d2}` : d2 === 0 ? "2차 D-DAY" : "2차 완료";

    document.querySelectorAll("[data-ch-speed]").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.getAttribute("data-ch-speed")) === speed);
    });

    // 2. Plan A Progress & Pacing (12/7~12/10 Concept Finish -> 12/11~12/14 CBT -> 12/15 Final)
    const concepts = ch.lectures.filter((l) => !l.isPast);
    const pasts = ch.lectures.filter((l) => l.isPast);
    const cDone = concepts.filter((l) => l.status !== "todo").length;
    const pDone = pasts.filter((l) => l.status !== "todo").length;
    const starCount = ch.lectures.filter((l) => l.status === "star").length;

    const remainConceptSec = concepts
      .filter((l) => l.status === "todo")
      .reduce((acc, l) => acc + Math.round(l.durationSec / speed), 0);

    const totalDone = cDone + pDone;
    const pct = Math.round((totalDone / ch.lectures.length) * 100);

    document.getElementById("chProgressText").textContent = `개념 ${cDone}/${concepts.length}강 · 기출 ${pDone}/${pasts.length}강 (${pct}%)`;
    document.getElementById("chStarCountText").textContent = `★ 약점 ${starCount}강`;
    document.getElementById("chProgressBar").style.width = `${pct}%`;

    const daysToConceptDeadline = Math.max(1, calcDDayDiff("2026-12-10") + 1); // Dec 7..10 = 4 days
    const quotaBox = document.getElementById("chDailyQuotaBox");
    if (cDone < concepts.length) {
      const perDaySec = Math.ceil(remainConceptSec / daysToConceptDeadline);
      const remainCnt = concepts.length - cDone;
      const perDayCnt = Math.ceil(remainCnt / daysToConceptDeadline);
      quotaBox.innerHTML =
        `<strong>플랜 A (12/10까지 개념 완주)</strong>: 남은 ${remainCnt}강 (${speed}x <strong>${fmtMinLabel(remainConceptSec)}</strong>) → 오늘 목표 <strong>${perDayCnt}강 · 약 ${fmtMinLabel(perDaySec)}</strong>`;
    } else if (pDone < pasts.length) {
      quotaBox.innerHTML =
        `🎉 <strong>개념 35강 완주 완료!</strong> 이제 CBT 먼저 20분 풀고 틀린 문제 해설만 발췌 체크하세요 (남은 기출 ${pasts.length - pDone}강).`;
    } else {
      quotaBox.innerHTML =
        `🔥 <strong>전 강좌 완주 완료!</strong> 1차(12/16) · 2차(12/19) 대비 <strong>★ 약점 ${starCount}강</strong>만 집중 회독하세요.`;
    }

    // 3. Smart Block Pacemaker Preview
    const block = computeNextBlock(ch);
    const nextTitle = document.getElementById("chNextBlockTitle");
    const nextMeta = document.getElementById("chNextBlockMeta");
    const btnTitle = document.getElementById("btnChVideoTitle");
    const btnSub = document.getElementById("btnChVideoSub");

    if (block.kind === "CONCEPT") {
      const titles = block.lectures.map((l) => l.title).join(" + ");
      nextTitle.textContent = titles;
      nextMeta.textContent = `${speed}x 기준 ${block.focusMin}분 집중 + ${block.breakMin}분 휴식 (자동 맞춤)`;
      btnTitle.textContent = `🎬 ${block.focusMin}분 블록 시작`;
      btnSub.textContent = `${block.lectures.length}강 완주 후 ${block.breakMin}분 휴식`;
    } else if (block.kind === "PAST_EXCERPT") {
      nextTitle.textContent = `${block.lectures[0].title} (오답 발췌 시청)`;
      nextMeta.textContent = `전체 1~2시간 정주행 금지! 먼저 20분 CBT 풀고 틀린 번호만 골라 보세요.`;
      btnTitle.textContent = `🎬 20분 오답 발췌`;
      btnSub.textContent = `발췌 시청 후 ${block.breakMin}분 휴식`;
    } else {
      nextTitle.textContent = "★ 약점 강의 및 기출 최종 압축";
      nextMeta.textContent = "25분 약점 복습 + 5분 휴식";
      btnTitle.textContent = "🎬 25분 약점 복습";
      btnSub.textContent = "완료 후 5분 휴식";
    }

    const streak = ch.consecutiveVideoCount || 0;
    document.getElementById("chStreakBadge").textContent = `연속 영상 ${streak}강`;
    document.getElementById("chCbtNudge").classList.toggle("hidden", streak < 2);

    // 4. Lecture List
    document.querySelectorAll("[data-ch-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-ch-filter") === currentFilter);
    });

    const filtered = ch.lectures.filter((l) => {
      if (currentFilter === "all") return true;
      if (currentFilter === "star") return l.status === "star";
      if (currentFilter === "past") return l.isPast;
      return !l.isPast && String(l.subject) === currentFilter;
    });
    document.getElementById("chFilteredCount").textContent = `${filtered.length}강`;

    const listEl = document.getElementById("chLectureList");
    listEl.innerHTML = "";
    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="empty-box">해당 조건의 강의가 없습니다.</div>`;
    } else {
      filtered.forEach((lec) => {
        const adjMin = Math.max(1, Math.round(lec.durationSec / speed / 60));
        const row = document.createElement("div");
        row.className = `ch-lec-item ${lec.status === "done" ? "done" : lec.status === "star" ? "star" : ""}`;
        row.innerHTML = `
          <div class="ch-lec-left">
            <span class="ch-subj-tag">${SUBJ_TAG[lec.subject] || "강의"}</span>
            <div class="task-info">
              <div class="ch-lec-title">${bridge.escapeHtml(lec.title)}</div>
              <div class="ch-lec-dur">${fmtDurClock(lec.durationSec)} → ${speed}x ${adjMin}분</div>
            </div>
          </div>
          <div class="ch-lec-btns">
            <button type="button" class="ch-btn-state ${lec.status === "done" ? "is-done" : ""}" data-act="done">완강</button>
            <button type="button" class="ch-btn-state ${lec.status === "star" ? "is-star" : ""}" data-act="star">★약점</button>
          </div>
        `;
        row.querySelector('[data-act="done"]').addEventListener("click", () => {
          lec.status = lec.status === "done" ? "todo" : "done";
          bridge.haptic("tick");
          bridge.saveStore();
          renderComhwalView();
        });
        row.querySelector('[data-act="star"]').addEventListener("click", () => {
          const wasStar = lec.status === "star";
          lec.status = wasStar ? "todo" : "star";
          bridge.haptic("tick");
          if (!wasStar) {
            registerLectureToReviewQueue(lec);
            bridge.showToast(`[${lec.title}] ★ 약점 복습 큐(D+1)에 등록되었습니다`);
          }
          bridge.saveStore();
          bridge.renderAllViews();
        });
        listEl.appendChild(row);
      });
    }

    // 5. CBT Scores & Cutoff Summary
    const sumEl = document.getElementById("chCbtSummary");
    const cbtList = document.getElementById("chCbtList");
    cbtList.innerHTML = "";

    if (ch.cbtScores.length === 0) {
      sumEl.textContent = "아직 기록된 CBT 회차가 없습니다. 노트북으로 1회 풀고 점수를 남겨 과락 위험을 체크하세요.";
    } else {
      const latest = ch.cbtScores[ch.cbtScores.length - 1];
      const avg = Math.round((latest.s1 + latest.s2 + latest.s3) / 3);
      const minScore = Math.min(latest.s1, latest.s2, latest.s3);
      const minSubj = latest.s1 === minScore ? "1과목(컴일)" : latest.s2 === minScore ? "2과목(엑셀)" : "3과목(DB)";
      const pass = avg >= 60 && minScore >= 40;
      sumEl.innerHTML = pass
        ? `최근 <strong>${bridge.escapeHtml(latest.label)}</strong>: 평균 <strong>${avg}점</strong> (합격 안정권! 최저: ${minSubj} ${minScore}점)`
        : `최근 <strong>${bridge.escapeHtml(latest.label)}</strong>: 평균 <strong>${avg}점</strong> · ⚠️ <strong>${minSubj} (${minScore}점)</strong> 보완 필요`;

      ch.cbtScores.slice(-6).reverse().forEach((rec) => {
        const rAvg = Math.round((rec.s1 + rec.s2 + rec.s3) / 3);
        const rMin = Math.min(rec.s1, rec.s2, rec.s3);
        const rPass = rAvg >= 60 && rMin >= 40;
        const item = document.createElement("div");
        item.className = "ch-lec-item";
        item.innerHTML = `
          <div class="ch-lec-left">
            <span class="ch-subj-tag">${rPass ? "합격" : rMin < 40 ? "과락" : "미달"}</span>
            <span class="ch-lec-title">${bridge.escapeHtml(rec.label)} · 1:${rec.s1} / 2:${rec.s2} / 3:${rec.s3} (평균 ${rAvg})</span>
          </div>
        `;
        cbtList.appendChild(item);
      });
    }
  }

  function registerLectureToReviewQueue(lec) {
    const bridge = window.FocusAppBridge;
    if (!bridge) return;
    const store = bridge.getStore();
    const tomorrowKey = bridge.getTodayDateKey(1);
    const exists = store.reviews.find((r) => r.id === `rev_${lec.id}`);
    if (exists) {
      exists.mastered = false;
      exists.urgent = true;
      exists.dueDateKey = tomorrowKey;
      return;
    }
    store.reviews.push({
      id: `rev_${lec.id}`,
      subjectId: `ch_subj_${lec.subject}`,
      subjectName: SUBJ_TAG[lec.subject] || "컴활",
      topic: `${lec.title} (★ 약점)`,
      passStage: "1-2",
      lastBlurt: "패드 교재에 ★ 표시한 강의입니다. 이동 중 핵심 비교/함수만 30초 훑어보세요.",
      stepIndex: 0,
      intervalDays: 1,
      dueDateKey: tomorrowKey,
      urgent: true,
      mastered: false,
      completedCount: 0,
      updatedAt: Date.now()
    });
  }

  function openQuickVideoCheckSheet() {
    const bridge = window.FocusAppBridge;
    const ch = ensureComhwalStore();
    if (!bridge || !ch) return;

    const container = document.getElementById("chQuickCheckList");
    container.innerHTML = "";

    let targets = activeBlockLectureIds
      .map((id) => ch.lectures.find((l) => l.id === id))
      .filter((l) => l && l.status === "todo");
    if (targets.length === 0) {
      targets = ch.lectures.filter((l) => l.status === "todo").slice(0, 3);
    }

    if (targets.length === 0) {
      container.innerHTML = `<div class="empty-box">모든 53강이 이미 완강 체크되었습니다!</div>`;
    } else {
      targets.forEach((lec) => {
        const row = document.createElement("label");
        row.className = "task-item";
        row.innerHTML = `
          <div class="task-left">
            <input type="checkbox" class="task-check ch-quick-chk" value="${lec.id}" checked />
            <div class="task-info">
              <div class="task-title">${bridge.escapeHtml(lec.title)}</div>
              <div class="task-meta">${SUBJ_TAG[lec.subject]} · ${fmtDurClock(lec.durationSec)}</div>
            </div>
          </div>
        `;
        container.appendChild(row);
      });
    }
    bridge.openSheet("sheetChVideoCheck");
  }

  function applyQuickVideoCheck(markAsStar, goCbtAfter) {
    const bridge = window.FocusAppBridge;
    const ch = ensureComhwalStore();
    if (!bridge || !ch) return;

    const checkedIds = Array.from(document.querySelectorAll(".ch-quick-chk:checked")).map((el) => el.value);
    checkedIds.forEach((id) => {
      const lec = ch.lectures.find((l) => l.id === id);
      if (lec) {
        lec.status = markAsStar ? "star" : "done";
        if (markAsStar) registerLectureToReviewQueue(lec);
      }
    });

    const breakSec = (computeNextBlock(ch).breakMin || 5) * 60;
    ch.consecutiveVideoCount = (ch.consecutiveVideoCount || 0) + Math.max(1, checkedIds.length);
    activeBlockLectureIds = [];
    bridge.saveStore();
    bridge.closeAllSheets();
    bridge.renderAllViews();

    if (goCbtAfter) {
      ch.consecutiveVideoCount = 0;
      bridge.saveStore();
      startComhwalCbtTimer();
    } else {
      bridge.haptic("success");
      bridge.showToast(
        markAsStar
          ? `${checkedIds.length}강 ★ 약점 등록 · ${Math.round(breakSec / 60)}분 휴식 시작`
          : `${checkedIds.length}강 완강 체크 완료! ${Math.round(breakSec / 60)}분 휴식`
      );
      bridge.finishToBreak(breakSec);
    }
  }

  function startComhwalVideoTimer() {
    const bridge = window.FocusAppBridge;
    const ch = ensureComhwalStore();
    if (!bridge || !ch) return;
    const block = computeNextBlock(ch);
    activeBlockLectureIds = block.lectures.map((l) => l.id);
    const topicSummary = block.lectures.length > 0
      ? block.lectures.map((l) => l.title).join(" + ")
      : "★ 약점 강의 최종 압축";

    bridge.startCustomSession({
      timerMode: "POMODORO",
      studyMode: "CH_VIDEO",
      durationSeconds: block.focusSec,
      breakSeconds: block.breakSec,
      soundPreset: "none",
      subject: { id: "ch_video", name: `컴활 ${ch.speed}x 블록`, passStage: "1-2" },
      topic: topicSummary
    });
  }

  function startComhwalCbtTimer() {
    const bridge = window.FocusAppBridge;
    const ch = ensureComhwalStore();
    if (!bridge || !ch) return;
    ch.consecutiveVideoCount = 0;
    bridge.saveStore();
    bridge.startCustomSession({
      timerMode: "POMODORO",
      studyMode: "CH_CBT",
      durationSeconds: 20 * 60,
      breakSeconds: 7 * 60,
      subject: { id: "ch_cbt", name: "컴활 CBT 타임어택", passStage: "3-5" },
      topic: "노트북 comcbt.com 실전 풀이 (오답만 해설 발췌)"
    });
  }

  window.__renderComhwalView = renderComhwalView;

  window.__onComhwalSessionEnded = function (state) {
    if (!state || lastHandledSessionId === state.sessionId) return;
    lastHandledSessionId = state.sessionId;
    const bridge = window.FocusAppBridge;
    if (!bridge) return;

    if (state.studyMode === "CH_VIDEO") {
      openQuickVideoCheckSheet();
    } else if (state.studyMode === "CH_CBT") {
      document.getElementById("inputChCbtLabel").value = `CBT 모의 (${bridge.getTodayDateKey(0)})`;
      bridge.openSheet("sheetChCbtScore");
    }
  };

  function bindComhwalEvents() {
    const bridge = window.FocusAppBridge;
    if (!bridge) return;

    document.querySelectorAll("[data-ch-speed]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ch = ensureComhwalStore();
        ch.speed = Number(btn.getAttribute("data-ch-speed")) || 1.5;
        bridge.haptic("tick");
        bridge.saveStore();
        renderComhwalView();
      });
    });

    document.getElementById("btnChStartVideo").addEventListener("click", startComhwalVideoTimer);
    document.getElementById("btnChStartCbt").addEventListener("click", startComhwalCbtTimer);
    document.getElementById("btnChNudgeCbt").addEventListener("click", startComhwalCbtTimer);

    document.querySelectorAll("[data-ch-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentFilter = btn.getAttribute("data-ch-filter");
        bridge.haptic("tick");
        renderComhwalView();
      });
    });

    document.getElementById("btnChResetPlaylist").addEventListener("click", () => {
      const ch = ensureComhwalStore();
      ch.lectures = buildPlaylistLectures();
      ch.consecutiveVideoCount = 0;
      bridge.haptic("medium");
      bridge.saveStore();
      renderComhwalView();
      bridge.showToast("53강 재생목록 체크리스트가 초기화되었습니다");
    });

    document.getElementById("btnChCheckOk").addEventListener("click", () => applyQuickVideoCheck(false, false));
    document.getElementById("btnChCheckStar").addEventListener("click", () => applyQuickVideoCheck(true, false));
    document.getElementById("btnChCheckGoCbt").addEventListener("click", () => applyQuickVideoCheck(false, true));

    document.getElementById("btnChAddCbtScore").addEventListener("click", () => {
      document.getElementById("inputChCbtLabel").value = `CBT 기출 (${bridge.getTodayDateKey(0)})`;
      bridge.openSheet("sheetChCbtScore");
    });

    document.getElementById("btnChSaveCbtScore").addEventListener("click", () => {
      const ch = ensureComhwalStore();
      const label = document.getElementById("inputChCbtLabel").value.trim() || "CBT 회차";
      const s1 = Math.max(0, Math.min(100, Number(document.getElementById("inputChScore1").value) || 0));
      const s2 = Math.max(0, Math.min(100, Number(document.getElementById("inputChScore2").value) || 0));
      const s3 = Math.max(0, Math.min(100, Number(document.getElementById("inputChScore3").value) || 0));

      ch.cbtScores.push({ id: "cbt_" + Date.now(), label, s1, s2, s3, dateKey: bridge.getTodayDateKey(0) });
      bridge.saveStore();
      bridge.closeAllSheets();
      renderComhwalView();

      const avg = Math.round((s1 + s2 + s3) / 3);
      const minS = Math.min(s1, s2, s3);
      bridge.haptic("success");
      bridge.showToast(
        avg >= 60 && minS >= 40
          ? `평균 ${avg}점 합격권! 수고하셨습니다`
          : `평균 ${avg}점 (최저 ${minS}점) · 약한 과목 영상을 다시 확인해 보세요`,
        3400
      );
      bridge.resetTimerToIdle();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      bindComhwalEvents();
      renderComhwalView();
    });
  } else {
    bindComhwalEvents();
    renderComhwalView();
  }
})();
