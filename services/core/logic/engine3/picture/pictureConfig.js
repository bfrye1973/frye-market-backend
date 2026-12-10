// Engine 3 PICTURE — every number in one place, each labelled OWNER (Brian said it) or GUESS (to be checked
// against his chart in rebuild step 2). Describes only.

export const PICTURE_VERSION = "engine3.picture.v1";

export const CONTEXT_CONFIG = Object.freeze({
  swingBarsEachSide: 2,     // 5m swing = higher/lower than 2 completed 5m bars each side
  swingWindowMin: 180,      // swings read over the last 3 hours
  swingsShown: 10,
  legsShown: 4,
  legShrinkRatio: 0.9,      // a leg "shrinks" when it is under 90% of the one before (same as reader bounceShrinkRatio)
  structureTolPts: 0.5,     // highs within 0.5 pt count as equal, not lower / higher
  triesWindowMin: 120,      // "tried N times" looks at the last 2 hours of 5m bars
  triesTolPts: 1.5,         // touches within 1.5 pts of the level are the same level
  triesTurnPts: 2,          // the 5m bar must close at least 2 pts back away from the level
  triesMin: 2,
  slicedThroughMin: 30,     // through a zone in 30 min or less = sliced through
  zonesStoryWithinPts: 150, // the story names zones within 150 pts of price (Engine 1 window)
  zoneVisitsShown: 3,       // last 3 visits per zone in the story (all are in the data)
});

export const CONTEXT_PROVENANCE = Object.freeze({
  swingBarsEachSide: "GUESS", swingWindowMin: "OWNER (last 30 min to an hour, plus the bigger move — Dec 10)",
  legShrinkRatio: "GUESS", structureTolPts: "GUESS", triesWindowMin: "OWNER (last hour or two — Dec 10)",
  triesTolPts: "GUESS", triesTurnPts: "GUESS", triesMin: "GUESS", slicedThroughMin: "GUESS",
  zonesStoryWithinPts: "OWNER (±150 pts, Engine 1 rule)", zoneVisitsShown: "GUESS",
});

export const CHART_CONFIG = Object.freeze({
  width: 1400,
  height: 820,
  views: {
    // Made at every 10m close (owner Dec 10: "take a pic so it can understand what is going on in last hour";
    // main view = his dashboard chart: 10m candles, about 1.5 days).
    closeup5m: { tf: "5m", hours: 2, title: "ES 5M · LAST 2 HOURS", emas: [20, 50] },
    dashboard10m: { tf: "10m", hours: 30, title: "ES 10M · DASHBOARD VIEW", emas: [10, 20, 50, 200] },
    macro1h: { tf: "1h", hours: 120, title: "ES 1H · LAST 5 DAYS", emas: [20, 50, 200] },
  },
  // Same colours as the dashboard chart (Frye-Dashboard RowChart: EMA10 amber, EMA20 blue, EMA50 green, EMA200 purple).
  emaColors: { 10: "#f59e0b", 20: "#3b82f6", 50: "#10b981", 200: "#a855f7" },
  volumePaneFrac: 0.16,
  rightLabelPx: 170,
  zoneNearPts: 60,          // zones within 60 pts of the visible range are drawn
});
