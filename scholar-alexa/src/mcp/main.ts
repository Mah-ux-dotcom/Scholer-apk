/** Starts the Scholar MCP server: `npm run build && npm run start:mcp`. */
import http from 'node:http';
import { createMcpHttpHandler } from './http.js';
import { requiredEnv } from '../env.js';

const port = Number(process.env.PORT ?? 8787);
const handler = createMcpHttpHandler({
  scholar: {
    supabaseUrl: requiredEnv('SCHOLAR_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_URL'),
    supabaseAnonKey: requiredEnv('SCHOLAR_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_SUPABASE_ANON_KEY'),
  },
  publicUrl: process.env.MCP_PUBLIC_URL ?? `http://localhost:${port}`,
  allowedOrigins: (process.env.MCP_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
});

http
  .createServer((req, res) => {
    handler(req, res).catch((e) => {
      console.error('[scholar-mcp] request failed', e);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'internal_error' }));
    });
  })
  .listen(port, () => console.log(`Scholar MCP server on http://localhost:${port}/mcp (MCP 2025-11-25, Streamable HTTP)`));
