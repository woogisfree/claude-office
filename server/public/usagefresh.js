// Decides what a usage value is still worth: current, outdated but worth showing, just reset, or unknown.
// The window (panel.js) and the menu bar (main.swift, through JavaScriptCore) both use this file, so they cannot disagree.
// This file has no dependency on the page, so the tests can run it directly.
const USAGE_STALE_MS = 150000;          // older than this is shown as "as of ... ago"
const USAGE_LIMIT_MS = 6 * 3600 * 1000; // older than this says nothing about now
const USAGE_RESET_MS = 150000;          // how long "reset" is shown while waiting for the first value of the new window

// Reads one limit of the claude.ai response. The format is not a public spec, so field names are interpreted loosely.
function toWindow(o) {
  if (!o || typeof o !== 'object') return null;
  const p = o.utilization ?? o.used_percentage ?? o.percentage ?? o.percent;
  if (p === null || p === undefined || !Number.isFinite(Number(p))) return null;
  let r = o.resets_at ?? o.reset_at ?? o.resetsAt;
  if (typeof r === 'string') r = Date.parse(r) / 1000;
  return { pct: Number(p), resetsAt: Number.isFinite(r) ? r : 0 };
}

// w is {pct, resetsAt (seconds)} and updatedAt is when it was read. Returns {kind, used, left, age}, or null when the usage is unknown.
function judgeUsage(w, updatedAt, now = Date.now()) {
  if (!w) return null;
  const resetMs = (w.resetsAt || 0) * 1000, age = Math.max(0, now - (updatedAt || 0));
  // A value read before the reset belongs to the previous window. The limit was full right after the reset, but what was used since then is unknown.
  if (resetMs && resetMs <= now && (updatedAt || 0) < resetMs) return now - resetMs <= USAGE_RESET_MS ? { kind: 'reset', used: 0, left: 100, age } : null;
  if (age > USAGE_LIMIT_MS) return null;
  const used = Math.min(100, Math.max(0, w.pct));
  return { kind: age > USAGE_STALE_MS ? 'stale' : 'fresh', used, left: Math.round(100 - used), age };
}

// Of two usage values ({ok, fiveHour, weekly, updatedAt}, or null), the one that was read later.
function newerUsage(a, b) {
  if (!a || !a.ok) return b && b.ok ? b : null;
  return b && b.ok && (b.updatedAt || 0) > (a.updatedAt || 0) ? b : a;
}

// The percentage left of the 5-hour limit for the menu bar, or -1 when it is unknown.
// appJson is the claude.ai response read at appAt, and fileJson is the answer of /api/usage. Both may be empty.
function menuFiveHourLeft(appJson, appAt, fileJson, now = Date.now()) {
  const app = appJson ? { ok: true, fiveHour: toWindow(JSON.parse(appJson).five_hour), updatedAt: appAt } : null;
  const u = newerUsage(app, fileJson ? JSON.parse(fileJson) : null);
  const v = u && judgeUsage(u.fiveHour, u.updatedAt, now);
  return v ? v.left : -1;
}
