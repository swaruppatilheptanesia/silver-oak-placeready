import { useMemo, useState } from "react";
import { ArrowLeft, FileText } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import type { MockStudent } from "@/mock/fixtures";
import { cn } from "@/lib/utils";

function statusPill(status: string) {
  const s = status.toLowerCase();
  if (s.includes("track")) return "bg-[hsl(var(--primary)/0.12)] text-primary";
  if (s.includes("risk")) return "bg-[hsl(var(--secondary)/0.12)] text-secondary";
  return "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]";
}

const PILLARS: { k: keyof MockStudent["stages"]; l: string }[] = [
  { k: "training", l: "Training" },
  { k: "aptitude", l: "Aptitude" },
  { k: "technical", l: "Technical" },
  { k: "psychometric", l: "Psychometric" },
  { k: "voice", l: "Voice / AI rounds" },
];

const FOCUS_TEXT: Record<string, string> = {
  training: "Assign the foundational track and check completion weekly.",
  aptitude: "Schedule timed quantitative drills; review speed vs accuracy.",
  technical: "Pair-program on core DS/algorithms; revisit complexity analysis.",
  psychometric: "Discuss situational-judgement patterns; no re-test needed.",
  voice: "Run a mock HR round and coach on structure and intonation.",
};

export default function FacultyStudentDetail({ student, onBack }: { student: MockStudent; onBack: () => void }) {
  const st = student.stages;
  const [note, setNote] = useState("");
  const [notes, setNotes] = useState<{ id: string; text: string; when: string }[]>([]);

  const focus = useMemo(() => {
    return PILLARS.map((p) => ({ ...p, val: st[p.k] }))
      .sort((a, b) => a.val - b.val)
      .slice(0, 2)
      .map((p) => ({ label: p.l, val: p.val, text: FOCUS_TEXT[p.k] }));
  }, [st]);

  const addNote = () => {
    if (!note.trim()) return;
    setNotes((p) => [{ id: `n${Date.now()}`, text: note.trim(), when: "just now" }, ...p]);
    setNote("");
  };

  return (
    <PageContainer className="max-w-[1080px] pb-14">
      <button onClick={onBack} className="mb-3.5 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft size={15} /> Back to students
      </button>

      <div className="flex flex-wrap items-start justify-between gap-[22px]">
        <div className="flex items-center gap-[18px]">
          <div className="relative h-[84px] w-[84px] flex-none rounded-full" style={{ background: `conic-gradient(hsl(var(--primary)) ${student.readiness * 3.6}deg, hsl(var(--muted)/0.4) 0deg)` }}>
            <div className="absolute inset-[9px] flex flex-col items-center justify-center rounded-full bg-card">
              <div className="font-mono text-[22px] font-bold leading-none text-foreground">{student.readiness}</div>
              <div className="text-[9px] text-muted-foreground">/100</div>
            </div>
          </div>
          <div>
            <div className="font-serif text-[25px] font-semibold text-foreground">{student.name}</div>
            <div className="mt-[3px] text-[13.5px] text-muted-foreground">{student.college} College · {student.stream} · Batch {student.batch}</div>
            <div className="mt-[9px] flex items-center gap-2.5">
              <span className={cn("inline-flex items-center rounded-full px-2.5 py-[3px] text-[11px] font-semibold", statusPill(student.status))}>{student.status}</span>
              <span className="font-mono text-xs text-muted-foreground">{student.roll} · CGPA {student.cgpa}</span>
            </div>
          </div>
        </div>
        <a href="Employability Report.dc.html?viewer=faculty" className="inline-flex h-[42px] items-center gap-2 self-center rounded-[12px] border border-secondary bg-[hsl(var(--secondary)/0.06)] px-[18px] text-[13px] font-bold text-secondary no-underline">
          <FileText size={15} /> Employability Report →
        </a>
      </div>

      <div className="mt-[22px] grid grid-cols-1 items-start gap-[18px] lg:grid-cols-[1.35fr_1fr]">
        <div className="rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm">
          <div className="text-sm font-bold text-foreground">Performance by pillar</div>
          <p className="mb-[18px] mt-[5px] text-[12.5px] text-muted-foreground">Graded stages that make up this student's readiness score.</p>
          <a href="Readiness Engine.dc.html" className="mb-4 inline-flex items-center gap-1.5 text-xs font-bold text-secondary no-underline">View the weighted readiness model →</a>
          <div className="flex flex-col gap-[15px]">
            {PILLARS.map((p, pi) => (
              <div key={p.k} className="flex items-center gap-3.5">
                <span className="w-[140px] flex-none text-[13px] text-foreground">{p.l}</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[hsl(var(--muted)/0.4)]">
                  <div className="animate-progress-fill h-full" style={{ width: `${st[p.k]}%`, background: `hsl(var(--chart-${(pi % 5) + 1}))` }} />
                </div>
                <span className="w-[38px] text-right font-mono text-[13px] font-semibold text-foreground">{st[p.k]}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Recommended coaching focus</div>
          {focus.map((f) => (
            <div key={f.label} className="rounded-[12px] border border-border border-l-[3px] border-l-secondary bg-card p-[15px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] font-bold text-foreground">{f.label}</span>
                <span className="font-mono text-xs font-bold text-secondary">{f.val}</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{f.text}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-[18px] rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm">
        <div className="text-sm font-bold text-foreground">Guidance notes</div>
        <p className="mb-4 mt-[5px] text-[12.5px] text-muted-foreground">Private mentoring log — visible to faculty and the placement office.</p>
        <div className="flex items-start gap-2.5">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a coaching note — what you discussed, what you assigned…"
            className="min-h-[64px] flex-1 resize-y rounded-[12px] border border-input bg-background px-3 py-2.5 text-[13px] text-foreground outline-none" />
          <button onClick={addNote} className="h-11 flex-none rounded-[12px] bg-secondary px-[18px] text-[13px] font-bold text-secondary-foreground">Add note</button>
        </div>
        {notes.length > 0 && (
          <div className="mt-4 flex flex-col gap-2.5">
            {notes.map((nt) => (
              <div key={nt.id} className="rounded-[12px] border border-border bg-popover px-3.5 py-3">
                <div className="text-[13px] leading-relaxed text-foreground">{nt.text}</div>
                <div className="mt-1.5 text-[11px] text-muted-foreground">Prof. Anjali Deshmukh · {nt.when}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </PageContainer>
  );
}
