/**
 * The simulated Alexa+ agent: a tool-use loop between a chat model (Amazon
 * Bedrock by default) and the Scholar MCP server. The model decides which
 * Scholar tools to call; tool results come only from the MCP server.
 *
 * Message shapes follow the Bedrock Converse API.
 */
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';

export type ContentBlock =
  | { text: string }
  | { toolUse: { toolUseId: string; name: string; input: unknown } }
  | { toolResult: { toolUseId: string; content: { text: string }[]; status?: 'success' | 'error' } };

export interface Message {
  role: 'user' | 'assistant';
  content: ContentBlock[];
}

export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: { json: Record<string, unknown> };
}

export interface ChatModel {
  converse(input: { system: string; messages: Message[]; tools: ToolSpec[] }): Promise<{ stopReason: string; message: Message }>;
}

export const SYSTEM_PROMPT = [
  'You are a simulated Alexa+ voice assistant demonstrating the Scholar integration. Scholar is a study app.',
  'Answer in one to three short spoken sentences: no markdown, lists, emojis or URLs.',
  "Use the Scholar tools for anything about the user's studying: progress, Scholar Score, streak, ranking,",
  'what to study next, and practice questions. Never invent numbers; if a tool fails, say so briefly.',
  'Practice quiz: call start_practice_question, read the question and every lettered option aloud, then stop and wait.',
  "When the user answers, call answer_practice_question with that question's attempt_id and their letter.",
  'You do not know the correct answers and must never guess or reveal them. Practice never changes the Scholar Score.',
  'For anything unrelated to Scholar, answer briefly and helpfully like a voice assistant.',
].join(' ');

const MAX_TOOL_ROUNDS = 5;
const MAX_HISTORY = 40;

export interface TurnResult {
  reply: string;
  toolsUsed: string[];
  history: Message[];
}

export async function toolSpecsFrom(mcp: Client): Promise<ToolSpec[]> {
  const { tools } = await mcp.listTools();
  return tools.map((t) => ({
    name: t.name,
    description: t.description ?? t.title ?? t.name,
    inputSchema: { json: (t.inputSchema ?? { type: 'object', properties: {} }) as Record<string, unknown> },
  }));
}

/** Runs one user turn: model ↔ Scholar MCP tools until the model answers in text. */
export async function runTurn(model: ChatModel, mcp: Client, history: Message[], userText: string): Promise<TurnResult> {
  const tools = await toolSpecsFrom(mcp);
  const messages: Message[] = [...history.slice(-MAX_HISTORY), { role: 'user', content: [{ text: userText }] }];
  const toolsUsed: string[] = [];

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const out = await model.converse({ system: SYSTEM_PROMPT, messages, tools });
    messages.push(out.message);
    const calls = out.message.content.flatMap((b) => ('toolUse' in b ? [b.toolUse] : []));
    if (out.stopReason !== 'tool_use' || calls.length === 0) {
      const reply = out.message.content.flatMap((b) => ('text' in b ? [b.text] : [])).join(' ').trim();
      return { reply: reply || "Sorry, I didn't catch that.", toolsUsed, history: messages };
    }
    const results: ContentBlock[] = [];
    for (const call of calls) {
      toolsUsed.push(call.name);
      try {
        const r = (await mcp.callTool({ name: call.name, arguments: (call.input ?? {}) as Record<string, unknown> })) as {
          content?: { type: string; text?: string }[];
          structuredContent?: unknown;
          isError?: boolean;
        };
        const text = (r.content ?? []).map((c) => c.text ?? '').join(' ');
        const data = r.structuredContent ? `\nDATA: ${JSON.stringify(r.structuredContent)}` : '';
        results.push({ toolResult: { toolUseId: call.toolUseId, content: [{ text: text + data }], status: r.isError ? 'error' : 'success' } });
      } catch (e) {
        results.push({
          toolResult: { toolUseId: call.toolUseId, content: [{ text: `Tool failed: ${e instanceof Error ? e.message : String(e)}` }], status: 'error' },
        });
      }
    }
    messages.push({ role: 'user', content: results });
  }
  return { reply: "Sorry, that took too many steps. Please try again.", toolsUsed, history: messages };
}

/** Accepts only well-formed history from the browser (the student's own conversation). */
export function sanitizeHistory(raw: unknown): Message[] {
  if (!Array.isArray(raw)) return [];
  const out: Message[] = [];
  for (const m of raw.slice(-MAX_HISTORY)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || !Array.isArray(m.content)) continue;
    const content = (m.content as unknown[]).filter((b): b is ContentBlock => {
      if (!b || typeof b !== 'object') return false;
      if ('text' in b) return typeof (b as { text: unknown }).text === 'string' && (b as { text: string }).text.length <= 4000;
      return 'toolUse' in b || 'toolResult' in b;
    });
    if (content.length) out.push({ role: m.role, content });
  }
  // Bedrock requires the conversation to start with a user message.
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}
