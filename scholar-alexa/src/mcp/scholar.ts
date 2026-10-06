/**
 * Scholar data access for one signed-in student.
 *
 * Every call runs with the STUDENT's own Supabase access token, so Scholar's
 * row-level security and server functions apply exactly as in the app: the
 * MCP server can only read what that student may read, and it never holds a
 * service-role key. Nothing here writes academic data — practice answers are
 * graded by Scholar's server and never change the Scholar Score.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface ScholarConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface ScholarUser {
  id: string;
  email: string | null;
}

/** A Supabase client that acts as the student who owns `accessToken`. */
export function studentClient(cfg: ScholarConfig, accessToken: string): SupabaseClient {
  return createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Validates a Scholar (Supabase Auth) access token with the auth server. */
export async function verifyAccessToken(cfg: ScholarConfig, accessToken: string): Promise<ScholarUser | null> {
  if (!accessToken) return null;
  const client = studentClient(cfg, accessToken);
  const { data, error } = await client.auth.getUser(accessToken);
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null };
}

export class ScholarError extends Error {}

function fail(action: string, error: { message?: string; code?: string } | null): never {
  const msg = error?.message ?? 'unknown error';
  // Missing Scholar migrations on the connected project — explain, don't leak internals.
  if (/PGRST20[2-5]|could not find the (function|table)|does not exist/i.test(`${error?.code ?? ''} ${msg}`)) {
    throw new ScholarError(`${action}: Scholar's database is missing required migrations.`);
  }
  // Scholar server functions raise student-readable messages; keep those.
  if (/permission denied|violates|syntax|relation|column/i.test(msg)) throw new ScholarError(`${action}.`);
  throw new ScholarError(`${action}: ${msg}`);
}

async function rpc<T>(client: SupabaseClient, action: string, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) fail(action, error);
  return data as T;
}

// ── Progress ────────────────────────────────────────────────────────────────

export interface Progress {
  name: string;
  scholarScore: number;
  focusScore: number;
  masteryScore: number;
  streak: number;
  totalSessions: number;
  studyMinutes: number;
  evidenceSessions: number;
  lastStudyDate: string | null;
}

export async function getProgress(client: SupabaseClient): Promise<Progress> {
  const [profile, stats] = await Promise.all([
    client.from('student_profiles').select('display_name').maybeSingle(),
    client.from('student_stats').select('*').maybeSingle(),
  ]);
  if (profile.error) fail('Could not load your profile', profile.error);
  if (stats.error) fail('Could not load your progress', stats.error);
  const s = (stats.data ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => Number(v ?? 0) || 0;
  return {
    name: String((profile.data as { display_name?: string } | null)?.display_name ?? 'Scholar'),
    scholarScore: num(s.scholar_score),
    focusScore: num(s.focus_score),
    masteryScore: num(s.mastery_score),
    streak: num(s.streak),
    totalSessions: num(s.total_sessions),
    studyMinutes: Math.round(num(s.total_study_seconds) / 60),
    evidenceSessions: num(s.evidence_sessions),
    lastStudyDate: (s.last_study_date as string | null) ?? null,
  };
}

// ── Ranking / season ────────────────────────────────────────────────────────

export interface Ranking {
  ranked: boolean;
  notRankedReason: string | null;
  scholarScore: number;
  globalRank: number | null;
  globalField: number | null;
  nationalRank: number | null;
  nationalField: number | null;
  season: { name: string; status: string; reason: string | null; rank: number | null; field: number | null; cutoff: number } | null;
}

interface OverviewJson {
  standing: {
    ranked: boolean;
    not_ranked_reason: string | null;
    scholar_score: number;
    global_rank: number | null;
    global_field: number | null;
    national_rank: number | null;
    national_field: number | null;
  };
  season: null | {
    name: string;
    qualification_cutoff_rank: number;
    my: { status: string; reason: string | null; season_rank: number | null; field_size: number | null };
  };
}

export async function getRanking(client: SupabaseClient): Promise<Ranking> {
  const o = await rpc<OverviewJson>(client, 'Could not load your ranking', 'get_competition_overview');
  return {
    ranked: o.standing.ranked,
    notRankedReason: o.standing.not_ranked_reason,
    scholarScore: Number(o.standing.scholar_score) || 0,
    globalRank: o.standing.global_rank,
    globalField: o.standing.global_field,
    nationalRank: o.standing.national_rank,
    nationalField: o.standing.national_field,
    season: o.season
      ? {
          name: o.season.name,
          status: o.season.my.status,
          reason: o.season.my.reason,
          rank: o.season.my.season_rank,
          field: o.season.my.field_size,
          cutoff: o.season.qualification_cutoff_rank,
        }
      : null,
  };
}

// ── What to study next (free Scholar data: subject/topic mastery) ───────────

export interface Suggestion {
  kind: 'first_session' | 'weakest_topic';
  subject: string | null;
  topic: string | null;
  masteryPct: number | null;
  streak: number;
  studiedToday: boolean;
}

export async function suggestNextStudy(client: SupabaseClient, today: string): Promise<Suggestion> {
  const [records, progress] = await Promise.all([
    client
      .from('mastery_records')
      .select('subject_name, topic_name, mastery_pct, recorded_at')
      .not('session_id', 'is', null)
      .order('recorded_at', { ascending: false })
      .limit(200),
    getProgress(client),
  ]);
  if (records.error) fail('Could not load your mastery', records.error);
  const rows = (records.data ?? []) as { subject_name: string; topic_name: string | null; mastery_pct: number }[];
  const studiedToday = progress.lastStudyDate === today;
  if (rows.length === 0) {
    return { kind: 'first_session', subject: null, topic: null, masteryPct: null, streak: progress.streak, studiedToday };
  }
  // Latest mastery per topic (rows are newest first), then the weakest one.
  const latest = new Map<string, { subject: string; topic: string | null; pct: number }>();
  for (const r of rows) {
    const key = `${r.subject_name}|${r.topic_name ?? ''}`;
    if (!latest.has(key)) latest.set(key, { subject: r.subject_name, topic: r.topic_name, pct: Number(r.mastery_pct) || 0 });
  }
  const weakest = [...latest.values()].sort((a, b) => a.pct - b.pct || a.subject.localeCompare(b.subject))[0];
  return {
    kind: 'weakest_topic',
    subject: weakest.subject,
    topic: weakest.topic,
    masteryPct: Math.round(weakest.pct),
    streak: progress.streak,
    studiedToday,
  };
}

// ── Voice practice (server-graded; never changes the Scholar Score) ─────────

export interface PracticeTopic {
  subject: string;
  topic: string;
  questions: number;
}

export interface PracticeQuestion {
  attempt_id: string;
  subject: string;
  topic: string;
  difficulty: number;
  question: string;
  options: string[];
}

export interface PracticeResult {
  correct: boolean;
  topic: string;
  today_answered: number;
  today_correct: number;
}

export function listPracticeTopics(client: SupabaseClient): Promise<PracticeTopic[]> {
  return rpc(client, 'Could not load practice topics', 'get_practice_topics');
}

export function getPracticeQuestion(client: SupabaseClient, subject?: string, topic?: string): Promise<PracticeQuestion> {
  return rpc(client, 'Could not get a practice question', 'get_practice_question', {
    p_subject: subject ?? null,
    p_topic: topic ?? null,
  });
}

export function checkPracticeAnswer(client: SupabaseClient, attemptId: string, choice: number): Promise<PracticeResult> {
  return rpc(client, 'Could not check your answer', 'check_practice_answer', { p_attempt_id: attemptId, p_choice: choice });
}

/** "B", "b", "option b", "2" or the option text → 0-based display index (or null). */
export function parseChoice(answer: string, options: string[] | null): number | null {
  const a = answer.trim().toLowerCase().replace(/^option\s+/, '').replace(/[.)]$/, '');
  if (/^[a-f]$/.test(a)) return a.charCodeAt(0) - 97;
  if (/^[1-6]$/.test(a)) return Number(a) - 1;
  if (options) {
    const i = options.findIndex((o) => o.trim().toLowerCase() === a);
    if (i >= 0) return i;
  }
  return null;
}
