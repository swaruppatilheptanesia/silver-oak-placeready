import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Users, Loader2, Plus, Search } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { Pager, useDebouncedValue } from "@/components/pr/Pager";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { nudgeService, type NudgeAudience, type NudgeCohort } from "@/services/placereadyService";
import { IcbCascade, type IcbSelection } from "@/components/shared/IcbCascade";
import { cn } from "@/lib/utils";

const COHORTS: { key: NudgeCohort; label: string }[] = [
  { key: "all", label: "All students" },
  { key: "placement_ready", label: "Placement Ready & above" },
  { key: "job_ready", label: "Job Ready" },
  { key: "at_risk", label: "At-risk (Developing / Beginner)" },
  { key: "gate_pending", label: "Aptitude gate pending" },
  { key: "failed_stage", label: "Failed a stage" },
  { key: "not_started", label: "Not started" },
];

const selectCls =
  "h-[42px] w-full rounded-[10px] border-[1.5px] border-input bg-background px-3 text-[13px] text-foreground outline-none disabled:opacity-50";

function relTime(iso: string) {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

const SENT_PAGE_SIZE = 20;

export default function NudgesPage() {
  const qc = useQueryClient();
  const [composeOpen, setComposeOpen] = useState(false);
  const [cohort, setCohort] = useState<NudgeCohort>("all");
  const [icb, setIcb] = useState<IcbSelection>({});
  const [icbKey, setIcbKey] = useState(0); // bump to remount (reset) the cascade
  const [drive, setDrive] = useState("");
  const [text, setText] = useState("");

  // Sent list (the page body): server-paged + searchable.
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(SENT_PAGE_SIZE);
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim());
  useEffect(() => setPage(1), [q]);

  const drivesQ = useQuery({ queryKey: ["pr", "nudge-drives"], queryFn: () => nudgeService.listDrives(), enabled: composeOpen });
  const drives = drivesQ.data ?? [];

  const audience: NudgeAudience = useMemo(
    () => ({ cohort, institute: icb.institute, course: icb.course, branch: icb.branch, drive_id: drive || undefined }),
    [cohort, icb, drive],
  );

  const reachQ = useQuery({
    queryKey: ["pr", "nudge-audience", audience],
    queryFn: () => nudgeService.getAudience(audience),
    enabled: composeOpen,
  });
  const count = reachQ.data?.count ?? 0;
  const label = reachQ.isFetching ? "Computing…" : reachQ.data?.label ?? "—";

  const sentQ = useQuery({
    queryKey: ["pr", "nudge-sent", { page, pageSize, q }],
    queryFn: () => nudgeService.listSent({ page, limit: pageSize, search: q || undefined }),
    placeholderData: (prev) => prev,
  });
  const sent = sentQ.data?.data ?? [];
  const total = sentQ.data?.pagination.total ?? 0;

  const resetComposer = () => {
    setCohort("all");
    setIcb({});
    setIcbKey((k) => k + 1);
    setDrive("");
    setText("");
  };

  const sendMut = useMutation({
    mutationFn: () => nudgeService.send({ message: text.trim(), audience }),
    onSuccess: (res) => {
      toast.success(`Nudge sent to ${res.recipient_count} student${res.recipient_count === 1 ? "" : "s"}`);
      resetComposer();
      setComposeOpen(false);
      setSearch("");
      setPage(1);
      qc.invalidateQueries({ queryKey: ["pr", "nudge-sent"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to send nudge"),
  });

  const canSend = count > 0 && text.trim().length > 0 && !sendMut.isPending;

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px] flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Notifications &amp; Nudges</h1>
          <p className="mt-[7px] max-w-[600px] text-sm leading-relaxed text-muted-foreground">Send in-app nudges to cohorts falling behind thresholds. Delivered in the student app — no email or SMS.</p>
        </div>
        <Button onClick={() => setComposeOpen(true)}>
          <Plus size={16} /> Compose nudge
        </Button>
      </div>

      {/* Sent list */}
      <div className="max-w-[860px]">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative max-w-[380px] flex-1 basis-[240px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search message or audience…"
              className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-9 pr-3.5 text-[13px] text-foreground outline-none"
            />
          </div>
          <span className="text-[12.5px] text-muted-foreground">
            <strong className="text-foreground">{total}</strong> nudge{total === 1 ? "" : "s"} sent{q ? " matching your search" : ""}
          </span>
        </div>

        {sentQ.isLoading ? (
          <div className="rounded-[var(--radius)] border border-border bg-card p-9 text-center text-[13px] text-muted-foreground">Loading…</div>
        ) : sentQ.isError ? (
          <div className="rounded-[var(--radius)] border border-border bg-card p-9 text-center text-[13px] text-destructive">Couldn't load sent nudges.</div>
        ) : sent.length === 0 ? (
          <div className="rounded-[var(--radius)] border border-dashed border-border bg-card p-9 text-center text-[13px] text-muted-foreground">
            {q ? <>No sent nudges match “{q}”.</> : <>No nudges sent yet. Use <strong className="text-foreground">Compose nudge</strong> to send the first one — it appears in students' in-app notifications.</>}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {sent.map((n) => (
              <div key={n.id} className="rounded-[12px] border border-border bg-card px-[17px] py-[15px]">
                {n.title && <div className="mb-1 text-[13.5px] font-semibold text-foreground">{n.title}</div>}
                <div className="text-[13px] leading-relaxed text-foreground">{n.message}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-muted-foreground">
                  <span>To {n.audience_label}</span>
                  <span>·</span>
                  <span className="font-semibold text-foreground">{n.read_count}/{n.recipient_count} read</span>
                  <span>·</span>
                  <span title={new Date(n.created_at).toLocaleString()}>{relTime(n.created_at)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
        <Pager page={page} total={total} pageSize={pageSize} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} noun="nudges" />
      </div>

      {/* Composer */}
      <Dialog open={composeOpen} onOpenChange={(o) => !sendMut.isPending && setComposeOpen(o)}>
        <DialogContent className="sm:max-w-[760px]">
          <DialogHeader>
            <DialogTitle>Compose a nudge</DialogTitle>
            <DialogDescription>
              Narrow the audience with any combination of the filters below — they stack (students must match all of them).
              Leave a filter untouched to not restrict by it.
            </DialogDescription>
          </DialogHeader>

          <div>
            <div className="mb-2.5 text-xs font-semibold text-foreground">Audience</div>

            {/* Drive (from SOU) */}
            <div className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Drive</span>
                <select value={drive} onChange={(e) => setDrive(e.target.value)} className={selectCls}>
                  <option value="">{drivesQ.isLoading ? "Loading drives…" : "Any drive"}</option>
                  {drives.map((d) => (
                    <option key={d.id} value={d.id}>{d.company ? `${d.title} · ${d.company}` : d.title}</option>
                  ))}
                </select>
                {drive && <span className="text-[11px] text-muted-foreground">Targets students registered to this campus drive.</span>}
              </label>
              {/* Cohort */}
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Cohort</span>
                <select value={cohort} onChange={(e) => setCohort(e.target.value as NudgeCohort)} className={selectCls}>
                  {COHORTS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              </label>
            </div>

            {/* Institute → course → branch */}
            <div className="mb-4">
              <IcbCascade key={icbKey} onChange={setIcb} />
            </div>

            <div className="mb-4 flex items-center gap-2 rounded-[10px] bg-accent px-3 py-2.5 text-[12.5px] text-muted-foreground">
              <Users size={15} /><span>Recipients: <strong className="text-foreground">{label}</strong></span>
            </div>
            <div className="mb-2 text-xs font-semibold text-foreground">Message</div>
            <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Aptitude closes in 2 days — complete it to stay eligible."
              className="min-h-[90px] w-full resize-y rounded-[12px] border-[1.5px] border-input bg-background px-3.5 py-3 text-[13px] leading-relaxed text-foreground outline-none" />
            <div className="mt-3.5 flex flex-wrap items-center gap-3">
              <button onClick={() => sendMut.mutate()} disabled={!canSend} className={cn("flex h-11 items-center gap-2 rounded-[11px] px-5 text-sm font-semibold", canSend ? "bg-primary text-primary-foreground" : "cursor-not-allowed bg-muted text-muted-foreground")}>
                {sendMut.isPending && <Loader2 size={15} className="animate-spin" />} Send nudge
              </button>
              {count === 0 && !reachQ.isFetching && <span className="text-[12.5px] font-semibold text-destructive">No students match this selection.</span>}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
