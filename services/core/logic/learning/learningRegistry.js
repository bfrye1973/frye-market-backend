// services/core/logic/learning/learningRegistry.js
// Engine Learning page — one entry per learning engine (owner request, Dec 6 2026).
// Adding an engine = adding one entry here. READ-ONLY: every source is only read, never written.
//
// Source types (see learningSources.js):
//   githubDoc        markdown file in this repo, read from GitHub main (5-min cache), deployed file as fallback
//   jsonLog          JSON array log file on this server (deployed data folder)
//   engine18Confluence  Engine 18 confluence scorecard files on the server disk (same reader as /api/v1/engine18/confluence)
//   none             engine has no learning output yet -> "NOT LEARNING YET" with the reason
//
// Entry start patterns: a line matching `entryStart` begins a new log entry.
const HEADING_OR_DATE = /^(#{2,3}\s|[-*]\s+\**\d{4}-\d{2}-\d{2}|\**\d{4}-\d{2}-\d{2})/;

export const LEARNING_ENGINES = Object.freeze([
  {
    id: "engine1-learner",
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
    name: "Engine 18 Confluence Scorecard",
    role: "Liquidity: scores every confluence cluster (held / broke) point-in-time, from 1m closes.",
    doing: "Runs every minute inside the level-record collector when it is on. Counts are descriptive until ~30+ decided cases per bucket.",
    staleAfterDays: 4,
    source: { type: "engine18Confluence", days: 14 },
    links: ["docs/engines/ENGINE18.md (Confluence scorecard)", "/api/v1/engine18/confluence"],
  },
]);

export function findLearningEngine(id, registry = LEARNING_ENGINES) {
  return registry.find((e) => e.id === id) || null;
}
