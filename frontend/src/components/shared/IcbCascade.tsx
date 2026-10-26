import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { crmService, type CrmOption } from "@/services/placereadyService";

/** Selected institute/course/branch NAMES (match the CRM-seeded student attributes). */
export interface IcbSelection {
  institute?: string;
  course?: string;
  branch?: string;
}

const selectCls =
  "h-[42px] w-full rounded-[10px] border-[1.5px] border-input bg-background px-3 text-[13px] text-foreground outline-none disabled:opacity-50";

/** CRM-backed Institute → Course → Branch cascade. Emits the selected names; tracks ids internally to
 *  drive the child queries. Course is gated on an institute, branch on a course. `initial` (names) is
 *  applied once as the options load — used to restore a shared report link. */
export function IcbCascade({ onChange, showLabels = true, initial }: { onChange: (sel: IcbSelection) => void; showLabels?: boolean; initial?: IcbSelection }) {
  const [inst, setInst] = useState<CrmOption | null>(null);
  const [course, setCourse] = useState<CrmOption | null>(null);
  const [branch, setBranch] = useState<CrmOption | null>(null);
  const pending = useRef<IcbSelection | null>(initial?.institute ? initial : null);

  const institutesQ = useQuery({ queryKey: ["pr", "crm", "institutes"], queryFn: () => crmService.getInstitutes() });
  const coursesQ = useQuery({ queryKey: ["pr", "crm", "courses", inst?.id], queryFn: () => crmService.getCourses(inst!.id), enabled: !!inst });
  const branchesQ = useQuery({ queryKey: ["pr", "crm", "branches", course?.id], queryFn: () => crmService.getBranches(course!.id), enabled: !!course });

  // Restore `initial` level by level as each option list arrives (names → options).
  const byName = (opts: CrmOption[] | undefined, name?: string) => (name ? (opts ?? []).find((o) => o.name === name) ?? null : null);
  useEffect(() => {
    const want = pending.current;
    if (!want || inst || !institutesQ.data) return;
    const o = byName(institutesQ.data, want.institute);
    if (o) setInst(o);
    else pending.current = null;
  }, [institutesQ.data, inst]);
  useEffect(() => {
    const want = pending.current;
    if (!want || !inst || course || !coursesQ.data) return;
    const o = byName(coursesQ.data, want.course);
    if (o) setCourse(o);
    else pending.current = null;
  }, [coursesQ.data, inst, course]);
  useEffect(() => {
    const want = pending.current;
    if (!want || !course || branch || !branchesQ.data) return;
    setBranch(byName(branchesQ.data, want.branch));
    pending.current = null;
  }, [branchesQ.data, course, branch]);

  const emit = (i: CrmOption | null, c: CrmOption | null, b: CrmOption | null) => {
    pending.current = null; // a manual pick ends any link restore
    onChange({ institute: i?.name, course: c?.name, branch: b?.name });
  };
  const pick = (opts: CrmOption[] | undefined, id: string) => (opts ?? []).find((o) => String(o.id) === id) ?? null;

  const Label = ({ children }: { children: string }) =>
    showLabels ? <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{children}</span> : null;

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
      <label className="flex flex-col gap-1.5">
        <Label>Institute</Label>
        <select
          className={selectCls}
          value={inst ? String(inst.id) : ""}
          onChange={(e) => {
            const o = pick(institutesQ.data, e.target.value);
            setInst(o);
            setCourse(null);
            setBranch(null);
            emit(o, null, null);
          }}
        >
          <option value="">{institutesQ.isLoading ? "Loading…" : "All institutes"}</option>
          {(institutesQ.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1.5">
        <Label>Course</Label>
        <select
          className={selectCls}
          disabled={!inst}
          value={course ? String(course.id) : ""}
          onChange={(e) => {
            const o = pick(coursesQ.data, e.target.value);
            setCourse(o);
            setBranch(null);
            emit(inst, o, null);
          }}
        >
          <option value="">{coursesQ.isLoading ? "Loading…" : "All courses"}</option>
          {(coursesQ.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1.5">
        <Label>Branch</Label>
        <select
          className={selectCls}
          disabled={!course}
          value={branch ? String(branch.id) : ""}
          onChange={(e) => {
            const o = pick(branchesQ.data, e.target.value);
            setBranch(o);
            emit(inst, course, o);
          }}
        >
          <option value="">{branchesQ.isLoading ? "Loading…" : "All branches"}</option>
          {(branchesQ.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
    </div>
  );
}
