import { useState } from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { Pager, usePagination } from "@/components/pr/Pager";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, ExternalLink, Building2, Check, X } from "lucide-react";
import {
  videoService,
  type PracticeVideo,
  type VideoCompany,
} from "@/services/placereadyService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PageContainer } from "@/components/pr/kit";
import { Play } from "lucide-react";

interface VideoForm {
  id?: string;
  title: string;
  url: string;
  source: string;
  duration: string;
  category_id: string;
  sub_category_id: string;
  company_id: string;
  note: string;
}
const VIDEO_SOURCES = ["YouTube", "Vimeo", "Uploaded file", "Other source"];
const EMPTY_VIDEO: VideoForm = {
  title: "",
  url: "",
  source: "YouTube",
  duration: "",
  category_id: "",
  sub_category_id: "",
  company_id: "",
  note: "",
};

export default function VideosPage() {
  const qc = useQueryClient();
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [companyFilter, setCompanyFilter] = useState("all");
  // SR 46: manage-companies dialog (add, rename inline, delete).
  const [companiesOpen, setCompaniesOpen] = useState(false);
  const [newCompany, setNewCompany] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [companyToDelete, setCompanyToDelete] = useState<VideoCompany | null>(null);
  const [videoDialog, setVideoDialog] = useState(false);
  const [form, setForm] = useState<VideoForm>(EMPTY_VIDEO);
  const [toDelete, setToDelete] = useState<PracticeVideo | null>(null);
  const [catDraft, setCatDraft] = useState<{ open: boolean; isSub: boolean; parentId: string; name: string }>({
    open: false, isSub: false, parentId: "", name: "",
  });

  const { data: categories = [] } = useQuery({ queryKey: ["pr", "video-categories"], queryFn: () => videoService.listCategories() });
  const { data: companies = [] } = useQuery({ queryKey: ["pr", "video-companies"], queryFn: () => videoService.listCompanies() });
  const { page, setPage, pageSize, setPageSize } = usePagination(20, [categoryFilter, companyFilter]);
  const videosQ = useQuery({
    queryKey: ["pr", "videos", { categoryFilter, companyFilter, page, pageSize }],
    queryFn: () =>
      videoService.listVideosPaged({
        category_id: categoryFilter === "all" ? undefined : categoryFilter,
        company_id: companyFilter === "all" ? undefined : companyFilter,
        page,
        limit: pageSize,
      }),
    placeholderData: keepPreviousData,
  });
  const videos = videosQ.data?.data ?? [];
  const isLoading = videosQ.isLoading;

  const invalidate = () => qc.invalidateQueries({ queryKey: ["pr", "videos"] });
  const selectedCategory = categories.find((c) => c.id === form.category_id);

  const saveVideo = useMutation({
    mutationFn: (f: VideoForm) => {
      const body = {
        title: f.title.trim(),
        url: f.url.trim(),
        source: f.source.trim() || "youtube",
        duration: f.duration.trim() || null,
        category_id: f.category_id || null,
        sub_category_id: f.sub_category_id || null,
        company_id: f.company_id || null,
        note: f.note.trim() || null,
      };
      return f.id ? videoService.updateVideo(f.id, body) : videoService.createVideo(body);
    },
    onSuccess: () => {
      toast.success(form.id ? "Video updated" : "Video added");
      setVideoDialog(false);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteVideo = useMutation({
    mutationFn: (id: string) => videoService.deleteVideo(id),
    onSuccess: () => {
      toast.success("Video deleted");
      setToDelete(null);
      invalidate();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      setToDelete(null);
    },
  });

  const invalidateCats = () => qc.invalidateQueries({ queryKey: ["pr", "video-categories"] });
  const createCategory = useMutation({
    mutationFn: (name: string) => videoService.createCategory({ name }),
    onSuccess: () => { toast.success("Category created"); setCatDraft((d) => ({ ...d, open: false })); invalidateCats(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const createSubCategory = useMutation({
    mutationFn: (v: { category_id: string; name: string }) => videoService.createSubCategory(v),
    onSuccess: () => { toast.success("Sub-category created"); setCatDraft((d) => ({ ...d, open: false })); invalidateCats(); },
    onError: (e: Error) => toast.error(e.message),
  });

  function saveCatDraft() {
    const name = catDraft.name.trim();
    if (!name) return;
    if (catDraft.isSub) {
      if (!catDraft.parentId) return;
      createSubCategory.mutate({ category_id: catDraft.parentId, name });
    } else {
      createCategory.mutate(name);
    }
  }
  const invalidateCompanies = () => qc.invalidateQueries({ queryKey: ["pr", "video-companies"] });
  const createCompany = useMutation({
    mutationFn: (name: string) => videoService.createCompany({ name }),
    onSuccess: () => { toast.success("Company added"); setNewCompany(""); invalidateCompanies(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const renameCompany = useMutation({
    mutationFn: (v: { id: string; name: string }) => videoService.updateCompany(v.id, { name: v.name }),
    onSuccess: () => { toast.success("Company renamed"); setRenaming(null); invalidateCompanies(); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const deleteCompany = useMutation({
    mutationFn: (id: string) => videoService.deleteCompany(id),
    onSuccess: (_r, id) => {
      toast.success("Company deleted");
      setCompanyToDelete(null);
      if (companyFilter === id) setCompanyFilter("all");
      invalidateCompanies();
      invalidate();
    },
    onError: (e: Error) => { toast.error(e.message); setCompanyToDelete(null); },
  });

  const catDraftSaving = createCategory.isPending || createSubCategory.isPending;

  function openCreate() {
    setForm(EMPTY_VIDEO);
    setVideoDialog(true);
  }
  function openEdit(v: PracticeVideo) {
    setForm({
      id: v.id,
      title: v.title,
      url: v.url,
      source: v.source,
      duration: v.duration ?? "",
      category_id: v.category_id ?? "",
      sub_category_id: v.sub_category_id ?? "",
      company_id: v.company_id ?? "",
      note: v.note ?? "",
    });
    setVideoDialog(true);
  }

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px] flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Training Resources Library</h1>
          <p className="mt-[7px] max-w-[600px] text-sm leading-relaxed text-muted-foreground">
            Curate learning videos by category, sub-category and company for self-practice, and recommend them to specific drives.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setCatDraft({ open: true, isSub: false, parentId: "", name: "" })}>
            <Plus size={16} /> New category
          </Button>
          <Button variant="outline" onClick={() => setCatDraft({ open: true, isSub: true, parentId: categories[0]?.id ?? "", name: "" })}>
            <Plus size={16} /> New sub-category
          </Button>
          <Button variant="outline" onClick={() => setCompaniesOpen(true)}>
            <Building2 size={16} /> Companies
          </Button>
          <Button onClick={openCreate}>
            <Plus size={16} /> Add video
          </Button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-3">
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-64" aria-label="Filter by category">
            <SelectValue placeholder="All categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={companyFilter} onValueChange={setCompanyFilter}>
          <SelectTrigger className="w-64" aria-label="Filter by company">
            <SelectValue placeholder="All companies" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All companies</SelectItem>
            {companies.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isLoading && (
        <div className="rounded-[14px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading…</div>
      )}
      {!isLoading && videos.length === 0 && (
        <div className="rounded-[14px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">
          No videos match these filters yet. Add one from YouTube or another source.
        </div>
      )}
      <div className="flex flex-col gap-[11px]">
        {videos.map((v) => (
          <div key={v.id} className="flex items-center gap-[15px] rounded-[13px] border border-border bg-card px-[17px] py-[15px]">
            <span className="flex h-[46px] w-[46px] flex-none items-center justify-center rounded-[11px] bg-accent text-accent-foreground">
              <Play size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-[9px]">
                <span className="text-sm font-semibold text-foreground">{v.title}</span>
                {v.category && (
                  <Badge variant="secondary">{v.category.name}{v.sub_category ? ` / ${v.sub_category.name}` : ""}</Badge>
                )}
                {v.company && (
                  <Badge variant="outline" className="gap-1">
                    <Building2 size={11} /> {v.company.name}
                  </Badge>
                )}
                {v.source && <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{v.source}</span>}
                <span className="font-mono text-[11.5px] text-muted-foreground">{v.duration || "—"}</span>
              </div>
              {v.note && <div className="mt-1 text-xs text-muted-foreground">{v.note}</div>}
              <a href={v.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 truncate font-mono text-[11px] text-primary hover:underline">
                {v.url} <ExternalLink size={11} className="flex-none" />
              </a>
            </div>
            <div className="flex flex-none gap-[7px]">
              <button onClick={() => openEdit(v)} className="flex h-[34px] w-[34px] items-center justify-center rounded-[9px] border border-border bg-card text-foreground">
                <Pencil size={15} />
              </button>
              <button onClick={() => setToDelete(v)} className="flex h-[34px] w-[34px] items-center justify-center rounded-[9px] border border-border bg-card text-destructive">
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <Pager page={page} total={videosQ.data?.pagination?.total ?? 0} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} noun="videos" />

      {/* Video add/edit */}
      <Dialog open={videoDialog} onOpenChange={setVideoDialog}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit video" : "Add video"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Title</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>URL</Label>
              <Input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://youtube.com/watch?v=…" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Source</Label>
                <Select value={form.source} onValueChange={(v) => setForm({ ...form, source: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select a source" />
                  </SelectTrigger>
                  <SelectContent>
                    {(VIDEO_SOURCES.includes(form.source) || !form.source ? VIDEO_SOURCES : [form.source, ...VIDEO_SOURCES]).map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Duration</Label>
                <Input value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} placeholder="12:30" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select
                  value={form.category_id || "none"}
                  onValueChange={(v) => setForm({ ...form, category_id: v === "none" ? "" : v, sub_category_id: "" })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Sub-category</Label>
                <Select
                  value={form.sub_category_id || "none"}
                  onValueChange={(v) => setForm({ ...form, sub_category_id: v === "none" ? "" : v })}
                  disabled={!selectedCategory || selectedCategory.subcategories.length === 0}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {selectedCategory?.subcategories.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Company</Label>
              <Select value={form.company_id || "none"} onValueChange={(v) => setForm({ ...form, company_id: v === "none" ? "" : v })}>
                <SelectTrigger>
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {companies.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {companies.length === 0 && (
                <p className="text-[11.5px] text-muted-foreground">Add companies from the Companies button to group videos by recruiter.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Note for students</Label>
              <Textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVideoDialog(false)}>
              Cancel
            </Button>
            <Button onClick={() => saveVideo.mutate(form)} disabled={!form.title.trim() || !form.url.trim() || saveVideo.isPending}>
              {saveVideo.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New category / New sub-category */}
      <Dialog open={catDraft.open} onOpenChange={(o) => setCatDraft((d) => ({ ...d, open: o }))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{catDraft.isSub ? "New sub-category" : "New category"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-[12.5px] text-muted-foreground">
              {catDraft.isSub
                ? "Group related videos under a parent category."
                : "Top-level grouping for practice videos (e.g. Aptitude, Technical, Interview). Add sub-categories to it afterwards if needed."}
            </p>
            {catDraft.isSub && (
              <div className="space-y-1.5">
                <Label>Parent category</Label>
                <Select value={catDraft.parentId} onValueChange={(v) => setCatDraft((d) => ({ ...d, parentId: v }))}>
                  <SelectTrigger>
                    <SelectValue placeholder={categories.length ? "Select a category" : "Create a category first"} />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input
                autoFocus
                value={catDraft.name}
                onChange={(e) => setCatDraft((d) => ({ ...d, name: e.target.value }))}
                placeholder={catDraft.isSub ? "e.g. Data Structures" : "e.g. Technical Videos"}
                onKeyDown={(e) => { if (e.key === "Enter") saveCatDraft(); }}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCatDraft((d) => ({ ...d, open: false }))}>Cancel</Button>
            <Button
              onClick={saveCatDraft}
              disabled={!catDraft.name.trim() || (catDraft.isSub && !catDraft.parentId) || catDraftSaving}
            >
              {catDraftSaving ? "Saving…" : catDraft.isSub ? "Create sub-category" : "Create category"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* SR 46: Companies — add, rename, delete */}
      <Dialog open={companiesOpen} onOpenChange={(o) => { setCompaniesOpen(o); if (!o) setRenaming(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Companies</DialogTitle>
          </DialogHeader>
          <p className="text-[12.5px] text-muted-foreground">
            Group videos by recruiter (e.g. TCS, Infosys) so students can find company-specific preparation.
          </p>
          <div className="flex gap-2">
            <Input
              value={newCompany}
              onChange={(e) => setNewCompany(e.target.value)}
              placeholder="Company name"
              aria-label="New company name"
              onKeyDown={(e) => { if (e.key === "Enter" && newCompany.trim()) createCompany.mutate(newCompany.trim()); }}
            />
            <Button onClick={() => createCompany.mutate(newCompany.trim())} disabled={!newCompany.trim() || createCompany.isPending}>
              <Plus size={16} /> Add
            </Button>
          </div>
          <div className="max-h-[320px] divide-y divide-border overflow-y-auto rounded-[11px] border border-border">
            {companies.length === 0 && <div className="p-4 text-center text-[12.5px] text-muted-foreground">No companies yet.</div>}
            {companies.map((c) => (
              <div key={c.id} className="flex items-center gap-2 px-3 py-2">
                {renaming?.id === c.id ? (
                  <>
                    <Input
                      autoFocus
                      value={renaming.name}
                      onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && renaming.name.trim()) renameCompany.mutate({ id: c.id, name: renaming.name.trim() });
                        if (e.key === "Escape") setRenaming(null);
                      }}
                      className="h-8"
                    />
                    <button
                      aria-label="Save name"
                      onClick={() => renaming.name.trim() && renameCompany.mutate({ id: c.id, name: renaming.name.trim() })}
                      className="flex h-8 w-8 flex-none items-center justify-center rounded-[8px] border border-border text-foreground"
                    >
                      <Check size={14} />
                    </button>
                    <button
                      aria-label="Cancel rename"
                      onClick={() => setRenaming(null)}
                      className="flex h-8 w-8 flex-none items-center justify-center rounded-[8px] border border-border text-muted-foreground"
                    >
                      <X size={14} />
                    </button>
                  </>
                ) : (
                  <>
                    <span className="flex-1 truncate text-sm text-foreground">{c.name}</span>
                    <span className="text-[11.5px] text-muted-foreground">
                      {c._count.videos} video{c._count.videos === 1 ? "" : "s"}
                    </span>
                    <button
                      aria-label={`Rename ${c.name}`}
                      onClick={() => setRenaming({ id: c.id, name: c.name })}
                      className="flex h-8 w-8 flex-none items-center justify-center rounded-[8px] border border-border text-foreground"
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      aria-label={`Delete ${c.name}`}
                      onClick={() => setCompanyToDelete(c)}
                      className="flex h-8 w-8 flex-none items-center justify-center rounded-[8px] border border-border text-destructive"
                    >
                      <Trash2 size={13} />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCompaniesOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!companyToDelete}
        onOpenChange={(o) => !o && setCompanyToDelete(null)}
        title={`Delete company "${companyToDelete?.name}"?`}
        description={
          companyToDelete && companyToDelete._count.videos > 0
            ? `Its ${companyToDelete._count.videos} video${companyToDelete._count.videos === 1 ? "" : "s"} stay in the library without a company.`
            : undefined
        }
        confirmLabel="Delete"
        loading={deleteCompany.isPending}
        onConfirm={() => companyToDelete && deleteCompany.mutate(companyToDelete.id)}
      />

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete "${toDelete?.title}"?`}
        confirmLabel="Delete"
        loading={deleteVideo.isPending}
        onConfirm={() => toDelete && deleteVideo.mutate(toDelete.id)}
      />
    </PageContainer>
  );
}
