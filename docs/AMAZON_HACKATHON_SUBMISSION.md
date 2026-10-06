# Build, Ship, Shape: Amazon Developer Hackathon — Scholar for Alexa+

Deadline: **Oct 23, 2026, 7:00pm GMT**. Everything below is drafted from what is
actually built; edit the wording to your own voice before submitting.

## Entry

- **Primary track:** Alexa+, entered through the *simulated Alexa+ experience in a web app* path
  - Also includes an MCP server (spec 2025-11-25, Streamable HTTP).
  - No Echo device is used.
- **Mini challenges:** AWS Builder (Amazon Bedrock) and Open Source
  - A project can win at most one track prize and one mini-challenge prize.

## Project description (paste into Devpost)

**Scholar for Alexa+** lets students check and build their study habits by voice.
Scholar is a study app where your Scholar Score (0–100) comes only from completed
focus sessions and server-graded "Prove It" assessments, so it can't be bought or faked.
With Scholar for Alexa+ a student can ask:
- "What's my Scholar Score?"
- "How am I ranked?"
- "What should I study next?"

They can also say "Quiz me on physics" and answer by voice.

**How it works.** We built a Scholar **MCP server** (MCP spec 2025-11-25, Streamable
HTTP), the open standard Alexa+ integrations use.
- **Six tools:** progress, ranking, next-study suggestion, practice topics, practice question, and answer checking.
- **Access:** it calls Scholar as the signed-in student using their own short-lived token, so Scholar's row-level security applies and there is no admin key.
- **Voice practice:** graded on Scholar's server. The answer key is never revealed, it is rate-limited, and it never changes the Scholar Score, so voice practice stays fair to graded assessments.

Since Alexa+ developer access requires the preview, we built the **simulated Alexa+
experience**: a web app with speech-to-text and text-to-speech, whose agent runs on
**Amazon Bedrock** (Converse API with tool use) and calls the Scholar MCP server for
every answer.

**Who it's for.** Students who already study with Scholar and want quick, hands-free
check-ins and practice: while commuting, doing chores, or winding down. It's also for
schools that want a fair, verifiable study record students can reach by voice.

## What was built during the hackathon window (Scholar existed before)

Scholar (the mobile app and its Supabase backend) existed before the hackathon. Built
during the submission window:
1. `scholar-alexa/src/mcp`: the Scholar MCP server.
   - Six tools over Streamable HTTP, stateless and JSON responses.
   - Bearer validation with RFC 9728 protected-resource metadata, Origin checks and rate limiting.
2. `scholar-alexa/src/sim` and `scholar-alexa/public`: the simulated Alexa+ web experience.
   - Voice UI plus a Bedrock Converse tool-use agent that acts as an MCP client.
3. `supabase/migrations/20261006120000_voice_practice.sql`: server-graded voice practice.
   - New, rate-limited, never reveals answers, no effect on scores.
4. Tests:
   - `tests/db/practice.test.mjs`
   - `tests/integration/scholar-alexa-mcp.test.mjs`
   - `tests/integration/scholar-alexa-sim.test.mjs` (Chromium)
   - `scholar-alexa/test/*`
5. Docs, Dockerfile and AWS App Runner deployment guide.

## AWS Builder (required field)

- **Amazon Bedrock Runtime, Converse API with tool use.**
  - The simulated Alexa+ agent's reasoning and tool selection, in `scholar-alexa/src/sim/bedrock.ts` and `agent.ts`.
  - Default model: Amazon Nova Pro (`us.amazon.nova-pro-v1:0`).
- **IAM:** a least-privilege `bedrock:InvokeModel` policy for the simulator's role.
- **Optional hosting:** AWS App Runner, documented in `scholar-alexa/README.md`, using one container image for both services.

## Open Source (required fields)

- Contribution / repo URL: `https://github.com/Mah-ux-dotcom/scholar-alexa` (create it; see checklist)
- GitHub username: `Mah-ux-dotcom`
- What / how / why:
  - **What:** an MIT-licensed MCP server that exposes a student's study record and server-graded voice practice to Alexa+ and other MCP clients, plus a simulated Alexa+ voice client on Amazon Bedrock.
  - **How:** stateless Streamable HTTP (MCP 2025-11-25), with every call made as the student under row-level security, and a Bedrock Converse tool loop.
  - **Why:** a reusable reference for securely connecting a user's own data to Alexa+ without admin keys, with integrity rules (practice can't leak answers or affect scores) built in.

## Demo video (under 3 minutes; public on YouTube or Vimeo; English; no third-party music)

1. **0:00–0:20 — Problem.**
   - Visual: Scholar app Home showing a real Scholar Score and streak.
   - Narration: "Students study best with quick check-ins, but opening an app breaks focus."
2. **0:20–1:30 — Live demo (simulated Alexa+).** Sign in, tap the ring and say:
   1. "What's my Scholar Score?" → spoken answer, with the "Used Scholar: get_my_progress" chip.
   2. "How am I ranked?" → rank and season status.
   3. "What should I study next?" → weakest topic.
   4. "Quiz me on physics." → question read aloud → "B" → "Correct!"
3. **1:30–2:15 — How it's built.**
   - The architecture diagram from the README.
   - The MCP server tools list (MCP 2025-11-25, Streamable HTTP).
   - Bedrock Converse tool use.
   - Bearer token tied to the student, with row-level security.
4. **2:15–2:45 — Integrity.**
   - Show the Scholar app score unchanged after practice.
   - Say: "Answers are graded on Scholar's server and never revealed."
5. **2:45–3:00 — Impact and next step:** Alexa+ account linking with real Echo devices.

## Product feedback (required — fill in from your own experience)

For each tool you used:
- what you used it for;
- what worked;
- what needs work;
- how onboarding felt;
- whether you'd build with it again.

Cover at least:
- **MCP (TypeScript SDK 1.32, spec 2025-11-25):** used for the Scholar MCP server and the simulator's client.
- **Amazon Bedrock (Converse API, tool use):** used for the simulated Alexa+ agent.
- **Alexa+ developer docs / MCP guidance:** used to design the tools and the simulated path.

## Friction log (optional, up to +10%)

Record real friction as it happens. For each entry note:
- the task you attempted;
- the steps you took;
- what you expected versus what happened;
- severity;
- any workaround;
- a suggestion.

Candidates to check when you set up AWS:
- enabling Bedrock model access;
- finding the right inference-profile model ID for your region;
- IAM setup for `bedrock:InvokeModel`.

## Submission checklist

- [ ] **Scholar Supabase project:** apply the migrations, including `20261006120000_voice_practice.sql` (`npm run db:bundle`, then paste into the SQL Editor).
- [ ] **AWS account:** enable a Bedrock model (e.g. Amazon Nova Pro) in `us-east-1`. Set `AWS_REGION` and `BEDROCK_MODEL_ID`, and set credentials (`aws configure`).
- [ ] **Local run:** run both services (`scholar-alexa/README.md`) and test the demo lines in Chrome.
- [ ] **Open Source repo:** create the public repo `scholar-alexa`.
  - Push it with `git subtree split --prefix=scholar-alexa -b scholar-alexa-oss`, then `git push https://github.com/Mah-ux-dotcom/scholar-alexa.git scholar-alexa-oss:main`.
  - The MIT `LICENSE` is included.
- [ ] **Main submission repo:** `Scholer-apk` stays private. On the day you submit, add these collaborators (invites expire after 7 days): `testing@devpost.com`, `chris-trag`, `knmeiss`, `giolaq`, `anishamalde`, `mosesroth`, `emersonsklar`.
- [ ] **Demo video:** record it (under 3 minutes) and upload it publicly to YouTube.
- [ ] **Write-ups:** fill in the product feedback, optionally the friction log, and the Devpost fields above.
