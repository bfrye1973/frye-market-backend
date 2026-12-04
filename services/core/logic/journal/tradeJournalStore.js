import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { classifyRealCampaignAtEntry, brokerIdentityPartition } from "./realAccountClassification.js";
import { assertJournalWritable } from "./journalMaintenanceGuard.js";
import {
  buildStructuralContextAtEntry,
} from "../accounts/buildStructuralEntryContext.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, "../../data");

const JOURNAL_DIR =
  process.env.TRADE_JOURNAL_DIR ||
  "/var/data/replay/journal";

const JOURNAL_FILE = path.resolve(
  JOURNAL_DIR,
  "trade-journal.json"
);

const SNAPSHOT_FILE = path.resolve(
  DATA_DIR,
  "strategy-snapshot.json"
);

const ES_SNAPSHOT_FILE = path.resolve(
  DATA_DIR,
  "strategy-snapshot-es.json"
);
function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(JOURNAL_DIR)) {
    fs.mkdirSync(JOURNAL_DIR, { recursive: true });
  }
}

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;

    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    return parsed;
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  if(path.resolve(file)===JOURNAL_FILE)assertJournalWritable(JOURNAL_DIR);
  ensureDataDir();

  const tempFile = `${file}.tmp`;

  fs.writeFileSync(tempFile, JSON.stringify(data, null, 2));
  // Recheck immediately before the rename so a maintenance lock appearing
  // during serialization cannot be bypassed by an already-started write.
  if(path.resolve(file)===JOURNAL_FILE){
    try { assertJournalWritable(JOURNAL_DIR); }
    catch(error) {
      try { fs.unlinkSync(tempFile); } catch {}
      throw error;
    }
  }
  fs.renameSync(tempFile, file);
}

function nowIso() {
  return new Date().toISOString();
}

function clone(value) {
  if (value === null || value === undefined) return value;
  return JSON.parse(JSON.stringify(value));
}

function firstDefined(...values) {
  return values.find(
    (value) =>
      value !== undefined &&
      value !== null &&
      value !== ""
  );
}

function toUpper(value) {
  return String(value || "").trim().toUpperCase();
}

function normalizeId(value) {
  const normalized = String(value || "").trim();
  return normalized || null;
}

function normalizeSymbol(value) {
  return String(value || "").trim().toUpperCase();
}

const REAL_FUTURES_MONTHS = {
  F: "JAN",
  G: "FEB",
  H: "MAR",
  J: "APR",
  K: "MAY",
  M: "JUN",
  N: "JUL",
  Q: "AUG",
  U: "SEP",
  V: "OCT",
  X: "NOV",
  Z: "DEC",
};

function normalizeRealBrokerSymbol(value) {
  return normalizeId(value)
    ? normalizeSymbol(value)
    : null;
}

function parseRealFuturesContractIdentity({
  brokerSymbol = null,
  instrumentRoot = null,
  futuresContractCode = null,
  contractMonthCode = null,
  contractMonth = null,
  contractYear = null,
} = {}) {
  const normalizedBrokerSymbol =
    normalizeRealBrokerSymbol(brokerSymbol);

  const explicitCode =
    normalizeId(futuresContractCode)
      ? normalizeSymbol(futuresContractCode)
          .replace(/^\//, "")
          .replace(/:.*$/, "")
      : null;

  const strippedBrokerSymbol =
    normalizedBrokerSymbol
      ? normalizedBrokerSymbol
          .replace(/^\//, "")
          .replace(/:.*$/, "")
      : null;

  const code =
    explicitCode ||
    strippedBrokerSymbol ||
    null;

  const match =
    code?.match(
      /^([A-Z0-9]+?)([FGHJKMNQUVXZ])(\d{1,2})$/
    ) || null;

  const parsedRoot =
    match?.[1] || null;

  const parsedMonthCode =
    match?.[2] || null;

  const parsedYearText =
    match?.[3] || null;

  const normalizedRoot =
    normalizeRealInstrumentRoot(
      normalizedBrokerSymbol,
      firstDefined(
        instrumentRoot,
        parsedRoot
      )
    );

  const normalizedMonthCode =
    toUpper(
      firstDefined(
        contractMonthCode,
        parsedMonthCode
      )
    ) || null;

  const normalizedMonth =
    toUpper(
      firstDefined(
        contractMonth,
        REAL_FUTURES_MONTHS[
          normalizedMonthCode
        ]
      )
    ) || null;

  let normalizedYear =
    toNumberOrNull(
      contractYear
    );

  if (
    normalizedYear === null &&
    parsedYearText
  ) {
    if (parsedYearText.length === 2) {
      normalizedYear =
        2000 +
        Number(parsedYearText);
    } else {
      normalizedYear =
        Number(parsedYearText);
    }
  }

  const normalizedCode =
    match
      ? `${match[1]}${match[2]}${match[3]}`
      : explicitCode;

  return {
    brokerSymbol:
      normalizedBrokerSymbol,

    instrumentRoot:
      normalizedRoot,

    futuresContractCode:
      normalizedCode,

    contractMonthCode:
      normalizedMonthCode,

    contractMonth:
      normalizedMonth,

    contractYear:
      normalizedYear,
  };
}

function getRealTradeFuturesContractCode(trade) {
  const explicit =
    normalizeId(
      firstDefined(
        trade?.futuresContractCode,
        trade?.realBroker?.futuresContractCode,
        trade?.brokerImport?.futuresContractCode
      )
    );

  if (explicit) {
    return normalizeSymbol(explicit);
  }

  return parseRealFuturesContractIdentity({
    brokerSymbol:
      firstDefined(
        trade?.brokerSymbol,
        trade?.realBroker?.brokerSymbol,
        trade?.brokerImport?.brokerSymbol
      ),

    instrumentRoot:
      firstDefined(
        trade?.normalizedInstrumentRoot,
        trade?.instrumentRoot,
        trade?.symbol
      ),
  }).futuresContractCode;
}

function getRealLotFuturesContractCode(
  lot,
  fallbackContractCode = null
) {
  const explicit =
    normalizeId(
      lot?.futuresContractCode
    );

  if (explicit) {
    return normalizeSymbol(explicit);
  }

  const parsed =
    parseRealFuturesContractIdentity({
      brokerSymbol:
        lot?.brokerSymbol,
    }).futuresContractCode;

  if (parsed) {
    return normalizeSymbol(parsed);
  }

  const fallback =
    normalizeId(
      fallbackContractCode
    );

  return fallback
    ? normalizeSymbol(fallback)
    : null;
}

function toNumberOrNull(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function round2(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;

  return Math.round(number * 100) / 100;
}

function strategyTimeframe(strategyId, explicitTimeframe) {
  const explicit = String(explicitTimeframe || "").trim();
  if (explicit) return explicit;

  const id = String(strategyId || "").trim();
  return id.split("@")[1] || "";
}

function directionFromSide(side) {
  const normalized = toUpper(side);

  if (
    normalized === "BUY" ||
    normalized === "BUY_TO_OPEN"
  ) {
    return "LONG";
  }

  if (
    normalized === "SELL_SHORT" ||
    normalized === "SELL_TO_OPEN"
  ) {
    return "SHORT";
  }

  return null;
}

function directionFromPayload(ticket, order, result) {
  const direct = toUpper(
    firstDefined(
      order?.direction,
      result?.direction,
      ticket?.direction,
      ticket?.sourceSignal?.direction
    )
  );

  if (direct === "LONG" || direct === "SHORT") {
    return direct;
  }

  const bias = String(ticket?.engine5?.bias || "")
    .trim()
    .toLowerCase();

  if (bias === "long") return "LONG";
  if (bias === "short") return "SHORT";

  return (
    directionFromSide(ticket?.side) ||
    directionFromSide(order?.side) ||
    directionFromSide(result?.side) ||
    "UNKNOWN"
  );
}

function accountModeFromPayload(ticket, order, result) {
  const paper =
    order?.paper === true ||
    result?.paper === true ||
    ticket?.paper !== false;

  return paper ? "PAPER" : "LIVE";
}

function getAction(ticket, order, result) {
  const action = toUpper(
    firstDefined(
      result?.eventType,
      order?.eventType,
      ticket?.eventType,
      result?.action,
      order?.action,
      ticket?.action
    )
  );

  if (action === "ENTRY_FILLED") return "NEW_ENTRY";
  if (action === "PARTIAL_CLOSE") return "REDUCE";
  if (action === "FULL_CLOSE") return "EXIT";

  if (action) return action;

  const side = toUpper(
    firstDefined(
      ticket?.side,
      order?.side,
      result?.side
    )
  );

  const exitLike =
    side.includes("SELL") ||
    side.includes("CLOSE") ||
    side.includes("EXIT");

  return exitLike ? "EXIT" : "NEW_ENTRY";
}

function getFillStatus(ticket, order, result) {
  return toUpper(
    firstDefined(
      result?.fillStatus,
      order?.fillStatus,
      ticket?.fillStatus,
      result?.status,
      order?.status,
      ticket?.status
    )
  );
}

function getEventTime(ticket, order, result) {
  return (
    firstDefined(
      result?.fillTime,
      order?.fillTime,
      ticket?.fillTime,
      result?.filledAt,
      order?.filledAt,
      ticket?.filledAt,
      result?.ts,
      order?.ts,
      ticket?.ts
    ) || nowIso()
  );
}

function getExecutionPrice(ticket, order, result) {
  return (
    toNumberOrNull(result?.fillPrice) ??
    toNumberOrNull(order?.fillPrice) ??
    toNumberOrNull(ticket?.fillPrice) ??
    toNumberOrNull(result?.avgPrice) ??
    toNumberOrNull(order?.avgPrice) ??
    toNumberOrNull(ticket?.avgPrice) ??
    toNumberOrNull(result?.option?.midPrice) ??
    toNumberOrNull(order?.option?.midPrice) ??
    toNumberOrNull(ticket?.option?.midPrice) ??
    toNumberOrNull(order?.intendedMidpoint) ??
    toNumberOrNull(ticket?.entry?.intendedMidpoint) ??
    null
  );
}

function getFillQuantity(ticket, order, result) {
  return (
    toNumberOrNull(result?.fillQuantity) ??
    toNumberOrNull(order?.fillQuantity) ??
    toNumberOrNull(ticket?.fillQuantity) ??
    toNumberOrNull(result?.filledQty) ??
    toNumberOrNull(order?.filledQty) ??
    toNumberOrNull(ticket?.filledQty) ??
    toNumberOrNull(result?.qty) ??
    toNumberOrNull(order?.qty) ??
    toNumberOrNull(ticket?.qty) ??
    0
  );
}

function getReportedRemainingQuantity(ticket, order, result) {
  return (
    toNumberOrNull(result?.remainingQuantity) ??
    toNumberOrNull(order?.remainingQuantity) ??
    toNumberOrNull(ticket?.remainingQuantity) ??
    toNumberOrNull(result?.remainingQty) ??
    toNumberOrNull(order?.remainingQty) ??
    toNumberOrNull(ticket?.remainingQty) ??
    null
  );
}

function getCanonicalIdentity(ticket, order, result) {
  const sourceSignal =
    ticket?.sourceSignal ||
    order?.sourceSignal ||
    result?.sourceSignal ||
    {};

  return {
    executionId: normalizeId(
      firstDefined(
        result?.executionId,
        order?.executionId,
        ticket?.executionId
      )
    ),

    idempotencyKey: normalizeId(
      firstDefined(
        result?.idempotencyKey,
        order?.idempotencyKey,
        ticket?.idempotencyKey
      )
    ),

    orderId: normalizeId(
      firstDefined(
        result?.orderId,
        order?.orderId,
        ticket?.orderId
      )
    ),

    tradeId: normalizeId(
      firstDefined(
        result?.tradeId,
        order?.tradeId,
        ticket?.tradeId,
        result?.journal?.tradeId
      )
    ),

    planId: normalizeId(
      firstDefined(
        result?.planId,
        order?.planId,
        ticket?.planId,
        sourceSignal?.planId
      )
    ),

    candidateId: normalizeId(
      firstDefined(
        result?.candidateId,
        order?.candidateId,
        ticket?.candidateId,
        sourceSignal?.candidateId
      )
    ),

    zoneId: normalizeId(
      firstDefined(
        result?.zoneId,
        order?.zoneId,
        ticket?.zoneId,
        sourceSignal?.zoneId
      )
    ),

    laneId: normalizeId(
      firstDefined(
        result?.laneId,
        order?.laneId,
        ticket?.laneId,
        sourceSignal?.laneId,
        result?.strategy1Provenance?.laneId,
        order?.strategy1Provenance?.laneId,
        ticket?.strategy1Provenance?.laneId
      )
    ),

    setupClass: normalizeId(
      firstDefined(
        result?.setupClass,
        order?.setupClass,
        ticket?.setupClass,
        sourceSignal?.setupClass,
        result?.strategy1Provenance?.setupClass,
        order?.strategy1Provenance?.setupClass,
        ticket?.strategy1Provenance?.setupClass
      )
    ),

    setupGrade: normalizeId(
      firstDefined(
        result?.setupGrade,
        order?.setupGrade,
        ticket?.setupGrade,
        sourceSignal?.setupGrade,
        result?.strategy1Provenance?.setupGrade,
        order?.strategy1Provenance?.setupGrade,
        ticket?.strategy1Provenance?.setupGrade
      )
    ),

    identitySetupKey: normalizeId(
      firstDefined(
        result?.identitySetupKey,
        order?.identitySetupKey,
        ticket?.identitySetupKey,
        sourceSignal?.identitySetupKey,
        result?.strategy1Provenance?.identitySetupKey,
        order?.strategy1Provenance?.identitySetupKey,
        ticket?.strategy1Provenance?.identitySetupKey
      )
    ),

    candidateIdentityVersion: normalizeId(
      firstDefined(
        result?.candidateIdentityVersion,
        order?.candidateIdentityVersion,
        ticket?.candidateIdentityVersion,
        sourceSignal?.candidateIdentityVersion,
        result?.strategy1Provenance?.candidateIdentityVersion,
        order?.strategy1Provenance?.candidateIdentityVersion,
        ticket?.strategy1Provenance?.candidateIdentityVersion
      )
    ),

    strategyId: normalizeId(
      firstDefined(
        result?.strategyId,
        order?.strategyId,
        ticket?.strategyId,
        sourceSignal?.strategyId
      )
    ),

    symbol: normalizeSymbol(
      firstDefined(
        result?.symbol,
        order?.symbol,
        ticket?.symbol,
        sourceSignal?.symbol
      )
    ),

    direction: directionFromPayload(ticket, order, result),

    setupType: normalizeId(
      firstDefined(
        result?.setupType,
        order?.setupType,
        ticket?.setupType,
        sourceSignal?.setupType
      )
    ),

    snapshotTime: normalizeId(
      firstDefined(
        result?.snapshotTime,
        order?.snapshotTime,
        ticket?.snapshotTime,
        sourceSignal?.snapshotTime
      )
    ),
  };
}

function getStrategy1Provenance(ticket, order, result) {
  const source =
    result?.strategy1Provenance ||
    order?.strategy1Provenance ||
    ticket?.strategy1Provenance ||
    ticket?.sourceSignal?.strategy1Provenance ||
    null;

  if (!source || typeof source !== "object") {
    return null;
  }

  return clone(source);
}

function readStrategySnapshot(symbol = null) {
  const normalized = normalizeSymbol(symbol);
  // ES/MES execution provenance must come from ES strategy truth, never a
  // retired SPY snapshot or stale historical fallback.
  const target =
    normalized === "ES" || normalized === "MES"
      ? ES_SNAPSHOT_FILE
      : SNAPSHOT_FILE;
  return readJson(target, {
    ok: false,
    now: nowIso(),
    strategies: {},
  });
}

function readStructuralEntrySnapshot(symbol = null) {
  const normalized =
    normalizeSymbol(symbol);

  const preferred =
    normalized === "ES" ||
    normalized === "MES"
      ? ES_SNAPSHOT_FILE
      : SNAPSHOT_FILE;

  const snapshot =
    readJson(preferred, null);

  if (
    snapshot &&
    typeof snapshot === "object"
  ) {
    return snapshot;
  }

  // Owner retired SPY snapshots. Never substitute stale SPY strategy
  // context for an ES/MES trade when the ES snapshot is unavailable.
  // Return explicit unavailability instead; historical trade journal is intact.
  if (
    preferred !== SNAPSHOT_FILE
  ) {
    return {
      ok: false,
      now: null,
      strategies: {},
      reason: "ES_SNAPSHOT_UNAVAILABLE",
    };
  }

  return {
    ok: false,
    now: null,
    strategies: {},
  };
}

function activeZoneFromStrategyNode(strategyNode) {
  const zone =
    strategyNode?.confluence?.context?.activeZone ||
    strategyNode?.engine15Decision?.activeZone ||
    strategyNode?.context?.active?.negotiated ||
    strategyNode?.context?.active?.institutional ||
    strategyNode?.context?.active?.shelf ||
    null;

  if (!zone) return null;

  return {
    id: normalizeId(zone?.id),
    lo: toNumberOrNull(zone?.lo),
    hi: toNumberOrNull(zone?.hi),
    mid: toNumberOrNull(zone?.mid),
    strength: zone?.strength ?? null,
    source: zone?.source ?? null,
  };
}

function zoneTypeFromStrategyNode(strategyNode) {
  return (
    strategyNode?.confluence?.context?.activeZone?.zoneType ||
    strategyNode?.context?.zoneType ||
    (strategyNode?.context?.active?.negotiated
      ? "NEGOTIATED"
      : null) ||
    (strategyNode?.context?.active?.institutional
      ? "INSTITUTIONAL"
      : null) ||
    (strategyNode?.context?.active?.shelf
      ? "SHELF"
      : null) ||
    "UNKNOWN"
  );
}

function buildFrozenSetup(strategySnapshot, strategyId) {
  const snapshotTime =
    strategySnapshot?.now ||
    nowIso();

  const strategyNode =
    strategySnapshot?.strategies?.[strategyId] ||
    null;

  if (!strategyNode) {
    return {
      snapshotTime,
      strategyType: "NONE",
      readinessLabel: "UNKNOWN",
      action: "UNKNOWN",
      executionBias: "UNKNOWN",
      qualityScore: 0,
      qualityGrade: "UNKNOWN",
      permission: "UNKNOWN",
      sizeMultiplier: null,
      zoneType: "UNKNOWN",
      activeZone: null,
      engine15Decision: null,
      engine15: null,
      permissionRaw: null,
      engine6v2: null,
      confluence: null,
      engine16: strategySnapshot?.engine16 || null,
      momentum: strategySnapshot?.momentum || null,
      context: null,
    };
  }

  const qualityScore =
    Number(strategyNode?.engine15Decision?.qualityScore) ||
    Number(strategyNode?.confluence?.scores?.total) ||
    Number(strategyNode?.confluence?.total) ||
    0;

  const qualityGrade =
    strategyNode?.engine15Decision?.qualityGrade ||
    strategyNode?.confluence?.scores?.label ||
    strategyNode?.confluence?.label ||
    "UNKNOWN";

  const permission =
    strategyNode?.permission?.permission ||
    strategyNode?.engine15Decision?.permission ||
    "UNKNOWN";

  const sizeMultiplier =
    strategyNode?.permission?.sizeMultiplier ??
    strategyNode?.engine15Decision?.sizeMultiplier ??
    null;

  return {
    snapshotTime,

    strategyType:
      strategyNode?.engine15Decision?.strategyType ||
      strategyNode?.engine15?.strategyType ||
      strategyNode?.engine16?.strategyType ||
      "NONE",

    readinessLabel:
      strategyNode?.engine15Decision?.readinessLabel ||
      strategyNode?.engine15?.readiness ||
      strategyNode?.engine16?.readinessLabel ||
      "UNKNOWN",

    action:
      strategyNode?.engine15Decision?.action ||
      "UNKNOWN",

    executionBias:
      strategyNode?.engine15Decision?.executionBias ||
      strategyNode?.executionBias ||
      "UNKNOWN",

    qualityScore,
    qualityGrade,
    permission,
    sizeMultiplier,

    zoneType:
      zoneTypeFromStrategyNode(strategyNode),

    activeZone:
      activeZoneFromStrategyNode(strategyNode),

    engine15Decision:
      clone(strategyNode?.engine15Decision || null),

    engine15:
      clone(strategyNode?.engine15 || null),

    permissionRaw:
      clone(strategyNode?.permission || null),

    engine6v2:
      clone(strategyNode?.engine6v2 || null),

    confluence:
      clone(strategyNode?.confluence || null),

    engine16:
      clone(
        strategyNode?.engine16 ||
        strategySnapshot?.engine16 ||
        null
      ),

    momentum:
      clone(
        strategyNode?.momentum ||
        strategySnapshot?.momentum ||
        null
      ),

    context:
      clone(strategyNode?.context || null),
  };
}

function getEngine9Plan(ticket, order, result, strategyNode) {
  const plan =
    result?.engine9OfficialManagementPlan ||
    order?.engine9OfficialManagementPlan ||
    ticket?.engine9OfficialManagementPlan ||
    ticket?.sourceSignal?.engine9OfficialManagementPlan ||
    result?.openingPlan ||
    order?.openingPlan ||
    ticket?.openingPlan ||
    strategyNode?.engine9OfficialManagementPlan ||
    {};

  const planId = normalizeId(
    firstDefined(
      result?.planId,
      order?.planId,
      ticket?.planId,
      ticket?.sourceSignal?.planId,
      plan?.planId
    )
  );

  return {
    planId,

    officialEntryPrice:
      toNumberOrNull(
        firstDefined(
          result?.officialEntryPrice,
          order?.officialEntryPrice,
          ticket?.officialEntryPrice,
          plan?.officialEntryPrice
        )
      ),

    officialStopPrice:
      toNumberOrNull(
        firstDefined(
          result?.officialStopPrice,
          order?.officialStopPrice,
          ticket?.officialStopPrice,
          plan?.officialStopPrice
        )
      ),

    officialStopDistancePoints:
      toNumberOrNull(
        firstDefined(
          result?.officialStopDistancePoints,
          order?.officialStopDistancePoints,
          ticket?.officialStopDistancePoints,
          plan?.officialStopDistancePoints
        )
      ),

    officialTargets:
      clone(
        firstDefined(
          result?.officialTargets,
          order?.officialTargets,
          ticket?.officialTargets,
          plan?.officialTargets
        ) || []
      ),

    threeBlockManagement:
      clone(
        firstDefined(
          result?.threeBlockManagement,
          order?.threeBlockManagement,
          ticket?.threeBlockManagement,
          plan?.threeBlockManagement
        ) || null
      ),

    runnerPlan:
      clone(
        firstDefined(
          result?.runnerPlan,
          order?.runnerPlan,
          ticket?.runnerPlan,
          plan?.runnerPlan
        ) || null
      ),

    engine9PlanStatus:
      normalizeId(
        firstDefined(
          result?.engine9PlanStatus,
          order?.engine9PlanStatus,
          ticket?.engine9PlanStatus,
          plan?.planStatus,
          plan?.engine9PlanStatus
        )
      ),
  };
}

function getEngine7Risk(ticket, order, result, strategyNode) {
  const sizing =
    result?.engine7PositionSizing ||
    order?.engine7PositionSizing ||
    ticket?.engine7PositionSizing ||
    ticket?.sourceSignal?.engine7PositionSizing ||
    strategyNode?.engine7PositionSizing ||
    {};

  const estimatedTotalRiskDollars =
    toNumberOrNull(
      firstDefined(
        result?.estimatedTotalRiskDollars,
        order?.estimatedTotalRiskDollars,
        ticket?.estimatedTotalRiskDollars,
        sizing?.estimatedTotalRiskDollars
      )
    );

  return {
    engine7PlanId:
      normalizeId(
        firstDefined(
          result?.engine7PlanId,
          order?.engine7PlanId,
          ticket?.engine7PlanId,
          sizing?.planId,
          sizing?.engine7PlanId
        )
      ),

    engine7FinalContracts:
      toNumberOrNull(
        firstDefined(
          result?.engine7FinalContracts,
          order?.engine7FinalContracts,
          ticket?.engine7FinalContracts,
          sizing?.finalContracts,
          sizing?.engine7FinalContracts
        )
      ),

    riskBudgetDollars:
      toNumberOrNull(
        firstDefined(
          result?.riskBudgetDollars,
          order?.riskBudgetDollars,
          ticket?.riskBudgetDollars,
          sizing?.riskBudgetDollars
        )
      ),

    permissionAdjustedRiskBudget:
      toNumberOrNull(
        firstDefined(
          result?.permissionAdjustedRiskBudget,
          order?.permissionAdjustedRiskBudget,
          ticket?.permissionAdjustedRiskBudget,
          sizing?.permissionAdjustedRiskBudget
        )
      ),

    officialStopDistancePoints:
      toNumberOrNull(
        firstDefined(
          result?.officialStopDistancePoints,
          order?.officialStopDistancePoints,
          ticket?.officialStopDistancePoints,
          sizing?.officialStopDistancePoints
        )
      ),

    dollarsPerPoint:
      toNumberOrNull(
        firstDefined(
          result?.dollarsPerPoint,
          order?.dollarsPerPoint,
          ticket?.dollarsPerPoint,
          sizing?.dollarsPerPoint
        )
      ),

    rawRiskPerContract:
      toNumberOrNull(
        firstDefined(
          result?.rawRiskPerContract,
          order?.rawRiskPerContract,
          ticket?.rawRiskPerContract,
          sizing?.rawRiskPerContract
        )
      ),

    estimatedSlippageRiskPerContract:
      toNumberOrNull(
        firstDefined(
          result?.estimatedSlippageRiskPerContract,
          order?.estimatedSlippageRiskPerContract,
          ticket?.estimatedSlippageRiskPerContract,
          sizing?.estimatedSlippageRiskPerContract
        )
      ),

    commissionDollarsPerContractRoundTrip:
      toNumberOrNull(
        firstDefined(
          result?.commissionDollarsPerContractRoundTrip,
          order?.commissionDollarsPerContractRoundTrip,
          ticket?.commissionDollarsPerContractRoundTrip,
          sizing?.commissionDollarsPerContractRoundTrip
        )
      ),

    effectiveRiskPerContract:
      toNumberOrNull(
        firstDefined(
          result?.effectiveRiskPerContract,
          order?.effectiveRiskPerContract,
          ticket?.effectiveRiskPerContract,
          sizing?.effectiveRiskPerContract
        )
      ),

    estimatedTotalRiskDollars,

    frozenOpeningRiskDollars:
      estimatedTotalRiskDollars,
  };
}

function makeTradeId({
  symbol,
  strategyId,
  eventTime,
}) {
  const safeSymbol =
    normalizeSymbol(symbol) ||
    "UNK";

  const safeStrategy =
    String(strategyId || "unknown")
      .replace(/[^a-zA-Z0-9@_-]/g, "-")
      .replace(/@/g, "_");

  const safeTime =
    String(eventTime || nowIso())
      .replace(/[:.]/g, "-");

  const suffix =
    crypto.randomBytes(2).toString("hex");

  return `TRD-${safeSymbol}-${safeStrategy}-${safeTime}-${suffix}`;
}

function readJournalTrades() {
  const trades = readJson(JOURNAL_FILE, []);
  return Array.isArray(trades) ? trades : [];
}

function writeJournalTrades(trades) {
  writeJson(
    JOURNAL_FILE,
    Array.isArray(trades) ? trades : []
  );
}

function sameNonEmpty(a, b) {
  const left = normalizeId(a);
  const right = normalizeId(b);

  return Boolean(left && right && left === right);
}

function findExistingOpeningTrade(
  trades,
  identity
) {
  if (identity.orderId) {
    const match = trades.find((trade) =>
      sameNonEmpty(
        trade?.identity?.orderId ||
        trade?.orderLink?.orderId,
        identity.orderId
      )
    );

    if (match) return match;
  }

  if (identity.idempotencyKey) {
    const match = trades.find((trade) =>
      sameNonEmpty(
        trade?.identity?.idempotencyKey ||
        trade?.orderLink?.idempotencyKey,
        identity.idempotencyKey
      )
    );

    if (match) return match;
  }

  if (identity.executionId) {
    const match = trades.find((trade) =>
      sameNonEmpty(
        trade?.identity?.openingExecutionId ||
        trade?.identity?.executionId,
        identity.executionId
      )
    );

    if (match) return match;
  }

  if (identity.candidateId) {
    const match = trades.find(
      (trade) =>
        sameNonEmpty(
          trade?.identity?.candidateId,
          identity.candidateId
        ) &&
        normalizeSymbol(trade?.symbol) ===
          normalizeSymbol(identity.symbol) &&
        String(trade?.strategyId || "") ===
          String(identity.strategyId || "") &&
        (
          // A completed Strategy 1 PAPER candidate remains completed.
          // Fresh execution/order IDs must not resurrect its old identity.
          (
            String(trade?.strategyId || "") ===
              "intraday_scalp@10m" &&
            toUpper(trade?.accountMode) === "PAPER"
          ) ||
          (
            trade?.status === "OPEN" &&
            toUpper(trade?.direction) ===
              toUpper(identity.direction)
          )
        )
    );

    if (match) return match;
  }

  return null;
}

function eventAlreadyRecorded(
  trade,
  identity
) {
  const events =
    Array.isArray(trade?.events)
      ? trade.events
      : [];

  return (
    events.find((event) => {
      if (
        identity.executionId &&
        sameNonEmpty(
          event?.executionId,
          identity.executionId
        )
      ) {
        return true;
      }

      if (
        identity.idempotencyKey &&
        sameNonEmpty(
          event?.idempotencyKey,
          identity.idempotencyKey
        )
      ) {
        return true;
      }

      if (
        identity.orderId &&
        sameNonEmpty(
          event?.orderId,
          identity.orderId
        )
      ) {
        return true;
      }

      return false;
    }) || null
  );
}

function findTradeForLifecycleUpdate(
  trades,
  identity
) {
  if (identity.tradeId) {
    const match = trades.find((trade) =>
      sameNonEmpty(
        trade?.tradeId,
        identity.tradeId
      )
    );

    if (match) return match;
  }

  if (identity.executionId) {
    const match = trades.find((trade) =>
      Array.isArray(trade?.events) &&
      trade.events.some((event) =>
        sameNonEmpty(
          event?.executionId,
          identity.executionId
        )
      )
    );

    if (match) return match;
  }

  if (identity.idempotencyKey) {
    const match = trades.find((trade) =>
      Array.isArray(trade?.events) &&
      trade.events.some((event) =>
        sameNonEmpty(
          event?.idempotencyKey,
          identity.idempotencyKey
        )
      )
    );

    if (match) return match;
  }

  if (identity.orderId) {
    const match = trades.find((trade) =>
      Array.isArray(trade?.events) &&
      trade.events.some((event) =>
        sameNonEmpty(
          event?.orderId,
          identity.orderId
        )
      )
    );

    if (match) return match;
  }

  if (identity.candidateId) {
    const match = trades.find(
      (trade) =>
        trade?.status === "OPEN" &&
        sameNonEmpty(
          trade?.identity?.candidateId,
          identity.candidateId
        ) &&
        normalizeSymbol(trade?.symbol) ===
          normalizeSymbol(identity.symbol) &&
        String(trade?.strategyId || "") ===
          String(identity.strategyId || "") &&
        toUpper(trade?.direction) ===
          toUpper(identity.direction)
    );

    if (match) return match;
  }

  const candidates = trades.filter(
    (trade) =>
      trade?.status === "OPEN" &&
      normalizeSymbol(trade?.symbol) ===
        normalizeSymbol(identity.symbol) &&
      String(trade?.strategyId || "") ===
        String(identity.strategyId || "") &&
      (
        !identity.direction ||
        identity.direction === "UNKNOWN" ||
        toUpper(trade?.direction) ===
          toUpper(identity.direction)
      )
  );

  candidates.sort((a, b) => {
    const left =
      Date.parse(a?.createdAt || 0) || 0;

    const right =
      Date.parse(b?.createdAt || 0) || 0;

    return right - left;
  });

  return candidates[0] || null;
}

function baseReview() {
  return {
    grade: null,
    notes: "",
    mistakeFlags: [],
    followedPlan: null,
    tags: [],
  };
}

function minutesBetweenIso(
  startIso,
  endIso
) {
  const start = Date.parse(startIso || "");
  const end = Date.parse(endIso || "");

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end)
  ) {
    return null;
  }

  return Math.max(
    0,
    Math.round((end - start) / 60000)
  );
}

function computeResultFromRealizedPnL(
  realizedPnL
) {
  const pnl =
    toNumberOrNull(realizedPnL);

  if (pnl === null) return null;
  if (pnl > 0) return "WIN";
  if (pnl < 0) return "LOSS";

  return "BREAKEVEN";
}


// Strategy 1 PAPER trades are MES (owner rule; strategyAccountRegistry: MES, $5/pt).
// Engine 8 fill tickets do not carry Engine 7's dollarsPerPoint, so without this
// the journal valued them at $1/pt ("EQUITY_SHARE"). Dec 1, 2026.
export const STRATEGY1_PAPER_STRATEGY_ID = "intraday_scalp@10m";
export const STRATEGY1_PAPER_MES_DOLLARS_PER_POINT = 5;

export function isStrategy1PaperFutures(trade) {
  return (
    toUpper(trade?.accountMode) === "PAPER" &&
    String(trade?.strategyId || "") === STRATEGY1_PAPER_STRATEGY_ID &&
    toUpper(trade?.assetType) === "FUTURES" &&
    ["ES", "MES"].includes(toUpper(trade?.symbol))
  );
}

export function effectiveDollarsPerPoint(trade) {
  const stored = toNumberOrNull(trade?.riskBasis?.dollarsPerPoint);
  if (stored !== null && stored > 0) return stored;
  return isStrategy1PaperFutures(trade) ? STRATEGY1_PAPER_MES_DOLLARS_PER_POINT : null;
}

/**
 * Repair one Strategy 1 PAPER trade valued at $1/pt: stamp riskBasis.dollarsPerPoint = 5,
 * recompute exit-event dollars and contract allocations from their stored points,
 * then rebuild the summary. Points are never changed. Returns { changed, before, after }.
 */
export function repairStrategy1PaperDollars(trade) {
  if (!isStrategy1PaperFutures(trade)) return { changed: false, reason: "NOT_STRATEGY1_PAPER_FUTURES" };
  const stored = toNumberOrNull(trade?.riskBasis?.dollarsPerPoint);
  if (stored !== null && stored > 0) return { changed: false, reason: "ALREADY_HAS_DOLLARS_PER_POINT" };
  const before = toNumberOrNull(trade?.summary?.realizedPnL);
  const dpp = STRATEGY1_PAPER_MES_DOLLARS_PER_POINT;
  trade.riskBasis = { ...(trade.riskBasis || {}), dollarsPerPoint: dpp, dollarsPerPointSource: "STRATEGY1_PAPER_MES_REPAIR_2026_12_01" };
  for (const event of Array.isArray(trade.events) ? trade.events : []) {
    const pts = toNumberOrNull(event?.eventRealizedPoints);
    if (pts !== null) {
      event.eventRealizedPnL = round2(pts * dpp);
      event.pnlBasis = "FUTURES_CONTRACT";
    } else if (event?.pnlBasis === "EQUITY_SHARE") {
      event.pnlBasis = "FUTURES_CONTRACT";
    }
    for (const key of ["contractAllocations", "allocations"]) {
      if (!Array.isArray(event?.[key])) continue;
      for (const a of event[key]) {
        const ap = toNumberOrNull(a?.realizedPoints);
        if (ap !== null) a.grossRealizedPnL = round2(ap * dpp);
      }
    }
  }
  updateSummary(trade);
  for (const event of Array.isArray(trade.events) ? trade.events : []) {
    if (toUpper(event?.eventType) === "TRADE_CLOSED") {
      if ("realizedPnL" in event) event.realizedPnL = trade.summary.realizedPnL ?? null;
      if ("realizedR" in event) event.realizedR = trade.summary.realizedR ?? null;
    }
  }
  return { changed: true, before, after: toNumberOrNull(trade?.summary?.realizedPnL) };
}

export function strategy1PaperJournalFile() {
  return JOURNAL_FILE;
}

export function repairStrategy1PaperDollarsInJournal({ execute = false } = {}) {
  const trades = readJournalTrades();
  const report = [];
  for (const trade of trades) {
    if (!isStrategy1PaperFutures(trade)) continue;
    const copy = JSON.parse(JSON.stringify(trade));
    const r = repairStrategy1PaperDollars(copy);
    if (!r.changed) continue;
    report.push({ tradeId: trade.tradeId, status: trade.status, before: r.before, after: r.after });
    if (execute) Object.assign(trade, copy);
  }
  if (execute && report.length) writeJournalTrades(trades);
  return { ok: true, execute, repaired: report.length, trades: report };
}

function computeEventPnl({
  trade,
  closePrice,
  qtyClosed,
}) {
  const entryPrice =
    toNumberOrNull(trade?.entry?.price);

  const qty =
    toNumberOrNull(qtyClosed);

  if (
    entryPrice === null ||
    closePrice === null ||
    qty === null ||
    qty <= 0
  ) {
    return {
      eventRealizedPoints: null,
      eventRealizedPnL: null,
      pnlBasis: "MISSING_PRICE",
    };
  }

  const assetType =
    toUpper(
      trade?.assetType ||
      "EQUITY"
    );

  const direction =
    toUpper(
      trade?.direction ||
      "UNKNOWN"
    );

  if (assetType === "OPTION") {
    const premiumDifference =
      closePrice - entryPrice;

    const signedDifference =
      direction === "SHORT"
        ? -premiumDifference
        : premiumDifference;

    return {
      eventRealizedPoints:
        round2(signedDifference * qty),

      eventRealizedPnL:
        round2(
          signedDifference *
          qty *
          100
        ),

      pnlBasis: "OPTION_PREMIUM",
    };
  }

  const dollarsPerPoint =
    effectiveDollarsPerPoint(trade);

  const priceDifference =
    direction === "SHORT"
      ? entryPrice - closePrice
      : closePrice - entryPrice;

  const realizedPoints =
    round2(priceDifference * qty);

  const realizedPnL =
    dollarsPerPoint !== null
      ? round2(
          priceDifference *
          qty *
          dollarsPerPoint
        )
      : round2(
          priceDifference *
          qty
        );

  return {
    eventRealizedPoints:
      realizedPoints,

    eventRealizedPnL:
      realizedPnL,

    pnlBasis:
      dollarsPerPoint !== null
        ? "FUTURES_CONTRACT"
        : "EQUITY_SHARE",
  };
}

function sumEventField(events, key) {
  const rows =
    Array.isArray(events)
      ? events
      : [];

  let total = 0;
  let found = false;

  for (const event of rows) {
    const value =
      toNumberOrNull(event?.[key]);

    if (value !== null) {
      total += value;
      found = true;
    }
  }

  return found
    ? round2(total)
    : null;
}

function resolveManagementEvent({
  action,
  ticket,
  order,
  result,
  remainingQty,
}) {
  const targetId =
    normalizeId(
      firstDefined(
        result?.targetId,
        order?.targetId,
        ticket?.targetId
      )
    );

  const blockId =
    normalizeId(
      firstDefined(
        result?.blockId,
        order?.blockId,
        ticket?.blockId
      )
    );

  const managementAction =
    normalizeId(
      firstDefined(
        result?.managementAction,
        order?.managementAction,
        ticket?.managementAction
      )
    );

  const exitReason =
    toUpper(
      firstDefined(
        result?.exitReason,
        order?.exitReason,
        ticket?.exitReason
      )
    );

  const stopReason =
    normalizeId(
      firstDefined(
        result?.stopReason,
        order?.stopReason,
        ticket?.stopReason
      )
    );

  let eventType = "UNKNOWN_EXIT";

  if (toUpper(blockId) === "BLOCK_1") {
    eventType = "BLOCK_1_EXIT";
  } else if (toUpper(blockId) === "BLOCK_2") {
    eventType = "BLOCK_2_EXIT";
  } else if (
    remainingQty === 0 &&
    exitReason === "STOP_EXIT"
  ) {
    eventType = "FINAL_EXIT";
  } else if (exitReason === "STOP_EXIT") {
    eventType = "STOP_EXIT";
  } else if (
    remainingQty === 0 &&
    (
      exitReason === "FINAL_EXIT" ||
      toUpper(action) === "EXIT"
    )
  ) {
    eventType = "FINAL_EXIT";
  } else if (
    exitReason === "TARGET_EXIT" ||
    targetId
  ) {
    eventType = "TARGET_EXIT";
  } else if (toUpper(action) === "REDUCE") {
    eventType = "PARTIAL_CLOSE";
  } else if (
    toUpper(action) === "EXIT" &&
    remainingQty === 0
  ) {
    eventType = "FULL_CLOSE";
  }

  return {
    eventType,
    targetId,
    blockId,
    managementAction,
    exitReason:
      exitReason || null,
    stopReason,
  };
}

// PAPER-only Strategy 1 audit attribution. A combined midpoint order is ONE
// real PAPER execution with multiple frozen contract-block allocations, never
// two fabricated fills. Historical records are never backfilled or rewritten.
function strategy1PaperContractAllocations({trade, fillQuantity, closePrice}) {
  if (trade?.accountMode !== "PAPER" ||
      trade?.strategyId !== "intraday_scalp@10m") return null;
  const plan = trade?.openingPlan?.threeBlockManagement ||
    trade?.strategy1Provenance?.threeBlockManagement;
  const blocks = plan?.blocks;
  const originalQty = toNumberOrNull(trade?.qty?.originalQty);
  const previousExited = toNumberOrNull(trade?.qty?.cumulativeExitQuantity) ?? 0;
  if (!Array.isArray(blocks) || blocks.length !== 3 ||
      originalQty !== 3 || !Number.isSafeInteger(fillQuantity) ||
      !Number.isSafeInteger(previousExited)) return null;
  const slots = [];
  const used = new Set();
  for (const block of blocks) {
    const count = toNumberOrNull(block?.contracts);
    const blockId = normalizeId(block?.blockId);
    const contractId = normalizeId(block?.contractId);
    if (count !== 1 || !blockId || !contractId ||
        used.has(blockId) || used.has(contractId)) return null;
    used.add(blockId); used.add(contractId);
    slots.push({blockId,contractId,targetId:normalizeId(block?.targetId),
      frozenTargetPrice:toNumberOrNull(block?.targetPrice)});
  }
  if (previousExited + fillQuantity > slots.length) return null;
  const entry = toNumberOrNull(trade?.entry?.price);
  const dpp = effectiveDollarsPerPoint(trade);
  const direction = toUpper(trade?.direction);
  const points = entry === null || closePrice === null ? null :
    round2((direction === "SHORT" ? entry-closePrice : closePrice-entry));
  return slots.slice(previousExited,previousExited+fillQuantity).map(slot=>({
    ...slot,allocatedQuantity:1,actualExitPrice:closePrice,
    realizedPoints:points,
    grossRealizedPnL:points === null || dpp === null ? null : round2(points*dpp),
    source:"FROZEN_STRATEGY_1_BLOCK_SEQUENCE",
    executionAccounting:"ONE_FILL_MULTIPLE_CONTRACT_ALLOCATIONS"
  }));
}

function appendRunnerArmedEvent({
  trade,
  eventTime,
  identity,
  management,
}) {
  // Strategy 1's frozen no-runner plan is authoritative. A P2/midpoint
  // exit is not permission to synthesize runner management. Preserve the
  // existing runner-enabled path and all historical Journal events.
  if (
    trade?.strategyId === "intraday_scalp@10m" &&
    (
      trade?.openingPlan?.runnerPlan?.enabled === false ||
      trade?.strategy1Provenance?.runnerPlan?.enabled === false
    )
  ) {
    return;
  }

  const targetId =
    toUpper(management?.targetId);

  const blockId =
    toUpper(management?.blockId);

  const activatesRunner =
    targetId === "T2" ||
    blockId === "BLOCK_2" ||
    toUpper(management?.managementAction) ===
      "ARM_RUNNER_MANAGEMENT";

  if (!activatesRunner) return;

  const alreadyArmed =
    trade.events.some(
      (event) =>
        event?.eventType ===
        "RUNNER_ARMED"
    );

  if (alreadyArmed) return;

  trade.events.push({
    eventType: "RUNNER_ARMED",
    ts: eventTime,
    executionId: identity.executionId,
    idempotencyKey:
      identity.idempotencyKey,
    orderId: identity.orderId,
    tradeId: trade.tradeId,
    price: null,
    qtyClosed: 0,
    remainingQty:
      toNumberOrNull(
        trade?.qty?.remainingQty
      ),
    targetId:
      management?.targetId ||
      "T2",
    blockId: "BLOCK_3",
    managementAction:
      "ARM_RUNNER_MANAGEMENT",
    exitReason: null,
    stopReason: null,
    reason: "RUNNER_ARMED",
    action: "MANAGEMENT",
    source:
      "engine9_management_after_engine8_fill",
    eventRealizedPoints: null,
    eventRealizedPnL: null,
    pnlBasis: null,
  });
}

function updateSummary(trade) {
  trade.summary =
    trade.summary || {};

  trade.summary.realizedPoints =
    sumEventField(
      trade.events,
      "eventRealizedPoints"
    );

  trade.summary.realizedPnL =
    sumEventField(
      trade.events,
      "eventRealizedPnL"
    );

  const frozenRisk =
    toNumberOrNull(
      trade?.riskBasis
        ?.frozenOpeningRiskDollars
    );

  const realizedPnL =
    toNumberOrNull(
      trade?.summary?.realizedPnL
    );

  trade.summary.realizedR =
    frozenRisk !== null &&
    frozenRisk > 0 &&
    realizedPnL !== null
      ? round2(
          realizedPnL /
          frozenRisk
        )
      : null;

  // PAPER commission is an explicit estimate, NEVER a broker fee receipt.
  // Do not populate REAL totalFees/netRealizedPnL with estimated amounts.
  if (trade?.accountMode === "PAPER" &&
      trade?.strategyId === "intraday_scalp@10m") {
    const rate = toNumberOrNull(
      trade?.riskBasis?.commissionDollarsPerContractRoundTrip
    );
    const exited = toNumberOrNull(trade?.qty?.cumulativeExitQuantity);
    if (rate !== null && rate >= 0 &&
        Number.isSafeInteger(exited) && realizedPnL !== null) {
      const estimatedFees = round2(rate * exited);
      trade.summary.paperFeeEstimate = {
        estimatedFees,
        estimatedNetRealizedPnL:round2(realizedPnL-estimatedFees),
        estimatedRoundTripFeePerContract:rate,
        estimatedClosedContracts:exited,
        provenance:"ENGINE7_FROZEN_COMMISSION_ESTIMATE",
        authoritativeBrokerFeeReceipt:false,
        authoritativeNetReceipt:false
      };
    }
  }
}


/* =========================================================
   ENGINE 10 REAL SCHWAB JOURNAL INGESTION
   ---------------------------------------------------------
   Read-only broker observation boundary.

   Engine 8 owns:
   - Schwab authentication
   - broker transaction reads
   - account-label normalization
   - signed-quantity semantics
   - side / direction normalization
   - fee extraction

   Engine 10 owns:
   - durable broker-fill idempotency
   - REAL campaign assembly
   - tradeId
   - scale-in / scale-out lifecycle
   - FIFO realized P&L from actual fills
   - final CLOSED acknowledgement

   This path is intentionally separate from Engine 8 PAPER
   execution functions below.
========================================================= */

function normalizeRealJournalAccount(value) {
  const account = toUpper(value);
  if (["INTRADAY","SWING","SUBMICRO","MICRO","SUBMINUTE","MINUTE","MINOR","INTERMEDIATE","PRIMARY"].includes(account))return account;
  return null;
}

function normalizeRealInstrumentRoot(symbol, explicitRoot = null) {
  const directRoot = toUpper(explicitRoot);

  if (directRoot) {
    return directRoot.replace(/^\//, "");
  }

  const raw = toUpper(symbol)
    .replace(/:.*$/, "")
    .replace(/^\//, "");

  if (!raw) return null;

  const futuresMatch = raw.match(/^([A-Z0-9]+?)[FGHJKMNQUVXZ]\d{1,2}$/);

  if (futuresMatch?.[1]) {
    return futuresMatch[1];
  }

  return raw;
}

function realFuturesDollarsPerPoint(rootSymbol) {
  switch (toUpper(rootSymbol)) {
    case "MES":
      return 5;
    case "ES":
      return 50;
    case "MNQ":
      return 2;
    case "NQ":
      return 20;
    case "MYM":
      return 0.5;
    case "YM":
      return 5;
    case "M2K":
      return 5;
    case "RTY":
      return 50;
    default:
      return null;
  }
}

function normalizeRealFee(value) {
  const n = toNumberOrNull(value);
  return n === null ? 0 : Math.abs(n);
}

function normalizeRealBrokerFill(fill = {}) {
  const broker = toUpper(fill?.broker || "SCHWAB");
  const source = toUpper(fill?.source || "SCHWAB_BROKER_FILL");
  const accountMode = toUpper(fill?.accountMode || "REAL");
  const reportedAccount=normalizeRealJournalAccount(fill?.journalAccount);
  const brokerAccountLabel=normalizeId(fill?.brokerAccountLabel);
  const physicalAccount=brokerIdentityPartition(brokerAccountLabel);
  const journalAccount=physicalAccount==="SCHWAB_0747" ? "SWING" :
    physicalAccount==="SCHWAB_6380" ? "INTRADAY" :
    physicalAccount ? ({
      SCHWAB_7727:"SUBMINUTE",SCHWAB_3914:"MINUTE",
      SCHWAB_5671:"MINOR",SCHWAB_2888:"INTERMEDIATE",SCHWAB_0144:"PRIMARY",
    })[physicalAccount] : reportedAccount;
  // A verified broker label is mandatory for new strategy accounts.
  // A conflicting supplied Journal label must not silently remap ownership.
  const expectedReported=physicalAccount==="SCHWAB_0747" ? ["SWING","SUBMICRO"] :
    physicalAccount==="SCHWAB_6380" ? ["INTRADAY","MICRO"] :
    physicalAccount ? [journalAccount] : [];
  const accountIdentityConflict=!!physicalAccount&&!!reportedAccount&&!expectedReported.includes(reportedAccount);
  const accountIdentityUnknown=!physicalAccount&&!!brokerAccountLabel;
  const accountIdentityMissing=!physicalAccount&&!brokerAccountLabel&&
    !["SWING","INTRADAY"].includes(reportedAccount);

  const brokerTransactionId = normalizeId(
    firstDefined(
      fill?.brokerTransactionId,
      fill?.activityId,
      fill?.transactionId
    )
  );

  const brokerOrderId = normalizeId(
    firstDefined(
      fill?.brokerOrderId,
      fill?.orderId
    )
  );

  const brokerSymbol =
    normalizeRealBrokerSymbol(
      firstDefined(
        fill?.brokerSymbol,
        fill?.symbol
      )
    );

  const symbol =
    normalizeId(
      firstDefined(
        fill?.symbol,
        fill?.brokerSymbol
      )
    );

  const contractIdentity =
    parseRealFuturesContractIdentity({
      brokerSymbol,

      instrumentRoot:
        firstDefined(
          fill?.instrumentRoot,
          fill?.rootSymbol,
          fill?.normalizedInstrumentRoot
        ),

      futuresContractCode:
        fill?.futuresContractCode,

      contractMonthCode:
        fill?.contractMonthCode,

      contractMonth:
        fill?.contractMonth,

      contractYear:
        fill?.contractYear,
    });

  const instrumentRoot =
    contractIdentity.instrumentRoot;

  const positionEffect = toUpper(fill?.positionEffect);
  const side = toUpper(fill?.side);
  const direction = toUpper(fill?.direction);
  const quantity = toNumberOrNull(fill?.quantity);
  const fillPrice = toNumberOrNull(fill?.fillPrice);
  const fillTime = normalizeId(fill?.fillTime);
  const brokerStatus = toUpper(fill?.brokerStatus || "VALID");
  const eventType = toUpper(fill?.eventType || "TRADE");
  const assetType = toUpper(fill?.assetType || "FUTURE");

  const commission = normalizeRealFee(fill?.commission);
  const futuresExchangeFee = normalizeRealFee(
    fill?.futuresExchangeFee
  );

  const explicitOtherFees = normalizeRealFee(fill?.otherFees);

  const explicitTotalFees = toNumberOrNull(fill?.totalFees);

  const totalFees =
    explicitTotalFees !== null
      ? Math.abs(explicitTotalFees)
      : round2(
          commission +
          futuresExchangeFee +
          explicitOtherFees
        );

  const dollarsPerPoint =
    toNumberOrNull(fill?.dollarsPerPoint) ??
    realFuturesDollarsPerPoint(instrumentRoot);

  const brokerFillLegId =
    normalizeId(
      fill?.brokerFillLegId
    );

  const brokerFillIdentity =
    broker &&
    journalAccount &&
    brokerTransactionId
      ? (
          brokerFillLegId
            ? `${broker}|${journalAccount}|${brokerTransactionId}|${brokerFillLegId}`
            : `${broker}|${journalAccount}|${brokerTransactionId}`
        )
      : null;

  /*
   * brokerDedupeKey is retained for backward compatibility with the
   * existing Journal schema/readers. For leg-aware fills it becomes the
   * leg-aware identity; for legacy fills it remains byte-for-byte the
   * historical parent-transaction identity.
   */
  const brokerDedupeKey =
    brokerFillIdentity;

  return {
    source,
    broker,
    accountMode,
    journalAccount,

    brokerAccountLabel:
      normalizeId(fill?.brokerAccountLabel),
    accountIdentityConflict,
    accountIdentityUnknown,
    accountIdentityMissing,

    brokerTransactionId,
    brokerOrderId,

    brokerFillLegId,
    brokerFillIdentity,

    brokerDedupeKey,

    brokerStatus,
    eventType,

    symbol,
    brokerSymbol:
      contractIdentity.brokerSymbol,

    instrumentRoot,

    normalizedInstrumentRoot:
      instrumentRoot,

    futuresContractCode:
      contractIdentity.futuresContractCode,

    contractMonthCode:
      contractIdentity.contractMonthCode,

    contractMonth:
      contractIdentity.contractMonth,

    contractYear:
      contractIdentity.contractYear,

    assetType,

    positionEffect,
    side,
    direction,
    quantity,
    fillPrice,
    fillTime,

    commission,
    futuresExchangeFee,
    otherFees: explicitOtherFees,
    totalFees,

    dollarsPerPoint,

    paper: fill?.paper === true,
    readOnlyBrokerObservation:
      fill?.readOnlyBrokerObservation === true,
  };
}

function validateRealBrokerFill(fill) {
  const errors = [];

  if (fill.source !== "SCHWAB_BROKER_FILL") {
    errors.push("INVALID_REAL_FILL_SOURCE");
  }

  if (fill.broker !== "SCHWAB") {
    errors.push("INVALID_REAL_FILL_BROKER");
  }

  if (fill.accountMode !== "REAL") {
    errors.push("INVALID_REAL_ACCOUNT_MODE");
  }

  if (!fill.journalAccount) {
    errors.push("INVALID_REAL_JOURNAL_ACCOUNT");
  }
  if(fill.accountIdentityConflict)errors.push("REAL_BROKER_ACCOUNT_CLASSIFICATION_CONFLICT");
  if(fill.accountIdentityUnknown)errors.push("UNAPPROVED_REAL_BROKER_ACCOUNT");
  if(fill.accountIdentityMissing)errors.push("MISSING_REAL_BROKER_ACCOUNT_IDENTITY");

  if (!fill.brokerTransactionId) {
    errors.push("MISSING_BROKER_TRANSACTION_ID");
  }

  if (!fill.brokerDedupeKey) {
    errors.push("MISSING_BROKER_DEDUPE_KEY");
  }

  if (!fill.brokerFillIdentity) {
    errors.push("MISSING_BROKER_FILL_IDENTITY");
  }

  if (fill.eventType !== "TRADE") {
    errors.push("INVALID_BROKER_EVENT_TYPE");
  }

  if (fill.brokerStatus !== "VALID") {
    errors.push("BROKER_TRANSACTION_NOT_VALID");
  }

  if (fill.assetType !== "FUTURE") {
    errors.push("UNSUPPORTED_REAL_ASSET_TYPE");
  }

  if (
    !fill.symbol ||
    !fill.brokerSymbol ||
    !fill.instrumentRoot
  ) {
    errors.push("MISSING_REAL_INSTRUMENT");
  }

  if (!fill.futuresContractCode) {
    errors.push(
      "MISSING_REAL_FUTURES_CONTRACT_CODE"
    );
  }

  if (
    fill.positionEffect !== "OPENING" &&
    fill.positionEffect !== "CLOSING"
  ) {
    errors.push("INVALID_POSITION_EFFECT");
  }

  if (fill.side !== "BUY" && fill.side !== "SELL") {
    errors.push("INVALID_NORMALIZED_SIDE");
  }

  if (
    fill.direction !== "LONG" &&
    fill.direction !== "SHORT"
  ) {
    errors.push("INVALID_NORMALIZED_DIRECTION");
  }

  const expectedSide =
    fill.positionEffect === "OPENING"
      ? (
          fill.direction === "LONG"
            ? "BUY"
            : "SELL"
        )
      : (
          fill.direction === "LONG"
            ? "SELL"
            : "BUY"
        );

  if (fill.side && fill.side !== expectedSide) {
    errors.push("REAL_FILL_SIDE_DIRECTION_MISMATCH");
  }

  if (
    fill.quantity === null ||
    fill.quantity <= 0
  ) {
    errors.push("INVALID_REAL_FILL_QUANTITY");
  }

  if (fill.fillPrice === null) {
    errors.push("MISSING_REAL_FILL_PRICE");
  }

  if (
    !fill.fillTime ||
    !Number.isFinite(Date.parse(fill.fillTime))
  ) {
    errors.push("INVALID_REAL_FILL_TIME");
  }

  if (fill.paper === true) {
    errors.push("REAL_FILL_MARKED_PAPER");
  }

  if (fill.readOnlyBrokerObservation !== true) {
    errors.push("REAL_FILL_NOT_READ_ONLY_OBSERVATION");
  }

  return errors;
}

function realCampaignMatches(trade, fill) {
  const tradeContractCode =
    getRealTradeFuturesContractCode(
      trade
    );

  return (
    toUpper(trade?.accountMode) === "REAL" &&
    toUpper(trade?.source) === "SCHWAB_BROKER_FILL" &&
    (
      (
        toUpper(trade?.brokerAccountLabel || trade?.realBroker?.brokerAccountLabel) &&
        toUpper(fill.brokerAccountLabel) &&
        toUpper(trade?.brokerAccountLabel || trade?.realBroker?.brokerAccountLabel) === toUpper(fill.brokerAccountLabel)
      ) ||
      (
        !trade?.brokerAccountLabel &&
        toUpper(trade?.journalAccount || trade?.brokerImport?.accountAlias) === toUpper(fill.journalAccount)
      )
    ) &&
    toUpper(
      trade?.normalizedInstrumentRoot ||
      trade?.instrumentRoot ||
      trade?.symbol
    ) === fill.instrumentRoot &&
    tradeContractCode ===
      fill.futuresContractCode &&
    toUpper(trade?.direction) === fill.direction
  );
}

function findRealOpenCampaigns(trades, fill) {
  return trades.filter(
    (trade) =>
      toUpper(trade?.status) === "OPEN" &&
      realCampaignMatches(trade, fill)
  );
}

function findMostRecentRealCampaign(trades, fill) {
  const candidates = trades
    .filter((trade) => realCampaignMatches(trade, fill))
    .sort((a, b) => {
      const left = Date.parse(
        a?.updatedAt ||
        a?.summary?.closeTime ||
        a?.createdAt ||
        0
      ) || 0;

      const right = Date.parse(
        b?.updatedAt ||
        b?.summary?.closeTime ||
        b?.createdAt ||
        0
      ) || 0;

      return right - left;
    });

  return candidates[0] || null;
}

function findRealFillDuplicate(trades, fill) {
  const incomingLegId =
    normalizeId(
      fill?.brokerFillLegId
    );

  for (const trade of trades) {
    const events =
      Array.isArray(
        trade?.events
      )
        ? trade.events
        : [];

    for (const row of events) {
      const eventBrokerLabel=toUpper(trade?.brokerAccountLabel||trade?.realBroker?.brokerAccountLabel||row?.brokerAccountLabel);
      const fillBrokerLabel=toUpper(fill?.brokerAccountLabel);
      const sameBrokerIdentity=fillBrokerLabel && eventBrokerLabel
        ? eventBrokerLabel===fillBrokerLabel
        : toUpper(row?.journalAccount)===fill.journalAccount;
      const sameParent=toUpper(row?.broker)===fill.broker &&
        sameBrokerIdentity &&
        sameNonEmpty(row?.brokerTransactionId,fill.brokerTransactionId);

      if (!sameParent) {
        continue;
      }

      const existingLegId =
        normalizeId(
          row?.brokerFillLegId
        );

      /*
       * LEG-AWARE incoming fill:
       * - exact same leg => duplicate
       * - historical parent-only event => treat parent as already consumed,
       *   preserving backward compatibility and preventing double ingestion
       *   of a historical fill that predates leg IDs
       * - a different explicit leg under the same parent is NOT a duplicate
       */
      if (incomingLegId) {
        if (
          existingLegId &&
          existingLegId ===
            incomingLegId
        ) {
          return {
            trade,
            event: row,
          };
        }

        if (!existingLegId) {
          return {
            trade,
            event: row,
          };
        }

        continue;
      }

      /*
       * LEGACY incoming fill:
       * parent transaction identity remains authoritative exactly as before.
       * Any existing event under that parent makes the legacy replay a
       * duplicate.
       */
      return {
        trade,
        event: row,
      };
    }
  }

  return null;
}

function realEventTimeIsOutOfOrder(trade, fillTime) {
  const incoming = Date.parse(fillTime || "");

  if (!Number.isFinite(incoming)) {
    return false;
  }

  const brokerEvents = (
    Array.isArray(trade?.events)
      ? trade.events
      : []
  )
    .filter((event) =>
      normalizeId(event?.brokerTransactionId)
    )
    .map((event) => Date.parse(event?.ts || ""))
    .filter(Number.isFinite);

  if (!brokerEvents.length) {
    return false;
  }

  return incoming < Math.max(...brokerEvents);
}

function weightedAverageLots(lots) {
  const rows = Array.isArray(lots) ? lots : [];

  let quantity = 0;
  let weighted = 0;

  for (const lot of rows) {
    const qty = toNumberOrNull(lot?.qty);
    const price = toNumberOrNull(lot?.price);

    if (
      qty === null ||
      qty <= 0 ||
      price === null
    ) {
      continue;
    }

    quantity += qty;
    weighted += qty * price;
  }

  return quantity > 0
    ? round2(weighted / quantity)
    : null;
}

function cloneRemainingLots(trade) {
  const lots =
    trade?.brokerImport?.remainingLots ||
    trade?.realBroker?.remainingLots ||
    [];

  return Array.isArray(lots)
    ? clone(lots)
    : [];
}

function consumeRealFifoLots({
  lots,
  quantity,
  closePrice,
  direction,
  dollarsPerPoint,
  closingBrokerTransactionId = null,
  closingBrokerFillLegId = null,
  closingBrokerOrderId = null,
  closingFillTime = null,
  futuresContractCode = null,
  fallbackFuturesContractCode = null,
}) {
  const working = clone(lots || []);
  const closedContracts = [];

  let remainingToClose = quantity;
  let realizedPoints = 0;

  while (
    remainingToClose > 0 &&
    working.length
  ) {
    const lot =
      working[0];

    const lotQty =
      toNumberOrNull(
        lot?.qty
      ) ?? 0;

    const lotPrice =
      toNumberOrNull(
        lot?.price
      );

    const lotFuturesContractCode =
      getRealLotFuturesContractCode(
        lot,
        fallbackFuturesContractCode
      );

    if (
      !lotFuturesContractCode
    ) {
      return {
        ok: false,
        error:
          "REAL_FIFO_FUTURES_CONTRACT_CODE_MISSING",
        contractId:
          normalizeId(
            lot?.contractId
          ),
        openingBrokerTransactionId:
          normalizeId(
            lot?.brokerTransactionId
          ),
      };
    }

    if (
      futuresContractCode &&
      lotFuturesContractCode !==
        futuresContractCode
    ) {
      return {
        ok: false,
        error:
          "REAL_FIFO_FUTURES_CONTRACT_MISMATCH",
        expectedFuturesContractCode:
          futuresContractCode,
        lotFuturesContractCode,
        contractId:
          normalizeId(
            lot?.contractId
          ),
        openingBrokerTransactionId:
          normalizeId(
            lot?.brokerTransactionId
          ),
      };
    }

    if (
      lotQty <= 0 ||
      lotPrice === null
    ) {
      working.shift();
      continue;
    }

    const matchedQty =
      Math.min(
        remainingToClose,
        lotQty
      );

    const pointsPerContract =
      direction === "SHORT"
        ? lotPrice - closePrice
        : closePrice - lotPrice;

    /*
     * Canonical Engine 10 per-contract identity.
     *
     * New REAL opening fills are expanded to qty:1 lots and each lot
     * carries its own durable contractId. Legacy qty>1 lots remain
     * readable, but exact contractId analytics require one contractId
     * per unit.
     */
    for (
      let i = 0;
      i < matchedQty;
      i += 1
    ) {
      const contractId =
        normalizeId(
          lot?.contractId
        );

      if (!contractId) {
        return {
          ok: false,
          error:
            "REAL_FIFO_CONTRACT_ID_MISSING",
          openingBrokerTransactionId:
            normalizeId(
              lot?.brokerTransactionId
            ),
        };
      }

      const contractRealizedPoints =
        round2(
          pointsPerContract
        );

      const contractGrossRealizedPnL =
        dollarsPerPoint !== null
          ? round2(
              pointsPerContract *
              dollarsPerPoint
            )
          : null;

      closedContracts.push({
        contractId,

        openingBrokerTransactionId:
          normalizeId(
            lot?.brokerTransactionId
          ),

        openingBrokerFillLegId:
          normalizeId(
            firstDefined(
              lot?.brokerFillLegId,
              lot?.openingBrokerFillLegId
            )
          ),

        openingFillTime:
          normalizeId(
            lot?.fillTime
          ),

        closingBrokerTransactionId:
          normalizeId(
            closingBrokerTransactionId
          ),

        closingBrokerFillLegId:
          normalizeId(
            closingBrokerFillLegId
          ),

        closingBrokerOrderId:
          normalizeId(
            closingBrokerOrderId
          ),

        closingFillTime:
          normalizeId(
            closingFillTime
          ),

        entryPrice:
          lotPrice,

        exitPrice:
          closePrice,

        quantity:
          1,

        direction,

        brokerSymbol:
          normalizeRealBrokerSymbol(
            lot?.brokerSymbol
          ),

        futuresContractCode:
          lotFuturesContractCode,

        contractMonthCode:
          normalizeId(
            lot?.contractMonthCode
          ),

        contractMonth:
          normalizeId(
            lot?.contractMonth
          ),

        contractYear:
          toNumberOrNull(
            lot?.contractYear
          ),

        status:
          "CLOSED",

        realizedPoints:
          contractRealizedPoints,

        grossRealizedPnL:
          contractGrossRealizedPnL,

        pnlBasis:
          dollarsPerPoint !== null
            ? "FUTURES_CONTRACT"
            : "FUTURES_POINTS_ONLY",
      });
    }

    realizedPoints +=
      pointsPerContract *
      matchedQty;

    const nextLotQty =
      lotQty -
      matchedQty;

    if (
      nextLotQty <= 0
    ) {
      working.shift();
    } else {
      /*
       * This branch exists only for legacy qty>1 lots.
       * New contractId-aware REAL lots are always qty:1.
       */
      working[0] = {
        ...lot,
        qty:
          nextLotQty,
      };
    }

    remainingToClose -=
      matchedQty;
  }

  if (
    remainingToClose > 0
  ) {
    return {
      ok: false,
      error:
        "REAL_FIFO_LOTS_INSUFFICIENT",
      remainingToClose,
    };
  }

  const roundedPoints =
    round2(
      realizedPoints
    );

  const grossRealizedPnL =
    dollarsPerPoint !== null
      ? round2(
          realizedPoints *
          dollarsPerPoint
        )
      : null;

  const closedContractsGrossPnL =
    closedContracts.reduce(
      (sum, contract) =>
        sum +
        (
          toNumberOrNull(
            contract
              ?.grossRealizedPnL
          ) || 0
        ),
      0
    );

  if (
    grossRealizedPnL !== null &&
    round2(
      closedContractsGrossPnL
    ) !== grossRealizedPnL
  ) {
    return {
      ok: false,
      error:
        "REAL_CLOSED_CONTRACT_RECONCILIATION_FAILED",
      grossEventRealizedPnL:
        grossRealizedPnL,
      closedContractsGrossPnL:
        round2(
          closedContractsGrossPnL
        ),
    };
  }

  return {
    ok: true,

    remainingLots:
      working,

    closedContracts,

    eventRealizedPoints:
      roundedPoints,

    grossEventRealizedPnL:
      grossRealizedPnL,
  };
}

function sumRealEventFees(events) {
  let commission = 0;
  let futuresExchangeFee = 0;
  let otherFees = 0;
  let totalFees = 0;

  for (const event of Array.isArray(events) ? events : []) {
    commission +=
      normalizeRealFee(event?.commission);

    futuresExchangeFee +=
      normalizeRealFee(
        event?.futuresExchangeFee
      );

    otherFees +=
      normalizeRealFee(event?.otherFees);

    totalFees +=
      normalizeRealFee(event?.totalFees);
  }

  return {
    commission: round2(commission),
    futuresExchangeFee:
      round2(futuresExchangeFee),
    otherFees: round2(otherFees),
    totalFees: round2(totalFees),
  };
}

function updateRealTradeAccounting(trade) {
  trade.events =
    Array.isArray(trade?.events)
      ? trade.events
      : [];

  trade.summary =
    trade.summary || {};

  trade.brokerImport =
    trade.brokerImport || {};

  const grossRealizedPoints =
    sumEventField(
      trade.events,
      "eventRealizedPoints"
    );

  const grossRealizedPnL =
    sumEventField(
      trade.events,
      "grossEventRealizedPnL"
    );

  const fees =
    sumRealEventFees(trade.events);

  trade.summary.realizedPoints =
    grossRealizedPoints;

  // Existing Journal semantics:
  // realizedPnL remains GROSS realized trade P&L.
  trade.summary.realizedPnL =
    grossRealizedPnL;

  trade.summary.grossRealizedPnL =
    grossRealizedPnL;

  trade.summary.actualCommission =
    fees.commission;

  trade.summary.futuresExchangeFees =
    fees.futuresExchangeFee;

  trade.summary.otherBrokerFees =
    fees.otherFees;

  trade.summary.actualFees =
    fees.totalFees;

  trade.summary.netRealizedPnL =
    grossRealizedPnL !== null
      ? round2(
          grossRealizedPnL -
          fees.totalFees
        )
      : round2(
          0 -
          fees.totalFees
        );

  trade.brokerImport.grossRealizedTradePnL =
    trade.summary.grossRealizedPnL;

  trade.brokerImport.actualCommission =
    trade.summary.actualCommission;

  trade.brokerImport.futuresExchangeFees =
    trade.summary.futuresExchangeFees;

  trade.brokerImport.actualFees =
    trade.summary.actualFees;

  trade.brokerImport.netRealizedTradePnL =
    trade.summary.netRealizedPnL;

  const remainingLots =
    cloneRemainingLots(trade);

  trade.brokerImport.remainingLots =
    remainingLots;

  trade.brokerImport.remainingAverageEntry =
    weightedAverageLots(remainingLots);
}

function buildRealBrokerEvent({
  trade,
  fill,
  eventType,
  remainingQty,
  eventRealizedPoints = null,
  grossEventRealizedPnL = null,
  closedContracts = [],
}) {
  const netEventRealizedPnL =
    grossEventRealizedPnL !== null
      ? round2(
          grossEventRealizedPnL -
          fill.totalFees
        )
      : null;

  return {
    eventType,
    ts: fill.fillTime,

    tradeId: trade.tradeId,

    broker: fill.broker,
    source: fill.source,
    accountMode: "REAL",
    journalAccount: fill.journalAccount,

    brokerTransactionId:
      fill.brokerTransactionId,

    brokerOrderId:
      fill.brokerOrderId,

    brokerFillLegId:
      fill.brokerFillLegId,

    brokerFillIdentity:
      fill.brokerFillIdentity,

    brokerDedupeKey:
      fill.brokerDedupeKey,

    brokerStatus:
      fill.brokerStatus,

    symbol:
      fill.symbol,

    brokerSymbol:
      fill.brokerSymbol,

    instrumentRoot:
      fill.instrumentRoot,

    normalizedInstrumentRoot:
      fill.instrumentRoot,

    futuresContractCode:
      fill.futuresContractCode,

    contractMonthCode:
      fill.contractMonthCode,

    contractMonth:
      fill.contractMonth,

    contractYear:
      fill.contractYear,

    positionEffect:
      fill.positionEffect,

    side:
      fill.side,

    direction:
      fill.direction,

    price:
      fill.fillPrice,

    fillQuantity:
      fill.quantity,

    qtyClosed:
      fill.positionEffect === "CLOSING"
        ? fill.quantity
        : 0,

    remainingQty,

    commission:
      fill.commission,

    futuresExchangeFee:
      fill.futuresExchangeFee,

    otherFees:
      fill.otherFees,

    totalFees:
      fill.totalFees,

    eventRealizedPoints,

    grossEventRealizedPnL,

    closedContracts:
      Array.isArray(
        closedContracts
      )
        ? clone(
            closedContracts
          )
        : [],

    // Compatibility with existing Journal event readers.
    eventRealizedPnL:
      grossEventRealizedPnL,

    netEventRealizedPnL,

    pnlBasis:
      fill.dollarsPerPoint !== null
        ? "FUTURES_CONTRACT"
        : "FUTURES_POINTS_ONLY",

    action:
      fill.positionEffect === "OPENING"
        ? (
            eventType === "REAL_ENTRY_FILL"
              ? "NEW_ENTRY"
              : "SCALE_IN"
          )
        : (
            remainingQty === 0
              ? "EXIT"
              : "REDUCE"
          ),

    reason:
      eventType,

    readOnlyBrokerObservation: true,
  };
}

function makeRealTradeId(fill) {
  return makeTradeId({
    symbol:
      fill.instrumentRoot,

    strategyId:
      "schwab_real@broker",

    eventTime:
      fill.fillTime,
  });
}


function makeRealContractId({
  tradeId,
  openingBrokerTransactionId,
  openingBrokerFillLegId = null,
  ordinal,
}) {
  const safeTradeId =
    normalizeId(tradeId) ||
    "UNKNOWN_TRADE";

  const safeOpeningId =
    normalizeId(
      openingBrokerTransactionId
    ) ||
    "UNKNOWN_OPENING";

  const safeLegId =
    normalizeId(
      openingBrokerFillLegId
    );

  const safeOrdinal =
    Number.isInteger(ordinal) &&
    ordinal > 0
      ? ordinal
      : 1;

  /*
   * Legacy contractId format is preserved exactly when no leg ID exists.
   * New leg-aware openings add the leg identity only for new contracts.
   */
  return safeLegId
    ? `${safeTradeId}|CTR|${safeOpeningId}|LEG|${safeLegId}|${safeOrdinal}`
    : `${safeTradeId}|CTR|${safeOpeningId}|${safeOrdinal}`;
}

function buildRealOpeningContracts({
  tradeId,
  fill,
}) {
  const quantity =
    toNumberOrNull(
      fill?.quantity
    ) ?? 0;

  const contracts = [];

  for (
    let ordinal = 1;
    ordinal <= quantity;
    ordinal += 1
  ) {
    contracts.push({
      contractId:
        makeRealContractId({
          tradeId,
          openingBrokerTransactionId:
            fill.brokerTransactionId,

          openingBrokerFillLegId:
            fill.brokerFillLegId,

          ordinal,
        }),

      tradeId,

      broker:
        fill.broker,

      journalAccount:
        fill.journalAccount,

      brokerAccountLabel:
        fill.brokerAccountLabel,

      symbol:
        fill.instrumentRoot,

      brokerSymbol:
        fill.brokerSymbol,

      futuresContractCode:
        fill.futuresContractCode,

      contractMonthCode:
        fill.contractMonthCode,

      contractMonth:
        fill.contractMonth,

      contractYear:
        fill.contractYear,

      direction:
        fill.direction,

      status:
        "OPEN",

      openingBrokerTransactionId:
        fill.brokerTransactionId,

      openingBrokerFillLegId:
        fill.brokerFillLegId,

      openingBrokerOrderId:
        fill.brokerOrderId,

      openingFillTime:
        fill.fillTime,

      entryPrice:
        fill.fillPrice,

      closingBrokerTransactionId:
        null,

      closingBrokerFillLegId:
        null,

      closingBrokerOrderId:
        null,

      closingFillTime:
        null,

      exitPrice:
        null,

      realizedPoints:
        null,

      grossRealizedPnL:
        null,

      pnlBasis:
        fill.dollarsPerPoint !== null
          ? "FUTURES_CONTRACT"
          : "FUTURES_POINTS_ONLY",
    });
  }

  return contracts;
}

function getRealContractRegistry(trade) {
  const contracts =
    trade?.realBroker?.contracts ||
    trade?.brokerImport?.contracts ||
    [];

  return Array.isArray(contracts)
    ? clone(contracts)
    : [];
}

function setRealContractRegistry(
  trade,
  contracts
) {
  const rows =
    Array.isArray(contracts)
      ? clone(contracts)
      : [];

  trade.realBroker =
    trade.realBroker || {};

  trade.realBroker.contracts =
    clone(rows);

  trade.brokerImport =
    trade.brokerImport || {};

  // Mirror for Journal/frontend compatibility while realBroker.contracts
  // remains the canonical Engine 10 REAL per-contract registry.
  trade.brokerImport.contracts =
    clone(rows);
}

function closeRealContractRegistry({
  trade,
  closedContracts,
  fill,
}) {
  const registry =
    getRealContractRegistry(
      trade
    );

  if (!registry.length) {
    return {
      ok: false,
      error:
        "REAL_CONTRACT_REGISTRY_MISSING",
    };
  }

  const byId =
    new Map(
      registry.map(
        (contract) => [
          contract?.contractId,
          contract,
        ]
      )
    );

  for (
    const closed
    of Array.isArray(
      closedContracts
    )
      ? closedContracts
      : []
  ) {
    const contractId =
      normalizeId(
        closed?.contractId
      );

    const contract =
      byId.get(
        contractId
      );

    if (!contract) {
      return {
        ok: false,
        error:
          "REAL_CONTRACT_ID_NOT_FOUND_FOR_CLOSE",
        contractId,
      };
    }

    if (
      toUpper(
        contract?.status
      ) !== "OPEN"
    ) {
      return {
        ok: false,
        error:
          "REAL_CONTRACT_ALREADY_CLOSED",
        contractId,
      };
    }

    const contractFuturesContractCode =
      normalizeId(
        contract?.futuresContractCode
      )
        ? normalizeSymbol(
            contract.futuresContractCode
          )
        : parseRealFuturesContractIdentity({
            brokerSymbol:
              contract?.brokerSymbol,
          }).futuresContractCode;

    if (
      fill.futuresContractCode &&
      contractFuturesContractCode !==
        fill.futuresContractCode
    ) {
      return {
        ok: false,
        error:
          "REAL_CONTRACT_FUTURES_CONTRACT_MISMATCH",
        contractId,
        expectedFuturesContractCode:
          fill.futuresContractCode,
        contractFuturesContractCode,
      };
    }

    contract.status =
      "CLOSED";

    contract.closingBrokerTransactionId =
      fill.brokerTransactionId;

    contract.closingBrokerFillLegId =
      fill.brokerFillLegId;

    contract.closingBrokerOrderId =
      fill.brokerOrderId;

    contract.closingFillTime =
      fill.fillTime;

    contract.exitPrice =
      fill.fillPrice;

    contract.brokerSymbol =
      contract.brokerSymbol ||
      fill.brokerSymbol;

    contract.futuresContractCode =
      contractFuturesContractCode ||
      fill.futuresContractCode;

    contract.contractMonthCode =
      contract.contractMonthCode ||
      fill.contractMonthCode;

    contract.contractMonth =
      contract.contractMonth ||
      fill.contractMonth;

    contract.contractYear =
      contract.contractYear ??
      fill.contractYear;

    contract.realizedPoints =
      closed.realizedPoints;

    contract.grossRealizedPnL =
      closed.grossRealizedPnL;

    contract.pnlBasis =
      closed.pnlBasis;
  }

  setRealContractRegistry(
    trade,
    registry
  );

  return {
    ok: true,
  };
}

function createRealCampaign({
  trades,
  fill,
}) {
  const tradeId =
    makeRealTradeId(fill);

  const structuralSnapshot =
    readStructuralEntrySnapshot(
      fill.instrumentRoot
    );

  const structuralContextAtEntry =
    buildStructuralContextAtEntry({
      strategySnapshot:
        structuralSnapshot,
      brokerAccountLabel:
        fill.brokerAccountLabel,
      legacyJournalAccount:
        fill.journalAccount,
      fillTime:
        fill.fillTime,
      capturedAt:
        nowIso(),
    });

  const openingContracts =
    buildRealOpeningContracts({
      tradeId,
      fill,
    });

  const openingLots =
    openingContracts.map(
      (contract) => ({
        contractId:
          contract.contractId,

        brokerTransactionId:
          fill.brokerTransactionId,

        brokerFillLegId:
          fill.brokerFillLegId,

        brokerFillIdentity:
          fill.brokerFillIdentity,

        brokerSymbol:
          fill.brokerSymbol,

        futuresContractCode:
          fill.futuresContractCode,

        contractMonthCode:
          fill.contractMonthCode,

        contractMonth:
          fill.contractMonth,

        contractYear:
          fill.contractYear,

        qty:
          1,

        price:
          fill.fillPrice,

        fillTime:
          fill.fillTime,
      })
    );

  const classification=classifyRealCampaignAtEntry({
    brokerAccountLabel:fill.brokerAccountLabel,
    entryTime:fill.fillTime,
    brokerTransactionId:fill.brokerTransactionId,
  });
  const trade = {
    tradeId,
    performanceGroup:classification.ok ? classification.classification : fill.journalAccount,
    performanceClassificationSource:classification.ok ? classification.source : "LEGACY_COMPATIBILITY",
    performanceClassificationVersion:classification.registryVersion||null,

    identity: {
      tradeId,
      brokerTransactionId:
        fill.brokerTransactionId,

      brokerFillLegId:
        fill.brokerFillLegId,

      brokerFillIdentity:
        fill.brokerFillIdentity,

      brokerOrderId:
        fill.brokerOrderId,

      brokerDedupeKey:
        fill.brokerDedupeKey,
      strategyId:
        "schwab_real@broker",
      symbol:
        fill.instrumentRoot,
      direction:
        fill.direction,
      setupType:
        "SCHWAB_REAL_BROKER_CAMPAIGN",
    },

    source:
      "SCHWAB_BROKER_FILL",

    broker:
      "SCHWAB",

    accountMode:
      "REAL",

    journalAccount:
      fill.journalAccount,

    brokerAccountLabel:
      fill.brokerAccountLabel,

    symbol:
      fill.instrumentRoot,

    brokerSymbol:
      fill.brokerSymbol,

    normalizedInstrumentRoot:
      fill.instrumentRoot,

    futuresContractCode:
      fill.futuresContractCode,

    contractMonthCode:
      fill.contractMonthCode,

    contractMonth:
      fill.contractMonth,

    contractYear:
      fill.contractYear,

    strategyId:
      "schwab_real@broker",

    strategyAccountRole:
      structuralContextAtEntry
        ?.accountRole ||
      null,

    structuralContextAtEntry,

    timeframe:
      "BROKER",

    direction:
      fill.direction,

    setupType:
      "SCHWAB_REAL_BROKER_CAMPAIGN",

    assetType:
      "FUTURES",

    status:
      "OPEN",

    result:
      null,

    entry: {
      time:
        fill.fillTime,

      firstFillPrice:
        fill.fillPrice,

      price:
        fill.fillPrice,

      qty:
        fill.quantity,

      fillStatus:
        "FILLED",

      source:
        "SCHWAB_BROKER_FILL",

      orderType:
        "BROKER_EXECUTION",

      brokerTransactionId:
        fill.brokerTransactionId,

      brokerFillLegId:
        fill.brokerFillLegId,

      brokerFillIdentity:
        fill.brokerFillIdentity,

      brokerOrderId:
        fill.brokerOrderId,
    },

    realBroker: {
      broker:
        "SCHWAB",

      journalAccount:
        fill.journalAccount,

      brokerAccountLabel:
        fill.brokerAccountLabel,

      brokerSymbol:
        fill.brokerSymbol,

      normalizedInstrumentRoot:
        fill.instrumentRoot,

      futuresContractCode:
        fill.futuresContractCode,

      contractMonthCode:
        fill.contractMonthCode,

      contractMonth:
        fill.contractMonth,

      contractYear:
        fill.contractYear,

      dollarsPerPoint:
        fill.dollarsPerPoint,

      remainingLots:
        clone(openingLots),

      contracts:
        clone(openingContracts),
    },

    // Kept for Journal frontend compatibility with earlier TOS imports.
    brokerImport: {
      broker:
        "SCHWAB_THINKORSWIM",

      accountAlias:
        fill.journalAccount,

      brokerSymbol:
        fill.brokerSymbol,

      futuresContractCode:
        fill.futuresContractCode,

      contractMonthCode:
        fill.contractMonthCode,

      contractMonth:
        fill.contractMonth,

      contractYear:
        fill.contractYear,

      dollarsPerPoint:
        fill.dollarsPerPoint,

      remainingLots:
        clone(openingLots),

      contracts:
        clone(openingContracts),

      remainingAverageEntry:
        fill.fillPrice,

      grossRealizedTradePnL:
        null,

      actualCommission:
        fill.commission,

      futuresExchangeFees:
        fill.futuresExchangeFee,

      actualFees:
        fill.totalFees,

      netRealizedTradePnL:
        round2(
          0 -
          fill.totalFees
        ),

      dailyAccountPnL:
        null,
    },

    events: [],

    qty: {
      originalQty:
        fill.quantity,

      remainingQty:
        fill.quantity,

      cumulativeOpeningQuantity:
        fill.quantity,

      cumulativeFilledQuantity:
        fill.quantity,

      cumulativeExitQuantity:
        0,
    },

    summary: {
      openTime:
        fill.fillTime,

      closeTime:
        null,

      durationMinutes:
        null,

      realizedPoints:
        null,

      realizedPnL:
        null,

      grossRealizedPnL:
        null,

      actualCommission:
        fill.commission,

      futuresExchangeFees:
        fill.futuresExchangeFee,

      otherBrokerFees:
        fill.otherFees,

      actualFees:
        fill.totalFees,

      netRealizedPnL:
        round2(
          0 -
          fill.totalFees
        ),

      realizedR:
        null,

      percentReturn:
        null,

      // Daily futures settlement/account P&L is a separate
      // concept and is not manufactured by broker-fill ingestion.
      dailyAccountPnL:
        null,
    },

    review:
      baseReview(),

    createdAt:
      fill.fillTime,

    updatedAt:
      fill.fillTime,
  };

  trade.events.push(
    buildRealBrokerEvent({
      trade,
      fill,
      eventType:
        "REAL_ENTRY_FILL",
      remainingQty:
        fill.quantity,
    })
  );

  updateRealTradeAccounting(trade);

  trades.unshift(trade);

  return trade;
}

function applyRealScaleIn({
  trade,
  fill,
}) {
  const previousRemaining =
    toNumberOrNull(
      trade?.qty?.remainingQty
    ) ?? 0;

  const nextRemaining =
    round2(
      previousRemaining +
      fill.quantity
    );

  const currentLots =
    cloneRemainingLots(trade);

  const newContracts =
    buildRealOpeningContracts({
      tradeId:
        trade.tradeId,
      fill,
    });

  for (
    const contract
    of newContracts
  ) {
    currentLots.push({
      contractId:
        contract.contractId,

      brokerTransactionId:
        fill.brokerTransactionId,

      brokerSymbol:
        fill.brokerSymbol,

      futuresContractCode:
        fill.futuresContractCode,

      contractMonthCode:
        fill.contractMonthCode,

      contractMonth:
        fill.contractMonth,

      contractYear:
        fill.contractYear,

      qty:
        1,

      price:
        fill.fillPrice,

      fillTime:
        fill.fillTime,
    });
  }

  const contractRegistry = [
    ...getRealContractRegistry(
      trade
    ),
    ...newContracts,
  ];

  setRealContractRegistry(
    trade,
    contractRegistry
  );

  trade.realBroker =
    trade.realBroker || {};

  trade.realBroker.remainingLots =
    clone(currentLots);

  trade.brokerImport =
    trade.brokerImport || {};

  trade.brokerImport.remainingLots =
    clone(currentLots);

  trade.qty =
    trade.qty || {};

  trade.qty.remainingQty =
    nextRemaining;

  trade.qty.cumulativeOpeningQuantity =
    round2(
      (
        toNumberOrNull(
          trade?.qty?.cumulativeOpeningQuantity
        ) ?? 0
      ) +
      fill.quantity
    );

  trade.qty.cumulativeFilledQuantity =
    trade.qty.cumulativeOpeningQuantity;

  trade.qty.originalQty =
    Math.max(
      toNumberOrNull(
        trade?.qty?.originalQty
      ) ?? 0,
      nextRemaining
    );

  trade.entry =
    trade.entry || {};

  trade.entry.qty =
    trade.qty.originalQty;

  trade.entry.price =
    weightedAverageLots(
      currentLots
    );

  trade.events.push(
    buildRealBrokerEvent({
      trade,
      fill,
      eventType:
        "REAL_SCALE_IN_FILL",
      remainingQty:
        nextRemaining,
    })
  );

  trade.updatedAt =
    fill.fillTime;

  updateRealTradeAccounting(trade);

  return {
    trade,
    remainingQty:
      nextRemaining,
    eventType:
      "REAL_SCALE_IN_FILL",
  };
}

function applyRealClosingFill({
  trade,
  fill,
}) {
  const previousRemaining =
    toNumberOrNull(
      trade?.qty?.remainingQty
    ) ?? 0;

  if (
    fill.quantity >
    previousRemaining
  ) {
    return {
      ok: false,
      error:
        "REAL_EXIT_QUANTITY_EXCEEDS_REMAINING_QUANTITY",
      previousRemaining,
      fillQuantity:
        fill.quantity,
    };
  }

  const fifo =
    consumeRealFifoLots({
      lots:
        cloneRemainingLots(trade),
      quantity:
        fill.quantity,
      closePrice:
        fill.fillPrice,
      direction:
        fill.direction,
      dollarsPerPoint:
        fill.dollarsPerPoint,
      closingBrokerTransactionId:
        fill.brokerTransactionId,

      closingBrokerFillLegId:
        fill.brokerFillLegId,

      closingBrokerOrderId:
        fill.brokerOrderId,
      closingFillTime:
        fill.fillTime,

      futuresContractCode:
        fill.futuresContractCode,

      fallbackFuturesContractCode:
        getRealTradeFuturesContractCode(
          trade
        ),
    });

  if (!fifo.ok) {
    return fifo;
  }

  const nextRemaining =
    round2(
      previousRemaining -
      fill.quantity
    );

  trade.realBroker =
    trade.realBroker || {};

  trade.realBroker.remainingLots =
    clone(fifo.remainingLots);

  trade.brokerImport =
    trade.brokerImport || {};

  trade.brokerImport.remainingLots =
    clone(fifo.remainingLots);

  trade.qty =
    trade.qty || {};

  trade.qty.remainingQty =
    nextRemaining;

  trade.qty.cumulativeExitQuantity =
    round2(
      (
        toNumberOrNull(
          trade?.qty?.cumulativeExitQuantity
        ) ?? 0
      ) +
      fill.quantity
    );

  const eventType =
    nextRemaining === 0
      ? "REAL_FINAL_EXIT"
      : "REAL_PARTIAL_EXIT";

  trade.events.push(
    buildRealBrokerEvent({
      trade,
      fill,
      eventType,
      remainingQty:
        nextRemaining,
      eventRealizedPoints:
        fifo.eventRealizedPoints,
      grossEventRealizedPnL:
        fifo.grossEventRealizedPnL,
      closedContracts:
        fifo.closedContracts,
    })
  );

  const registryClose =
    closeRealContractRegistry({
      trade,
      closedContracts:
        fifo.closedContracts,
      fill,
    });

  if (!registryClose.ok) {
    return registryClose;
  }

  updateRealTradeAccounting(trade);

  if (nextRemaining === 0) {
    trade.status =
      "CLOSED";

    trade.summary.closeTime =
      fill.fillTime;

    trade.summary.durationMinutes =
      minutesBetweenIso(
        trade.summary.openTime ||
        trade.entry?.time,
        fill.fillTime
      );

    trade.result =
      computeResultFromRealizedPnL(
        firstDefined(
          trade.summary.netRealizedPnL,
          trade.summary.realizedPnL
        )
      );

    const alreadyClosed =
      trade.events.some(
        (event) =>
          event?.eventType ===
          "TRADE_CLOSED"
      );

    if (!alreadyClosed) {
      trade.events.push({
        eventType:
          "TRADE_CLOSED",

        ts:
          fill.fillTime,

        tradeId:
          trade.tradeId,

        broker:
          fill.broker,

        source:
          "engine10_journal",

        accountMode:
          "REAL",

        journalAccount:
          fill.journalAccount,

        brokerTransactionId:
          fill.brokerTransactionId,

        brokerFillLegId:
          fill.brokerFillLegId,

        brokerFillIdentity:
          fill.brokerFillIdentity,

        brokerOrderId:
          fill.brokerOrderId,

        brokerDedupeKey:
          `${fill.brokerDedupeKey}|TRADE_CLOSED`,

        price:
          fill.fillPrice,

        fillQuantity:
          0,

        qtyClosed:
          0,

        remainingQty:
          0,

        eventRealizedPoints:
          null,

        grossEventRealizedPnL:
          null,

        eventRealizedPnL:
          null,

        netEventRealizedPnL:
          null,

        commission:
          0,

        futuresExchangeFee:
          0,

        otherFees:
          0,

        totalFees:
          0,

        finalResult:
          trade.result,

        realizedPoints:
          trade.summary.realizedPoints,

        grossRealizedPnL:
          trade.summary.grossRealizedPnL,

        realizedPnL:
          trade.summary.realizedPnL,

        actualFees:
          trade.summary.actualFees,

        netRealizedPnL:
          trade.summary.netRealizedPnL,

        action:
          "CLOSE",

        reason:
          "TRADE_CLOSED",

        readOnlyBrokerObservation:
          true,
      });
    }
  } else {
    trade.status =
      "OPEN";

    trade.result =
      null;
  }

  trade.updatedAt =
    fill.fillTime;

  return {
    ok: true,
    trade,
    remainingQty:
      nextRemaining,
    eventType,
  };
}


function getRealCampaignOldestOpenLotTime(trade) {
  const lots =
    cloneRemainingLots(
      trade
    );

  const times =
    lots
      .map(
        (lot) =>
          Date.parse(
            lot?.fillTime ||
            ""
          )
      )
      .filter(
        Number.isFinite
      );

  if (times.length) {
    return Math.min(
      ...times
    );
  }

  return (
    Date.parse(
      trade?.entry?.time ||
      trade?.createdAt ||
      ""
    ) || 0
  );
}

function planRealMultiCampaignClose({
  openCampaigns,
  fill,
}) {
  const candidates = [];

  for (
    const trade
    of openCampaigns
  ) {
    const lots =
      cloneRemainingLots(
        trade
      );

    for (
      let lotIndex = 0;
      lotIndex <
      lots.length;
      lotIndex += 1
    ) {
      const lot =
        lots[
          lotIndex
        ];

      const lotQty =
        toNumberOrNull(
          lot?.qty
        ) ?? 0;

      if (
        lotQty <= 0
      ) {
        continue;
      }

      const lotFuturesContractCode =
        getRealLotFuturesContractCode(
          lot,
          getRealTradeFuturesContractCode(
            trade
          )
        );

      if (
        !lotFuturesContractCode
      ) {
        return {
          ok: false,
          error:
            "REAL_MULTI_CAMPAIGN_FIFO_FUTURES_CONTRACT_CODE_MISSING",
          tradeId:
            trade.tradeId,
          contractId:
            normalizeId(
              lot?.contractId
            ),
        };
      }

      if (
        lotFuturesContractCode !==
        fill.futuresContractCode
      ) {
        return {
          ok: false,
          error:
            "REAL_MULTI_CAMPAIGN_FIFO_FUTURES_CONTRACT_MISMATCH",
          tradeId:
            trade.tradeId,
          contractId:
            normalizeId(
              lot?.contractId
            ),
          expectedFuturesContractCode:
            fill.futuresContractCode,
          lotFuturesContractCode,
        };
      }

      candidates.push({
        trade,
        tradeId:
          trade.tradeId,
        lot,
        lotIndex,
        qty:
          lotQty,
        fillTimeMs:
          Date.parse(
            lot?.fillTime ||
            ""
          ) || 0,
        brokerTransactionId:
          normalizeId(
            lot?.brokerTransactionId
          ) || "",
        contractId:
          normalizeId(
            lot?.contractId
          ) || "",
      });
    }
  }

  candidates.sort(
    (a, b) =>
      a.fillTimeMs -
        b.fillTimeMs ||
      a.brokerTransactionId.localeCompare(
        b.brokerTransactionId
      ) ||
      a.contractId.localeCompare(
        b.contractId
      ) ||
      a.lotIndex -
        b.lotIndex
  );

  let remainingToAllocate =
    fill.quantity;

  const quantityByTradeId =
    new Map();

  const selectedContractIds =
    [];

  for (
    const candidate
    of candidates
  ) {
    if (
      remainingToAllocate <= 0
    ) {
      break;
    }

    const matchedQty =
      Math.min(
        remainingToAllocate,
        candidate.qty
      );

    quantityByTradeId.set(
      candidate.tradeId,
      (
        quantityByTradeId.get(
          candidate.tradeId
        ) || 0
      ) +
        matchedQty
    );

    /*
     * New REAL lots are qty:1. This loop also remains compatible
     * with legacy qty>1 lots by recording the same durable contractId
     * only once for audit display.
     */
    if (
      candidate.contractId
    ) {
      selectedContractIds.push(
        candidate.contractId
      );
    }

    remainingToAllocate -=
      matchedQty;
  }

  if (
    remainingToAllocate > 0
  ) {
    return {
      ok: false,
      error:
        "REAL_EXIT_QUANTITY_EXCEEDS_AGGREGATE_REMAINING_QUANTITY",
      aggregateRemainingQuantity:
        fill.quantity -
        remainingToAllocate,
      fillQuantity:
        fill.quantity,
      remainingToAllocate,
    };
  }

  const allocations =
    openCampaigns
      .filter(
        (trade) =>
          quantityByTradeId.has(
            trade.tradeId
          )
      )
      .map(
        (trade) => ({
          trade,
          quantity:
            quantityByTradeId.get(
              trade.tradeId
            ),
          oldestOpenLotTime:
            getRealCampaignOldestOpenLotTime(
              trade
            ),
        })
      )
      .sort(
        (a, b) =>
          a.oldestOpenLotTime -
            b.oldestOpenLotTime ||
          String(
            a.trade?.tradeId ||
            ""
          ).localeCompare(
            String(
              b.trade?.tradeId ||
              ""
            )
          )
      );

  return {
    ok: true,
    allocations,
    selectedContractIds,
  };
}

function splitRealClosingFillForAllocation({
  fill,
  quantity,
  allocatedQuantityBefore,
}) {
  const totalQuantity =
    fill.quantity;

  const isLastAllocation =
    allocatedQuantityBefore +
      quantity ===
    totalQuantity;

  const proportional =
    (
      value,
      alreadyAllocatedValue
    ) => {
      const total =
        normalizeRealFee(
          value
        );

      if (
        total === 0
      ) {
        return 0;
      }

      if (
        isLastAllocation
      ) {
        return round2(
          total -
          alreadyAllocatedValue
        );
      }

      return round2(
        total *
        (
          quantity /
          totalQuantity
        )
      );
    };

  return {
    ...fill,

    quantity,

    originalBrokerFillQuantity:
      totalQuantity,
  };
}

function applyRealClosingFillAcrossCampaigns({
  openCampaigns,
  fill,
}) {
  const plan =
    planRealMultiCampaignClose({
      openCampaigns,
      fill,
    });

  if (!plan.ok) {
    return plan;
  }

  for (
    const allocation
    of plan.allocations
  ) {
    if (
      realEventTimeIsOutOfOrder(
        allocation.trade,
        fill.fillTime
      )
    ) {
      return {
        ok: false,
        error:
          "REAL_FILL_OUT_OF_ORDER",
        brokerTransactionId:
          fill.brokerTransactionId,
        tradeId:
          allocation.trade.tradeId,
        fillTime:
          fill.fillTime,
      };
    }
  }

  let allocatedQuantityBefore =
    0;

  let allocatedCommission =
    0;

  let allocatedExchangeFee =
    0;

  let allocatedOtherFees =
    0;

  let allocatedTotalFees =
    0;

  const affectedTrades =
    [];

  const aggregateClosedContracts =
    [];

  let aggregateRealizedPoints =
    0;

  let aggregateGrossRealizedPnL =
    0;

  let hasRealizedPoints =
    false;

  let hasGrossRealizedPnL =
    false;

  for (
    let i = 0;
    i <
    plan.allocations.length;
    i += 1
  ) {
    const allocation =
      plan.allocations[
        i
      ];

    const isLast =
      i ===
      plan.allocations.length -
        1;

    const allocateFee =
      (
        total,
        alreadyAllocated
      ) => {
        const normalized =
          normalizeRealFee(
            total
          );

        if (isLast) {
          return round2(
            normalized -
            alreadyAllocated
          );
        }

        return round2(
          normalized *
          (
            allocation.quantity /
            fill.quantity
          )
        );
      };

    const allocatedFill = {
      ...fill,

      quantity:
        allocation.quantity,

      originalBrokerFillQuantity:
        fill.quantity,

      commission:
        allocateFee(
          fill.commission,
          allocatedCommission
        ),

      futuresExchangeFee:
        allocateFee(
          fill.futuresExchangeFee,
          allocatedExchangeFee
        ),

      otherFees:
        allocateFee(
          fill.otherFees,
          allocatedOtherFees
        ),

      totalFees:
        allocateFee(
          fill.totalFees,
          allocatedTotalFees
        ),
    };

    allocatedCommission =
      round2(
        allocatedCommission +
        allocatedFill.commission
      );

    allocatedExchangeFee =
      round2(
        allocatedExchangeFee +
        allocatedFill.futuresExchangeFee
      );

    allocatedOtherFees =
      round2(
        allocatedOtherFees +
        allocatedFill.otherFees
      );

    allocatedTotalFees =
      round2(
        allocatedTotalFees +
        allocatedFill.totalFees
      );

    const applied =
      applyRealClosingFill({
        trade:
          allocation.trade,
        fill:
          allocatedFill,
      });

    if (!applied.ok) {
      return {
        ...applied,
        affectedTradeIds:
          affectedTrades.map(
            (row) =>
              row.tradeId
          ),
      };
    }

    const event =
      allocation.trade
        ?.events
        ?.findLast?.(
          (row) =>
            sameNonEmpty(
              row?.brokerTransactionId,
              fill.brokerTransactionId
            ) &&
            Array.isArray(
              row?.closedContracts
            ) &&
            row.closedContracts.length > 0
        ) ||
      [...(
        allocation.trade
          ?.events ||
        []
      )]
        .reverse()
        .find(
          (row) =>
            sameNonEmpty(
              row?.brokerTransactionId,
              fill.brokerTransactionId
            ) &&
            Array.isArray(
              row?.closedContracts
            ) &&
            row.closedContracts.length > 0
        ) ||
      null;

    const closedContracts =
      Array.isArray(
        event?.closedContracts
      )
        ? event.closedContracts
        : [];

    aggregateClosedContracts.push(
      ...clone(
        closedContracts
      )
    );

    const eventRealizedPoints =
      toNumberOrNull(
        event
          ?.eventRealizedPoints
      );

    if (
      eventRealizedPoints !== null
    ) {
      aggregateRealizedPoints +=
        eventRealizedPoints;

      hasRealizedPoints =
        true;
    }

    const eventGrossRealizedPnL =
      toNumberOrNull(
        event
          ?.grossEventRealizedPnL
      );

    if (
      eventGrossRealizedPnL !== null
    ) {
      aggregateGrossRealizedPnL +=
        eventGrossRealizedPnL;

      hasGrossRealizedPnL =
        true;
    }

    affectedTrades.push({
      tradeId:
        allocation.trade
          .tradeId,

      quantity:
        allocation.quantity,

      status:
        allocation.trade
          .status,

      remainingQty:
        applied
          .remainingQty,

      eventType:
        applied
          .eventType,
    });

    allocatedQuantityBefore +=
      allocation.quantity;
  }

  const aggregateRemainingQty =
    openCampaigns.reduce(
      (
        sum,
        trade
      ) =>
        sum +
        (
          toNumberOrNull(
            trade
              ?.qty
              ?.remainingQty
          ) || 0
        ),
      0
    );

  return {
    ok: true,

    affectedTrades,

    affectedTradeIds:
      affectedTrades.map(
        (row) =>
          row.tradeId
      ),

    closedContracts:
      aggregateClosedContracts,

    remainingQty:
      aggregateRemainingQty,

    eventType:
      affectedTrades.length > 1
        ? "REAL_MULTI_CAMPAIGN_EXIT"
        : affectedTrades[0]
            ?.eventType ||
          "REAL_EXIT",

    eventRealizedPoints:
      hasRealizedPoints
        ? round2(
            aggregateRealizedPoints
          )
        : null,

    grossEventRealizedPnL:
      hasGrossRealizedPnL
        ? round2(
            aggregateGrossRealizedPnL
          )
        : null,

    allocatedCommission,
    allocatedExchangeFee,
    allocatedOtherFees,
    allocatedTotalFees,

    selectedContractIds:
      plan.selectedContractIds,
  };
}


export async function ingestRealBrokerFill(
  normalizedFill = {}
) {
  const fill =
    normalizeRealBrokerFill(
      normalizedFill
    );

  const validationErrors =
    validateRealBrokerFill(fill);

  if (validationErrors.length) {
    return {
      ok: false,
      created: false,
      updated: false,
      duplicate: false,
      journalCompleted: false,
      error:
        "INVALID_REAL_BROKER_FILL",
      reasonCodes:
        validationErrors,
      brokerTransactionId:
        fill.brokerTransactionId,
    };
  }

  const trades =
    readJournalTrades();

  const duplicate =
    findRealFillDuplicate(
      trades,
      fill
    );

  if (duplicate) {
    return {
      ok: true,
      brokerTransactionId:
        fill.brokerTransactionId,

      brokerFillLegId:
        fill.brokerFillLegId,

      brokerFillIdentity:
        fill.brokerFillIdentity,

      tradeId:
        duplicate.trade.tradeId,
      created: false,
      updated: false,
      duplicate: true,
      status:
        duplicate.trade.status,
      remainingQty:
        toNumberOrNull(
          duplicate.trade?.qty?.remainingQty
        ) ?? 0,
      journalCompleted: true,
      eventType:
        duplicate.event.eventType,
      reason:
        "REAL_BROKER_FILL_ALREADY_RECORDED",
      trade:
        duplicate.trade,
    };
  }

  const openCampaigns =
    findRealOpenCampaigns(
      trades,
      fill
    );

  /*
   * OPENING remains intentionally single-campaign.
   * Multiple matching OPEN campaigns are still ambiguous for scale-in.
   *
   * CLOSING is different: Schwab can legitimately send one closing fill
   * whose quantity spans more than one Engine 10 campaign. In that case
   * Engine 10 owns global FIFO across all matching campaigns.
   */
  if (
    fill.positionEffect ===
      "OPENING" &&
    openCampaigns.length >
      1
  ) {
    return {
      ok: false,
      created: false,
      updated: false,
      duplicate: false,
      journalCompleted: false,
      error:
        "AMBIGUOUS_REAL_CAMPAIGN_MATCH",
      brokerTransactionId:
        fill.brokerTransactionId,
      journalAccount:
        fill.journalAccount,
      instrumentRoot:
        fill.instrumentRoot,
      futuresContractCode:
        fill.futuresContractCode,
      direction:
        fill.direction,
      matchingTradeIds:
        openCampaigns.map(
          (trade) =>
            trade.tradeId
        ),
    };
  }

  const openTrade =
    openCampaigns[0] ||
    null;

  if (
    fill.positionEffect ===
      "OPENING" &&
    openTrade &&
    realEventTimeIsOutOfOrder(
      openTrade,
      fill.fillTime
    )
  ) {
    return {
      ok: false,
      created: false,
      updated: false,
      duplicate: false,
      journalCompleted: false,
      error:
        "REAL_FILL_OUT_OF_ORDER",
      brokerTransactionId:
        fill.brokerTransactionId,
      tradeId:
        openTrade.tradeId,
      fillTime:
        fill.fillTime,
    };
  }

  if (
    fill.positionEffect ===
      "OPENING"
  ) {
    if (!openTrade) {
      const latestCampaign =
        findMostRecentRealCampaign(
          trades,
          fill
        );

      const latestCloseTime =
        normalizeId(
          latestCampaign
            ?.summary
            ?.closeTime
        );

      if (
        latestCampaign &&
        latestCloseTime &&
        Date.parse(
          fill.fillTime
        ) <=
          Date.parse(
            latestCloseTime
          )
      ) {
        return {
          ok: false,
          created: false,
          updated: false,
          duplicate: false,
          journalCompleted: false,
          error:
            "REAL_FILL_OUT_OF_ORDER_AFTER_CLOSED_CAMPAIGN",
          brokerTransactionId:
            fill.brokerTransactionId,
          priorTradeId:
            latestCampaign.tradeId,
          fillTime:
            fill.fillTime,
          priorCloseTime:
            latestCloseTime,
        };
      }

      // Refuse unapproved pre-cutover campaigns before writing Journal state.
      // The two verified exceptions are keyed to exact account, transaction and timestamp.
      const openingClassification = classifyRealCampaignAtEntry({
        brokerAccountLabel: fill.brokerAccountLabel,
        brokerTransactionId: fill.brokerTransactionId,
        entryTime: fill.fillTime,
      });
      if (!openingClassification.ok) {
        return {
          ok: false,
          created: false,
          updated: false,
          duplicate: false,
          journalCompleted: false,
          error: openingClassification.error,
          brokerTransactionId: fill.brokerTransactionId,
        };
      }

      const trade =
        createRealCampaign({
          trades,
          fill,
        });

      writeJournalTrades(
        trades
      );

      return {
        ok: true,
        brokerTransactionId:
          fill.brokerTransactionId,
        tradeId:
          trade.tradeId,
        created: true,
        updated: false,
        duplicate: false,
        status:
          "OPEN",
        remainingQty:
          trade.qty
            .remainingQty,
        journalCompleted:
          true,
        eventType:
          "REAL_ENTRY_FILL",
        trade,
      };
    }

    const applied =
      applyRealScaleIn({
        trade:
          openTrade,
        fill,
      });

    writeJournalTrades(
      trades
    );

    return {
      ok: true,
      brokerTransactionId:
        fill.brokerTransactionId,
      tradeId:
        openTrade.tradeId,
      created: false,
      updated: true,
      duplicate: false,
      status:
        openTrade.status,
      remainingQty:
        applied.remainingQty,
      journalCompleted:
        true,
      eventType:
        applied.eventType,
      trade:
        openTrade,
    };
  }

  if (
    !openCampaigns.length
  ) {
    return {
      ok: false,
      created: false,
      updated: false,
      duplicate: false,
      journalCompleted: false,
      error:
        "REAL_OPEN_CAMPAIGN_NOT_FOUND",
      brokerTransactionId:
        fill.brokerTransactionId,
      journalAccount:
        fill.journalAccount,
      instrumentRoot:
        fill.instrumentRoot,
      futuresContractCode:
        fill.futuresContractCode,
      direction:
        fill.direction,
    };
  }

  /*
   * One matching campaign keeps the historical single-campaign path
   * exactly as before.
   */
  if (
    openCampaigns.length ===
    1
  ) {
    const singleTrade =
      openCampaigns[0];

    if (
      realEventTimeIsOutOfOrder(
        singleTrade,
        fill.fillTime
      )
    ) {
      return {
        ok: false,
        created: false,
        updated: false,
        duplicate: false,
        journalCompleted: false,
        error:
          "REAL_FILL_OUT_OF_ORDER",
        brokerTransactionId:
          fill.brokerTransactionId,
        tradeId:
          singleTrade.tradeId,
        fillTime:
          fill.fillTime,
      };
    }

    const applied =
      applyRealClosingFill({
        trade:
          singleTrade,
        fill,
      });

    if (!applied.ok) {
      return {
        ok: false,
        created: false,
        updated: false,
        duplicate: false,
        journalCompleted: false,
        brokerTransactionId:
          fill.brokerTransactionId,
        tradeId:
          singleTrade.tradeId,
        ...applied,
      };
    }

    writeJournalTrades(
      trades
    );

    return {
      ok: true,
      brokerTransactionId:
        fill.brokerTransactionId,
      tradeId:
        singleTrade.tradeId,
      tradeIds: [
        singleTrade.tradeId,
      ],
      created: false,
      updated: true,
      duplicate: false,
      status:
        singleTrade.status,
      remainingQty:
        applied.remainingQty,
      journalCompleted:
        true,
      eventType:
        applied.eventType,
      closedContracts:
        clone(
          singleTrade
            ?.events
            ?.findLast?.(
              (event) =>
                sameNonEmpty(
                  event
                    ?.brokerTransactionId,
                  fill
                    .brokerTransactionId
                )
            )
            ?.closedContracts ||
          []
        ),
      trade:
        singleTrade,
      trades: [
        singleTrade,
      ],
    };
  }

  /*
   * Multi-campaign close:
   * one immutable Schwab closing fill may span multiple matching
   * Engine 10 campaigns. Engine 10 allocates it by global FIFO while
   * preserving account/root/expiration/direction boundaries.
   */
  const applied =
    applyRealClosingFillAcrossCampaigns({
      openCampaigns,
      fill,
    });

  if (!applied.ok) {
    return {
      ok: false,
      created: false,
      updated: false,
      duplicate: false,
      journalCompleted: false,
      brokerTransactionId:
        fill.brokerTransactionId,
      journalAccount:
        fill.journalAccount,
      instrumentRoot:
        fill.instrumentRoot,
      futuresContractCode:
        fill.futuresContractCode,
      direction:
        fill.direction,
      matchingTradeIds:
        openCampaigns.map(
          (trade) =>
            trade.tradeId
        ),
      ...applied,
    };
  }

  writeJournalTrades(
    trades
  );

  const affectedTradeObjects =
    applied
      .affectedTradeIds
      .map(
        (tradeId) =>
          trades.find(
            (trade) =>
              trade.tradeId ===
              tradeId
          )
      )
      .filter(Boolean);

  const allAffectedClosed =
    affectedTradeObjects.every(
      (trade) =>
        toUpper(
          trade?.status
        ) ===
        "CLOSED"
    );

  return {
    ok: true,
    brokerTransactionId:
      fill.brokerTransactionId,

    tradeId:
      applied
        .affectedTradeIds[
        0
      ] || null,

    tradeIds:
      applied
        .affectedTradeIds,

    created: false,
    updated: true,
    duplicate: false,

    status:
      allAffectedClosed
        ? "CLOSED"
        : "OPEN",

    remainingQty:
      applied
        .remainingQty,

    journalCompleted:
      true,

    eventType:
      applied
        .eventType,

    closedContracts:
      applied
        .closedContracts,

    affectedTrades:
      applied
        .affectedTrades,

    selectedContractIds:
      applied
        .selectedContractIds,

    eventRealizedPoints:
      applied
        .eventRealizedPoints,

    grossEventRealizedPnL:
      applied
        .grossEventRealizedPnL,

    allocatedFees: {
      commission:
        applied
          .allocatedCommission,

      futuresExchangeFee:
        applied
          .allocatedExchangeFee,

      otherFees:
        applied
          .allocatedOtherFees,

      totalFees:
        applied
          .allocatedTotalFees,
    },

    trade:
      affectedTradeObjects[
        0
      ] || null,

    trades:
      affectedTradeObjects,
  };
}

export async function listTrades(
  filters = {}
) {
  let trades = readJournalTrades();

  const symbol =
    normalizeSymbol(filters?.symbol);

  const strategyId =
    String(
      filters?.strategyId || ""
    ).trim();

  const status =
    toUpper(filters?.status);

  const accountMode =
    toUpper(filters?.accountMode);

  if (symbol) {
    trades = trades.filter(
      (trade) =>
        normalizeSymbol(trade?.symbol) ===
        symbol
    );
  }

  if (strategyId) {
    trades = trades.filter(
      (trade) =>
        String(
          trade?.strategyId || ""
        ) === strategyId
    );
  }

  if (status) {
    trades = trades.filter(
      (trade) =>
        toUpper(trade?.status) ===
        status
    );
  }

  if (accountMode) {
    trades = trades.filter(
      (trade) =>
        toUpper(
          trade?.accountMode
        ) === accountMode
    );
  }

  trades.sort((a, b) => {
    const left =
      Date.parse(a?.createdAt || 0) ||
      0;

    const right =
      Date.parse(b?.createdAt || 0) ||
      0;

    return right - left;
  });

  return {
    ok: true,
    trades,
  };
}

export async function getTradeById(
  tradeId
) {
  const trades =
    readJournalTrades();

  const trade =
    trades.find(
      (item) =>
        String(item?.tradeId) ===
        String(tradeId)
    ) || null;

  if (!trade) {
    return {
      ok: false,
      error: "TRADE_NOT_FOUND",
      tradeId,
    };
  }

  return {
    ok: true,
    trade,
  };
}

export async function createTradeJournalEntryFromEngine8Fill({
  ticket = {},
  order = {},
  result = {},
}) {
  const action =
    getAction(ticket, order, result);

  if (action !== "NEW_ENTRY") {
    return {
      ok: true,
      created: false,
      skipped: true,
      reason: "NOT_OPENING_FILL",
      action,
    };
  }

  const status =
    getFillStatus(
      ticket,
      order,
      result
    );

  if (status !== "FILLED") {
    return {
      ok: true,
      created: false,
      skipped: true,
      reason: "ORDER_NOT_FILLED",
      action,
      status,
    };
  }

  const identity =
    getCanonicalIdentity(
      ticket,
      order,
      result
    );

  const trades =
    readJournalTrades();

  const existing =
    findExistingOpeningTrade(
      trades,
      identity
    );

  if (existing) {
    return {
      ok: true,
      created: false,
      skipped: true,
      reason:
        "TRADE_ALREADY_RECORDED",
      tradeId:
        existing.tradeId,
      status:
        existing.status,
      remainingQty:
        toNumberOrNull(
          existing?.qty?.remainingQty
        ),
      trade:
        existing,
    };
  }

  const eventTime =
    getEventTime(
      ticket,
      order,
      result
    );

  const fillQuantity =
    getFillQuantity(
      ticket,
      order,
      result
    );

  const fillPrice =
    getExecutionPrice(
      ticket,
      order,
      result
    );

  if (
    !identity.symbol ||
    !identity.strategyId
  ) {
    return {
      ok: false,
      created: false,
      error:
        "JOURNAL_IDENTITY_INCOMPLETE",
      missing: {
        symbol:
          !identity.symbol,
        strategyId:
          !identity.strategyId,
      },
    };
  }

  if (
    !Number.isFinite(fillQuantity) ||
    fillQuantity <= 0
  ) {
    return {
      ok: false,
      created: false,
      error:
        "INVALID_OPENING_FILL_QUANTITY",
      fillQuantity,
    };
  }

  const snapshot =
    readStrategySnapshot(identity.symbol);

  const strategyNode =
    snapshot?.strategies?.[
      identity.strategyId
    ] || null;

  const frozenSetup =
    buildFrozenSetup(
      snapshot,
      identity.strategyId
    );

  const openingPlan =
    getEngine9Plan(
      ticket,
      order,
      result,
      strategyNode
    );

  const riskBasis =
    getEngine7Risk(
      ticket,
      order,
      result,
      strategyNode
    );

  const strategy1Provenance =
    getStrategy1Provenance(
      ticket,
      order,
      result
    );

  const tradeId =
    makeTradeId({
      symbol:
        identity.symbol,

      strategyId:
        identity.strategyId,

      eventTime,
    });

  const assetType =
    toUpper(
      firstDefined(
        result?.assetType,
        order?.assetType,
        ticket?.assetType
      ) || "EQUITY"
    );

  const timeframe =
    strategyTimeframe(
      identity.strategyId,
      firstDefined(
        result?.timeframe,
        order?.timeframe,
        ticket?.timeframe
      )
    );

  const trade = {
    tradeId,

    identity: {
      tradeId,
      openingExecutionId:
        identity.executionId,
      executionId:
        identity.executionId,
      idempotencyKey:
        identity.idempotencyKey,
      orderId:
        identity.orderId,
      planId:
        identity.planId ||
        openingPlan.planId,
      candidateId:
        identity.candidateId,
      zoneId:
        identity.zoneId,
      laneId:
        identity.laneId,
      strategyId:
        identity.strategyId,
      symbol:
        identity.symbol,
      direction:
        identity.direction,
      setupType:
        identity.setupType,
      setupClass:
        identity.setupClass,
      setupGrade:
        identity.setupGrade,
      identitySetupKey:
        identity.identitySetupKey,
      candidateIdentityVersion:
        identity.candidateIdentityVersion,
      snapshotTime:
        identity.snapshotTime ||
        frozenSetup.snapshotTime,
    },

    symbol:
      identity.symbol,

    strategyId:
      identity.strategyId,

    timeframe,

    direction:
      identity.direction,

    setupType:
      identity.setupType,

    laneId:
      identity.laneId,

    setupClass:
      identity.setupClass,

    setupGrade:
      identity.setupGrade,

    identitySetupKey:
      identity.identitySetupKey,

    candidateIdentityVersion:
      identity.candidateIdentityVersion,

    strategy1Provenance,

    accountMode:
      accountModeFromPayload(
        ticket,
        order,
        result
      ),

    assetType,

    status: "OPEN",
    result: null,

    orderLink: {
      orderId:
        identity.orderId,
      idempotencyKey:
        identity.idempotencyKey,
      executionId:
        identity.executionId,
    },

    setup: {
      ...frozenSetup,

      snapshotTime:
        identity.snapshotTime ||
        frozenSetup.snapshotTime,

      candidateId:
        identity.candidateId,

      zoneId:
        identity.zoneId,

      planId:
        identity.planId ||
        openingPlan.planId,

      setupType:
        identity.setupType,

      laneId:
        identity.laneId,

      setupClass:
        identity.setupClass,

      setupGrade:
        identity.setupGrade,

      identitySetupKey:
        identity.identitySetupKey,

      candidateIdentityVersion:
        identity.candidateIdentityVersion,
    },

    openingPlan,

    riskBasis,

    entry: {
      time:
        eventTime,

      price:
        fillPrice,

      qty:
        fillQuantity,

      fillStatus:
        "FILLED",

      source:
        "ENGINE8_PAPER_FILL",

      orderType:
        toUpper(
          firstDefined(
            result?.orderType,
            order?.orderType,
            ticket?.orderType
          ) || "MARKET"
        ),

      executionId:
        identity.executionId,

      orderId:
        identity.orderId,

      idempotencyKey:
        identity.idempotencyKey,

      // Engine 8 MARKET entry (owner decision #425, Dec 3): the plan price is kept
      // for review beside the real fill above; null for non-market entries.
      plannedEntryPrice:
        toNumberOrNull(
          firstDefined(
            result?.plannedEntryPrice,
            order?.plannedEntryPrice
          )
        ),

      marketEntry:
        firstDefined(
          result?.marketEntry,
          order?.marketEntry
        ) ?? null,
    },

    option:
      assetType === "OPTION"
        ? {
            right:
              firstDefined(
                result?.option?.right,
                order?.option?.right,
                ticket?.option?.right
              ) ?? null,

            expiration:
              firstDefined(
                result?.option?.expiration,
                order?.option?.expiration,
                ticket?.option?.expiration
              ) ?? null,

            strike:
              toNumberOrNull(
                firstDefined(
                  result?.option?.strike,
                  order?.option?.strike,
                  ticket?.option?.strike
                )
              ),

            contractSymbol:
              firstDefined(
                result?.option?.contractSymbol,
                order?.option?.contractSymbol,
                ticket?.option?.contractSymbol
              ) ?? null,

            premiumEntry:
              fillPrice,
          }
        : null,

    events: [
      {
        eventType:
          "ENTRY_FILLED",

        ts:
          eventTime,

        tradeId,

        executionId:
          identity.executionId,

        idempotencyKey:
          identity.idempotencyKey,

        orderId:
          identity.orderId,

        price:
          fillPrice,

        qtyClosed:
          0,

        fillQuantity,

        remainingQty:
          fillQuantity,

        targetId:
          null,

        blockId:
          null,

        managementAction:
          null,

        exitReason:
          null,

        stopReason:
          null,

        reason:
          "ENTRY_FILLED",

        action:
          "NEW_ENTRY",

        source:
          "engine8_execution",

        eventRealizedPoints:
          null,

        eventRealizedPnL:
          null,

        pnlBasis:
          assetType === "OPTION"
            ? "OPTION_PREMIUM"
            : riskBasis?.dollarsPerPoint
              ? "FUTURES_CONTRACT"
              : "EQUITY_SHARE",
      },
    ],

    qty: {
      originalQty:
        fillQuantity,

      remainingQty:
        fillQuantity,

      cumulativeFilledQuantity:
        toNumberOrNull(
          firstDefined(
            result
              ?.cumulativeFilledQuantity,
            order
              ?.cumulativeFilledQuantity,
            ticket
              ?.cumulativeFilledQuantity
          )
        ) ??
        fillQuantity,

      cumulativeExitQuantity:
        0,
    },

    summary: {
      openTime:
        eventTime,

      closeTime:
        null,

      durationMinutes:
        null,

      realizedPnL:
        null,

      realizedPoints:
        null,

      realizedR:
        null,

      percentReturn:
        null,
    },

    review:
      baseReview(),

    createdAt:
      eventTime,

    updatedAt:
      eventTime,
  };

  if (isStrategy1PaperFutures(trade) && effectiveDollarsPerPoint({ riskBasis: trade.riskBasis }) === null) {
    trade.riskBasis = { ...(trade.riskBasis || {}), dollarsPerPoint: STRATEGY1_PAPER_MES_DOLLARS_PER_POINT, dollarsPerPointSource: "STRATEGY1_PAPER_MES" };
    if (Array.isArray(trade.events)) for (const e of trade.events) if (e?.pnlBasis === "EQUITY_SHARE") e.pnlBasis = "FUTURES_CONTRACT";
  }

  trades.unshift(trade);
  writeJournalTrades(trades);

  return {
    ok: true,
    created: true,
    skipped: false,
    tradeId,
    status: "OPEN",
    remainingQty:
      fillQuantity,
    trade,
  };
}

export async function applyEngine8ExecutionToJournal({
  ticket = {},
  order = {},
  result = {},
}) {
  const action =
    getAction(
      ticket,
      order,
      result
    );

  if (action === "NEW_ENTRY") {
    return createTradeJournalEntryFromEngine8Fill({
      ticket,
      order,
      result,
    });
  }

  if (
    action !== "REDUCE" &&
    action !== "EXIT"
  ) {
    return {
      ok: true,
      updated: false,
      skipped: true,
      reason:
        "ACTION_NOT_HANDLED",
      action,
    };
  }

  const status =
    getFillStatus(
      ticket,
      order,
      result
    );

  if (status !== "FILLED") {
    return {
      ok: true,
      updated: false,
      skipped: true,
      reason:
        "ORDER_NOT_FILLED",
      action,
      status,
    };
  }

  const identity =
    getCanonicalIdentity(
      ticket,
      order,
      result
    );

  const trades =
    readJournalTrades();

  const trade =
    findTradeForLifecycleUpdate(
      trades,
      identity
    );

  if (!trade) {
    return {
      ok: false,
      updated: false,
      error:
        "OPEN_TRADE_NOT_FOUND_FOR_EXECUTION",
      action,
      tradeId:
        identity.tradeId,
      executionId:
        identity.executionId,
      symbol:
        identity.symbol,
      strategyId:
        identity.strategyId,
    };
  }

  const duplicateEvent =
    eventAlreadyRecorded(
      trade,
      identity
    );

  if (duplicateEvent) {
    return {
      ok: true,
      updated: false,
      skipped: true,
      reason:
        "EXECUTION_EVENT_ALREADY_RECORDED",
      tradeId:
        trade.tradeId,
      status:
        trade.status,
      remainingQty:
        toNumberOrNull(
          trade?.qty?.remainingQty
        ),
      eventType:
        duplicateEvent.eventType,
      trade,
    };
  }

  if (trade.status === "CLOSED") {
    return {
      ok: true,
      updated: false,
      skipped: true,
      reason:
        "TRADE_ALREADY_CLOSED",
      tradeId:
        trade.tradeId,
      status:
        "CLOSED",
      remainingQty:
        0,
      trade,
    };
  }

  const fillQuantity =
    getFillQuantity(
      ticket,
      order,
      result
    );

  if (
    !Number.isFinite(fillQuantity) ||
    fillQuantity <= 0
  ) {
    return {
      ok: false,
      updated: false,
      error:
        "INVALID_EXIT_FILL_QUANTITY",
      action,
      fillQuantity,
      tradeId:
        trade.tradeId,
    };
  }

  const closePrice =
    getExecutionPrice(
      ticket,
      order,
      result
    );

  const previousRemaining =
    toNumberOrNull(
      trade?.qty?.remainingQty
    ) ?? 0;

  const reportedRemaining =
    getReportedRemainingQuantity(
      ticket,
      order,
      result
    );

  const calculatedRemaining =
    previousRemaining - fillQuantity;

  if (
    fillQuantity >
    previousRemaining
  ) {
    return {
      ok: false,
      updated: false,
      error:
        "EXIT_QUANTITY_EXCEEDS_REMAINING_QUANTITY",
      tradeId:
        trade.tradeId,
      previousRemaining,
      fillQuantity,
    };
  }

  // The Journal is responsible for the actual remaining position.
  // A caller-supplied remaining quantity must agree with the executed fill;
  // never clamp or silently let a malformed lifecycle event close a trade.
  if (
    !Number.isSafeInteger(fillQuantity) ||
    !Number.isSafeInteger(previousRemaining) ||
    (reportedRemaining !== null &&
      (
        !Number.isSafeInteger(reportedRemaining) ||
        reportedRemaining !== calculatedRemaining
      ))
  ) {
    return {
      ok: false,
      updated: false,
      error: "EXIT_REMAINING_QUANTITY_MISMATCH",
      tradeId: trade.tradeId,
      previousRemaining,
      fillQuantity,
      expectedRemainingQty: calculatedRemaining,
      reportedRemainingQty: reportedRemaining,
    };
  }

  const nextRemaining = calculatedRemaining;

  const eventTime =
    getEventTime(
      ticket,
      order,
      result
    );

  const management =
    resolveManagementEvent({
      action,
      ticket,
      order,
      result,
      remainingQty:
        nextRemaining,
    });

  const pnl =
    computeEventPnl({
      trade,
      closePrice,
      qtyClosed:
        fillQuantity,
    });

  const contractAllocations = strategy1PaperContractAllocations({
    trade,fillQuantity,closePrice,
  });

  trade.events =
    Array.isArray(trade.events)
      ? trade.events
      : [];

  trade.events.push({
    eventType:
      management.eventType,

    ts:
      eventTime,

    tradeId:
      trade.tradeId,

    executionId:
      identity.executionId,

    idempotencyKey:
      identity.idempotencyKey,

    orderId:
      identity.orderId,

    price:
      closePrice,

    qtyClosed:
      fillQuantity,

    fillQuantity,

    remainingQty:
      nextRemaining,

    targetId:
      management.targetId,

    blockId:
      management.blockId,

    managementAction:
      management.managementAction,

    exitReason:
      management.exitReason,

    stopReason:
      management.stopReason,

    reason:
      management.eventType,

    action,

    source:
      "engine8_execution",

    eventRealizedPoints:
      pnl.eventRealizedPoints,

    eventRealizedPnL:
      pnl.eventRealizedPnL,

    pnlBasis:
      pnl.pnlBasis,

    ...(contractAllocations ? {
      contractAllocations,
      allocationProvenance:"FROZEN_STRATEGY_1_PLAN",
    } : {}),
  });

  appendRunnerArmedEvent({
    trade,
    eventTime,
    identity,
    management,
  });

  trade.qty =
    trade.qty || {};

  trade.qty.originalQty =
    toNumberOrNull(
      trade.qty.originalQty
    ) ??
    toNumberOrNull(
      trade?.entry?.qty
    ) ??
    previousRemaining;

  trade.qty.remainingQty =
    nextRemaining;

  trade.qty.cumulativeExitQuantity =
    round2(
      (
        toNumberOrNull(
          trade?.qty
            ?.cumulativeExitQuantity
        ) ?? 0
      ) +
      fillQuantity
    );

  updateSummary(trade);

  if (nextRemaining === 0) {
    trade.status =
      "CLOSED";

    trade.summary.closeTime =
      eventTime;

    trade.summary.durationMinutes =
      minutesBetweenIso(
        trade.summary.openTime ||
        trade.entry?.time,
        eventTime
      );

    trade.summary.percentReturn =
      null;

    trade.result =
      computeResultFromRealizedPnL(
        trade.summary.realizedPnL
      );

    const alreadyClosed =
      trade.events.some(
        (event) =>
          event?.eventType ===
          "TRADE_CLOSED"
      );

    if (!alreadyClosed) {
      trade.events.push({
        eventType:
          "TRADE_CLOSED",

        ts:
          eventTime,

        tradeId:
          trade.tradeId,

        executionId:
          identity.executionId,

        idempotencyKey:
          identity.idempotencyKey,

        orderId:
          identity.orderId,

        price:
          closePrice,

        qtyClosed:
          0,

        fillQuantity:
          0,

        remainingQty:
          0,

        targetId:
          management.targetId,

        blockId:
          management.blockId,

        managementAction:
          management.managementAction,

        exitReason:
          management.exitReason,

        stopReason:
          management.stopReason,

        reason:
          "TRADE_CLOSED",

        action:
          "CLOSE",

        source:
          "engine10_journal",

        eventRealizedPoints:
          null,

        eventRealizedPnL:
          null,

        pnlBasis:
          null,

        finalResult:
          trade.result,

        realizedPoints:
          trade.summary.realizedPoints,

        realizedPnL:
          trade.summary.realizedPnL,

        realizedR:
          trade.summary.realizedR,
      });
    }
  } else {
    trade.status =
      "OPEN";

    trade.result =
      null;
  }

  if (
    trade.assetType === "OPTION" &&
    trade.option
  ) {
    const latestClosePrice =
      toNumberOrNull(closePrice);

    if (
      latestClosePrice !== null
    ) {
      trade.option.premiumLastExit =
        latestClosePrice;
    }
  }

  trade.updatedAt =
    eventTime;

  writeJournalTrades(trades);

  return {
    ok: true,
    updated: true,
    skipped: false,
    tradeId:
      trade.tradeId,
    status:
      trade.status,
    remainingQty:
      nextRemaining,
    eventType:
      management.eventType,
    journalCompleted:
      trade.status === "CLOSED" &&
      nextRemaining === 0,
    trade,
  };
}
