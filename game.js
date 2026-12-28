/* TonkaToyXL — The Lag Lab: 60fps Cozy Cabin signal perception engine.
 * Injects real pipeline delay + Digital Foundry style frame-pacing hitches.
 */
(function (global) {
  "use strict";

  const LagLab = (global.LagLab = global.LagLab || {});

  const STORAGE_KEY = "ttxl_lag_lab_v1";
  const SHOTS_PER_ROUND = 5;
  const TOTAL_ROUNDS = 5;
  const MAX_FRAME_SAMPLES = 180;

  const PROFILES = [
    {
      id: "local_clean",
      type: "LOCAL",
      label: "Local Hardware · 0 ms",
      shortLabel: "Local 0ms",
      inputDelayMs: 0,
      jitterMinMs: 0,
      jitterMaxMs: 0,
      stutterMode: "none",
      orbSpeedPxPerSec: 470,
      botErrorMs: 22
    },
    {
      id: "local_fast",
      type: "LOCAL",
      label: "Local Hardware · 0 ms (Fast Rail)",
      shortLabel: "Local Fast",
      inputDelayMs: 0,
      jitterMinMs: 0,
      jitterMaxMs: 0,
      stutterMode: "none",
      orbSpeedPxPerSec: 545,
      botErrorMs: 26
    },
    {
      id: "cloud_fiber",
      type: "CLOUD",
      label: "Wired Fiber Cloud · +12 ms",
      shortLabel: "Fiber +12ms",
      inputDelayMs: 12,
      jitterMinMs: 0,
      jitterMaxMs: 6,
      stutterMode: "mild",
      orbSpeedPxPerSec: 495,
      botErrorMs: 31
    },
    {
      id: "cloud_df_stutter",
      type: "CLOUD",
      label: "Xbox One Cloud Pacing · +33 ms + 50 ms Hitch",
      shortLabel: "DF Pacing +33ms",
      inputDelayMs: 33,
      jitterMinMs: 0,
      jitterMaxMs: 18,
      stutterMode: "df_pacing",
      orbSpeedPxPerSec: 515,
      botErrorMs: 49
    },
    {
      id: "cloud_framegen",
      type: "CLOUD",
      label: "Frame Gen / Hotel Wi-Fi · +68 ms + Jitter",
      shortLabel: "Wi-Fi +68ms",
      inputDelayMs: 68,
      jitterMinMs: -8,
      jitterMaxMs: 24,
      stutterMode: "jitter",
      orbSpeedPxPerSec: 490,
      botErrorMs: 64
    }
  ];

  const dom = {};
  let canvas = null;
  let ctx = null;
  let width = 960;
  let height = 410;
  let dpr = 1;
  let roundEndTimeout = null;

  const state = {
    mode: "blind", // "blind" | "bot"
    phase: "title", // "title" | "playing" | "guess" | "receipt" | "final"
    deck: [],
    roundIndex: 0,
    shotsFired: 0,
    totalScore: 0,
    botTotalScore: 0,
    streak: 0,
    bestScore: 0,
    bestCorrect: 0,
    hzMeasured: 60,
    avgFrameMs: 16.67,
    roundResults: [],
    currentRound: null,
    // Physics & visual state
    simTimeMs: 0,
    presentedSimTimeMs: 0,
    orbX: 160,
    orbDir: 1,
    lastRafMs: 0,
    lastPresentedMs: 0,
    hitchUntilMs: 0,
    frameCounter: 0,
    inputSendFlash: 0,
    gateFlash: 0,
    gateFlashColor: "#FFB24A",
    botMarkerX: null,
    botMarkerAlpha: 0,
    pendingInputs: [],
    particles: [],
    popups: [],
    snowflakes: []
  };

  function shuffleCopy(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  function loadBest() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        state.bestScore = Number(parsed.bestScore) || 0;
        state.bestCorrect = Number(parsed.bestCorrect) || 0;
      }
    } catch (_err) {
      // Ignore storage failures
    }
    updateBestBadge();
  }

  function saveBest() {
    try {
      global.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ bestScore: state.bestScore, bestCorrect: state.bestCorrect })
      );
    } catch (_err) {
      // Ignore storage failures
    }
  }

  function updateBestBadge() {
    if (!dom.bestBadge) return;
    if (state.bestScore > 0) {
      dom.bestBadge.textContent = "Personal Best: " + state.bestCorrect + "/5 · " + state.bestScore + " pts";
    } else {
      dom.bestBadge.textContent = "Personal Best: --";
    }
  }

  function initSnow() {
    state.snowflakes = [];
    for (let i = 0; i < 36; i++) {
      state.snowflakes.push({
        x: Math.random(),
        y: Math.random(),
        r: 1 + Math.random() * 1.8,
        speed: 0.015 + Math.random() * 0.03,
        drift: (Math.random() - 0.5) * 0.01
      });
    }
  }

  function resizeCanvas() {
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    width = Math.max(300, Math.floor(rect.width));
    height = Math.max(260, Math.floor(rect.height));
    dpr = Math.min(global.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function getRailBounds() {
    const pad = width < 520 ? 34 : 74;
    const left = pad;
    const right = width - pad;
    const center = width / 2;
    const railY = Math.round(height * 0.54);
    return { left: left, right: right, center: center, railY: railY, span: right - left };
  }

  function updateHud() {
    if (state.phase === "title") {
      dom.hudRound.textContent = "Ready";
    } else {
      dom.hudRound.textContent = Math.min(state.roundIndex + 1, TOTAL_ROUNDS) + " / " + TOTAL_ROUNDS;
    }

    if (state.mode === "bot") {
      dom.hudScoreLabel.textContent = "You vs Bot";
      dom.hudScore.textContent = state.totalScore + " / " + state.botTotalScore;
      dom.hudThirdLabel.textContent = "Shot";
      dom.hudThird.textContent = state.phase === "playing" ? state.shotsFired + " / " + SHOTS_PER_ROUND : "Ready";
    } else {
      dom.hudScoreLabel.textContent = "Score";
      dom.hudScore.textContent = String(state.totalScore);
      dom.hudThirdLabel.textContent = "Streak";
      dom.hudThird.textContent = String(state.streak);
    }

    dom.hudHz.textContent = Math.round(state.hzMeasured) + " Hz (" + state.avgFrameMs.toFixed(1) + "ms)";
    dom.snapBtn.disabled = state.phase !== "playing";

    dom.modeBlindBtn.classList.toggle("is-active", state.mode === "blind");
    dom.modeBotBtn.classList.toggle("is-active", state.mode === "bot");
  }

  function showOverlay(name) {
    dom.titleOverlay.classList.toggle("is-hidden", name !== "title");
    dom.roundOverlay.classList.toggle("is-hidden", name !== "guess" && name !== "receipt");
    dom.finalOverlay.classList.toggle("is-hidden", name !== "final");

    dom.guessPhase.hidden = name !== "guess";
    dom.receiptPhase.hidden = name !== "receipt";
  }

  function startSession(mode) {
    state.mode = mode === "bot" ? "bot" : "blind";
    state.deck = shuffleCopy(PROFILES);
    state.roundIndex = 0;
    state.totalScore = 0;
    state.botTotalScore = 0;
    state.streak = 0;
    state.roundResults = [];
    if (LagLab.wit) LagLab.wit.resetWitHistory();
    beginRound();
  }

  function beginRound() {
    clearTimeout(roundEndTimeout);
    roundEndTimeout = null;
    const profile = state.deck[state.roundIndex];
    const bounds = getRailBounds();
    const startLeft = state.roundIndex % 2 === 0;

    state.phase = "playing";
    state.shotsFired = 0;
    state.pendingInputs = [];
    state.particles = [];
    state.popups = [];
    state.hitchUntilMs = 0;
    state.frameCounter = 0;
    state.botMarkerX = null;
    state.botMarkerAlpha = 0;
    state.orbDir = startLeft ? 1 : -1;
    state.orbX = startLeft ? bounds.left + 20 : bounds.right - 20;
    state.simTimeMs = performance.now();
    state.presentedSimTimeMs = state.simTimeMs;
    state.lastPresentedMs = state.simTimeMs;

    state.currentRound = {
      roundNumber: state.roundIndex + 1,
      profile: profile,
      shots: [],
      frameTimesMs: [],
      measuredPipelinesMs: [],
      roundScore: 0,
      botRoundScore: 0,
      hits: 0,
      guessType: null,
      witLine: ""
    };

    dom.snapHint.textContent =
      state.mode === "bot"
        ? "Beat the Cabin Bot (scripted timing bench). Snap as the lantern crosses center."
        : "Signal hidden. Press Space, Enter, or tap anywhere on the rail when the lantern hits center.";

    showOverlay(null);
    updateHud();
  }

  function computeOrbStep(x, dir, dtSec, speed, bounds) {
    let nextX = x + dir * speed * dtSec;
    let nextDir = dir;
    if (nextX >= bounds.right) {
      nextX = bounds.right - (nextX - bounds.right);
      nextDir = -1;
    } else if (nextX <= bounds.left) {
      nextX = bounds.left + (bounds.left - nextX);
      nextDir = 1;
    }
    return { x: nextX, dir: nextDir };
  }

  function samplePipelineDelay(profile) {
    if (profile.inputDelayMs <= 0) return 0;
    const span = profile.jitterMaxMs - profile.jitterMinMs;
    const jitter = profile.jitterMinMs + Math.random() * span;
    return Math.max(4, Math.round(profile.inputDelayMs + jitter));
  }

  function fireSnapInput() {
    if (state.phase !== "playing") return;
    if (state.shotsFired >= SHOTS_PER_ROUND) return;

    const pressTime = performance.now();
    const profile = state.currentRound.profile;
    const delayMs = samplePipelineDelay(profile);

    state.shotsFired += 1;
    state.inputSendFlash = 1.0;
    if (LagLab.audio) LagLab.audio.playSnap();

    if (delayMs === 0) {
      resolveShot(pressTime, pressTime, 0);
    } else {
      state.pendingInputs.push({
        pressTime: pressTime,
        fireAt: pressTime + delayMs,
        injectedDelayMs: delayMs
      });
    }
    updateHud();
  }

  function spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 45 + Math.random() * 145;
      state.particles.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 20,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        color: color,
        r: 2 + Math.random() * 2.5
      });
    }
  }

  function resolveShot(pressTime, resolveTime, injectedDelayMs) {
    const bounds = getRailBounds();
    const profile = state.currentRound.profile;
    const distPx = state.orbX - bounds.center;
    const absDistPx = Math.abs(distPx);
    const errorMs = Math.round((absDistPx / profile.orbSpeedPxPerSec) * 1000);
    const signedTimingMs = Math.round((distPx * state.orbDir / profile.orbSpeedPxPerSec) * 1000);
    const actualLatencyMs = Math.max(0, Math.round(resolveTime - pressTime));

    let quality = "miss";
    let points = 0;
    let color = "#E86862";

    if (absDistPx <= 28) {
      quality = "perfect";
      points = 250 + Math.max(0, 60 - errorMs);
      state.streak += 1;
      state.currentRound.hits += 1;
      color = "#34D399";
    } else if (absDistPx <= 68) {
      quality = "good";
      points = 140 + Math.max(0, 40 - Math.floor(errorMs / 2));
      state.streak += 1;
      state.currentRound.hits += 1;
      color = "#FFB24A";
    } else {
      quality = "miss";
      points = 20;
      state.streak = 0;
      color = "#E86862";
    }

    state.totalScore += points;
    state.currentRound.roundScore += points;
    state.currentRound.measuredPipelinesMs.push(Math.max(injectedDelayMs, actualLatencyMs));

    if (state.mode === "bot") {
      const botErr = Math.max(6, profile.botErrorMs + (Math.random() - 0.5) * 18);
      const botPts = botErr <= 44 ? 235 : botErr <= 82 ? 155 : 40;
      state.botTotalScore += botPts;
      state.currentRound.botRoundScore += botPts;
      const botOffsetPx = (Math.random() < 0.5 ? -1 : 1) * (botErr / 1000) * profile.orbSpeedPxPerSec;
      state.botMarkerX = bounds.center + botOffsetPx;
      state.botMarkerAlpha = 1.0;
    }

    state.currentRound.shots.push({
      quality: quality,
      errorMs: errorMs,
      signedTimingMs: signedTimingMs,
      points: points,
      injectedDelayMs: injectedDelayMs,
      measuredDelayMs: actualLatencyMs
    });

    state.gateFlash = 1.0;
    state.gateFlashColor = color;
    spawnParticles(state.orbX, bounds.railY, color, quality === "perfect" ? 14 : 7);

    const tag =
      quality === "perfect"
        ? "PERFECT (" + (signedTimingMs >= 0 ? "+" : "") + signedTimingMs + "ms)"
        : quality === "good"
        ? "GOOD (" + (signedTimingMs >= 0 ? "+" : "") + signedTimingMs + "ms)"
        : "MISS (" + (signedTimingMs >= 0 ? "+" : "") + signedTimingMs + "ms)";

    state.popups.push({
      text: tag,
      x: bounds.center,
      y: bounds.railY - 46,
      life: 0.85,
      color: color
    });

    if (LagLab.audio) LagLab.audio.playHit(quality);
    updateHud();

    if (state.currentRound.shots.length >= SHOTS_PER_ROUND) {
      roundEndTimeout = setTimeout(function () {
        roundEndTimeout = null;
        if (state.phase === "playing") enterGuessPhase();
      }, 280);
    }
  }

  function median(nums) {
    if (!nums.length) return 0;
    const sorted = nums.slice().sort(function (a, b) {
      return a - b;
    });
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
      ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
      : Math.round(sorted[mid]);
  }

  function enterGuessPhase() {
    state.phase = "guess";
    const rr = state.currentRound;
    const errs = rr.shots.map(function (s) {
      return s.errorMs;
    });
    dom.guessRoundChip.textContent = "Round " + rr.roundNumber + " / " + TOTAL_ROUNDS + " Complete";
    dom.guessStatsChip.textContent = "Hits: " + rr.hits + "/" + SHOTS_PER_ROUND + " · Median: " + median(errs) + " ms";
    showOverlay("guess");
    updateHud();
  }

  function drawScope(canvasEl, frameTimes) {
    if (!canvasEl) return;
    const sctx = canvasEl.getContext("2d");
    const w = canvasEl.width;
    const h = canvasEl.height;
    sctx.clearRect(0, 0, w, h);

    sctx.fillStyle = "#0B0A09";
    sctx.fillRect(0, 0, w, h);

    const maxMs = 64;
    const y16 = h - (16.7 / maxMs) * (h - 10) - 5;
    const y33 = h - (33.3 / maxMs) * (h - 10) - 5;
    const y50 = h - (50.0 / maxMs) * (h - 10) - 5;

    sctx.save();
    sctx.setLineDash([4, 4]);
    sctx.lineWidth = 1;

    sctx.strokeStyle = "rgba(52, 211, 153, 0.35)";
    sctx.beginPath();
    sctx.moveTo(0, y16);
    sctx.lineTo(w, y16);
    sctx.stroke();

    sctx.strokeStyle = "rgba(255, 178, 74, 0.4)";
    sctx.beginPath();
    sctx.moveTo(0, y33);
    sctx.lineTo(w, y33);
    sctx.stroke();

    sctx.strokeStyle = "rgba(232, 104, 98, 0.5)";
    sctx.beginPath();
    sctx.moveTo(0, y50);
    sctx.lineTo(w, y50);
    sctx.stroke();
    sctx.restore();

    const samples = frameTimes.length ? frameTimes.slice(-90) : [16.7, 16.7, 16.7];
    sctx.lineWidth = 2;
    sctx.strokeStyle = "#4BD8E8";
    sctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const x = (i / Math.max(1, samples.length - 1)) * (w - 8) + 4;
      const clamped = Math.min(maxMs, Math.max(4, samples[i]));
      const y = h - (clamped / maxMs) * (h - 10) - 5;
      if (i === 0) sctx.moveTo(x, y);
      else sctx.lineTo(x, y);
    }
    sctx.stroke();

    for (let i = 0; i < samples.length; i++) {
      if (samples[i] >= 36) {
        const x = (i / Math.max(1, samples.length - 1)) * (w - 8) + 4;
        const clamped = Math.min(maxMs, samples[i]);
        const y = h - (clamped / maxMs) * (h - 10) - 5;
        sctx.fillStyle = "#E86862";
        sctx.beginPath();
        sctx.arc(x, y, 3, 0, Math.PI * 2);
        sctx.fill();
      }
    }
  }

  function submitGuess(guessType) {
    if (state.phase !== "guess") return;
    state.phase = "receipt";

    const rr = state.currentRound;
    rr.guessType = guessType;
    const isCorrect = guessType === rr.profile.type;
    const avgErr = Math.round(
      rr.shots.reduce(function (acc, s) {
        return acc + s.errorMs;
      }, 0) / Math.max(1, rr.shots.length)
    );
    const maxMeasuredPipe = rr.measuredPipelinesMs.length
      ? Math.max.apply(null, rr.measuredPipelinesMs)
      : rr.profile.inputDelayMs;

    rr.avgErrorMs = avgErr;
    rr.maxMeasuredPipeMs = maxMeasuredPipe;
    rr.isCorrect = isCorrect;

    let line = LagLab.wit.getRoundWit({
      actualType: rr.profile.type,
      guessType: guessType,
      profileId: rr.profile.id,
      avgAbsErrorMs: avgErr,
      hitRate: rr.hits / SHOTS_PER_ROUND
    });

    if (state.mode === "bot") {
      line += " " + LagLab.wit.getBotLine(rr.roundScore, rr.botRoundScore);
    }
    rr.witLine = line;
    state.roundResults.push(rr);

    dom.receiptVerdictBadge.textContent = isCorrect ? "CORRECT CALL" : "FOOLED BY THE CABIN";
    dom.receiptVerdictBadge.className = "chip " + (isCorrect ? "chip-emerald" : "chip-red");
    dom.receiptSourceChip.textContent = rr.profile.type === "LOCAL" ? "CONFIRMED LOCAL" : "MEASURED CLOUD";
    dom.receiptSourceChip.className = "chip " + (rr.profile.type === "LOCAL" ? "chip-cyan" : "chip-violet");
    dom.receiptProfileTitle.textContent = rr.profile.label;
    dom.receiptDelayVal.textContent =
      rr.profile.inputDelayMs === 0 ? "0 ms" : "+" + rr.profile.inputDelayMs + " ms (peak " + maxMeasuredPipe + " ms)";
    dom.receiptErrVal.textContent = avgErr + " ms";

    if (state.mode === "bot") {
      dom.receiptThirdKey.textContent = "You vs Bot";
      dom.receiptThirdVal.textContent = rr.roundScore + " / " + rr.botRoundScore;
    } else {
      dom.receiptThirdKey.textContent = "Round Score";
      dom.receiptThirdVal.textContent = String(rr.roundScore);
    }

    dom.receiptWit.textContent = line;
    dom.nextRoundBtn.innerHTML =
      state.roundIndex + 1 >= TOTAL_ROUNDS
        ? 'View Final Receipt <kbd>Space</kbd>'
        : 'Next Round <kbd>Space</kbd>';

    drawScope(dom.roundScope, rr.frameTimesMs);
    if (LagLab.audio) LagLab.audio.playReveal(isCorrect);

    showOverlay("receipt");
    updateHud();
  }

  function advanceAfterReceipt() {
    if (state.phase !== "receipt") return;
    if (state.roundIndex + 1 < TOTAL_ROUNDS) {
      state.roundIndex += 1;
      beginRound();
    } else {
      showFinalBench();
    }
  }

  function buildReceiptText() {
    const correct = state.roundResults.filter(function (r) {
      return r.isCorrect;
    }).length;
    const blamedLocal = state.roundResults.filter(function (r) {
      return r.profile.type === "LOCAL" && r.guessType === "CLOUD";
    }).length;
    const lines = [
      "THE LAG LAB · TONKATOYXL RECEIPT",
      "Mode: " + (state.mode === "bot" ? "Beat the Cabin Bot" : "Blind Signal Test"),
      "Blind Accuracy: " + correct + "/" + TOTAL_ROUNDS + " · Blamed Local Hardware: " + blamedLocal + "x",
      "Score: " + state.totalScore + (state.mode === "bot" ? " vs Bot " + state.botTotalScore : ""),
      "---"
    ];
    state.roundResults.forEach(function (r) {
      lines.push(
        "R" +
          r.roundNumber +
          ": " +
          r.profile.shortLabel +
          " | Guess: " +
          r.guessType +
          (r.isCorrect ? " (HIT)" : " (MISS)") +
          " | Avg Err: " +
          r.avgErrorMs +
          "ms"
      );
    });
    return lines.join("\n");
  }

  function showFinalBench() {
    state.phase = "final";
    const correctCount = state.roundResults.filter(function (r) {
      return r.isCorrect;
    }).length;
    const blamedLocal = state.roundResults.filter(function (r) {
      return r.profile.type === "LOCAL" && r.guessType === "CLOUD";
    }).length;

    const localRounds = state.roundResults.filter(function (r) {
      return r.profile.type === "LOCAL";
    });
    const cloudRounds = state.roundResults.filter(function (r) {
      return r.profile.type === "CLOUD";
    });

    const localAvg = Math.round(
      localRounds.reduce(function (a, r) {
        return a + r.avgErrorMs;
      }, 0) / Math.max(1, localRounds.length)
    );
    const cloudAvg = Math.round(
      cloudRounds.reduce(function (a, r) {
        return a + r.avgErrorMs;
      }, 0) / Math.max(1, cloudRounds.length)
    );

    const maxBar = Math.max(80, localAvg, cloudAvg);
    dom.localErrorBar.style.width = Math.min(100, Math.round((localAvg / maxBar) * 100)) + "%";
    dom.cloudErrorBar.style.width = Math.min(100, Math.round((cloudAvg / maxBar) * 100)) + "%";
    dom.localErrorText.textContent = localAvg + " ms";
    dom.cloudErrorText.textContent = cloudAvg + " ms";

    const rankObj = LagLab.wit.getFinalRank(correctCount);
    dom.finalRankTitle.textContent = rankObj.rank;
    dom.finalAccChip.textContent = "Accuracy: " + correctCount + " / " + TOTAL_ROUNDS;
    dom.finalBlameChip.textContent = "Blamed Local: " + blamedLocal + "x";
    dom.finalScoreSummary.textContent =
      state.mode === "bot"
        ? "You: " + state.totalScore + " | Bot: " + state.botTotalScore
        : "Score: " + state.totalScore;

    let finalText = rankObj.summary;
    if (state.mode === "bot") {
      finalText += " " + LagLab.wit.getBotLine(state.totalScore, state.botTotalScore);
    }
    dom.finalWit.textContent = finalText;

    const allFrames = [];
    dom.finalRoundChips.innerHTML = "";
    state.roundResults.forEach(function (r) {
      r.frameTimesMs.slice(-18).forEach(function (ft) {
        allFrames.push(ft);
      });
      const chip = document.createElement("span");
      chip.className = "round-chip " + (r.isCorrect ? "is-hit" : "is-miss");
      chip.textContent = "R" + r.roundNumber + " " + r.profile.shortLabel + " → " + r.guessType;
      dom.finalRoundChips.appendChild(chip);
    });
    drawScope(dom.finalScope, allFrames);

    if (
      correctCount > state.bestCorrect ||
      (correctCount === state.bestCorrect && state.totalScore > state.bestScore)
    ) {
      state.bestCorrect = correctCount;
      state.bestScore = state.totalScore;
      saveBest();
      updateBestBadge();
    }

    dom.switchModeBtn.textContent = state.mode === "bot" ? "Switch to Blind Test" : "Beat the Cabin Bot";
    dom.copyReceiptBtn.textContent = "Copy Receipt";
    if (LagLab.audio) LagLab.audio.playFinish(correctCount);

    showOverlay("final");
    updateHud();
  }

  function renderScene(now) {
    if (!ctx) return;

    // Warm cabin night window backdrop
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#101A33");
    grad.addColorStop(0.68, "#1A1618");
    grad.addColorStop(1, "#21150F");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle snow outside the cabin window
    ctx.fillStyle = "rgba(243, 231, 211, 0.25)";
    for (let i = 0; i < state.snowflakes.length; i++) {
      const f = state.snowflakes[i];
      ctx.beginPath();
      ctx.arc(f.x * width, f.y * height * 0.65, f.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Window muntin frame bars (very subtle, restrained cabin world)
    ctx.strokeStyle = "rgba(74, 43, 26, 0.42)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width * 0.5, 0);
    ctx.lineTo(width * 0.5, height * 0.62);
    ctx.moveTo(0, height * 0.34);
    ctx.lineTo(width, height * 0.34);
    ctx.stroke();

    const bounds = getRailBounds();

    // Wooden test bench shelf
    ctx.fillStyle = "#2A1910";
    ctx.fillRect(0, bounds.railY + 34, width, height - (bounds.railY + 34));
    ctx.fillStyle = "#4A2B1A";
    ctx.fillRect(0, bounds.railY + 32, width, 4);

    // Calibration rail track
    ctx.fillStyle = "rgba(11, 10, 9, 0.85)";
    ctx.beginPath();
    ctx.roundRect(bounds.left - 18, bounds.railY - 12, bounds.span + 36, 24, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 178, 74, 0.28)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Rail tick marks
    ctx.strokeStyle = "rgba(243, 231, 211, 0.16)";
    ctx.lineWidth = 1;
    const ticks = 12;
    for (let t = 0; t <= ticks; t++) {
      const tx = bounds.left + (t / ticks) * bounds.span;
      ctx.beginPath();
      ctx.moveTo(tx, bounds.railY - 8);
      ctx.lineTo(tx, bounds.railY + 8);
      ctx.stroke();
    }

    // Center target gate (perfect zone & good zone)
    ctx.fillStyle = "rgba(255, 178, 74, 0.12)";
    ctx.fillRect(bounds.center - 68, bounds.railY - 26, 136, 52);

    ctx.fillStyle = "rgba(52, 211, 153, 0.18)";
    ctx.fillRect(bounds.center - 28, bounds.railY - 32, 56, 64);

    ctx.strokeStyle = state.gateFlash > 0 ? state.gateFlashColor : "#FFB24A";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(bounds.center, bounds.railY - 40);
    ctx.lineTo(bounds.center, bounds.railY + 40);
    ctx.stroke();

    // Bot ghost marker if in Bot mode
    if (state.mode === "bot" && state.botMarkerX !== null && state.botMarkerAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = state.botMarkerAlpha;
      ctx.strokeStyle = "#9B7CFF";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(state.botMarkerX, bounds.railY - 28);
      ctx.lineTo(state.botMarkerX, bounds.railY + 28);
      ctx.stroke();
      ctx.fillStyle = "#9B7CFF";
      ctx.font = '700 10px "IBM Plex Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText("BOT", state.botMarkerX, bounds.railY + 46);
      ctx.restore();
    }

    // Amber Lantern Orb
    const orbGlow = ctx.createRadialGradient(state.orbX, bounds.railY, 2, state.orbX, bounds.railY, 28);
    orbGlow.addColorStop(0, "#FFF5DC");
    orbGlow.addColorStop(0.35, "#FFB24A");
    orbGlow.addColorStop(1, "rgba(255, 178, 74, 0)");
    ctx.fillStyle = orbGlow;
    ctx.beginPath();
    ctx.arc(state.orbX, bounds.railY, 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#FFB24A";
    ctx.beginPath();
    ctx.arc(state.orbX, bounds.railY, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#FFF5DC";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Particles
    for (let i = 0; i < state.particles.length; i++) {
      const p = state.particles[i];
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Shot dots indicator at top of stage
    if (state.phase === "playing" && state.currentRound) {
      const startDotX = width / 2 - ((SHOTS_PER_ROUND - 1) * 26) / 2;
      for (let i = 0; i < SHOTS_PER_ROUND; i++) {
        const dx = startDotX + i * 26;
        const dy = 42;
        const shot = state.currentRound.shots[i];
        ctx.beginPath();
        ctx.arc(dx, dy, 6, 0, Math.PI * 2);
        if (shot) {
          ctx.fillStyle = shot.quality === "perfect" ? "#34D399" : shot.quality === "good" ? "#FFB24A" : "#E86862";
          ctx.fill();
        } else if (i < state.shotsFired) {
          ctx.fillStyle = "#9B7CFF";
          ctx.fill();
        } else {
          ctx.strokeStyle = "rgba(243, 231, 211, 0.35)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      ctx.fillStyle = "rgba(243, 231, 211, 0.72)";
      ctx.font = '700 11px "IBM Plex Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText(
        "BLIND ROUND " + state.currentRound.roundNumber + " OF " + TOTAL_ROUNDS + " · SIGNAL HIDDEN",
        width / 2,
        24
      );
    }

    // Input-send indicator pulse (subtle physical key feedback on bench)
    if (state.inputSendFlash > 0.02) {
      ctx.save();
      ctx.globalAlpha = state.inputSendFlash * 0.75;
      ctx.fillStyle = "#4BD8E8";
      ctx.font = '700 11px "IBM Plex Mono", monospace';
      ctx.textAlign = "left";
      ctx.fillText("INPUT SENT", 18, height - 16);
      ctx.restore();
    }

    // Floating timing delta popups
    for (let i = 0; i < state.popups.length; i++) {
      const pop = state.popups[i];
      ctx.save();
      ctx.globalAlpha = Math.min(1, pop.life * 1.6);
      ctx.fillStyle = pop.color;
      ctx.font = '700 13px "IBM Plex Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
  }

  function tick(now) {
    if (!state.lastRafMs) state.lastRafMs = now;
    const rawDtMs = Math.min(120, Math.max(1, now - state.lastRafMs));
    state.lastRafMs = now;

    // Track display refresh grid
    state.avgFrameMs = state.avgFrameMs * 0.92 + rawDtMs * 0.08;
    state.hzMeasured = Math.min(240, Math.max(30, 1000 / state.avgFrameMs));
    if (state.frameCounter % 15 === 0) {
      dom.hudHz.textContent = Math.round(state.hzMeasured) + " Hz (" + state.avgFrameMs.toFixed(1) + "ms)";
    }

    const dtSec = rawDtMs / 1000;
    for (let i = 0; i < state.snowflakes.length; i++) {
      const f = state.snowflakes[i];
      f.y = (f.y + f.speed * dtSec) % 1;
      f.x = (f.x + f.drift * dtSec + 1) % 1;
    }

    state.inputSendFlash = Math.max(0, state.inputSendFlash - dtSec * 4.5);
    state.gateFlash = Math.max(0, state.gateFlash - dtSec * 3.5);
    state.botMarkerAlpha = Math.max(0, state.botMarkerAlpha - dtSec * 0.9);

    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.vy += 240 * dtSec;
      p.life -= dtSec;
      if (p.life <= 0) state.particles.splice(i, 1);
    }

    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.y -= 26 * dtSec;
      pop.life -= dtSec;
      if (pop.life <= 0) state.popups.splice(i, 1);
    }

    if (state.phase === "playing" && state.currentRound) {
      state.frameCounter += 1;
      const profile = state.currentRound.profile;
      const bounds = getRailBounds();

      // Determine whether this presentation frame freezes (simulating DF 50ms pacing hitches)
      let presentFrame = true;
      if (profile.stutterMode === "df_pacing") {
        if (now < state.hitchUntilMs) {
          presentFrame = false;
        } else if (state.frameCounter % 7 === 0) {
          state.hitchUntilMs = now + 48; // ~50ms hitch
          presentFrame = false;
        }
      } else if (profile.stutterMode === "jitter") {
        if (now < state.hitchUntilMs) {
          presentFrame = false;
        } else if (state.frameCounter % 9 === 0) {
          state.hitchUntilMs = now + 42 + Math.random() * 24;
          presentFrame = false;
        }
      } else if (profile.stutterMode === "mild") {
        if (state.frameCounter % 16 === 0) {
          presentFrame = false;
        }
      }

      if (presentFrame) {
        const elapsedSec = Math.min(0.14, (now - state.lastPresentedMs) / 1000);
        const presentedDeltaMs = now - state.lastPresentedMs;
        if (presentedDeltaMs > 4 && presentedDeltaMs < 200) {
          const samples = state.currentRound.frameTimesMs;
          if (samples.length === MAX_FRAME_SAMPLES) samples.shift();
          samples.push(Number(presentedDeltaMs.toFixed(1)));
        }
        state.lastPresentedMs = now;
        const step = computeOrbStep(state.orbX, state.orbDir, Math.max(0.004, elapsedSec), profile.orbSpeedPxPerSec, bounds);
        state.orbX = step.x;
        state.orbDir = step.dir;
      }

      // Resolve any queued delayed inputs whose target arrival time has arrived
      for (let i = state.pendingInputs.length - 1; i >= 0; i--) {
        const pending = state.pendingInputs[i];
        if (now >= pending.fireAt) {
          state.pendingInputs.splice(i, 1);
          resolveShot(pending.pressTime, now, pending.injectedDelayMs);
        }
      }
    } else {
      // Gentle idle lantern sweep behind overlays
      const bounds = getRailBounds();
      const step = computeOrbStep(state.orbX, state.orbDir, dtSec, 220, bounds);
      state.orbX = step.x;
      state.orbDir = step.dir;
    }

    renderScene(now);
    global.requestAnimationFrame(tick);
  }

  function handleKeyDown(e) {
    if (e.repeat) return;
    if (e.code === "Space" || e.code === "Enter") {
      const active = document.activeElement;
      if (active && (active.isContentEditable ||
          active.closest("button, a[href], input, select, textarea, summary, [role='button']"))) return;
      if (state.phase === "playing") {
        e.preventDefault();
        fireSnapInput();
      } else if (state.phase === "title") {
        e.preventDefault();
        startSession(state.mode);
      } else if (state.phase === "receipt") {
        e.preventDefault();
        advanceAfterReceipt();
      } else if (state.phase === "final") {
        e.preventDefault();
        startSession(state.mode);
      }
    } else if (state.phase === "guess") {
      if (e.key === "1" || e.key === "l" || e.key === "L") {
        e.preventDefault();
        submitGuess("LOCAL");
      } else if (e.key === "2" || e.key === "c" || e.key === "C") {
        e.preventDefault();
        submitGuess("CLOUD");
      }
    }
  }

  function copyReceipt() {
    const text = buildReceiptText();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () {
          dom.copyReceiptBtn.textContent = "Copied";
        },
        function () {
          dom.copyReceiptBtn.textContent = "Copy Failed";
        }
      );
    } else {
      dom.copyReceiptBtn.textContent = "Copy Failed";
    }
  }

  function init() {
    canvas = document.getElementById("labCanvas");
    ctx = canvas.getContext("2d");

    dom.modeBlindBtn = document.getElementById("modeBlindBtn");
    dom.modeBotBtn = document.getElementById("modeBotBtn");
    dom.soundToggle = document.getElementById("soundToggle");
    dom.hudRound = document.getElementById("hudRound");
    dom.hudScoreLabel = document.getElementById("hudScoreLabel");
    dom.hudScore = document.getElementById("hudScore");
    dom.hudThirdLabel = document.getElementById("hudThirdLabel");
    dom.hudThird = document.getElementById("hudThird");
    dom.hudHz = document.getElementById("hudHz");
    dom.bestBadge = document.getElementById("bestBadge");

    dom.titleOverlay = document.getElementById("titleOverlay");
    dom.roundOverlay = document.getElementById("roundOverlay");
    dom.finalOverlay = document.getElementById("finalOverlay");
    dom.guessPhase = document.getElementById("guessPhase");
    dom.receiptPhase = document.getElementById("receiptPhase");

    dom.startBlindBtn = document.getElementById("startBlindBtn");
    dom.startBotBtn = document.getElementById("startBotBtn");
    dom.guessRoundChip = document.getElementById("guessRoundChip");
    dom.guessStatsChip = document.getElementById("guessStatsChip");
    dom.guessLocalBtn = document.getElementById("guessLocalBtn");
    dom.guessCloudBtn = document.getElementById("guessCloudBtn");

    dom.receiptVerdictBadge = document.getElementById("receiptVerdictBadge");
    dom.receiptSourceChip = document.getElementById("receiptSourceChip");
    dom.receiptProfileTitle = document.getElementById("receiptProfileTitle");
    dom.receiptDelayVal = document.getElementById("receiptDelayVal");
    dom.receiptErrVal = document.getElementById("receiptErrVal");
    dom.receiptThirdKey = document.getElementById("receiptThirdKey");
    dom.receiptThirdVal = document.getElementById("receiptThirdVal");
    dom.roundScope = document.getElementById("roundScope");
    dom.receiptWit = document.getElementById("receiptWit");
    dom.nextRoundBtn = document.getElementById("nextRoundBtn");

    dom.finalAccChip = document.getElementById("finalAccChip");
    dom.finalBlameChip = document.getElementById("finalBlameChip");
    dom.finalRankTitle = document.getElementById("finalRankTitle");
    dom.localErrorBar = document.getElementById("localErrorBar");
    dom.cloudErrorBar = document.getElementById("cloudErrorBar");
    dom.localErrorText = document.getElementById("localErrorText");
    dom.cloudErrorText = document.getElementById("cloudErrorText");
    dom.finalScope = document.getElementById("finalScope");
    dom.finalScoreSummary = document.getElementById("finalScoreSummary");
    dom.finalRoundChips = document.getElementById("finalRoundChips");
    dom.finalWit = document.getElementById("finalWit");
    dom.copyReceiptBtn = document.getElementById("copyReceiptBtn");
    dom.playAgainBtn = document.getElementById("playAgainBtn");
    dom.switchModeBtn = document.getElementById("switchModeBtn");

    dom.snapHint = document.getElementById("snapHint");
    dom.snapBtn = document.getElementById("snapBtn");

    initSnow();
    loadBest();
    resizeCanvas();
    global.addEventListener("resize", resizeCanvas);
    global.addEventListener("keydown", handleKeyDown);

    canvas.addEventListener("pointerdown", function (e) {
      if (state.phase === "playing") {
        e.preventDefault();
        fireSnapInput();
      }
    });

    dom.snapBtn.addEventListener("click", fireSnapInput);
    dom.startBlindBtn.addEventListener("click", function () {
      startSession("blind");
    });
    dom.startBotBtn.addEventListener("click", function () {
      startSession("bot");
    });
    dom.modeBlindBtn.addEventListener("click", function (e) {
      e.currentTarget.blur();
      startSession("blind");
    });
    dom.modeBotBtn.addEventListener("click", function (e) {
      e.currentTarget.blur();
      startSession("bot");
    });

    dom.soundToggle.addEventListener("click", function (e) {
      if (e.detail > 0) e.currentTarget.blur();
      if (!LagLab.audio) return;
      const nowMuted = LagLab.audio.setMuted(!LagLab.audio.isMuted());
      dom.soundToggle.textContent = nowMuted ? "Sound: OFF" : "Sound: ON";
      dom.soundToggle.setAttribute("aria-pressed", String(nowMuted));
    });

    dom.guessLocalBtn.addEventListener("click", function () {
      submitGuess("LOCAL");
    });
    dom.guessCloudBtn.addEventListener("click", function () {
      submitGuess("CLOUD");
    });
    dom.nextRoundBtn.addEventListener("click", advanceAfterReceipt);
    dom.playAgainBtn.addEventListener("click", function () {
      startSession(state.mode);
    });
    dom.switchModeBtn.addEventListener("click", function () {
      startSession(state.mode === "bot" ? "blind" : "bot");
    });
    dom.copyReceiptBtn.addEventListener("click", copyReceipt);

    updateHud();
    showOverlay("title");
    global.requestAnimationFrame(tick);
  }

  LagLab.debug = {
    getState: function () {
      return {
        mode: state.mode,
        phase: state.phase,
        roundIndex: state.roundIndex,
        shotsFired: state.shotsFired,
        totalScore: state.totalScore,
        botTotalScore: state.botTotalScore,
        hzMeasured: Number(state.hzMeasured.toFixed(1)),
        roundResultsCount: state.roundResults.length,
        roundResults: state.roundResults.map(function (r) {
          return {
            roundNumber: r.roundNumber,
            profileId: r.profile.id,
            type: r.profile.type,
            inputDelayMs: r.profile.inputDelayMs,
            guessType: r.guessType,
            isCorrect: r.isCorrect,
            avgErrorMs: r.avgErrorMs,
            maxMeasuredPipeMs: r.maxMeasuredPipeMs,
            measuredPipelinesMs: r.measuredPipelinesMs.slice()
          };
        })
      };
    },
    getCurrentProfile: function () {
      return state.currentRound ? Object.assign({}, state.currentRound.profile) : null;
    },
    getReceiptText: buildReceiptText
  };

  document.addEventListener("DOMContentLoaded", init);
})(window);
