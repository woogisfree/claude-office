// Night lighting tests: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '../server/public');
// A canvas context that only remembers the filled rectangles and the blend mode they were filled with.
const recorder = () => {
  const fills = [];
  let clipped = false;
  const target = {
    fills,
    clip() { clipped = true; }, restore() { clipped = false; },
    fillRect(x, y, w, h) { fills.push({ x, y, w, h, clipped, op: target.globalCompositeOperation }); },
  };
  return new Proxy(target, { get: (o, k) => (k in o ? o[k] : k === 'probe' ? undefined : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
};

test('at night the darkness is cleared over the window only, not over the wall beside it', () => {
  const main = recorder(), night = recorder();
  const el = () => ({ getContext: () => main, clientWidth: 1200, clientHeight: 800 });
  const ctx = vm.createContext({
    document: { querySelector: el, createElement: () => ({ getContext: () => night }) },
    location: { search: '?hour=23&weather=0' }, URLSearchParams, window: {}, localStorage: { getItem: () => null, setItem() {} },
    compile: () => ({}), OUT: '#000', // from art.js
  });
  for (const f of ['layout.js', 'sky.js']) vm.runInContext(fs.readFileSync(path.join(pub, f), 'utf8'), ctx);
  const win = { x: 10, y: 10, w: 209, h: 36 };
  vm.runInContext(`L.W = 320; L.H = 272; L.win = ${JSON.stringify(win)}; drawWindows(L.win.x, L.win.w, L.win.y, L.win.h, 0);`, ctx);
  // The view outside is clipped to the window, so only the frame and the sill count outside of it.
  const drawn = [win, ...main.fills.filter((r) => !r.clipped)];
  vm.runInContext('drawNight([])', ctx);
  const cleared = night.fills.filter((r) => r.op === 'destination-out');
  const covers = (list, x, y) => list.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  const wall = [], dark = [];
  for (let y = 0; y < 70; y++) for (let x = 0; x < 320; x++) {
    const isWindow = covers(drawn, x, y), isCleared = covers(cleared, x, y);
    if (isCleared && !isWindow) wall.push(`${x},${y}`);
    if (isWindow && !isCleared) dark.push(`${x},${y}`);
  }
  assert.deepEqual(wall.slice(0, 5), [], `${wall.length} wall pixels stay bright`);
  assert.deepEqual(dark.slice(0, 5), [], `${dark.length} window pixels are darkened`);
});
