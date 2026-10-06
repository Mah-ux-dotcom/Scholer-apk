/**
 * Simulated Alexa+ experience, end to end in Chromium:
 *   browser UI → sim server → agent → Scholar MCP server → Scholar (PGlite + Supabase emulator)
 * The chat model is a TEST-ONLY scripted stand-in for Amazon Bedrock (no AWS
 * credentials in CI); everything else is the real code.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { createTestDb } from '../helpers/testDb.mjs';
import { flows } from '../helpers/flows.mjs';
import { startFakeSupabaseServer } from '../helpers/fakeSupabaseServer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pkg = path.join(root, 'scholar-alexa');
const imp = (p) => import(pathToFileURL(path.join(pkg, p)).href);
const { createMcpHttpHandler } = await imp('dist/mcp/http.js');
const { createSimHandler } = await imp('dist/sim/server.js');

/** TEST-ONLY scripted model with Bedrock Converse message shapes. */
const scriptedModel = {
  async converse({ messages }) {
    const last = messages.at(-1).content[0];
    const use = (name, input = {}) => ({
      stopReason: 'tool_use',
      message: { role: 'assistant', content: [{ toolUse: { toolUseId: `t${messages.length}`, name, input } }] },
    });
    if ('toolResult' in last) {
      const spoken = last.toolResult.content[0].text.split('\nDATA:')[0];
      return { stopReason: 'end_turn', message: { role: 'assistant', content: [{ text: spoken }] } };
    }
    const said = last.text.toLowerCase();
    if (said.includes('score')) return use('get_my_progress');
    if (said.includes('rank')) return use('get_my_ranking');
    if (said.includes('study next')) return use('suggest_next_study');
    if (said.includes('quiz')) return use('start_practice_question', { subject: 'Physics' });
    const letter = said.match(/^\s*([a-f])\b/);
    if (letter) {
      const data = messages.flatMap((m) => m.content).flatMap((b) => ('toolResult' in b ? [b.toolResult.content[0].text] : []))
        .reverse().find((t) => t.includes('"attempt_id"'));
      const attempt = JSON.parse(data.split('\nDATA: ')[1]).attempt_id;
      return use('answer_practice_question', { attempt_id: attempt, choice: letter[1].toUpperCase() });
    }
    return { stopReason: 'end_turn', message: { role: 'assistant', content: [{ text: 'I can help with your Scholar studies.' }] } };
  },
};

let db, supa, mcpServer, simServer, browser, simUrl, userA;

before(async () => {
  db = await createTestDb();
  supa = await startFakeSupabaseServer(db);
  const scholar = { supabaseUrl: supa.url, supabaseAnonKey: 'anon' };
  const mcpHandler = createMcpHttpHandler({ scholar, publicUrl: 'http://localhost:0', allowedOrigins: [] });
  mcpServer = http.createServer((q, s) => mcpHandler(q, s));
  await new Promise((r) => mcpServer.listen(0, '127.0.0.1', r));
  const simHandler = createSimHandler({
    scholar,
    mcpUrl: `http://127.0.0.1:${mcpServer.address().port}/mcp`,
    model: scriptedModel,
    publicDir: path.join(pkg, 'public'),
  });
  simServer = http.createServer((q, s) => simHandler(q, s));
  await new Promise((r) => simServer.listen(0, '127.0.0.1', r));
  simUrl = `http://127.0.0.1:${simServer.address().port}`;
  const r = await fetch(`${supa.url}/auth/v1/signup`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'ada.sim@example.com', password: 'pass-12345', data: { display_name: 'Ada Lovelace' } }),
  });
  userA = (await r.json()).user.id;
  await flows(db).completeSession(userA);
  browser = await chromium.launch({ args: ['--no-proxy-server'] });
});

after(async () => {
  await browser?.close();
  await new Promise((r) => simServer.close(r));
  await new Promise((r) => mcpServer.close(r));
  await supa.close();
});

test('API refuses chat without a Scholar sign-in and rejects bad credentials', async () => {
  const r = await fetch(`${simUrl}/api/chat`, { method: 'POST', body: JSON.stringify({ message: 'hi' }) });
  assert.equal(r.status, 401);
  const bad = await fetch(`${simUrl}/api/login`, { method: 'POST', body: JSON.stringify({ email: 'ada.sim@example.com', password: 'wrong' }) });
  assert.equal(bad.status, 401);
  const forged = await fetch(`${simUrl}/api/chat`, { method: 'POST', headers: { authorization: 'Bearer forged' }, body: JSON.stringify({ message: 'score' }) });
  assert.equal(forged.status, 401);
});

test('voice UI: sign in, ask for progress, run a practice question — Scholar Score unchanged', async () => {
  const statsBefore = JSON.stringify((await db.query(`SELECT * FROM student_stats WHERE user_id = $1`, [userA])).rows);
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(simUrl);
  await page.getByText('Simulated Alexa+ experience').waitFor();
  await page.getByLabel('Email').fill('ada.sim@example.com');
  await page.getByLabel('Password').fill('pass-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByText('Hi Ada Lovelace!', { exact: false }).waitFor();

  await page.getByRole('button', { name: "What's my Scholar Score?" }).click();
  const [stats] = (await db.query(`SELECT scholar_score FROM student_stats WHERE user_id = $1`, [userA])).rows;
  await page.getByText(`Ada Lovelace, your Scholar Score is ${Number(stats.scholar_score).toFixed(1)} out of 100`, { exact: false }).waitFor();
  await page.getByText('✓ Used Scholar: get_my_progress').waitFor();

  await page.getByRole('button', { name: 'Quiz me on physics' }).click();
  await page.getByText('✓ Used Scholar: start_practice_question').waitFor();
  const [{ i }] = (await db.query(
    `SELECT array_position(a.option_order, qb.correct_index) - 1 AS i FROM practice_attempts a
       JOIN question_bank qb ON qb.id = a.question_id WHERE a.user_id = $1 ORDER BY a.created_at DESC LIMIT 1`,
    [userA],
  )).rows;
  await page.getByLabel('Message').fill('ABCDEF'[i]);
  await page.getByLabel('Message').press('Enter');
  await page.getByText("Correct! That's 1 of 1 practice question right today.").waitFor();
  assert.deepEqual(errors, []);
  assert.equal(JSON.stringify((await db.query(`SELECT * FROM student_stats WHERE user_id = $1`, [userA])).rows), statsBefore);
  await page.close();
});
