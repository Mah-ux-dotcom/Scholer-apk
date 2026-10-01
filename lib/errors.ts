/**
 * Student-facing error text (pure, platform-free).
 *
 * SCHOLAR's server functions raise deliberate, readable messages ("You do not
 * have access to this resource"). Anything else that reaches the client —
 * Postgres/PostgREST internals, stack traces, network library errors — is
 * mapped to a plain explanation so no SQL, table names or internals are shown.
 */

export const GENERIC_ERROR = 'Something went wrong. Please try again.';
export const NETWORK_ERROR = 'Network problem — check your connection and try again.';
export const SESSION_ERROR = 'Your session has expired. Please sign in again.';
export const SETUP_ERROR =
  'SCHOLAR’s database is not fully set up: a required server function or table is missing. ' +
  'Apply every migration in supabase/migrations to this Supabase project (see README → Database).';

// The connected Supabase project is missing SCHOLAR migrations (PostgREST
// "Could not find the function/table … in the schema cache", Postgres 42883/42P01/42703).
const MISSING_SCHEMA =
  /pgrst20[2-5]|could not find the (function|table|relation)|function [\w.]+\(.*\) does not exist|relation "[\w.]+" does not exist|column "[\w.]+" does not exist|^4288[3]$|^42p01$|^42703$/i;
const NETWORK = /failed to fetch|network request failed|networkerror|load failed|fetch failed|econn|etimedout|timed? ?out|offline/i;
const SESSION = /jwt expired|invalid jwt|jwt malformed|pgrst30[0-3]|refresh token|auth session missing/i;
const INTERNAL =
  /permission denied|violates|relation "|column "|syntax error|does not exist|duplicate key|null value in column|invalid input (syntax|value)|pgrst|schema cache|sqlstate|pg_|\bplpgsql\b|stack|\bat [\w$.<>]+ \(|undefined is not|cannot read propert|typeerror|referenceerror|unexpected token|supabase|service_role|<html/i;

function errorCode(e: unknown): string {
  if (e && typeof e === 'object' && 'code' in e) {
    const c = (e as { code: unknown }).code;
    if (typeof c === 'string') return c;
  }
  return '';
}

/** True when the error means the database schema is missing SCHOLAR migrations. */
export function isMissingSchema(e: unknown): boolean {
  return MISSING_SCHEMA.test(errorCode(e)) || MISSING_SCHEMA.test(rawMessage(e));
}

function rawMessage(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && 'message' in e) {
    const m = (e as { message: unknown }).message;
    if (typeof m === 'string') return m;
  }
  return '';
}

/** A safe, understandable message for any error. */
export function userMessage(e: unknown, fallback: string = GENERIC_ERROR): string {
  if (isMissingSchema(e)) return SETUP_ERROR;
  const msg = rawMessage(e).trim();
  if (!msg) return fallback;
  if (msg.includes(SETUP_ERROR)) return msg; // already explained (e.g. wrapped by DataError)
  if (NETWORK.test(msg)) return NETWORK_ERROR;
  if (SESSION.test(msg)) return SESSION_ERROR;
  if (INTERNAL.test(msg) || msg.length > 300) return fallback;
  return msg;
}

/** "Could not load X: <reason>" when the reason is safe to show, else "Could not load X. Please try again." */
export function actionMessage(action: string, e: unknown): string {
  const safe = userMessage(e, '');
  return safe ? `${action}: ${safe}` : `${action}. Please try again.`;
}
