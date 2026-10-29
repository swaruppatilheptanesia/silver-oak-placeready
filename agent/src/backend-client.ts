/**
 * Minimal HTTP client for the PlaceReady backend's /api/pr/agent/* surface. Auth is the shared
 * secret header (x-pr-agent-key) — no JWT. All calls address a session by uuid.
 */

const BASE_URL = (process.env.PR_BACKEND_URL ?? 'http://localhost:4100/api').replace(/\/$/, '');
const AGENT_KEY = process.env.PR_AGENT_SHARED_SECRET ?? '';

export interface SessionContext {
  id: string;
  status: string;
  ends_at: string;
  room_name: string;
  config_snapshot: {
    model: string;
    provider: 'openai' | 'anthropic' | 'sarvam';
    /** Batch F — BCP-47 interview language (e.g. 'hi-IN'); absent on sessions from before Batch F. */
    language?: string;
    system_prompt: string;
    time_min: number;
    max_turns: number;
    candidate_name: string;
  };
}

export interface TranscriptTurn {
  role: 'interviewer' | 'candidate';
  text: string;
  ts?: number;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE_URL}/pr/agent${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-pr-agent-key': AGENT_KEY },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Backend ${method} ${path} failed: ${res.status} ${text.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

export const backend = {
  getContext: (sessionId: string) => call<SessionContext>('GET', `/sessions/${sessionId}/context`),
  activate: (sessionId: string) => call<{ success: boolean }>('POST', `/sessions/${sessionId}/activate`),
  appendTranscript: (sessionId: string, turns: TranscriptTurn[]) =>
    call<{ success: boolean }>('POST', `/sessions/${sessionId}/transcript`, { turns }),
  complete: (
    sessionId: string,
    payload: { transcript: TranscriptTurn[]; duration_sec?: number; reason: 'finished' | 'disconnect' | 'timeout' | 'error' },
  ) => call<{ success: boolean }>('POST', `/sessions/${sessionId}/complete`, payload),
};
