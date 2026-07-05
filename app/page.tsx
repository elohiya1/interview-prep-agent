'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PFJudgeResult } from './api/pf-judge/route';

// ---------------------------------------------------------------------------
// Topics
// ---------------------------------------------------------------------------

const PF_TOPICS = [
  'The United States federal government should substantially increase its military presence in the Arctic.',
  'The North Atlantic Treaty Organization should substantially increase its defense commitments to the Baltic states.',
  'Increased United States federal regulation of cryptocurrency transactions and/or assets will produce more benefits than harms.',
  'The US Federal Government should legalize all illicit drugs.',
  'On balance, Turkey\'s membership is beneficial to NATO.',
  'The United States federal government should implement the Medicare-For-All Act of 2019.',
];

// ---------------------------------------------------------------------------
// PF Speech Sequence
// ---------------------------------------------------------------------------

type SpeechId =
  | 'pro-constructive'
  | 'con-constructive'
  | 'crossfire-1'
  | 'pro-rebuttal'
  | 'con-rebuttal'
  | 'crossfire-2'
  | 'pro-summary'
  | 'con-summary'
  | 'grand-crossfire'
  | 'pro-final-focus'
  | 'con-final-focus';

interface SpeechSlot {
  id: SpeechId;
  label: string;
  type: 'speech' | 'crossfire';
  side?: 'pro' | 'con';
  speaker?: 1 | 2;
  duration: number;
  crossfireSpeakers?: string;
}

const SEQUENCE: SpeechSlot[] = [
  { id: 'pro-constructive',  label: 'Pro Constructive',  type: 'speech',    side: 'pro', speaker: 1, duration: 240 },
  { id: 'con-constructive',  label: 'Con Constructive',  type: 'speech',    side: 'con', speaker: 1, duration: 240 },
  { id: 'crossfire-1',       label: '1st Crossfire',     type: 'crossfire', duration: 180, crossfireSpeakers: '1st speakers' },
  { id: 'pro-rebuttal',      label: 'Pro Rebuttal',      type: 'speech',    side: 'pro', speaker: 2, duration: 240 },
  { id: 'con-rebuttal',      label: 'Con Rebuttal',      type: 'speech',    side: 'con', speaker: 2, duration: 240 },
  { id: 'crossfire-2',       label: '2nd Crossfire',     type: 'crossfire', duration: 180, crossfireSpeakers: '2nd speakers' },
  { id: 'pro-summary',       label: 'Pro Summary',       type: 'speech',    side: 'pro', speaker: 1, duration: 180 },
  { id: 'con-summary',       label: 'Con Summary',       type: 'speech',    side: 'con', speaker: 1, duration: 180 },
  { id: 'grand-crossfire',   label: 'Grand Crossfire',   type: 'crossfire', duration: 180, crossfireSpeakers: 'all speakers' },
  { id: 'pro-final-focus',   label: 'Pro Final Focus',   type: 'speech',    side: 'pro', speaker: 2, duration: 120 },
  { id: 'con-final-focus',   label: 'Con Final Focus',   type: 'speech',    side: 'con', speaker: 2, duration: 120 },
];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Phase = 'setup' | 'debate' | 'judging' | 'results';
type SlotState = 'pending' | 'active' | 'done';
type TurnState = 'idle' | 'listening' | 'processing' | 'speaking' | 'ai-generating';

interface CompletedSpeech {
  slotId: SpeechId;
  label: string;
  text: string;
  byUser: boolean;
}

interface CrossfireMessage {
  role: 'user' | 'ai';
  text: string;
}

function formatTime(s: number) {
  const m = Math.floor(s / 60).toString().padStart(2, '0');
  return `${m}:${(s % 60).toString().padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// TTS
// ---------------------------------------------------------------------------

function speak(text: string, onDone: () => void): void {
  if (typeof window === 'undefined' || !window.speechSynthesis) { onDone(); return; }
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(text);
  utt.rate  = 1.05;
  const voices  = window.speechSynthesis.getVoices();
  const natural = voices.find(
    (v) => v.lang.startsWith('en') && (v.name.includes('Samantha') || v.name.includes('Karen') || v.name.includes('Google') || v.name.includes('Natural')),
  );
  if (natural) utt.voice = natural;
  utt.onend   = () => onDone();
  utt.onerror = () => onDone();
  window.speechSynthesis.speak(utt);
}

function stopSpeaking() {
  if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
}

// ---------------------------------------------------------------------------
// Bedrock streaming helper
// ---------------------------------------------------------------------------

async function streamAISpeech(
  speechId: string,
  topic: string,
  priorContext: string,
  onChunk: (t: string) => void,
): Promise<string> {
  const res = await fetch('/api/pf-speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ speechId, topic, priorContext }),
  });
  const reader  = res.body!.getReader();
  const decoder = new TextDecoder();
  let full = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    full += chunk;
    onChunk(full);
  }
  return full;
}

// ---------------------------------------------------------------------------
// Shared style tokens
// ---------------------------------------------------------------------------

const S = {
  red:   '#8B0000',
  redL:  '#A50000',
  gold:  '#B8860B',
  goldL: '#C9A227',
  ink:   '#1C1008',
  paper: '#F4EFE4',
  paperD:'#EDE6D6',
  muted: '#5C4A2A',
  rule:  '#2C1810',
} as const;

const btnPrimary: React.CSSProperties = {
  background: S.red,
  color: S.paper,
  border: `2px solid ${S.red}`,
  fontFamily: 'inherit',
  fontSize: '0.95rem',
  letterSpacing: '0.02em',
  padding: '0.75rem 2rem',
  cursor: 'pointer',
  fontWeight: 'bold',
};

const btnSecondary: React.CSSProperties = {
  background: 'transparent',
  color: S.ink,
  border: `1px solid ${S.ink}`,
  fontFamily: 'inherit',
  fontSize: '0.85rem',
  letterSpacing: '0.01em',
  padding: '0.5rem 1.25rem',
  cursor: 'pointer',
};

const sectionLabel: React.CSSProperties = {
  fontSize: '0.72rem',
  letterSpacing: '0.05em',
  color: S.gold,
  fontWeight: 'bold',
  marginBottom: '0.5rem',
};

// ---------------------------------------------------------------------------
// Setup screen
// ---------------------------------------------------------------------------

function SetupScreen({
  onStart,
}: {
  onStart: (opts: { topic: string; side: 'pro' | 'con'; speaker: 1 | 2 }) => void;
}) {
  const [topic,       setTopic]       = useState(PF_TOPICS[0]);
  const [customTopic, setCustomTopic] = useState('');
  const [side,        setSide]        = useState<'pro' | 'con'>('pro');
  const [speaker,     setSpeaker]     = useState<1 | 2>(1);

  const activeTopic = customTopic.trim() || topic;

  const yourSpeeches = SEQUENCE.filter(
    (s) => s.type === 'speech' && s.side === side && s.speaker === speaker,
  );

  return (
    <main style={{ minHeight: '100vh', fontFamily: 'inherit' }}>

      {/* Masthead */}
      <div style={{ borderBottom: `4px solid ${S.ink}`, background: `rgba(244,239,228,0.92)` }}>
        <div style={{ borderBottom: `1px solid ${S.gold}`, padding: '0.35rem 2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '0.6rem', letterSpacing: '0.01em', color: S.muted }}>Public Forum Debate Coach</span>
          <span style={{ fontSize: '0.6rem', letterSpacing: '0.01em', color: S.muted }}>AssemblyAI · Claude</span>
        </div>
        <div style={{ padding: '1rem 2rem 0.75rem', textAlign: 'center' }}>
          <h1 style={{ fontFamily: 'inherit', fontSize: '2.8rem', fontWeight: 'bold', letterSpacing: '-0.01em', margin: 0, lineHeight: 1.1, color: S.ink }}>
            The Docket
          </h1>
          <p style={{ fontSize: '0.75rem', letterSpacing: '0.01em', color: S.gold, margin: '0.3rem 0 0' }}>
            ✦ Select Your Resolution &amp; Position ✦
          </p>
        </div>
      </div>

      <div style={{ maxWidth: '860px', margin: '0 auto', padding: '2rem 1.5rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2.5rem', background: `rgba(244,239,228,0.88)` }}>

        {/* LEFT: Resolution */}
        <div style={{ gridColumn: '1 / -1' }}>
          <div style={sectionLabel}>I. Resolution</div>
          <div style={{ borderTop: `2px solid ${S.ink}`, borderBottom: `1px solid ${S.rule}` }}>
            {PF_TOPICS.map((t, i) => (
              <button
                key={t}
                onClick={() => { setTopic(t); setCustomTopic(''); }}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.75rem',
                  width: '100%',
                  background: topic === t && !customTopic ? S.paperD : 'transparent',
                  border: 'none',
                  borderBottom: i < PF_TOPICS.length - 1 ? `1px solid ${S.rule}40` : 'none',
                  padding: '0.65rem 0.75rem',
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontFamily: 'inherit',
                  color: S.ink,
                }}
              >
                <span style={{ color: topic === t && !customTopic ? S.red : S.gold, fontSize: '0.7rem', marginTop: '0.2rem', minWidth: '1rem' }}>
                  {topic === t && !customTopic ? '▶' : `${i + 1}.`}
                </span>
                <span style={{ fontSize: '0.9rem', lineHeight: 1.4 }}>{t}</span>
              </button>
            ))}
          </div>
          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder="Or enter a custom resolution…"
            style={{
              width: '100%',
              border: `1px solid ${S.rule}`,
              borderTop: 'none',
              background: customTopic ? S.paperD : 'transparent',
              fontFamily: 'inherit',
              fontSize: '0.9rem',
              padding: '0.6rem 0.75rem',
              color: S.ink,
              outline: 'none',
            }}
          />
        </div>

        {/* II. Side */}
        <div>
          <div style={sectionLabel}>II. Your Side</div>
          <div style={{ borderTop: `2px solid ${S.ink}` }}>
            {(['pro', 'con'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSide(s)}
                style={{
                  display: 'block',
                  width: '100%',
                  border: 'none',
                  borderBottom: `1px solid ${S.rule}40`,
                  background: side === s ? (s === 'pro' ? S.red : S.ink) : 'transparent',
                  color: side === s ? S.paper : S.ink,
                  fontFamily: 'inherit',
                  fontSize: '0.9rem',
                  fontWeight: side === s ? 'bold' : 'normal',
                  letterSpacing: '0.01em',
                  padding: '0.7rem 0.75rem',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                {s === 'pro' ? 'Pro — For the Resolution' : 'Con — Against the Resolution'}
              </button>
            ))}
          </div>
        </div>

        {/* III. Speaker */}
        <div>
          <div style={sectionLabel}>III. Speaker Position</div>
          <div style={{ borderTop: `2px solid ${S.ink}` }}>
            {([1, 2] as const).map((sp) => (
              <button
                key={sp}
                onClick={() => setSpeaker(sp)}
                style={{
                  display: 'block',
                  width: '100%',
                  border: 'none',
                  borderBottom: `1px solid ${S.rule}40`,
                  background: speaker === sp ? S.gold : 'transparent',
                  color: speaker === sp ? S.paper : S.ink,
                  fontFamily: 'inherit',
                  fontSize: '0.9rem',
                  fontWeight: speaker === sp ? 'bold' : 'normal',
                  padding: '0.7rem 0.75rem',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span style={{ letterSpacing: '0.05em' }}>{sp === 1 ? '1st Speaker' : '2nd Speaker'}</span>
                <span style={{ fontSize: '0.75rem', opacity: 0.8, marginLeft: '0.5rem', fontStyle: 'italic' }}>
                  {sp === 1 ? '(Constructive + Summary)' : '(Rebuttal + Final Focus)'}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* IV. Your speeches */}
        <div style={{ gridColumn: '1 / -1' }}>
          <div style={sectionLabel}>IV. Your Speeches This Round</div>
          <div style={{ border: `1px solid ${S.rule}`, borderLeft: `3px solid ${S.gold}`, padding: '0.75rem 1rem', background: S.paperD }}>
            {yourSpeeches.map((s) => (
              <div key={s.id} style={{ display: 'flex', gap: '1rem', fontSize: '0.9rem', marginBottom: '0.25rem', color: S.ink }}>
                <span style={{ color: S.red, minWidth: '1rem' }}>§</span>
                <span>{s.label}</span>
                <span style={{ color: S.muted, marginLeft: 'auto', fontVariantNumeric: 'tabular-nums' }}>{formatTime(s.duration)}</span>
              </div>
            ))}
            <p style={{ fontSize: '0.75rem', color: S.muted, marginTop: '0.5rem', fontStyle: 'italic', margin: '0.6rem 0 0' }}>
              All other speeches are generated and delivered by the opposing AI. Crossfire is live.
            </p>
          </div>
        </div>

        {/* Start */}
        <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'center', paddingTop: '0.5rem', borderTop: `1px solid ${S.rule}` }}>
          <button
            onClick={() => onStart({ topic: activeTopic, side, speaker })}
            style={{ ...btnPrimary, fontSize: '1rem', padding: '0.9rem 3rem', letterSpacing: '0.01em' }}
          >
            Commence Round
          </button>
        </div>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Docket sidebar
// ---------------------------------------------------------------------------

function Docket({
  currentIdx,
  completedSpeeches,
  userSide,
  userSpeaker,
}: {
  currentIdx: number;
  completedSpeeches: CompletedSpeech[];
  userSide: 'pro' | 'con';
  userSpeaker: 1 | 2;
}) {
  const doneIds = new Set(completedSpeeches.map((s) => s.slotId));
  return (
    <div style={{ fontFamily: 'inherit', overflowY: 'auto' }}>
      <div style={sectionLabel}>Docket</div>
      <div style={{ borderTop: `2px solid ${S.ink}` }}>
        {SEQUENCE.map((slot, i) => {
          const state: SlotState = doneIds.has(slot.id) ? 'done' : i === currentIdx ? 'active' : 'pending';
          const isUser     = slot.type === 'speech' && slot.side === userSide && slot.speaker === userSpeaker;
          const isCrossfire = slot.type === 'crossfire';
          return (
            <div
              key={slot.id}
              style={{
                borderBottom: `1px solid ${S.rule}30`,
                padding: '0.4rem 0.5rem',
                background: state === 'active' ? S.paperD : 'transparent',
                opacity: state === 'pending' ? 0.4 : 1,
                borderLeft: state === 'active' ? `3px solid ${S.red}` : '3px solid transparent',
              }}
            >
              <div style={{
                fontSize: '0.72rem',
                fontWeight: state === 'active' ? 'bold' : 'normal',
                color: isCrossfire ? S.gold : isUser ? S.red : S.ink,
                letterSpacing: '0.02em',
              }}>
                {state === 'done' ? '✓ ' : state === 'active' ? '▶ ' : `${i + 1}. `}
                {slot.label}
              </div>
              <div style={{ fontSize: '0.65rem', color: S.muted, marginTop: '0.1rem' }}>
                {formatTime(slot.duration)}{isUser ? ' · you' : ''}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Debate screen
// ---------------------------------------------------------------------------

function DebateScreen({
  topic,
  side,
  speaker,
  onFinish,
}: {
  topic: string;
  side: 'pro' | 'con';
  speaker: 1 | 2;
  onFinish: (speeches: CompletedSpeech[]) => void;
}) {
  const [currentIdx,        setCurrentIdx]        = useState(0);
  const [slotPhase,         setSlotPhase]         = useState<'intro' | 'running' | 'done'>('intro');
  const [turnState,         setTurnState]         = useState<TurnState>('idle');
  const [timeLeft,          setTimeLeft]          = useState(SEQUENCE[0].duration);
  const [completedSpeeches, setCompletedSpeeches] = useState<CompletedSpeech[]>([]);
  const [streamingText,     setStreamingText]     = useState('');
  const [partialSTT,        setPartialSTT]        = useState('');
  const [crossfireMsgs,     setCrossfireMsgs]     = useState<CrossfireMessage[]>([]);
  const [errorMsg,          setErrorMsg]          = useState('');
  const [userTranscript,    setUserTranscript]    = useState('');

  const timerRef         = useRef<ReturnType<typeof setInterval> | null>(null);
  const sttWsRef         = useRef<WebSocket | null>(null);
  const audioCtxRef      = useRef<AudioContext | null>(null);
  const streamRef        = useRef<MediaStream | null>(null);
  const sessionActiveRef = useRef(false);
  const suppressAudioRef = useRef(false);
  const completedRef     = useRef<CompletedSpeech[]>([]);
  const crossfireHistory = useRef<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const userSpeechBuffer = useRef('');
  const crossfireMsgsRef = useRef<CrossfireMessage[]>([]);

  const currentSlot = SEQUENCE[currentIdx];
  const isUserSlot  = currentSlot.type === 'speech' && currentSlot.side === side && currentSlot.speaker === speaker;
  const isAISlot    = currentSlot.type === 'speech' && !isUserSlot;
  const isCrossfire = currentSlot.type === 'crossfire';

  const buildPriorContext = useCallback(() => {
    return completedRef.current.map((s) => `[${s.label}]\n${s.text}`).join('\n\n---\n\n');
  }, []);

  const startTimer = useCallback((duration: number) => {
    setTimeLeft(duration);
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) { clearInterval(timerRef.current!); return 0; }
        return prev - 1;
      });
    }, 1000);
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  }, []);

  const startSTT = useCallback(async (onFinal: (text: string) => void, onPartial: (t: string) => void) => {
    const tokenRes = await fetch('/api/aai-token');
    if (!tokenRes.ok) throw new Error('Failed to get AssemblyAI token');
    const { token } = await tokenRes.json() as { token: string };

    const audioCtx = new AudioContext({ sampleRate: 16000 });
    audioCtxRef.current = audioCtx;
    await audioCtx.resume();
    await audioCtx.audioWorklet.addModule('/worklet.js');

    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    streamRef.current = stream;
    const source  = audioCtx.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(audioCtx, 'pcm-processor', { processorOptions: { targetSampleRate: 16000 } });
    source.connect(worklet);

    const ws = new WebSocket(
      `wss://streaming.assemblyai.com/v3/ws?sample_rate=16000&speech_model=u3-rt-pro&token=${token}`,
    );
    sttWsRef.current = ws;
    ws.onopen  = () => { sessionActiveRef.current = true; };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as { type: string; transcript?: string; end_of_turn?: boolean };
        if (msg.type === 'Turn') {
          if (msg.end_of_turn) { onPartial(''); if (msg.transcript?.trim()) onFinal(msg.transcript); }
          else onPartial(msg.transcript ?? '');
        }
      } catch { /* ignore */ }
    };
    ws.onerror = () => setErrorMsg('STT WebSocket error');
    ws.onclose = () => { sessionActiveRef.current = false; };
    worklet.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      if (!sessionActiveRef.current || suppressAudioRef.current) return;
      if (ws.readyState === WebSocket.OPEN) ws.send(e.data);
    };
  }, []);

  const stopSTT = useCallback(() => {
    sessionActiveRef.current = false;
    if (sttWsRef.current?.readyState === WebSocket.OPEN) {
      sttWsRef.current.send(JSON.stringify({ type: 'Terminate' }));
      sttWsRef.current.close();
    }
    sttWsRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
  }, []);

  const saveAndAdvance = useCallback((slotId: SpeechId, label: string, text: string, byUser: boolean) => {
    const entry: CompletedSpeech = { slotId, label, text, byUser };
    completedRef.current = [...completedRef.current, entry];
    setCompletedSpeeches([...completedRef.current]);
    setStreamingText('');
    setPartialSTT('');
    setUserTranscript('');
    userSpeechBuffer.current = '';
    crossfireHistory.current = [];
    crossfireMsgsRef.current = [];

    const next = currentIdx + 1;
    if (next >= SEQUENCE.length) { stopSTT(); onFinish(completedRef.current); }
    else { setCurrentIdx(next); setSlotPhase('intro'); setTurnState('idle'); setCrossfireMsgs([]); }
  }, [currentIdx, onFinish, stopSTT]);

  const runAISpeech = useCallback(async (slot: SpeechSlot) => {
    setTurnState('ai-generating');
    setStreamingText('');
    try {
      const fullText = await streamAISpeech(slot.id, topic, buildPriorContext(), (t) => setStreamingText(t));
      setStreamingText('');
      setTurnState('speaking');
      suppressAudioRef.current = true;
      speak(fullText, () => { suppressAudioRef.current = false; setTurnState('idle'); saveAndAdvance(slot.id, slot.label, fullText, false); });
    } catch (err) { setErrorMsg(String(err)); }
  }, [topic, buildPriorContext, saveAndAdvance]);

  const runUserSpeech = useCallback(async (slot: SpeechSlot) => {
    userSpeechBuffer.current = '';
    setUserTranscript('');
    setTurnState('listening');
    startTimer(slot.duration);
    await startSTT(
      (finalText) => {
        userSpeechBuffer.current = userSpeechBuffer.current ? userSpeechBuffer.current + ' ' + finalText : finalText;
        setUserTranscript(userSpeechBuffer.current);
        setPartialSTT('');
      },
      (partial) => setPartialSTT(partial),
    );
  }, [startTimer, startSTT]);

  const finishUserSpeech = useCallback(() => {
    stopTimer(); stopSTT(); setTurnState('idle');
    const text = userSpeechBuffer.current.trim() || '[No speech recorded]';
    saveAndAdvance(currentSlot.id, currentSlot.label, text, true);
  }, [stopTimer, stopSTT, currentSlot, saveAndAdvance]);

  const runCrossfireTurn = useCallback(async (userText: string) => {
    if (!userText.trim()) return;
    suppressAudioRef.current = true;
    const newMsg: CrossfireMessage = { role: 'user', text: userText };
    crossfireMsgsRef.current = [...crossfireMsgsRef.current, newMsg];
    setCrossfireMsgs([...crossfireMsgsRef.current]);
    crossfireHistory.current.push({ role: 'user', content: userText });
    setTurnState('processing');

    const crossfireSide = currentSlot.id === 'crossfire-1'
      ? (side === 'pro' ? 'con' : 'pro') + ' 1st speaker'
      : currentSlot.id === 'crossfire-2'
      ? (side === 'pro' ? 'con' : 'pro') + ' 2nd speaker'
      : 'the opposing team';

    const systemPrompt =
      `You are ${crossfireSide} in a Public Forum debate on: "${topic}".\n` +
      `Prior speeches:\n${buildPriorContext()}\n\n` +
      `Answer questions directly and ask follow-ups. Keep responses to 1-3 sentences.`;

    try {
      const res = await fetch('/api/debate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: crossfireHistory.current, system: systemPrompt }),
      });
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let full = '';
      setTurnState('speaking');
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        full += decoder.decode(value, { stream: true });
        setStreamingText(full);
      }
      setStreamingText('');
      const aiMsg: CrossfireMessage = { role: 'ai', text: full };
      crossfireMsgsRef.current = [...crossfireMsgsRef.current, aiMsg];
      setCrossfireMsgs([...crossfireMsgsRef.current]);
      crossfireHistory.current.push({ role: 'assistant', content: full });
      speak(full, () => { suppressAudioRef.current = false; setTurnState('listening'); });
    } catch (err) { setErrorMsg(String(err)); suppressAudioRef.current = false; setTurnState('listening'); }
  }, [topic, side, buildPriorContext, currentSlot.id]);

  const startCrossfire = useCallback(async (slot: SpeechSlot) => {
    setTurnState('listening');
    startTimer(slot.duration);
    crossfireHistory.current = [];
    crossfireMsgsRef.current = [];
    setCrossfireMsgs([]);
    await startSTT(
      (finalText) => { setPartialSTT(''); runCrossfireTurn(finalText); },
      (partial)   => { if (!suppressAudioRef.current) setPartialSTT(partial); },
    );
  }, [startTimer, startSTT, runCrossfireTurn]);

  const finishCrossfire = useCallback(() => {
    stopTimer(); stopSTT(); setTurnState('idle');
    const msgs = crossfireMsgsRef.current;
    const transcript = msgs.map((m) => `${m.role === 'user' ? (side === 'pro' ? 'Pro' : 'Con') : (side === 'pro' ? 'Con' : 'Pro')}: ${m.text}`).join('\n');
    saveAndAdvance(currentSlot.id, currentSlot.label, transcript || '[No crossfire recorded]', true);
  }, [stopTimer, stopSTT, crossfireMsgsRef, side, saveAndAdvance, currentSlot]);

  useEffect(() => {
    if (timeLeft === 0 && slotPhase === 'running') {
      if (isUserSlot) finishUserSpeech();
      else if (isCrossfire) finishCrossfire();
    }
  }, [timeLeft, slotPhase, isUserSlot, isCrossfire, finishUserSpeech, finishCrossfire]);

  useEffect(() => {
    if (slotPhase !== 'running') return;
    if (isAISlot) runAISpeech(currentSlot);
    else if (isUserSlot) runUserSpeech(currentSlot);
    else if (isCrossfire) startCrossfire(currentSlot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotPhase, currentIdx]);

  useEffect(() => { return () => { stopTimer(); stopSTT(); stopSpeaking(); }; }, [stopTimer, stopSTT]);

  const progressPct = ((currentSlot.duration - timeLeft) / currentSlot.duration) * 100;

  const statusColor = turnState === 'listening' ? S.red : turnState === 'speaking' || turnState === 'ai-generating' ? S.gold : S.muted;
  const statusLabel = turnState === 'listening' ? 'Listening' : turnState === 'processing' ? 'Processing' : turnState === 'speaking' ? 'Speaking' : turnState === 'ai-generating' ? 'Generating' : 'Standby';

  return (
    <main style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', fontFamily: 'inherit' }}>

      {/* Header */}
      <div style={{ borderBottom: `4px solid ${S.ink}`, background: `rgba(244,239,228,0.95)` }}>
        <div style={{ borderBottom: `1px solid ${S.gold}`, padding: '0.3rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '0.6rem', letterSpacing: '0.01em', color: S.muted }}>Round in Progress</span>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
            <span style={{ fontSize: '0.6rem', letterSpacing: '0.01em', color: side === 'pro' ? S.red : S.ink, fontWeight: 'bold' }}>
              You: {side.toUpperCase()} {speaker === 1 ? '1st' : '2nd'}
            </span>
          </div>
        </div>
        <div style={{ padding: '0.5rem 1.5rem', display: 'flex', alignItems: 'baseline', gap: '1.5rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 'bold', flex: 1, lineHeight: 1.3, color: S.ink }}>{topic}</h2>
          {slotPhase === 'running' && (
            <div style={{
              fontSize: '1.8rem',
              fontWeight: 'bold',
              fontVariantNumeric: 'tabular-nums',
              color: timeLeft <= 30 ? S.red : S.ink,
              letterSpacing: '-0.02em',
              minWidth: '4rem',
              textAlign: 'right',
            }}>
              {formatTime(timeLeft)}
            </div>
          )}
        </div>
        {/* Progress bar */}
        {slotPhase === 'running' && (
          <div style={{ height: '3px', background: S.paperD }}>
            <div style={{ height: '3px', width: `${100 - progressPct}%`, background: timeLeft <= 30 ? S.red : S.gold, transition: 'width 1s linear' }} />
          </div>
        )}
      </div>

      {/* Status strip */}
      <div style={{ borderBottom: `1px solid ${S.rule}30`, padding: '0.3rem 1.5rem', display: 'flex', gap: '1rem', alignItems: 'center', background: `rgba(237,230,214,0.92)` }}>
        <span className={turnState !== 'idle' ? 'pulse' : ''} style={{ display: 'inline-block', width: '6px', height: '6px', background: statusColor }} />
        <span style={{ fontSize: '0.65rem', letterSpacing: '0.01em', color: statusColor, fontWeight: 'bold' }}>{statusLabel}</span>
        {errorMsg && <span style={{ fontSize: '0.7rem', color: S.red, marginLeft: '1rem' }}>{errorMsg}</span>}
      </div>

      {/* Body */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>

        {/* Docket sidebar */}
        <aside style={{ width: '160px', borderRight: `1px solid ${S.rule}30`, padding: '1rem 0.75rem', overflowY: 'auto', flexShrink: 0, background: `rgba(244,239,228,0.90)` }}>
          <Docket currentIdx={currentIdx} completedSpeeches={completedSpeeches} userSide={side} userSpeaker={speaker} />
        </aside>

        {/* Main */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1.5rem', background: `rgba(244,239,228,0.88)` }}>

          {/* Speech label */}
          <div style={{ borderBottom: `2px solid ${S.ink}`, paddingBottom: '0.5rem', marginBottom: '1.25rem', display: 'flex', alignItems: 'baseline', gap: '1rem' }}>
            <span style={{ fontSize: '0.65rem', letterSpacing: '0.01em', color: S.gold }}>§</span>
            <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 'bold', color: S.ink }}>{currentSlot.label}</h3>
            <span style={{ fontSize: '0.75rem', color: S.muted, fontStyle: 'italic' }}>
              {isUserSlot ? 'your speech' : isAISlot ? 'ai speech' : `crossfire · ${currentSlot.crossfireSpeakers}`}
            </span>
          </div>

          {/* INTRO */}
          {slotPhase === 'intro' && (
            <div style={{ maxWidth: '520px' }}>
              <p style={{ fontSize: '0.95rem', lineHeight: 1.7, color: S.ink, marginBottom: '1.5rem' }}>
                {isUserSlot
                  ? `You have ${formatTime(currentSlot.duration)} for your ${currentSlot.label}. Click the button when you are ready to begin speaking. The timer starts immediately.`
                  : isAISlot
                  ? `The opposing side will now deliver their ${currentSlot.label} (${formatTime(currentSlot.duration)}). Click to generate and hear the speech.`
                  : `${formatTime(currentSlot.duration)} crossfire between ${currentSlot.crossfireSpeakers}. Speak to ask or answer. Click End when finished.`}
              </p>
              {errorMsg && <p style={{ color: S.red, fontSize: '0.85rem', marginBottom: '1rem' }}>{errorMsg}</p>}
              <button
                onClick={() => setSlotPhase('running')}
                style={btnPrimary}
              >
                {isUserSlot ? 'Begin Speech' : isAISlot ? 'Generate Speech' : 'Begin Crossfire'}
              </button>
            </div>
          )}

          {/* AI SPEECH */}
          {slotPhase === 'running' && isAISlot && (
            <div>
              <p style={{ ...sectionLabel, marginBottom: '0.75rem' }}>
                {turnState === 'ai-generating' ? '— Drafting speech…' : '— Delivering speech…'}
              </p>
              {streamingText && (
                <div style={{
                  borderLeft: `3px solid ${S.gold}`,
                  paddingLeft: '1rem',
                  fontSize: '0.95rem',
                  lineHeight: 1.8,
                  color: S.ink,
                  whiteSpace: 'pre-wrap',
                }}>
                  {streamingText}
                  {turnState === 'ai-generating' && <span className="blink" style={{ borderLeft: `2px solid ${S.gold}`, marginLeft: '2px' }} />}
                </div>
              )}
            </div>
          )}

          {/* USER SPEECH */}
          {slotPhase === 'running' && isUserSlot && (
            <div>
              <p style={{ ...sectionLabel, color: S.red, marginBottom: '0.75rem' }}>— Microphone active</p>
              {userTranscript && (
                <div style={{
                  borderLeft: `3px solid ${S.red}`,
                  paddingLeft: '1rem',
                  fontSize: '0.95rem',
                  lineHeight: 1.8,
                  color: S.ink,
                  whiteSpace: 'pre-wrap',
                  marginBottom: '0.75rem',
                }}>
                  {userTranscript}
                </div>
              )}
              {partialSTT && (
                <p style={{ fontSize: '0.9rem', color: S.muted, fontStyle: 'italic', marginBottom: '1rem' }}>{partialSTT}</p>
              )}
              <button onClick={finishUserSpeech} style={btnSecondary}>End Speech</button>
            </div>
          )}

          {/* CROSSFIRE */}
          {slotPhase === 'running' && isCrossfire && (
            <div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1rem' }}>
                {crossfireMsgs.map((m, i) => (
                  <div key={i} style={{ display: 'flex', gap: '0.75rem', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
                    <div style={{
                      maxWidth: '75%',
                      padding: '0.5rem 0.75rem',
                      border: `1px solid ${m.role === 'user' ? S.red : S.rule}`,
                      borderLeft: m.role === 'user' ? `3px solid ${S.red}` : `3px solid ${S.gold}`,
                      background: m.role === 'user' ? `${S.red}08` : S.paperD,
                      fontSize: '0.9rem',
                      lineHeight: 1.6,
                      color: S.ink,
                    }}>
                      <span style={{ fontSize: '0.6rem', letterSpacing: '0.01em', color: m.role === 'user' ? S.red : S.gold, display: 'block', marginBottom: '0.2rem' }}>
                        {m.role === 'user' ? side.toUpperCase() : (side === 'pro' ? 'CON' : 'PRO')}
                      </span>
                      {m.text}
                    </div>
                  </div>
                ))}
                {streamingText && turnState === 'speaking' && (
                  <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                    <div style={{ maxWidth: '75%', padding: '0.5rem 0.75rem', border: `1px solid ${S.rule}`, borderLeft: `3px solid ${S.gold}`, background: S.paperD, fontSize: '0.9rem', lineHeight: 1.6, color: S.ink }}>
                      <span style={{ fontSize: '0.6rem', letterSpacing: '0.01em', color: S.gold, display: 'block', marginBottom: '0.2rem' }}>
                        {side === 'pro' ? 'CON' : 'PRO'}
                      </span>
                      {streamingText}<span className="blink" style={{ borderLeft: `2px solid ${S.gold}`, marginLeft: '2px' }} />
                    </div>
                  </div>
                )}
                {partialSTT && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <p style={{ fontSize: '0.85rem', color: S.muted, fontStyle: 'italic' }}>{partialSTT}</p>
                  </div>
                )}
              </div>
              <button onClick={finishCrossfire} style={btnSecondary}>End Crossfire</button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

function ResultsScreen({
  result,
  userSide,
  userSpeaker,
  topic,
  speeches,
  onRestart,
}: {
  result: PFJudgeResult | null;
  userSide: 'pro' | 'con';
  userSpeaker: 1 | 2;
  topic: string;
  speeches: CompletedSpeech[];
  onRestart: () => void;
}) {
  const userWon = result?.winner === userSide;

  return (
    <main style={{ minHeight: '100vh', fontFamily: 'inherit' }}>

      {/* Masthead */}
      <div style={{ borderBottom: `4px solid ${S.ink}`, background: `rgba(244,239,228,0.92)` }}>
        <div style={{ borderBottom: `1px solid ${S.gold}`, padding: '0.35rem 2rem', display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ fontSize: '0.6rem', letterSpacing: '0.01em', color: S.muted }}>Judge's Oral Decision</span>
          <button onClick={onRestart} style={{ ...btnSecondary, padding: '0.1rem 0.75rem', fontSize: '0.6rem' }}>New Round</button>
        </div>
        <div style={{ padding: '0.75rem 2rem', textAlign: 'center' }}>
          <h1 style={{ fontFamily: 'inherit', fontSize: '2.2rem', fontWeight: 'bold', margin: 0, color: S.ink }}>Decision of the Court</h1>
        </div>
      </div>

      <div style={{ maxWidth: '760px', margin: '0 auto', padding: '2rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '2rem', background: `rgba(244,239,228,0.88)` }}>

        {/* Resolution */}
        <div>
          <div style={sectionLabel}>Resolution</div>
          <p style={{ fontSize: '0.95rem', fontStyle: 'italic', color: S.ink, borderLeft: `3px solid ${S.gold}`, paddingLeft: '0.75rem', margin: 0 }}>{topic}</p>
          <p style={{ fontSize: '0.75rem', color: S.muted, marginTop: '0.25rem' }}>
            You argued {userSide.toUpperCase()} as {userSpeaker === 1 ? '1st' : '2nd'} speaker
          </p>
        </div>

        {result ? (
          <>
            {/* Verdict */}
            <div style={{ border: `2px solid ${userWon ? S.red : S.ink}`, padding: '1.5rem' }}>
              <div style={{ ...sectionLabel, color: userWon ? S.red : S.muted }}>
                {userWon ? '✦ Finding for the Affirmative' : '✦ Finding for the Negative'}
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 'bold', color: userWon ? S.red : S.ink, marginBottom: '0.75rem' }}>
                {result.winner.toUpperCase()} WINS
              </div>
              <div className="rule-gold" style={{ marginBottom: '0.75rem' }} />
              <p style={{ fontSize: '0.95rem', lineHeight: 1.7, color: S.ink, margin: 0 }}><strong>RFD:</strong> {result.rfd}</p>
            </div>

            {/* Voting issues */}
            <div>
              <div style={sectionLabel}>Key Voting Issues</div>
              <div style={{ borderTop: `1px solid ${S.rule}`, borderBottom: `1px solid ${S.rule}`, padding: '0.75rem 0' }}>
                <p style={{ fontSize: '0.9rem', lineHeight: 1.7, color: S.ink, margin: 0 }}>{result.votingIssues}</p>
              </div>
            </div>

            {/* Speaker points */}
            <div>
              <div style={sectionLabel}>Speaker Points</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                <thead>
                  <tr style={{ borderBottom: `2px solid ${S.ink}` }}>
                    <th style={{ textAlign: 'left', padding: '0.4rem 0.5rem', fontWeight: 'bold', fontSize: '0.7rem', letterSpacing: '0.01em' }}>Speaker</th>
                    <th style={{ textAlign: 'center', padding: '0.4rem 0.5rem', fontWeight: 'bold', fontSize: '0.7rem', letterSpacing: '0.01em' }}>Points</th>
                    <th style={{ textAlign: 'left', padding: '0.4rem 0.5rem', fontWeight: 'bold', fontSize: '0.7rem', letterSpacing: '0.01em' }}>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {([
                    { label: 'Pro 1st', data: result.pro1, isUser: userSide === 'pro' && userSpeaker === 1 },
                    { label: 'Pro 2nd', data: result.pro2, isUser: userSide === 'pro' && userSpeaker === 2 },
                    { label: 'Con 1st', data: result.con1, isUser: userSide === 'con' && userSpeaker === 1 },
                    { label: 'Con 2nd', data: result.con2, isUser: userSide === 'con' && userSpeaker === 2 },
                  ] as const).map(({ label, data, isUser }) => (
                    <tr key={label} style={{ borderBottom: `1px solid ${S.rule}30`, background: isUser ? `${S.red}08` : 'transparent' }}>
                      <td style={{ padding: '0.5rem', fontWeight: isUser ? 'bold' : 'normal', color: isUser ? S.red : S.ink }}>
                        {label}{isUser ? ' (you)' : ''}
                      </td>
                      <td style={{ padding: '0.5rem', textAlign: 'center', fontWeight: 'bold', fontSize: '1.1rem', color: data.points >= 27 ? S.red : data.points >= 25 ? S.gold : S.ink }}>
                        {data.points}<span style={{ fontSize: '0.7rem', fontWeight: 'normal', color: S.muted }}>/30</span>
                      </td>
                      <td style={{ padding: '0.5rem', fontSize: '0.82rem', color: S.muted, fontStyle: 'italic' }}>{data.feedback}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Transcript */}
            <div>
              <div style={sectionLabel}>Full Round Transcript</div>
              <div style={{ borderTop: `2px solid ${S.ink}`, maxHeight: '300px', overflowY: 'auto' }}>
                {speeches.map((s, i) => (
                  <div key={s.slotId} style={{ borderBottom: `1px solid ${S.rule}30`, padding: '0.75rem 0' }}>
                    <p style={{ fontSize: '0.65rem', letterSpacing: '0.01em', color: s.byUser ? S.red : S.gold, margin: '0 0 0.35rem', fontWeight: 'bold' }}>
                      § {i + 1}. {s.label}{s.byUser ? ' — You' : ' — AI'}
                    </p>
                    <p style={{ fontSize: '0.82rem', lineHeight: 1.7, color: S.ink, margin: 0, whiteSpace: 'pre-wrap' }}>{s.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : (
          <p style={{ color: S.red, fontSize: '0.9rem' }}>Failed to obtain judge's decision.</p>
        )}
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Root
// ---------------------------------------------------------------------------

export default function Page() {
  const [phase,    setPhase]    = useState<Phase>('setup');
  const [topic,    setTopic]    = useState('');
  const [side,     setSide]     = useState<'pro' | 'con'>('pro');
  const [speaker,  setSpeaker]  = useState<1 | 2>(1);
  const [speeches, setSpeeches] = useState<CompletedSpeech[]>([]);
  const [result,   setResult]   = useState<PFJudgeResult | null>(null);

  const handleStart = useCallback(({ topic: t, side: s, speaker: sp }: { topic: string; side: 'pro' | 'con'; speaker: 1 | 2 }) => {
    setTopic(t); setSide(s); setSpeaker(sp); setSpeeches([]); setResult(null); setPhase('debate');
  }, []);

  const handleFinish = useCallback(async (completedSpeeches: CompletedSpeech[]) => {
    setSpeeches(completedSpeeches);
    setPhase('judging');
    const transcript = completedSpeeches.map((s) => `[${s.label}${s.byUser ? ' — USER' : ' — AI'}]\n${s.text}`).join('\n\n---\n\n');
    try {
      const res  = await fetch('/api/pf-judge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic, transcript }) });
      const data = await res.json() as PFJudgeResult;
      setResult(data);
    } catch { setResult(null); }
    setPhase('results');
  }, [topic]);

  if (phase === 'setup')   return <SetupScreen onStart={handleStart} />;
  if (phase === 'debate')  return <DebateScreen topic={topic} side={side} speaker={speaker} onFinish={handleFinish} />;

  if (phase === 'judging') {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'inherit' }}>
        <div style={{ textAlign: 'center' }}>
          <p style={{ fontSize: '1.2rem', color: S.ink, marginBottom: '0.5rem' }}>The judge is deliberating…</p>
          <p style={{ fontSize: '0.8rem', letterSpacing: '0.01em', color: S.gold }}>Reviewing all speeches and crossfire</p>
        </div>
      </main>
    );
  }

  return <ResultsScreen result={result} userSide={side} userSpeaker={speaker} topic={topic} speeches={speeches} onRestart={() => setPhase('setup')} />;
}
