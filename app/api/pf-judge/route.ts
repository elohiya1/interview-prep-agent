import { NextResponse } from 'next/server';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';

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

export interface SpeakerPoints {
  points: number; // 20–30
  feedback: string;
}

export interface PFJudgeResult {
  winner: 'pro' | 'con';
  rfd: string; // reason for decision, 2-3 sentences
  pro1: SpeakerPoints;
  pro2: SpeakerPoints;
  con1: SpeakerPoints;
  con2: SpeakerPoints;
  votingIssues: string; // 1-2 sentences on key issues
}

export async function POST(req: Request) {
  const { topic, transcript } = (await req.json()) as {
    topic: string;
    transcript: string;
  };

  const prompt =
    `You are an experienced Public Forum debate judge. Read this full round transcript and render a decision.\n\n` +
    `Resolution: "${topic}"\n\n` +
    `${transcript}\n\n` +
    `Evaluate the round and respond with ONLY valid JSON, no markdown:\n` +
    `{\n` +
    `  "winner": "pro" or "con",\n` +
    `  "rfd": "2-3 sentence reason for decision focusing on key voting issues",\n` +
    `  "votingIssues": "1-2 sentences identifying the 1-2 issues that decided the round",\n` +
    `  "pro1": { "points": 20-30, "feedback": "1 sentence on their performance" },\n` +
    `  "pro2": { "points": 20-30, "feedback": "1 sentence on their performance" },\n` +
    `  "con1": { "points": 20-30, "feedback": "1 sentence on their performance" },\n` +
    `  "con2": { "points": 20-30, "feedback": "1 sentence on their performance" }\n` +
    `}\n\n` +
    `Speaker points guide: 27-28 = excellent, 25-26 = good, 23-24 = average, below 23 = below average. ` +
    `For speeches that were AI-generated or missing, award 25 as a neutral baseline.`;

  const client  = makeClient();
  const command = new InvokeModelCommand({
    modelId:     MODEL_ID,
    contentType: 'application/json',
    accept:      'application/json',
    body: JSON.stringify({
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: 800,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  try {
    const res  = await client.send(command);
    const body = JSON.parse(new TextDecoder().decode(res.body)) as { content: { text: string }[] };
    const result = JSON.parse(body.content[0].text) as PFJudgeResult;
    return NextResponse.json(result);
  } catch (err) {
    console.error('PF judge error:', err);
    return NextResponse.json({ error: 'Failed to generate judge decision.' }, { status: 500 });
  }
}
