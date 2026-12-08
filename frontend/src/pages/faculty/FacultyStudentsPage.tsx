/** Faculty → My Students (SR 41): live readiness roster of the students assigned to this faculty user. */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { PageContainer, EmptyState } from "@/components/pr/kit";
import { Pager, useDebouncedValue } from "@/components/pr/Pager";
import { bandColor } from "@/lib/readinessColors";
import { readinessService } from "@/services/placereadyService";
import FacultyStudentDetail from "./FacultyStudentDetail";

const PAGE_SIZE = 20;
const BANDS = ["Highly Recommended", "Placement Ready", "Job Ready", "Developing", "Beginner"];

export default function FacultyStudentsPage() {
  const [studentId, setStudentId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [band, setBand] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const debounced = useDebouncedValue(search, 300);
  useEffect(() => setPage(1), [debounced, band]);

  const q = useQuery({
    queryKey: ["pr", "faculty", "students", debounced, band, page, pageSize],
    queryFn: () => readinessService.getStudents({ page, limit: pageSize, search: debounced || undefined, band: band || undefined }),
    placeholderData: (prev) => prev,
  });
  const overviewQ = useQuery({ queryKey: ["pr", "faculty", "overview"], queryFn: () => readinessService.getOverview() });

  if (studentId) return <FacultyStudentDetail studentId={studentId} onBack={() => setStudentId(null)} />;
  const rows = q.data?.data ?? [];

  return (
    <PageContainer className="pb-14">
      <div className="mb-5">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">My Students</h1>
        <p className="mt-[7px] text-sm text-muted-foreground">Live readiness of the students assigned to you (your institute / course / branch).</p>
      </div>

      <div className="mb-3 flex flex-wrap gap-2.5">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or enrollment" className="h-[38px] w-64 rounded-[10px] border-[1.5px] border-input bg-card pl-9 pr-3 text-[13px] outline-none" />
        </div>
        <select value={band} onChange={(e) => setBand(e.target.value)} className="h-[38px] rounded-[10px] border-[1.5px] border-input bg-card px-2.5 text-[12.5px] outline-none">
          <option value="">All bands</option>
          {BANDS.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      </div>

      {overviewQ.data?.scope_empty ? (
        <EmptyState title="No students assigned to you yet" hint="Ask the TPO admin to set your institute / course / branch in User Management." />
      ) : q.isLoading ? (
        <div className="text-[13px] text-muted-foreground">Loading students…</div>
      ) : rows.length === 0 ? (
        <EmptyState title="No assessed students" hint="Students appear here once they have a scored drive stage." />
      ) : (
        <div className="overflow-hidden rounded-[var(--radius)] border border-border bg-card shadow-sm">
          <div className="grid grid-cols-[1.6fr_1.2fr_100px_150px] gap-3 border-b border-border px-5 py-[13px] text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            <span>Student</span><span>Branch · Batch</span><span className="text-center">Readiness</span><span className="text-right">Band</span>
          </div>
          {rows.map((s) => (
            <button key={s.student_id} onClick={() => setStudentId(s.student_id)} className="grid w-full grid-cols-[1.6fr_1.2fr_100px_150px] items-center gap-3 border-b border-border px-5 py-[13px] text-left transition-colors last:border-0 hover:bg-accent">
              <div className="min-w-0"><div className="truncate text-[13.5px] font-semibold text-foreground">{s.name}</div><div className="font-mono text-[11px] text-muted-foreground">{s.roll}</div></div>
              <span className="truncate text-[12.5px] text-muted-foreground">{s.branch}{s.batch ? ` · ${s.batch}` : ""}</span>
              <span className="text-center font-mono text-[15px] font-bold text-foreground">{s.overall}</span>
              <span className="flex justify-end"><span className="rounded-full px-2.5 py-[3px] text-[11px] font-semibold text-white" style={{ background: bandColor(s.band) }}>{s.band}</span></span>
            </button>
          ))}
        </div>
      )}
      <Pager page={page} total={q.data?.pagination.total ?? 0} pageSize={pageSize} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} noun="students" />
    </PageContainer>
  );
}
