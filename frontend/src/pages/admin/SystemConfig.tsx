import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Info } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { AdminHeader } from "./AdminDashboard";
import { configService, type FeatureFlags } from "@/services/placereadyService";
import { cn } from "@/lib/utils";

/** Display metadata for each flag (the booleans come from the backend). */
const FLAG_META: { key: keyof FeatureFlags; label: string; desc: string; off: string }[] = [
  { key: "voice_practice_enabled", label: "Voice practice", desc: "Student voice rounds (HR, Technical Defence, Communication).", off: "Students see a calm “temporarily unavailable” state — never an error." },
  { key: "ai_assessments_enabled", label: "AI assessments", desc: "AI grading & feedback across voice and assessment stages.", off: "AI-graded stages pause gracefully; manual stages keep working." },
  { key: "auto_jd_extract_enabled", label: "Auto JD extract", desc: "Prefill drive company/role/CTC from the linked campus-drive JD.", off: "Authoring still works; fields are entered manually." },
  { key: "notifications_send_enabled", label: "Notifications send", desc: "In-app delivery of nudges and drive alerts.", off: "Composing still works; delivery is blocked until re-enabled." },
];

export default function SystemConfig() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["pr", "admin-config"], queryFn: () => configService.get() });

  const toggleMut = useMutation({
    mutationFn: (next: Partial<FeatureFlags>) => configService.update(next),
    onSuccess: (res, vars) => {
      const [key, on] = Object.entries(vars)[0] as [keyof FeatureFlags, boolean];
      const meta = FLAG_META.find((f) => f.key === key);
      toast.success(`${meta?.label ?? key} — ${on ? "ON" : "OFF"}`);
      qc.setQueryData(["pr", "admin-config"], res);
      qc.invalidateQueries({ queryKey: ["pr", "admin-dashboard"] });
      qc.invalidateQueries({ queryKey: ["pr", "admin-audit"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const flags = data?.feature_flags;

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <AdminHeader title="System Configuration" desc="Platform-wide feature flags and data-governance settings." />

      <div className="mb-[18px] flex gap-[11px] rounded-[12px] border border-border bg-accent px-4 py-3.5">
        <Info size={18} className="flex-none text-accent-foreground" />
        <span className="text-[13px] leading-relaxed text-foreground">
          Operational feature flags — staged go-live / kill switches. Turning one <strong>off degrades the dependent surface gracefully</strong> (never an error). Every change is audited.
        </span>
      </div>

      <div className="flex flex-col gap-2.5">
        {FLAG_META.map((f) => {
          const on = flags ? flags[f.key] : false;
          return (
            <div key={f.key} className="flex items-start gap-4 rounded-[14px] border border-border bg-card px-[18px] py-[17px]">
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-sm font-semibold text-foreground">{f.label}</span>
                  <span className="font-mono text-[10.5px] text-muted-foreground">{f.key}</span>
                  {flags && <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-semibold", on ? "bg-[hsl(var(--primary)/0.12)] text-primary" : "bg-[hsl(var(--muted)/0.4)] text-muted-foreground")}>{on ? "On" : "Off"}</span>}
                </div>
                <div className="mt-1 text-[12.5px] leading-snug text-muted-foreground">{f.desc}</div>
                <div className="mt-1.5 text-xs leading-snug text-foreground"><span className="text-muted-foreground">When off:</span> {f.off}</div>
              </div>
              <button
                disabled={!flags || toggleMut.isPending}
                onClick={() => toggleMut.mutate({ [f.key]: !on } as Partial<FeatureFlags>)}
                className={cn("relative h-6 w-11 flex-none rounded-full transition-colors disabled:opacity-50", on ? "bg-primary" : "bg-muted")}
              >
                <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all", on ? "left-[22px]" : "left-0.5")} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-[14px] border border-border bg-popover p-[18px]">
          <div className="mb-3 text-[13px] font-bold text-foreground">Retention (read-only)</div>
          <div className="flex flex-col gap-2.5 text-[12.5px] text-foreground">
            {[["Audio recordings", data?.retention.audio_recordings], ["Audit · standard tier", data?.retention.audit_standard], ["Audit · privileged tier", data?.retention.audit_privileged]].map(([l, v]) => (
              <div key={l as string} className="flex justify-between"><span className="text-muted-foreground">{l}</span><span>{isLoading ? "—" : (v as string) ?? "—"}</span></div>
            ))}
          </div>
        </div>
        <div className="flex flex-col justify-center gap-2 rounded-[14px] border border-border bg-popover p-[18px]">
          <div className="flex items-center gap-2.5"><span className="h-[9px] w-[9px] rounded-full bg-primary" /><span className="text-[13px] font-bold text-foreground">India-resident hosting</span></div>
          <div className="text-[12.5px] leading-relaxed text-muted-foreground">{data?.hosting ?? "All data is stored and processed in the India region."}</div>
        </div>
      </div>
    </PageContainer>
  );
}
