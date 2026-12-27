// Draws the themed room, desks, monitors, chairs, paper stacks, and mugs pixel by pixel.
const PAL = {
  office: { wall: '#50617f', stripe: '#50617f', rail: '#6c7f9f', wains: '#445470', wainsHi: '#4e5f7d', base: '#2c374d', fA: '#b98a5e', fB: '#b28358', seam: '#a97b50', rug: '#5b86a3', rugHi: '#6592af', rugEdge: '#4b7390', rugLine: '#527b97', desk: '#8f5c38', deskHi: '#b47c50', deskLo: '#6d4429', rest: '#5f9088', restHi: '#86b5aa', restLo: '#45706a' },
  mine: { wall: '#4a3a2f', stripe: '#43342a', rail: '#6a5444', wains: '#33281f', wainsHi: '#46372b', base: '#1e1712', fA: '#5e4d3f', fB: '#564638', seam: '#3b2f26', rug: '#2e241d', rugHi: '#4a3b30', rugEdge: '#6a5444', rugLine: '#241b15', desk: '#7d7d86', deskHi: '#a4a4ae', deskLo: '#52525a', rest: '#7a5a3c', restHi: '#9a7650', restLo: '#58402a' },
  xmas: { wall: '#2f6b46', stripe: '#2a5f3e', rail: '#d8c07a', wains: '#8a2b2b', wainsHi: '#a83838', base: '#5a1c1c', fA: '#e2d8c8', fB: '#d9cebd', seam: '#c0b4a0', rug: '#b33a3a', rugHi: '#d95a5a', rugEdge: '#e8d9a8', rugLine: '#8a2b2b', desk: '#2f7a4e', deskHi: '#4ea072', deskLo: '#1f5236', rest: '#c24a4a', restHi: '#e06a6a', restLo: '#8a3030' },
};
const pal = () => PAL[theme] || PAL.office;
const hh = (a, b) => hash(`${a},${b}`);

// A box with rounded corners (one pixel cut from each corner) and an outline
function pbox(x, y, w, h, fill, hi, lo) {
  rect(x + 1, y, w - 2, h, OUT); rect(x, y + 1, w, h - 2, OUT);
  rect(x + 1, y + 1, w - 2, h - 2, fill);
  if (hi) rect(x + 2, y + 1, w - 4, 1, hi);
  if (lo) rect(x + 1, y + h - 2, w - 2, 1, lo);
}

const PLANT = [
  '......gg......', '..gg..gGg..gg.', '.gGgg.gGg.gGg.', '.gGGggggggGGg.', '..gGGgggggGg..', '...ggGgGggg...', '....ggGGgg....',
  '.....gGGg.....', '......GG......', '......GG......', '..oooooooooo..', '..opppppppPo..', '...opppppPo...', '...opppppPo...', '...oPPPPPPo...', '....oooooo....',
];
const spPlant = () => cached('plant', () => compile(PLANT, { g: '#6aa84a', G: '#3f7a35', o: OUT, p: '#c07a4a', P: '#8a5230' }));
const CLAWD_PAL = { d: '#e07a55', e: '#1a0f0a' };
const CLAWD_S = ['.dddddd.', '.dedded.', 'dddddddd', '.dddddd.', '.d.dd.d.'];
const spClawdS = () => cached('clawdS', () => compile(CLAWD_S, CLAWD_PAL));

// The wall, floor, and rugs never animate, so they are painted once and copied from a cached canvas on later frames.
// The cache is rebuilt when the theme or the size of the room changes. Painting happens on the main canvas first, then the result is copied.
let roomCache = { key: '', canvas: null };
function drawRoomBase() {
  const key = [theme, L.W, L.H, L.offX, L.cw, L.aisleX].join('|');
  if (roomCache.canvas && roomCache.key === key) { ctx.drawImage(roomCache.canvas, 0, 0); return; }
  if (ctx.probe) { ctx.note('room cache is rebuilt', Math.random()); return; } // the real pass that follows rebuilds it
  paintRoomBase();
  if (cv.width !== L.W || cv.height !== L.H) { roomCache = { key: '', canvas: null }; return; } // the canvas is not resized yet, so nothing is safe to keep
  const c = roomCache.canvas || document.createElement('canvas');
  c.width = L.W; c.height = L.H;
  c.getContext('2d').drawImage(cv, 0, 0);
  roomCache = { key, canvas: c };
}

function paintRoomBase() {
  const p = pal();
  // Wall: vertical-stripe wallpaper, chair-rail molding, baseboard
  rect(0, 0, L.W, WALL_H, p.wall);
  for (let x = 0; x < L.W; x += 8) rect(x, 0, 2, WALL_H - 16, p.stripe);
  rect(0, WALL_H - 18, L.W, 2, p.rail);
  rect(0, WALL_H - 16, L.W, 16, p.wains); rect(0, WALL_H - 16, L.W, 1, p.wainsHi);
  if (theme !== 'office') for (let x = 4; x < L.W; x += 20) { rect(x, WALL_H - 13, 14, 9, p.wainsHi); rect(x + 1, WALL_H - 12, 12, 7, p.wains); }
  rect(0, WALL_H - 3, L.W, 3, p.base);
  if (theme === 'mine') for (let i = 0; i < 40; i++) { const rx = hh(i, 1) % L.W, ry = hh(i, 2) % (WALL_H - 20); rect(rx, ry, 3 + (i % 3), 2, p.wains); rect(rx, ry, 3 + (i % 3), 1, p.rail); }
  if (theme === 'office') { paintOfficeFloor(p); return; }
  // Mine and Christmas floor: wooden planks, with plank lengths staggered within a row.
  rect(0, WALL_H, L.W, L.H - WALL_H, p.fA);
  for (let r = 0, y = WALL_H; y < L.H; y += 6, r++) {
    rect(0, y, L.W, 1, p.seam);
    for (let x = ((r * 23) % 40) - 40; x < L.W; x += 40) { rect(x, y, 1, 6, p.seam); if (hh(r, x) % 3 === 0) rect(x + 8 + (hh(r, x) % 20), y + 2, 4, 2, p.fB); }
    for (let k = 0; k < 3; k++) rect(hh(r, k) % L.W, y + 2 + (k % 3), 2, 1, p.fB);
  }
  // Lay rugs in the corridor (behind the first row) and the aisle.
  // The corridor and the vertical aisle form one T-shaped runner rug. It is drawn as outer outline, cream border, then inner fill, so there is no visible seam.
  const rugs = [[L.offX, WALL_H, L.cw, CORR_H], [L.aisleX - AISLE / 2 + 2, WALL_H, AISLE - 4, L.H - WALL_H]];
  for (const [rx, ry, rw, rh] of rugs) rect(rx - 1, ry - 1, rw + 2, rh + 2, OUT);
  for (const [rx, ry, rw, rh] of rugs) rect(rx, ry, rw, rh, p.rugEdge);
  for (const [rx, ry, rw, rh] of rugs) rect(rx + 2, ry + 2, rw - 4, rh - 4, p.rug);
  // The inner diamond pattern uses global coordinates, so it stays continuous where the two rugs meet.
  for (const [rx, ry, rw, rh] of rugs) {
    for (let xx = rx + 3; xx < rx + rw - 3; xx++) for (let yy = ry + 3; yy < ry + rh - 3; yy++) {
      const mx = ((xx % 8) + 8) % 8, my = ((yy % 8) + 8) % 8;
      if ((mx === 4 && my === 4) || (mx === 3 && my === 4) || (mx === 5 && my === 4) || (mx === 4 && my === 3) || (mx === 4 && my === 5)) rect(xx, yy, 1, 1, p.rugHi);
      else if (mx === 0 && my === 0) rect(xx, yy, 1, 1, p.rugHi);
    }
  }
  // Add a thin inner line along the border for a rug-like finish.
  for (const [rx, ry, rw, rh] of rugs) { rect(rx + 2, ry + 2, rw - 4, 1, p.rugLine); rect(rx + 2, ry + rh - 3, rw - 4, 1, p.rugLine); }
}

// The office floor: calm wooden planks, a strip of light tiles along the wall (the pantry), and a plain carpet in the aisle.
function paintOfficeFloor(p) {
  rect(0, WALL_H, L.W, L.H - WALL_H, p.fA);
  for (let r = 0, y = WALL_H; y < L.H; y += 8, r++) {
    rect(0, y, L.W, 1, p.seam);
    for (let x = ((r * 29) % 48) - 48; x < L.W; x += 48) { rect(x, y, 1, 8, p.seam); if (hh(r, x) % 2) rect(x + 1, y + 1, 47, 7, p.fB); }
  }
  rect(0, WALL_H, L.W, CORR_H, '#e6ddd0');
  for (let x = 0; x < L.W; x += 8) rect(x, WALL_H, 1, CORR_H, '#d3c8b9');
  rect(0, WALL_H + 8, L.W, 1, '#d3c8b9'); rect(0, WALL_H, L.W, 1, '#b9ad9e'); rect(0, WALL_H + CORR_H - 1, L.W, 1, '#6d4f38');
  const x = L.aisleX - AISLE / 2 + 2, w = AISLE - 4, y = WALL_H + CORR_H;
  rect(x, y, w, L.H - y, p.rugEdge); rect(x + 2, y, w - 4, L.H - y, p.rug);
  for (let yy = y + 3, k = 0; yy < L.H; yy += 4, k++) for (let xx = x + 4 + (k % 2) * 3; xx < x + w - 4; xx += 6) rect(xx, yy, 1, 1, p.rugHi);
}
// Furniture along the office wall. x is the left edge and b is the y coordinate of the floor it stands on.
function shelf(x, b, seed) {
  pbox(x, b - 27, 30, 27, '#a87647', '#c99762', '#7d5431');
  for (let s = 0; s < 2; s++) {
    const y = b - 24 + s * 12; rect(x + 2, y, 26, 10, '#5a3b26'); rect(x + 2, y + 10, 26, 1, '#c99762');
    for (let i = 0, xx = x + 3; xx < x + 26; i++) { const k = hh(seed + s * 9, i), h = 6 + (k % 3); if (k % 6 === 0) { xx += 3; continue; } rect(xx, y + 10 - h, 2, h, ['#d9776a', '#6aa88f', '#6f8fd0', '#e3b95f', '#ece3cf'][(k >>> 3) % 5]); xx += 2; }
  }
}
function vending(x, b) {
  pbox(x, b - 30, 19, 30, '#d9655f', '#ee8f86', '#a84640'); rect(x + 2, b - 27, 11, 17, '#26334a');
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) rect(x + 3 + c * 3, b - 26 + r * 6, 2, 4, ['#7fd0a8', '#ffd166', '#8ec5ff', '#ff9f8a'][(r * 2 + c) % 4]);
  rect(x + 14, b - 25, 3, 4, '#bfe6ff'); rect(x + 14, b - 19, 3, 1, '#fff'); rect(x + 14, b - 17, 3, 1, '#fff'); rect(x + 3, b - 7, 10, 3, '#5e2523');
}
function cooler(x, b, t) {
  pbox(x, b - 15, 11, 15, '#eef2f6', '#fff', '#b9c4d0'); pbox(x + 1, b - 26, 9, 12, '#9fd6f2', '#d3effc', '#76b4d6');
  rect(x + 3, b - 11, 2, 2, '#5b8fe0'); rect(x + 6, b - 11, 2, 2, '#e06a6a'); const u = Math.floor(t * 2) % 8; if (u < 4) rect(x + 5, b - 18 - u, 1, 1, '#fff');
}
function counter(x, b, t) {
  pbox(x, b - 14, 40, 14, '#8aa79b', '#e9e4da', '#66837a'); rect(x + 1, b - 13, 38, 2, '#f4efe4'); rect(x + 13, b - 10, 1, 8, '#66837a'); rect(x + 26, b - 10, 1, 8, '#66837a');
  pbox(x + 4, b - 25, 11, 12, '#4a5068', '#6d7590', '#343a4e'); rect(x + 7, b - 20, 5, 6, '#20242f'); rect(x + 8, b - 17, 3, 3, '#fff'); rect(x + 12, b - 23, 1, 1, '#7ee787');
  if (Math.floor(t * 2) % 3) rect(x + 9, b - 20 + (Math.floor(t * 2) % 2), 1, 2, 'rgba(255,255,255,.6)');
  drawMug(x + 20, b - 19, 0, t); drawMug(x + 29, b - 19, 0, t);
}
function boxes(x, b) { for (const [dx, dy] of [[0, 0], [13, 0], [6, 9]]) { pbox(x + dx, b - 10 - dy, 13, 10, '#d3a469', '#e8c48f', '#a97c48'); rect(x + dx + 5, b - 9 - dy, 3, 4, '#f3e3c3'); } }
// Placed from left to right, after the cat's cushion. Pieces that would reach the door (right) are left out, so a narrow window simply shows fewer.
function drawFurniture(t, right) {
  const b = WALL_H + 2; let x = L.offX + 34;
  const pieces = [[() => shelf(x, b, 1), 30], [() => shelf(x, b, 5), 34], [() => ctx.drawImage(spPlant(), x, b - 16), 18], [() => counter(x, b, t), 43], [() => cooler(x, b, t), 14], [() => vending(x, b), 24], [() => ctx.drawImage(spPlant(), x, b - 16), 20], [() => boxes(x, b), 32], [() => shelf(x, b, 9), 34], [() => shelf(x, b, 12), 34]];
  for (const [fn, w] of pieces) { if (x + w > right) break; fn(); x += w; }
}
function drawRoom(t) {
  const p = pal();
  drawRoomBase();
  // The big window and wall decor are placed left of the door. They follow along when the column count changes.
  const doorL = L.doorX - 14;
  if (theme === 'office') drawShafts();
  // The office window is less tall, to leave room for the furniture below it, and wider, because no plant or tree stands beside it.
  L.win = theme === 'office' ? { x: MARGIN + 2, y: 6, w: doorL - 34 - (MARGIN + 2), h: 32 } : { x: MARGIN + 2, y: 10, w: doorL - 58 - (MARGIN + 2), h: 36 };
  drawWindows(L.win.x, L.win.w, L.win.y, L.win.h, t);
  L.clock = { x: doorL - 14, y: 22 }; // drawn on the text layer (sky.js drawClock)
  if (theme === 'office') drawFurniture(t, doorL - 4); else if (theme !== 'xmas') ctx.drawImage(spPlant(), doorL - 52, WALL_H - 15);
  if (theme === 'office' && L.leftCols >= 1) drawPets(t); // Skipped when there is no left group, since the cat's spot would overlap the aisle.
  if (theme === 'mine') for (let x = L.offX + MARGIN + 30; x < L.offX + L.cw - 90; x += 70) { rect(x, 18, 4, 14, '#5a3e28'); rect(x - 1, 14, 6, 5, OUT); const f = Math.floor(t * 6 + x) % 3; rect(x, 9 - (f === 0 ? 1 : 0), 4, 6, '#ff9a2a'); rect(x + 1, 8 - (f === 1 ? 2 : 0), 2, 5, '#ffd24a'); }
  if (theme === 'xmas') {
    for (let x = 2, i = 0; x < L.W - 2; x += 5, i++) { rect(x, 3 + (i % 2), 1, 1, '#2a2a2a'); rect(x, 5 + (i % 2), 2, 2, ['#ffd24a', '#7ad07a', '#ff6a6a', '#6aaaff'][(i + Math.floor(t * 2)) % 4]); }
    const tx0 = doorL - 44;
    rect(tx0 + 4, 44, 4, 6, '#6e4f35');
    for (let i = 0; i < 4; i++) rect(tx0 - i * 2 + 4, 24 + i * 6, 8 + i * 4, 6, i % 2 ? '#2f8a4e' : '#3fa05e');
    rect(tx0 + 4, 20, 4, 4, '#ffd24a');
  }
}

function drawDoor(open) {
  const x = L.doorX - 11, y = WALL_H - 38;
  rect(x - 3, y - 6, 28, 44, OUT); rect(x - 2, y - 5, 26, 42, '#55596a');
  rect(x, y, 22, 36, '#1c1d26');
  const half = Math.round((1 - open) * 11);
  for (const [dx, w] of [[0, half], [22 - half, half]]) {
    if (w > 0) { rect(x + dx, y, w, 36, '#9aa6bd'); rect(x + dx, y, w, 1, '#cfd8ea'); rect(x + dx + (dx ? 0 : w - 1), y, 1, 36, '#6f7a92'); }
  }
  rect(x + 7, y - 4, 8, 3, OUT); rect(x + 8, y - 3, 6, 1, open > 0.2 ? '#4ade80' : '#ef4444');
}

function ctxLimit(model, tokens) {
  const small = /claude-(3-|haiku-4-5|sonnet-4(?!-[6-9])|opus-4(?!-[6-9]))/.test(model || '');
  return small && tokens <= 200000 ? 200000 : 1000000;
}

function drawMonitor(x, y, mode, t, seed) {
  rect(x + 8, y + 18, 8, 4, '#3b3f4b'); rect(x + 5, y + 21, 14, 2, OUT); rect(x + 6, y + 21, 12, 1, '#555a68');
  pbox(x, y, 24, 19, '#4a4f5e', '#6b7186', '#363a46');
  rect(x + 2, y + 2, 20, 13, mode === 'off' ? '#15161c' : '#0b1b28');
  if (mode === 'code') {
    const sc = Math.floor(t * 3);
    for (let i = 0; i < 6; i++) {
      const ln = sc + i, w = 3 + (hh(seed, ln) % 11), ind = (hh(seed, ln + 99) % 3) * 2;
      rect(x + 3 + ind, y + 3 + i * 2, Math.min(w, 17 - ind), 1, ['#7ee787', '#79c0ff', '#ffa657', '#d2a8ff', '#e8e8f0'][hh(seed, ln + 7) % 5]);
    }
    if (Math.floor(t * 2) % 2) rect(x + 18, y + 12, 2, 2, '#fff');
  } else if (mode === 'saver') {
    // While resting, a small logo bounces around the screen.
    const bw = 10, bh = 6, px = Math.floor(t * 7 + seed) % (bw * 2), py = Math.floor(t * 5 + seed * 2) % (bh * 2);
    ctx.drawImage(spClawdS(), x + 3 + (px < bw ? px : bw * 2 - px), y + 3 + (py < bh ? py : bh * 2 - py));
  } else if (mode === 'desktop') {
    rect(x + 2, y + 2, 20, 13, '#2e5282'); rect(x + 2, y + 10, 20, 5, '#3d6aa0'); rect(x + 4, y + 4, 8, 6, '#e9eef5'); rect(x + 4, y + 4, 8, 1, '#7a98c8');
  }
  if (mode !== 'off') { ctx.fillStyle = 'rgba(255,255,255,.12)'; for (let k = 0; k < 5; k++) ctx.fillRect(x + 3 + k, y + 9 - k, 2, 1); }
}

function drawKeyboard(x, y) {
  rect(x, y, 16, 4, OUT); rect(x + 1, y + 1, 14, 2, '#d5d9e2');
  for (let i = 0; i < 6; i++) rect(x + 2 + i * 2, y + 1, 1, 1, '#9ba2b4');
  rect(x + 17, y + 1, 3, 3, OUT); rect(x + 18, y + 2, 1, 1, '#d5d9e2');
}

function drawDocs(x, y, n) {
  n = Math.max(0, Math.min(16, Math.round(n)));
  if (n === 0) { rect(x, y, 9, 1, 'rgba(0,0,0,.2)'); return; }
  rect(x - 1, y - n, 1, n + 1, OUT); rect(x + 9, y - n, 1, n + 1, OUT); rect(x, y, 9, 1, OUT);
  for (let i = 0; i < n; i++) rect(x + (i % 3 === 1 ? 1 : 0), y - 1 - i, 8 + (i % 2), 1, i % 2 ? '#fbf8ee' : '#e4dec9');
  rect(x, y - n - 1, 9, 1, OUT);
}
// frac is a ratio from 0 to 1. Shown as papers, ore, or gifts depending on the theme.
function drawMeter(x, y, frac) {
  if (theme === 'mine') {
    pbox(x - 2, y - 7, 14, 8, '#5a5a66', '#7a7a88', '#3e3e48'); rect(x, y, 3, 2, OUT); rect(x + 7, y, 3, 2, OUT);
    const n = Math.round(frac * 16);
    for (let i = 0; i < n; i++) rect(x - 1 + (i % 6) * 2, y - 8 - Math.floor(i / 6) * 2, 2, 2, ['#8a8a96', '#c9a24a', '#6a8ac0', '#a0a0ac'][i % 4]);
  } else if (theme === 'xmas') {
    const n = Math.round(frac * 8), cols = ['#d93a3a', '#3a8ad9', '#e0b23a', '#3ab070'];
    for (let i = 0; i < n; i++) { const w = 10 - (i % 2) * 2, bx = x + (i % 2), by = y - (i + 1) * 4 + 3; rect(bx - 1, by - 1, w + 2, 5, OUT); rect(bx, by, w, 3, cols[i % 4]); rect(bx + Math.floor(w / 2) - 1, by, 2, 3, '#fff6c8'); }
    if (n === 0) rect(x, y, 9, 1, 'rgba(0,0,0,.2)');
  } else drawDocs(x, y, frac * 16);
}

function drawMug(x, y, steam, t) {
  rect(x, y, 6, 6, OUT); rect(x + 1, y + 1, 4, 4, '#f6f4ee'); rect(x + 1, y + 1, 4, 1, '#6a3d22'); rect(x + 6, y + 2, 2, 3, OUT); rect(x + 6, y + 3, 1, 1, '#f6f4ee');
  if (steam) for (let i = 0; i < steam; i++) rect(x + 1 + (i % 2) * 2, y - 3 - ((Math.floor(t * 3) + i * 2) % 4), 1, 2, 'rgba(255,255,255,.7)');
}

function drawDeskBlock(d, emp, t) {
  const p = pal(), x = d.x, y = d.y;
  rect(x + 4, y + 46, 52, 3, 'rgba(0,0,0,.18)');
  const st = emp ? emp.data.status : null;
  if (theme === 'office') {
    drawMonitor(x + 24, y + 8, !emp ? 'off' : st === 'busy' ? 'code' : st === 'idle' ? 'saver' : 'desktop', t, emp ? emp.seed : 0);
  } else if (theme === 'mine') {
    pbox(x + 26, y + 14, 24, 14, '#6a6a74', '#9a9aa6', '#46464e');
    rect(x + 31, y + 18, 3, 3, '#c9a24a'); rect(x + 40, y + 20, 3, 3, '#6a8ac0'); rect(x + 36, y + 16, 2, 2, '#e0c060');
    if (emp && st === 'busy') { const sw = Math.floor(t * (emp.hot ? 14 : 6)) % 4; rect(x + 50 - sw * 2, y + 6 + sw * 3, 2, 8, '#8a6a42'); rect(x + 46 - sw * 2, y + 4 + sw * 3, 8, 2, '#b0b0bc'); }
    else { rect(x + 52, y + 8, 2, 20, '#8a6a42'); rect(x + 47, y + 6, 10, 2, '#b0b0bc'); }
  } else {
    const k = emp && st === 'busy' ? Math.floor(t / 8) % 3 : 0;
    pbox(x + 28, y + 16, 14, 12, ['#d93a3a', '#3a8ad9', '#3ab070'][k], null, null); rect(x + 34, y + 16, 3, 12, '#fff6c8'); rect(x + 28, y + 21, 14, 2, '#fff6c8');
    rect(x + 45, y + 18, 8, 10, OUT); rect(x + 46, y + 19, 6, 8, '#e0b23a');
  }
  // Desk top, front, and legs
  rect(x + 2, y + 28, 54, 7, OUT); rect(x + 3, y + 29, 52, 5, p.desk); rect(x + 3, y + 29, 52, 1, p.deskHi); rect(x + 3, y + 33, 52, 1, p.deskLo);
  rect(x + 3, y + 35, 52, 10, OUT); rect(x + 4, y + 35, 50, 9, p.desk); rect(x + 4, y + 43, 50, 1, p.deskLo);
  rect(x + 4, y + 45, 4, 3, OUT); rect(x + 50, y + 45, 4, 3, OUT);
  if (theme === 'office') drawKeyboard(x + 3, y + 29); // right in front of the employee (x+11)
  // While working, the two keys under the lowered hand light up yellow and go out, as if pressed alternately. Uses the same typingLeft beat as the hands (art.js).
  if (theme === 'office' && emp && st === 'busy' && deskAction(emp.data.activity, emp.hot) === 'type') {
    const left = typingLeft(t, emp.hot, emp.seed);
    for (const kx of left ? [6, 8] : [14, 16]) rect(x + kx, y + 31, 1, 1, '#fff0a0');
  }
  if (emp) {
    drawMeter(x + 46, y + 28, emp.data.ctxTokens / ctxLimit(emp.data.model, emp.data.ctxTokens));
    if (emp.mugOnDesk) drawMug(x + 5, y + 22, 0, t);
  }
}

function drawChairBack(d) { pbox(d.x + 4, d.y + 15, 15, 17, ...(theme === 'office' ? ['#d8a25e', '#efc488', '#a97a40'] : ['#4b5a86', '#6a7bb0', '#35416a'])); }
function drawReclinerBack(d) {
  const p = pal(), x = d.x + 56, y = d.y + 6;
  rect(x + 2, y + 32, 22, 3, 'rgba(0,0,0,.18)');
  if (theme === 'mine') { pbox(x + 2, y + 10, 20, 24, p.rest, p.restHi, p.restLo); for (let k = 0; k < 3; k++) rect(x + 4, y + 16 + k * 6, 16, 1, p.restLo); return; }
  if (theme === 'xmas') { pbox(x + 2, y + 4, 20, 30, '#8a5a3c', '#b07a52', '#5e3c28'); pbox(x + 5, y, 14, 8, '#fff', '#fff', '#dde'); return; }
  pbox(x + 2, y + 2, 20, 32, p.rest, p.restHi, p.restLo); pbox(x + 6, y - 2, 12, 8, p.restHi, p.restHi, p.rest);
}
function drawReclinerFront(d) {
  const p = pal(), x = d.x + 56, y = d.y + 6;
  if (theme === 'mine') { pbox(x, y + 24, 24, 12, p.restHi, '#b8926a', p.rest); return; }
  if (theme === 'xmas') { pbox(x, y + 30, 24, 4, '#6a4026', '#8a5a3c', '#4a2c1a'); return; }
  pbox(x - 1, y + 20, 6, 18, p.rest, p.restHi, p.restLo); pbox(x + 19, y + 20, 6, 18, p.rest, p.restHi, p.restLo);
  pbox(x + 3, y + 26, 18, 12, p.restHi, p.restHi, p.rest); pbox(x + 3, y + 38, 18, 4, p.rest, p.restHi, p.restLo);
}

// Sunbeams coming through the window: the slope follows the sun's position and fades when the weather is cloudy.
function drawShafts() {
  const hour = currentHour(), { day, f } = sunPos(hour), kind = weatherKind(curWeather());
  if (!day) return;
  const k = kind === 'clear' ? 1 : kind === 'partly' ? 0.6 : kind === 'cloudy' ? 0.25 : 0;
  if (!k) return;
  const doorL = L.doorX - 14, x0 = MARGIN + 2, w = doorL - 58 - x0, n = Math.max(2, Math.round(w / 56));
  const edge = Math.min(1, Math.min(f, 1 - f) * 5);
  for (let i = 0; i < n; i++) {
    const px = Math.round(x0 + (i * (w - 3)) / n) + 5, pw = Math.round((w - 3) / n) - 8;
    for (let yy = WALL_H; yy < Math.min(L.H, WALL_H + 150); yy++) {
      const d = yy - WALL_H, shift = Math.round(d * (0.95 - 1.9 * f)), a = 0.16 * k * edge * (1 - d / 150);
      if (a < 0.01) break;
      ctx.fillStyle = `rgba(255,236,170,${a.toFixed(3)})`; ctx.fillRect(px + shift, yy, pw, 1);
    }
  }
}

const CAT = ['.oo.........', 'obbooooooo..', 'obyybbbbbbbo', 'obbbbbbbbbbo', '.obbbbbbbbbo', '..oooooooooo'];
const SOOT = ['.kkkk.', 'kkkkkk', 'kwkkwk', 'kkkkkk', '.kkkk.'];
const spCat = () => cached('cat', () => compile(CAT, { o: '#1d1a24', b: '#3d3848', y: '#f4e08a' }));
const spSoot = (blink) => cached('soot' + blink, () => compile(blink ? ['.kkkk.', 'kkkkkk', 'kkkkkk', 'kkkkkk', '.kkkk.'] : SOOT, { k: '#2a2630', w: '#ffffff' }));
// A black cat sleeping on a cushion and a dust sprite wandering around
function drawPets(t) {
  const px = L.offX + MARGIN + 4, py = WALL_H + 3;
  pbox(px, py + 5, 17, 7, '#e48a8a', '#f2a8a8', '#b86464');
  ctx.drawImage(spCat(), px + 2, py - 1 + Math.round(Math.sin(t * 1.6) * 0.5));
  const z = Math.floor(t * 0.8) % 3;
  ctx.fillStyle = '#7d6a8a'; for (let i = 0; i <= z; i++) { const zx = px + 12 + i * 3, zy = py - 4 - i * 3; ctx.fillRect(zx, zy, 3, 1); ctx.fillRect(zx + 1, zy + 1, 1, 1); ctx.fillRect(zx, zy + 2, 3, 1); }
  for (let i = 0; i < 3; i++) {
    const sx = px + 30 + i * 13 + Math.round(Math.sin(t * 0.5 + i * 2) * 4), sy = WALL_H + 6 - Math.abs(Math.round(Math.sin(t * 3 + i * 1.7) * 2));
    ctx.drawImage(spSoot(Math.floor(t * 0.7 + i * 3) % 6 === 0), sx, sy);
  }
}
// Dust floating in the sunlight
function drawMotes(t) {
  if (theme !== 'office') return;
  const hour = currentHour(), { day } = sunPos(hour), kind = weatherKind(curWeather());
  if (!day || (kind !== 'clear' && kind !== 'partly')) return;
  ctx.fillStyle = 'rgba(255,248,210,.75)';
  for (let i = 0; i < 16; i++) {
    const x = L.offX + 12 + ((i * 53 + t * 2.5 + Math.sin(t * 0.7 + i) * 5) % (L.cw - 90)), y = WALL_H + 6 + ((i * 37 + t * 4) % 120);
    if ((Math.floor(t * 2) + i) % 4) ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
}
