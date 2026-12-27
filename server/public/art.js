// Pixel sprites: drawn as ASCII maps, compiled to cached canvases. Employees combine a head, torso, and legs.
const OUT = '#4b3430';
const shadeHex = (c, f) => { const [r, g, b] = hex(c); const k = (v) => Math.max(0, Math.min(255, Math.round(v * f))); return `rgb(${k(r)},${k(g)},${k(b)})`; };

function compile(rows, pal) {
  const w = Math.max(...rows.map((r) => r.length));
  const c = document.createElement('canvas'); c.width = w; c.height = rows.length;
  const g = c.getContext('2d');
  rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) { const col = pal[r[x]]; if (col) { g.fillStyle = col; g.fillRect(x, y, 1, 1); } } });
  return c;
}

// Employees are 16 pixels wide and 26 tall, and the head takes up half of that, which is what makes them look cute.
// Each one is stacked from layers: back hair, legs, torso, face, eyes, front hair, and hats.
// Outlines use a dark shade of the part they surround instead of one hard black line.
// Letters: O h H D hair, q s S l skin and blush, e w eyes, m M mouth, o c C clothes, p P k trousers and shoes.
const FACE = {
  front: [
    '................', '................', '................', '....qqqqqqqq....', '...qssssssssq...', '..qssssssssssq..', '..qssssssssssq..',
    '..qssssssssssq..', '.qssssssssssssq.', '.qSssssssssssSq.', '..qllssmmssllq..', '...qssssssssq...', '....qqqqqqqq....',
  ],
  side: [
    '................', '................', '................', '....qqqqqqqq....', '...qssssssssq...', '..qssssssssssq..', '..qssssssssssq..',
    '..qssssssssssq..', '..qssssssssssq..', '..qsssssssssssq.', '..qssssssllsmq..', '...qssssssssq...', '....qqqqqqqq....',
  ],
};
// Three rows each, drawn over the face from row 7. Eyes are small dots one pixel wide: larger ones with whites look like they are staring, and glasses are left out because their frames run into the eyes.
const EYES = {
  open: ['................', '.....e....e.....', '.....e....e.....'],
  blink: ['................', '................', '....ee....ee....'],
  sleep: ['................', '................', '....ee....ee....'],
  happy: ['................', '.....e....e.....', '....e.e..e.e....'],
  down: ['................', '................', '.....e....e.....'],
  up: ['.....e....e.....', '.....e....e.....', '................'],
};
const EYES_SIDE = { open: ['................', '...........e....', '...........e....'], blink: ['................', '................', '..........ee....'] };

const TOP = ['....OOOOOOOO....', '..OOhhHHHhhhOO..', '.OhhHHHHhhhhhhO.', '.OhhHHhhhhhhhhO.', '.OhhhhhhhhhhhhO.'];
const BANGS = [...TOP, '.OhhhDhhhhDhhhO.', '.OhD..DhhD..DhO.'];
const SWEPT = [...TOP, '.OhhhhhhhhDDhhO.', '.OhhhhhDD...DhO.'];
const SIDE_TOP = [...TOP, '.OhhhhhhhhhDhDO.', '.OhhhhhhhD......', '.OhhhhhhD.......'];
const SHORT_SIDE = [...SIDE_TOP, '.OhhhhhD........', '.OhhhhD.........', '..OhhD..........', '...OO...........'];
const LONG_SIDE = [...SIDE_TOP, '.OhhhhhD........', '.OhhhhhD........', '.OhhhhhD........', '.OhhhhD.........', '.OhhhhD.........'];
const BACK_SHORT = [...TOP, '.OhhhhhhhhhhhhO.', '.OhhhhhhhhhhhhO.', '.OhhhhhhhhhhhhO.', '.OhhhhhhhhhhhhO.', '.OhhhhhhhhhhhhO.', '..OhDhhDhhDhhO..', '...OOOOOOOOOO...'];
const BACK_LONG = [...BACK_SHORT.slice(0, 10), '.OhhhhhhhhhhhhO.', '.OhhhhhhhhhhhhO.', '.OhhhhhhhhhhhhO.', '.OhDhhhDhhDhhhO.', '.OhDhhhDhhDhhhO.', '..OOOOOOOOOOOO..'];
// front, side, and back are drawn over the face. behind is drawn under the body in the front and side views, and dx and dy move it.
const HAIR = {
  short: { front: [...BANGS, '.OD..........DO.'], side: SHORT_SIDE, back: BACK_SHORT },
  swept: { front: [...SWEPT, '.ODD.........DO.'], side: SHORT_SIDE, back: BACK_SHORT },
  bob: {
    front: [...BANGS, '.OhD........DhO.', '.OhD........DhO.', '.OhD........DhO.', '.OhhO......OhhO.', '.OhhD......DhhO.', '..OOO......OOO..'],
    side: LONG_SIDE, back: [...BACK_SHORT.slice(0, 10), '.OhhhhhhhhhhhhO.', '.OhDhhhDhhDhhhO.', '..OOOOOOOOOOOO..'],
  },
  long: {
    front: [...SWEPT, '.OhD........DhO.', '.OhD........DhO.', '.OhD........DhO.', '.OhD........DhO.'], side: LONG_SIDE, back: BACK_LONG,
    behind: { front: ['.OhhhhhhhhhhhhO.', '.OhhhhhhhhhhhhO.', '.OhhhhhhhhhhhhO.', '.OhhhhhhhhhhhhO.', '.OhDhhhhhhhhDhO.', '.OhDhhhhhhhhDhO.', '..OOOOOOOOOOOO..'], side: ['.OhhhhD.........', '.OhhhhD.........', '.OhhhhD.........', '.OhhhhD.........', '.OhhhD..........', '..OOO...........'], dx: 0, dy: 10 },
  },
  spiky: {
    front: ['...OO..OO..OO...', '..OhhOOhhOOhhO..', '.OhhHHHhhhhhhhO.', ...BANGS.slice(3), '.OD..........DO.'],
    side: ['...OO..OO..OO...', '..OhhOOhhOOhhO..', '.OhhHHHhhhhhhhO.', ...SHORT_SIDE.slice(3)],
    back: ['...OO..OO..OO...', '..OhhOOhhOOhhO..', '.OhhHHHhhhhhhhO.', ...BACK_SHORT.slice(3)],
  },
  bun: {
    front: [...SWEPT, '.ODD.........DO.'], side: SHORT_SIDE, back: BACK_SHORT,
    above: ['......OOOO......', '.....OhHhhO.....', '.....OhhhhO.....', '.....ODDDDO.....'],
  },
  curly: {
    front: ['...OOOOOOOOOO...', '.OOhhHhhhHhhhOO.', 'OhhHhhhHhhhHhhhO', 'OhhhhDhhhhDhhhhO', 'OhDhhhhDhhhhhDhO', 'OhhhhhhhhhhhhhhO', 'OhhhD.DhhD.DhhhO', 'OhhD........DhhO', 'OhhD........DhhO', '.OO..........OO.'],
    side: ['...OOOOOOOOOO...', '.OOhhHhhhHhhhOO.', 'OhhHhhhHhhhHhhhO', 'OhhhhDhhhhDhhhhO', 'OhDhhhhDhhhhhDhO', 'OhhhhhhhhhhDhhO.', 'OhhhDhhhhD.DDO..', 'OhhhhhhhD.......', 'OhhDhhhD........', 'OhhhhhD.........', '.OhhhD..........', '..OOO...........'],
    back: ['...OOOOOOOOOO...', '.OOhhHhhhHhhhOO.', 'OhhHhhhHhhhHhhhO', 'OhhhhDhhhhDhhhhO', 'OhDhhhhDhhhhhDhO', 'OhhhhhhhhhhhhhhO', 'OhhhDhhhhDhhhhhO', 'OhDhhhhDhhhhDhhO', 'OhhhhhhhhhhhhhhO', '.OhhDhhhDhhhDhO.', '..OhhhhhhhhhhO..', '...OOOOOOOOOO...'],
  },
  tails: {
    front: [...BANGS, '.OD..........DO.'], side: SHORT_SIDE, back: BACK_SHORT,
    behind: {
      front: ['.OO..............OO.', 'OhhO............OhhO', 'OhHO............OhHO', 'OhhO............OhhO', 'OhhO............OhhO', 'OhDO............OhDO', '.OhO............OhO.', '..O..............O..'],
      side: ['..OO................', '.OhhO...............', 'OhHhO...............', 'OhhhO...............', 'OhhDO...............', '.OhhO...............', '..OhO...............', '...O................'],
      dx: -2, dy: 5,
    },
  },
};
const HAIR_STYLES = Object.keys(HAIR);

// The torso overlaps the chin by one row. The five outfits differ only in the letters on the chest.
const TORSO = {
  front: ['....occcccco....', '...occcccccco...', '..ocCccccccCco..', '..ocCccccccCco..', '..osCccccccCso..', '...oppppppppo...'],
  side: ['....occcccco....', '....occcccco....', '....occCCcco....', '....occCCcco....', '....occssCco....', '....oppppppo....'],
};
// The torso and the legs are written in a short form, and these repeat rows to give them their full height (9 and 5 rows).
const tallTorso = (r) => [r[0], r[1], r[2], r[3], r[3], r[3], r[4], r[5], r[5]];
const tallLegs = (r, top = r) => [top[0], top[0], top[1], r[1], r[2]];
TORSO.back = TORSO.front.map((r) => r.replace(/s/g, 'c'));
const OUTFITS = {
  tee: {},
  stripe: { 1: '...oCCCCCCCCo...', 3: '..ocCCCCCCCCco..' },
  hoodie: { 1: '...ocCwccwCco...', 2: '..ocCcwccwcCco..', 3: '..ocCcCCCCcCco..' },
  tie: { 0: '....owwnnwwo....', 1: '...occwnnwcco...', 2: '..ocCccnnccCco..', 3: '..ocCccnnccCco..' },
  overalls: { 1: '...ocpccccpco...', 2: '..ocCppppppCco..', 3: '..ocCpPPPPpCco..', 4: '..osCppppppCso..' },
};
const OUTFIT_NAMES = Object.keys(OUTFITS);
// At the desk the arms are bent, and each hand is a flat 2-pixel bar. While typing, the hands alternate down one row at a time. typeL is the left hand down.
const ARMS = { typeL: ['...........ss...', '...ss...........'], typeR: ['...ss...........', '...........ss...'] };

const mirror = (rows) => rows.map((r) => [...r].reverse().join(''));
const LEGS = {
  front: { idle: ['...opppooPppo...', '...opppooPppo...', '...okkkookkko...'], a: ['...opppooPppo...', '...opppookkko...', '...okkko........'] },
  side: {
    idle: ['....oppppppo....', '....oppppppo....', '....okkkkkko....'],
    a: ['....oppppppo....', '...opppoopppo...', '...okkko.okkko..'],
    b: ['....oppppppo....', '....oppppppo....', '....okkkkkko....'],
  },
};
LEGS.front.b = mirror(LEGS.front.a);
LEGS.back = LEGS.front;

// Hats and accessories have fixed colors. dy lifts the ones that are taller than the head.
const HATS = {
  cap: { dy: 0, rows: ['....oooooooo....', '..oobbbbbbbboo..', '.obbbbbbbbbbbbo.', '.obbbbbbbbbbbbo.', '.oBBBBBBBBBBBBo.', '..oooooooooooo..'] },
  beanie: { dy: -2, rows: ['......owwo......', '....oorrrroo....', '..oorrrrrrrroo..', '.orrrrrrrrrrrro.', '.orrrrrrrrrrrro.', '.oRrRrRrRrRrRro.', '.oRrRrRrRrRrRro.', '..oooooooooooo..'] },
  xmas: { dy: -3, rows: ['..........ooo...', '.....ooooowwwo..', '....orrrrowwwo..', '...orrrrrrooo...', '..orrrrrrrrrro..', '.orrrrrrrrrrrro.', '.orrrrrrrrrrrro.', '.owwwwwwwwwwwwo.', '..oooooooooooo..'] },
  miner: { dy: -1, rows: ['......owwo......', '....ooowwooo....', '..ooyyywwyyyoo..', '.oyyyyyyyyyyyyo.', '.oyyyyyyyyyyyyo.', '.oYYYYYYYYYYYYo.', 'oooooooooooooooo'] },
  party: { dy: -5, rows: ['.......yy.......', '.......vv.......', '......ovvo......', '......owwo......', '.....ovvvvo.....', '.....owwwwo.....', '....ovvvvvvo....'] },
  shades: { dy: 0, rows: ['................', '................', '..gggggggggggg..', '..gGGGgggGGGgg..', '...gggg..gggg...'] }, // pushed up on the hair, so the eyes stay visible
};
const HAT_PAL = { o: '#4b3430', b: '#5b8fe0', B: '#3f6cb8', r: '#e06a6a', R: '#b84a4a', w: '#fffaf0', y: '#f6d060', Y: '#cfa53e', v: '#ee82c8', g: '#4a5068', G: '#8fb4e8' };
// A raised arm that waves between two positions, and a book held up while reading.
const ARM_UP = [
  ['.qqq.', 'qsssq', 'qsssq', '.qsq.', '.oco.', '.oco.', '.oco.', '.occo', '.occo', 'occo.', 'occo.', 'oco..'],
  ['qqq..', 'sssq.', 'sssq.', 'qsq..', 'oco..', '.oco.', '.oco.', '.occo', '.occo', 'occo.', 'occo.', 'oco..'],
];
const BOOK = ['.wwwww..wwwww.', 'nwwwwwwwwwwwwn', 'nnnnnnnnnnnnnn', 'nNNNNNnnNNNNNn', 'nNNNNNnnNNNNNn', 'nnnnnnnnnnnnnn'];
const BOOKS = ['#5fa88f', '#c9786a', '#7a86c8', '#c99a4a'];

const spriteCache = new Map();
function cached(key, make) { let v = spriteCache.get(key); if (!v) { v = make(); spriteCache.set(key, v); } return v; }
const mixHex = (a, b, f) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * f)).join(',')})`; };
function lookPal(lk, shirt) {
  return {
    O: shadeHex(lk.hair, 0.55), h: lk.hair, H: shadeHex(lk.hair, 1.3), D: shadeHex(lk.hair, 0.8),
    q: shadeHex(lk.skin, 0.55), s: lk.skin, S: shadeHex(lk.skin, 0.88), l: mixHex(lk.skin, '#ff6f7d', 0.38),
    e: '#402c35', w: '#ffffff', m: mixHex(lk.skin, '#9c2f3c', 0.65), M: '#7c2a38',
    o: shadeHex(shirt, 0.5), c: shirt, C: shadeHex(shirt, 0.82), n: '#d9606a', p: '#5f6ea0', P: '#51608f', k: '#4a3638',
  };
}

// Typing rhythm: true means the left hand is down. The hands (art.js) and the key flash (office.js) share this function, so they always match.
// Alternates 5 times per second normally and 9 times per second in a caffeine rush, with a slowly drifting beat so it looks like a person typing, not a machine.
// The seed offsets each employee's start so they do not all type in unison.
function typingLeft(t, fast, seed = 0) {
  const tt = t + seed * 0.31, hz = fast ? 9 : 5;
  const ph = Math.floor(tt * hz + 0.45 * Math.sin(tt * 2.3) + 0.3 * Math.sin(tt * 5.1));
  return ((ph % 2) + 2) % 2 === 0;
}

// What a working employee does at the desk: 'read' while the session looks things up, 'think' while it is thinking, otherwise 'type'.
// The activity text starts with the tool name (describeTool in server/lib/transcripts.mjs). A caffeine rush is always typing.
function deskAction(activity, hot) {
  if (hot) return 'type';
  if (activity === '@thinking') return 'think';
  return /^(Read|Grep|Glob|WebFetch|WebSearch|NotebookRead|LS)\b/.test(activity || '') ? 'read' : 'type';
}

// Eyes close for 0.15 seconds about every 4 seconds, at a different moment for each employee.
const blinking = (t, seed = 0) => (t + seed * 0.73) % (3.4 + (seed % 5) * 0.4) < 0.15;
// The head sinks by one pixel and rises again, like slow breathing. Sleeping employees breathe more slowly.
const breath = (t, seed, asleep) => (Math.sin((t + seed * 0.61) * (asleep ? 1.5 : 2.4)) > 0.35 ? 1 : 0);

// Draw one employee. (x, y) is the bottom center of the feet. Returns the y coordinate above the head.
function drawChar(x, y, lk, o, t) {
  const dir = o.facing || 'front', front = dir === 'front', seed = o.seed || 0;
  const shirt = o.shirt || lk.shirt, pal = lookPal(lk, shirt), id = `${lk.hair}|${lk.skin}|${shirt}`;
  const part = (key, rows) => cached(`${key}|${id}`, () => compile(rows, pal));
  const step = o.walking ? Math.floor(t * 7) % 4 : -1;
  const legName = step === 0 ? 'a' : step === 2 ? 'b' : 'idle';
  const hop = o.walking && step % 2 === 0 ? -1 : 0; // a light bounce on every step
  const jx = o.jitter && Math.floor(t * 7) % 2 ? 1 : 0; // Even in a rush, shake only 1px about 3.5 times per second.
  // o.sit is how far the body sinks into the recliner.
  const px = Math.round(x) - 8 + jx, base = Math.round(y) - 26 + (o.sit || 0), py = base + hop;
  const flip = o.flip && dir === 'side';
  const put = (img, dx, dy) => {
    if (flip) { ctx.save(); ctx.translate(Math.round(x) * 2 + jx * 2, 0); ctx.scale(-1, 1); ctx.drawImage(img, px + dx, py + dy); ctx.restore(); }
    else ctx.drawImage(img, px + dx, py + dy);
  };
  const hat = o.hat || (lk.prop === 'cap' || lk.prop === 'beanie' ? lk.prop : null);
  const style = hat && lk.style === 'spiky' ? 'short' : HAIR[lk.style] ? lk.style : 'short'; // spikes would stick out through a hat
  const hair = HAIR[style], headY = o.walking || o.jitter ? 0 : breath(t, seed, o.sleepy);

  if (hair.behind && dir !== 'back') put(part(`behind|${style}|${dir}`, hair.behind[dir]), hair.behind.dx, hair.behind.dy + headY);
  if (o.sit === undefined && !o.desk) put(part(`legs|${dir}|${legName}`, tallLegs(LEGS[dir][legName], dir === 'side' ? undefined : LEGS.front.idle)), 0, 21); // hidden behind the desk or the cushion when seated
  const outfit = OUTFITS[lk.outfit] && !o.shirt ? lk.outfit : 'tee', handsBusy = front && o.desk && (o.action || o.hand);
  const torso = TORSO[dir].map((r, i) => (front && OUTFITS[outfit][i]) || r).map((r) => (handsBusy ? r.replace(/s/g, 'c') : r));
  put(part(`torso|${dir}|${outfit}|${handsBusy ? 1 : 0}`, tallTorso(torso)), 0, 12);
  if (front && o.action === 'type') { const a = typingLeft(t, o.fast, seed) ? 'typeL' : 'typeR'; put(part(a, ARMS[a]), 0, 18); }

  if (dir === 'back') put(part('face|back', FACE.front.map((r) => r.replace(/[lm]/g, 's'))), 0, headY);
  else {
    put(part(`face|${dir}`, FACE[dir]), 0, headY);
    const blink = blinking(t, seed);
    const eyes = o.sleepy ? 'sleep' : blink ? 'blink' : o.happy ? 'happy' : o.action === 'read' ? 'down' : o.action === 'think' ? 'up' : 'open';
    if (front) put(part(`eyes|${eyes}`, EYES[eyes]), 0, 7 + headY);
    else put(part(`eyesSide|${blink}`, EYES_SIDE[blink ? 'blink' : 'open']), 0, 7 + headY);
    if (front && (o.hand || o.wide)) put(part('mouthOpen', ['MM', 'mm']), 7, 10 + headY);
  }
  put(part(`hair|${style}|${dir}`, hair[dir]), 0, headY);
  if (hair.above && !hat) put(part(`above|${style}`, hair.above), 0, headY - 3);

  // Props and hats
  const wear = (name) => put(cached('hat|' + name, () => compile(HATS[name].rows, HAT_PAL)), 0, HATS[name].dy + headY);
  if (hat) wear(hat);
  if (!o.hat && front && lk.prop === 'shades') wear(lk.prop);

  if (front && o.action === 'read') {
    const n = BOOKS[seed % BOOKS.length];
    put(cached('book|' + n, () => compile(BOOK, { w: '#fbf6e6', n: shadeHex(n, 0.7), N: n })), 1, 14);
    put(part('grip', ['s............s', 's............s']), 1, 17);
  }
  if (front && o.action === 'think') put(part('chinHand', ['.ss', 'sss', 'oco']), 9, 11 + headY);
  if (o.hand) { const k = Math.floor(t * 3) % 2; put(part('armup' + k, ARM_UP[k]), 14, 3); }
  if (o.sweat) { const d = Math.floor(t * 4) % 5; ctx.fillStyle = '#7fd0ff'; ctx.fillRect(px + 14, py + 4 + d, 1, 2); }
  if (o.sleepy) { // a small "z" floats up from the head
    const u = Math.floor((t + seed) * 2) % 6;
    if (u < 4) { const zx = px + 14 + (u % 2), zy = py - 1 - u * 2; ctx.fillStyle = '#8a7fb0'; ctx.fillRect(zx, zy, 3, 1); ctx.fillRect(zx + 1, zy + 1, 1, 1); ctx.fillRect(zx, zy + 2, 3, 1); }
  }
  if (o.fire) { for (let i = 0; i < 3; i++) { ctx.fillStyle = ['#ff5a2a', '#ff9a2a', '#ffd24a'][i]; ctx.fillRect(px + 3 + i * 4, py - 3 - ((Math.floor(t * 10) + i) % 3), 2, 3 - (i % 2)); } }
  return base; // top of the head, without the bounce and the breathing, so a speech bubble above it stays still
}
