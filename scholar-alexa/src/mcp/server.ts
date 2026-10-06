/**
 * The Scholar MCP server: tools Alexa+ (or any MCP client) can call on behalf
 * of one signed-in Scholar student. Responses are short, speakable sentences
 * plus structured data. Read-only for academic data; practice is graded on
 * Scholar's server and never changes the Scholar Score.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  ScholarError,
  checkPracticeAnswer,
  getPracticeQuestion,
  getProgress,
  getRanking,
  listPracticeTopics,
  parseChoice,
  suggestNextStudy,
} from './scholar.js';

export const SERVER_INFO = { name: 'scholar', version: '0.1.0', title: 'Scholar' };

export interface ToolContext {
  client: SupabaseClient;
  /** Student's local date (YYYY-MM-DD), for "did I study today?". */
  today: () => string;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const ordinal = (n: number) => `#${n.toLocaleString('en-US')}`;

type ToolResult = { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

function ok(text: string, data?: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text }], ...(data ? { structuredContent: data } : {}) };
}

async function guard(fn: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await fn();
  } catch (e) {
    const message = e instanceof ScholarError || e instanceof Error ? e.message : 'Something went wrong.';
    return { content: [{ type: 'text', text: message }], isError: true };
  }
}

export function createScholarMcpServer(ctx: ToolContext): McpServer {
  const server = new McpServer(SERVER_INFO, {
    instructions:
      'Scholar is a study app. Use these tools to tell the signed-in student about their own progress, ranking and ' +
      'what to study next, and to run short voice practice quizzes. Practice never changes the Scholar Score; only ' +
      'study sessions completed in the Scholar app do. Keep answers short enough to be spoken aloud.',
  });

  server.registerTool(
    'get_my_progress',
    {
      title: 'My Scholar progress',
      description: "The student's Scholar Score (0-100), focus and mastery components, study streak, completed sessions and total study time.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      guard(async () => {
        const p = await getProgress(ctx.client);
        const evidence =
          p.evidenceSessions < 5
            ? ` Your score counts in full after 5 completed sessions; you have ${p.evidenceSessions}.`
            : '';
        const text =
          p.totalSessions === 0
            ? `Hi ${p.name}. You haven't completed a study session yet, so your Scholar Score is 0. Start one in the Scholar app to begin.`
            : `${p.name}, your Scholar Score is ${p.scholarScore.toFixed(1)} out of 100, with focus ${p.focusScore.toFixed(1)} out of 30 ` +
              `and mastery ${p.masteryScore.toFixed(1)} out of 70. You're on a ${plural(p.streak, 'day')} streak, with ` +
              `${plural(p.totalSessions, 'session')} and ${plural(p.studyMinutes, 'minute')} of study.${evidence}`;
        return ok(text, { ...p });
      }),
  );

  server.registerTool(
    'get_my_ranking',
    {
      title: 'My ranking and season status',
      description: "The student's global and national rank and their status in the current competition season, if any.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      guard(async () => {
        const r = await getRanking(ctx.client);
        let text = r.ranked
          ? `You're ranked ${ordinal(r.globalRank!)} of ${r.globalField?.toLocaleString('en-US')} globally` +
            (r.nationalRank ? ` and ${ordinal(r.nationalRank)} of ${r.nationalField?.toLocaleString('en-US')} in your country.` : '.')
          : `You're not ranked yet. ${r.notRankedReason ?? ''}`.trim();
        if (r.season) {
          const s = r.season;
          const status: Record<string, string> = {
            qualifying: `you're inside the Top ${s.cutoff.toLocaleString('en-US')} qualifying places`,
            outside_cutoff: `you're outside the Top ${s.cutoff.toLocaleString('en-US')} cutoff for now`,
            forming: `the field is still forming, with fewer than ${s.cutoff.toLocaleString('en-US')} ranked students`,
            qualified: 'you qualified',
            not_qualified: "you didn't qualify this time",
          };
          text += ` In ${s.name}, ${status[s.status] ?? (s.reason ?? s.status.replace(/_/g, ' '))}.`;
        }
        return ok(text, { ...r });
      }),
  );

  server.registerTool(
    'suggest_next_study',
    {
      title: 'What should I study next?',
      description: "Suggests the student's next study focus from their own Scholar mastery: their weakest recently assessed topic.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      guard(async () => {
        const s = await suggestNextStudy(ctx.client, ctx.today());
        const streak = s.studiedToday
          ? ''
          : s.streak > 0
          ? ` Study today to keep your ${plural(s.streak, 'day')} streak going.`
          : '';
        const text =
          s.kind === 'first_session'
            ? `Start with any subject you're taking: a 25-minute Pomodoro session in the Scholar app, then Prove It. That sets your first mastery scores.${streak}`
            : (s.masteryPct ?? 0) >= 80
            ? `You're doing well: your lowest topic so far is ${s.topic ?? s.subject} in ${s.subject}, at ${s.masteryPct}% mastery. ` +
              `Try a new topic in the Scholar app to grow your record, or I can quiz you to keep it fresh.${streak}`
            : `Your weakest recent topic is ${s.topic ?? s.subject} in ${s.subject}, at ${s.masteryPct}% mastery. ` +
              `A focused session on it, followed by Prove It, will help most. I can also give you a practice question on it now.${streak}`;
        return ok(text, { ...s });
      }),
  );

  server.registerTool(
    'list_practice_topics',
    {
      title: 'Practice topics',
      description: 'Subjects and topics available for voice practice questions.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      guard(async () => {
        const topics = await listPracticeTopics(ctx.client);
        const bySubject = new Map<string, string[]>();
        for (const t of topics) bySubject.set(t.subject, [...(bySubject.get(t.subject) ?? []), t.topic]);
        const text = [...bySubject.entries()].map(([s, ts]) => `${s}: ${ts.join(', ')}`).join('. ');
        return ok(`You can practise: ${text}.`, { topics });
      }),
  );

  server.registerTool(
    'start_practice_question',
    {
      title: 'Ask me a practice question',
      description:
        'Gets one multiple-choice practice question (optionally for a subject and/or topic). Read the question and lettered ' +
        'options aloud, then pass the attempt_id and the letter the student chooses to answer_practice_question. Practice ' +
        'does not change the Scholar Score. Limit: 20 per day.',
      inputSchema: {
        subject: z.string().max(60).optional().describe('Subject, e.g. "Physics"'),
        topic: z.string().max(80).optional().describe('Topic or part of its name, e.g. "electromagnetism"'),
      },
      annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ subject, topic }) =>
      guard(async () => {
        const q = await getPracticeQuestion(ctx.client, subject, topic);
        const options = q.options.map((o, i) => `${LETTERS[i]}: ${o}`).join('. ');
        return ok(`${q.subject}, ${q.topic}. ${q.question} ${options}.`, {
          attempt_id: q.attempt_id,
          subject: q.subject,
          topic: q.topic,
          difficulty: q.difficulty,
          question: q.question,
          options: q.options.map((o, i) => ({ letter: LETTERS[i], text: o })),
        });
      }),
  );

  server.registerTool(
    'answer_practice_question',
    {
      title: 'Answer a practice question',
      description:
        "Checks the student's answer on Scholar's server. Returns only whether it was correct (the answer key is never " +
        'revealed, so practice stays fair to graded assessments). One answer per question.',
      inputSchema: {
        attempt_id: z.string().uuid().describe('attempt_id from start_practice_question'),
        choice: z.string().min(1).max(20).describe('The chosen option letter, e.g. "B" (or its number, 1-6)'),
      },
      annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ attempt_id, choice }) =>
      guard(async () => {
        const index = parseChoice(choice, null);
        if (index === null) return { content: [{ type: 'text', text: 'Please answer with one of the option letters, like A or B.' }], isError: true };
        const r = await checkPracticeAnswer(ctx.client, attempt_id, index);
        const tally = ` That's ${r.today_correct} of ${plural(r.today_answered, 'practice question')} right today.`;
        const text = r.correct
          ? `Correct!${tally}`
          : `Not quite. Review ${r.topic} in the Scholar app, then try another question.${tally}`;
        return ok(text, { ...r, choice: LETTERS[index] });
      }),
  );

  return server;
}
