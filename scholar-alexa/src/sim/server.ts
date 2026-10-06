/**
 * Simulated Alexa+ web experience for Scholar.
 *
 * GET  /            the voice UI (public/index.html)
 * POST /api/login   Scholar email + password → Scholar (Supabase) session
 * POST /api/chat    one voice turn: agent (Bedrock) ↔ Scholar MCP server,
 *                   authorised as the signed-in student (Bearer token)
 *
 * The browser never sees AWS credentials; the MCP server never sees a
 * password — only the student's own short-lived Scholar access token.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createClient } from '@supabase/supabase-js';
import { runTurn, sanitizeHistory, type ChatModel } from './agent.js';
import type { ScholarConfig } from '../mcp/scholar.js';

export interface SimOptions {
  scholar: ScholarConfig;
  mcpUrl: string;
  model: ChatModel;
  publicDir: string;
}

function readJson(req: IncomingMessage, max = 200_000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new Error('too_large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        resolve(v && typeof v === 'object' ? v : {});
      } catch {
        reject(new Error('bad_json'));
      }
    });
    req.on('error', reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

export function createSimHandler(opts: SimOptions) {
  const indexHtml = () => fs.readFileSync(path.join(opts.publicDir, 'index.html'));

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'",
        'x-content-type-options': 'nosniff',
      });
      return res.end(indexHtml());
    }
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true });

    if (req.method === 'POST' && url.pathname === '/api/login') {
      const body = await readJson(req).catch(() => null);
      const email = typeof body?.email === 'string' ? body.email.trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!email || !password) return json(res, 400, { error: 'Enter your Scholar email and password.' });
      const supa = createClient(opts.scholar.supabaseUrl, opts.scholar.supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await supa.auth.signInWithPassword({ email, password });
      if (error || !data.session) return json(res, 401, { error: 'Those Scholar credentials did not work.' });
      const name = (data.user.user_metadata as { display_name?: string } | undefined)?.display_name ?? email;
      return json(res, 200, { accessToken: data.session.access_token, name });
    }

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      const token = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '';
      if (!token) return json(res, 401, { error: 'Sign in to Scholar first.' });
      const body = await readJson(req).catch(() => null);
      const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 500) : '';
      if (!message) return json(res, 400, { error: 'Say something first.' });
      const timezone = typeof body?.timezone === 'string' ? body.timezone.slice(0, 64) : 'UTC';

      const mcp = new Client({ name: 'scholar-alexa-sim', version: '0.1.0' });
      const transport = new StreamableHTTPClientTransport(new URL(opts.mcpUrl), {
        requestInit: { headers: { Authorization: `Bearer ${token}`, 'X-Timezone': timezone } },
      });
      try {
        await mcp.connect(transport);
      } catch (e) {
        const unauthorized = /401|invalid_token|Unauthorized/i.test(String(e));
        return json(res, unauthorized ? 401 : 502, {
          error: unauthorized ? 'Your Scholar session expired. Please sign in again.' : 'Could not reach the Scholar MCP server.',
        });
      }
      try {
        const turn = await runTurn(opts.model, mcp, sanitizeHistory(body?.history), message);
        return json(res, 200, turn);
      } catch (e) {
        console.error('[scholar-alexa-sim] turn failed', e);
        return json(res, 502, { error: 'The assistant could not answer right now. Check the Bedrock configuration.' });
      } finally {
        await mcp.close().catch(() => {});
      }
    }

    return json(res, 404, { error: 'not_found' });
  };
}
