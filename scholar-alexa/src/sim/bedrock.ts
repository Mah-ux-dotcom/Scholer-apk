/** Amazon Bedrock (Converse API with tool use) as the simulated Alexa+ brain. */
import { BedrockRuntimeClient, ConverseCommand, type ConverseCommandInput } from '@aws-sdk/client-bedrock-runtime';
import type { ChatModel, Message } from './agent.js';

export interface BedrockOptions {
  modelId: string;
  region: string;
  /** Injected for tests. */
  client?: { send(cmd: ConverseCommand): Promise<unknown> };
}

export function createBedrockModel(opts: BedrockOptions): ChatModel {
  const client = opts.client ?? new BedrockRuntimeClient({ region: opts.region });
  return {
    async converse({ system, messages, tools }) {
      const input: ConverseCommandInput = {
        modelId: opts.modelId,
        system: [{ text: system }],
        messages: messages as ConverseCommandInput['messages'],
        inferenceConfig: { maxTokens: 400, temperature: 0.3 },
        ...(tools.length
          ? { toolConfig: { tools: tools.map((t) => ({ toolSpec: t })) as NonNullable<ConverseCommandInput['toolConfig']>['tools'] } }
          : {}),
      };
      const out = (await client.send(new ConverseCommand(input))) as {
        stopReason?: string;
        output?: { message?: Message };
      };
      const message = out.output?.message ?? { role: 'assistant', content: [{ text: '' }] };
      return { stopReason: out.stopReason ?? 'end_turn', message };
    },
  };
}
