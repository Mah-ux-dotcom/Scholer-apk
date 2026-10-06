/**
 * Serves tests/helpers/fakeSupabase.mjs (Supabase Auth + PostgREST + Storage
 * emulation over the PGlite test DB) on a real HTTP port, for Node clients
 * such as the Scholar MCP server. Same emulator as the browser tests.
 */
import http from 'node:http';
import { createFakeSupabase } from './fakeSupabase.mjs';

export async function startFakeSupabaseServer(db) {
  const fake = createFakeSupabase(db);
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const url = `http://${req.headers.host}${req.url}`;
      const route = {
        request: () => ({
          url: () => url,
          method: () => req.method,
          headers: () => req.headers,
          postDataJSON: () => (raw ? JSON.parse(raw) : null),
        }),
        fulfill: async ({ status, headers = {}, body = '' }) => {
          res.writeHead(status, headers);
          res.end(body);
        },
      };
      try {
        await fake.handle(route);
      } catch (e) {
        res.writeHead(500);
        res.end(String(e));
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, fake, close: () => new Promise((r) => server.close(r)) };
}
