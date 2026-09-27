/**
 * Launch readiness: account deletion and production data hygiene.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, createUser, asUser, asAnon } from '../helpers/testDb.mjs';
import { flows } from '../helpers/flows.mjs';

let db;
let F;
let A;
let B;
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const as = (uid, sql, params = []) => asUser(db, uid, async (tx) => (await tx.query(sql, params)).rows);

const USER_TABLES = [
  ['student_profiles', 'user_id'], ['student_stats', 'user_id'], ['study_sessions', 'user_id'], ['study_runs', 'user_id'],
  ['assessment_attempts', 'user_id'], ['assessment_answers', 'user_id'], ['mastery_records', 'user_id'],
  ['student_achievements', 'user_id'], ['season_participants', 'user_id'], ['friendships', 'requester_id'],
  ['friendships', 'addressee_id'], ['resource_access', 'user_id'], ['marketplace_cart_items', 'user_id'],
  ['resource_reviews', 'user_id'],
];
async function footprint(uid) {
  const out = {};
  for (const [t, c] of USER_TABLES) out[`${t}.${c}`] = (await q(`SELECT count(*)::int AS n FROM ${t} WHERE ${c} = $1`, [uid]))[0].n;
  return out;
}

before(async () => {
  db = await createTestDb();
  F = flows(db);
  A = await createUser(db, 'delete-me@example.com', 'Dana Delete');
  B = await createUser(db, 'keep-me@example.com', 'Kim Keep');
  await F.completeSession(A);
  await F.completeSession(B);
  // Friendship between A and B, and marketplace activity for A.
  const [{ friend_code }] = await q(`SELECT friend_code FROM student_profiles WHERE user_id = $1`, [B]);
  await as(A, `SELECT public.send_friend_request($1)`, [friend_code]);
  const [prov] = await q(`INSERT INTO resource_providers (display_name, kind, status) VALUES ('Launch Press', 'publisher', 'approved') RETURNING id`);
  const [res] = await q(
    `INSERT INTO marketplace_resources (provider_id, title, description, category, stages, format, delivery, storage_path,
       pricing, price_minor, currency, license_type, rights_holder, distribution_permission_confirmed, rights_reviewed_at, status)
     VALUES ($1, 'Launch Guide', 'A resource used by the launch readiness tests.', 'study_guide', ARRAY['high_school'], 'pdf',
       'storage_file', 'launch/guide.pdf', 'paid', 1000, 'NGN', 'provider_owned', 'Launch Press', true, now(), 'published') RETURNING id`,
    [prov.id],
  );
  await as(A, `SELECT public.add_to_marketplace_cart($1)`, [res.id]);
  const [{ r: order }] = await as(A, `SELECT public.checkout_marketplace_cart() AS r`);
  await q(`SELECT public.record_marketplace_payment_event($1, 'paid', 'test-psp', 'launch-ref', 1000, 'NGN')`, [order.id]);
  await as(A, `SELECT public.upsert_resource_review($1, 5, 'good')`, [res.id]);
});

test('account deletion requires sign-in and explicit confirmation, and only ever deletes the caller', async () => {
  await assert.rejects(asAnon(db, (tx) => tx.query(`SELECT public.delete_my_account('DELETE')`)), /permission denied/);
  await assert.rejects(as(A, `SELECT public.delete_my_account('delete')`), /Type DELETE/);
  await assert.rejects(as(A, `SELECT public.delete_my_account(NULL)`), /Type DELETE/);
  const { rows } = await db.query(`SELECT pg_get_function_identity_arguments('public.delete_my_account(text)'::regprocedure) AS args,
                                          prosecdef, proconfig FROM pg_proc WHERE oid = 'public.delete_my_account(text)'::regprocedure`);
  assert.deepEqual([rows[0].args, rows[0].prosecdef, rows[0].proconfig], ['p_confirm text', true, ['search_path=""']]);
  assert.equal((await q(`SELECT count(*)::int AS n FROM auth.users WHERE id = $1`, [A]))[0].n, 1);
});

test('deleting an account removes all of that student’s data and nothing of anyone else’s', async () => {
  const beforeA = await footprint(A);
  assert.ok(Object.values(beforeA).reduce((a, b) => a + b, 0) > 10, 'A has real data before deletion');
  const beforeB = await footprint(B);
  const [statsB] = await q(`SELECT * FROM student_stats WHERE user_id = $1`, [B]);

  await as(A, `SELECT public.delete_my_account('DELETE')`);

  assert.equal((await q(`SELECT count(*)::int AS n FROM auth.users WHERE id = $1`, [A]))[0].n, 0);
  for (const [k, n] of Object.entries(await footprint(A))) assert.equal(n, 0, k);
  // B keeps everything except the friendship that involved A.
  const afterB = await footprint(B);
  assert.deepEqual({ ...afterB, 'friendships.addressee_id': 0 }, { ...beforeB, 'friendships.addressee_id': 0 });
  assert.deepEqual((await q(`SELECT * FROM student_stats WHERE user_id = $1`, [B]))[0], statsB);
  // Orders survive for accounting, anonymised; they carry no personal data.
  const orders = await q(`SELECT user_id, status, total_minor FROM marketplace_orders`);
  assert.deepEqual(orders.map((o) => [o.user_id, o.status, Number(o.total_minor)]), [[null, 'paid', 1000]]);
  // A deleted student's order is visible to nobody.
  assert.deepEqual(await as(B, `SELECT id FROM marketplace_orders`), []);
});

test('production data hygiene: legacy demo opportunities are hidden and new opportunities are not DEMO by default', async () => {
  const legacy = await q(`SELECT status FROM opportunities WHERE is_demo`);
  assert.ok(legacy.length > 0, 'test DB contains the legacy Bolt demo opportunities');
  assert.ok(legacy.every((o) => o.status === 'draft'));
  const visible = await as(B, `SELECT public.get_my_opportunities() AS r`);
  assert.ok(!JSON.stringify(visible[0].r).includes('"is_demo":true'), 'no demo opportunity reaches students');
  const [row] = await q(`INSERT INTO opportunities (title, provider, opportunity_type) VALUES ('Real Grant', 'Real Org', 'Grant') RETURNING is_demo`);
  assert.equal(row.is_demo, false);
});
