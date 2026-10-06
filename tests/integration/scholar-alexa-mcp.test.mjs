/**
 * Scholar for Alexa+: the MCP server (scholar-alexa/) end to end, over real
 * HTTP, with the official MCP client, against Scholar's real migrations
 * (PGlite + Supabase emulator). Run: npm run test:alexa
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createTestDb } from '../helpers/testDb.mjs';
import { flows } from '../helpers/flows.mjs';
import { startFakeSupabaseServer } from '../helpers/fakeSupabaseServer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pkg = path.join(root, 'scholar-alexa');
const req = createRequire(path.join(pkg, 'package.json'));
const imp = (p) => import(pathToFileURL(p).href);
const { Client } = await imp(req.resolve('@modelcontextprotocol/sdk/client/index.js'));
const { StreamableHTTPClientTransport } = await imp(req.resolve('@modelcontextprotocol/sdk/client/streamableHttp.js'));
const { createMcpHttpHandler } = await imp(path.join(pkg, 'dist/mcp/http.js'));

let db;
let supa;
let mcp;
let mcpUrl;
const tokens = {};

async function signUp(email, name) {
  const r = await fetch(`${supa.url}/auth/v1/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: 'anon' },
    body: JSON.stringify({ email, password: 'pass-12345', data: { display_name: name } }),
  });
  const s = await r.json();
  return { token: s.access_token, id: s.user.id };
}

async function connect(token, headers = {}) {
  const client = new Client({ name: 'scholar-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: { headers: { Authorization: `Bearer ${token}`, ...headers } },
  });
  await client.connect(transport);
  return client;
}
const text = (r) => r.content.map((c) => c.text).join(' ');

before(async () => {
  db = await createTestDb();
  supa = await startFakeSupabaseServer(db);
  const handler = createMcpHttpHandler({
    scholar: { supabaseUrl: supa.url, supabaseAnonKey: 'anon' },
    publicUrl: 'http://localhost:0',
    allowedOrigins: ['http://allowed.test'],
  });
  mcp = http.createServer((q, s) => handler(q, s));
  await new Promise((r) => mcp.listen(0, '127.0.0.1', r));
  mcpUrl = `http://127.0.0.1:${mcp.address().port}/mcp`;
  const a = await signUp('ada.voice@example.com', 'Ada Lovelace');
  const b = await signUp('grace.voice@example.com', 'Grace Hopper');
  tokens.A = a.token;
  tokens.B = b.token;
  tokens.idA = a.id;
  await flows(db).completeSession(a.id); // real academic data for Ada only
});

after(async () => {
  await new Promise((r) => mcp.close(r));
  await supa.close();
});

test('rejects requests without a valid Scholar sign-in (401 + protected-resource metadata) and untrusted origins', async () => {
  const r = await fetch(mcpUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 401);
  assert.match(r.headers.get('www-authenticate'), /Bearer resource_metadata=".*\/\.well-known\/oauth-protected-resource"/);
  const bad = await fetch(mcpUrl, { method: 'POST', headers: { Authorization: 'Bearer not-a-token' }, body: '{}' });
  assert.equal(bad.status, 401);
  const evil = await fetch(mcpUrl, { method: 'POST', headers: { Authorization: `Bearer ${tokens.A}`, Origin: 'http://evil.test' }, body: '{}' });
  assert.equal(evil.status, 403);
  const meta = await (await fetch(mcpUrl.replace('/mcp', '/.well-known/oauth-protected-resource'))).json();
  assert.ok(meta.resource.endsWith('/mcp') && meta.authorization_servers[0].endsWith('/auth/v1'));
});

test('initialises on MCP protocol 2025-11-25 and lists the Scholar tools', async () => {
  const client = await connect(tokens.A);
  assert.equal(client.getServerVersion().name, 'scholar');
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'answer_practice_question', 'get_my_progress', 'get_my_ranking', 'list_practice_topics',
    'start_practice_question', 'suggest_next_study',
  ]);
  const init = await fetch(mcpUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokens.A}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } }),
  });
  assert.equal((await init.json()).result.protocolVersion, '2025-11-25');
  await client.close();
});

test("progress, ranking and next-study come from the student's own Scholar data", async () => {
  const a = await connect(tokens.A);
  const [stats] = (await db.query(`SELECT scholar_score, streak, total_sessions FROM student_stats WHERE user_id = $1`, [tokens.idA])).rows;
  const p = await a.callTool({ name: 'get_my_progress', arguments: {} });
  assert.match(text(p), new RegExp(`Scholar Score is ${Number(stats.scholar_score).toFixed(1)} out of 100`));
  assert.match(text(p), /Ada Lovelace/);
  assert.equal(p.structuredContent.totalSessions, stats.total_sessions);
  const r = await a.callTool({ name: 'get_my_ranking', arguments: {} });
  assert.match(text(r), /ranked #1 of 1 globally/);
  const s = await a.callTool({ name: 'suggest_next_study', arguments: {} });
  assert.match(text(s), /(weakest recent|lowest) topic (is|so far is) Electromagnetism in Physics/);
  await a.close();
  // Grace sees only her own (empty) record — never Ada's.
  const b = await connect(tokens.B);
  const pb = await b.callTool({ name: 'get_my_progress', arguments: {} });
  assert.match(text(pb), /Grace Hopper\. You haven't completed a study session yet/);
  assert.ok(!text(pb).includes('Ada'));
  assert.match(text(await b.callTool({ name: 'get_my_ranking', arguments: {} })), /not ranked yet/);
  assert.match(text(await b.callTool({ name: 'suggest_next_study', arguments: {} })), /Start with any subject/);
  await b.close();
});

test('voice practice: server-graded, no answer key revealed, no effect on the Scholar Score', async () => {
  const before = JSON.stringify((await db.query(`SELECT * FROM student_stats ORDER BY user_id`)).rows);
  const a = await connect(tokens.A);
  const topics = await a.callTool({ name: 'list_practice_topics', arguments: {} });
  assert.match(text(topics), /Physics: .*Electromagnetism/);
  const q = await a.callTool({ name: 'start_practice_question', arguments: { subject: 'Physics', topic: 'electromagnetism' } });
  assert.equal(q.isError, undefined);
  assert.match(text(q), /^Physics, Electromagnetism\. .* A: .* B: /);
  const attempt = q.structuredContent.attempt_id;
  const [{ i }] = (await db.query(
    `SELECT array_position(a.option_order, qb.correct_index) - 1 AS i FROM practice_attempts a JOIN question_bank qb ON qb.id = a.question_id WHERE a.id = $1`,
    [attempt],
  )).rows;
  const letter = 'ABCDEF'[i];
  const res = await a.callTool({ name: 'answer_practice_question', arguments: { attempt_id: attempt, choice: letter.toLowerCase() } });
  assert.match(text(res), /^Correct! That's 1 of 1 practice question right today\./);
  const again = await a.callTool({ name: 'answer_practice_question', arguments: { attempt_id: attempt, choice: letter } });
  assert.equal(again.isError, true);
  assert.match(text(again), /already been answered/);
  const q2 = await a.callTool({ name: 'start_practice_question', arguments: { subject: 'Physics' } });
  const wrong = await a.callTool({ name: 'answer_practice_question', arguments: { attempt_id: q2.structuredContent.attempt_id, choice: 'Z' } });
  assert.equal(wrong.isError, true);
  assert.match(text(wrong), /option letters/);
  // Grace cannot answer Ada's question.
  const b = await connect(tokens.B);
  const steal = await b.callTool({ name: 'answer_practice_question', arguments: { attempt_id: q2.structuredContent.attempt_id, choice: 'A' } });
  assert.equal(steal.isError, true);
  assert.match(text(steal), /not found/);
  await a.close();
  await b.close();
  assert.equal(JSON.stringify((await db.query(`SELECT * FROM student_stats ORDER BY user_id`)).rows), before);
});

test('GET/DELETE are refused in stateless mode; per-student rate limit applies', async () => {
  const g = await fetch(mcpUrl, { method: 'GET', headers: { Authorization: `Bearer ${tokens.B}` } });
  assert.equal(g.status, 405);
  const limited = createMcpHttpHandler({
    scholar: { supabaseUrl: supa.url, supabaseAnonKey: 'anon' },
    publicUrl: 'http://localhost:0',
    allowedOrigins: [],
    rateLimitPerMinute: 2,
    verify: async () => ({ id: 'u1', email: null }),
  });
  const srv = http.createServer((q, s) => limited(q, s));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const u = `http://127.0.0.1:${srv.address().port}/mcp`;
  const codes = [];
  for (let k = 0; k < 3; k++) codes.push((await fetch(u, { method: 'GET', headers: { Authorization: 'Bearer x' } })).status);
  assert.deepEqual(codes, [405, 405, 429]);
  await new Promise((r) => srv.close(r));
});
