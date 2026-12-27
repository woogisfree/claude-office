// Character sprite tests: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../server/public/art.js'), 'utf8');
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const art = vm.runInContext(`${src}; ({ FACE, EYES, EYES_SIDE, HAIR, TORSO, OUTFITS, ARMS, LEGS, HATS, HAT_PAL, ARM_UP, BOOK, lookPal, deskAction })`, vm.createContext({ Math, Map, hex }));

// Every sprite as [name, rows, palette, expected width]
function sprites() {
  const pal = art.lookPal({ hair: '#4a3530', skin: '#f6d5b4' }, '#7fa6d6'), out = [];
  for (const [group, w] of [['FACE', 16], ['EYES', 16], ['EYES_SIDE', 16], ['TORSO', 16], ['ARMS', 16]]) for (const [k, rows] of Object.entries(art[group])) out.push([`${group}.${k}`, rows, pal, w]);
  for (const [k, rows] of Object.entries(art.OUTFITS)) out.push([`OUTFITS.${k}`, Object.values(rows), pal, 16]);
  for (const [dir, set] of Object.entries(art.LEGS)) for (const [k, rows] of Object.entries(set)) out.push([`LEGS.${dir}.${k}`, rows, pal, 16]);
  for (const [k, h] of Object.entries(art.HAIR)) {
    for (const dir of ['front', 'side', 'back']) out.push([`HAIR.${k}.${dir}`, h[dir], pal, 16]);
    if (h.above) out.push([`HAIR.${k}.above`, h.above, pal, 16]);
    if (h.behind) for (const dir of ['front', 'side']) out.push([`HAIR.${k}.behind.${dir}`, h.behind[dir], pal, 16 - 2 * h.behind.dx]);
  }
  for (const [k, h] of Object.entries(art.HATS)) out.push([`HATS.${k}`, h.rows, art.HAT_PAL, 16]);
  art.ARM_UP.forEach((rows, i) => out.push([`ARM_UP.${i}`, rows, pal, 5]));
  out.push(['BOOK', art.BOOK, { w: 1, n: 1, N: 1 }, 14]);
  return out;
}

test('sprites: every row has the right width and uses only colors of its palette', () => {
  for (const [name, rows, pal, w] of sprites()) rows.forEach((r, i) => {
    assert.equal(r.length, w, `${name} row ${i}`);
    for (const ch of r) assert.ok(ch === '.' || pal[ch], `${name} row ${i}: unknown letter ${ch}`);
  });
});

test('deskAction: reading tools open a book, thinking stops the hands, and a rush always types', () => {
  assert.equal(art.deskAction('Read SignUp.tsx', false), 'read');
  assert.equal(art.deskAction('Grep refund', false), 'read');
  assert.equal(art.deskAction('@thinking', false), 'think');
  for (const a of ['Edit charge.ts', 'Bash npm test', '@writing', 'ReadyCheck', '', undefined]) assert.equal(art.deskAction(a, false), 'type', String(a));
  assert.equal(art.deskAction('Read SignUp.tsx', true), 'type');
});
