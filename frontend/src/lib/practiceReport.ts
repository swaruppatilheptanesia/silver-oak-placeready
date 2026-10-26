/**
 * Practice report workbook (SR 44) and Student History workbook (SR 43). Lazy-imported like
 * employabilityReport.ts so exceljs stays out of the main bundle.
 */
import ExcelJS from "exceljs";
import type { PracticeReport, StudentHistory } from "@/services/placereadyService";

const HEADER_FILL = "FFEEF6F0";
const TITLE_COLOR = "FF14532D";
const MUTED = "FF5B6B63";
const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

function sheet(wb: ExcelJS.Workbook, name: string, title: string, sub: string, headers: string[], rows: ExcelJS.CellValue[][], widths: number[]) {
  const ws = wb.addWorksheet(name);
  const t = ws.addRow([title]);
  t.font = { bold: true, size: 15, color: { argb: TITLE_COLOR } };
  ws.addRow([sub]).font = { size: 10, color: { argb: MUTED } };
  const h = ws.addRow(headers);
  h.eachCell((c) => {
    c.font = { bold: true };
    c.fill = solid(HEADER_FILL);
    c.alignment = { vertical: "middle", wrapText: true };
  });
  for (const r of rows) ws.addRow(r).alignment = { vertical: "top", wrapText: true };
  if (!rows.length) ws.addRow(["No rows."]).getCell(1).font = { italic: true, color: { argb: MUTED } };
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: "frozen", ySplit: 3 }];
  return ws;
}

async function save(wb: ExcelJS.Workbook, filename: string): Promise<string> {
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return filename;
}

const ymd = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");
const d = (iso: string | null) => (iso ? new Date(iso) : null);

export async function downloadPracticeReport(r: PracticeReport): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "PlaceReady";
  const cats = r.cohort.tests.by_category.map((c) => c.category);
  sheet(
    wb,
    "Students",
    "Practice report — students",
    `${r.meta.scope_label} · ${r.cohort.students} students · ${r.cohort.active} active. ${r.meta.note}`,
    ["Enrollment No.", "Student Name", "Institute", "Branch", "Batch", "Passing year", "Practice tests", "Best %", "Avg %", ...cats.map((c) => `${c} (best %)`), "Mocks submitted", "Mocks reviewed", "Mock avg score", "Videos watched", "Videos completed", "Last activity"],
    r.students.map((s) => [
      s.roll, s.name, s.institute, s.branch, s.batch, s.passing_year, s.tests_attempted, s.best_pct, s.avg_pct,
      ...cats.map((c) => s.by_category[c]?.best ?? null),
      s.mocks_submitted, s.mocks_reviewed, s.mock_avg, s.videos_watched, s.videos_completed, d(s.last_activity_at),
    ]),
    [16, 30, 26, 26, 10, 9, 9, 8, 8, ...cats.map(() => 14), 10, 10, 10, 10, 10, 18],
  );
  sheet(
    wb,
    "Practice Tests",
    "Practice test attempts",
    "Every submitted practice attempt (drive tests are in the Drive report).",
    ["Enrollment No.", "Student Name", "Branch", "Test", "Category", "Score %", "Band", "Submitted"],
    r.attempts.map((a) => [a.roll, a.name, a.branch, a.test, a.category, a.pct, a.band, d(a.submitted_at)]),
    [16, 30, 26, 34, 20, 9, 18, 18],
  );
  sheet(
    wb,
    "Mock Interviews",
    "Practice mock interviews",
    "Mock interviews not linked to a drive. Score = reviewer's overall rating (0–100).",
    ["Enrollment No.", "Student Name", "Branch", "Interview", "Status", "Score", "Submitted", "Reviewed"],
    r.mocks.map((m) => [m.roll, m.name, m.branch, m.interview, m.status, m.score, d(m.submitted_at), d(m.reviewed_at)]),
    [16, 30, 26, 34, 12, 8, 18, 18],
  );
  const co = r.cohort;
  sheet(
    wb,
    "Summary",
    "Practice summary",
    r.meta.scope_label,
    ["Measure", "Value"],
    [
      ["Students in scope", co.students],
      ["Active (any practice)", co.active],
      ["Practice test attempts", co.tests.attempts],
      ["Students who took a practice test", co.tests.students],
      ["Mean practice score %", co.tests.mean_pct],
      ["Mock interviews submitted", co.mocks.submitted],
      ["Mock interviews reviewed", co.mocks.reviewed],
      ["Mean mock score", co.mocks.mean_score],
      ["Students who watched videos", co.videos.students],
      ["Video views", co.videos.views],
      ["Videos completed", co.videos.completed],
      [],
      ["Category", "Attempts · students · mean best %"],
      ...co.tests.by_category.map((c) => [c.category, `${c.attempts} · ${c.students} · ${c.mean_best_pct ?? "—"}`]),
      [],
      ["Top videos", "Viewers · completed"],
      ...co.videos.top.map((v) => [v.title, `${v.viewers} · ${v.completed}`]),
    ],
    [40, 34],
  );
  return save(wb, `practice-report-${ymd()}.xlsx`);
}

export async function downloadStudentHistory(h: StudentHistory): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "PlaceReady";
  const s = h.student;
  sheet(
    wb,
    "Profile",
    `Student history — ${s.name}`,
    `${s.roll} · ${s.branch} · ${s.institute}`,
    ["Field", "Value"],
    [
      ["Enrollment No.", s.roll], ["Name", s.name], ["Institute", s.institute], ["Course", s.course], ["Branch", s.branch], ["Batch", s.batch],
      ["Passing year", s.passing_year], ["CGPA", s.cgpa], ["Email", s.email], ["Mobile", s.mobile],
      ["Readiness overall", h.readiness.overall], ["Band", h.readiness.band], ["Scored stages", h.readiness.stages_total], ["Drives", h.readiness.drives_total],
      ...h.readiness.pillars.map((p) => [`Pillar · ${p.label}`, p.score] as ExcelJS.CellValue[]),
      ...(h.ai_summary ? [["AI verdict", h.ai_summary.content.verdict] as ExcelJS.CellValue[]] : []),
    ],
    [26, 60],
  );
  sheet(
    wb,
    "Attempts",
    "Every stage attempt",
    "Tests, AI interviews, GD and manual grading across all drives.",
    ["Drive", "Stage", "Pillar", "Stage status", "Stage score", "Type", "Attempt", "When", "Status", "Score", "Details"],
    h.drives.flatMap((dr) =>
      dr.stages.flatMap((st) =>
        (st.attempts.length ? st.attempts : [null]).map((a) => [
          dr.name, st.stage_key, st.pillar, st.status, st.score,
          a?.type ?? "", a?.attempt_no ?? null, d(a?.at ?? null), a?.status ?? "", a?.score ?? null,
          a?.breakdown && typeof a.breakdown.summary === "string" ? (a.breakdown.summary as string) : a?.notes ?? "",
        ]),
      ),
    ),
    [26, 22, 16, 12, 10, 10, 8, 18, 10, 8, 70],
  );
  sheet(
    wb,
    "Transcripts",
    "AI interview transcripts",
    "One row per turn.",
    ["Drive", "Stage", "Attempt", "Speaker", "Text"],
    h.drives.flatMap((dr) =>
      dr.stages.flatMap((st) =>
        st.attempts
          .filter((a) => a.transcript?.length)
          .flatMap((a) => a.transcript!.map((t) => [dr.name, st.stage_key, a.attempt_no, t.role === "candidate" ? "Student" : "Interviewer", t.text])),
      ),
    ),
    [26, 22, 8, 12, 100],
  );
  sheet(
    wb,
    "Mock Interviews",
    "Mock interviews",
    "With reviewer feedback.",
    ["Interview", "Type", "Status", "Score", "Reviewed by", "Submitted", "Feedback"],
    h.mocks.map((m) => [m.interview, m.practice ? "Practice" : m.drive ?? "Drive", m.status, m.score, m.reviewed_by, d(m.submitted_at), m.comments.map((c) => `${c.body}${c.author ? ` — ${c.author}` : ""}`).join("\n")]),
    [30, 22, 12, 8, 20, 18, 70],
  );
  sheet(
    wb,
    "Practice",
    "Practice tests and videos",
    "",
    ["Kind", "Title", "Category / progress", "Score %", "When"],
    [
      ...h.practice.attempts.map((a) => ["Test", a.test, a.category, a.pct, d(a.at)] as ExcelJS.CellValue[]),
      ...h.practice.videos.map((v) => ["Video", v.title, v.completed ? "Completed" : `${v.progress_pct}%`, null, d(v.last_viewed_at)] as ExcelJS.CellValue[]),
    ],
    [10, 40, 22, 9, 18],
  );
  sheet(
    wb,
    "Skills",
    "Skill-wise results",
    "Drive and practice tests (latest attempt per test).",
    ["Source", "Test", "Skill", "Earned", "Possible", "%"],
    [
      ...h.skills.flatMap((t) => t.skills.map((k) => ["Drive", t.test, k.skill, k.earned, k.possible, k.pct] as ExcelJS.CellValue[])),
      ...h.practice.skills.flatMap((t) => t.skills.map((k) => ["Practice", t.test, k.skill, k.earned, k.possible, k.pct] as ExcelJS.CellValue[])),
    ],
    [10, 26, 26, 9, 9, 8],
  );
  sheet(wb, "Readiness History", "Readiness over time", "One row each time the overall score or band changed.", ["Date", "Overall", "Band"], h.readiness.history.map((x) => [d(x.at), x.overall, x.band]), [20, 10, 22]);
  return save(wb, `student-history-${(s.roll || s.name).replace(/[^a-z0-9]+/gi, "-")}-${ymd()}.xlsx`);
}
