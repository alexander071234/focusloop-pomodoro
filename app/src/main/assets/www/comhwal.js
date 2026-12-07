/* =========================================================================
   FocusLoop — Comhwal Written Exam Dedicated Module (OTA v1.0.1)
   - Tailored for Laptop (All-Video + CBT) + Pad (3-Color Marking) + Phone (Habit/Pace)
   ========================================================================= */
(function () {
  "use strict";

  const SUBJ_NAMES = {
    1: "1과목 컴일",
    2: "2과목 엑셀",
    3: "3과목 DB"
  };

  let currentFilter = "all";
  let lastHandledSessionId = "";

  function ensureComhwalStore() {
    const bridge = window.FocusAppBridge;
    if (!bridge) return null;
    const store = bridge.getStore();
    if (!store.comhwal) {
      store.comhwal = {
        examDate: "2026-12-16",
        consecutiveVideoCount: 0,
        lectures: buildDefaultLectures(10, 12, 10),
        cbtScores: []
      };
      bridge.saveStore();
    }
    if (!Array.isArray(store.comhwal.lectures)) {
      store.comhwal.lectures = buildDefaultLectures(10, 12, 10);
    }
    if (!Array.isArray(store.comhwal.cbtScores)) {
      store.comhwal.cbtScores = [];
    }
    return store.comhwal;
  }

  function buildDefaultLectures(c1, c2, c3) {
    const list = [];
    const counts = { 1: c1, 2: c2, 3: c3 };
    let globalIdx = 1;
    [1, 2, 3].forEach((subj) => {
      const cnt = Math.max(1, Math.min(50, Number(counts[subj]) || 10));
      for (let i = 1; i <= cnt; i++) {
        list.push({
          id: `ch_${subj}_${i}_${Date.now()}_${globalIdx}`,
          subject: subj,
          num: i,
          title: `${SUBJ_NAMES[subj]} ${i}강`,
          status: "todo" // "todo" | "done" | "star"
        });
        globalIdx++;
      }
    });
    return list;
  }

  function calcDDayDiff(examDateStr) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const parts = (examDateStr || "2026-12-16").split("-");
    const target = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  }

  function formatKoreanWeekday(dateStr) {
    const parts = (dateStr || "2026-12-16").split("-");
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    const days = ["일", "월", "화", "수", "목", "금", "토"];
    return `${dateStr} (${days[d.getDay()] || ""})`;
  }

  function renderComhwalView() {
    const bridge = window.FocusAppBridge;
    if (!bridge) return;
    const ch = ensureComhwalStore();
    if (!ch) return;

    // 1. D-Day & Date Controls
    const diff = calcDDayDiff(ch.examDate);
    document.getElementById("chDDayBadge").textContent =
      diff > 0 ? `D-${diff}` : diff === 0 ? "D-DAY" : `D+${Math.abs(diff)}`;
    document.getElementById("chExamDateLabel").textContent = `${formatKoreanWeekday(ch.examDate)} 시험`;
    document.getElementById("chExamDateInput").value = ch.examDate;
    document.getElementById("btnChDate16").classList.toggle("active", ch.examDate === "2026-12-16");
    document.getElementById("btnChDate19").classList.toggle("active", ch.examDate === "2026-12-19");

    // 2. Lecture Progress & Daily Quota (target finishing lectures 3 days before exam for CBT)
    const total = ch.lectures.length;
    const doneOrStar = ch.lectures.filter((l) => l.status !== "todo").length;
    const starCount = ch.lectures.filter((l) => l.status === "star").length;
    const remain = Math.max(0, total - doneOrStar);
    const pct = total > 0 ? Math.round((doneOrStar / total) * 100) : 0;

    document.getElementById("chProgressText").textContent = `전 강좌 완강: ${doneOrStar} / ${total}강 (${pct}%)`;
    document.getElementById("chStarCountText").textContent = `★ 약점 ${starCount}강`;
    document.getElementById("chProgressBar").style.width = `${pct}%`;

    const cbtBufferDays = Math.max(1, diff - 3);
    const dailyQuota = remain === 0 ? 0 : Math.ceil(remain / cbtBufferDays);
    const quotaBox = document.getElementById("chDailyQuotaBox");
    if (remain === 0) {
      quotaBox.innerHTML = `🎉 <strong>전 강좌 완강 완료!</strong> 이제 노트북 CBT 기출 회독 &amp; <strong>★ 약점 ${starCount}강</strong>만 집중하세요.`;
    } else {
      quotaBox.innerHTML = `시험 3일 전 완강 기준 오늘 목표: <strong>${dailyQuota}강</strong> (남은 ${remain}강) · 2~3강마다 CBT 15분 병행`;
    }

    // 3. Pacemaker & CBT Nudge
    const streak = ch.consecutiveVideoCount || 0;
    document.getElementById("chStreakBadge").textContent = `연속 영상 ${streak}강`;
    document.getElementById("chCbtNudge").classList.toggle("hidden", streak < 2);

    // 4. Filtered Lecture List
    document.querySelectorAll("[data-ch-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-ch-filter") === currentFilter);
    });

    const filtered = ch.lectures.filter((l) => {
      if (currentFilter === "all") return true;
      if (currentFilter === "star") return l.status === "star";
      return String(l.subject) === currentFilter;
    });
    document.getElementById("chFilteredCount").textContent = `${filtered.length}강`;

    const listEl = document.getElementById("chLectureList");
    listEl.innerHTML = "";
    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="empty-box">해당 조건의 강의가 없습니다.</div>`;
    } else {
      filtered.forEach((lec) => {
        const row = document.createElement("div");
        row.className = `ch-lec-item ${lec.status === "done" ? "done" : lec.status === "star" ? "star" : ""}`;
        row.innerHTML = `
          <div class="ch-lec-left">
            <span class="ch-subj-tag">${SUBJ_NAMES[lec.subject]}</span>
            <span class="ch-lec-title">${bridge.escapeHtml(lec.title)}</span>
          </div>
          <div class="ch-lec-btns">
            <button type="button" class="ch-btn-state ${lec.status === "done" ? "is-done" : ""}" data-act="done">완강</button>
            <button type="button" class="ch-btn-state ${lec.status === "star" ? "is-star" : ""}" data-act="star">★ 약점</button>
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
    const todayKey = bridge.getTodayDateKey(1); // D+1 compressed review
    const exists = store.reviews.find((r) => r.id === `rev_${lec.id}`);
    if (exists) {
      exists.mastered = false;
      exists.urgent = true;
      exists.dueDateKey = todayKey;
      return;
    }
    store.reviews.push({
      id: `rev_${lec.id}`,
      subjectId: `ch_subj_${lec.subject}`,
      subjectName: SUBJ_NAMES[lec.subject],
      topic: `${lec.title} (★ 약점)`,
      passStage: "1-2",
      lastBlurt: `패드 교재에 ★ 표시한 강의입니다. 이동 중 핵심 문장만 30초 훑어보세요.`,
      stepIndex: 0,
      intervalDays: 1,
      dueDateKey: todayKey,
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
    const upcoming = ch.lectures.filter((l) => l.status === "todo").slice(0, 4);

    if (upcoming.length === 0) {
      container.innerHTML = `<div class="empty-box">모든 강의가 이미 완강 체크되었습니다!</div>`;
    } else {
      upcoming.forEach((lec, idx) => {
        const row = document.createElement("label");
        row.className = "task-item";
        row.innerHTML = `
          <div class="task-left">
            <input type="checkbox" class="task-check ch-quick-chk" value="${lec.id}" ${idx < 2 ? "checked" : ""} />
            <div class="task-info">
              <div class="task-title">${bridge.escapeHtml(lec.title)}</div>
              <div class="task-meta">${SUBJ_NAMES[lec.subject]}</div>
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

    ch.consecutiveVideoCount = (ch.consecutiveVideoCount || 0) + Math.max(1, checkedIds.length);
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
          ? `${checkedIds.length}강 ★ 약점 등록 완료 · 5분 휴식을 시작합니다`
          : `${checkedIds.length}강 완강 체크 완료! 5분 휴식`
      );
      bridge.finishToBreak(5 * 60);
    }
  }

  function startComhwalVideoTimer() {
    const bridge = window.FocusAppBridge;
    const ch = ensureComhwalStore();
    if (!bridge || !ch) return;
    const nextLec = ch.lectures.find((l) => l.status === "todo");
    bridge.startCustomSession({
      timerMode: "POMODORO",
      studyMode: "CH_VIDEO",
      durationSeconds: 45 * 60,
      breakSeconds: 5 * 60,
      soundPreset: "none", // Keep laptop video audio clear
      subject: { id: "ch_video", name: "컴활 인강 완주", passStage: "1-2" },
      topic: nextLec ? `다음 대상: ${nextLec.title} ~` : "전 강좌 복습 및 약점 보완"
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
      durationSeconds: 15 * 60,
      breakSeconds: 5 * 60,
      subject: { id: "ch_cbt", name: "컴활 CBT 타임어택", passStage: "3-5" },
      topic: "노트북 comcbt.com 기출 풀이 (이해 착각 점검)"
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

    const setExamDate = (dateStr) => {
      const ch = ensureComhwalStore();
      ch.examDate = dateStr;
      bridge.haptic("tick");
      bridge.saveStore();
      renderComhwalView();
    };

    document.getElementById("btnChDate16").addEventListener("click", () => setExamDate("2026-12-16"));
    document.getElementById("btnChDate19").addEventListener("click", () => setExamDate("2026-12-19"));
    document.getElementById("chExamDateInput").addEventListener("change", (e) => {
      if (e.target.value) setExamDate(e.target.value);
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

    document.getElementById("btnChSetupModal").addEventListener("click", () => bridge.openSheet("sheetChSetup"));
    document.getElementById("btnChRebuildList").addEventListener("click", () => {
      const ch = ensureComhwalStore();
      const c1 = document.getElementById("inputChCnt1").value;
      const c2 = document.getElementById("inputChCnt2").value;
      const c3 = document.getElementById("inputChCnt3").value;
      ch.lectures = buildDefaultLectures(c1, c2, c3);
      bridge.haptic("medium");
      bridge.saveStore();
      bridge.closeAllSheets();
      renderComhwalView();
      bridge.showToast(`총 ${ch.lectures.length}강 체크리스트가 새로 생성되었습니다`);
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
