/**
 * PlaceReady AI voice-interview agent worker.
 *
 * Registers with LiveKit (Cloud) under the agent name "pr-interviewer" and serves EXPLICIT
 * dispatches only — the PlaceReady backend creates a room + dispatch per interview session and puts
 * `{ session_id }` in the dispatch metadata. The worker fetches the frozen session contract (system
 * prompt, model, time budget) from the backend, runs the Deepgram STT → LLM → Deepgram TTS voice
 * loop, streams the transcript back, enforces the wall clock (wrap-up at T−60s, hard stop at T),
 * ends the interview the instant the student leaves (no resume), and reports completion so the
 * backend scores the interview.
 *
 * Run:  npm run dev   (from placeready/agent — needs .env with LiveKit/Deepgram/LLM keys)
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
import * as silero from '@livekit/agents-plugin-silero';
import { RoomEvent } from '@livekit/rtc-node';
import { config as loadDotenv } from 'dotenv';
import { backend, type SessionContext, type TranscriptTurn } from './backend-client.js';

loadDotenv();

export const AGENT_NAME = 'pr-interviewer';
const WRAP_UP_BEFORE_MS = 60_000; // start closing the interview this long before ends_at
const HARD_STOP_GOODBYE =
  'We are out of time, so we will stop here. Thank you for taking this interview — the placement cell will share your results. Goodbye!';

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

    const session = new voice.AgentSession({
      stt: new deepgram.STT({ model: 'nova-3' }),
      llm: buildLlm(snapshot),
      tts: new deepgram.TTS({ model: 'aura-2-asteria-en' }),
      vad: await silero.VAD.load(),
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
        session.say(HARD_STOP_GOODBYE, { allowInterruptions: false });
        // Give the goodbye a moment to play out before tearing the room down.
        await new Promise((r) => setTimeout(r, 12_000));
      } catch {
        /* best-effort goodbye */
      }
      void finish('timeout');
    }, Math.max(0, endsAt - Date.now()));

    const agent = new voice.Agent({ instructions: snapshot.system_prompt });
    await session.start({ agent, room: ctx.room });

    // Kick off the greeting + first question (the FLOW section of the system prompt drives it).
    session.generateReply();
  },
});

cli.runApp(
  new WorkerOptions({
    agent: fileURLToPath(import.meta.url),
    agentName: AGENT_NAME, // explicit dispatch only — the backend dispatches per session
  }),
);
