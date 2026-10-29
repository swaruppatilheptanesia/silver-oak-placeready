/**
 * PlaceReady AI voice-interview agent worker.
 *
 * Registers with LiveKit (Cloud) under the agent name "pr-interviewer" and serves EXPLICIT
 * dispatches only — the PlaceReady backend creates a room + dispatch per interview session and puts
 * `{ session_id }` in the dispatch metadata. The worker fetches the frozen session contract (system
 * prompt, model, language, time budget) from the backend, runs the STT → LLM → TTS voice loop
 * (Sarvam AI for Indian-accent English + Indian languages — Batch F; Deepgram kept as a fallback via
 * PR_VOICE_PROVIDER), streams the transcript back, enforces the wall clock (wrap-up at T−60s, hard stop at T),
 * ends the interview the instant the student leaves (no resume), and reports completion so the
 * backend scores the interview.
 *
 * Run:  npm run dev   (from placeready/agent — needs .env with LiveKit/Sarvam/LLM keys)
 */
import { fileURLToPath } from 'node:url';
import {
  AgentSessionEventTypes,
  type CloseEvent,
  type ConversationItemAddedEvent,
  type JobContext,
  WorkerOptions,
  cli,
  defineAgent,
  llm,
  voice,
} from '@livekit/agents';
import * as deepgram from '@livekit/agents-plugin-deepgram';
import * as openai from '@livekit/agents-plugin-openai';
import * as sarvam from '@livekit/agents-plugin-sarvam';
import * as silero from '@livekit/agents-plugin-silero';
import { RoomEvent } from '@livekit/rtc-node';
import { config as loadDotenv } from 'dotenv';
import { backend, type SessionContext, type TranscriptTurn } from './backend-client.js';

loadDotenv();

export const AGENT_NAME = 'pr-interviewer';
const WRAP_UP_BEFORE_MS = 60_000; // start closing the interview this long before ends_at
// Spoken when the clock runs out (Batch F: in the interview language; other languages fall back to English).
const HARD_STOP_GOODBYE: Record<string, string> = {
  'en-IN':
    'We are out of time, so we will stop here. Thank you for taking this interview — the placement cell will share your results. Goodbye!',
  'hi-IN': 'हमारा समय समाप्त हो गया है, इसलिए हम यहीं रुकेंगे। इस इंटरव्यू के लिए धन्यवाद — प्लेसमेंट सेल आपको परिणाम बताएगा। नमस्ते!',
  'gu-IN': 'આપણો સમય પૂરો થઈ ગયો છે, એટલે આપણે અહીં અટકીશું. આ ઇન્ટરવ્યૂ માટે આભાર — પ્લેસમેન્ટ સેલ તમને પરિણામ જણાવશે. આવજો!',
};
const DEFAULT_LANGUAGE = 'en-IN';
// Synthetic user turn for the kickoff reply (see entry). Bracketed stage direction, in the session language so the
// model stays in it. Never committed to the conversation, so it never reaches the transcript or captions.
const KICKOFF_PROMPT: Record<string, string> = {
  'en-IN':
    '(The candidate has just joined the call and is listening. Greet them, introduce the interview briefly, and ask your first question.)',
  'hi-IN': '(उम्मीदवार अभी-अभी कॉल में शामिल हुआ है और सुन रहा है। उनका अभिवादन करें, इंटरव्यू का संक्षिप्त परिचय दें, और अपना पहला प्रश्न पूछें।)',
  'gu-IN': '(ઉમેદવાર હમણાં જ કૉલમાં જોડાયા છે અને સાંભળી રહ્યા છે. તેમનું અભિવાદન કરો, ઇન્ટરવ્યૂનો ટૂંકો પરિચય આપો, અને તમારો પહેલો પ્રશ્ન પૂછો.)',
};

/**
 * Voice pipeline (Batch F — SR 24/25). Sarvam: Saaras STT in the session language with code-mix handling
 * (Hinglish / Gujlish answers) + Bulbul TTS with one fixed Indian voice that speaks every supported language.
 * PR_VOICE_PROVIDER=deepgram restores the previous English-only pipeline.
 */
function buildVoice(language: string) {
  if ((process.env.PR_VOICE_PROVIDER ?? 'sarvam') === 'deepgram') {
    return {
      stt: new deepgram.STT({ model: 'nova-3', language: 'en-IN' }),
      tts: new deepgram.TTS({ model: 'aura-2-asteria-en' }),
    };
  }
  // bulbul:v4-flash is cheaper but not in the plugin's type list yet — allow it via env (cast), default v3.
  const ttsModel = (process.env.SARVAM_TTS_MODEL || 'bulbul:v3') as 'bulbul:v3';
  return {
    stt: new sarvam.STT({ model: 'saaras:v3', languageCode: language, mode: 'codemix', flushSignal: true }),
    tts: new sarvam.TTS({ model: ttsModel, speaker: process.env.SARVAM_TTS_SPEAKER || 'shubh', targetLanguageCode: language }),
  };
}

function parseSessionId(ctx: JobContext): string | null {
  for (const raw of [ctx.job.metadata, ctx.room.metadata]) {
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as { session_id?: string };
      if (parsed.session_id) return parsed.session_id;
    } catch {
      /* not JSON — ignore */
    }
  }
  return null;
}

// Claude runs through the OpenAI plugin against Anthropic's OpenAI-compatible endpoint. The dedicated
// @livekit/agents-plugin-anthropic (bundles @anthropic-ai/sdk 0.33) turns a mid-stream interruption
// into a fatal, non-retryable APIConnectionError that closes the whole AgentSession.
// The OpenAI plugin sends `tools: []` when the agent has no function tools; OpenAI accepts that but
// Anthropic's endpoint rejects it (400 "tools: List should have at least 1 item"), so the empty list
// is overridden via extra_body (merged last into the request; undefined keys are not serialized).
class AnthropicCompatLLM extends openai.LLM {
  override chat(opts: Parameters<openai.LLM['chat']>[0]) {
    const tools = opts.toolCtx ? Object.keys(llm.toToolContext(opts.toolCtx).functionTools ?? {}) : [];
    if (tools.length > 0) return super.chat(opts);
    const extra = (opts.extraKwargs ?? {}) as Record<string, unknown>;
    const extraBody = (extra.extra_body ?? {}) as Record<string, unknown>;
    return super.chat({ ...opts, extraKwargs: { ...extra, extra_body: { ...extraBody, tools: undefined } } });
  }
}

function buildLlm(snapshot: SessionContext['config_snapshot']) {
  if (snapshot.provider === 'sarvam') {
    // Sarvam's chat API is OpenAI-compatible (Batch F). Sarvam-105B thinks before every reply; 'low' (the minimum
    // Sarvam accepts) keeps that to a few tokens so the interviewer answers within a second instead of going silent.
    return new openai.LLM({
      model: snapshot.model,
      baseURL: 'https://api.sarvam.ai/v1',
      apiKey: process.env.SARVAM_API_KEY,
      reasoningEffort: 'low',
    });
  }
  if (snapshot.provider === 'anthropic') {
    return new AnthropicCompatLLM({
      model: snapshot.model,
      baseURL: 'https://api.anthropic.com/v1/',
      apiKey: process.env.ANTHROPIC_API_KEY,
    });
  }
  return new openai.LLM({ model: snapshot.model });
}

export default defineAgent({
  // Load the VAD model once per worker process, before any job, so the student doesn't wait for it after joining.
  prewarm: async (proc) => {
    proc.userData.vad = await silero.VAD.load();
  },
  entry: async (ctx: JobContext) => {
    await ctx.connect();

    const sessionId = parseSessionId(ctx);
    if (!sessionId) {
      console.error('No session_id in job/room metadata — nothing to serve');
      ctx.shutdown('missing session_id');
      return;
    }

    const context = await backend.getContext(sessionId);
    if (!['created', 'active'].includes(context.status)) {
      console.warn(`Session ${sessionId} is ${context.status} — not serving`);
      ctx.shutdown('session not live');
      return;
    }
    const snapshot = context.config_snapshot;
    const endsAt = new Date(context.ends_at).getTime();

    // The student joining is what consumes the attempt — wait for them before anything speaks.
    await ctx.waitForParticipant();
    const startedAt = Date.now();
    await backend.activate(sessionId).catch((err) => console.error('activate failed', err));

    const language = snapshot.language || DEFAULT_LANGUAGE;
    const session = new voice.AgentSession({
      ...buildVoice(language),
      llm: buildLlm(snapshot),
      vad: (ctx.proc.userData.vad as silero.VAD | undefined) ?? (await silero.VAD.load()),
      // LiveKit's cloud turn detector understands English and Hindi; other Indian languages use plain VAD turns.
      ...(['en-IN', 'hi-IN'].includes(language) ? {} : { turnDetection: 'vad' as const }),
    });

    // --- Transcript relay (incremental, serialized, best-effort) ---
    const transcript: TranscriptTurn[] = [];
    let sendChain: Promise<unknown> = Promise.resolve();
    session.on(AgentSessionEventTypes.ConversationItemAdded, (ev: ConversationItemAddedEvent) => {
      const item = ev.item;
      if (!('role' in item)) return;
      const text = (item as { textContent?: string }).textContent?.trim();
      if (!text) return;
      const turn: TranscriptTurn = {
        role: item.role === 'assistant' ? 'interviewer' : 'candidate',
        text,
        ts: Date.now(),
      };
      transcript.push(turn);
      sendChain = sendChain.then(() => backend.appendTranscript(sessionId, [turn]).catch(() => {}));
    });

    // --- Single-exit completion ---
    let finished = false;
    const finish = async (reason: 'finished' | 'disconnect' | 'timeout' | 'error') => {
      if (finished) return;
      finished = true;
      clearTimeout(wrapTimer);
      clearTimeout(stopTimer);
      try {
        await backend.complete(sessionId, {
          transcript,
          duration_sec: Math.round((Date.now() - startedAt) / 1000),
          reason,
        });
      } catch (err) {
        console.error('complete report failed', err);
      }
      try {
        await session.close();
      } catch {
        /* already closed */
      }
      ctx.shutdown(reason);
    };

    // --- Disconnect = end. No rejoin/resume: the moment the student leaves the room (back, app
    // closed/backgrounded, connection lost beyond LiveKit's own transparent reconnect) the interview
    // ends, the backend closes the room, and the attempt is used. What was said so far is scored.
    ctx.room.on(RoomEvent.ParticipantDisconnected, () => {
      void finish('disconnect');
    });

    // If the voice pipeline dies (provider error), don't leave the student talking to silence —
    // end the session; the backend treats reason 'error' as an infra failure (attempt not used).
    session.on(AgentSessionEventTypes.Close, (ev: CloseEvent) => {
      if (ev.error) console.error('AgentSession closed with error', ev.error);
      void finish(ev.reason === 'error' ? 'error' : 'finished');
    });

    // --- Wall clock: wrap-up at T−60s, hard stop + goodbye at T ---
    const wrapTimer = setTimeout(() => {
      if (finished) return;
      session.generateReply({
        instructions:
          'The interview time is nearly up. Do not ask a new question. Briefly thank the candidate, tell them the placement cell will share the results, and close the interview.',
      });
    }, Math.max(0, endsAt - WRAP_UP_BEFORE_MS - Date.now()));

    const stopTimer = setTimeout(async () => {
      if (finished) return;
      try {
        await session.interrupt({ force: true });
      } catch {
        /* nothing playing */
      }
      try {
        session.say(HARD_STOP_GOODBYE[language] ?? HARD_STOP_GOODBYE[DEFAULT_LANGUAGE], { allowInterruptions: false });
        // Give the goodbye a moment to play out before tearing the room down.
        await new Promise((r) => setTimeout(r, 12_000));
      } catch {
        /* best-effort goodbye */
      }
      void finish('timeout');
    }, Math.max(0, endsAt - Date.now()));

    const agent = new voice.Agent({ instructions: snapshot.system_prompt });
    await session.start({ agent, room: ctx.room });

    // Kick off the greeting + first question (the FLOW section of the system prompt drives it). The student has
    // joined but said nothing yet, and a system-only request is rejected by Claude and returns nothing from Sarvam —
    // so the kickoff goes through a one-off copy of the context carrying a synthetic user turn. Only the reply is
    // committed to the real conversation.
    const kickoff = agent.chatCtx.copy();
    kickoff.addMessage({ role: 'user', content: KICKOFF_PROMPT[language] ?? KICKOFF_PROMPT[DEFAULT_LANGUAGE] });
    session.generateReply({ chatCtx: kickoff });
  },
});

cli.runApp(
  new WorkerOptions({
    agent: fileURLToPath(import.meta.url),
    agentName: AGENT_NAME, // explicit dispatch only — the backend dispatches per session
  }),
);
