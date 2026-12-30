// services/core/jobs/autoManageCanonicalPaperLifecycle.js
//
// Engine 28A automatic PAPER lifecycle monitor.
//
// Ownership:
// - Engine 9 owns the frozen management plan.
// - Engine 8 owns REDUCE / EXIT execution.
// - Engine 10 owns the permanent trade lifecycle.
// - This job only detects when the frozen Engine 9 stop/targets were touched
//   and calls the existing canonical Engine 8 lifecycle route.
//
// Safety:
// - ES Strategy 1 PAPER FUTURES only
// - requires explicit lifecycle opt-in
// - rejects live/replay modes
// - never calls Schwab
// - never edits Engine 10 directly
// - ambiguous same-bar stop/target ordering fails closed for manual review

import {
  listTrades,
} from "../logic/journal/tradeJournalStore.js";

import {
  evaluateEsFuturesSession,
} from "./archiveEsReplaySnapshot.js";

import {
  favorablePoints,
  profitLockStop,
  preTarget1Stop,
  lockedStopLabels,
} from "../logic/engine9/profitLock.js";
import { syncIronbeamMirrors, runIronbeamKillSwitch } from "../logic/trading/ironbeam/ironbeamMirror.js";
import { maybeAlertProfitLockMove } from "../logic/engine9/profitLockMoveAlert.js";
import { recordIronbeamFills } from "../logic/trading/ironbeam/ironbeamFillRecorder.js";
import {
  halfwayBreakevenArmedAfterMs,
  armHalfwayBreakeven,
} from "../logic/engine9/halfwayBreakevenState.js";
import { esMasterLineAt, lineAgainstTrade, readEsMasterRows } from "../logic/strategy1/esMasterLine.js";

const STRATEGY_ID = "intraday_scalp@10m";
const SYMBOL = "ES";
// ~2.8 trading days of 1m bars (the OHLC route serves 3 days). 720 (12h) left
// overnight trades unmanaged after 12 hours (INSUFFICIENT_1M_BAR_COVERAGE, Dec 1).
const BAR_LIMIT = 4000;
const MAX_BAR_STALENESS_MS = 5 * 60 * 1000;

function nowIso() {
  return new Date().toISOString();
}

function text(value) {
  return String(value ?? "").trim();
}

function upper(value) {
  return text(value).toUpperCase();
}

function num(value) {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed)
    ? parsed
    : null;
}

function epochMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return null;
  }

  return n > 1e12
    ? n
    : n * 1000;
}

function isoMs(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed)
    ? parsed
    : null;
}

function fail(reason, detail = null) {
  console.log(
    JSON.stringify(
      {
        ok: false,
        status:
          "AUTO_PAPER_LIFECYCLE_ERROR",
        reason,
        detail,
        evaluatedAt: nowIso(),
      },
      null,
      2
    )
  );

  process.exit(1);
}

function skip(reason, detail = null) {
  console.log(
    JSON.stringify(
      {
        ok: true,
        skipped: true,
        status:
          "AUTO_PAPER_LIFECYCLE_SKIPPED",
        reason,
        detail,
        evaluatedAt: nowIso(),
      },
      null,
      2
    )
  );

  process.exit(0);
}

function validateEnvironment() {
  if (
    process.env
      .ENGINE8_AUTO_PAPER_LIFECYCLE_ENABLED !==
    "1"
  ) {
    skip(
      "ENGINE8_AUTO_PAPER_LIFECYCLE_DISABLED"
    );
  }

  if (
    process.env.ENGINE8_PAPER_ONLY !==
    "1"
  ) {
    fail("ENGINE8_PAPER_ONLY_NOT_SET");
  }

  if (
    process.env
      .ENGINE8_CANONICAL_EXECUTOR_ENABLED !==
    "1"
  ) {
    fail(
      "ENGINE8_CANONICAL_EXECUTOR_ENABLED_NOT_SET"
    );
  }

  if (
    process.env.ENGINE8_KILL_SWITCH ===
    "1"
  ) {
    fail("ENGINE8_KILL_SWITCH_ACTIVE");
  }

  if (
    process.env
      .ENGINE8_LIVE_TRADING_ENABLED ===
      "1" ||
    process.env
      .ENGINE8_ALLOW_LIVE_FUTURES ===
      "1"
  ) {
    fail("LIVE_EXECUTION_FLAGS_PRESENT");
  }

  if (
    process.env.REPLAY_MODE === "1" ||
    process.env.ENGINE12_REPLAY_MODE ===
      "1"
  ) {
    fail("REPLAY_EXECUTION_FORBIDDEN");
  }

  const adminSecret = text(
    process.env.ENGINE8_ADMIN_SECRET
  );

  if (!adminSecret) {
    fail(
      "ENGINE8_ADMIN_SECRET_NOT_CONFIGURED"
    );
  }

  return {
    adminSecret,
  };
}

function coreBaseUrl() {
  const port =
    Number(process.env.PORT) ||
    10000;

  return String(
    process.env.CORE_BASE_URL ||
      process.env.CORE_BASE ||
      `http://127.0.0.1:${port}`
  ).replace(/\/+$/, "");
}

async function readMinuteBars() {
  const url =
    `${coreBaseUrl()}/api/v1/futures/ohlc` +
    `?symbol=${SYMBOL}` +
    `&timeframe=1m` +
    `&limit=${BAR_LIMIT}`;

  const controller =
    new AbortController();

  const timeout =
    setTimeout(
      () => controller.abort(),
      15000
    );

  let response;
  let raw = "";

  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        "Cache-Control": "no-store",
      },
      signal: controller.signal,
    });

    raw = await response.text();
  } catch (error) {
    clearTimeout(timeout);

    fail(
      "ES_1M_OHLC_REQUEST_FAILED",
      String(
        error?.message ||
        error
      )
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response?.ok) {
    fail(
      "ES_1M_OHLC_REQUEST_REJECTED",
      {
        httpStatus:
          response?.status ?? null,
        raw: raw.slice(0, 1000),
      }
    );
  }

  let parsed;

  try {
    parsed = JSON.parse(raw);
  } catch {
    fail(
      "ES_1M_OHLC_RESPONSE_UNREADABLE",
      raw.slice(0, 1000)
    );
  }

  const bars =
    Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.bars)
      ? parsed.bars
      : [];

  const normalized =
    bars
      .map((bar) => {
        const timeMs =
          epochMs(
            bar?.time ??
            bar?.t
          );

        const open =
          num(bar?.open ?? bar?.o);

        const high =
          num(bar?.high ?? bar?.h);

        const low =
          num(bar?.low ?? bar?.l);

        const close =
          num(bar?.close ?? bar?.c);

        if (
          timeMs === null ||
          open === null ||
          high === null ||
          low === null ||
          close === null
        ) {
          return null;
        }

        return {
          timeMs,
          open,
          high,
          low,
          close,
        };
      })
      .filter(Boolean)
      .sort(
        (a, b) =>
          a.timeMs - b.timeMs
      );

  if (normalized.length === 0) {
    fail("ES_1M_OHLC_EMPTY");
  }

  const latest =
    normalized[
      normalized.length - 1
    ];

  const latestAge =
    Date.now() -
    latest.timeMs;

  if (
    latestAge >
    MAX_BAR_STALENESS_MS
  ) {
    fail(
      "ES_1M_OHLC_STALE",
      {
        latestBarTime:
          new Date(
            latest.timeMs
          ).toISOString(),
        latestAgeMs:
          latestAge,
      }
    );
  }

  return normalized;
}

function canonicalTradeIdentity(
  trade
) {
  const identity =
    trade?.identity || {};

  return {
    tradeId:
      trade?.tradeId ??
      identity?.tradeId ??
      null,

    planId:
      identity?.planId ??
      trade?.openingPlan
        ?.planId ??
      null,

    candidateId:
      identity?.candidateId ??
      null,

    zoneId:
      identity?.zoneId ??
      null,

    strategyId:
      trade?.strategyId ??
      identity?.strategyId ??
      null,

    symbol:
      trade?.symbol ??
      identity?.symbol ??
      null,

    direction:
      trade?.direction ??
      identity?.direction ??
      null,

    setupType:
      trade?.setupType ??
      identity?.setupType ??
      null,
  };
}

function eligibleTrade(trade) {
  const identity =
    canonicalTradeIdentity(
      trade
    );

  const plan =
    trade?.openingPlan || {};

  const blocks =
    plan?.threeBlockManagement
      ?.blocks;

  const reasons = [];

  if (
    upper(trade?.status) !==
    "OPEN"
  ) {
    reasons.push("TRADE_NOT_OPEN");
  }

  if (
    upper(trade?.accountMode) !==
    "PAPER"
  ) {
    reasons.push(
      "ACCOUNT_MODE_NOT_PAPER"
    );
  }

  if (
    upper(trade?.assetType) !==
    "FUTURES"
  ) {
    reasons.push(
      "ASSET_TYPE_NOT_FUTURES"
    );
  }

  if (
    upper(identity.symbol) !==
    SYMBOL
  ) {
    reasons.push("SYMBOL_NOT_ES");
  }

  if (
    identity.strategyId !==
    STRATEGY_ID
  ) {
    reasons.push(
      "STRATEGY_ID_MISMATCH"
    );
  }

  if (
    !["LONG", "SHORT"].includes(
      upper(identity.direction)
    )
  ) {
    reasons.push(
      "DIRECTION_INVALID"
    );
  }

  if (!text(identity.tradeId)) {
    reasons.push("TRADE_ID_MISSING");
  }

  if (!text(identity.planId)) {
    reasons.push("PLAN_ID_MISSING");
  }

  if (
    upper(
      plan?.engine9PlanStatus
    ) !==
    "OFFICIAL_PLAN_READY"
  ) {
    reasons.push(
      "ENGINE9_PLAN_NOT_OFFICIAL"
    );
  }

  if (
    plan?.threeBlockManagement
      ?.enabled !== true
  ) {
    reasons.push(
      "THREE_BLOCK_MANAGEMENT_DISABLED"
    );
  }

  // 3 blocks, or (40-point rule, owner Dec 9) 1 block on a 1-contract trade.
  if (
    !Array.isArray(blocks) ||
    !(blocks.length === 3 || (blocks.length === 1 && isSingleContractTrade(trade)))
  ) {
    reasons.push(
      "THREE_BLOCK_PLAN_INVALID"
    );
  }

  if (
    num(
      trade?.qty?.remainingQty
    ) === null ||
    num(
      trade?.qty?.remainingQty
    ) <= 0
  ) {
    reasons.push(
      "REMAINING_QTY_INVALID"
    );
  }

  const stop =
    num(
      plan?.officialStopPrice
    );

  if (
    stop === null ||
    stop <= 0
  ) {
    reasons.push(
      "OFFICIAL_STOP_INVALID"
    );
  }

  return {
    ok:
      reasons.length === 0,
    reasons,
    identity,
    plan,
  };
}

// A 1-contract Strategy 1 trade (40-point rule): opened with 1 contract and a 1-block plan.
function isSingleContractTrade(trade) {
  const original = Math.floor(num(trade?.qty?.originalQty) || 0);
  const planBlocks = trade?.openingPlan?.threeBlockManagement?.blocks;
  return original === 1 && Array.isArray(planBlocks) && planBlocks.length === 1;
}

function exitedBlockIds(trade) {
  const ids = new Set();

  for (
    const event of
    Array.isArray(trade?.events)
      ? trade.events
      : []
  ) {
    const blockId =
      text(event?.blockId);

    const fillQuantity =
      num(
        event?.fillQuantity ??
        event?.qtyClosed
      );

    if (
      blockId &&
      fillQuantity !== null &&
      fillQuantity > 0
    ) {
      ids.add(blockId);
    }
  }

  return ids;
}

function breakevenArmed(trade) {
  return (
    Array.isArray(trade?.events) &&
    trade.events.some(
      (event) =>
        upper(
          event?.managementAction
        ) ===
          "MOVE_STOP_TO_BREAKEVEN" ||
        (
          text(event?.blockId) ===
            "BLOCK_1" &&
          num(
            event?.fillQuantity ??
            event?.qtyClosed
          ) > 0
        )
    )
  );
}

function latestTradeEventMs(trade) {
  const values = [
    isoMs(
      trade?.entry?.time
    ),
    ...(
      Array.isArray(trade?.events)
        ? trade.events.map(
            (event) =>
              isoMs(event?.ts)
          )
        : []
    ),
  ].filter(
    (value) =>
      value !== null
  );

  if (values.length === 0) {
    return null;
  }

  return Math.max(...values);
}

function nextFullMinuteMs(ms) {
  return (
    Math.floor(
      ms / 60000
    ) *
      60000 +
    60000
  );
}

function stopTouched({
  direction,
  stop,
  bar,
}) {
  return direction === "LONG"
    ? bar.low <= stop
    : bar.high >= stop;
}

function targetTouched({
  direction,
  target,
  bar,
}) {
  return direction === "LONG"
    ? bar.high >= target
    : bar.low <= target;
}

function stopGapAtOpen({
  direction,
  stop,
  bar,
}) {
  return direction === "LONG"
    ? bar.open <= stop
    : bar.open >= stop;
}

function targetGapAtOpen({
  direction,
  target,
  bar,
}) {
  return direction === "LONG"
    ? bar.open >= target
    : bar.open <= target;
}

function normalizeBlocks(plan) {
  return (
    plan?.threeBlockManagement
      ?.blocks || []
  )
    .map((block, index) => ({
      blockId:
        text(block?.blockId) ||
        `BLOCK_${index + 1}`,

      targetId:
        text(block?.targetId) ||
        text(
          block?.exitAtTargetId
        ) ||
        `T${index + 1}`,

      contracts:
        Math.max(
          0,
          Math.floor(
            num(
              block?.contracts
            ) || 0
          )
        ),

      targetPrice:
        num(
          block?.targetPrice
        ),

      afterExitAction:
        upper(
          block?.afterExitAction
        ) || null,
    }))
    .filter(
      (block) =>
        block.contracts > 0 &&
        block.targetPrice !== null &&
        block.targetPrice > 0
    );
}

async function postLifecycle({
  adminSecret,
  body,
}) {
  const url =
    `${coreBaseUrl()}/api/trading/paper/execute-lifecycle`;

  const controller =
    new AbortController();

  const timeout =
    setTimeout(
      () => controller.abort(),
      15000
    );

  let response;
  let raw = "";

  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        accept:
          "application/json",
        "content-type":
          "application/json",
        "x-engine8-admin-secret":
          adminSecret,
      },
      body:
        JSON.stringify(body),
      signal:
        controller.signal,
    });

    raw =
      await response.text();
  } catch (error) {
    clearTimeout(timeout);

    return {
      ok: false,
      error:
        "LIFECYCLE_ROUTE_REQUEST_FAILED",
      detail:
        String(
          error?.message ||
          error
        ),
    };
  } finally {
    clearTimeout(timeout);
  }

  let payload = null;

  try {
    payload =
      raw
        ? JSON.parse(raw)
        : null;
  } catch {
    payload = null;
  }

  if (
    !response?.ok ||
    payload?.ok !== true
  ) {
    return {
      ok: false,
      error:
        "LIFECYCLE_ROUTE_REJECTED",
      httpStatus:
        response?.status ??
        null,
      payload,
      raw:
        payload
          ? null
          : raw.slice(0, 1500),
    };
  }

  return {
    ok: true,
    payload,
  };
}

async function manageTrade({
  trade,
  bars,
  adminSecret,
  line = null,
}) {
  const eligibility =
    eligibleTrade(trade);

  if (!eligibility.ok) {
    return {
      tradeId:
        trade?.tradeId ??
        null,
      status:
        "SKIPPED_INELIGIBLE_TRADE",
      reasons:
        eligibility.reasons,
      actions: [],
    };
  }

  const {
    identity,
    plan,
  } = eligibility;

  const direction =
    upper(identity.direction);

  const entryPrice =
    num(trade?.entry?.price);

  let lockArmed =
    breakevenArmed(trade);

  let effectiveStop =
    lockArmed
      ? entryPrice
      : num(
          plan
            ?.officialStopPrice
        );

  let bestFavorable = 0;

  if (
    entryPrice === null ||
    effectiveStop === null
  ) {
    return {
      tradeId:
        identity.tradeId,
      status:
        "SKIPPED_INVALID_ENTRY_OR_STOP",
      reasons: [
        "ENTRY_OR_STOP_MISSING",
      ],
      actions: [],
    };
  }

  const blocks =
    normalizeBlocks(plan);

  if (!(blocks.length === 3 || (blocks.length === 1 && isSingleContractTrade(trade)))) {
    return {
      tradeId:
        identity.tradeId,
      status:
        "SKIPPED_INVALID_THREE_BLOCK_PLAN",
      reasons: [
        "NORMALIZED_BLOCK_COUNT_NOT_THREE",
      ],
      actions: [],
    };
  }

  const exited =
    exitedBlockIds(trade);

  let remaining =
    Math.floor(
      num(
        trade?.qty
          ?.remainingQty
      ) || 0
    );

  let lastEventMs =
    latestTradeEventMs(
      trade
    );

  if (lastEventMs === null) {
    return {
      tradeId:
        identity.tradeId,
      status:
        "SKIPPED_MISSING_EVENT_TIME",
      reasons: [
        "ENTRY_OR_EVENT_TIME_MISSING",
      ],
      actions: [],
    };
  }

  const startMs =
    nextFullMinuteMs(
      lastEventMs
    );

  const eligibleBars =
    bars.filter(
      (bar) =>
        bar.timeMs >=
        startMs
    );

  if (
    eligibleBars.length === 0
  ) {
    return {
      tradeId:
        identity.tradeId,
      status:
        "NO_NEW_COMPLETE_BAR_EVIDENCE",
      reasons: [],
      actions: [],
    };
  }

  const earliestBarMs =
    bars[0]?.timeMs ??
    null;

  if (
    earliestBarMs !== null &&
    startMs <
      earliestBarMs
  ) {
    return {
      tradeId:
        identity.tradeId,
      status:
        "INSUFFICIENT_1M_BAR_COVERAGE",
      reasons: [
        "MANAGEMENT_WINDOW_PRECEDES_AVAILABLE_BARS",
      ],
      actions: [],
    };
  }

  const entryMs =
    isoMs(trade?.entry?.time);

  for (const bar of bars) {
    if (
      entryMs !== null &&
      bar.timeMs >= entryMs &&
      bar.timeMs < startMs
    ) {
      bestFavorable = Math.max(
        bestFavorable,
        favorablePoints({ direction, entryPrice, bar })
      );
    }
  }

  // Before P1: halfway-to-P1 breakeven (owner rule Dec 5). After P1: 50% profit lock.
  const officialStop = num(plan?.officialStopPrice);
  const target1Price =
    blocks.find((block) => block.blockId === "BLOCK_1")?.targetPrice ?? null;
  // Once armed, breakeven is durable (survives the 1m bar window) and alerted once.
  // It applies only to bars AFTER the arming bar: replaying older bars never backdates it.
  let armedAfterMs = halfwayBreakevenArmedAfterMs(identity.tradeId);
  // currentBarMs = the bar this stop will be checked against; triggerBarMs = the latest
  // bar whose extreme is included in bestFavorable.
  const stopBeforeTarget1 = async (currentBarMs, triggerBarMs) => {
    const stop = preTarget1Stop({
      direction,
      entryPrice,
      officialStopPrice: officialStop,
      target1Price,
      bestFavorablePoints: bestFavorable,
      alreadyArmed:
        armedAfterMs !== null &&
        currentBarMs !== null &&
        currentBarMs > armedAfterMs,
    });
    if (armedAfterMs === null && stop === entryPrice && stop !== officialStop) {
      armedAfterMs = triggerBarMs;
      await armHalfwayBreakeven({
        tradeId: identity.tradeId,
        direction,
        entryPrice,
        target1Price,
        barTime: triggerBarMs === null ? null : new Date(triggerBarMs).toISOString(),
      });
    }
    return stop;
  };

  if (lockArmed) {
    effectiveStop = profitLockStop({
      direction,
      entryPrice,
      bestFavorablePoints: bestFavorable,
    });
  } else if (officialStop !== null) {
    // Pre-loop stop is checked against the first new bar; it includes every bar before it.
    effectiveStop = await stopBeforeTarget1(
      eligibleBars[0]?.timeMs ?? null,
      (eligibleBars[0]?.timeMs ?? startMs) - 60000
    );
  }

  const actions = [];
  let previousBar = null;

  for (
    const bar of
    eligibleBars
  ) {
    if (remaining <= 0) {
      break;
    }

    // Profit lock: the previous bar's extreme moves the stop for this bar.
    if (previousBar) {
      bestFavorable = Math.max(
        bestFavorable,
        favorablePoints({ direction, entryPrice, bar: previousBar })
      );
      if (lockArmed) {
        effectiveStop = profitLockStop({
          direction,
          entryPrice,
          bestFavorablePoints: bestFavorable,
        });
      } else if (officialStop !== null) {
        effectiveStop = await stopBeforeTarget1(bar.timeMs, previousBar.timeMs);
      }
    }
    previousBar = bar;

    const pendingBlocks =
      blocks.filter(
        (block) =>
          !exited.has(
            block.blockId
          )
      );

    const touchedBlocks =
      pendingBlocks.filter(
        (block) =>
          targetTouched({
            direction,
            target:
              block.targetPrice,
            bar,
          })
      );

    const stopHit =
      stopTouched({
        direction,
        stop:
          effectiveStop,
        bar,
      });

    const stopAtOpen =
      stopGapAtOpen({
        direction,
        stop:
          effectiveStop,
        bar,
      });

    const targetsAtOpen =
      touchedBlocks.filter(
        (block) =>
          targetGapAtOpen({
            direction,
            target:
              block.targetPrice,
            bar,
          })
      );

    if (
      stopHit &&
      touchedBlocks.length > 0 &&
      !stopAtOpen &&
      targetsAtOpen.length === 0
    ) {
      return {
        tradeId:
          identity.tradeId,
        status:
          "AMBIGUOUS_STOP_TARGET_SAME_1M_BAR",
        reasons: [
          "INTRABAR_ORDER_UNKNOWN",
        ],
        ambiguousBar: {
          time:
            new Date(
              bar.timeMs
            ).toISOString(),
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          effectiveStop,
          touchedTargets:
            touchedBlocks.map(
              (block) => ({
                blockId:
                  block.blockId,
                targetId:
                  block.targetId,
                targetPrice:
                  block.targetPrice,
              })
            ),
        },
        actions,
      };
    }

    if (stopAtOpen) {
      const result =
        await postLifecycle({
          adminSecret,
          body: {
            action: "EXIT",
            lifecycleEventId:
              lockedStopLabels(effectiveStop, entryPrice, lockArmed).lifecycleEventId,
            ...identity,
            fillQuantity:
              remaining,
            fillPrice:
              bar.open,
            remainingQuantity:
              0,
            managementAction:
              "CLOSE_REMAINDER",
            exitReason:
              "STOP_EXIT",
            stopReason:
              lockedStopLabels(effectiveStop, entryPrice, lockArmed).stopReason,
          },
        });

      actions.push({
        type:
          "STOP_EXIT",
        barTime:
          new Date(
            bar.timeMs
          ).toISOString(),
        fillPrice:
          bar.open,
        quantity:
          remaining,
        result,
      });

      if (!result.ok) {
        return {
          tradeId:
            identity.tradeId,
          status:
            "LIFECYCLE_EXECUTION_ERROR",
          reasons: [
            result.error,
          ],
          actions,
        };
      }

      remaining = 0;
      break;
    }

    if (
      touchedBlocks.length > 0
    ) {
      const ordered =
        pendingBlocks.filter(
          (block) =>
            touchedBlocks.some(
              (hit) =>
                hit.blockId ===
                block.blockId
            )
        );

      for (
        const block of
        ordered
      ) {
        if (
          remaining <= 0 ||
          exited.has(
            block.blockId
          )
        ) {
          continue;
        }

        const quantity =
          Math.min(
            block.contracts,
            remaining
          );

        const remainingAfter =
          Math.max(
            0,
            remaining -
            quantity
          );

        const action =
          remainingAfter === 0 ||
          block.afterExitAction ===
            "CLOSE_REMAINDER"
            ? "EXIT"
            : "REDUCE";

        const result =
          await postLifecycle({
            adminSecret,
            body: {
              action,
              lifecycleEventId:
                `AUTO_${block.blockId}_TARGET_EXIT`,
              ...identity,
              fillQuantity:
                quantity,
              fillPrice:
                block.targetPrice,
              remainingQuantity:
                remainingAfter,
              targetId:
                block.targetId,
              blockId:
                block.blockId,
              managementAction:
                block
                  .afterExitAction,
              exitReason:
                "TARGET_EXIT",
              stopReason:
                null,
            },
          });

        actions.push({
          type:
            "TARGET_EXIT",
          barTime:
            new Date(
              bar.timeMs
            ).toISOString(),
          blockId:
            block.blockId,
          targetId:
            block.targetId,
          fillPrice:
            block.targetPrice,
          quantity,
          action,
          result,
        });

        if (!result.ok) {
          return {
            tradeId:
              identity.tradeId,
            status:
              "LIFECYCLE_EXECUTION_ERROR",
            reasons: [
              result.error,
            ],
            actions,
          };
        }

        exited.add(
          block.blockId
        );

        remaining =
          num(
            result?.payload
              ?.journalRemainingQty ??
            result?.payload
              ?.remainingQty
          ) ??
          remainingAfter;

        if (
          block.afterExitAction ===
          "MOVE_STOP_TO_BREAKEVEN"
        ) {
          // Breakeven now; the 50% lock tightens from the next bar.
          lockArmed = true;
          effectiveStop =
            entryPrice;
        }

        if (remaining <= 0) {
          break;
        }
      }

      // If targets were already satisfied at the bar open,
      // they are known to precede a later intrabar stop.
      if (
        remaining > 0 &&
        targetsAtOpen.length > 0 &&
        stopTouched({
          direction,
          stop:
            effectiveStop,
          bar,
        })
      ) {
        const result =
          await postLifecycle({
            adminSecret,
            body: {
              action: "EXIT",
              lifecycleEventId:
              lockedStopLabels(effectiveStop, entryPrice, lockArmed).lifecycleEventId,
              ...identity,
              fillQuantity:
                remaining,
              fillPrice:
                effectiveStop,
              remainingQuantity:
                0,
              managementAction:
                "CLOSE_REMAINDER",
              exitReason:
                "STOP_EXIT",
              stopReason:
              lockedStopLabels(effectiveStop, entryPrice, lockArmed).stopReason,
            },
          });

        actions.push({
          type:
            "STOP_EXIT_AFTER_OPEN_TARGET",
          barTime:
            new Date(
              bar.timeMs
            ).toISOString(),
          fillPrice:
            effectiveStop,
          quantity:
            remaining,
          result,
        });

        if (!result.ok) {
          return {
            tradeId:
              identity.tradeId,
            status:
              "LIFECYCLE_EXECUTION_ERROR",
            reasons: [
              result.error,
            ],
            actions,
          };
        }

        remaining = 0;
        break;
      }

      continue;
    }

    if (stopHit) {
      const fillPrice =
        effectiveStop;

      const result =
        await postLifecycle({
          adminSecret,
          body: {
            action: "EXIT",
            lifecycleEventId:
              lockedStopLabels(effectiveStop, entryPrice, lockArmed).lifecycleEventId,
            ...identity,
            fillQuantity:
              remaining,
            fillPrice,
            remainingQuantity:
              0,
            managementAction:
              "CLOSE_REMAINDER",
            exitReason:
              "STOP_EXIT",
            stopReason:
              lockedStopLabels(effectiveStop, entryPrice, lockArmed).stopReason,
          },
        });

      actions.push({
        type:
          "STOP_EXIT",
        barTime:
          new Date(
            bar.timeMs
          ).toISOString(),
        fillPrice,
        quantity:
          remaining,
        result,
      });

      if (!result.ok) {
        return {
          tradeId:
            identity.tradeId,
        status:
            "LIFECYCLE_EXECUTION_ERROR",
          reasons: [
            result.error,
          ],
          actions,
        };
      }

      remaining = 0;
      break;
    }
  }

  // The 30-minute ES Master line turned against this trade (Brian Dec 30 2026 14:21): get out, all contracts, at the last closed
  // 1-minute close. Stops and targets the bars already show come first. Same rule as v2 (R15). docs/engines/ENGINE3.md §0.
  if (remaining > 0 && lineAgainstTrade(line, { direction, entryMs })) {
    const last = eligibleBars[eligibleBars.length - 1];
    const result = await postLifecycle({
      adminSecret,
      body: { action: "EXIT", lifecycleEventId: "AUTO_LINE_TURNED_EXIT", ...identity, fillQuantity: remaining, fillPrice: last.close,
        remainingQuantity: 0, managementAction: "CLOSE_REMAINDER", exitReason: "LINE_TURNED_EXIT", stopReason: null },
    });
    actions.push({ type: "LINE_TURNED_EXIT", lineColor: line.color, barTime: new Date(last.timeMs).toISOString(), fillPrice: last.close, quantity: remaining, result });
    if (!result.ok) return { tradeId: identity.tradeId, status: "LIFECYCLE_EXECUTION_ERROR", reasons: [result.error], actions };
    remaining = 0;
  }

  return {
    tradeId:
      identity.tradeId,
    status:
      actions.length > 0
        ? "LIFECYCLE_ACTIONS_EXECUTED"
        : "NO_MANAGEMENT_LEVEL_TOUCHED",
    reasons: [],
    remainingQty:
      remaining,
    effectiveStop,
    // The profit-lock stop PAPER will use on the NEXT bar (includes the last processed
    // bar's extreme). Used only for the owner's MOVE STOP alert; trading is unchanged.
    nextProfitLockStop:
      lockArmed && remaining > 0 && previousBar
        ? profitLockStop({
            direction,
            entryPrice,
            bestFavorablePoints: Math.max(
              bestFavorable,
              favorablePoints({ direction, entryPrice, bar: previousBar })
            ),
          })
        : null,
    actions,
  };
}

// Ironbeam kill switch (#629) runs first, before any skip/fail can exit this job.
// Does nothing unless IRONBEAM_KILL_SWITCH=1.
await runIronbeamKillSwitch().catch(() => null);

// Save every Ironbeam fill to disk before the 15:00 AZ break hides it (owner Dec 11). Read-only,
// at most every 2 minutes per account, capped at 20 s so it never holds up PAPER management.
await Promise.race([
  recordIronbeamFills().catch(() => null),
  new Promise((resolve) => setTimeout(resolve, 20_000).unref()),
]);

// Ironbeam calls never hold up the engine pipeline for long (Sentinel #630 item 8).
function boundedIronbeamSync(args) {
  return Promise.race([
    syncIronbeamMirrors(args).catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve([{ status: "IRONBEAM_SYNC_TIME_LIMIT" }]), 45_000).unref()),
  ]);
}

const {
  adminSecret,
} = validateEnvironment();

const session =
  evaluateEsFuturesSession(
    new Date()
  );

if (
  session?.sessionState !==
  "OPEN"
) {
  skip(
    "ES_FUTURES_SESSION_NOT_OPEN",
    {
      sessionState:
        session?.sessionState ??
        null,
      exchangeTimezone:
        session?.exchangeTimezone ??
        null,
      exchangeDate:
        session?.exchangeDate ??
        null,
      exchangeTime:
        session?.exchangeTime ??
        null,
      arizonaDate:
        session?.arizonaDate ??
        null,
      arizonaTime:
        session?.arizonaTime ??
        null,
    }
  );
}

const tradesResult =
  await listTrades({
    symbol: SYMBOL,
    strategyId: STRATEGY_ID,
    status: "OPEN",
    accountMode: "PAPER",
  });

if (
  tradesResult?.ok !== true
) {
  fail(
    "ENGINE10_OPEN_TRADES_READ_FAILED",
    tradesResult
  );
}

const allOpenTrades =
  Array.isArray(
    tradesResult?.trades
  )
    ? tradesResult.trades
    : [];

// Engine 9 handover (owner Dec 22): when the new Engine 9 cannot manage a trade, the step runs this job
// with ENGINE9_V1_ONLY_TRADE_IDS so the old Engine 9 manages exactly those trades. Unset = all trades.
const onlyTradeIds = String(process.env.ENGINE9_V1_ONLY_TRADE_IDS || "")
  .split(",")
  .map((x) => x.trim())
  .filter(Boolean);
const openTrades = onlyTradeIds.length
  ? allOpenTrades.filter((t) => onlyTradeIds.includes(t?.tradeId))
  : allOpenTrades;

if (openTrades.length === 0) {
  // Ironbeam mirror (#629): still reconcile / kill-switch when PAPER is flat.
  // Does nothing unless an Ironbeam account switch is on.
  await boundedIronbeamSync({ paperStops: {} });
  skip(
    "NO_OPEN_STRATEGY1_PAPER_TRADES"
  );
}

const bars =
  await readMinuteBars();

// The 30-minute ES Master line now. Not known = no exit because of it.
const line = esMasterLineAt(await readEsMasterRows(), Math.floor(Date.now() / (30 * 60000)) * 30 * 60000);

const results = [];

for (const trade of openTrades) {
  results.push(
    await manageTrade({
      trade,
      bars,
      adminSecret,
      line,
    })
  );
}

// Owner request (Dec 5): phone "MOVE STOP" alert when the 50% profit lock tightens the
// stop by >= 2 pts, so his hand-placed Schwab trade can follow PAPER.
for (const [index, result] of results.entries()) {
  const trade = openTrades[index];
  await maybeAlertProfitLockMove({
    tradeId: result?.tradeId ?? trade?.tradeId,
    direction: upper(trade?.direction ?? trade?.identity?.direction),
    entryPrice: num(trade?.entry?.price),
    stop: num(result?.nextProfitLockStop),
    remainingQty: num(result?.remainingQty),
  });
}

// Ironbeam mirror (#629): the real/demo stops follow this cycle's PAPER stop, only tighter.
const ironbeamPaperStops = {};
for (const [index, result] of results.entries()) {
  const key = openTrades[index]?.entry?.idempotencyKey;
  // Tightest of this bar's PAPER stop and the profit-lock stop PAPER uses on the next bar,
  // so the real stop never runs one bar behind (same level as the owner's MOVE STOP text).
  const stops = [num(result?.effectiveStop), num(result?.nextProfitLockStop)].filter((v) => v !== null);
  const dir = upper(openTrades[index]?.direction ?? openTrades[index]?.identity?.direction);
  const tightest = stops.length === 0 ? null : dir === "SHORT" ? Math.min(...stops) : Math.max(...stops);
  if (key && tightest !== null) {
    ironbeamPaperStops[key] = {
      stop: tightest,
      paperStatus: num(result?.remainingQty) === 0 ? "CLOSED" : "OPEN",
    };
  }
}
const ironbeam =
  await boundedIronbeamSync({ paperStops: ironbeamPaperStops });

const hasError =
  results.some(
    (result) =>
      [
        "LIFECYCLE_EXECUTION_ERROR",
        "AMBIGUOUS_STOP_TARGET_SAME_1M_BAR",
        "INSUFFICIENT_1M_BAR_COVERAGE",
      ].includes(
        result?.status
      )
  );

console.log(
  JSON.stringify(
    {
      ok: !hasError,
      status:
        hasError
          ? "AUTO_PAPER_LIFECYCLE_ATTENTION_REQUIRED"
          : "AUTO_PAPER_LIFECYCLE_OK",
      openTradeCount:
        openTrades.length,
      results,
      ironbeam,
      safety: {
        paperOnly: true,
        liveExecutionAllowed:
          false,
        noSchwabCall: true,
      },
      evaluatedAt: nowIso(),
    },
    null,
    2
  )
);

process.exit(
  hasError
    ? 1
    : 0
);
