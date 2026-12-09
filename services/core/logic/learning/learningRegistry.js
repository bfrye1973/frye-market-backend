// services/core/logic/learning/learningRegistry.js
// Engine Learning page — one entry per learning engine (owner request, Dec 6 2026).
// Adding an engine = adding one entry here. READ-ONLY: every source is only read, never written.
//
// Source types (see learningSources.js):
//   githubDoc        markdown file in this repo, read from GitHub main (5-min cache), deployed file as fallback
//   jsonLog          JSON array log file on this server (deployed data folder)
//   engine18Confluence  Engine 18 confluence scorecard files on the server disk (same reader as /api/v1/engine18/confluence)
//   gearCoach        Engine 28 Gear Coach log on the server disk (same data as /api/v1/engine28/gear-coach)
//   none             engine has no learning output yet -> "NOT LEARNING YET" with the reason
//
// Entry start patterns: a line matching `entryStart` begins a new log entry.
// group: area heading on the page (owner, Dec 7 2026: show every learning/research bot, grouped by area).
const H2 = /^##\s/;
const TABLE_ROW_DATE = /^\|\s*20\d{2}-\d{2}-\d{2}\s*\|/;

export const LEARNING_GROUPS = Object.freeze([
  { id: "zones", label: "Zones (Engines 1, 2, 18)" },
  { id: "priceAction", label: "Price action (Engine 3)" },
  { id: "volume", label: "Volume (Engine 4)" },
  { id: "waves", label: "Waves (Engine 22)" },
  { id: "strategy", label: "Strategy & trades (Engines 6, 28, AMD)" },
]);

const HEADING_OR_DATE = /^(#{2,3}\s|[-*]\s+\**\d{4}-\d{2}-\d{2}|\**\d{4}-\d{2}-\d{2})/;

export const LEARNING_ENGINES = Object.freeze([
  {
    id: "engine1-learner",
    group: "zones",
    name: "Engine 1 Learner",
    role: "Daily zone lessons: grades every zone visit, trade at a zone and Analyst call after the close.",
    doing: "Runs once a day after the ES close. Writes one note per day to the learning log; a miss seen 3+ times becomes an automatic lesson [AUTO, pending owner review].",
    staleAfterDays: 4,
    source: {
      type: "githubDoc",
      path: "docs/engine1/LEARNING_LOG.md",
      order: "newestFirst",
      entryStart: HEADING_OR_DATE,
    },
    proposals: {
      label: "Auto lessons waiting for owner review",
      path: "docs/engine1/LESSONS.md",
      pattern: /^Lesson A\d+.*pending owner review.*$/gim,
    },
    facts: [{ label: "Owner lessons on file", path: "docs/engine1/LESSONS.md", pattern: /^Lesson \d+\b/gm }],
    links: [".claude/agents/engine1-learner.md", "docs/engine1/LESSONS.md", "docs/engines/ENGINE1.md (rule 14)"],
  },
  {
    id: "engine22-learner",
    group: "waves",
    name: "Engine 22 Learner",
    role: "Wave-call grading: checks each Engine 22 wave call against what price did next.",
    doing: "New Dec 6 2026. Writes graded wave calls to its learning log; lessons wait for owner review.",
    staleAfterDays: 4,
    source: {
      type: "githubDoc",
      path: "docs/engine22/LEARNING_LOG.md",
      order: "newestFirst",
      entryStart: HEADING_OR_DATE,
      emptyNote: "First run (Dec 6 2026) is in the owner's project log; repo entries start with the next run.",
    },
    proposals: {
      label: "Lessons waiting for owner review",
      path: "docs/engine22/LEARNING_LOG.md",
      pattern: /^.*pending owner review.*$/gim,
    },
    links: ["docs/engine22/LEARNING_LOG.md", "docs/engines/ENGINE22.md"],
  },
  {
    id: "engine22-trade-learning",
    group: "waves",
    name: "Engine 22 Trade Learning",
    role: "Engine 22G paper trade-decision log (legacy, SPY intraday_scalp@10m by default).",
    doing: "Manual job only: `node services/core/jobs/logEngine22TradeLearning.js` appends the current decision; `evaluateEngine22TradeOutcomes.js` writes outcomes. Never runs on its own.",
    staleAfterDays: 7,
    source: {
      type: "jsonLog",
      file: "engine22-trade-learning-log.json",
      emptyNote: "The job is manual-only and writes into the deploy folder, which a new deploy replaces.",
    },
    proposals: { label: "Decisions waiting for review (PENDING_REVIEW)", field: "reviewStatus", value: "PENDING_REVIEW" },
    links: ["services/core/jobs/logEngine22TradeLearning.js", "services/core/jobs/evaluateEngine22TradeOutcomes.js"],
  },
  {
    id: "engine28-coach",
    group: "strategy",
    name: "Engine 28 Coach",
    role: "Strategy learning: learn from every trade (win, loss, missed, avoided) to make Strategy 1 more efficient.",
    doing: "Coach (#438) is not started (docs/engine28/STATE.md). Micro Replay Learning v1 exists as an offline audit only.",
    source: {
      type: "none",
      reason:
        "Coach (#438) has not started. Micro Replay Learning v1 (services/core/jobs/auditMicroReplayLearning.js) is an offline command that prints its report to the console and stores nothing, and no endpoint serves it.",
    },
    links: ["docs/engine28/STATE.md", "docs/micro-replay-learning-v1.md", "services/core/logic/engine28a/buildMicroReplayLearning.js"],
  },
  {
    id: "engine3-zone-reader",
    group: "priceAction",
    name: "Engine 3 Zone Reader",
    role: "Price action at the zones: pattern library built one zone visit at a time.",
    doing: "Reader studies every zone visit and grows the pattern library (patterns, cases, candidates). Research only.",
    staleAfterDays: 7,
    source: {
      type: "githubDoc",
      path: "docs/engine3/zone-reader/PATTERN_LIBRARY.md",
      order: "oldestFirst",
      entryStart: /^###\s/,
    },
    proposals: {
      label: "Candidate patterns (watched until a 2nd clear example)",
      path: "docs/engine3/zone-reader/PATTERN_LIBRARY.md",
      pattern: /^\|\s*\(candidate\)\s*\|.*$/gim,
    },
    links: ["docs/engine3/zone-reader/PATTERN_LIBRARY.md", "docs/engine3/zone-reader/cases/", ".claude/agents/engine3-zone-reader.md"],
  },
  {
    id: "engine4-volume-lab",
    group: "volume",
    name: "Engine 4 Volume Lab",
    role: "Volume participation at the zones: scores v8 shadow reads vs live.",
    doing: "v8 runs in shadow. The Volume Lab scorecard is not published yet.",
    source: {
      type: "none",
      reason:
        "No Volume Lab scorecard or learning log in the repo or on an endpoint yet (v8 measurements so far live only in the owner's project docs).",
    },
    links: ["docs/engines/ENGINE4.md", ".claude/agents/engine4-volume-lab.md"],
  },
  {
    id: "engine6-permission",
    group: "strategy",
    name: "Engine 6 Trade Permission",
    role: "Trade permission (read-only here; this page never touches Engine 6).",
    doing: "Gives or refuses permission each cycle. It does not learn by itself.",
    source: {
      type: "none",
      reason:
        "Engine 6 has no learning log or lessons file. Learning from its approvals is Engine 28 Coach's job (#438, not started).",
    },
    links: ["docs/engines/ENGINE3.md §1"],
  },
  {
    id: "engine18-confluence",
    group: "zones",
    name: "Engine 18 Confluence Scorecard",
    role: "Liquidity: scores every confluence cluster (held / broke) point-in-time, from 1m closes.",
    doing: "Runs every minute inside the level-record collector when it is on. Counts are descriptive until ~30+ decided cases per bucket.",
    staleAfterDays: 4,
    source: { type: "engine18Confluence", days: 14 },
    links: ["docs/engines/ENGINE18.md (Confluence scorecard)", "/api/v1/engine18/confluence"],
  },
  // ---------------- added Dec 7 2026: every learning / research bot (owner request) ----------------
  {
    id: "engine1-analyst",
    group: "zones",
    name: "Engine 1 Analyst",
    role: "Zone keeper: checks every owner zone within 150 pts of price (look left for the midline, right for the width) and keeps the zones file right.",
    doing: "Scheduled runs; may edit the owner zones file under ENGINE1.md rule 13 (never while a trade is active, never the zone price is in).",
    source: {
      type: "none",
      reason: "No log file of its own yet. Its edits are the git history of services/core/data/es-smz-manual-zones.txt and short notes in docs/HANDOFF_LOG.md.",
    },
    links: [".claude/agents/engine1-analyst.md", "docs/engines/ENGINE1.md (rule 13)", "docs/engine1/LESSONS.md"],
  },
  {
    id: "engine1-grader",
    group: "zones",
    name: "Engine 1 Grader",
    role: "Zone health: grades each owner zone near price on every closed 10m bar (midline error, visits held/through, spacing) and scores Surveyor's proposals.",
    doing: "Research only. Grades are keyed by the zone registry's stable IDs.",
    source: {
      type: "none",
      reason: "No grade log in the repo yet; health cards go to the owner in reports. The zone registry (stable IDs only, no grades) is services/core/data/engine1-zone-registry.json.",
    },
    facts: [{ label: "Owner zones with a stable ID", path: "services/core/data/engine1-zone-registry.json", pattern: /"stableId"/g }],
    links: [".claude/agents/engine1-grader.md", "docs/engine1/ZONE_REGISTRY.md", "docs/engines/ENGINE1.md"],
  },
  {
    id: "engine1-surveyor",
    group: "zones",
    name: "Engine 1 Surveyor",
    role: "Zone finder: proposes negotiated zones the way the owner draws them (TIME and REJECTION zones, spacing rules), in shadow.",
    doing: "Shadow only; never writes the owner zones file. Chart indicator 'Engine 1 — Zone Finder (shadow)' when switched on.",
    source: {
      type: "none",
      reason: "Proposals are written on the server disk and served by /api/v1/engine1/zones only when ENGINE1_ZONES_ENABLED=true; this page does not read that endpoint. No proposal log in the repo.",
    },
    links: [".claude/agents/engine1-surveyor.md", "/api/v1/engine1/zones", "scripts/research/engine1Surveyor/", "docs/engine1/ZONE_REGISTRY.md"],
  },
  {
    id: "engine2-zone-finder",
    group: "zones",
    name: "Engine 2 Zone Finder",
    role: "Learns how the owner draws NEG and parent zones from his zone history and proposes zones in shadow.",
    doing: "Research only. Its proposer/scoring work was taken over by Engine 1 Surveyor (ENGINE1.md, #484/#487).",
    source: {
      type: "none",
      reason: "No Engine 2 output file on main (Engine 2 has no engine file yet). See the Engine 1 Surveyor card.",
    },
    links: [".claude/agents/engine2-zone-finder.md", "docs/engines/ZONE_AI_TEAM.md"],
  },
  {
    id: "engine18-zone-watcher",
    group: "zones",
    name: "Engine 18 Zone Watcher",
    role: "Watches every owner NEG zone (midline, edges) for liquidity: trade flow, volume profile, zone size class, DEFENDED / UNDEFENDED / BROKEN votes.",
    doing: "Confirmation only; never edits owner zones. Resting-order reads wait on the Plan B book and the Engine 18D audit (PR #400).",
    source: {
      type: "none",
      reason: "No Zone Watcher log or report in the repo yet. The confluence scorecard it builds on is the Engine 18 Confluence card.",
    },
    links: [".claude/agents/engine18-zone-watcher.md", "docs/engines/ENGINE18.md", "docs/engines/ZONE_AI_TEAM.md"],
  },
  {
    id: "engine3-zone-lab",
    group: "priceAction",
    name: "Engine 3 Zone Lab (daily learner)",
    role: "Engine 3's daily learner: after the ES close it grades every Engine 3 call and zone visit against what price did, and names the rulebook principle behind each miss.",
    doing: "Runs once a day after the close. Writes one note per day to the learning log; a miss of the same kind on 3+ days becomes a proposal for the owner (pending owner review). Never changes code or rules itself.",
    staleAfterDays: 4,
    source: {
      type: "githubDoc",
      path: "docs/engine3/LEARNING_LOG.md",
      order: "newestFirst",
      entryStart: HEADING_OR_DATE,
      emptyNote: "Daily runs start after the owner turns on the scheduled run (Dec 8 2026 rebuild, step 3).",
    },
    proposals: {
      label: "Proposals waiting for owner review",
      path: "docs/engine3/PROPOSALS.md",
      pattern: /^###\s+Proposal E3P-\d+.*pending owner review.*$/gim,
    },
    links: [".claude/agents/engine3-zone-lab.md", "docs/engine3/PROPOSALS.md", "docs/engines/ENGINE3.md"],
  },
  {
    id: "engine4-learner",
    group: "volume",
    name: "Engine 4 Learner",
    role: "Grades every Engine 4 volume read (and every missed or false read) once a day after the close; a miss seen 3 times becomes a proposed lesson.",
    doing: "Planned daily at 15:05 AZ after the bar archive. Never changes a rule itself.",
    source: {
      type: "none",
      reason: "Not built yet: docs/engine4/LESSONS.md and docs/engine4/daily/ do not exist on main.",
    },
    links: [".claude/agents/engine4-learner.md", "docs/engines/ENGINE4.md"],
  },
  {
    id: "engine4-session-clock",
    group: "volume",
    name: "Engine 4 Session Clock",
    role: "Tracks the ES trading clock (Sunday open, overnight, pre-market, regular, post-close, halt) and volume per part of the day, so Engine 4 compares like with like.",
    doing: "Monitoring and baseline-health reports only.",
    source: {
      type: "none",
      reason: "Reports only; no log file. Clock code: services/core/logic/engine4/v8/marketClock.js.",
    },
    links: [".claude/agents/engine4-session-clock.md", "services/core/logic/engine4/v8/marketClock.js", "docs/engines/ENGINE4.md"],
  },
  {
    id: "engine22-wave-analyst",
    group: "waves",
    name: "Engine 22 Wave Analyst",
    role: "Writes the 30-minute Micro/Submicro wave read for ES (and on events: new pivot, sweep, level touch, count break).",
    doing: "Research only; never gives trade permission; never changes owner labels.",
    source: {
      type: "none",
      reason: "Reads are logged to the Master Sheet History and the forecast ledger, outside this repo; no repo log file.",
    },
    links: [".claude/agents/engine22-wave-analyst.md", "docs/engine22/WAVE_READ_PLAYBOOK.md", "docs/engine22/WAVE_RULES.md"],
  },
  {
    id: "engine22-scorer",
    group: "waves",
    name: "Engine 22 Scorer",
    role: "Scores wave counts and Fib levels against what price did (forecast ledger, outcomes, calibration).",
    doing: "Report A2 (#455) is on main; counts are descriptive until calibrated.",
    source: { type: "githubDoc", path: "docs/engine22/SCORER_REPORT.md", order: "newestFirst", entryStart: H2 },
    links: [".claude/agents/engine22-scorer.md", "docs/engine22/SCORER_REPORT.md", "docs/engines/ENGINE22.md"],
  },
  {
    id: "engine28-backtester",
    group: "strategy",
    name: "Engine 28 Backtester",
    role: "Tests owner trading questions on all saved Strategy 1 trades (point-in-time, no lookahead) and answers in plain words.",
    doing: "Research only (#435). One row per backtest in the index; each report lives in its PR until merged.",
    staleAfterDays: 14,
    source: { type: "githubDoc", path: "docs/engine28/backtests/README.md", order: "newestFirst", entryStart: TABLE_ROW_DATE },
    links: ["docs/engine28/backtests/README.md", "docs/engine28/STATE.md"],
  },
  {
    id: "engine28-what-if",
    group: "strategy",
    name: "Engine 28 What-If Log",
    role: "Logs what other rules ($300 sizing, +40 add, edge half-stop, 15% zone-width stop) would have done on every Strategy 1 PAPER trade. SHADOW — not traded.",
    doing: "Built in PR #660 (owner decision Dec 7). Runs every 5 min once merged and the owner sets ENGINE28_WHAT_IF_LOG_ENABLED.",
    source: {
      type: "none",
      reason: "Not live yet: PR #660 is not merged and its flag is off. Output will be served at /api/v1/engine28/what-if.",
    },
    links: ["/api/v1/engine28/what-if (after PR #660)", "docs/engine28/STATE.md"],
  },
  {
    id: "engine28-gear-coach",
    group: "strategy",
    name: "Engine 28 Gear Coach",
    role: "Records the ES Master score, gear, the five lights and the Engine 25 cockpit readings at every Strategy 1 entry and exit, and rebuilds past trades since Nov 25. Record only — no trading effect.",
    doing: "Owner approved Dec 9. Recorder built; runs once the owner sets ENGINE28_GEAR_COACH_ENABLED. Studies gear shifts vs entries and exits; proposes rules only.",
    staleAfterDays: 3,
    source: { type: "gearCoach", endpoint: "/api/v1/engine28/gear-coach" },
    links: ["/api/v1/engine28/gear-coach", ".claude/agents/engine28-gear-coach.md", "docs/engine28/STATE.md"],
  },
  {
    id: "engine28-watchdog",
    group: "strategy",
    name: "Engine 28 Watchdog",
    role: "Phone alerts for every Strategy 1 PAPER trade: taken, each exit, stop moves (#439).",
    doing: "Live since Nov 29 (part 1). Part 2 (not-taken, pipeline, end-of-day report) waits on #412.",
    source: {
      type: "none",
      reason: "Sends phone alerts only; it keeps a dedupe ledger on the server disk, not a learning log.",
    },
    links: ["services/core/logic/alerts/paperTradeAlertLedger.js", "docs/engine28/STATE.md"],
  },
  {
    id: "engine28-verifier",
    group: "strategy",
    name: "Engine 28 Verifier",
    role: "Automatic PAPER verification: did each approved trade execute and get recorded correctly (#412).",
    doing: "Built; waiting on reviews of PRs #419/#422 and the owner's merge OK.",
    source: {
      type: "none",
      reason: "Verification receipts live in PRs #419/#422 (not merged); nothing published on main yet.",
    },
    links: ["docs/engine28/STATE.md"],
  },
  {
    id: "engine28-pipeline-doctor",
    group: "strategy",
    name: "Engine 28 Pipeline Doctor",
    role: "Step 3B of every cycle: names the first engine that stopped a trade.",
    doing: "Runs every cycle. Gap: does not cover Engines 22 and 27 yet (#433).",
    source: {
      type: "none",
      reason: "Per-cycle diagnosis served at /api/v1/engine28a/pipeline-doctor; it is not a learning log and this page does not read it.",
    },
    links: ["/api/v1/engine28a/pipeline-doctor", "docs/engines/ENGINE28.md"],
  },
  {
    id: "engine28-daily-trade-review",
    group: "strategy",
    name: "Engine 28 Daily Trade Review",
    role: "Per-day view of trades taken, approvals, refusals, zone at approval and Engine 3 flips (Verifier, #493).",
    doing: "Display only; live on the dashboard page after Journal.",
    source: {
      type: "none",
      reason: "Built on request from saved data at /api/v1/daily-trade-review?date=; no stored log, and this page does not read it.",
    },
    links: ["/api/v1/daily-trade-review", "docs/engine28/STATE.md"],
  },
  {
    id: "amd-strategy",
    group: "strategy",
    name: "AMD Strategy",
    role: "ICT AMD cycle detector for ES (accumulation, manipulation sweep, fair value gap, distribution). Research and confirmation only.",
    doing: "Detector and replay built; thresholds change only with the owner's OK.",
    source: { type: "githubDoc", path: "docs/strategies/AMD_REPLAY_REPORT.md", order: "newestFirst", entryStart: H2 },
    links: [".claude/agents/amd-strategy.md", "docs/strategies/AMD_REPLAY_REPORT.md", "docs/strategies/AMD_CYCLE.md", "services/core/logic/strategies/amd/"],
  },
  {
    id: "strategies-agent",
    group: "strategy",
    name: "Strategies agent",
    role: "Designs and validates other ES strategy detectors with point-in-time replay statistics. Research only.",
    doing: "Its first strategy is AMD (see the AMD Strategy card).",
    source: {
      type: "none",
      reason: "No detector or report besides AMD on main yet.",
    },
    links: [".claude/agents/strategies.md", "docs/strategies/AMD_CYCLE.md"],
  },
]);

export function findLearningEngine(id, registry = LEARNING_ENGINES) {
  return registry.find((e) => e.id === id) || null;
}
