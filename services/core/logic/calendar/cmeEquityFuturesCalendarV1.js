// CME equity index futures (ES / MES) holiday closures and early closes, Chicago time. ONE shared place (Sentinel #744 follow-up):
// the Engine 22 count gate session (countGateV1.globexOpenAtV1) and the P16 stand-down reminders both read it.
//   CLOSED      : no trading that CT calendar day, and no evening session the day before (Globex reopens 17:00 CT after it).
//   EARLY_CLOSE : trading halts at `haltCt` that CT day and reopens 17:00 CT (or stays closed if the next day is CLOSED / a weekend).
// Source: CME Group holiday calendar (cmegroup.com/tools-information/holiday-calendar), checked 2026-12-10. CME finalises hours
// about two weeks before each holiday: re-check each year's entries against the CME notice when it is published. Add years here only.
export const CME_EQUITY_HOLIDAYS = Object.freeze({
  "2026-01-01": {type: "CLOSED", name: "New Year's Day"},
  "2026-01-19": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Martin Luther King Jr. Day"},
  "2026-02-16": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Presidents Day"},
  // Good Friday 2026 fell on the March jobs report: equity index futures had an abbreviated session, Globex closed 08:15 CT
  // (CME 2026 Good Friday clearing advisory; no settlement, April 2 settlement used). Thursday evening opened as usual.
  "2026-04-03": {type: "EARLY_CLOSE", haltCt: "08:15", name: "Good Friday (abbreviated equity session, NFP day)"},
  "2026-05-25": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Memorial Day"},
  "2026-06-19": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Juneteenth"},
  "2026-07-03": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Independence Day (observed)"},
  "2026-09-07": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Labor Day"},
  "2026-11-26": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Thanksgiving"},
  "2026-11-27": {type: "EARLY_CLOSE", haltCt: "12:15", name: "Day after Thanksgiving"},
  "2026-12-24": {type: "EARLY_CLOSE", haltCt: "12:15", name: "Christmas Eve"},
  "2026-12-25": {type: "CLOSED", name: "Christmas Day"},
  "2027-01-01": {type: "CLOSED", name: "New Year's Day"},
  "2027-01-18": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Martin Luther King Jr. Day"},
  "2027-02-15": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Presidents Day"},
  "2027-03-26": {type: "CLOSED", name: "Good Friday"},
  "2027-05-31": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Memorial Day"},
  "2027-06-18": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Juneteenth (observed)"},
  "2027-07-05": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Independence Day (observed)"},
  "2027-09-06": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Labor Day"},
  "2027-11-25": {type: "EARLY_CLOSE", haltCt: "12:00", name: "Thanksgiving"},
  "2027-11-26": {type: "EARLY_CLOSE", haltCt: "12:15", name: "Day after Thanksgiving"},
  // Christmas 2027 is a Saturday: CME's 2027 calendar lists the Christmas schedule for 24-26 December and no trading for trade date
  // 12/24/2027; New Year's Eve 2027 markets open (New Year's Day 2028 is a Saturday, no closure).
  "2027-12-24": {type: "CLOSED", name: "Christmas (observed)"},
});
const hm = s => { const [h, m] = String(s).split(":").map(Number); return h * 60 + m; };
const nextDay = ymd => { const d = new Date(`${ymd}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
// Holiday rule for one Chicago-time moment: {closed: true, holiday} when a holiday closes the market, else null (regular schedule).
export function cmeEquityHolidayClosedV1({ymdCt, minuteCt, calendar = CME_EQUITY_HOLIDAYS} = {}) {
  const today = calendar[ymdCt], tomorrow = calendar[nextDay(ymdCt)];
  if (today?.type === "CLOSED") return {closed: true, holiday: {date: ymdCt, ...today}};
  if (today?.type === "EARLY_CLOSE" && minuteCt >= hm(today.haltCt) && minuteCt < 17 * 60) return {closed: true, holiday: {date: ymdCt, ...today}};
  if (tomorrow?.type === "CLOSED" && minuteCt >= 17 * 60) return {closed: true, holiday: {date: nextDay(ymdCt), ...tomorrow}};
  return null;
}
