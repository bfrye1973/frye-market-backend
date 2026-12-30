// Engine 22 wave cards: is the count on this card Brian's own, and does it still hold?
// Locked by Brian, 12/30/2026 12:07 AZ: "One rule for your count. It comes off only if your own line breaks, price closes past the first proof line on
// your card, or you say so." On 12/29 19:01 and 12/30 13:21 the bot put an other idea of his own in the place of Brian's Submicro C down.
// No proof line of the bot is drawn on Brian's card today, so nothing the bot wrote for himself counts as one: while his count holds, the bot may only
// keep it, or say that the wave may be over. Breaking his own line, or Brian saying so, takes it off.
// A count of his that the bot took a wave further: the wave running now is the bot's, and the Card Builder's door guards Brian's points (botGate.js).
const madeByHim = c => c.madeBy === "owner" || (c.brianPart?.points ?? 0) >= c.points.length;
export const isBriansCard = (card, count) => Boolean(count && !count.blank && madeByHim(count) && !card.broken && card.status !== "DONE" && card.status !== "NO_COUNT");
