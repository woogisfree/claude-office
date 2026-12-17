// Token and working-time statistics read incrementally from transcripts.
import fsp from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';
import { CHUNK } from './config.mjs';

// ───────────────────────── Token stats ─────────────────────────
// file -> {pos, day, tokens, seen:Set, workMs, lastReq, lastEnd, lastSeen, events:[[ts,weighted]], touched, carry, decoder}
// A turn runs from lastReq (its prompt) to lastEnd (its final answer or the user's interruption). lastSeen is the latest line of the conversation,
// which closes a turn that stopped without either of them, for example because the process was killed.
// tokens is the plain count shown to the user. events hold weighted values, which only the token rate (caffeine rush) uses.
const statsState = new Map();
const statsLocks = new Map();
const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
// Counts each kind of token by roughly what it costs to process: cache writes 1.25x, cache reads 0.1x, and output 5x the plain input.
// A plain sum would be dominated by cache reads, which are cheap, so the rate that decides the caffeine rush uses this value instead.
export const weightedTokens = (u) => (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) * 1.25 + (u.cache_read_input_tokens || 0) * 0.1 + (u.output_tokens || 0) * 5;
export const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

export async function updateStats(file) {
  const prev = statsLocks.get(file) || Promise.resolve();
  const next = prev.then(() => doUpdateStats(file)).catch(() => {});
  statsLocks.set(file, next);
  await next;
  return statsState.get(file);
}
// Files larger than this are not read from the start on the first scan: the offset of today's first line is searched for instead.
export const SEEK_MIN_BYTES = 16 * 1024 * 1024;
// Binary-searches a transcript for where today's lines begin and returns a line-aligned byte offset (0 when it cannot tell).
// Lines are appended in time order, so everything before the returned offset is older than `midnight`.
export async function findTodayStart(fh, size, midnight) {
  const WINDOW = 16 * 1024, STOP = 256 * 1024;
  // Timestamp of the first complete line that starts after `off` and carries a timestamp, or null when the window holds none (for example one huge line).
  const tsAfter = async (off) => {
    const buf = Buffer.alloc(Math.min(WINDOW, size - off));
    const { bytesRead } = await fh.read(buf, 0, buf.length, off);
    const lines = buf.toString('utf8', 0, bytesRead).split('\n');
    for (const l of lines.slice(1, -1)) {
      const m = l.match(/"timestamp":"([^"]+)"/);
      if (m) { const t = Date.parse(m[1]); if (Number.isFinite(t)) return t; }
    }
    return null;
  };
  let lo = 0, hi = size;
  while (hi - lo > STOP) {
    const mid = Math.floor((lo + hi) / 2);
    const t = await tsAfter(mid);
    if (t === null) break; // no information here, so keep what is already proven
    if (t < midnight) lo = mid; else hi = mid;
  }
  if (lo === 0) return 0;
  // Move forward to the start of the next line, because lo can fall in the middle of one.
  for (let off = lo, scanned = 0; off < size && scanned < 16 * 1024 * 1024; off += 64 * 1024, scanned += 64 * 1024) {
    const buf = Buffer.alloc(Math.min(64 * 1024, size - off));
    const { bytesRead } = await fh.read(buf, 0, buf.length, off);
    const nl = buf.subarray(0, bytesRead).indexOf(10);
    if (nl >= 0) return off + nl + 1;
  }
  return 0;
}

// Claude Code writes this as a user message when the user stops a turn ("... by user]" or "... by user for tool use]").
const INTERRUPTED = /^\[Request interrupted by user/;
const isJson = (s) => { try { JSON.parse(s); return true; } catch { return false; } };

async function doUpdateStats(file) {
  let st = statsState.get(file);
  const stat = await fsp.stat(file);
  const today = dayKey();
  if (!st || st.day !== today || stat.size < st.pos) {
    st = { pos: 0, day: today, tokens: 0, seen: new Set(), workMs: 0, lastReq: 0, lastEnd: 0, lastSeen: 0, events: [], touched: 0, carry: '', decoder: new StringDecoder('utf8') };
    statsState.set(file, st);
  }
  st.touched = Date.now();
  const midnight = startOfToday();
  const fh = await fsp.open(file, 'r');
  try {
    if (st.pos === 0 && stat.size > SEEK_MIN_BYTES) st.pos = await findTodayStart(fh, stat.size, midnight);
    while (st.pos < stat.size) {
      const len = Math.min(CHUNK, stat.size - st.pos);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, st.pos);
      const text = st.carry + st.decoder.write(buf);
      const nl = text.lastIndexOf('\n');
      st.pos += len;
      // The text after the last newline is usually a line that is still being written, so it is kept for the next read.
      // It is counted now only when it is already a whole line that just lacks its newline.
      let complete = text.slice(0, Math.max(0, nl));
      st.carry = text.slice(nl + 1);
      if (st.carry && st.pos >= stat.size && isJson(st.carry)) { complete += '\n' + st.carry; st.carry = ''; }
      for (const line of complete.split('\n')) {
        if (!line) continue;
        // Skip lines from before today without parsing the JSON.
        const m = line.match(/"timestamp":"([^"]+)"/);
        if (!m) continue;
        const ts = Date.parse(m[1]);
        if (!(ts >= midnight)) continue;
        let r; try { r = JSON.parse(line); } catch { continue; }
        const msg = r.message;
        if (r.type === 'user' && msg && !r.isMeta) {
          const c = msg.content;
          const texts = typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => String(b.text)) : [];
          if (texts.some((x) => INTERRUPTED.test(x))) {
            if (st.lastReq && st.lastEnd < st.lastReq) st.lastEnd = ts;
          } else if (texts.length) {
            if (st.lastReq) st.workMs += Math.max(0, (st.lastEnd >= st.lastReq ? st.lastEnd : st.lastSeen) - st.lastReq);
            st.lastReq = ts; st.lastEnd = 0;
          }
          st.lastSeen = ts;
        } else if (r.type === 'assistant' && msg) {
          if (msg.stop_reason === 'end_turn') st.lastEnd = ts;
          st.lastSeen = ts;
          const u = msg.usage;
          if (u && msg.id && !st.seen.has(msg.id)) {
            st.seen.add(msg.id);
            const input = u.input_tokens || 0, output = u.output_tokens || 0;
            st.tokens += input + output;
            st.events.push([ts, weightedTokens(u)]);
          }
        }
      }
    }
  } finally { await fh.close(); }
}
// `working` says whether the session is in a turn now. Only then does an unfinished turn count up to the present.
export function statsView(st, working = true) {
  if (!st) return { tokensToday: 0, workedMs: 0, weightedPerMin: 0 };
  const now = Date.now();
  const recent = st.events.filter(([ts]) => now - ts <= 5 * 60_000);
  st.events = st.events.filter(([ts]) => now - ts <= 10 * 60_000);
  const sum = recent.reduce((a, [, t]) => a + t, 0);
  let worked = st.workMs;
  if (st.lastReq) worked += (st.lastEnd >= st.lastReq ? st.lastEnd : working ? now : st.lastSeen) - st.lastReq;
  return { tokensToday: Math.round(st.tokens), workedMs: Math.max(0, worked), weightedPerMin: Math.round(sum / 5) };
}
setInterval(() => {
  for (const [f, st] of statsState) if (Date.now() - st.touched > 60_000) statsState.delete(f);
}, 30_000).unref();
