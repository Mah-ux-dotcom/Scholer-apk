/**
 * Streamable HTTP endpoint for the Scholar MCP server (MCP spec 2025-11-25).
 *
 * - POST /mcp: stateless Streamable HTTP (a fresh server + transport per
 *   request, JSON responses), so it scales horizontally and runs on Lambda,
 *   App Runner, containers, etc.
 * - Auth: `Authorization: Bearer <Scholar access token>` (Supabase Auth JWT),
 *   validated with Scholar's auth server on every request. 401 responses carry
 *   `WWW-Authenticate` pointing at the protected-resource metadata (RFC 9728).
 * - Origin validation (DNS-rebinding protection) and a per-student rate limit.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createScholarMcpServer } from './server.js';
import { studentClient, verifyAccessToken, type ScholarConfig, type ScholarUser } from './scholar.js';

export interface McpHttpOptions {
  scholar: ScholarConfig;
  /** Public base URL of this server, e.g. https://mcp.example.com */
  publicUrl: string;
  /** Browser origins allowed to call /mcp (requests without Origin are allowed). */
  allowedOrigins: string[];
  /** Requests per minute per student. */
  rateLimitPerMinute?: number;
  /** Injected for tests; defaults to Scholar's auth server. */
  verify?: (token: string) => Promise<ScholarUser | null>;
}

const MAX_BODY = 1_000_000;

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too_large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined);
      } catch {
        reject(new Error('bad_json'));
      }
    });
    req.on('error', reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function localDate(timeZone: string | undefined): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'UTC' }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(new Date());
  }
}

export function createMcpHttpHandler(opts: McpHttpOptions) {
  const base = opts.publicUrl.replace(/\/$/, '');
  const metadataUrl = `${base}/.well-known/oauth-protected-resource`;
  const verify = opts.verify ?? ((t: string) => verifyAccessToken(opts.scholar, t));
  const limit = opts.rateLimitPerMinute ?? 60;
  const hits = new Map<string, { windowStart: number; count: number }>();

  const metadata = {
    resource: `${base}/mcp`,
    authorization_servers: [`${opts.scholar.supabaseUrl.replace(/\/$/, '')}/auth/v1`],
    bearer_methods_supported: ['header'],
    resource_name: 'Scholar',
  };

  function rateLimited(userId: string): boolean {
    const now = Date.now();
    const h = hits.get(userId);
    if (!h || now - h.windowStart > 60_000) {
      hits.set(userId, { windowStart: now, count: 1 });
      return false;
    }
    h.count += 1;
    return h.count > limit;
  }

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', base);
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, protocol: '2025-11-25' });
    if (req.method === 'GET' && url.pathname.startsWith('/.well-known/oauth-protected-resource')) return json(res, 200, metadata);
    if (url.pathname !== '/mcp') return json(res, 404, { error: 'not_found' });

    const origin = req.headers.origin;
    if (origin && !opts.allowedOrigins.includes(origin)) return json(res, 403, { error: 'origin_not_allowed' });

    const auth = req.headers.authorization ?? '';
    const token = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() ?? '';
    const user = token ? await verify(token).catch(() => null) : null;
    if (!user) {
      return json(res, 401, { error: 'invalid_token', error_description: 'Sign in to Scholar to use this server.' }, {
        'WWW-Authenticate': `Bearer resource_metadata="${metadataUrl}", error="invalid_token"`,
      });
    }
    if (rateLimited(user.id)) return json(res, 429, { error: 'rate_limited' }, { 'Retry-After': '60' });

    if (req.method !== 'POST') {
      // Stateless server: no server-initiated SSE stream and no sessions to delete.
      return json(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
    }

    let body: unknown;
    try {
      body = await readBody(req);
    } catch (e) {
      const tooLarge = e instanceof Error && e.message === 'too_large';
      return json(res, tooLarge ? 413 : 400, { jsonrpc: '2.0', error: { code: -32700, message: tooLarge ? 'Request too large' : 'Parse error' }, id: null });
    }

    const tz = typeof req.headers['x-timezone'] === 'string' ? req.headers['x-timezone'] : undefined;
    const server = createScholarMcpServer({ client: studentClient(opts.scholar, token), today: () => localDate(tz) });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(Object.assign(req, { auth: { token, clientId: user.id, scopes: [] } }), res, body);
  };
}
