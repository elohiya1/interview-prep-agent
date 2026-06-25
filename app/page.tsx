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
  duration: number; // seconds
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
// Bedrock streaming helper (client-side fetch)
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

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex flex-col font-sans text-white">
      <header className="border-b border-white/10 px-6 py-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-lg shadow">🏛️</div>
        <div>
          <h1 className="font-bold text-white">PF Debate Coach</h1>
          <p className="text-blue-400 text-xs">Public Forum · AssemblyAI STT · Claude</p>
        </div>
      </header>

      <div className="flex-1 max-w-3xl w-full mx-auto px-4 py-10 flex flex-col gap-8">

        {/* Topic */}
        <section>
          <h2 className="font-semibold text-slate-300 text-sm uppercase tracking-wider mb-3">Resolution</h2>
          <div className="flex flex-col gap-2">
            {PF_TOPICS.map((t) => (
              <button
                key={t}
                onClick={() => { setTopic(t); setCustomTopic(''); }}
                className={`text-left px-4 py-3 rounded-xl border text-sm transition-all ${
                  topic === t && !customTopic
                    ? 'border-blue-500 bg-blue-600/20 text-white font-medium'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:border-blue-400/50 hover:bg-white/10'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder="Or type a custom resolution…"
            className={`w-full mt-2 px-4 py-3 rounded-xl border text-sm outline-none bg-white/5 transition-all ${
              customTopic ? 'border-blue-500 text-white' : 'border-white/10 text-slate-400 focus:border-blue-400/50'
            }`}
          />
        </section>

        {/* Side */}
        <section>
          <h2 className="font-semibold text-slate-300 text-sm uppercase tracking-wider mb-3">Your Side</h2>
          <div className="flex gap-3">
            {(['pro', 'con'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSide(s)}
                className={`flex-1 py-3 rounded-xl border font-semibold text-sm uppercase transition-all ${
                  side === s
                    ? s === 'pro'
                      ? 'border-emerald-500 bg-emerald-600/20 text-emerald-300'
                      : 'border-rose-500 bg-rose-600/20 text-rose-300'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:border-white/20'
                }`}
              >
                {s === 'pro' ? '✅ Pro (For)' : '❌ Con (Against)'}
              </button>
            ))}
          </div>
        </section>

        {/* Speaker */}
        <section>
          <h2 className="font-semibold text-slate-300 text-sm uppercase tracking-wider mb-3">Your Speaker Position</h2>
          <div className="flex gap-3">
            {([1, 2] as const).map((sp) => (
              <button
                key={sp}
                onClick={() => setSpeaker(sp)}
                className={`flex-1 py-3 px-2 rounded-xl border text-sm transition-all ${
                  speaker === sp
                    ? 'border-blue-500 bg-blue-600/20 text-blue-200 font-semibold'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:border-white/20'
                }`}
              >
                <div className="font-semibold">{sp === 1 ? '1st Speaker' : '2nd Speaker'}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {sp === 1 ? 'Constructive + Summary' : 'Rebuttal + Final Focus'}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* What you'll speak */}
        <section className="bg-white/5 rounded-xl border border-white/10 p-4">
          <p className="text-xs text-slate-400 uppercase tracking-wider font-semibold mb-2">Your speeches this round</p>
          <div className="flex flex-col gap-1">
            {SEQUENCE.filter((s) => s.type === 'speech' && s.side === side && s.speaker === speaker).map((s) => (
              <div key={s.id} className="flex items-center gap-2 text-sm text-slate-300">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />
                {s.label} <span className="text-slate-500">({formatTime(s.duration)})</span>
              </div>
            ))}
            <div className="text-xs text-slate-500 mt-1">AI generates + speaks all other speeches. Crossfire is live back-and-forth.</div>
          </div>
        </section>

        <button
          onClick={() => onStart({ topic: activeTopic, side, speaker })}
          className="w-full py-4 bg-blue-600 hover:bg-blue-500 active:scale-[0.99] text-white rounded-2xl font-semibold text-lg transition-all shadow-lg shadow-blue-900/50"
        >
          Start Round 🏛️
        </button>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Speech timeline sidebar
// ---------------------------------------------------------------------------

function Timeline({
  currentIdx,
  slots,
  completedSpeeches,
  userSide,
  userSpeaker,
}: {
  currentIdx: number;
  slots: SpeechSlot[];
  completedSpeeches: CompletedSpeech[];
  userSide: 'pro' | 'con';
  userSpeaker: 1 | 2;
}) {
  const doneIds = new Set(completedSpeeches.map((s) => s.slotId));
  return (
    <div className="flex flex-col gap-1 overflow-y-auto max-h-full pr-1">
      {slots.map((slot, i) => {
        const state: SlotState = doneIds.has(slot.id) ? 'done' : i === currentIdx ? 'active' : 'pending';
        const isUser = slot.type === 'speech' && slot.side === userSide && slot.speaker === userSpeaker;
        const isCrossfire = slot.type === 'crossfire';
        return (
          <div
            key={slot.id}
            className={`flex items-start gap-2 px-2 py-1.5 rounded-lg text-xs transition-all ${
              state === 'active'   ? 'bg-blue-600/30 border border-blue-500/50' :
              state === 'done'     ? 'opacity-50' :
              'opacity-30'
            }`}
          >
            <div className={`mt-0.5 w-2 h-2 rounded-full shrink-0 ${
              state === 'done'   ? 'bg-emerald-500' :
              state === 'active' ? 'bg-blue-400 animate-pulse' :
              isCrossfire        ? 'bg-amber-500/50' :
              'bg-slate-600'
            }`} />
            <div>
              <div className={`font-medium leading-tight ${
                isUser      ? 'text-blue-200' :
                isCrossfire ? 'text-amber-200' :
                'text-slate-300'
              }`}>
                {slot.label}
              </div>
              <div className="text-slate-500">{formatTime(slot.duration)}{isUser ? ' · you' : ''}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main debate screen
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
  const [currentIdx,      setCurrentIdx]      = useState(0);
  const [slotPhase,       setSlotPhase]       = useState<'intro' | 'running' | 'done'>('intro');
  const [turnState,       setTurnState]       = useState<TurnState>('idle');
  const [timeLeft,        setTimeLeft]        = useState(SEQUENCE[0].duration);
  const [completedSpeeches, setCompletedSpeeches] = useState<CompletedSpeech[]>([]);
  const [streamingText,   setStreamingText]   = useState('');
  const [partialSTT,      setPartialSTT]      = useState('');
  const [crossfireMsgs,   setCrossfireMsgs]   = useState<CrossfireMessage[]>([]);
  const [errorMsg,        setErrorMsg]        = useState('');
  const [userTranscript,  setUserTranscript]  = useState(''); // accumulates user speech

  const timerRef         = useRef<ReturnType<typeof setInterval> | null>(null);
  const sttWsRef         = useRef<WebSocket | null>(null);
  const audioCtxRef      = useRef<AudioContext | null>(null);
  const streamRef        = useRef<MediaStream | null>(null);
  const sessionActiveRef = useRef(false);
  const suppressAudioRef = useRef(false);
  const completedRef     = useRef<CompletedSpeech[]>([]);
  const crossfireHistory = useRef<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const userSpeechBuffer = useRef('');

  const currentSlot = SEQUENCE[currentIdx];
  const isUserSlot  = currentSlot.type === 'speech' && currentSlot.side === side && currentSlot.speaker === speaker;
  const isAISlot    = currentSlot.type === 'speech' && !isUserSlot;
  const isCrossfire = currentSlot.type === 'crossfire';

  // Build prior context string for AI speeches
  const buildPriorContext = useCallback(() => {
    return completedRef.current
      .map((s) => `[${s.label}]\n${s.text}`)
      .join('\n\n---\n\n');
  }, []);

  // Start/stop timer
  const startTimer = useCallback((duration: number) => {
    setTimeLeft(duration);
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current!);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  }, []);

  // STT setup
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

    ws.onopen = () => { sessionActiveRef.current = true; };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as { type: string; transcript?: string; end_of_turn?: boolean };
        if (msg.type === 'Turn') {
          if (msg.end_of_turn) {
            onPartial('');
            if (msg.transcript?.trim()) onFinal(msg.transcript);
          } else {
            onPartial(msg.transcript ?? '');
          }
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

  // Save a completed speech and move to next slot
  const saveAndAdvance = useCallback((slotId: SpeechId, label: string, text: string, byUser: boolean) => {
    const entry: CompletedSpeech = { slotId, label, text, byUser };
    completedRef.current = [...completedRef.current, entry];
    setCompletedSpeeches([...completedRef.current]);
    setStreamingText('');
    setPartialSTT('');
    setUserTranscript('');
    userSpeechBuffer.current = '';
    crossfireHistory.current = [];

    const next = currentIdx + 1;
    if (next >= SEQUENCE.length) {
      stopSTT();
      onFinish(completedRef.current);
    } else {
      setCurrentIdx(next);
      setSlotPhase('intro');
      setTurnState('idle');
      setCrossfireMsgs([]);
    }
  }, [currentIdx, onFinish, stopSTT]);

  // ---------- AI speech slot ----------
  const runAISpeech = useCallback(async (slot: SpeechSlot) => {
    setTurnState('ai-generating');
    setStreamingText('');
    try {
      const fullText = await streamAISpeech(slot.id, topic, buildPriorContext(), (t) => setStreamingText(t));
      setStreamingText('');
      setTurnState('speaking');
      suppressAudioRef.current = true;
      speak(fullText, () => {
        suppressAudioRef.current = false;
        setTurnState('idle');
        saveAndAdvance(slot.id, slot.label, fullText, false);
      });
    } catch (err) {
      setErrorMsg(String(err));
    }
  }, [topic, buildPriorContext, saveAndAdvance]);

  // ---------- User speech slot ----------
  const runUserSpeech = useCallback(async (slot: SpeechSlot) => {
    userSpeechBuffer.current = '';
    setUserTranscript('');
    setTurnState('listening');
    startTimer(slot.duration);

    await startSTT(
      (finalText) => {
        // accumulate final utterances
        userSpeechBuffer.current = userSpeechBuffer.current
          ? userSpeechBuffer.current + ' ' + finalText
          : finalText;
        setUserTranscript(userSpeechBuffer.current);
        setPartialSTT('');
      },
      (partial) => setPartialSTT(partial),
    );
  }, [startTimer, startSTT]);

  // User clicks "Done Speaking"
  const finishUserSpeech = useCallback(() => {
    stopTimer();
    stopSTT();
    setTurnState('idle');
    const text = userSpeechBuffer.current.trim() || '[No speech recorded]';
    saveAndAdvance(currentSlot.id, currentSlot.label, text, true);
  }, [stopTimer, stopSTT, currentSlot, saveAndAdvance]);

  // ---------- Crossfire ----------
  const runCrossfireTurn = useCallback(async (userText: string) => {
    if (!userText.trim()) return;
    suppressAudioRef.current = true;
    setCrossfireMsgs((prev) => [...prev, { role: 'user', text: userText }]);
    crossfireHistory.current.push({ role: 'user', content: userText });
    setTurnState('processing');

    const priorSpeeches = buildPriorContext();
    const crossfireSide = currentSlot.id === 'crossfire-1'
      ? (side === 'pro' ? 'con' : 'pro') + ' 1st speaker'
      : currentSlot.id === 'crossfire-2'
      ? (side === 'pro' ? 'con' : 'pro') + ' 2nd speaker'
      : 'the opposing team';

    const systemPrompt =
      `You are ${crossfireSide} in a Public Forum debate on: "${topic}".\n` +
      `Prior speeches for context:\n${priorSpeeches}\n\n` +
      `You are in crossfire. Answer questions directly and ask follow-ups when appropriate.\n` +
      `Keep responses to 1-3 sentences. Speak naturally.`;

    try {
      const res = await fetch('/api/debate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: crossfireHistory.current, system: systemPrompt }),
      });
      const reader  = res.body!.getReader();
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
      setCrossfireMsgs((prev) => [...prev, { role: 'ai', text: full }]);
      crossfireHistory.current.push({ role: 'assistant', content: full });

      speak(full, () => {
        suppressAudioRef.current = false;
        setTurnState('listening');
      });
    } catch (err) {
      setErrorMsg(String(err));
      suppressAudioRef.current = false;
      setTurnState('listening');
    }
  }, [topic, side, buildPriorContext, currentSlot.id]);

  const startCrossfire = useCallback(async (slot: SpeechSlot) => {
    setTurnState('listening');
    startTimer(slot.duration);
    crossfireHistory.current = [];
    setCrossfireMsgs([]);

    await startSTT(
      (finalText) => {
        setPartialSTT('');
        runCrossfireTurn(finalText);
      },
      (partial) => {
        if (!suppressAudioRef.current) setPartialSTT(partial);
      },
    );
  }, [startTimer, startSTT, runCrossfireTurn]);

  const finishCrossfire = useCallback(() => {
    stopTimer();
    stopSTT();
    setTurnState('idle');
    const transcript = crossfireMsgs.map((m) => `${m.role === 'user' ? (side === 'pro' ? 'Pro' : 'Con') : (side === 'pro' ? 'Con' : 'Pro')}: ${m.text}`).join('\n');
    saveAndAdvance(currentSlot.id, currentSlot.label, transcript || '[No crossfire recorded]', true);
  }, [stopTimer, stopSTT, crossfireMsgs, side, saveAndAdvance, currentSlot]);

  // Time up — auto-finish
  useEffect(() => {
    if (timeLeft === 0 && slotPhase === 'running') {
      if (isUserSlot) finishUserSpeech();
      else if (isCrossfire) finishCrossfire();
    }
  }, [timeLeft, slotPhase, isUserSlot, isCrossfire, finishUserSpeech, finishCrossfire]);

  // Kick off the current slot when entering 'running' phase
  useEffect(() => {
    if (slotPhase !== 'running') return;
    if (isAISlot) runAISpeech(currentSlot);
    else if (isUserSlot) runUserSpeech(currentSlot);
    else if (isCrossfire) startCrossfire(currentSlot);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotPhase, currentIdx]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopTimer();
      stopSTT();
      stopSpeaking();
    };
  }, [stopTimer, stopSTT]);

  const progressPct = ((currentSlot.duration - timeLeft) / currentSlot.duration) * 100;

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex flex-col font-sans text-white">
      {/* Header */}
      <header className="border-b border-white/10 px-4 py-3 flex items-center gap-3 shrink-0">
        <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-base shrink-0">🏛️</div>
        <div className="flex-1 min-w-0">
          <p className="text-xs text-blue-400 font-semibold uppercase tracking-widest">Round in progress</p>
          <p className="text-sm font-semibold text-white truncate">{topic}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${side === 'pro' ? 'bg-emerald-600/30 text-emerald-300' : 'bg-rose-600/30 text-rose-300'}`}>
            You: {side} {speaker}
          </span>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar timeline */}
        <aside className="w-44 shrink-0 border-r border-white/10 p-3 overflow-y-auto hidden sm:block">
          <Timeline
            currentIdx={currentIdx}
            slots={SEQUENCE}
            completedSpeeches={completedSpeeches}
            userSide={side}
            userSpeaker={speaker}
          />
        </aside>

        {/* Main content */}
        <div className="flex-1 flex flex-col overflow-hidden">

          {/* Current slot header */}
          <div className="border-b border-white/10 px-4 py-3 flex items-center gap-3">
            <div>
              <p className="font-bold text-white text-base">{currentSlot.label}</p>
              <p className="text-xs text-slate-400">
                {isUserSlot ? 'Your speech' : isAISlot ? 'AI speaking' : `Crossfire · ${currentSlot.crossfireSpeakers}`}
              </p>
            </div>
            {slotPhase === 'running' && (
              <div className="ml-auto text-right">
                <div className={`text-2xl font-black tabular-nums ${timeLeft <= 30 ? 'text-rose-400' : 'text-white'}`}>
                  {formatTime(timeLeft)}
                </div>
              </div>
            )}
          </div>

          {/* Timer bar */}
          {slotPhase === 'running' && (
            <div className="h-1 bg-white/10">
              <div
                className="h-1 bg-blue-500 transition-all"
                style={{ width: `${100 - progressPct}%` }}
              />
            </div>
          )}

          {/* Content area */}
          <div className="flex-1 overflow-y-auto px-4 py-4">

            {/* INTRO */}
            {slotPhase === 'intro' && (
              <div className="flex flex-col items-center justify-center h-full gap-6 text-center">
                <div className={`w-16 h-16 rounded-2xl flex items-center justify-center text-3xl ${
                  isUserSlot ? 'bg-blue-600/30' : isAISlot ? 'bg-violet-600/30' : 'bg-amber-600/30'
                }`}>
                  {isUserSlot ? '🎤' : isAISlot ? '🤖' : '⚡'}
                </div>
                <div>
                  <h2 className="text-xl font-bold text-white">{currentSlot.label}</h2>
                  <p className="text-slate-400 mt-1 text-sm">
                    {isUserSlot
                      ? `You have ${formatTime(currentSlot.duration)}. Click Start when ready.`
                      : isAISlot
                      ? `AI will generate and speak this ${formatTime(currentSlot.duration)} speech.`
                      : `${formatTime(currentSlot.duration)} crossfire with ${currentSlot.crossfireSpeakers}. Speak to ask or answer.`}
                  </p>
                </div>
                {errorMsg && (
                  <p className="text-red-400 text-sm bg-red-900/30 border border-red-700/50 rounded-xl px-4 py-2">{errorMsg}</p>
                )}
                <button
                  onClick={() => setSlotPhase('running')}
                  className="px-8 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-semibold transition-all"
                >
                  {isUserSlot ? 'Start Speaking' : isAISlot ? 'Generate Speech' : 'Start Crossfire'}
                </button>
              </div>
            )}

            {/* AI SPEECH */}
            {slotPhase === 'running' && isAISlot && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2 text-sm text-violet-300">
                  <div className="w-2 h-2 rounded-full bg-violet-400 animate-pulse" />
                  {turnState === 'ai-generating' ? 'Generating speech…' : 'Speaking…'}
                </div>
                {streamingText && (
                  <div className="bg-white/5 border border-white/10 rounded-xl p-4 text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {streamingText}
                    {turnState === 'ai-generating' && (
                      <span className="inline-block w-1.5 h-3.5 bg-violet-400 ml-1 animate-pulse rounded-sm" />
                    )}
                  </div>
                )}
              </div>
            )}

            {/* USER SPEECH */}
            {slotPhase === 'running' && isUserSlot && (
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-2 text-sm text-blue-300">
                  <div className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
                  Mic is live — speak your speech
                </div>
                {userTranscript && (
                  <div className="bg-blue-600/10 border border-blue-500/30 rounded-xl p-4 text-sm text-blue-100 leading-relaxed whitespace-pre-wrap">
                    {userTranscript}
                  </div>
                )}
                {partialSTT && (
                  <div className="text-sm text-blue-400 italic px-1">{partialSTT}</div>
                )}
                {errorMsg && <p className="text-red-400 text-sm">{errorMsg}</p>}
                <button
                  onClick={finishUserSpeech}
                  className="self-start px-6 py-2.5 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-sm font-semibold transition-all border border-white/10"
                >
                  Done Speaking
                </button>
              </div>
            )}

            {/* CROSSFIRE */}
            {slotPhase === 'running' && isCrossfire && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2 text-sm text-amber-300">
                  <div className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  {turnState === 'listening' ? 'Your turn — speak a question or answer' : turnState === 'speaking' ? 'Opponent responding…' : 'Processing…'}
                </div>

                <div className="flex flex-col gap-2">
                  {crossfireMsgs.map((m, i) => (
                    <div key={i} className={`flex gap-2 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[80%] px-3 py-2 rounded-xl text-sm leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-blue-600/40 text-blue-100'
                          : 'bg-white/10 text-slate-200 border border-white/10'
                      }`}>
                        {m.text}
                      </div>
                    </div>
                  ))}
                  {streamingText && turnState === 'speaking' && (
                    <div className="flex justify-start">
                      <div className="max-w-[80%] px-3 py-2 rounded-xl text-sm bg-white/10 text-slate-200 border border-white/10">
                        {streamingText}
                        <span className="inline-block w-1 h-3 bg-slate-400 ml-0.5 animate-pulse rounded-sm" />
                      </div>
                    </div>
                  )}
                  {partialSTT && (
                    <div className="flex justify-end">
                      <div className="max-w-[80%] px-3 py-2 rounded-xl text-sm bg-blue-600/20 text-blue-300 italic border border-blue-500/20">
                        {partialSTT}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  onClick={finishCrossfire}
                  className="self-start mt-2 px-6 py-2.5 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-sm font-semibold transition-all border border-white/10"
                >
                  End Crossfire
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Results screen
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
  const userPoints = userSide === 'pro'
    ? (userSpeaker === 1 ? result?.pro1 : result?.pro2)
    : (userSpeaker === 1 ? result?.con1 : result?.con2);

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 font-sans text-white">
      <header className="border-b border-white/10 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-lg">🏛️</div>
          <h1 className="font-bold text-white">Judge's Decision</h1>
        </div>
        <button
          onClick={onRestart}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-semibold transition-all"
        >
          New Round
        </button>
      </header>

      <div className="max-w-3xl mx-auto px-4 py-8 flex flex-col gap-6">
        {/* Topic */}
        <div className="bg-white/5 rounded-xl border border-white/10 p-4">
          <p className="text-xs text-blue-400 font-semibold uppercase tracking-widest mb-1">Resolution</p>
          <p className="text-slate-200 text-sm">{topic}</p>
          <p className="text-xs text-slate-500 mt-1">You: {userSide.toUpperCase()} {userSpeaker === 1 ? '1st' : '2nd'} speaker</p>
        </div>

        {result ? (
          <>
            {/* Win/Loss */}
            <div className={`rounded-2xl p-6 text-center shadow-lg ${userWon ? 'bg-emerald-600/30 border border-emerald-500/50' : 'bg-rose-600/30 border border-rose-500/50'}`}>
              <div className="text-5xl mb-2">{userWon ? '🏆' : '📋'}</div>
              <div className={`text-2xl font-black mb-1 ${userWon ? 'text-emerald-300' : 'text-rose-300'}`}>
                {userWon ? 'You Win!' : result.winner.toUpperCase() + ' Wins'}
              </div>
              <p className="text-slate-300 text-sm leading-relaxed mt-2">{result.rfd}</p>
            </div>

            {/* Voting issues */}
            <div className="bg-white/5 rounded-xl border border-white/10 p-4">
              <p className="text-xs text-slate-400 uppercase tracking-wider font-semibold mb-2">Key Voting Issues</p>
              <p className="text-slate-200 text-sm leading-relaxed">{result.votingIssues}</p>
            </div>

            {/* Speaker points */}
            <div>
              <p className="text-xs text-slate-400 uppercase tracking-wider font-semibold mb-3">Speaker Points (out of 30)</p>
              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    { label: 'Pro 1st', data: result.pro1, isUser: userSide === 'pro' && userSpeaker === 1 },
                    { label: 'Pro 2nd', data: result.pro2, isUser: userSide === 'pro' && userSpeaker === 2 },
                    { label: 'Con 1st', data: result.con1, isUser: userSide === 'con' && userSpeaker === 1 },
                    { label: 'Con 2nd', data: result.con2, isUser: userSide === 'con' && userSpeaker === 2 },
                  ] as const
                ).map(({ label, data, isUser }) => (
                  <div key={label} className={`rounded-xl border p-4 ${isUser ? 'border-blue-500/50 bg-blue-600/10' : 'border-white/10 bg-white/5'}`}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold text-slate-400">{label}{isUser ? ' (you)' : ''}</span>
                      <span className="text-xl font-black text-white">{data.points}<span className="text-sm font-normal text-slate-500">/30</span></span>
                    </div>
                    <div className="h-1 bg-white/10 rounded-full mb-2">
                      <div
                        className="h-1 rounded-full bg-blue-500"
                        style={{ width: `${((data.points - 20) / 10) * 100}%` }}
                      />
                    </div>
                    <p className="text-xs text-slate-400 leading-snug">{data.feedback}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Transcript */}
            <div className="bg-white/5 rounded-xl border border-white/10 overflow-hidden">
              <div className="px-4 py-2 border-b border-white/10">
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Round Transcript</span>
              </div>
              <div className="p-4 flex flex-col gap-3 max-h-72 overflow-y-auto">
                {speeches.map((s) => (
                  <div key={s.slotId}>
                    <p className={`text-xs font-semibold uppercase tracking-wider mb-1 ${s.byUser ? 'text-blue-400' : 'text-slate-500'}`}>
                      {s.label}{s.byUser ? ' (you)' : ''}
                    </p>
                    <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">{s.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="bg-rose-900/30 border border-rose-700/50 rounded-xl p-4 text-rose-300 text-sm">
            Failed to get judge's decision.
          </div>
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
    setTopic(t);
    setSide(s);
    setSpeaker(sp);
    setSpeeches([]);
    setResult(null);
    setPhase('debate');
  }, []);

  const handleFinish = useCallback(async (completedSpeeches: CompletedSpeech[]) => {
    setSpeeches(completedSpeeches);
    setPhase('judging');

    const transcript = completedSpeeches
      .map((s) => `[${s.label}${s.byUser ? ' — USER' : ' — AI'}]\n${s.text}`)
      .join('\n\n---\n\n');

    try {
      const res  = await fetch('/api/pf-judge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, transcript }),
      });
      const data = await res.json() as PFJudgeResult;
      setResult(data);
    } catch {
      setResult(null);
    }
    setPhase('results');
  }, [topic]);

  if (phase === 'setup') {
    return <SetupScreen onStart={handleStart} />;
  }

  if (phase === 'debate') {
    return (
      <DebateScreen
        topic={topic}
        side={side}
        speaker={speaker}
        onFinish={handleFinish}
      />
    );
  }

  if (phase === 'judging') {
    return (
      <main className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center font-sans text-white">
        <div className="text-center flex flex-col items-center gap-4">
          <div className="w-14 h-14 rounded-full border-4 border-blue-800 border-t-blue-400 animate-spin" />
          <p className="text-slate-300 font-medium">Judge is reviewing the round…</p>
          <p className="text-slate-500 text-sm">Reading all speeches and crossfire</p>
        </div>
      </main>
    );
  }

  return (
    <ResultsScreen
      result={result}
      userSide={side}
      userSpeaker={speaker}
      topic={topic}
      speeches={speeches}
      onRestart={() => setPhase('setup')}
    />
  );
}
