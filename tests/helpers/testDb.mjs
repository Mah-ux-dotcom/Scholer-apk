/**
 * Test database: real Postgres (PGlite) with the pieces of Supabase that the
 * SCHOLAR migrations and RLS policies depend on:
 *   - roles anon / authenticated, auth schema, auth.users, auth.uid()
 *   - Supabase's default privileges (new tables AND functions are granted to
 *     anon/authenticated unless a migration revokes them)
 * Then every migration in supabase/migrations is applied in order, with the
 * legacy demo seed inserted right after the core schema (as in the Bolt DB).
 */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const migrationsDir = path.join(root, 'supabase/migrations');

const SUPABASE_BOOTSTRAP = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text UNIQUE,
    encrypted_password text,
    raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
    created_at timestamptz DEFAULT now()
  );
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT COALESCE(
      NULLIF(current_setting('request.jwt.claim.sub', true), ''),
      (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
  -- Supabase Storage (the parts SCHOLAR's policies use). As in Supabase,
  -- clients hold table privileges and access is decided by RLS policies.
  CREATE SCHEMA storage;
  CREATE TABLE storage.buckets (
    id text PRIMARY KEY, name text NOT NULL, public boolean DEFAULT false,
    file_size_limit bigint, allowed_mime_types text[], created_at timestamptz DEFAULT now()
  );
  CREATE TABLE storage.objects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket_id text REFERENCES storage.buckets(id),
    name text NOT NULL, owner uuid, metadata jsonb DEFAULT '{}'::jsonb,
    created_at timestamptz DEFAULT now(),
    UNIQUE (bucket_id, name)
  );
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
  GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
  GRANT ALL ON storage.objects, storage.buckets TO anon, authenticated, service_role;
`;

export const IDS = {
  math: '11111111-0000-0000-0000-000000000001',
  physics: '11111111-0000-0000-0000-000000000002',
  biology: '11111111-0000-0000-0000-000000000003',
  art: '11111111-0000-0000-0000-000000000004',
  electromagnetism: '22222222-0000-0000-0000-000000000001',
  mechanics: '22222222-0000-0000-0000-000000000002',
  calculus: '22222222-0000-0000-0000-000000000003',
  genetics: '22222222-0000-0000-0000-000000000004',
};

/** Demo data as it existed in the Bolt database before Phase 2. */
const DEMO_SEED = `
  INSERT INTO subjects (id, name, icon, color, sort_order) VALUES
    ('${IDS.math}','Mathematics','sigma','#3b82f6',1),
    ('${IDS.physics}','Physics','atom','#06b6d4',2),
    ('${IDS.biology}','Biology','dna','#10b981',3),
    ('${IDS.art}','Art','book-open','#f59e0b',4);
  INSERT INTO topics (id, subject_id, name, description, difficulty) VALUES
    ('${IDS.electromagnetism}','${IDS.physics}','Electromagnetism','Fields and forces',3),
    ('${IDS.mechanics}','${IDS.physics}','Mechanics','Motion',2),
    ('${IDS.calculus}','${IDS.math}','Calculus','Derivatives',3),
    ('${IDS.genetics}','${IDS.biology}','Genetics','',2);
  INSERT INTO app_settings (key, value) VALUES
    ('student_name','Amara Okafor'),('country','Nigeria'),('country_code','NG'),
    ('educational_stage','high_school'),('scholar_score','87.4'),('streak','12'),
    ('global_rank','12345'),('is_pro','false');
  INSERT INTO leaderboard_entries (student_name,country,country_code,scholar_score,scope,is_current_student) VALUES
    ('Li Wei','China','CN',96.1,'global',false),('Sofia Rossi','Italy','IT',95.3,'global',false),
    ('Arjun Mehta','India','IN',94.8,'global',false),('Kofi Mensah','Ghana','GH',93.2,'global',false),
    ('Amara Okafor','Nigeria','NG',87.4,'global',true),
    ('Chidi Obi','Nigeria','NG',91.0,'national',false),('Amara Okafor','Nigeria','NG',87.4,'national',true);
  INSERT INTO opportunities (title,provider,provider_type,opportunity_type,description,educational_stage,min_scholar_score,min_mastery,deadline,available_awards,is_demo,application_url) VALUES
    ('Demo STEM Scholarship','Example University','partner','Full Scholarship','Demo','high_school',85,80,'2027-01-01',0,true,'https://example.org'),
    ('Demo Research Grant','Example Institute','external','Research Grant',NULL,'university',50,40,NULL,3,true,NULL);
  INSERT INTO friends (name,country,country_code,scholar_score,streak,sessions,status) VALUES ('Zara','Kenya','KE',88,4,20,'accepted');
  INSERT INTO challenges (friend_name,subject_name,my_score,friend_score,status) VALUES ('Zara','Physics',80,78,'active');
  INSERT INTO competitions (id,name,season,total_participants,qualification_pool) VALUES
    ('33333333-0000-0000-0000-000000000001','Global Scholar Competition','2026',150000,5000);
  INSERT INTO competition_results (competition_id,student_name,rank,scholar_score,qualified,is_current_student) VALUES
    ('33333333-0000-0000-0000-000000000001','Amara Okafor',7421,87.4,false,true);
  INSERT INTO achievements (id,name,description,icon,tier) VALUES
    ('44444444-0000-0000-0000-000000000001','First Steps','Complete a session','footprints','bronze');
  INSERT INTO student_achievements (achievement_id) VALUES ('44444444-0000-0000-0000-000000000001');
  INSERT INTO study_sessions (subject_id,subject_name,planned_duration_min,actual_duration_sec,session_score,completed)
    VALUES ('${IDS.physics}','Physics',25,0,95,true);
  INSERT INTO mastery_records (subject_id,subject_name,mastery_pct) VALUES ('${IDS.physics}','Physics',88);
`;

export async function createTestDb({ seedDemo = true } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_BOOTSTRAP);
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const [i, file] of files.entries()) {
    await db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    if (i === 0 && seedDemo) await db.exec(DEMO_SEED);
  }
  return db;
}

export async function createUser(db, email, displayName = 'Test Student') {
  const { rows } = await db.query(
    `INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1, $2) RETURNING id`,
    [email, JSON.stringify({ display_name: displayName })],
  );
  return rows[0].id;
}

/** Runs fn(tx) as an authenticated user (RLS enforced), like a PostgREST request. */
export async function asUser(db, userId, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: userId, role: 'authenticated' }),
    ]);
    await tx.exec('SET LOCAL ROLE authenticated');
    return fn(tx);
  });
}

/** Runs fn(tx) as Supabase's service_role (server/admin code paths). */
export async function asService(db, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'service_role' })]);
    await tx.exec('SET LOCAL ROLE service_role');
    return fn(tx);
  });
}

/** Runs fn(tx) as the anonymous role (RLS enforced). */
export async function asAnon(db, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'anon' })]);
    await tx.exec('SET LOCAL ROLE anon');
    return fn(tx);
  });
}

/** Moves a study run's start time into the past (simulates elapsed study time). */
export async function ageRun(db, runId, seconds) {
  await db.query(`UPDATE study_runs SET started_at = started_at - make_interval(secs => $2) WHERE id = $1`, [
    runId,
    seconds,
  ]);
}

/** Server-only answer key lookup for tests (runs as the table owner). */
export async function answerKey(db, questionId) {
  const { rows } = await db.query(`SELECT options, correct_index FROM question_bank WHERE id = $1`, [questionId]);
  return rows[0];
}

/** Returns chosen display indexes for an assessment given a per-question correctness pattern. */
export async function chooseAnswers(db, assessment, correctPattern) {
  const responses = [];
  for (const [i, q] of assessment.questions.entries()) {
    const key = await answerKey(db, q.id);
    const correctText = key.options[key.correct_index];
    const correctPos = q.options.indexOf(correctText);
    const wantCorrect = typeof correctPattern === 'function' ? correctPattern(i) : correctPattern[i];
    const pos = wantCorrect ? correctPos : q.options.findIndex((o) => o !== correctText);
    responses.push({ question_id: q.id, chosen_display_index: pos, time_spent_sec: 12 });
  }
  return responses;
}

export const rpc = async (tx, sql, params = []) => (await tx.query(sql, params)).rows[0];
