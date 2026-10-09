import { useState } from "react";
import { PageContainer } from "@/components/pr/kit";
import { facultyRoster, type MockStudent } from "@/mock/fixtures";
import FacultyStudentDetail from "./FacultyStudentDetail";
import { cn } from "@/lib/utils";

function statusPill(status: string) {
  const s = status.toLowerCase();
  if (s.includes("track")) return "bg-[hsl(var(--primary)/0.12)] text-primary";
  if (s.includes("risk")) return "bg-[hsl(var(--secondary)/0.12)] text-secondary";
  return "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]";
}

export default function FacultyStudentsPage() {
  const roster = facultyRoster().slice().sort((a, b) => b.readiness - a.readiness);
  const [student, setStudent] = useState<MockStudent | null>(null);
  if (student) return <FacultyStudentDetail student={student} onBack={() => setStudent(null)} />;

  return (
    <PageContainer className="pb-14">
      <div className="mb-5">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">My Students</h1>
        <p className="mt-[7px] text-sm text-muted-foreground">Guidance &amp; performance review</p>
      </div>

      <div className="overflow-hidden rounded-[var(--radius)] border border-border bg-card shadow-sm">
        <div className="grid grid-cols-[1.6fr_1fr_100px_130px] gap-3 border-b border-border px-5 py-[13px] text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
          <span>Student</span><span>Cohort</span><span className="text-center">Readiness</span><span className="text-right">Status</span>
        </div>
        {roster.map((s) => (
          <button key={s.id} onClick={() => setStudent(s)} className="grid w-full grid-cols-[1.6fr_1fr_100px_130px] items-center gap-3 border-b border-border px-5 py-[13px] text-left transition-colors last:border-0 hover:bg-accent">
            <div className="flex min-w-0 items-center gap-3">
              <div className="relative h-[38px] w-[38px] flex-none">
                <div className="absolute inset-0 rounded-full" style={{ background: `conic-gradient(hsl(var(--primary)) ${s.readiness * 3.6}deg, hsl(var(--muted)/0.4) 0deg)` }} />
                <div className="absolute inset-[5px] flex items-center justify-center rounded-full bg-card font-mono text-[11px] font-bold text-foreground">{s.readiness}</div>
              </div>
              <div className="min-w-0"><div className="text-[13.5px] font-semibold text-foreground">{s.name}</div><div className="font-mono text-[11px] text-muted-foreground">{s.roll}</div></div>
            </div>
            <span className="text-[12.5px] text-muted-foreground">{s.college} · {s.stream} · {s.batch}</span>
            <span className="text-center font-mono text-[15px] font-bold text-foreground">{s.readiness}</span>
            <span className="flex justify-end"><span className={cn("inline-flex items-center rounded-full px-2.5 py-[3px] text-[11px] font-semibold", statusPill(s.status))}>{s.status}</span></span>
          </button>
        ))}
      </div>
    </PageContainer>
  );
}
