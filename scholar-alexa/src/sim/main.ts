/** Starts the simulated Alexa+ web app: `npm run build && npm run start:sim`. */
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSimHandler } from './server.js';
import { createBedrockModel } from './bedrock.js';
import { requiredEnv } from '../env.js';

const port = Number(process.env.SIM_PORT ?? 8788);
const here = path.dirname(fileURLToPath(import.meta.url));
const handler = createSimHandler({
  scholar: {
    supabaseUrl: requiredEnv('SCHOLAR_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_URL'),
    supabaseAnonKey: requiredEnv('SCHOLAR_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_SUPABASE_ANON_KEY'),
  },
  mcpUrl: process.env.SCHOLAR_MCP_URL ?? 'http://localhost:8787/mcp',
  model: createBedrockModel({
    modelId: process.env.BEDROCK_MODEL_ID ?? 'us.amazon.nova-pro-v1:0',
    region: process.env.AWS_REGION ?? 'us-east-1',
  }),
  publicDir: path.resolve(here, '../../public'),
});

http
  .createServer((req, res) => {
    handler(req, res).catch((e) => {
      console.error('[scholar-alexa-sim] request failed', e);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'internal_error' }));
    });
  })
  .listen(port, () => console.log(`Simulated Alexa+ for Scholar on http://localhost:${port}`));
