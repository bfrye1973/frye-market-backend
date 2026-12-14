"""Volume Turn add-on v2: the shared synthetic fixture's expected values are what
scripts/score_engine25_10m_turns.py (the source of truth) computes. The JS port
(services/core/logic/engine25/volumeTurn/ownerSequence.js) is checked against the same
values in engine25VolumeTurnV2.test.js. SYNTHETIC data only."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts"))
import score_engine25_10m_turns as s  # noqa: E402

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "engine25VolumeTurn" / "sequenceParity.json"


class ParityTest(unittest.TestCase):
    def test_scorer_matches_fixture(self):
        fx = json.loads(FIXTURE.read_text(encoding="utf-8"))
        self.assertEqual({c["case"] for c in fx["cases"]}, {"SEQUENCE_COMPLETE", "WRONG_ORDER"})
        for c in fx["cases"]:
            w = s.find_weakens(c["hourly"], c["es"])
            b = s.find_bursts(c["ten"], c["params"]["band"], c["params"]["confirm"])
            fire = [x["t"] for x in b if any(y["side"] == x["side"] and x["t"] - s.SEQ_DEFAULTS["seqPreMin"] * 60000 <= y["t"] < x["t"] for y in w)]
            wk = ("t", "side", "metric", "from", "to", "spanMinutes", "partialHourInSpan")
            bk = ("t", "side", "burstUtc", "unusualVolume", "priorMedian", "flipUtc", "flipMetric", "flipMetrics", "qualifyingReadings")
            self.assertEqual([{k: x[k] for k in wk} for x in w], c["expected"]["weakens"], c["case"])
            self.assertEqual([{k: x[k] for k in bk} for x in b], c["expected"]["bursts"], c["case"])
            self.assertEqual(fire, c["expected"]["firings"], c["case"])

    def test_defaults_unchanged(self):
        # If these change, update ownerSequence.js SEQ_DEFAULTS in the same PR.
        self.assertEqual(s.SEQ_DEFAULTS, {"weakenPts": 10.0, "weakenHours": 2, "extremeLookbackMin": 120,
                                          "burstMult": 2.0, "burstPrior": 6, "burstFloor": 5.0, "burstFlipCandles": 2,
                                          "seqPreMin": 240, "burstPostMin": 20})


if __name__ == "__main__":
    unittest.main()
