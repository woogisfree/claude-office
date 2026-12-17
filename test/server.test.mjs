// Tests for the server's pure logic: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Point at a temporary ~/.claude before importing the server, and block the weather lookup with manual values.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-office-test-'));
process.env.CLAUDE_OFFICE_CLAUDE_DIR = TMP;
process.env.CLAUDE_OFFICE_SUN = '06:00,19:00';
const m = await import('../server/server.mjs');
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const line = (o) => JSON.stringify(o);
const ago = (f, sec) => { const t = Date.now() / 1000 - sec; fs.utimesSync(f, t, t); };
const writeTranscript = (name, rows) => { const f = path.join(TMP, name); fs.writeFileSync(f, rows.map(line).join('\n') + '\n'); return f; };

test('parseLines: ignores truncated lines and reads the rest', () => {
  const rows = m.parseLines('{"a":1}\n{"b":\n\n{"c":3}\n');
  assert.deepEqual(rows, [{ a: 1 }, { c: 3 }]);
});

test('cut, stripTags: shorten text and remove tags', () => {
  assert.equal(m.cut('abcdef', 4), 'abc…');
  assert.equal(m.cut('abc', 4), 'abc');
  assert.equal(m.stripTags('<b>안녕</b>   <i>세상</i>'), '안녕 세상');
});

test('describeTool: shows only the file name and cuts long commands to 60 characters', () => {
  assert.equal(m.describeTool('Read', { file_path: '/a/b/c.txt' }), 'Read c.txt');
  assert.equal(m.describeTool('Bash', { command: 'x'.repeat(100) }).length, 60);
  assert.equal(m.describeTool('Foo'), 'Foo');
});

test('summarize: title, last prompt, current activity, and context size', async () => {
  const f = writeTranscript('s1.jsonl', [
    { type: 'ai-title', aiTitle: '테스트 세션' },
    { type: 'user', message: { role: 'user', content: '파일 읽어줘' } },
    { type: 'assistant', message: { role: 'assistant', model: 'claude-x', usage: { input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 5 }, content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/x/y.js' } }] } },
  ]);
  const s = await m.summarize(f, 'sess-1');
  assert.equal(s.title, '테스트 세션');
  assert.equal(s.lastPrompt, '파일 읽어줘');
  assert.equal(s.activity, 'Read y.js');
  assert.equal(s.ctxTokens, 115);
  assert.equal(s.model, 'claude-x');
});

test('summarize: counts consecutive tool failures, ignores user rejections, and resets to 0 on success', async () => {
  const res = (id, is_error, content) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error, content }] } });
  const f = writeTranscript('s2.jsonl', [
    res('a', true, 'boom'), res('b', true, 'boom'),
    res('c', true, "The user doesn't want to proceed"),
  ]);
  assert.equal((await m.summarize(f, 'sess-2')).failStreak, 2);
  const f2 = writeTranscript('s3.jsonl', [res('a', true, 'boom'), res('b', false, 'ok')]);
  assert.equal((await m.summarize(f2, 'sess-3')).failStreak, 0);
});

test('updateStats: tokens are the plain input plus output, the rate is weighted by 1.25, 0.1, and 5, and each message id counts once', async () => {
  const now = new Date().toISOString();
  const yesterday = new Date(Date.now() - 36 * 3600_000).toISOString();
  const usage = { input_tokens: 100, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 10 }; // plain: 100 + 10, weighted: 100 + 125 + 100 + 50
  const a = (id, ts) => ({ type: 'assistant', timestamp: ts, message: { id, role: 'assistant', stop_reason: 'end_turn', usage, content: [] } });
  const f = writeTranscript('stats.jsonl', [a('m1', now), a('m1', now), a('m0', yesterday)]);
  const view = m.statsView(await m.updateStats(f));
  assert.equal(view.tokensToday, 110); // cache tokens are not counted
  assert.equal(view.weightedPerMin, 75); // the recent 5-minute weighted total of 375 divided by 5
});

test('updateStats: does not recount already-read content when the file keeps growing', async () => {
  const now = new Date().toISOString();
  const row = (id) => ({ type: 'assistant', timestamp: now, message: { id, role: 'assistant', usage: { output_tokens: 10 }, content: [] } });
  const f = writeTranscript('grow.jsonl', [row('g1')]);
  assert.equal(m.statsView(await m.updateStats(f)).tokensToday, 10);
  fs.appendFileSync(f, line(row('g2')) + '\n');
  assert.equal(m.statsView(await m.updateStats(f)).tokensToday, 20);
});

test('readUsage: reads the status line cache, returns null for an empty window, and ok:false when the file is missing', async () => {
  const file = path.join(TMP, '.statusline-ratelimit-cache');
  assert.deepEqual(await m.readUsage(), { ok: false });
  fs.writeFileSync(file, '72|1794100000|87|1794500000\n');
  let u = await m.readUsage();
  assert.equal(u.ok, true);
  assert.deepEqual(u.fiveHour, { pct: 72, resetsAt: 1794100000 });
  assert.deepEqual(u.weekly, { pct: 87, resetsAt: 1794500000 });
  fs.writeFileSync(file, '|||\n');
  u = await m.readUsage();
  assert.equal(u.fiveHour, null);
  assert.equal(u.weekly, null);
});

test('collectSessions: reports missing when the sessions folder does not exist', async () => {
  const r = await m.collectSessions(true);
  assert.equal(r.missing, true);
  assert.deepEqual(r.list, []);
});

test('forecastUrl, parseForecast: query by city coordinates and read local sunrise, sunset, and the UTC offset', () => {
  const url = new URL(m.forecastUrl(40.7128, -74.006));
  assert.equal(url.searchParams.get('latitude'), '40.7128');
  assert.equal(url.searchParams.get('longitude'), '-74.006');
  assert.equal(url.searchParams.get('timezone'), 'auto');
  const f = m.parseForecast({ utc_offset_seconds: -18000, daily: { sunrise: ['2026-11-08T06:30'], sunset: ['2026-11-08T16:45'] }, current: { weather_code: 61 } });
  assert.deepEqual(f, { sunrise: 6.5, sunset: 16.75, weather: 61, utcOffset: -18000 });
  const g = m.parseForecast({ daily: { sunrise: ['2026-11-08T07:00'], sunset: ['2026-11-08T18:00'] } });
  assert.equal(g.weather, 0);
  assert.equal(g.utcOffset, null);
});

test('CITIES: has the five cities and their coordinates are in range', () => {
  assert.deepEqual(Object.keys(m.CITIES), ['seoul', 'tokyo', 'newyork', 'london', 'sydney']);
  for (const [lat, lon] of Object.values(m.CITIES)) assert.ok(Math.abs(lat) <= 90 && Math.abs(lon) <= 180);
});

test('buildSubagents: adds every subagent transcript of today, finished ones included, to the parent totals', async () => {
  const now = new Date().toISOString();
  const yesterday = new Date(Date.now() - 36 * 3600_000).toISOString();
  const row = (id, ts, out) => ({ type: 'assistant', timestamp: ts, message: { id, role: 'assistant', usage: { output_tokens: out }, content: [] } });
  const transcript = path.join(TMP, 'parent.jsonl');
  const sub = path.join(TMP, 'parent', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  const write = (name, rows) => fs.writeFileSync(path.join(sub, name), rows.map(line).join('\n') + '\n');
  // a1 is still running, a2 finished a minute ago (no longer listed, but its tokens still count), a3 only has yesterday's lines.
  write('a1.jsonl', [row('x1', now, 10)]);
  fs.writeFileSync(path.join(sub, 'a1.meta.json'), line({ description: 'running agent' }));
  write('a2.jsonl', [row('x2', now, 20)]);
  fs.writeFileSync(path.join(sub, 'a2.meta.json'), line({ description: 'done agent', finished: true }));
  ago(path.join(sub, 'a2.meta.json'), 60);
  write('a3.jsonl', [row('x3', yesterday, 30)]);
  const r = await m.buildSubagents({ sessionId: 'parent', pid: 1, cwd: '/x' }, transcript);
  assert.equal(r.tokensToday, 30); // 10 + 20 output tokens
  assert.equal(r.weightedPerMin, 30); // (10 + 20) output tokens weighted by 5 is 150 in 5 minutes, divided by 5
  assert.deepEqual(r.items.map((i) => [i.name, i.tokensToday, i.weightedPerMin]), [['running agent', 10, 10]]);
});

test('updateStats: a large transcript is not read from the start, and the result matches a full read', async () => {
  const now = new Date().toISOString();
  const old = new Date(Date.now() - 72 * 3600_000).toISOString();
  const row = (id, ts, out, pad = '') => line({ type: 'assistant', timestamp: ts, message: { id, role: 'assistant', usage: { output_tokens: out }, content: [], pad } });
  // About 20 MB of old lines (some of them huge), then today's lines.
  const parts = [];
  const filler = 'x'.repeat(2000);
  for (let i = 0; i < 10000; i++) parts.push(row('old' + i, old, 1000, filler));
  parts.push(row('huge', old, 1000, 'y'.repeat(300000)));
  parts.push(row('t1', now, 10), row('t2', now, 20));
  const f = path.join(TMP, 'big.jsonl');
  fs.writeFileSync(f, parts.join('\n') + '\n');
  assert.ok(fs.statSync(f).size > m.SEEK_MIN_BYTES, 'the test file must exceed the seek threshold');
  const fh = await fs.promises.open(f, 'r');
  let start;
  try { start = await m.findTodayStart(fh, fs.statSync(f).size, new Date().setHours(0, 0, 0, 0)); } finally { await fh.close(); }
  assert.ok(start > 10 * 1024 * 1024, `the search should skip most of the file (start=${start})`);
  assert.equal(fs.readFileSync(f).subarray(start - 1, start).toString(), '\n', 'the offset must be the start of a line');
  assert.equal(m.statsView(await m.updateStats(f)).tokensToday, 30); // 10 + 20 output tokens
});

test('findTodayStart: returns 0 when the whole file is from today', async () => {
  const now = new Date().toISOString();
  const f = path.join(TMP, 'today.jsonl');
  fs.writeFileSync(f, Array.from({ length: 5000 }, (_, i) => line({ type: 'assistant', timestamp: now, message: { id: 'a' + i, usage: { output_tokens: 1 }, pad: 'z'.repeat(500) } })).join('\n') + '\n');
  const fh = await fs.promises.open(f, 'r');
  try { assert.equal(await m.findTodayStart(fh, fs.statSync(f).size, new Date().setHours(0, 0, 0, 0)), 0); } finally { await fh.close(); }
});

test('findTranscript: a session that is not found does not block the search for another one', async () => {
  const projects = path.join(TMP, 'projects', 'some-other-folder');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(path.join(projects, 'found-id.jsonl'), '');
  assert.equal(await m.findTranscript('missing-id', '/no/such/cwd'), null); // starts its own 30-second limit
  assert.equal(await m.findTranscript('found-id', '/no/such/cwd'), path.join(projects, 'found-id.jsonl'));
});

test('isSameProcess: accepts the recorded UTC start and the local start from ps, and rejects another start time', () => {
  // procStart is written in UTC; ps prints local time. 2026-11-07 11:00:22 UTC is 20:00:22 in Korea.
  const utc = 'Sat Nov  7 11:00:22 2026';
  const asLocal = new Date(Date.parse(utc + ' UTC'));
  const psText = (d) => d.toString().replace(/^(\w{3}) (\w{3}) (\d{2}) (\d{4}) (\d{2}:\d{2}:\d{2}).*$/, (_, w, mo, dd, y, t) => `${w} ${mo} ${String(Number(dd)).padStart(2, ' ')} ${t} ${y}`);
  assert.equal(m.isSameProcess(utc, psText(asLocal)), true, 'UTC recorded, local printed');
  assert.equal(m.isSameProcess(psText(asLocal), psText(asLocal)), true, 'both in local time');
  assert.equal(m.isSameProcess(utc, psText(new Date(asLocal.getTime() + 3600_000))), false, 'a different start time means the pid was reused');
  assert.equal(m.isSameProcess(utc, psText(new Date(asLocal.getTime() + 3000))), true, 'a few seconds of difference is tolerated');
  // Anything unreadable counts as a match, so a real session is never hidden by mistake.
  assert.equal(m.isSameProcess(undefined, 'Sat Nov  7 20:00:22 2026'), true);
  assert.equal(m.isSameProcess(utc, ''), true);
  assert.equal(m.isSameProcess('garbage', 'Sat Nov  7 20:00:22 2026'), true);
});

test('collectSessions: hides a session whose pid now belongs to a process that started at another time', async () => {
  const sessions = path.join(TMP, 'sessions');
  fs.mkdirSync(sessions, { recursive: true });
  const psStart = execFileSync('ps', ['-o', 'lstart=', '-p', String(process.pid)], { encoding: 'utf8' }).trim();
  const mk = (id, procStart) => fs.writeFileSync(path.join(sessions, id + '.json'), line({ pid: process.pid, sessionId: id, cwd: '/x', startedAt: Date.now(), name: id, status: 'idle', ...(procStart ? { procStart } : {}) }));
  mk('real-local', psStart);                                              // matches
  mk('real-utc', new Date(Date.parse(psStart)).toUTCString().replace(/^(\w{3}), (\d{2}) (\w{3}) (\d{4}) (\S+) GMT$/, (_, w, d, mo, y, t) => `${w} ${mo} ${String(Number(d)).padStart(2, ' ')} ${t} ${y}`)); // matches, written in UTC
  mk('reused', 'Mon Jan  1 00:00:00 2001');                              // another process started at this pid
  mk('legacy');                                                           // older file without procStart is kept
  const names = (await m.collectSessions(true)).list.map((s) => s.sessionId).sort();
  assert.deepEqual(names, ['legacy', 'real-local', 'real-utc']);
});

test('contextLimit: 200k for older models, 1M for newer ones and for sessions already past 200k', () => {
  for (const model of ['claude-3-5-sonnet-20241022', 'claude-haiku-4-5', 'claude-sonnet-4-20250514', 'claude-sonnet-4-5', 'claude-opus-4', 'claude-opus-4-1', 'claude-opus-4-5']) assert.equal(m.contextLimit(model, 1000), 2e5, model);
  for (const model of ['claude-sonnet-4-6', 'claude-opus-4-7', 'claude-opus-5-5', 'claude-fable-5-1', '', undefined]) assert.equal(m.contextLimit(model, 1000), 1e6, String(model));
  assert.equal(m.contextLimit('claude-sonnet-4-5', 250000), 1e6);
});

test('collectSessions: every session item carries ctxLimit', async () => {
  const list = (await m.collectSessions(true)).list;
  assert.ok(list.length > 0 && list.every((s) => s.ctxLimit === 2e5 || s.ctxLimit === 1e6));
});

test('summarize: reuses the last result while size and modification time are unchanged, and reads again when they change', async () => {
  const user = (text) => ({ type: 'user', message: { role: 'user', content: text } });
  const stamp = (f, sec) => fs.utimesSync(f, sec, sec); // whole seconds, so the same value can be set again exactly
  const t0 = Math.floor(Date.now() / 1000) - 100;
  const f = writeTranscript('cache.jsonl', [user('first prompt')]);
  stamp(f, t0);
  assert.equal((await m.summarize(f, 'cache-s')).lastPrompt, 'first prompt');
  // Same length and same timestamp, so only a cache can still answer with the old text.
  fs.writeFileSync(f, line(user('other prompt')) + '\n');
  stamp(f, t0);
  assert.equal((await m.summarize(f, 'cache-s')).lastPrompt, 'first prompt');
  // A newer modification time makes the file be read again.
  stamp(f, t0 + 5);
  assert.equal((await m.summarize(f, 'cache-s')).lastPrompt, 'other prompt');
});

test('summarize: a caller changing the returned object does not change what the next caller gets', async () => {
  const f = writeTranscript('cache2.jsonl', [{ type: 'user', message: { role: 'user', content: 'hello' } }]);
  const a = await m.summarize(f, 'cache-s2');
  a.lastPrompt = 'changed by the caller';
  assert.equal((await m.summarize(f, 'cache-s2')).lastPrompt, 'hello');
});

test('collectSessions: callers that arrive during a running collection share its result', async () => {
  const [a, b] = await Promise.all([m.collectSessions(true), m.collectSessions(true)]);
  assert.equal(a, b);
  // Within the cache time a normal call returns that same result, and a forced call after it finished starts a new collection.
  assert.equal(await m.collectSessions(), a);
  assert.notEqual(await m.collectSessions(true), a);
});

test('listProcessArgs: runs ps once within the cache time and again after it', async () => {
  let calls = 0, clock = Date.now() + 60_000; // later than anything an earlier test cached with the real clock
  const run = async () => { calls++; return `call ${calls}`; };
  const now = () => clock;
  const first = await m.listProcessArgs(run, now);
  clock += 4000;
  assert.equal(await m.listProcessArgs(run, now), first);
  assert.equal(calls, 1);
  clock += 1500;
  assert.notEqual(await m.listProcessArgs(run, now), first);
  assert.equal(calls, 2);
});

// Times are minutes before now. Everything is skipped shortly after midnight, when "minutes ago" was yesterday and is not counted.
const nearMidnight = new Date().getHours() === 0 && new Date().getMinutes() < 30;
const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
const prompt = (min, content) => ({ type: 'user', timestamp: at(min), message: { role: 'user', content } });
const answer = (min, id, stop_reason, usage = { output_tokens: 1 }) => ({ type: 'assistant', timestamp: at(min), message: { id, role: 'assistant', stop_reason, usage, content: [] } });
const minutes = (view) => Math.round(view.workedMs / 60_000);

test('statsView: an interrupted turn stops counting when the user interrupts it', { skip: nearMidnight }, async () => {
  for (const [i, content] of ['[Request interrupted by user]', [{ type: 'text', text: '[Request interrupted by user for tool use]' }]].entries()) {
    const f = writeTranscript(`interrupt${i}.jsonl`, [prompt(12, 'go'), answer(11, 'i1', 'tool_use'), prompt(10, content)]);
    assert.equal(minutes(m.statsView(await m.updateStats(f))), 2);
    // The interrupted work is kept when the next turn starts.
    fs.appendFileSync(f, [prompt(5, 'again'), answer(4, 'i2', 'end_turn')].map(line).join('\n') + '\n');
    assert.equal(minutes(m.statsView(await m.updateStats(f))), 3);
  }
});

test('statsView: an unfinished turn counts up to now only while the session works', { skip: nearMidnight }, async () => {
  const f = writeTranscript('unfinished.jsonl', [prompt(12, 'go'), answer(9, 'u1', 'tool_use')]);
  const st = await m.updateStats(f);
  assert.equal(minutes(m.statsView(st, true)), 12);
  assert.equal(minutes(m.statsView(st, false)), 3);
});

test('updateStats: a line that is read while it is being written is counted once it is complete', async () => {
  const now = new Date().toISOString();
  const row = (id) => line({ type: 'assistant', timestamp: now, message: { id, role: 'assistant', usage: { output_tokens: 10 }, content: [{ type: 'text', text: '안녕하세요' }] } });
  const f = writeTranscript('partial.jsonl', [JSON.parse(row('p1'))]);
  const total = async () => m.statsView(await m.updateStats(f)).tokensToday;
  assert.equal(await total(), 10);
  const bytes = Buffer.from(row('p2') + '\n'), cutAt = bytes.indexOf(Buffer.from('안')) + 1; // in the middle of a Korean character
  fs.appendFileSync(f, bytes.subarray(0, 20)); assert.equal(await total(), 10);
  fs.appendFileSync(f, bytes.subarray(20, cutAt)); assert.equal(await total(), 10);
  fs.appendFileSync(f, bytes.subarray(cutAt)); assert.equal(await total(), 20);
  // A whole line without its newline counts at once, and only once when the newline follows.
  fs.appendFileSync(f, row('p3')); assert.equal(await total(), 30);
  fs.appendFileSync(f, '\n' + row('p4') + '\n'); assert.equal(await total(), 40);
});

test('summarize: reads further back when the last line is larger than the tail', async () => {
  const f = writeTranscript('huge-line.jsonl', [
    { type: 'user', message: { role: 'user', content: 'read the big file' } },
    { type: 'assistant', message: { role: 'assistant', model: 'claude-x', usage: { input_tokens: 5000 }, content: [] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'x'.repeat(600 * 1024) }] } },
    { type: 'system', note: 'a small line after it' },
  ]);
  const s = await m.summarize(f, 'huge-line');
  assert.equal(s.ctxTokens, 5000);
  assert.equal(s.lastPrompt, 'read the big file');
  assert.equal(s.activity, '@result');
});

test('buildSubagents: a silent subagent keeps working until it is finished, and a finished one is listed for a moment', async () => {
  const transcript = path.join(TMP, 'quiet.jsonl');
  const sub = path.join(TMP, 'quiet', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  const mk = (id, stop, silentSec, meta = {}) => {
    const f = path.join(sub, id + '.jsonl');
    fs.writeFileSync(f, line({ type: 'assistant', timestamp: new Date().toISOString(), message: { id, role: 'assistant', stop_reason: stop, usage: { output_tokens: 1 }, content: [] } }) + '\n');
    ago(f, silentSec);
    fs.writeFileSync(path.join(sub, id + '.meta.json'), line({ description: id, ...meta }));
  };
  mk('long-command', 'tool_use', 300);
  mk('answered', 'end_turn', 5);
  mk('just-finished', 'tool_use', 5, { finished: true });
  mk('killed', 'tool_use', 12 * 60);
  const { items } = await m.buildSubagents({ sessionId: 'quiet', pid: 1, cwd: '/x' }, transcript);
  assert.deepEqual(Object.fromEntries(items.map((i) => [i.name, i.status])), { 'long-command': 'busy', answered: 'idle', 'just-finished': 'idle' });
});
