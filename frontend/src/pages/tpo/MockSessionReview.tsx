import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Mic, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  mockService,
  prMediaSrc,
  type MockRubricItem,
  type MockSegment,
  type MockSessionAnswer,
  type MockSessionDetail,
} from "@/services/placereadyService";
import { cn } from "@/lib/utils";

/* ---------------- shared helpers (also used by MockPage) ---------------- */

export function relTime(iso?: string | null) {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/** Session status → label / chip tone (in_progress is not reviewable yet). */
export function sessionLabel(status: string): string {
  return status === "reviewed" ? "Reviewed" : status === "submitted" ? "Awaiting review" : "In progress";
}
export function sessionTone(status: string): string {
  if (status === "reviewed") return "bg-[hsl(var(--primary)/0.12)] text-primary";
  if (status === "submitted") return "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]";
  return "bg-muted text-muted-foreground";
}

/** "1 video · 4 questions" for a single-video session, "3 answers" for an older per-question one. */
export function sessionContent(s: { has_video: boolean; question_count: number; answer_count: number }) {
  return s.has_video
    ? `1 video · ${s.question_count} question${s.question_count === 1 ? "" : "s"}`
    : `${s.answer_count} answer${s.answer_count === 1 ? "" : "s"}`;
}

const fmtSec = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const AMBER = "hsl(38 92% 50%)";
const ORANGE = "hsl(25 95% 53%)";

/** The 4 readiness bands of a mock-interview score (0–100). */
const BANDS = [
  { min: 0, label: "Not Ready Yet", range: "0–39%", desc: "Significant improvement needed — start with the basics.", color: "hsl(var(--destructive))" },
  { min: 40, label: "Needs Practice", range: "40–59%", desc: "Core gaps remain — practise and re-attempt.", color: AMBER },
  { min: 60, label: "Almost Ready", range: "60–79%", desc: "Close — polish the focus area below.", color: "hsl(var(--chart-3))" },
  { min: 80, label: "Interview Ready", range: "80–100%", desc: "Strong across the rubric — ready for real interviews.", color: "hsl(var(--primary))" },
];
const bandIndex = (pct: number) => (pct >= 80 ? 3 : pct >= 60 ? 2 : pct >= 40 ? 1 : 0);

/** Chip colour for a 1–10 score. */
function scoreColor(n: number) {
  if (n <= 2) return "hsl(var(--destructive))";
  if (n <= 4) return ORANGE;
  if (n <= 6) return AMBER;
  if (n <= 8) return "hsl(var(--chart-3))";
  return "hsl(var(--primary))";
}

const GUIDELINES = [
  "Score against the question asked and the performance shown.",
  "Use the same standard for technical and non-technical questions.",
  "Judge knowledge by accuracy and relevance, not fluency or confidence.",
  "Give evidence-based scores with constructive feedback.",
  "Allow for audio/video quality limits (and tick the box below when they applied).",
];

/* ---------------- Session review ---------------- */

export function SessionReview({ sid, onBack }: { sid: string; onBack: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["pr", "mock-session", sid], queryFn: () => mockService.getSession(sid) });
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["pr", "mock-session", sid] });
    qc.invalidateQueries({ queryKey: ["pr", "mock-sessions"] });
    qc.invalidateQueries({ queryKey: ["pr", "mock-interviews"] });
  };

  return (
    <>
      <button onClick={onBack} className="mb-3.5 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground"><ArrowLeft size={15} /> All sessions</button>
      {isLoading || !data ? (
        <div className="rounded-[15px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading session…</div>
      ) : (
        <ReviewBody key={data.id} data={data} onDone={() => { invalidate(); onBack(); }} invalidate={invalidate} />
      )}
    </>
  );
}

function ReviewBody({ data, onDone, invalidate }: { data: MockSessionDetail; onDone: () => void; invalidate: () => void }) {
  const reviewed = data.status === "reviewed";
  const inProgress = data.status === "in_progress";
  const single = data.mode === "single_video";

  // Rubric scores: the saved ones once reviewed, else the reviewer's picks.
  const [scores, setScores] = useState<Record<string, number>>(() =>
    Object.fromEntries(data.rubric.filter((r) => r.score != null).map((r) => [r.key, r.score as number])),
  );
  const [feedback, setFeedback] = useState(data.feedback ?? "");
  const [avLimited, setAvLimited] = useState(data.av_limited);

  const reviewMut = useMutation({
    mutationFn: () => mockService.reviewSession(data.id, { rubric: scores, feedback: feedback.trim() || undefined, av_limited: avLimited }),
    onSuccess: (r) => { toast.success(r.readiness_updated ? "Review submitted — readiness updated" : "Review submitted"); onDone(); },
    onError: (e: Error) => toast.error(e.message),
  });

  // Player position (single-video sessions).
  const videoRef = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  const segs = data.segments;
  const total = data.duration_sec || segs[segs.length - 1]?.end_sec || 0;
  const activeIdx = segs.length ? Math.max(0, segs.findIndex((s, i) => t >= s.start_sec && (t < s.end_sec || i === segs.length - 1))) : -1;
  const seek = (sec: number) => {
    const v = videoRef.current;
    const to = Math.max(0, Math.min(Math.max(total - 0.1, 0), sec));
    setT(to);
    if (v) {
      v.currentTime = to;
      void v.play().catch(() => undefined);
    }
  };

  const initials = data.student.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

  return (
    <>
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-[15px] border border-border bg-card p-[18px] shadow-sm">
        <div className="flex min-w-[240px] items-center gap-3.5">
          <span className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-full bg-primary text-[17px] font-bold text-primary-foreground">{initials}</span>
          <div>
            <div className="font-serif text-[22px] font-semibold leading-tight text-foreground">{data.student.name}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">{[data.student.roll, data.student.branch].filter(Boolean).join(" · ")}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {data.interview.name} · {data.question_count} question{data.question_count === 1 ? "" : "s"} · {single ? "1 video" : `${data.answers.length} recorded answer${data.answers.length === 1 ? "" : "s"}`}
            </div>
          </div>
        </div>
        <div className="flex-none text-right">
          <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold uppercase tracking-wide", sessionTone(data.status))}>{sessionLabel(data.status)}</span>
          <div className="mt-2 font-mono text-[11.5px] text-muted-foreground">
            {[data.attempt_no > 1 ? `Attempt ${data.attempt_no}` : "", data.submitted_at ? `submitted ${relTime(data.submitted_at)}` : ""].filter(Boolean).join(" · ")}
          </div>
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        {/* Left: the video (or the legacy per-answer clips) + readiness */}
        <div className={cn("flex flex-col gap-4", single && "lg:sticky lg:top-4")}>
          {single ? (
            <div className="rounded-[15px] border border-border bg-card p-4 shadow-sm">
              <div className="relative aspect-video overflow-hidden rounded-[12px] bg-[hsl(150_22%_13%)]">
                {data.video_url ? (
                  <video
                    ref={videoRef}
                    controls
                    playsInline
                    preload="metadata"
                    src={prMediaSrc(data.video_url)}
                    onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
                    onSeeked={(e) => setT(e.currentTarget.currentTime)}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[12px] text-white/70">No recording</div>
                )}
                {activeIdx >= 0 && (
                  <div className="pointer-events-none absolute left-2.5 top-2.5 max-w-[80%] truncate rounded-full bg-black/55 px-3 py-1 text-[12px] text-white backdrop-blur">
                    #{activeIdx + 1} · {segs[activeIdx].prompt}
                  </div>
                )}
              </div>
              <SegmentBar segments={segs} t={t} activeIdx={activeIdx} onSeek={seek} />
              <div className="mt-2 flex justify-between gap-3 text-[11px] text-muted-foreground">
                <span>One continuous recording. Each segment is one question, in the order the student saw them — click to jump.</span>
                <span className="flex-none font-mono">{fmtSec(t)} / {fmtSec(total)}</span>
              </div>
            </div>
          ) : (
            <LegacyAnswers data={data} reviewed={reviewed} invalidate={invalidate} />
          )}
          <ReadinessCard rubric={data.rubric} scores={scores} saved={reviewed ? data.overall_score : null} />
        </div>

        {/* Right: questions + scoring */}
        <div className="flex flex-col gap-4">
          {single && (
            <div className="rounded-[15px] border border-border bg-card p-4 shadow-sm">
              <div className="mb-1 text-[13.5px] font-bold text-foreground">Questions <span className="font-normal text-muted-foreground">· in the order shown to the student</span></div>
              {segs.map((s, i) => (
                <button
                  key={s.question_id}
                  onClick={() => seek(s.start_sec)}
                  className={cn("flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2.5 text-left transition-colors hover:bg-accent", i === activeIdx && "bg-[hsl(var(--primary)/0.1)]")}
                >
                  <span className="flex-none rounded-full bg-[hsl(var(--primary)/0.12)] px-2 py-0.5 font-mono text-[11px] font-bold text-primary">#{i + 1}</span>
                  <span className="flex-1 text-[13.5px] leading-snug text-foreground">{s.prompt}</span>
                  <span className="flex-none whitespace-nowrap font-mono text-[11px] text-muted-foreground">{fmtSec(s.start_sec)}–{fmtSec(s.end_sec)}</span>
                </button>
              ))}
            </div>
          )}

          {inProgress ? (
            <div className="rounded-[14px] border border-dashed border-border bg-card p-4 text-[12.5px] text-muted-foreground">The student is still recording — you can review once they submit.</div>
          ) : (
            <div className="rounded-[15px] border border-border bg-card p-4 shadow-sm">
              <div className="text-[13.5px] font-bold text-foreground">Score this video</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                {reviewed
                  ? `Reviewed${data.reviewed_by_name ? ` by ${data.reviewed_by_name}` : ""}${data.reviewed_at ? ` · ${new Date(data.reviewed_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}.`
                  : "One rating per criterion for the whole video. Overall readiness is calculated automatically."}
              </div>
              {reviewed && data.rubric.every((c) => c.score == null) ? (
                <div className="mt-3 rounded-[10px] bg-[hsl(var(--muted)/0.35)] px-3 py-2.5 text-[12.5px] text-muted-foreground">
                  Scored {data.overall_score ?? "–"}/100 with the earlier single rating, before the rubric was introduced.
                </div>
              ) : data.rubric.map((c, i) => (
                <RubricRow key={c.key} no={i + 1} item={c} value={scores[c.key]} readOnly={reviewed} onPick={(n) => setScores((p) => ({ ...p, [c.key]: n }))} />
              ))}
              <div className="mt-4 border-t border-border pt-3.5">
                {reviewed ? (
                  <>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Overall feedback</div>
                    <div className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-foreground">{data.feedback || "No feedback written."}</div>
                    {data.av_limited && <div className="mt-2 text-[12px] text-muted-foreground">Audio/video quality limited this assessment.</div>}
                  </>
                ) : (
                  <>
                    <textarea
                      value={feedback}
                      onChange={(e) => setFeedback(e.target.value)}
                      maxLength={4000}
                      placeholder="Overall feedback — evidence-based, constructive points for improvement…"
                      className="min-h-[84px] w-full resize-y rounded-[12px] border-[1.5px] border-input bg-card px-3 py-2.5 text-[13px] text-foreground outline-none focus:border-primary"
                    />
                    <label className="mt-2 flex items-center gap-2 text-[12px] text-muted-foreground">
                      <input type="checkbox" checked={avLimited} onChange={(e) => setAvLimited(e.target.checked)} className="h-3.5 w-3.5 accent-[hsl(var(--primary))]" />
                      Audio/video quality limited this assessment
                    </label>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button
                        onClick={() => reviewMut.mutate()}
                        disabled={Object.keys(scores).length < data.rubric.length || reviewMut.isPending}
                        className="flex h-[42px] items-center gap-2 rounded-full bg-primary px-5 text-[13px] font-semibold text-primary-foreground shadow-sm disabled:cursor-not-allowed disabled:opacity-45"
                      >{reviewMut.isPending && <Loader2 size={15} className="animate-spin" />} Submit review</button>
                      <span className="text-[12px] text-muted-foreground">
                        {Object.keys(scores).length === data.rubric.length ? "All scores filled ✓" : `${Object.keys(scores).length}/${data.rubric.length} scores filled`}
                      </span>
                    </div>
                    <div className="mt-2 text-[11.5px] text-muted-foreground">
                      {data.interview.drive_id ? "Drive stage — this score decides the stage (against its gate) and feeds the student's Communication readiness." : "Practice — the score is shared with the student but does not change readiness."}
                    </div>
                  </>
                )}
                <details className="mt-3 text-[12px] text-muted-foreground">
                  <summary className="cursor-pointer select-none font-semibold">Evaluation guidelines</summary>
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-5">{GUIDELINES.map((g) => <li key={g}>{g}</li>)}</ul>
                </details>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** Clickable bar of the video's question segments, each sized by its length, filling as it plays. */
function SegmentBar({ segments, t, activeIdx, onSeek }: { segments: MockSegment[]; t: number; activeIdx: number; onSeek: (sec: number) => void }) {
  return (
    <div className="mt-3 flex h-2.5 gap-1">
      {segments.map((s, i) => {
        const len = Math.max(1, s.end_sec - s.start_sec);
        const fill = Math.max(0, Math.min(1, (t - s.start_sec) / len));
        return (
          <button
            key={s.question_id}
            title={`#${i + 1} · ${s.prompt}`}
            aria-label={`Question ${i + 1}, ${fmtSec(s.start_sec)} to ${fmtSec(s.end_sec)}`}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onSeek(s.start_sec + ((e.clientX - r.left) / Math.max(1, r.width)) * len);
            }}
            style={{ flex: len }}
            className={cn("relative min-w-[10px] overflow-hidden rounded-full bg-[hsl(var(--muted)/0.6)]", i === activeIdx && "ring-2 ring-primary ring-offset-1 ring-offset-card")}
          >
            <span className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${fill * 100}%` }} />
          </button>
        );
      })}
    </div>
  );
}

/** One rubric criterion: header strip + 1–10 chips. */
function RubricRow({ no, item, value, readOnly, onPick }: { no: number; item: MockRubricItem; value: number | undefined; readOnly: boolean; onPick: (n: number) => void }) {
  return (
    <div className="mt-3.5">
      <div className="flex items-center gap-2 rounded-[10px] bg-[hsl(var(--primary)/0.08)] px-2.5 py-2 text-[12.5px] font-bold text-primary">
        <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-primary text-[11px] text-primary-foreground">{no}</span>
        <span className="flex-none">{item.label}</span>
        <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-muted-foreground">{item.hint}</span>
        <span className="flex-none font-mono text-[12px]">{value ? `${value}/10` : "–"}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label={item.label}>
        {Array.from({ length: 10 }, (_, k) => k + 1).map((n) => {
          const sel = value === n;
          return (
            <button
              key={n}
              role="radio"
              aria-checked={sel}
              disabled={readOnly}
              onClick={() => onPick(n)}
              style={sel ? { background: scoreColor(n), borderColor: scoreColor(n) } : undefined}
              className={cn(
                "h-7 w-7 rounded-[7px] border font-mono text-[12px] font-semibold transition-all",
                sel ? "-translate-y-px text-white shadow-md" : "border-border bg-[hsl(var(--muted)/0.35)] text-foreground",
                !readOnly && !sel && "hover:border-primary",
                readOnly && !sel && "opacity-50",
              )}
            >{n}</button>
          );
        })}
      </div>
    </div>
  );
}

/** Overall readiness from the rubric: ring + band, strongest / focus, total, rating, band scale. */
function ReadinessCard({ rubric, scores, saved }: { rubric: MockRubricItem[]; scores: Record<string, number>; saved: number | null }) {
  const vals = rubric.map((c) => scores[c.key] ?? 0);
  const complete = rubric.length > 0 && vals.every((v) => v > 0);
  const total = vals.reduce((a, b) => a + b, 0);
  const pct = saved ?? (complete ? Math.round((total / (rubric.length * 10)) * 100) : null);
  const band = pct == null ? null : BANDS[bandIndex(pct)];
  const strongest = complete ? rubric[vals.indexOf(Math.max(...vals))] : null;
  const focus = complete ? rubric[vals.indexOf(Math.min(...vals))] : null;

  return (
    <div className="rounded-[15px] border border-border bg-card p-4 shadow-sm">
      <div className="mb-2.5 text-[13.5px] font-bold text-foreground">Overall readiness</div>
      <div className="flex items-center gap-4 rounded-[14px] bg-[hsl(var(--primary)/0.08)] p-3.5">
        <div
          className="relative flex h-[86px] w-[86px] flex-none items-center justify-center rounded-full transition-[background]"
          style={{ background: `conic-gradient(${band?.color ?? "hsl(var(--muted))"} ${(pct ?? 0) * 3.6}deg, hsl(var(--muted) / 0.45) 0deg)` }}
        >
          <div className="flex h-[70px] w-[70px] flex-col items-center justify-center rounded-full bg-card">
            <span className="font-mono text-[19px] font-bold leading-none text-foreground">{pct == null ? "–" : `${pct}%`}</span>
            <span className="mt-0.5 text-[9px] font-bold tracking-[0.08em] text-muted-foreground">READY</span>
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-[11.5px] text-muted-foreground">Overall readiness</div>
          <div className="font-serif text-[21px] font-semibold leading-tight" style={band ? { color: band.color } : undefined}>{band?.label ?? "Not scored yet"}</div>
          <div className="text-[12px] text-muted-foreground">{band?.desc ?? "Score all criteria to see readiness"}</div>
        </div>
      </div>
      {strongest && focus && (
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <div className="rounded-[10px] bg-[hsl(var(--muted)/0.35)] px-3 py-2 text-[12px] font-semibold text-foreground"><span className="block text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Strongest</span>{strongest.label} · {scores[strongest.key]}</div>
          <div className="rounded-[10px] bg-[hsl(var(--muted)/0.35)] px-3 py-2 text-[12px] font-semibold text-foreground"><span className="block text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Focus on</span>{focus.label} · {scores[focus.key]}</div>
        </div>
      )}
      <div className="mt-3 flex items-baseline justify-between">
        <div><div className="text-[11.5px] text-muted-foreground">Total</div><div className="font-serif text-[26px] font-semibold text-primary">{complete ? total : "–"}/{rubric.length * 10}</div></div>
        <div className="text-right"><div className="text-[11.5px] text-muted-foreground">Overall rating</div><div className="font-serif text-[26px] font-semibold text-primary">{complete ? (total / rubric.length).toFixed(1) : pct != null ? (pct / 10).toFixed(1) : "–"}/10</div></div>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[hsl(var(--muted)/0.6)]">
        <div
          className="h-full transition-[width] duration-500"
          style={{ width: `${pct ?? 0}%`, background: `linear-gradient(90deg, hsl(var(--destructive)), ${AMBER}, hsl(var(--primary)))` }}
        />
      </div>
      <div className="mt-2.5 grid grid-cols-4 gap-1.5">
        {BANDS.map((b, i) => {
          const on = band != null && bandIndex(pct ?? 0) === i;
          return (
            <div
              key={b.label}
              style={{ borderTopColor: b.color, ...(on ? { background: b.color } : {}) }}
              className={cn("rounded-[8px] border-t-[3px] px-1 py-1.5 text-center text-[10px] leading-snug transition-all", on ? "-translate-y-0.5 text-white shadow-md" : "bg-[hsl(var(--muted)/0.35)] text-muted-foreground")}
            >
              <b className="block text-[10.5px]">{b.label}</b>{b.range}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Sessions recorded per question by older app builds: one clip per answer, with per-answer comments. */
function LegacyAnswers({ data, reviewed, invalidate }: { data: MockSessionDetail; reviewed: boolean; invalidate: () => void }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [toDelete, setToDelete] = useState<string | null>(null);
  const commentMut = useMutation({
    mutationFn: ({ answerId, body }: { answerId: string; body: string }) => mockService.addComment(data.id, { answer_id: answerId, body }),
    onSuccess: (_r, v) => { setDrafts((p) => ({ ...p, [v.answerId]: "" })); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const delMut = useMutation({
    mutationFn: (cid: string) => mockService.deleteComment(data.id, cid),
    onSuccess: () => { toast.success("Comment removed"); setToDelete(null); invalidate(); },
    onError: (e: Error) => { toast.error(e.message); setToDelete(null); },
  });

  if (data.answers.length === 0) {
    return <div className="rounded-[15px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">This student hasn't recorded anything yet.</div>;
  }
  return (
    <div className="flex flex-col gap-3.5">
      {data.answers.map((a: MockSessionAnswer, i) => (
        <div key={a.id} className="rounded-[15px] border border-border bg-card p-4 shadow-sm">
          <div className="flex items-baseline gap-2.5"><span className="flex-none font-mono text-[11.5px] font-bold text-primary">Q{i + 1}</span><span className="flex-1 text-sm leading-snug text-foreground">{a.prompt}</span></div>
          <div className="mt-3 flex flex-wrap gap-4">
            {a.media_url && a.media_kind === "audio" ? (
              <div className="flex w-[240px] flex-none flex-col justify-center gap-3 rounded-[13px] bg-[hsl(150_22%_13%)] p-4">
                <div className="flex items-center gap-2 text-[12px] font-semibold text-white/85"><Mic size={14} /> Audio answer{a.duration_sec ? ` · ${fmtSec(a.duration_sec)}` : ""}</div>
                <audio controls preload="metadata" src={prMediaSrc(a.media_url)} className="w-full" />
              </div>
            ) : (
              <div className="relative aspect-[3/4] w-[170px] flex-none overflow-hidden rounded-[13px] bg-[hsl(150_22%_13%)]">
                {a.media_url ? <video controls playsInline src={prMediaSrc(a.media_url)} className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-[11.5px] text-white/70">No recording</div>}
              </div>
            )}
            <div className="flex min-w-[200px] flex-1 flex-col gap-2.5">
              {a.comments.map((c) => (
                <div key={c.id} className="group border-l-2 border-primary py-0.5 pl-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11.5px] font-bold text-primary">{c.author_name ?? "Staff"} · {relTime(c.created_at)}</div>
                    {!reviewed && <button onClick={() => setToDelete(c.id)} className="text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"><Trash2 size={13} /></button>}
                  </div>
                  <div className="mt-0.5 text-[13px] leading-relaxed text-foreground">{c.body}</div>
                </div>
              ))}
              {!reviewed && (
                <>
                  <textarea value={drafts[a.id] ?? ""} onChange={(e) => setDrafts((p) => ({ ...p, [a.id]: e.target.value }))} placeholder="Comment on this answer…"
                    className="min-h-[64px] w-full resize-y rounded-[12px] border-[1.5px] border-input bg-card px-3 py-2 text-[13px] text-foreground outline-none" />
                  <div>
                    <button disabled={!(drafts[a.id] ?? "").trim() || commentMut.isPending} onClick={() => commentMut.mutate({ answerId: a.id, body: (drafts[a.id] ?? "").trim() })}
                      className="h-8 rounded-full bg-primary px-4 text-[12px] font-semibold text-primary-foreground disabled:opacity-50">Post comment</button>
                  </div>
                </>
              )}
              {reviewed && a.comments.length === 0 && <div className="text-[12.5px] text-muted-foreground">No comments on this answer.</div>}
            </div>
          </div>
        </div>
      ))}
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Remove comment?"
        description="This comment will be permanently deleted."
        confirmLabel="Remove"
        destructive
        loading={delMut.isPending}
        onConfirm={() => toDelete && delMut.mutate(toDelete)}
      />
    </div>
  );
}
