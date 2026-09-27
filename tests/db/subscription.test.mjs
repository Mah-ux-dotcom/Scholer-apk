/**
 * Phase 4 — SCHOLAR Pro database security tests.
 *
 * RevenueCat is the only source of truth for Pro; the database holds no
 * client-controllable Pro/subscription/entitlement state and scoring code has
 * no access to subscription state. These tests attack every path a client
 * could use to self-grant Pro, alter another student's Pro state, or carry
 * Pro from one student to another.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, createUser, asUser, asAnon } from '../helpers/testDb.mjs';

let db;
let A;
let B;

const denied = (p) => assert.rejects(p, /permission denied|violates row-level security|violates check constraint/i);

before(async () => {
  db = await createTestDb();
  A = await createUser(db, 'pro-a@example.com', 'Pro A');
  B = await createUser(db, 'pro-b@example.com', 'Pro B');
});

test('student cannot self-grant Pro (UPDATE, INSERT, upsert) and cannot change another student’s Pro state', async () => {
  await denied(asUser(db, A, (tx) => tx.query(`UPDATE student_profiles SET is_pro = true WHERE user_id = $1`, [A])));
  await denied(asUser(db, A, (tx) => tx.query(`UPDATE student_profiles SET is_pro = true WHERE user_id = $1`, [B])));
  await denied(asUser(db, A, (tx) => tx.query(`INSERT INTO student_profiles (user_id, is_pro) VALUES ($1, true)`, [A])));
  await denied(
    asUser(db, A, (tx) =>
      tx.query(`INSERT INTO student_profiles (user_id, display_name) VALUES ($1, 'x') ON CONFLICT (user_id) DO UPDATE SET is_pro = true`, [A]),
    ),
  );
  await denied(asUser(db, A, (tx) => tx.query(`DELETE FROM student_profiles WHERE user_id = $1`, [A])));
  await denied(asAnon(db, (tx) => tx.query(`UPDATE student_profiles SET is_pro = true`)));
  const { rows } = await db.query(`SELECT user_id, is_pro FROM student_profiles WHERE user_id = ANY($1)`, [[A, B]]);
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.is_pro === false));
});

test('even a privileged/server path cannot mark a student as Pro in the database', async () => {
  await assert.rejects(db.query(`UPDATE student_profiles SET is_pro = true WHERE user_id = $1`, [A]), /student_profiles_is_pro_unused/);
  const { rows } = await db.query(
    `SELECT col_description('public.student_profiles'::regclass, attnum) AS c FROM pg_attribute
      WHERE attrelid = 'public.student_profiles'::regclass AND attname = 'is_pro'`,
  );
  assert.match(rows[0].c, /RevenueCat scholar_pro entitlement/);
});

test('no client-writable subscription/entitlement/Pro column exists anywhere in public', async () => {
  const { rows } = await db.query(`
    SELECT table_name, column_name, grantee, privilege_type
      FROM information_schema.column_privileges
     WHERE table_schema = 'public'
       AND grantee IN ('anon', 'authenticated', 'PUBLIC')
       AND privilege_type IN ('INSERT', 'UPDATE')
       AND (column_name ~* '(^|_)(pro|premium|subscri|entitle|plan|tier|paid|purchase)' )`);
  assert.deepEqual(rows, []);
  const tables = await db.query(`
    SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name ~* '(subscri|entitle|purchase|revenuecat|billing)'`);
  assert.deepEqual(tables.rows, [], 'Phase 4 keeps no redundant billing state in Postgres');
});

test('no callable function can set Pro/subscription state', async () => {
  const { rows } = await db.query(`
    SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND (p.proname ~* '(pro$|_pro_|premium|subscri|entitle|purchase|revenuecat)'
            OR p.prosrc ~* 'is_pro\\s*=\\s*true')
       AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))`);
  assert.deepEqual(rows, []);
});

test('Pro cannot affect competition: no scoring/ranking/qualification/grading/achievement function reads subscription state', async () => {
  const { rows } = await db.query(`
    SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosrc ~* '(is_pro|subscri|entitle|revenuecat|premium)'`);
  assert.deepEqual(rows.map((r) => r.proname), []);
});

test('User A’s profile (including the unused Pro column) is invisible to User B', async () => {
  const seen = await asUser(db, B, async (tx) => (await tx.query(`SELECT user_id FROM student_profiles`)).rows);
  assert.deepEqual(seen.map((r) => r.user_id), [B]);
  const aByB = await asUser(db, B, async (tx) => (await tx.query(`SELECT is_pro FROM student_profiles WHERE user_id = $1`, [A])).rows);
  assert.deepEqual(aByB, []);
});

test('legacy app_settings Pro key is gone and app_settings stays closed to clients', async () => {
  const { rows } = await db.query(`SELECT key FROM app_settings WHERE key = 'is_pro'`);
  assert.deepEqual(rows, []);
  await denied(asUser(db, A, (tx) => tx.query(`INSERT INTO app_settings (key, value) VALUES ('is_pro', 'true')`)));
  await denied(asUser(db, A, (tx) => tx.query(`UPDATE app_settings SET value = 'true'`)));
  await denied(asAnon(db, (tx) => tx.query(`INSERT INTO app_settings (key, value) VALUES ('is_pro', 'true')`)));
});

test('identity fields remain editable after the Phase 4 grant re-assertion', async () => {
  await asUser(db, A, (tx) =>
    tx.query(`UPDATE student_profiles SET display_name = 'Ada', show_on_leaderboards = false WHERE user_id = $1`, [A]),
  );
  const { rows } = await db.query(`SELECT display_name, show_on_leaderboards FROM student_profiles WHERE user_id = $1`, [A]);
  assert.deepEqual(rows[0], { display_name: 'Ada', show_on_leaderboards: false });
  await denied(asUser(db, A, (tx) => tx.query(`UPDATE student_profiles SET timezone = 'UTC' WHERE user_id = $1`, [A])));
});
