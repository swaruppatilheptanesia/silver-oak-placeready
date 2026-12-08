import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Pencil, Plus, Search, Tag, Trash2, X } from "lucide-react";
import { skillService, type Skill } from "@/services/placereadyService";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { cn } from "@/lib/utils";
import { Pager, usePagination } from "@/components/pr/Pager";

/**
 * Skill master (SR 38). Questions are tagged from this list so reports can show skill-wise results.
 * A skill in use can't be deleted — deactivate it instead (hidden from pickers + import, kept on tagged
 * questions).
 */
export default function SkillsTab() {
  const qc = useQueryClient();
  const { data: skills = [], isLoading } = useQuery({ queryKey: ["pr", "skills"], queryFn: () => skillService.list() });
  const [query, setQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [toDelete, setToDelete] = useState<Skill | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["pr", "skills"] });
  const createMut = useMutation({
    mutationFn: (name: string) => skillService.create(name),
    onSuccess: (s) => { toast.success(`Added "${s.name}"`); setNewName(""); refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to add skill"),
  });
  const updateMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { name?: string; is_active?: boolean } }) => skillService.update(id, body),
    onSuccess: () => { setEditing(null); refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to update skill"),
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => skillService.remove(id),
    onSuccess: () => { toast.success("Skill deleted"); setToDelete(null); refresh(); },
    onError: (e) => { toast.error(e instanceof Error ? e.message : "Failed to delete skill"); setToDelete(null); },
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? skills.filter((s) => s.name.toLowerCase().includes(q)) : skills;
  }, [skills, query]);
  const activeCount = skills.filter((s) => s.is_active).length;
  const pg = usePagination(20, query.trim());

  const add = () => {
    const name = newName.trim();
    if (name) createMut.mutate(name);
  };
  const saveRename = () => {
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) return;
    updateMut.mutate({ id: editing.id, body: { name } });
  };

  return (
    <div>
      <p className="mb-4 max-w-[680px] text-[13px] leading-relaxed text-muted-foreground">
        The fixed list of skills a question can be tagged with (e.g. Probability, JavaScript). Tags drive the
        skill-wise results in reports. {skills.length > 0 && <span>{activeCount} active of {skills.length}.</span>}
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search skills"
            className="h-10 w-full rounded-[10px] border-[1.5px] border-input bg-background pl-9 pr-3 text-sm" />
        </div>
        <div className="flex items-center gap-2">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()}
            maxLength={80} placeholder="New skill name"
            className="h-10 w-[220px] rounded-[10px] border-[1.5px] border-input bg-background px-3 text-sm" />
          <button onClick={add} disabled={!newName.trim() || createMut.isPending}
            className="flex h-10 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
            <Plus size={15} /> Add skill
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="py-10 text-center text-sm text-muted-foreground">Loading skills…</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          {skills.length === 0 ? "No skills yet — add the first one above." : "No skills match this search."}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          {pg.slice(filtered).map((s, i) => {
            const isEditing = editing?.id === s.id;
            return (
              <div key={s.id} className={cn("flex items-center gap-3 px-4 py-3", i > 0 && "border-t border-border", !s.is_active && "opacity-60")}>
                <Tag size={15} className="flex-none text-muted-foreground" />
                {isEditing ? (
                  <input autoFocus value={editing.name} maxLength={80}
                    onChange={(e) => setEditing({ id: s.id, name: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") saveRename(); if (e.key === "Escape") setEditing(null); }}
                    className="h-8 flex-1 rounded-md border-[1.5px] border-input bg-background px-2 text-sm" />
                ) : (
                  <span className="flex-1 text-sm font-semibold text-foreground">{s.name}</span>
                )}
                <span className="text-xs text-muted-foreground">{s.question_count} question{s.question_count === 1 ? "" : "s"}</span>
                {!s.is_active && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">Inactive</span>}
                {isEditing ? (
                  <>
                    <button onClick={saveRename} title="Save" className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-primary"><Check size={15} /></button>
                    <button onClick={() => setEditing(null)} title="Cancel" className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-muted-foreground"><X size={15} /></button>
                  </>
                ) : (
                  <>
                    <button onClick={() => updateMut.mutate({ id: s.id, body: { is_active: !s.is_active } })}
                      className="h-8 rounded-md border border-border px-2.5 text-xs font-semibold text-foreground">
                      {s.is_active ? "Deactivate" : "Activate"}
                    </button>
                    <button onClick={() => setEditing({ id: s.id, name: s.name })} title="Rename" className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground"><Pencil size={14} /></button>
                    <button onClick={() => setToDelete(s)} disabled={s.question_count > 0}
                      title={s.question_count > 0 ? "In use — deactivate it instead" : "Delete"}
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-destructive disabled:cursor-not-allowed disabled:opacity-40"><Trash2 size={14} /></button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
      <Pager page={pg.page} total={filtered.length} pageSize={pg.pageSize} onPage={pg.setPage} onPageSize={pg.setPageSize} noun="skills" />

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete "${toDelete?.name}"?`}
        description="This cannot be undone. Skills tagged on questions can't be deleted — deactivate them instead."
        confirmLabel="Delete"
        loading={deleteMut.isPending}
        onConfirm={() => toDelete && deleteMut.mutate(toDelete.id)}
      />
    </div>
  );
}
