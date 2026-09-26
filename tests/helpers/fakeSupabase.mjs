/**
 * A small Supabase emulator for browser tests, backed by the PGlite test DB.
 *
 *  - /auth/v1: signup, password sign-in, refresh, user, logout (GoTrue shapes)
 *  - /rest/v1: the PostgREST query shapes this app uses; each request runs as
 *    the caller's role (anon / authenticated + JWT claims), so RLS, column
 *    privileges and function grants are enforced exactly as in the database.
 *  - /storage/v1: signed URLs for objects. Signing runs a SELECT on
 *    storage.objects as the caller, so Storage RLS policies decide (as in
 *    Supabase Storage); signed URLs expire; public/unsigned reads of private
 *    buckets are refused.
 *
 * Not a general-purpose implementation: tokens are unsigned test JWTs.
 */
import crypto from 'node:crypto';

const IDENT = /^[a-z_][a-z0-9_]*$/;
const ident = (x) => {
  if (!IDENT.test(x)) throw new Error(`bad identifier ${x}`);
  return `"${x}"`;
};
const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function createFakeSupabase(db) {
  const refreshTokens = new Map(); // token -> userId
  const signedTokens = new Map(); // token -> { bucket, name, exp }
  const log = [];

  function jwtFor(user) {
    const now = Math.floor(Date.now() / 1000);
    return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
      sub: user.id,
      email: user.email,
      role: 'authenticated',
      aud: 'authenticated',
      iat: now,
      exp: now + 10 * 365 * 86400,
      session_id: crypto.randomUUID(),
    })}.test-signature`;
  }

  function userJson(row) {
    return {
      id: row.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: row.email,
      email_confirmed_at: new Date().toISOString(),
      user_metadata: row.raw_user_meta_data ?? {},
      app_metadata: { provider: 'email', providers: ['email'] },
      created_at: new Date(row.created_at ?? Date.now()).toISOString(),
    };
  }

  function sessionFor(row) {
    const refresh = crypto.randomBytes(16).toString('hex');
    refreshTokens.set(refresh, row.id);
    // expires_at is omitted on purpose: supabase-js derives it from its own clock.
    return { access_token: jwtFor(row), token_type: 'bearer', expires_in: 3600, refresh_token: refresh, user: userJson(row) };
  }

  function claimsFrom(req) {
    const auth = req.headers()['authorization'] || '';
    const token = auth.replace(/^Bearer\s+/i, '');
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
      return payload.sub ? payload : null;
    } catch {
      return null;
    }
  }

  async function asCaller(claims, fn) {
    return db.transaction(async (tx) => {
      if (claims) {
        await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
        await tx.exec('SET LOCAL ROLE authenticated');
      } else {
        await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'anon' })]);
        await tx.exec('SET LOCAL ROLE anon');
      }
      return fn(tx);
    });
  }

  function whereClause(params, searchParams, skip) {
    const where = [];
    for (const [k, v] of searchParams) {
      if (skip.includes(k)) continue;
      const m = v.match(/^(not\.)?(eq|gte|lte|gt|lt|is)\.(.*)$/);
      if (!m) throw new Error(`unsupported filter ${k}=${v}`);
      const [, not, op, val] = m;
      if (op === 'is') {
        where.push(`${ident(k)} IS ${not ? 'NOT ' : ''}NULL`);
        continue;
      }
      params.push(val);
      const n = params.length;
      if (op === 'eq') where.push(`${not ? 'NOT ' : ''}${ident(k)}::text = $${n}::text`);
      else where.push(`${not ? 'NOT ' : ''}${ident(k)} ${{ gte: '>=', lte: '<=', gt: '>', lt: '<' }[op]} $${n}::numeric`);
    }
    return where.length ? ` WHERE ${where.join(' AND ')}` : '';
  }

  async function handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'access-control-expose-headers': 'content-range, x-supabase-api-version',
    };
    const json = (status, body) =>
      route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    log.push({ t: Date.now(), method: req.method(), path: url.pathname, query: url.search });
    const claims = claimsFrom(req);

    try {
      // ---------- AUTH ----------
      if (url.pathname.startsWith('/auth/v1/')) {
        const endpoint = url.pathname.slice('/auth/v1/'.length);
        const body = req.method() === 'POST' ? req.postDataJSON() ?? {} : {};
        if (endpoint === 'signup') {
          const email = String(body.email || '').toLowerCase();
          const exists = await db.query(`SELECT 1 FROM auth.users WHERE email = $1`, [email]);
          if (exists.rows.length) return json(422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' });
          if (String(body.password || '').length < 6) return json(422, { code: 422, error_code: 'weak_password', msg: 'Password should be at least 6 characters.' });
          const { rows } = await db.query(
            `INSERT INTO auth.users (email, encrypted_password, raw_user_meta_data) VALUES ($1, $2, $3) RETURNING *`,
            [email, hash(body.password), JSON.stringify(body.data ?? {})],
          );
          return json(200, sessionFor(rows[0]));
        }
        if (endpoint === 'token') {
          const grant = url.searchParams.get('grant_type');
          if (grant === 'password') {
            const { rows } = await db.query(`SELECT * FROM auth.users WHERE email = $1 AND encrypted_password = $2`, [
              String(body.email || '').toLowerCase(),
              hash(body.password || ''),
            ]);
            if (!rows.length) return json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
            return json(200, sessionFor(rows[0]));
          }
          if (grant === 'refresh_token') {
            const userId = refreshTokens.get(body.refresh_token);
            if (!userId) return json(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' });
            refreshTokens.delete(body.refresh_token);
            const { rows } = await db.query(`SELECT * FROM auth.users WHERE id = $1`, [userId]);
            return json(200, sessionFor(rows[0]));
          }
        }
        if (endpoint === 'user') {
          const claims = claimsFrom(req);
          if (!claims) return json(401, { code: 401, msg: 'Invalid JWT' });
          const { rows } = await db.query(`SELECT * FROM auth.users WHERE id = $1`, [claims.sub]);
          return json(200, userJson(rows[0]));
        }
        if (endpoint === 'logout') {
          const claims = claimsFrom(req);
          if (claims) for (const [t, u] of refreshTokens) if (u === claims.sub) refreshTokens.delete(t);
          return route.fulfill({ status: 204, headers: cors });
        }
        return json(404, { msg: `unsupported auth endpoint ${endpoint}` });
      }

      // ---------- STORAGE ----------
      if (url.pathname.startsWith('/storage/v1/')) {
        const rest = url.pathname.slice('/storage/v1/'.length);
        const notFound = () => json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
        let m = rest.match(/^object\/sign\/([^/]+)\/(.+)$/);
        if (m && req.method() === 'POST') {
          const [, bucket, name] = m.map(decodeURIComponent);
          const body = req.postDataJSON() ?? {};
          const expiresIn = Math.max(1, Math.min(Number(body.expiresIn) || 60, 3600));
          const rows = (await asCaller(claims, (tx) =>
            tx.query(`SELECT name FROM storage.objects WHERE bucket_id = $1 AND name = $2`, [bucket, name]))).rows;
          if (!rows.length) return notFound();
          const token = crypto.randomBytes(18).toString('base64url');
          signedTokens.set(token, { bucket, name, exp: Date.now() + expiresIn * 1000 });
          return json(200, { signedURL: `/object/sign/${bucket}/${name}?token=${token}` });
        }
        if (m && req.method() === 'GET') {
          const [, bucket, name] = m.map(decodeURIComponent);
          const t = signedTokens.get(url.searchParams.get('token') || '');
          if (!t || t.bucket !== bucket || t.name !== name || t.exp < Date.now()) {
            return json(400, { statusCode: '400', error: 'InvalidJWT', message: 'Invalid signature' });
          }
          const { rows } = await db.query(`SELECT metadata FROM storage.objects WHERE bucket_id = $1 AND name = $2`, [bucket, name]);
          if (!rows.length) return notFound();
          return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/plain' }, body: rows[0].metadata?.test_content ?? `SCHOLAR TEST FILE ${name}` });
        }
        m = rest.match(/^object\/public\/([^/]+)\/(.+)$/);
        if (m) {
          const { rows } = await db.query(`SELECT public FROM storage.buckets WHERE id = $1`, [decodeURIComponent(m[1])]);
          if (!rows.length || !rows[0].public) return json(400, { statusCode: '404', error: 'not_found', message: 'Bucket not found' });
          return notFound();
        }
        m = rest.match(/^object\/(?:authenticated\/)?([^/]+)\/(.+)$/);
        if (m && req.method() === 'GET') {
          const [, bucket, name] = m.map(decodeURIComponent);
          const rows = (await asCaller(claims, (tx) =>
            tx.query(`SELECT metadata FROM storage.objects WHERE bucket_id = $1 AND name = $2`, [bucket, name]))).rows;
          if (!rows.length) return notFound();
          return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/plain' }, body: rows[0].metadata?.test_content ?? `SCHOLAR TEST FILE ${name}` });
        }
        return json(400, { message: `unsupported storage endpoint ${rest}` });
      }

      // ---------- REST ----------
      const path = url.pathname.replace(/^\/rest\/v1\//, '');

      if (req.method() === 'POST' && path.startsWith('rpc/')) {
        const fn = path.slice(4);
        const body = req.postDataJSON() ?? {};
        const keys = Object.keys(body);
        const values = keys.map((k) => (body[k] !== null && typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k]));
        const sql = `SELECT to_json(public.${ident(fn)}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(', ')})) AS r`;
        const res = await asCaller(claims, (tx) => tx.query(sql, values));
        return json(200, res.rows[0].r);
      }

      const table = ident(path);
      if (req.method() === 'GET') {
        const params = [];
        const select = url.searchParams.get('select') || '*';
        const cols = /^[a-z_,]+$/.test(select) ? select.split(',').map(ident).join(',') : '*';
        let order = '';
        const orderParam = url.searchParams.get('order');
        if (orderParam) {
          order = ' ORDER BY ' + orderParam.split(',').map((part) => {
            const [c, dir, nulls] = part.split('.');
            return `${ident(c)} ${dir === 'desc' ? 'DESC' : 'ASC'}${nulls === 'nullslast' ? ' NULLS LAST' : nulls === 'nullsfirst' ? ' NULLS FIRST' : ''}`;
          }).join(', ');
        }
        const limit = url.searchParams.get('limit') ? ` LIMIT ${parseInt(url.searchParams.get('limit'), 10)}` : '';
        const where = whereClause(params, url.searchParams, ['select', 'order', 'limit']);
        const sql = `SELECT coalesce(json_agg(t), '[]'::json) AS r FROM (SELECT ${cols} FROM public.${table}${where}${order}${limit}) t`;
        const rows = (await asCaller(claims, (tx) => tx.query(sql, params))).rows[0].r;
        if ((req.headers()['accept'] || '').includes('vnd.pgrst.object')) {
          if (rows.length !== 1) return json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `Results contain ${rows.length} rows`, hint: null });
          return json(200, rows[0]);
        }
        return json(200, rows);
      }

      if (req.method() === 'PATCH') {
        const body = req.postDataJSON() ?? {};
        const keys = Object.keys(body);
        const params = keys.map((k) => body[k]);
        const set = keys.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ');
        const where = whereClause(params, url.searchParams, ['select']);
        await asCaller(claims, (tx) => tx.query(`UPDATE public.${table} SET ${set}${where}`, params));
        return route.fulfill({ status: 204, headers: cors });
      }

      if (req.method() === 'POST') {
        const body = req.postDataJSON();
        const rows = Array.isArray(body) ? body : [body];
        await asCaller(claims, async (tx) => {
          for (const row of rows) {
            const keys = Object.keys(row);
            await tx.query(
              `INSERT INTO public.${table} (${keys.map(ident).join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')})`,
              keys.map((k) => (row[k] !== null && typeof row[k] === 'object' && !Array.isArray(row[k]) ? JSON.stringify(row[k]) : row[k])),
            );
          }
        });
        return route.fulfill({ status: 201, headers: cors, body: '' });
      }

      if (req.method() === 'DELETE') {
        const params = [];
        const where = whereClause(params, url.searchParams, []);
        await asCaller(claims, (tx) => tx.query(`DELETE FROM public.${table}${where}`, params));
        return route.fulfill({ status: 204, headers: cors });
      }
      return json(405, { message: 'unsupported method' });
    } catch (e) {
      const status = e.code === '42501' ? (claims ? 403 : 401) : 400;
      return json(status, { code: e.code || 'XX000', message: e.message, details: null, hint: null });
    }
  }

  return { handle, log, refreshTokens };
}
