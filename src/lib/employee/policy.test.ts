// Run: npm test   (Node 23.6+ runs TypeScript test files directly)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS, attendancePercent, classifyDay, countLeaveDays, earlyMinutes, focusRatio,
  lateMinutes, mergeSettings, monthDays
} from "./policy.ts";

const s = DEFAULT_SETTINGS; // Mon–Sat, 09:30–18:30, 15 min grace, present ≥ 6h
const H = 3600;

test("mergeSettings keeps defaults and ignores malformed values", () => {
  const m = mergeSettings({ shift: { start: "10:00", end: "25:99" }, workingDays: [1, 9], leavePolicy: { sick: 5, casual: -1 }, holidays: ["2026-12-25", "bad"] });
  assert.equal(m.shift.start, "10:00");
  assert.equal(m.shift.end, "18:30");
  assert.deepEqual(m.workingDays, s.workingDays);
  assert.equal(m.leavePolicy.sick, 5);
  assert.equal(m.leavePolicy.casual, 12);
  assert.deepEqual(m.holidays, ["2026-12-25"]);
});

test("late and early minutes respect the grace period", () => {
  assert.equal(lateMinutes(9 * 60 + 44, s), 0); // 09:44, inside grace
  assert.equal(lateMinutes(9 * 60 + 50, s), 5); // 09:50 → 5 min past 09:45
  assert.equal(earlyMinutes(18 * 60 + 20, s), 0); // 18:20, inside grace
  assert.equal(earlyMinutes(17 * 60, s), 75); // 17:00 → 75 min before 18:15
});

test("countLeaveDays skips Sundays and holidays; half day is 0.5", () => {
  // 2026-12-19 Sat … 2026-12-22 Tue; Sunday 20th is off.
  assert.equal(countLeaveDays("2026-12-19", "2026-12-22", false, s), 3);
  assert.equal(countLeaveDays("2026-12-21", "2026-12-21", true, s), 0.5);
  assert.equal(countLeaveDays("2026-12-20", "2026-12-20", false, s), 0);
  assert.equal(countLeaveDays("2026-12-24", "2026-12-26", false, { ...s, holidays: ["2026-12-25"] }), 2);
  assert.equal(countLeaveDays("2026-12-22", "2026-12-21", false, s), 0);
});

test("classifyDay", () => {
  const today = "2026-12-16";
  const c = (date: string, worked: number, leave: { halfDay: boolean } | null = null) => classifyDay({ date, today, workedSeconds: worked, leave, settings: s });
  assert.equal(c("2026-12-15", 7 * H), "present");
  assert.equal(c("2026-12-15", 2 * H), "half_day");
  assert.equal(c("2026-12-15", 0), "absent");
  assert.equal(c("2026-12-13", 0), "weekend"); // Sunday
  assert.equal(c("2026-12-15", 0, { halfDay: false }), "leave");
  assert.equal(c("2026-12-15", 3 * H, { halfDay: true }), "half_day");
  assert.equal(c(today, 0), "in_progress");
  assert.equal(c(today, 2 * H), "in_progress");
  assert.equal(c(today, 6 * H), "present");
  assert.equal(c("2026-12-17", 0), "upcoming");
  assert.equal(c("2026-12-17", 0, { halfDay: false }), "leave");
  assert.equal(classifyDay({ date: "2026-12-15", today, workedSeconds: 0, leave: null, settings: { ...s, holidays: ["2026-12-15"] } }), "holiday");
});

test("attendancePercent ignores leave, weekends and today", () => {
  assert.equal(attendancePercent(["present", "present", "half_day", "absent", "leave", "weekend", "in_progress"]), 62.5);
  assert.equal(attendancePercent(["leave", "weekend"]), null);
});

test("focusRatio and monthDays", () => {
  assert.equal(focusRatio(3 * H, H), 75);
  assert.equal(focusRatio(0, 0), null);
  assert.equal(monthDays("2026-02").length, 28);
  assert.equal(monthDays("2028-02").length, 29);
});

test("half-day threshold, overtime and the performance score", async () => {
  const { overtimeSeconds, performanceScore } = await import("./policy.ts");
  const strict = mergeSettings({ halfDayMinHours: 3 });
  assert.equal(classifyDay({ date: "2026-03-02", today: "2026-03-10", workedSeconds: 2 * H, leave: null, settings: strict }), "absent");
  assert.equal(classifyDay({ date: "2026-03-02", today: "2026-03-10", workedSeconds: 4 * H, leave: null, settings: strict }), "half_day");
  assert.equal(classifyDay({ date: "2026-03-02", today: "2026-03-10", workedSeconds: 2 * H, leave: null, settings: s }), "half_day", "default 0 keeps any work a half day");
  assert.equal(mergeSettings({ halfDayMinHours: 99 }).halfDayMinHours, s.presentMinHours, "never above the present threshold");
  assert.equal(overtimeSeconds(10 * H, s), 1 * H);
  assert.equal(overtimeSeconds(8 * H, s), 0);
  // 30/30/25/15 weights; missing task data is left out and the rest re-weighted.
  assert.equal(performanceScore({ attendance: 100, focus: 80, hoursPercent: 120, taskCompletion: 50 }, s), 30 * 1 + 30 * 0.8 + 25 * 1 + 15 * 0.5);
  assert.equal(performanceScore({ attendance: 100, focus: 50, hoursPercent: 100, taskCompletion: null }, s), Math.round(((100 * 30 + 50 * 30 + 100 * 25) / 85) * 10) / 10);
  assert.equal(performanceScore({ attendance: null, focus: null, hoursPercent: null, taskCompletion: null }, s), null);
  assert.equal(mergeSettings({ activityIntervalSeconds: 7 }).activityIntervalSeconds, 10);
  assert.equal(mergeSettings({ idleThresholdSeconds: 5 }).idleThresholdSeconds, 30);
});
