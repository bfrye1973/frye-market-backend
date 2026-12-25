# Engine 13 → Engine 22 Manager — Turn off texts

Date: 2026-12-25 AZ. Status: DESIGN / read-only audit; no implementation, merge or deploy.

Brian's requested policy: keep #1 KILLED, #2 UNKNOWN, #6 closed-10m line break (rank 0), #9 AI EMERGENCY, #12 daily cap. Mute #3 stand-down reminder, #4 stand-down extreme, #5 ranks 4/5, #7 ranks 1/2/3, #8 bot lane disagreement, #10 AI CONFLICT, #11 AI REACTION, #13 legacy transition questions, #14 alert system notices. #3 supersedes the Dec 10 repeating-reminder request; #14 removes phone notification of alert-system failure/restart (logs remain). No change to #15–20.

## Audit finding / question for Engine 22 Manager

Current transition/transitionAlertsV1.js blob e44b8e9a8775cc6badc671bd176aa9c84e19cb8c, buildTransitionAlert lines 108–144, explicitly formats legacy non-NESTING/non-W3_END transitions as `owner count broken` / `count broken`. countGateV1.js independently builds KILLED and UNKNOWN alerts, but equivalence of all legacy invalidation rules to the count gate has not been established. Please identify which legacy rule IDs can produce a count break not covered by the count gate, and confirm whether to retain those as critical #1 notifications. Until resolved, do not blanket-mute legacy count breaks.

## Proposed implementation

One Engine 22-local phone policy, no shared Pushover title filtering or global switch changes. Filter structured status changes before composing messages, including pending mixed messages; retain rank 0 and discard muted changes with logs. Consume suppressed queued event identities durably without marking them as delivered; prevent old queued events from resurfacing on re-enable. Keep stand-down state, card output, AI wake/read logic and trading untouched. Preserve GO, squeeze and all non-Engine-22 alerts. Verify receipt handling and pending queues before choosing exact suppression hooks.

## Acceptance and release

Test all nine muted categories, all five retained categories, mixed candle rank 0 only, pending queue/restart/re-enable, and legacy count-break coverage. Use fake sender, no production push. Independent review of exact head required. PR begins DESIGN and lists removed/bypassed/weakened notifications. No merge until Brian writes `merge #<number>`. No deploy or environment change now.
