/* TonkaToyXL — The Lag Lab: Zero-dependency Web Audio synthesizer.
 * Warm wooden ticks and lantern chimes; never blocks on headless/file://.
 */
(function (global) {
  "use strict";

  const LagLab = (global.LagLab = global.LagLab || {});

  let ctx = null;
  let muted = false;

  function ensureContext() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        ctx = new AudioCtx();
      } catch (_err) {
        return null;
      }
    }
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function tone(freq, durationSec, type, gainPeak, delaySec) {
    const audio = ensureContext();
    if (!audio) return;
    try {
      const start = audio.currentTime + (delaySec || 0);
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type || "triangle";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(gainPeak || 0.08, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(start);
      osc.stop(start + durationSec + 0.02);
    } catch (_err) {
      // Graceful no-op in constrained audio environments
    }
  }

  function playSnap() {
    tone(190, 0.045, "triangle", 0.04, 0);
  }

  function playHit(quality) {
    if (quality === "perfect") {
      tone(587.33, 0.14, "sine", 0.09, 0);
      tone(880.0, 0.18, "triangle", 0.065, 0.035);
    } else if (quality === "good") {
      tone(440.0, 0.12, "sine", 0.07, 0);
    } else {
      tone(130.0, 0.11, "sawtooth", 0.035, 0);
    }
  }

  function playReveal(isCorrect) {
    if (isCorrect) {
      tone(523.25, 0.12, "triangle", 0.075, 0);
      tone(659.25, 0.18, "sine", 0.08, 0.08);
    } else {
      tone(220.0, 0.11, "triangle", 0.06, 0);
      tone(185.0, 0.16, "triangle", 0.055, 0.09);
    }
  }

  function playFinish(correctCount) {
    if (correctCount >= 4) {
      tone(440, 0.14, "sine", 0.065, 0);
      tone(554.37, 0.16, "sine", 0.065, 0.08);
      tone(659.25, 0.26, "triangle", 0.075, 0.16);
    } else {
      tone(329.63, 0.14, "triangle", 0.055, 0);
      tone(392.0, 0.24, "sine", 0.06, 0.1);
    }
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    return muted;
  }

  function isMuted() {
    return muted;
  }

  LagLab.audio = {
    playSnap: playSnap,
    playHit: playHit,
    playReveal: playReveal,
    playFinish: playFinish,
    setMuted: setMuted,
    isMuted: isMuted
  };
})(window);
