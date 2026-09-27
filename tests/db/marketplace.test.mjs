/**
 * Phase 5 — Marketplace database & security tests (real migrations, RLS,
 * Storage policies and RPCs on PGlite). The payment provider is represented
 * by the service_role calling record_marketplace_payment_event — the same
 * server boundary a verified webhook would use. Nothing here is a client path.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, createUser, asUser, asAnon, asService, IDS } from '../helpers/testDb.mjs';
import { flows } from '../helpers/flows.mjs';

let db;
let F;
const U = {};
const R = {};
const P = {};

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const as = (uid, sql, params = []) => asUser(db, uid, async (tx) => (await tx.query(sql, params)).rows);
const rpc = async (uid, sql, params = []) => (await as(uid, sql, params))[0].r;
const svc = async (sql, params = []) => asService(db, async (tx) => (await tx.query(sql, params)).rows[0]?.r);
const denied = (p) => assert.rejects(p, /permission denied|violates row-level security|immutable/i);
const rejects = (p, re) => assert.rejects(p, re);

const search = (uid, args = {}) =>
  rpc(uid, `SELECT public.search_marketplace(p_query => $1, p_category => $2, p_subject_id => $3, p_stage => $4,
                                              p_pricing => $5, p_provider_id => $6, p_sort => $7, p_limit => $8, p_offset => $9) AS r`,
    [args.query ?? null, args.category ?? null, args.subject ?? null, args.stage ?? null, args.pricing ?? null,
     args.provider ?? null, args.sort ?? 'newest', args.limit ?? 20, args.offset ?? 0]);
const titles = (res) => res.items.map((i) => i.title);
const pay = (orderId, amount, currency, event = 'paid', ref = `ref-${orderId}`) =>
  svc(`SELECT public.record_marketplace_payment_event($1, $2, 'test-psp', $3, $4, $5) AS r`, [orderId, event, ref, amount, currency]);

async function createResource(fields) {
  const row = {
    provider_id: P.press,
    title: 'Untitled resource',
    description: 'A clearly described study resource for students.',
    category: 'study_guide',
    subject_id: IDS.math,
    stages: ['high_school'],
    format: 'pdf',
    delivery: 'storage_file',
    pricing: 'free',
    price_minor: 0,
    currency: null,
    license_type: 'provider_owned',
    rights_holder: 'Test Press',
    distribution_permission_confirmed: true,
    rights_reviewed_at: new Date().toISOString(),
    status: 'published',
    storage_path: `auto/${Math.random().toString(36).slice(2)}.pdf`,
    ...fields,
  };
  const keys = Object.keys(row);
  const { rows } = await db.query(
    `INSERT INTO marketplace_resources (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`,
    keys.map((k) => row[k]),
  );
  if (row.storage_path) {
    await db.query(`INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('marketplace-resources', $1, '{}')`, [row.storage_path]);
  }
  return rows[0].id;
}

async function academicSnapshot() {
  const tables = {
    student_stats: 'SELECT * FROM student_stats ORDER BY user_id',
    study_sessions: 'SELECT id, session_score, focus_score, mastery_score, scholar_score_after FROM study_sessions ORDER BY id',
    mastery_records: 'SELECT id, mastery_pct FROM mastery_records ORDER BY id',
    student_achievements: 'SELECT user_id, achievement_id FROM student_achievements ORDER BY 1, 2',
    season_participants: 'SELECT * FROM season_participants ORDER BY 1, 2',
    season_qualifications: 'SELECT * FROM season_qualifications ORDER BY 1, 2',
    competition_entries: 'SELECT * FROM competition_entries ORDER BY id',
    study_runs: 'SELECT id, status FROM study_runs ORDER BY id',
    assessment_attempts: 'SELECT id, status, correct, mastery_pct FROM assessment_attempts ORDER BY id',
  };
  const out = {};
  for (const [k, sql] of Object.entries(tables)) out[k] = JSON.stringify(await q(sql));
  out.leaderboard = JSON.stringify(await rpc(U.A, `SELECT to_jsonb(public.get_leaderboard('global', 50)) AS r`));
  return out;
}

before(async () => {
  db = await createTestDb();
  F = flows(db);
  U.A = await createUser(db, 'mk-a@example.com', 'Amara Okafor');
  U.B = await createUser(db, 'mk-b@example.com', 'Bola Ade');
  U.P = await createUser(db, 'mk-provider@example.com', 'Pat Provider');
  // Real academic history so isolation checks compare non-trivial data.
  await F.completeSession(U.A);
  await F.completeSession(U.B, { pattern: [true, false, true, false, true] });

  P.press = (await q(`INSERT INTO resource_providers (display_name, kind, status, verified_at, contact_email)
                       VALUES ('Test Press', 'publisher', 'approved', now(), 'private@press.test') RETURNING id`))[0].id;
  P.pending = (await q(`INSERT INTO resource_providers (display_name, kind) VALUES ('Pending House', 'teacher') RETURNING id`))[0].id;
  P.unverified = (await q(`INSERT INTO resource_providers (display_name, kind, status) VALUES ('Open Notes Collective', 'organization', 'approved') RETURNING id`))[0].id;
  await q(`INSERT INTO resource_provider_members (provider_id, user_id, role) VALUES ($1, $2, 'owner')`, [P.press, U.P]);

  R.free = await createResource({ title: 'Algebra Foundations Guide', storage_path: 'free/algebra.pdf', stages: ['junior', 'high_school'] });
  R.calc = await createResource({
    title: 'Calculus Past Papers 2020-2024', category: 'past_paper', pricing: 'paid', price_minor: 150000, currency: 'NGN',
    storage_path: 'paid/calculus.pdf', description: 'Five years of calculus exam papers with worked solutions.',
  });
  R.physics = await createResource({
    title: 'Mechanics Video Course', category: 'course', subject_id: IDS.physics, pricing: 'paid', price_minor: 50000,
    currency: 'NGN', delivery: 'external_url', external_url: 'https://learn.example.test/mechanics', format: 'video',
    provider_id: P.unverified, stages: ['university'],
  });
  R.usd = await createResource({ title: 'Genetics Question Bank', category: 'question_bank', subject_id: IDS.biology, pricing: 'paid', price_minor: 999, currency: 'USD', storage_path: 'paid/genetics.pdf' });
  R.draft = await createResource({ title: 'Draft Chemistry Notes', status: 'draft', storage_path: 'draft/chem.pdf' });
  R.suspended = await createResource({ title: 'Suspended Physics Notes', storage_path: 'susp/phys.pdf' });
  await q(`UPDATE marketplace_resources SET status = 'suspended' WHERE id = $1`, [R.suspended]);
  R.pendingReview = await createResource({ title: 'Pending Review Geometry', status: 'pending_review' });
});

test('13/14/15. students only see published resources; drafts, suspended and pending stay hidden', async () => {
  const res = await search(U.A);
  assert.deepEqual(new Set(titles(res)), new Set(['Algebra Foundations Guide', 'Calculus Past Papers 2020-2024', 'Mechanics Video Course', 'Genetics Question Bank']));
  assert.equal(res.total, 4);
  for (const id of [R.draft, R.suspended, R.pendingReview]) {
    await rejects(rpc(U.A, `SELECT public.get_marketplace_resource($1) AS r`, [id]), /not found/);
    await rejects(rpc(U.A, `SELECT public.open_marketplace_resource($1) AS r`, [id]), /not available/);
  }
  await denied(as(U.A, `SELECT * FROM marketplace_resources`));
  await denied(asAnon(db, (tx) => tx.query(`SELECT public.search_marketplace()`)));
  // Public responses carry no private delivery data, payment data, emails or user ids.
  const detail = await rpc(U.A, `SELECT public.get_marketplace_resource($1) AS r`, [R.calc]);
  const text = JSON.stringify(res) + JSON.stringify(detail);
  for (const secret of ['paid/calculus.pdf', 'learn.example.test', 'private@press.test', U.A, U.P, 'submitted_by', 'admin_note']) {
    assert.ok(!text.includes(secret), secret);
  }
  // Provider verification is real data, not a label.
  assert.equal(detail.provider.verified, true);
  const phys = await rpc(U.A, `SELECT public.get_marketplace_resource($1) AS r`, [R.physics]);
  assert.equal(phys.provider.verified, false);
  // Students can read public provider columns only.
  await denied(as(U.A, `SELECT contact_email FROM resource_providers`));
  const provs = await as(U.A, `SELECT display_name FROM resource_providers ORDER BY 1`);
  assert.deepEqual(provs.map((p) => p.display_name), ['Open Notes Collective', 'Test Press']);
});

test('search, filters, sorting and pagination are server-side', async () => {
  assert.deepEqual(titles(await search(U.A, { query: 'calculus' })), ['Calculus Past Papers 2020-2024']);
  assert.deepEqual(titles(await search(U.A, { query: 'worked solutions' })), ['Calculus Past Papers 2020-2024']);
  assert.deepEqual(titles(await search(U.A, { query: '100%_' })), []);
  assert.deepEqual(titles(await search(U.A, { category: 'course' })), ['Mechanics Video Course']);
  assert.deepEqual(titles(await search(U.A, { subject: IDS.biology })), ['Genetics Question Bank']);
  assert.deepEqual(titles(await search(U.A, { stage: 'junior' })), ['Algebra Foundations Guide']);
  assert.deepEqual(titles(await search(U.A, { pricing: 'free' })), ['Algebra Foundations Guide']);
  assert.deepEqual(titles(await search(U.A, { provider: P.unverified })), ['Mechanics Video Course']);
  assert.deepEqual(titles(await search(U.A, { sort: 'price_asc' })), [
    'Algebra Foundations Guide', 'Mechanics Video Course', 'Calculus Past Papers 2020-2024', 'Genetics Question Bank',
  ]);
  const page1 = await search(U.A, { limit: 2, offset: 0 });
  const page2 = await search(U.A, { limit: 2, offset: 2 });
  assert.equal(page1.total, 4);
  assert.equal(new Set([...titles(page1), ...titles(page2)]).size, 4);
  await rejects(search(U.A, { sort: 'popularity' }), /Unknown sort/);
  const providers = await rpc(U.A, `SELECT public.list_marketplace_providers() AS r`);
  assert.deepEqual(providers.map((p) => [p.name, p.verified, p.resource_count]), [['Open Notes Collective', false, 1], ['Test Press', true, 3]]);
});

test('content validation rejects malformed resources and unsafe publication', async () => {
  await rejects(createResource({ price_minor: -1, pricing: 'paid', currency: 'NGN' }), /check constraint/);
  await rejects(createResource({ pricing: 'paid', price_minor: 100, currency: null }), /check constraint/);
  await rejects(createResource({ pricing: 'paid', price_minor: 100, currency: 'XXX' }), /foreign key/);
  await rejects(createResource({ pricing: 'free', price_minor: 100 }), /check constraint/);
  await rejects(createResource({ stages: ['grade_12'] }), /check constraint/);
  await rejects(createResource({ stages: [] }), /check constraint/);
  await rejects(createResource({ category: 'snacks' }), /check constraint/);
  await rejects(createResource({ title: '  ' }), /check constraint/);
  await rejects(createResource({ description: 'too short' }), /check constraint/);
  await rejects(createResource({ subject_id: '99999999-0000-0000-0000-000000000000' }), /foreign key/);
  await rejects(createResource({ provider_id: P.pending }), /approved providers/);
  await rejects(createResource({ rights_reviewed_at: null }), /rights review/);
  await rejects(createResource({ distribution_permission_confirmed: false }), /rights review/);
  await rejects(createResource({ storage_path: null }), /file or link/);
  await rejects(createResource({ storage_path: '../etc/passwd' }), /check constraint/);
  await rejects(createResource({ cover_url: 'http://insecure.test/x.png' }), /check constraint/);
});

test('6/7. students cannot publish, change prices or verify providers', async () => {
  await denied(as(U.A, `UPDATE marketplace_resources SET status = 'published' WHERE id = $1`, [R.draft]));
  await denied(as(U.A, `UPDATE marketplace_resources SET price_minor = 1 WHERE id = $1`, [R.calc]));
  await denied(as(U.A, `INSERT INTO marketplace_resources (provider_id, title) VALUES ($1, 'x')`, [P.press]));
  await denied(as(U.A, `UPDATE resource_providers SET verified_at = now(), status = 'approved' WHERE id = $1`, [P.pending]));
  await denied(as(U.A, `SELECT public.admin_review_resource($1, 'publish')`, [R.draft]));
  await denied(as(U.A, `SELECT public.admin_set_provider_status($1, 'approved', true)`, [P.pending]));
  await denied(as(U.P, `SELECT public.admin_review_resource($1, 'publish')`, [R.pendingReview]));
  const [row] = await q(`SELECT status FROM marketplace_resources WHERE id = $1`, [R.draft]);
  assert.equal(row.status, 'draft');
  const [prov] = await q(`SELECT status, verified_at FROM resource_providers WHERE id = $1`, [P.pending]);
  assert.deepEqual([prov.status, prov.verified_at], ['pending', null]);
});

test('provider submissions start as pending_review and never self-publish', async () => {
  const payload = {
    title: 'Trigonometry Workbook', description: 'Practice problems covering identities and equations.',
    category: 'practice', subject_id: IDS.math, stages: ['high_school'], format: 'pdf', pricing: 'paid',
    price_minor: 20000, currency: 'ngn', license_type: 'provider_owned', rights_holder: 'Test Press',
    distribution_permission_confirmed: true, status: 'published', rights_reviewed_at: '2026-01-01',
  };
  const sub = await rpc(U.P, `SELECT public.submit_provider_resource($1, $2::jsonb) AS r`, [P.press, JSON.stringify(payload)]);
  assert.equal(sub.status, 'pending_review');
  const [row] = await q(`SELECT status, rights_reviewed_at, currency, submitted_by FROM marketplace_resources WHERE id = $1`, [sub.id]);
  assert.deepEqual([row.status, row.rights_reviewed_at, row.currency, row.submitted_by], ['pending_review', null, 'NGN', U.P]);
  assert.ok(!titles(await search(U.A)).includes('Trigonometry Workbook'));
  await rejects(rpc(U.B, `SELECT public.submit_provider_resource($1, $2::jsonb) AS r`, [P.press, JSON.stringify(payload)]), /approved provider/);
  await rejects(rpc(U.P, `SELECT public.submit_provider_resource($1, $2::jsonb) AS r`, [P.press, JSON.stringify({ ...payload, distribution_permission_confirmed: false })]), /permission/);
  await rejects(rpc(U.P, `SELECT public.submit_provider_resource($1, $2::jsonb) AS r`, [P.press, JSON.stringify({ ...payload, price_minor: -5 })]), /check constraint/);
  await denied(as(U.P, `UPDATE marketplace_resources SET status = 'published' WHERE id = $1`, [sub.id]));
  const mine = await rpc(U.P, `SELECT public.get_my_provider_submissions() AS r`);
  assert.ok(mine.some((m) => m.id === sub.id && m.status === 'pending_review'));
  assert.deepEqual(await rpc(U.A, `SELECT public.get_my_provider_submissions() AS r`), []);
  // Admin cannot publish before the file is attached; after attaching, publishing records the rights review.
  await rejects(svc(`SELECT public.admin_review_resource($1, 'publish', 'ok') AS r`, [sub.id]), /file or link/);
  await q(`UPDATE marketplace_resources SET storage_path = 'paid/trig.pdf' WHERE id = $1`, [sub.id]);
  const published = await svc(`SELECT public.admin_review_resource($1, 'publish', 'ok') AS r`, [sub.id]);
  assert.equal(published.status, 'published');
  const [rev] = await q(`SELECT rights_reviewed_at, published_at FROM marketplace_resources WHERE id = $1`, [sub.id]);
  assert.ok(rev.rights_reviewed_at && rev.published_at);
  assert.ok(titles(await search(U.A)).includes('Trigonometry Workbook'));
  await svc(`SELECT public.admin_review_resource($1, 'archive') AS r`, [sub.id]);
  assert.ok(!titles(await search(U.A)).includes('Trigonometry Workbook'));
  // Withdrawal: pending → draft, only by the provider's members.
  const sub2 = await rpc(U.P, `SELECT public.submit_provider_resource($1, $2::jsonb) AS r`, [P.press, JSON.stringify({ ...payload, title: 'Second Workbook' })]);
  await rejects(rpc(U.B, `SELECT public.withdraw_provider_submission($1) AS r`, [sub2.id]), /not found/);
  assert.equal((await rpc(U.P, `SELECT public.withdraw_provider_submission($1) AS r`, [sub2.id])).status, 'draft');
});

test('free resources: claimed access is recorded as free_claim, never as a purchase', async () => {
  const claim = await rpc(U.A, `SELECT public.claim_free_resource($1) AS r`, [R.free]);
  assert.deepEqual(claim, { access: 'active', source: 'free_claim' });
  await rejects(rpc(U.A, `SELECT public.claim_free_resource($1) AS r`, [R.calc]), /not free/);
  const lib = await rpc(U.A, `SELECT public.get_my_library() AS r`);
  const item = lib.find((l) => l.resource_id === R.free);
  assert.deepEqual([item.source, item.status, item.purchased_at, item.paid_minor], ['free_claim', 'active', null, null]);
  assert.deepEqual(await rpc(U.A, `SELECT public.get_my_marketplace_orders() AS r`), []);
  const open = await rpc(U.A, `SELECT public.open_marketplace_resource($1) AS r`, [R.free]);
  assert.deepEqual(open, { delivery: 'storage_file', bucket: 'marketplace-resources', path: 'free/algebra.pdf', expires_in: 300 });
  await rejects(rpc(U.A, `SELECT public.add_to_marketplace_cart($1) AS r`, [R.free]), /Free resources/);
});

let orderA;

test('cart: no duplicates, no mixed currencies, prices come from the server', async () => {
  let cart = await rpc(U.A, `SELECT public.add_to_marketplace_cart($1) AS r`, [R.calc]);
  cart = await rpc(U.A, `SELECT public.add_to_marketplace_cart($1) AS r`, [R.calc]);
  assert.equal(cart.items.length, 1, 'same digital resource cannot be added twice');
  cart = await rpc(U.A, `SELECT public.add_to_marketplace_cart($1) AS r`, [R.physics]);
  assert.deepEqual([cart.currency, cart.subtotal_minor, cart.total_minor, cart.items.length], ['NGN', 200000, 200000, 2]);
  await rejects(rpc(U.A, `SELECT public.add_to_marketplace_cart($1) AS r`, [R.usd]), /NGN items/);
  await denied(as(U.A, `INSERT INTO marketplace_cart_items (user_id, resource_id) VALUES ($1, $2)`, [U.A, R.usd]));
  cart = await rpc(U.A, `SELECT public.remove_from_marketplace_cart($1) AS r`, [R.physics]);
  assert.equal(cart.items.length, 1);
  // B cannot see A's cart.
  assert.deepEqual(await as(U.B, `SELECT * FROM marketplace_cart_items`), []);
});

test('checkout creates an UNPAID order with a price snapshot; checkout alone grants nothing', async () => {
  const order = await rpc(U.A, `SELECT public.checkout_marketplace_cart() AS r`);
  orderA = order.id;
  assert.equal(order.status, 'unpaid');
  assert.deepEqual([order.currency, order.subtotal_minor, order.discount_minor, order.total_minor], ['NGN', 150000, 0, 150000]);
  assert.deepEqual(order.items.map((i) => [i.title, i.unit_price_minor, i.quantity]), [['Calculus Past Papers 2020-2024', 150000, 1]]);
  assert.equal((await rpc(U.A, `SELECT public.get_marketplace_cart() AS r`)).items.length, 0);
  await rejects(rpc(U.A, `SELECT public.open_marketplace_resource($1) AS r`, [R.calc]), /do not have access/);
  await rejects(rpc(U.A, `SELECT public.add_to_marketplace_cart($1) AS r`, [R.calc]), /awaiting payment/);
  // checkout_started / pending (provider events) still grant nothing.
  await svc(`SELECT public.record_marketplace_payment_event($1, 'checkout_started', 'test-psp', $2) AS r`, [orderA, `ref-${orderA}`]);
  await svc(`SELECT public.record_marketplace_payment_event($1, 'pending', 'test-psp', $2) AS r`, [orderA, `ref-${orderA}`]);
  await rejects(rpc(U.A, `SELECT public.open_marketplace_resource($1) AS r`, [R.calc]), /do not have access/);
  assert.equal((await as(U.A, `SELECT * FROM resource_access WHERE resource_id = $1`, [R.calc])).length, 0);
});

test('3/4/5. students cannot mark orders paid, grant access, or change payment state', async () => {
  await denied(as(U.A, `UPDATE marketplace_orders SET status = 'paid' WHERE id = $1`, [orderA]));
  await denied(as(U.A, `SELECT public.record_marketplace_payment_event($1, 'paid', 'x', 'y', 150000, 'NGN')`, [orderA]));
  await denied(as(U.A, `INSERT INTO marketplace_orders (user_id, status, currency, subtotal_minor, total_minor) VALUES ($1, 'paid', 'NGN', 1, 1)`, [U.A]));
  await denied(as(U.A, `INSERT INTO resource_access (user_id, resource_id, source) VALUES ($1, $2, 'admin_grant')`, [U.A, R.calc]));
  await denied(as(U.A, `INSERT INTO resource_access (user_id, resource_id, source) VALUES ($1, $2, 'admin_grant')`, [U.B, R.calc]));
  await denied(as(U.A, `INSERT INTO marketplace_payment_events (order_id, event, provider, outcome) VALUES ($1, 'paid', 'x', 'applied')`, [orderA]));
  await denied(as(U.A, `SELECT payment_reference FROM marketplace_orders`));
  await denied(asAnon(db, (tx) => tx.query(`SELECT public.checkout_marketplace_cart()`)));
  const [o] = await q(`SELECT status FROM marketplace_orders WHERE id = $1`, [orderA]);
  assert.equal(o.status, 'pending');
});

test('1/2. student A cannot read or modify student B’s orders (and vice versa)', async () => {
  await rpc(U.B, `SELECT public.add_to_marketplace_cart($1) AS r`, [R.usd]);
  const orderB = (await rpc(U.B, `SELECT public.checkout_marketplace_cart() AS r`)).id;
  assert.deepEqual(await as(U.A, `SELECT id FROM marketplace_orders WHERE id = $1`, [orderB]), []);
  assert.deepEqual(await as(U.A, `SELECT id FROM marketplace_order_items WHERE order_id = $1`, [orderB]), []);
  await rejects(rpc(U.A, `SELECT public.get_my_marketplace_order($1) AS r`, [orderB]), /not found/);
  await rejects(rpc(U.A, `SELECT public.cancel_marketplace_order($1) AS r`, [orderB]), /not found/);
  await denied(as(U.A, `UPDATE marketplace_orders SET status = 'cancelled' WHERE id = $1`, [orderB]));
  await denied(as(U.A, `DELETE FROM marketplace_orders WHERE id = $1`, [orderB]));
  const aOrders = await rpc(U.A, `SELECT public.get_my_marketplace_orders() AS r`);
  assert.ok(aOrders.every((o) => o.id !== orderB));
  assert.ok(!JSON.stringify(aOrders).includes('ref-'), 'payment references are never returned');
  // B cancels their own unpaid order.
  assert.equal((await rpc(U.B, `SELECT public.cancel_marketplace_order($1) AS r`, [orderB])).status, 'cancelled');
});

test('payment boundary: amount/currency must match; invalid transitions rejected; redelivery idempotent', async () => {
  await rejects(pay(orderA, 1000, 'NGN'), /amount does not match/);
  await rejects(pay(orderA, 150000, 'USD'), /amount does not match/);
  await rejects(pay(orderA, 150000, 'NGN', 'paid', 'other-ref'), /reference does not match/);
  await rejects(pay(orderA, 150000, 'NGN', 'refunded'), /Invalid payment transition/);
  const paid = await pay(orderA, 150000, 'NGN');
  assert.equal(paid.status, 'paid');
  assert.equal((await pay(orderA, 150000, 'NGN')).status, 'paid', 'webhook redelivery is a no-op');
  await rejects(rpc(U.A, `SELECT public.cancel_marketplace_order($1) AS r`, [orderA]), /can no longer be cancelled/);
  const events = await q(`SELECT event FROM marketplace_payment_events WHERE order_id = $1 ORDER BY received_at`, [orderA]);
  assert.deepEqual(events.map((e) => e.event), ['checkout_started', 'pending', 'paid'], 'only applied events are recorded');
});

test('9/10. owner can open a purchased resource; nobody else can (RPC and Storage)', async () => {
  const open = await rpc(U.A, `SELECT public.open_marketplace_resource($1) AS r`, [R.calc]);
  assert.equal(open.path, 'paid/calculus.pdf');
  const lib = await rpc(U.A, `SELECT public.get_my_library() AS r`);
  const item = lib.find((l) => l.resource_id === R.calc);
  assert.deepEqual([item.source, item.status, item.paid_minor, item.currency], ['purchase', 'active', 150000, 'NGN']);
  assert.ok(item.purchased_at);
  const objA = await as(U.A, `SELECT name FROM storage.objects WHERE bucket_id = 'marketplace-resources' ORDER BY name`);
  assert.deepEqual(objA.map((o) => o.name), ['free/algebra.pdf', 'paid/calculus.pdf']);
  // B: resource-id and path manipulation both fail.
  await rejects(rpc(U.B, `SELECT public.open_marketplace_resource($1) AS r`, [R.calc]), /do not have access/);
  const objB = await as(U.B, `SELECT name FROM storage.objects WHERE name = 'paid/calculus.pdf'`);
  assert.deepEqual(objB, []);
  assert.deepEqual(await asAnon(db, async (tx) => (await tx.query(`SELECT name FROM storage.objects`)).rows), []);
  assert.equal((await as(U.B, `SELECT * FROM resource_access WHERE resource_id = $1`, [R.calc])).length, 0);
  // Draft/suspended files are unreadable even by path.
  assert.deepEqual(await as(U.A, `SELECT name FROM storage.objects WHERE name IN ('draft/chem.pdf', 'susp/phys.pdf')`), []);
  // No client can upload or replace resource files.
  await denied(as(U.A, `INSERT INTO storage.objects (bucket_id, name) VALUES ('marketplace-resources', 'paid/evil.pdf')`));
  assert.equal((await as(U.A, `UPDATE storage.objects SET name = 'x' WHERE name = 'paid/calculus.pdf' RETURNING id`)).length, 0);
  const [bucket] = await q(`SELECT public FROM storage.buckets WHERE id = 'marketplace-resources'`);
  assert.equal(bucket.public, false);
});

test('8. historical purchase prices never change', async () => {
  await q(`UPDATE marketplace_resources SET price_minor = 999999, title = 'Calculus Past Papers (2nd ed.)' WHERE id = $1`, [R.calc]);
  const order = await rpc(U.A, `SELECT public.get_my_marketplace_order($1) AS r`, [orderA]);
  assert.deepEqual([order.total_minor, order.items[0].unit_price_minor, order.items[0].title], [150000, 150000, 'Calculus Past Papers 2020-2024']);
  await denied(as(U.A, `UPDATE marketplace_order_items SET unit_price_minor = 1 WHERE order_id = $1`, [orderA]));
  await assert.rejects(q(`UPDATE marketplace_order_items SET unit_price_minor = 1 WHERE order_id = $1`, [orderA]), /immutable/);
  await assert.rejects(q(`UPDATE marketplace_orders SET total_minor = 1, subtotal_minor = 1 WHERE id = $1`, [orderA]), /immutable/);
  await q(`UPDATE marketplace_resources SET price_minor = 150000, title = 'Calculus Past Papers 2020-2024' WHERE id = $1`, [R.calc]);
});

test('11/12. reviews: only with access, one per student, only your own can change', async () => {
  await rejects(rpc(U.B, `SELECT public.upsert_resource_review($1, 5, 'great') AS r`, [R.calc]), /have access/);
  await denied(as(U.B, `INSERT INTO resource_reviews (resource_id, user_id, rating) VALUES ($1, $2, 5)`, [R.calc, U.B]));
  await rejects(rpc(U.A, `SELECT public.upsert_resource_review($1, 6, '') AS r`, [R.calc]), /between 1 and 5/);
  await rejects(rpc(U.A, `SELECT public.upsert_resource_review($1, 4, $2) AS r`, [R.calc, 'x'.repeat(2001)]), /too long/);
  await rpc(U.A, `SELECT public.upsert_resource_review($1, 4, 'Helpful worked solutions') AS r`, [R.calc]);
  await rpc(U.A, `SELECT public.upsert_resource_review($1, 5, 'Excellent, edited') AS r`, [R.calc]);
  const reviews = await rpc(U.B, `SELECT public.get_resource_reviews($1) AS r`, [R.calc]);
  assert.deepEqual(reviews.map((r) => [r.rating, r.body, r.reviewer, r.is_mine]), [[5, 'Excellent, edited', 'Amara', false]]);
  assert.ok(!JSON.stringify(reviews).includes(U.A));
  const detail = await rpc(U.B, `SELECT public.get_marketplace_resource($1) AS r`, [R.calc]);
  assert.deepEqual([Number(detail.rating_avg), detail.rating_count], [5, 1]);
  const noReviews = await rpc(U.B, `SELECT public.get_marketplace_resource($1) AS r`, [R.usd]);
  assert.deepEqual([noReviews.rating_avg, noReviews.rating_count], [null, 0]);
  // B cannot edit or delete A's review; delete_my_resource_review only removes one's own.
  await denied(as(U.B, `UPDATE resource_reviews SET rating = 1 WHERE resource_id = $1`, [R.calc]));
  await denied(as(U.B, `DELETE FROM resource_reviews WHERE resource_id = $1`, [R.calc]));
  await as(U.B, `SELECT public.delete_my_resource_review($1)`, [R.calc]);
  assert.equal((await q(`SELECT count(*)::int AS n FROM resource_reviews WHERE resource_id = $1`, [R.calc]))[0].n, 1);
  // Provider members cannot rate their own provider's resources.
  await rpc(U.P, `SELECT public.claim_free_resource($1) AS r`, [R.free]);
  await rejects(rpc(U.P, `SELECT public.upsert_resource_review($1, 5, 'mine!') AS r`, [R.free]), /Providers cannot review/);
});

test('16. suspended, expired, refunded and revoked access all stop delivery', async () => {
  // Suspended by admin: hidden and unopenable even for the owner; restored on republish.
  await svc(`SELECT public.admin_review_resource($1, 'suspend', 'rights query') AS r`, [R.calc]);
  await rejects(rpc(U.A, `SELECT public.open_marketplace_resource($1) AS r`, [R.calc]), /not available/);
  assert.deepEqual(await as(U.A, `SELECT name FROM storage.objects WHERE name = 'paid/calculus.pdf'`), []);
  let lib = await rpc(U.A, `SELECT public.get_my_library() AS r`);
  assert.equal(lib.find((l) => l.resource_id === R.calc).status, 'unavailable');
  await svc(`SELECT public.admin_review_resource($1, 'publish') AS r`, [R.calc]);
  assert.equal((await rpc(U.A, `SELECT public.open_marketplace_resource($1) AS r`, [R.calc])).path, 'paid/calculus.pdf');

  // Expired licence.
  await q(`UPDATE resource_access SET expires_at = now() - interval '1 day' WHERE user_id = $1 AND resource_id = $2`, [U.A, R.calc]);
  await rejects(rpc(U.A, `SELECT public.open_marketplace_resource($1) AS r`, [R.calc]), /do not have access/);
  lib = await rpc(U.A, `SELECT public.get_my_library() AS r`);
  assert.equal(lib.find((l) => l.resource_id === R.calc).status, 'expired');
  await q(`UPDATE resource_access SET expires_at = NULL WHERE user_id = $1 AND resource_id = $2`, [U.A, R.calc]);

  // Refund revokes purchase access (not the order history).
  const refunded = await pay(orderA, 150000, 'NGN', 'refunded');
  assert.equal(refunded.status, 'refunded');
  await rejects(rpc(U.A, `SELECT public.open_marketplace_resource($1) AS r`, [R.calc]), /do not have access/);
  assert.deepEqual(await as(U.A, `SELECT name FROM storage.objects WHERE name = 'paid/calculus.pdf'`), []);
  lib = await rpc(U.A, `SELECT public.get_my_library() AS r`);
  assert.equal(lib.find((l) => l.resource_id === R.calc).status, 'refunded');
  await rejects(rpc(U.A, `SELECT public.upsert_resource_review($1, 1, 'x') AS r`, [R.calc]), /have access/);

  // Admin revocation of a free claim cannot be undone by re-claiming.
  await svc(`SELECT public.admin_revoke_resource_access($1, $2)::text AS r`, [U.P, R.free]);
  await rejects(rpc(U.P, `SELECT public.claim_free_resource($1) AS r`, [R.free]), /removed/);
  await rejects(rpc(U.P, `SELECT public.open_marketplace_resource($1) AS r`, [R.free]), /do not have access/);
});

test('17. marketplace activity cannot change any academic or competitive data', async () => {
  const before = await academicSnapshot();
  // A full cycle: claim, cart, checkout, pay, review, refund, repurchase — for two students.
  await rpc(U.B, `SELECT public.claim_free_resource($1) AS r`, [R.free]);
  await rpc(U.B, `SELECT public.add_to_marketplace_cart($1) AS r`, [R.calc]);
  await rpc(U.B, `SELECT public.add_to_marketplace_cart($1) AS r`, [R.physics]);
  const order = await rpc(U.B, `SELECT public.checkout_marketplace_cart() AS r`);
  await pay(order.id, order.total_minor, order.currency);
  await rpc(U.B, `SELECT public.upsert_resource_review($1, 3, 'ok') AS r`, [R.physics]);
  await rpc(U.B, `SELECT public.open_marketplace_resource($1) AS r`, [R.physics]);
  await pay(order.id, order.total_minor, order.currency, 'refunded');
  await rpc(U.A, `SELECT public.add_to_marketplace_cart($1) AS r`, [R.calc]);
  const again = await rpc(U.A, `SELECT public.checkout_marketplace_cart() AS r`);
  await pay(again.id, again.total_minor, again.currency, 'paid', 'ref-again');
  assert.equal((await rpc(U.A, `SELECT public.open_marketplace_resource($1) AS r`, [R.calc])).path, 'paid/calculus.pdf');
  const after = await academicSnapshot();
  assert.deepEqual(after, before);

  // Architectural check: no marketplace function touches academic tables, and
  // no academic/competition function reads marketplace tables.
  const academic = 'student_stats|study_sessions|study_runs|mastery_records|assessment_|student_achievements|season_|competition_|leaderboard|scholar_score|streak';
  const market = 'marketplace_|resource_access|resource_reviews|resource_provider';
  const { rows } = await db.query(`
    SELECT p.proname, p.prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'`);
  const marketFns = rows.filter((r) => new RegExp(market).test(r.prosrc));
  assert.ok(marketFns.length >= 20);
  for (const f of marketFns) {
    assert.ok(!new RegExp(academic).test(f.prosrc.replace(/educational_stage|student_profiles/g, '')), `${f.proname} must not touch academic data`);
  }
  const academicFns = rows.filter((r) => new RegExp(academic).test(r.prosrc) && !marketFns.includes(r));
  for (const f of academicFns) assert.ok(!new RegExp(market).test(f.prosrc), f.proname);
  // Triggers on academic tables are not marketplace-driven and vice versa.
  const trig = await q(`SELECT c.relname, p.proname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                         JOIN pg_proc p ON p.oid = t.tgfoid WHERE NOT t.tgisinternal`);
  for (const t of trig.filter((x) => /^(marketplace_|resource_)/.test(x.relname))) {
    assert.match(t.proname, /^scholar_(validate_resource|order_items_immutable|orders_guard)$/);
  }
});

test('Pro is independent of marketplace ownership; all new SECURITY DEFINER functions are hardened', async () => {
  const [prof] = await q(`SELECT is_pro FROM student_profiles WHERE user_id = $1`, [U.A]);
  assert.equal(prof.is_pro, false, 'purchases never set any Pro flag');
  const { rows } = await db.query(`
    SELECT p.proname, p.prosecdef, p.proconfig, p.prosrc
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosrc ~ '(marketplace_|resource_access|resource_reviews|resource_provider)'`);
  for (const f of rows) {
    assert.doesNotMatch(f.prosrc, /is_pro|scholar_pro|subscri|entitle/i, f.proname);
    if (f.prosecdef) assert.deepEqual(f.proconfig, ['search_path=""'], `${f.proname} search_path`);
  }
  // Client-callable functions never accept a user id; admin functions are not client-callable.
  const callable = await q(`
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosrc ~ '(marketplace_|resource_access|resource_reviews|resource_provider)'
       AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))`);
  for (const f of callable) {
    assert.doesNotMatch(f.args, /user_id|p_user|p_status|p_amount|p_event|p_verified/, `${f.proname}(${f.args})`);
    assert.doesNotMatch(f.proname, /^admin_|^record_marketplace_payment/, f.proname);
  }
  const anonCallable = await q(`
    SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosrc ~ '(marketplace_|resource_access|resource_reviews)'
       AND has_function_privilege('anon', p.oid, 'EXECUTE')`);
  assert.deepEqual(anonCallable, []);
});
