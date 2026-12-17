// Usage freshness tests: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../server/public/usagefresh.js'), 'utf8');
const { judgeUsage, newerUsage, menuFiveHourLeft, toWindow } = vm.runInContext(`${src}; ({ judgeUsage, newerUsage, menuFiveHourLeft, toWindow })`, vm.createContext({}));

const MIN = 60_000, H = 60 * MIN, NOW = 1_800_000_000_000;
const win = (pct, resetInMs) => ({ pct, resetsAt: (NOW + resetInMs) / 1000 });
const kind = (w, age) => judgeUsage(w, NOW - age, NOW)?.kind ?? null;

test('judgeUsage: a recent value is fresh, an older one is stale, and a very old one is unknown', () => {
  assert.equal(kind(win(30, 2 * H), MIN), 'fresh');
  assert.equal(kind(win(30, 2 * H), 10 * MIN), 'stale');
  assert.equal(kind(win(30, 48 * H), 7 * H), null);
  assert.equal(judgeUsage(win(30, 2 * H), NOW, NOW).left, 70);
  assert.equal(judgeUsage(null, NOW, NOW), null);
});

test('judgeUsage: a value from before the reset is full for a moment and then unknown, not 100% left forever', () => {
  assert.equal(kind(win(80, -MIN), 5 * MIN), 'reset');
  assert.equal(judgeUsage(win(80, -MIN), NOW - 5 * MIN, NOW).left, 100);
  assert.equal(kind(win(24, -30 * MIN), H), null);
  assert.equal(kind(win(24, -6 * 24 * H), 7 * 24 * H), null);
});

test('judgeUsage: a value read after its reset time is trusted', () => {
  const v = judgeUsage(win(12, -10 * MIN), NOW - MIN, NOW);
  assert.equal(v.kind, 'fresh');
  assert.equal(v.left, 88);
});

test('newerUsage: an old status line file does not replace a newer value', () => {
  const a = { ok: true, updatedAt: 200 }, b = { ok: true, updatedAt: 100 };
  assert.equal(newerUsage(a, b), a);
  assert.equal(newerUsage(b, a), a);
  assert.equal(newerUsage(null, b), b);
  assert.equal(newerUsage(a, { ok: false }), a);
  assert.equal(newerUsage(null, { ok: false }), null);
});

test('menuFiveHourLeft: uses the newer source and gives -1 when nothing is known', () => {
  const app = JSON.stringify({ five_hour: { utilization: 40, resets_at: new Date(NOW + H).toISOString() } });
  const file = (age) => JSON.stringify({ ok: true, fiveHour: win(10, H), weekly: null, updatedAt: NOW - age });
  assert.equal(menuFiveHourLeft(app, NOW - MIN, file(H), NOW), 60);
  assert.equal(menuFiveHourLeft(app, NOW - H, file(MIN), NOW), 90);
  assert.equal(menuFiveHourLeft('', 0, file(MIN), NOW), 90);
  assert.equal(menuFiveHourLeft(app, NOW - 7 * H, '', NOW), -1);
  assert.equal(menuFiveHourLeft('', 0, '{"ok":false}', NOW), -1);
});

test('toWindow: reads the known field names and rejects anything else', () => {
  assert.equal(toWindow({ utilization: 5, resets_at: '2026-12-17T00:00:00Z' }).resetsAt, Date.parse('2026-12-17T00:00:00Z') / 1000);
  assert.equal(toWindow({ utilization: 0, resets_at: null }).resetsAt, 0);
  assert.equal(toWindow({}), null);
  assert.equal(toWindow(null), null);
});
