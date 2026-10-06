// Unit tests for the simulated-Alexa+ agent loop and the Bedrock adapter.
// The "model" and "MCP client" here are TEST-ONLY scripted stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTurn, sanitizeHistory, SYSTEM_PROMPT } from '../dist/sim/agent.js';
import { createBedrockModel } from '../dist/sim/bedrock.js';

function fakeMcp(results) {
  const calls = [];
  return {
    calls,
    listTools: async () => ({ tools: [{ name: 'get_my_progress', description: 'progress', inputSchema: { type: 'object', properties: {} } }] }),
    callTool: async ({ name, arguments: args }) => {
      calls.push([name, args]);
      return results[name];
    },
  };
}

test('tool-use loop: model calls a Scholar tool, sees its result, then answers', async () => {
  const mcp = fakeMcp({ get_my_progress: { content: [{ type: 'text', text: 'Score 42.0' }], structuredContent: { scholarScore: 42 } } });
  const seen = [];
  const model = {
    async converse({ system, messages, tools }) {
      seen.push({ system, n: messages.length, tools });
      const last = messages.at(-1).content[0];
      if ('text' in last) {
        return { stopReason: 'tool_use', message: { role: 'assistant', content: [{ toolUse: { toolUseId: 't1', name: 'get_my_progress', input: {} } }] } };
      }
      assert.match(last.toolResult.content[0].text, /^Score 42\.0\nDATA: \{"scholarScore":42\}$/);
      return { stopReason: 'end_turn', message: { role: 'assistant', content: [{ text: 'Your Scholar Score is 42.' }] } };
    },
  };
  const out = await runTurn(model, mcp, [], "What's my score?");
  assert.equal(out.reply, 'Your Scholar Score is 42.');
  assert.deepEqual(out.toolsUsed, ['get_my_progress']);
  assert.deepEqual(mcp.calls, [['get_my_progress', {}]]);
  assert.equal(out.history.length, 4);
  assert.equal(seen[0].system, SYSTEM_PROMPT);
  assert.deepEqual(seen[0].tools[0], { name: 'get_my_progress', description: 'progress', inputSchema: { json: { type: 'object', properties: {} } } });
});

test('tool errors are reported to the model, and runaway tool loops stop', async () => {
  const mcp = fakeMcp({ get_my_progress: { content: [{ type: 'text', text: 'denied' }], isError: true } });
  let rounds = 0;
  const model = {
    async converse() {
      rounds++;
      return { stopReason: 'tool_use', message: { role: 'assistant', content: [{ toolUse: { toolUseId: `t${rounds}`, name: 'get_my_progress', input: {} } }] } };
    },
  };
  const out = await runTurn(model, mcp, [], 'loop');
  assert.match(out.reply, /too many steps/);
  assert.equal(rounds, 6);
  const results = out.history.filter((m) => m.role === 'user' && m.content[0].toolResult);
  assert.equal(results[0].content[0].toolResult.status, 'error');
});

test('history from the browser is sanitised', () => {
  const clean = sanitizeHistory([
    { role: 'assistant', content: [{ text: 'leading assistant turn is dropped' }] },
    { role: 'user', content: [{ text: 'hi' }, { evil: true }, 'x'] },
    { role: 'system', content: [{ text: 'not allowed' }] },
    { role: 'assistant', content: [{ text: 'y'.repeat(5000) }] },
  ]);
  assert.deepEqual(clean, [{ role: 'user', content: [{ text: 'hi' }] }]);
  assert.deepEqual(sanitizeHistory('nope'), []);
});

test('Bedrock adapter sends a Converse request with the tools and returns the message', async () => {
  let sent;
  const model = createBedrockModel({
    modelId: 'us.amazon.nova-pro-v1:0',
    region: 'us-east-1',
    client: { send: async (cmd) => { sent = cmd.input; return { stopReason: 'end_turn', output: { message: { role: 'assistant', content: [{ text: 'ok' }] } } }; } },
  });
  const out = await model.converse({
    system: 'sys',
    messages: [{ role: 'user', content: [{ text: 'hello' }] }],
    tools: [{ name: 'get_my_progress', description: 'd', inputSchema: { json: { type: 'object' } } }],
  });
  assert.equal(out.message.content[0].text, 'ok');
  assert.equal(sent.modelId, 'us.amazon.nova-pro-v1:0');
  assert.deepEqual(sent.system, [{ text: 'sys' }]);
  assert.deepEqual(sent.toolConfig.tools, [{ toolSpec: { name: 'get_my_progress', description: 'd', inputSchema: { json: { type: 'object' } } } }]);
  assert.equal(sent.inferenceConfig.maxTokens, 400);
});
