import { BedrockRuntimeClient, InvokeModelWithResponseStreamCommand } from '@aws-sdk/client-bedrock-runtime';

const MODEL_ID = process.env.BEDROCK_MODEL_ID ?? 'us.anthropic.claude-sonnet-4-20250514-v1:0';

function makeClient() {
  return new BedrockRuntimeClient({
    region: process.env.AWS_REGION ?? 'us-east-1',
    credentials: {
      accessKeyId:     process.env.AWS_ACCESS_KEY_ID!,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    },
  });
}

const SPEECH_PROMPTS: Record<string, (topic: string, priorContext: string) => string> = {
  'pro-constructive': (topic, _) =>
    `You are the Pro 1st speaker in a Public Forum debate. The resolution is: "${topic}".\n` +
    `Deliver a 4-minute constructive speech arguing FOR the resolution.\n` +
    `Structure: brief intro, 2 strong contentions with warrants and impacts. Be specific and evidence-driven.\n` +
    `Speak naturally as if presenting verbally. No bullet points. ~450 words.`,

  'con-constructive': (topic, _) =>
    `You are the Con 1st speaker in a Public Forum debate. The resolution is: "${topic}".\n` +
    `Deliver a 4-minute constructive speech arguing AGAINST the resolution.\n` +
    `Structure: brief intro, 2 strong contentions with warrants and impacts. Be specific and evidence-driven.\n` +
    `Speak naturally as if presenting verbally. No bullet points. ~450 words.`,

  'pro-rebuttal': (topic, prior) =>
    `You are the Pro 2nd speaker in a Public Forum debate. The resolution is: "${topic}".\n` +
    `Prior speeches:\n${prior}\n\n` +
    `Deliver a 4-minute rebuttal speech. Attack the Con's contentions directly with specific responses.\n` +
    `Then briefly rebuild the Pro case. Speak naturally, no bullet points. ~450 words.`,

  'con-rebuttal': (topic, prior) =>
    `You are the Con 2nd speaker in a Public Forum debate. The resolution is: "${topic}".\n` +
    `Prior speeches:\n${prior}\n\n` +
    `Deliver a 4-minute rebuttal speech. Attack the Pro's contentions directly with specific responses.\n` +
    `Then briefly rebuild the Con case. Speak naturally, no bullet points. ~450 words.`,

  'pro-summary': (topic, prior) =>
    `You are the Pro 1st speaker in a Public Forum debate. The resolution is: "${topic}".\n` +
    `Prior speeches:\n${prior}\n\n` +
    `Deliver a 3-minute summary speech. Crystallize the 1-2 most important voting issues for the judge.\n` +
    `Extend your best arguments, collapse onto key issues, and explain why Pro wins. ~300 words.`,

  'con-summary': (topic, prior) =>
    `You are the Con 1st speaker in a Public Forum debate. The resolution is: "${topic}".\n` +
    `Prior speeches:\n${prior}\n\n` +
    `Deliver a 3-minute summary speech. Crystallize the 1-2 most important voting issues for the judge.\n` +
    `Extend your best arguments, collapse onto key issues, and explain why Con wins. ~300 words.`,

  'pro-final-focus': (topic, prior) =>
    `You are the Pro 2nd speaker in a Public Forum debate. The resolution is: "${topic}".\n` +
    `Prior speeches:\n${prior}\n\n` +
    `Deliver a 2-minute final focus speech. This is the last word — be concise and impactful.\n` +
    `Tell the judge exactly why Pro wins the round in 2-3 key reasons. ~200 words.`,

  'con-final-focus': (topic, prior) =>
    `You are the Con 2nd speaker in a Public Forum debate. The resolution is: "${topic}".\n` +
    `Prior speeches:\n${prior}\n\n` +
    `Deliver a 2-minute final focus speech. This is the last word — be concise and impactful.\n` +
    `Tell the judge exactly why Con wins the round in 2-3 key reasons. ~200 words.`,
};

export async function POST(req: Request) {
  const { speechId, topic, priorContext } = (await req.json()) as {
    speechId: string;
    topic: string;
    priorContext: string;
  };

  const promptFn = SPEECH_PROMPTS[speechId];
  if (!promptFn) {
    return new Response('Unknown speechId', { status: 400 });
  }

  const client  = makeClient();
  const command = new InvokeModelWithResponseStreamCommand({
    modelId:     MODEL_ID,
    contentType: 'application/json',
    accept:      'application/json',
    body: JSON.stringify({
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: 700,
      messages: [{ role: 'user', content: promptFn(topic, priorContext) }],
    }),
  });

  const bedrockRes = await client.send(command);

  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const event of bedrockRes.body!) {
          if (event.chunk?.bytes) {
            const parsed = JSON.parse(new TextDecoder().decode(event.chunk.bytes)) as {
              type: string;
              delta?: { type: string; text?: string };
            };
            if (parsed.type === 'content_block_delta' && parsed.delta?.type === 'text_delta' && parsed.delta.text) {
              controller.enqueue(new TextEncoder().encode(parsed.delta.text));
            }
          }
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
