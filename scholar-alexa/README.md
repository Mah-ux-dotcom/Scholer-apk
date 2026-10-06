# Scholar for Alexa+

Voice access to a student's **Scholar** study record through **Alexa+**, built as a
**Model Context Protocol (MCP) server** (spec **2025-11-25**, **Streamable HTTP**),
plus a **simulated Alexa+ web experience** whose agent runs on **Amazon Bedrock**.

> "Alexa, ask Scholar what my score is." · "How am I ranked?" ·
> "What should I study next?" · "Quiz me on physics." → "B."

Scholar is a study app where the Scholar Score comes only from completed study
sessions and server-graded assessments; it can't be bought or faked. This
project brings that record to the student's voice assistant without weakening
any of those guarantees.

## What it does

| MCP tool | What the student hears |
|---|---|
| `get_my_progress` | Scholar Score (0–100) with focus/30 and mastery/70, streak, sessions, study minutes |
| `get_my_ranking` | Global and national rank, and their current season status (honest "forming" when the field is small) |
| `suggest_next_study` | Their weakest recently assessed topic, plus a streak nudge |
| `list_practice_topics` | Subjects and topics available for voice practice |
| `start_practice_question` | One multiple-choice question, options read as A, B, C, D |
| `answer_practice_question` | "Correct!" or "Not quite — review *topic*", plus today's tally |

Practice is **learning only**. It never changes the Scholar Score, mastery,
streak, rank or achievements. Answers are graded on Scholar's server, and the
answer key is never sent, so practice can't be used to harvest the answers to
graded Prove It assessments. Limits: 20 questions per day, no repeats within
7 days, one answer per question, and answers within 30 minutes.

## Architecture

```
 Browser (simulated Alexa+ UI)                      Alexa+ / any MCP client
  • Web Speech API: speech-to-text + text-to-speech    (Streamable HTTP + Bearer)
  • Scholar sign-in                                            │
        │ POST /api/chat (Bearer = Scholar token)              │
        ▼                                                      │
 Sim server (src/sim)                                          │
  • Agent tool loop ── Amazon Bedrock Converse API (tool use)   │
  • MCP client ───────────────────────────────┐                │
                                              ▼                ▼
                         Scholar MCP server (src/mcp)  POST /mcp
                          • MCP 2025-11-25, stateless Streamable HTTP, JSON responses
                          • Bearer token checked with Scholar Auth on every request
                          • Protected-resource metadata (RFC 9728), Origin checks, rate limit
                                              │ the student's own token (RLS applies)
                                              ▼
                         Scholar backend (Supabase Postgres + Auth)
                          • RLS-protected tables, SECURITY DEFINER functions
                          • voice practice: get_practice_topics / get_practice_question /
                            check_practice_answer (server-graded, rate-limited)
```

- **Identity:** the MCP server never holds a service-role key. It calls Scholar
  *as the student*, using the student's own short-lived access token, so every
  database rule that protects the Scholar app also protects voice access.
- **Stateless:** each request gets a fresh MCP server and transport, so it scales
  horizontally and runs on containers or serverless.
- **Simulator:** the browser never sees AWS credentials (Bedrock is called from
  the sim server), and the MCP server never sees a password.

## Run it locally

Requirements:
- Node 20 or later.
- A Scholar Supabase project with Scholar's migrations applied. Voice practice
  needs `supabase/migrations/20261006120000_voice_practice.sql` from the
  Scholar repository.
- For the simulator: AWS credentials with access to a Bedrock model.

```bash
cp .env.example .env    # fill in the values
npm ci
npm run build
set -a; . ./.env; set +a
npm run start:mcp       # MCP server   → http://localhost:8787/mcp
npm run start:sim       # simulator    → http://localhost:8788  (second terminal)
```

Open http://localhost:8788 in Chrome, sign in with a Scholar account, tap the
ring and speak, or type.

Connect any MCP client with `examples/mcp-client-config.json`: the URL plus the
student's `Authorization: Bearer <Scholar access token>`.

### Amazon Bedrock

The simulator's agent uses the Bedrock **Converse API with tool use**
(`src/sim/bedrock.ts`). Set `AWS_REGION` and `BEDROCK_MODEL_ID`; the default is
`us.amazon.nova-pro-v1:0`, Amazon Nova Pro via a US cross-region inference
profile. Confirm that the model is enabled under **Bedrock → Model access** in
your account and region; any Converse-compatible model with tool use works.

Least-privilege IAM for the simulator:

```json
{ "Effect": "Allow", "Action": ["bedrock:InvokeModel"], "Resource": "*" }
```

Scope `Resource` to your model or inference-profile ARNs.

### Deploy on AWS (App Runner)

1. `docker build -t scholar-alexa .` and push the image to Amazon ECR.
2. **MCP service:**
   - App Runner service from the image, default command, port 8787.
   - Environment variables: `SCHOLAR_SUPABASE_URL`, `SCHOLAR_SUPABASE_ANON_KEY`, and `MCP_PUBLIC_URL` set to the service URL.
3. **Simulator service:**
   - Same image, start command `node dist/sim/main.js`, port 8788.
   - Environment variables: the Supabase values, `SCHOLAR_MCP_URL` (the MCP service URL plus `/mcp`), `AWS_REGION` and `BEDROCK_MODEL_ID`.
   - An instance role with the Bedrock policy above.

## Tests

```bash
npm test     # unit tests: agent tool loop, Bedrock request shape, answer parsing
```

The Scholar repository also runs end-to-end tests (`npm run test:alexa` there):

- The MCP server over real HTTP with the official MCP client, against Scholar's real migrations:
  - auth: 401 with resource metadata, forged tokens, foreign origins;
  - protocol `2025-11-25`;
  - per-student data isolation;
  - server grading;
  - no Score change;
  - rate limiting.
- The simulator in Chromium: sign in, then the progress and practice flows.

## Security model

- Bearer tokens are validated with Scholar Auth on every request, and the `WWW-Authenticate` header points to `/.well-known/oauth-protected-resource`.
- Calls run as the student, so Scholar's row-level security applies, and there is no service-role key anywhere.
- Browser `Origin` values are checked against an allow-list (DNS-rebinding protection), with a per-student rate limit.
- Request bodies are capped in size.
- Tool errors never expose SQL or internals.
- No tool writes academic data; practice is graded, rate-limited and never reveals the answer key.

## Roadmap

- **Alexa+ account linking:** full OAuth 2.1 authorization-server metadata for Alexa+ account linking. The resource-server side (RFC 9728 metadata, Bearer validation) is implemented; the authorization server is Scholar's Supabase Auth.
- **Voice study sessions:** voice-started focus sessions that record to Scholar through its existing server-verified study flow.

## License

MIT. See `LICENSE`.
