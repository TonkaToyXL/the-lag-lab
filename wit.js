/* TonkaToyXL: The Lag Lab: Clean, natural human wit bank.
 * Rules: Fact first, full sentence, dry aside (<= 6 words) after a period.
 * Real contrasts, zero puns, zero em-dashes, zero AI-isms, exact profile match.
 */
(function (global) {
  "use strict";

  const LagLab = (global.LagLab = global.LagLab || {});

  const ROUND_LINES = {
    calledLocalAsCloud: [
      "That round added zero milliseconds of delay. Blame your thumb, not the cloud.",
      "That round ran completely locally. The cloud was never here.",
      "That round added zero lag. The server has an alibi.",
      "You flagged a local run as cloud. The Wi-Fi owes you nothing."
    ],
    calledLocalAsLocal_good: [
      "That run was fully local. Smooth frames, clean call.",
      "The pipeline stayed at zero milliseconds. Easy call when nothing stalls.",
      "That rail ran on local hardware. Your timing read it cleanly."
    ],
    calledLocalAsLocal_badAccuracy: [
      "That round added zero lag. Your aim did the rest.",
      "The pipeline stayed at zero milliseconds. Honest call, though.",
      "Local hardware gave you clean frames. The router thanks you."
    ],
    calledCloudAsLocal_fiber: [
      "Wired fiber added twelve milliseconds. Your brain filled the gap.",
      "That rail added twelve milliseconds. Quiet enough to pass."
    ],
    calledCloudAsLocal_df: [
      "That round injected fifty-millisecond hitches. Your brain filled the gap.",
      "Thirty-three milliseconds of cloud lag snuck by. Your wallet likes that answer."
    ],
    calledCloudAsLocal_wifi: [
      "That round added sixty-eight milliseconds. Cloud marketing teams thank you.",
      "Heavy Wi-Fi lag ran the whole round. Your wallet likes that answer."
    ],
    calledCloudAsCloud_fiber: [
      "Wired fiber added twelve milliseconds. You felt it anyway.",
      "You caught twelve milliseconds blind. Digital Foundry is typing."
    ],
    calledCloudAsCloud_df: [
      "That rail mixed fifty-millisecond hitches in. Good catch.",
      "Thirty-three milliseconds plus pacing stalls ran there. Your thumb called its bluff."
    ],
    calledCloudAsCloud_wifi: [
      "That rail added sixty-eight milliseconds of lag. Unmistakable under your thumb.",
      "Heavy Wi-Fi jitter ran that entire round. Caught cleanly."
    ]
  };

  const RANK_VERDICTS = [
    {
      minCorrect: 5,
      rank: "5/5 · Certified Oscilloscope",
      summary: "You called five of five correctly. Digital Foundry is hiring."
    },
    {
      minCorrect: 4,
      rank: "4/5 · Sharp Thumb",
      summary: "You called four of five correctly. Close enough to trust."
    },
    {
      minCorrect: 3,
      rank: "3/5 · Coin-Flip Critic",
      summary: "You called three of five correctly. Slightly better than a coin."
    },
    {
      minCorrect: 2,
      rank: "2/5 · Vibes Over Telemetry",
      summary: "You called two of five correctly. Frame pacing won that round."
    },
    {
      minCorrect: 0,
      rank: "0-1/5 · Placebo Engine",
      summary: "You called under two correctly. Cloud subscriptions just got easier."
    }
  ];

  const BOT_VERDICTS = {
    beatBot: [
      "You outscored the Cabin Bot cleanly. Enjoy it while it lasts.",
      "Your thumb beat a scripted timer. Keep that screenshot."
    ],
    tiedBot: [
      "You tied the Cabin Bot outright. Nobody blinked.",
      "Your score matched the timing script. Dead even."
    ],
    lostToBot: [
      "The Cabin Bot took that round. It never blinks at hitches.",
      "A scripted timing bench beat you. The bot sends its regards."
    ]
  };

  const usedIndices = new Map();

  function pickLine(bucketName, list) {
    if (!Array.isArray(list) || list.length === 0) return "";
    let used = usedIndices.get(bucketName);
    if (!used || used.size >= list.length) {
      used = new Set();
      usedIndices.set(bucketName, used);
    }
    for (let i = 0; i < list.length; i++) {
      if (!used.has(i)) {
        used.add(i);
        return list[i];
      }
    }
    return list[0];
  }

  function resetWitHistory() {
    usedIndices.clear();
  }

  function getRoundWit(opts) {
    const {
      actualType,
      guessType,
      profileId,
      avgAbsErrorMs,
      hitRate
    } = opts;

    if (actualType === "LOCAL" && guessType === "CLOUD") {
      return pickLine("calledLocalAsCloud", ROUND_LINES.calledLocalAsCloud);
    }
    if (actualType === "LOCAL" && guessType === "LOCAL") {
      if (hitRate < 0.6 || avgAbsErrorMs > 58) {
        return pickLine("calledLocalAsLocal_badAccuracy", ROUND_LINES.calledLocalAsLocal_badAccuracy);
      }
      return pickLine("calledLocalAsLocal_good", ROUND_LINES.calledLocalAsLocal_good);
    }
    if (actualType === "CLOUD" && guessType === "LOCAL") {
      if (profileId === "cloud_fiber") {
        return pickLine("calledCloudAsLocal_fiber", ROUND_LINES.calledCloudAsLocal_fiber);
      }
      if (profileId === "cloud_df_stutter") {
        return pickLine("calledCloudAsLocal_df", ROUND_LINES.calledCloudAsLocal_df);
      }
      return pickLine("calledCloudAsLocal_wifi", ROUND_LINES.calledCloudAsLocal_wifi);
    }
    if (actualType === "CLOUD" && guessType === "CLOUD") {
      if (profileId === "cloud_fiber") {
        return pickLine("calledCloudAsCloud_fiber", ROUND_LINES.calledCloudAsCloud_fiber);
      }
      if (profileId === "cloud_df_stutter") {
        return pickLine("calledCloudAsCloud_df", ROUND_LINES.calledCloudAsCloud_df);
      }
      return pickLine("calledCloudAsCloud_wifi", ROUND_LINES.calledCloudAsCloud_wifi);
    }
    return "Round logged. Keep testing.";
  }

  function getFinalRank(correctCount) {
    for (let i = 0; i < RANK_VERDICTS.length; i++) {
      if (correctCount >= RANK_VERDICTS[i].minCorrect) {
        return RANK_VERDICTS[i];
      }
    }
    return RANK_VERDICTS[RANK_VERDICTS.length - 1];
  }

  function getBotLine(playerScore, botScore) {
    if (playerScore > botScore) return pickLine("beatBot", BOT_VERDICTS.beatBot);
    if (playerScore === botScore) return pickLine("tiedBot", BOT_VERDICTS.tiedBot);
    return pickLine("lostToBot", BOT_VERDICTS.lostToBot);
  }

  LagLab.wit = {
    ROUND_LINES: ROUND_LINES,
    RANK_VERDICTS: RANK_VERDICTS,
    BOT_VERDICTS: BOT_VERDICTS,
    resetWitHistory: resetWitHistory,
    getRoundWit: getRoundWit,
    getFinalRank: getFinalRank,
    getBotLine: getBotLine
  };
})(window);
