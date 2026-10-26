/**
 * Campus Employability Report workbook — builds the 6-sheet .xlsx from the `/pr/reports/employability`
 * payload (mirrors the reference INOSPIRE mastersheet: Report Cards · Individual Card · Detailed Scores ·
 * Cohort Summary · Readiness Analysis · Not Assessed). Pure exceljs; imported lazily by ReportsPage so
 * the ~1 MB library stays out of the main bundle.
 */
import ExcelJS from "exceljs";
import type { EmployabilityReport, ReportCard, ReportGroupStat } from "@/services/placereadyService";

// ARGB fills — exceljs needs hex, readinessColors.ts uses hsl() for the web.
const BAND_FILL: Record<string, { fill: string; font: string }> = {
  "Highly Recommended": { fill: "FF1E7A3E", font: "FFFFFFFF" },
  "Placement Ready": { fill: "FF3BAA5C", font: "FFFFFFFF" },
  "Job Ready": { fill: "FFF5C518", font: "FF1C2B24" },
  Developing: { fill: "FFF2842B", font: "FFFFFFFF" },
  Beginner: { fill: "FFD64545", font: "FFFFFFFF" },
};
const GREEN_BG = "FFD9F0DF";
const YELLOW_BG = "FFFFF3C4";
const RED_BG = "FFFADADA";
const HEADER_FILL = "FFEEF6F0";
const TITLE_COLOR = "FF14532D";
const MUTED = "FF5B6B63";

type Cell = ExcelJS.Cell;
type Sheet = ExcelJS.Worksheet;

const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin: ExcelJS.Border = { style: "thin", color: { argb: "FFD7E2DB" } };
const boxBorder = { top: thin, left: thin, bottom: thin, right: thin };

function title(ws: Sheet, text: string, sub?: string) {
  const t = ws.addRow([text]);
  t.font = { bold: true, size: 15, color: { argb: TITLE_COLOR } };
  t.height = 24;
  const s = ws.addRow([sub ?? ""]);
  s.font = { size: 10, color: { argb: MUTED } };
}

function header(ws: Sheet, cells: string[]): ExcelJS.Row {
  const row = ws.addRow(cells);
  row.eachCell((c) => {
    c.font = { bold: true };
    c.fill = solid(HEADER_FILL);
    c.border = boxBorder;
    c.alignment = { vertical: "middle", wrapText: true };
  });
  row.height = 30;
  return row;
}

function sectionTitle(ws: Sheet, text: string) {
  ws.addRow([]);
  const r = ws.addRow([text]);
  r.font = { bold: true, size: 12, color: { argb: TITLE_COLOR } };
}

function bandCell(c: Cell, band: string) {
  const style = BAND_FILL[band];
  if (!style) return;
  c.fill = solid(style.fill);
  c.font = { bold: true, color: { argb: style.font } };
  c.alignment = { horizontal: "center" };
}

/** Colour a numeric score range: ≥76 green · 61–75 yellow · <61 red. Blank cells stay uncoloured. */
function scoreFormatting(ws: Sheet, ref: string, anchor: string, priorityBase: number) {
  ws.addConditionalFormatting({
    ref,
    rules: [
      { type: "expression", priority: priorityBase, formulae: [`AND(ISNUMBER(${anchor}),${anchor}>=76)`], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: GREEN_BG } } } },
      { type: "expression", priority: priorityBase + 1, formulae: [`AND(ISNUMBER(${anchor}),${anchor}>=61,${anchor}<76)`], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: YELLOW_BG } } } },
      { type: "expression", priority: priorityBase + 2, formulae: [`AND(ISNUMBER(${anchor}),${anchor}<61)`], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: RED_BG } } } },
    ],
  });
}

function colLetter(n: number): string {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

function widths(ws: Sheet, ws_widths: number[]) {
  ws_widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
}

const pctFmt = "0%";
const fmtDate = (iso: string) => new Date(iso);

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------

interface ReportCardsLayout {
  firstDataRow: number;
  lastDataRow: number;
  /** 1-based column index per field on the Report Cards sheet (used by Individual Card formulas). */
  col: Record<string, number>;
}

function sheetReportCards(wb: ExcelJS.Workbook, r: EmployabilityReport): ReportCardsLayout {
  const ws = wb.addWorksheet("Report Cards");
  const hasDrive = !!r.meta.drive && r.meta.drive.threshold > 0;
  const hasAi = r.report_cards.some((c) => c.ai);
  title(
    ws,
    "Campus Employability Assessment  ·  Student Report Cards",
    `${r.meta.scope_label} · ${r.cohort.n} assessed students · ${r.meta.score_basis} · weighted readiness 0–100`,
  );

  const cols: { key: string; label: string; width: number }[] = [
    { key: "roll", label: "Enrollment No.", width: 16 },
    { key: "name", label: "Student Name", width: 30 },
    { key: "institute", label: "Institute", width: 26 },
    { key: "course", label: "Course", width: 26 },
    { key: "branch", label: "Branch", width: 26 },
    { key: "batch", label: "Batch", width: 10 },
    { key: "passing_year", label: "Passing year", width: 9 },
    { key: "cgpa", label: "CGPA", width: 8 },
    { key: "overall", label: "Overall", width: 9 },
    { key: "band", label: "Band", width: 20 },
    { key: "rank", label: "Rank", width: 7 },
    ...r.pillars.map((p) => ({ key: `pillar:${p}`, label: p, width: 14 })),
    { key: "stages_total", label: "Stages scored", width: 9 },
    { key: "drives_total", label: "Drives", width: 8 },
  ];
  if (hasAi) {
    cols.push(
      { key: "ai:communication", label: "AI interview · Communication", width: 14 },
      { key: "ai:technical_accuracy", label: "AI interview · Technical", width: 14 },
      { key: "ai:confidence", label: "AI interview · Confidence", width: 14 },
      { key: "ai:relevance", label: "AI interview · Relevance", width: 14 },
    );
  }
  if (hasDrive) cols.push({ key: "cutoff", label: `Meets drive cut-off (${r.meta.drive!.threshold}%)`, width: 16 });
  cols.push({ key: "summary", label: "Summary", width: 90 });
  if (r.report_cards.some((c) => c.ai_summary)) cols.push({ key: "ai_verdict", label: "AI verdict", width: 70 });

  header(ws, cols.map((c) => c.label));
  const firstDataRow = ws.rowCount + 1;
  const col: Record<string, number> = {};
  cols.forEach((c, i) => (col[c.key] = i + 1));

  const valueOf = (card: ReportCard, key: string): ExcelJS.CellValue => {
    if (key.startsWith("pillar:")) return card.pillars[key.slice(7)] ?? null;
    if (key === "ai_verdict") return card.ai_summary?.verdict ?? null;
    if (key.startsWith("ai:")) return card.ai?.[key.slice(3) as keyof NonNullable<ReportCard["ai"]>] ?? null;
    if (key === "cutoff") {
      const e = card.drive_eligibility;
      return e ? (e.bucket === "eligible" ? "Yes" : e.bucket === "borderline" ? "Borderline" : "No") : null;
    }
    return (card as unknown as Record<string, ExcelJS.CellValue>)[key] ?? null;
  };

  for (const card of r.report_cards) {
    const row = ws.addRow(cols.map((c) => valueOf(card, c.key)));
    row.getCell(col.roll).numFmt = "@";
    row.getCell(col.cgpa).numFmt = "0.00";
    bandCell(row.getCell(col.band), card.band);
    const sc = row.getCell(col.summary);
    sc.alignment = { wrapText: true, vertical: "top" };
    if (col.ai_verdict) row.getCell(col.ai_verdict).alignment = { wrapText: true, vertical: "top" };
    row.alignment = { vertical: "top" };
  }
  const lastDataRow = ws.rowCount;
  widths(ws, cols.map((c) => c.width));
  ws.views = [{ state: "frozen", xSplit: 2, ySplit: 3 }];
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: cols.length } };

  if (lastDataRow >= firstDataRow) {
    const scoreCols = [col.overall, ...r.pillars.map((p) => col[`pillar:${p}`]), ...(hasAi ? ["ai:communication", "ai:technical_accuracy", "ai:confidence", "ai:relevance"].map((k) => col[k]) : [])];
    scoreCols.forEach((ci, i) => {
      const L = colLetter(ci);
      scoreFormatting(ws, `${L}${firstDataRow}:${L}${lastDataRow}`, `${L}${firstDataRow}`, 10 + i * 3);
    });
  }
  return { firstDataRow, lastDataRow, col };
}

function sheetIndividualCard(wb: ExcelJS.Workbook, r: EmployabilityReport, layout: ReportCardsLayout) {
  const ws = wb.addWorksheet("Individual Card");
  const first = r.report_cards[0];
  title(ws, "Individual Student Card", "Pick an enrollment number in B3 — every figure and the summary update automatically.");
  const { firstDataRow: f, lastDataRow: l, col } = layout;
  const range = (key: string) => `'Report Cards'!$${colLetter(col[key])}$${f}:$${colLetter(col[key])}$${l}`;
  const lookup = (key: string) => `IFERROR(INDEX(${range(key)},MATCH($B$3,${range("roll")},0)),"")`;
  const avgOf = (key: string) => `IFERROR(ROUND(AVERAGE(${range(key)}),1),"")`;

  const sel = ws.addRow(["Select student (Enrollment No.):", first?.roll ?? ""]);
  sel.getCell(1).font = { bold: true };
  const selCell = sel.getCell(2);
  selCell.numFmt = "@";
  selCell.font = { bold: true, size: 12, color: { argb: TITLE_COLOR } };
  selCell.fill = solid("FFFFF3C4");
  selCell.border = boxBorder;
  if (l >= f) {
    wb.definedNames.add(`'Report Cards'!$${colLetter(col.roll)}$${f}:$${colLetter(col.roll)}$${l}`, "RollList");
    selCell.dataValidation = { type: "list", allowBlank: false, showErrorMessage: true, errorTitle: "Unknown enrollment", error: "Pick a value from the list.", formulae: ["RollList"] };
  }
  ws.addRow([]);

  const put = (label: string, key: string, val: ExcelJS.CellValue, numFmt?: string) => {
    const row = ws.addRow([label]);
    row.getCell(1).font = { bold: true };
    const c = row.getCell(2);
    c.value = { formula: lookup(key), result: val ?? undefined } as ExcelJS.CellFormulaValue;
    if (numFmt) c.numFmt = numFmt;
    return row;
  };
  put("Student", "name", first?.name ?? "");
  put("Institute", "institute", first?.institute ?? "");
  put("Course", "course", first?.course ?? "");
  put("Branch", "branch", first?.branch ?? "");
  put("Batch", "batch", first?.batch ?? "");
  const ov = put("Overall readiness (0–100)", "overall", first?.overall ?? null, "0");
  ov.getCell(2).font = { bold: true, size: 14, color: { argb: TITLE_COLOR } };
  const bandRow = put("Band", "band", first?.band ?? "");
  bandRow.getCell(2).font = { bold: true };

  sectionTitle(ws, "Pillar profile — student vs cohort");
  header(ws, ["Pillar", "Student", "Cohort avg", "Gap", "Weight"]);
  for (const p of r.pillars) {
    const key = `pillar:${p}`;
    const studentVal = first?.pillars[p] ?? null;
    const cohortVal = r.cohort.pillar_means.find((m) => m.label === p)?.mean ?? null;
    const row = ws.addRow([p]);
    row.getCell(2).value = { formula: lookup(key), result: studentVal ?? undefined } as ExcelJS.CellFormulaValue;
    row.getCell(3).value = { formula: avgOf(key), result: cohortVal ?? undefined } as ExcelJS.CellFormulaValue;
    row.getCell(4).value = { formula: `IF(OR(B${row.number}="",C${row.number}=""),"",B${row.number}-C${row.number})`, result: studentVal !== null && cohortVal !== null ? Math.round((studentVal - cohortVal) * 10) / 10 : undefined } as ExcelJS.CellFormulaValue;
    row.getCell(5).value = r.meta.pillar_weights.find((w) => w.label === p)?.weight ?? null;
    row.getCell(2).numFmt = "0";
    row.getCell(3).numFmt = "0.0";
    row.getCell(4).numFmt = "+0.0;-0.0;0";
  }
  if (r.pillars.length) {
    const start = ws.rowCount - r.pillars.length + 1;
    scoreFormatting(ws, `B${start}:B${ws.rowCount}`, `B${start}`, 50);
  }

  if (r.report_cards.some((c) => c.ai)) {
    sectionTitle(ws, "AI interview rubric (latest scored session)");
    header(ws, ["Rubric", "Score"]);
    for (const [key, label] of [["ai:communication", "Communication"], ["ai:technical_accuracy", "Technical accuracy"], ["ai:confidence", "Confidence"], ["ai:relevance", "Relevance"]] as const) {
      const row = ws.addRow([label]);
      row.getCell(2).value = { formula: lookup(key), result: first?.ai?.[key.slice(3) as keyof NonNullable<ReportCard["ai"]>] ?? undefined } as ExcelJS.CellFormulaValue;
      row.getCell(2).numFmt = "0";
    }
  }

  sectionTitle(ws, "Detailed summary");
  const sum = ws.addRow([""]);
  const sc = sum.getCell(1);
  sc.value = { formula: lookup("summary"), result: first?.summary ?? "" } as ExcelJS.CellFormulaValue;
  sc.alignment = { wrapText: true, vertical: "top" };
  ws.mergeCells(sum.number, 1, sum.number, 5);
  sum.height = 64;

  widths(ws, [34, 30, 14, 10, 10]);
}

function sheetDetailedScores(wb: ExcelJS.Workbook, r: EmployabilityReport) {
  const ws = wb.addWorksheet("Detailed Scores");
  const hasAi = r.detailed.some((d) => d.ai);
  title(ws, "Detailed scores (0–100) — the stage results behind each pillar", `${r.meta.score_basis}. A blank cell = that stage was never scored for the student.`);

  const idCols = ["Enrollment No.", "Student Name", "Institute", "Branch"];
  // Pillar group row above the stage headers.
  const groupRow = ws.addRow([...idCols.map(() => ""), ...r.stage_keys.map((s) => s.pillar), ...(hasAi ? ["AI interview", "AI interview", "AI interview", "AI interview", "AI interview"] : [])]);
  groupRow.eachCell((c, n) => {
    if (n > idCols.length && c.value) {
      c.font = { bold: true, size: 9, color: { argb: MUTED } };
      c.alignment = { horizontal: "center" };
    }
  });
  header(ws, [...idCols, ...r.stage_keys.map((s) => s.key), ...(hasAi ? ["Communication", "Technical accuracy", "Confidence", "Relevance", "Overall"] : [])]);
  const first = ws.rowCount + 1;
  for (const d of r.detailed) {
    const row = ws.addRow([
      d.roll,
      d.name,
      d.institute,
      d.branch,
      ...r.stage_keys.map((s) => d.stages[s.key] ?? null),
      ...(hasAi ? [d.ai?.communication ?? null, d.ai?.technical_accuracy ?? null, d.ai?.confidence ?? null, d.ai?.relevance ?? null, d.ai?.overall ?? null] : []),
    ]);
    row.getCell(1).numFmt = "@";
  }
  const last = ws.rowCount;
  const scoreCount = r.stage_keys.length + (hasAi ? 5 : 0);
  widths(ws, [16, 30, 26, 26, ...Array.from({ length: scoreCount }, () => 14)]);
  ws.views = [{ state: "frozen", xSplit: 2, ySplit: 4 }];
  if (last >= first && scoreCount) {
    const L1 = colLetter(idCols.length + 1);
    const L2 = colLetter(idCols.length + scoreCount);
    scoreFormatting(ws, `${L1}${first}:${L2}${last}`, `${L1}${first}`, 10);
  }
}

/** SR 38 — marks won and lost per skill: cohort roll-up on top, one row per student × test × skill below. */
function sheetSkills(wb: ExcelJS.Workbook, r: EmployabilityReport) {
  const ws = wb.addWorksheet("Skill Breakdown");
  title(ws, "Skill-wise results", "From each student's latest attempt per test. Below 70% of a skill's marks = priority revision area.");
  if (!r.cohort.skills.length) {
    ws.addRow(["No skill-tagged questions in these tests yet — tag questions with skills in Content → Question Banks."]).getCell(1).font = { italic: true, color: { argb: MUTED } };
    widths(ws, [90]);
    return;
  }
  sectionTitle(ws, "Cohort — weakest skills first");
  header(ws, ["Test", "Skill", "Students", "Mean %", "Students below 70%"]);
  for (const k of r.cohort.skills) {
    const row = ws.addRow([k.test, k.skill, k.students, k.mean_pct / 100, k.weak_students]);
    row.getCell(4).numFmt = pctFmt;
    row.getCell(4).fill = solid(k.mean_pct >= 70 ? GREEN_BG : k.mean_pct >= 41 ? YELLOW_BG : RED_BG);
  }
  sectionTitle(ws, "Per student");
  header(ws, ["Enrollment No.", "Student Name", "Branch", "Test", "Test score", "Skill", "Earned", "Possible", "%"]);
  for (const c of r.report_cards) {
    for (const t of c.skills) {
      for (const k of t.skills) {
        const row = ws.addRow([c.roll, c.name, c.branch, t.test, `${t.earned}/${t.possible}`, k.skill, k.earned, k.possible, k.pct / 100]);
        row.getCell(1).numFmt = "@";
        row.getCell(9).numFmt = pctFmt;
        if (k.weak) row.getCell(9).fill = solid(YELLOW_BG);
      }
    }
  }
  widths(ws, [16, 30, 26, 22, 12, 26, 9, 9, 9]);
}

/** SR 37 — cached AI summaries (drive + per-student SWOT). Omitted when none have been generated. */
function sheetAiSummaries(wb: ExcelJS.Workbook, r: EmployabilityReport) {
  const cards = r.report_cards.filter((c) => c.ai_summary);
  if (!cards.length && !r.ai_drive_summary) return;
  const ws = wb.addWorksheet("AI Summaries");
  title(ws, "AI summaries", "Generated from each student's scores, interview rubrics and skill results. Regenerate from Reports after new results.");
  const wrap = { wrapText: true, vertical: "top" } as const;
  if (r.ai_drive_summary) {
    sectionTitle(ws, "Cohort");
    const d = r.ai_drive_summary;
    for (const [k, v] of [
      ["Summary", d.summary],
      ["Highlights", d.highlights.join("\n")],
      ["Risks", d.risks.join("\n")],
      ["Recommendations", d.recommendations.map((x) => `${x.title}${x.detail ? ` — ${x.detail}` : ""}`).join("\n")],
    ]) {
      const row = ws.addRow([k, v]);
      row.getCell(1).font = { bold: true };
      row.getCell(2).alignment = wrap;
    }
  }
  if (cards.length) {
    sectionTitle(ws, "Students");
    header(ws, ["Enrollment No.", "Student Name", "Verdict", "Strengths", "Weaknesses", "Opportunities", "Threats", "What to work on"]);
    for (const c of cards) {
      const a = c.ai_summary!;
      const row = ws.addRow([
        c.roll,
        c.name,
        a.verdict,
        a.swot.strengths.join("\n"),
        a.swot.weaknesses.join("\n"),
        a.swot.opportunities.join("\n"),
        a.swot.threats.join("\n"),
        a.work_on.map((x, i) => `${i + 1}. ${x.title}${x.detail ? ` — ${x.detail}` : ""}`).join("\n"),
      ]);
      row.getCell(1).numFmt = "@";
      row.eachCell((cell, n) => n > 2 && (cell.alignment = wrap));
    }
  }
  widths(ws, [16, 30, 50, 40, 40, 40, 40, 60]);
}

function sheetCohortSummary(wb: ExcelJS.Workbook, r: EmployabilityReport) {
  const ws = wb.addWorksheet("Cohort Summary");
  const c = r.cohort;
  title(ws, `Cohort summary — ${c.n} assessed students`, `${r.meta.scope_label} · generated ${new Date(r.meta.generated_at).toLocaleString()}`);

  sectionTitle(ws, "Headline");
  const kv = (k: string, v: ExcelJS.CellValue, fmt?: string) => {
    const row = ws.addRow([k, v]);
    row.getCell(1).font = { bold: true };
    if (fmt) row.getCell(2).numFmt = fmt;
  };
  kv("Students in scope", r.meta.counts.in_scope);
  kv("Assessed (scored ≥ 1 stage)", c.n);
  kv("Not assessed", r.meta.counts.not_assessed_total);
  kv("Overall mean", c.mean, "0.0");
  kv("Overall median", c.median, "0.0");
  kv(`At risk (${r.meta.at_risk_definition})`, c.at_risk);
  kv("At-risk share", c.at_risk_pct, pctFmt);
  if (r.meta.drive) {
    kv("Drive", `${r.meta.drive.name} (${r.meta.drive.company})`);
    if (r.meta.drive.threshold > 0) kv(`Meets drive cut-off (${r.meta.drive.threshold}%)`, r.meta.counts.meets_drive_cutoff);
  }
  kv("Generated at", fmtDate(r.meta.generated_at), "yyyy-mm-dd hh:mm");

  sectionTitle(ws, "Band distribution");
  header(ws, ["Band", "Min score", "Students", "Share"]);
  for (const b of c.band_mix) {
    const row = ws.addRow([b.band, r.meta.bands.find((x) => x.band === b.band)?.min ?? null, b.count, b.pct]);
    bandCell(row.getCell(1), b.band);
    row.getCell(4).numFmt = pctFmt;
  }

  sectionTitle(ws, "Pillar means (weighted readiness model)");
  header(ws, ["Pillar", "Weight", "Students with pillar", "Mean"]);
  for (const p of c.pillar_means) {
    const row = ws.addRow([p.label, p.weight, p.n, p.mean]);
    row.getCell(4).numFmt = "0.0";
  }
  if (c.pillar_means.length) scoreFormatting(ws, `D${ws.rowCount - c.pillar_means.length + 1}:D${ws.rowCount}`, `D${ws.rowCount - c.pillar_means.length + 1}`, 60);
  const note = ws.addRow(["Pillars missing for a student are left out and the remaining weights are renormalised, so the overall is never dragged down by an unassessed pillar."]);
  note.getCell(1).font = { italic: true, size: 9, color: { argb: MUTED } };

  const groupTable = (label: string, rows: ({ key: string } & ReportGroupStat)[]) => {
    sectionTitle(ws, `By ${label}`);
    header(ws, [label, "Students", "Median", "Mean", "At-risk share", "Weakest pillar"]);
    for (const g of rows) {
      const row = ws.addRow([g.key, g.n, g.median, g.mean, g.at_risk_pct, g.weakest_pillar ?? ""]);
      row.getCell(3).numFmt = "0.0";
      row.getCell(4).numFmt = "0.0";
      row.getCell(5).numFmt = pctFmt;
    }
    if (rows.length) scoreFormatting(ws, `C${ws.rowCount - rows.length + 1}:D${ws.rowCount}`, `C${ws.rowCount - rows.length + 1}`, 70 + (label === "Branch" ? 0 : 3));
  };
  groupTable("Branch", c.by_branch.map((b) => ({ key: b.branch, ...b })));
  groupTable("Institute", c.by_institute.map((b) => ({ key: b.institute, ...b })));

  sectionTitle(ws, "Score distribution — by band");
  header(ws, ["Score range", "Band", "Students", "Share"]);
  for (const h of c.histogram_bands) {
    const row = ws.addRow([h.bucket, h.band, h.count, c.n ? h.count / c.n : 0]);
    bandCell(row.getCell(2), h.band);
    row.getCell(4).numFmt = pctFmt;
  }
  sectionTitle(ws, "Score distribution — 10-point buckets");
  header(ws, ["Score range", "Students", "Share"]);
  for (const h of c.histogram_deciles) {
    const row = ws.addRow([h.bucket, h.count, c.n ? h.count / c.n : 0]);
    row.getCell(3).numFmt = pctFmt;
  }
  widths(ws, [36, 20, 18, 12, 14, 20]);
}

function sheetAnalysis(wb: ExcelJS.Workbook, r: EmployabilityReport) {
  const ws = wb.addWorksheet("Readiness Analysis");
  const a = r.analysis;
  title(ws, "Readiness analysis & insights", "Where the risk sits, written vs live performance, what moves together, and what to do next.");

  sectionTitle(ws, "Risk concentration by pillar (share of students in each score range)");
  header(ws, ["Pillar", "Students", "< 41 (Beginner)", "41–60 (Developing)", "61–75 (Job Ready)", "≥ 76 (Ready)"]);
  for (const p of a.risk_by_pillar) {
    const row = ws.addRow([p.label, p.n, p.pct_lt41, p.pct_41_60, p.pct_61_75, p.pct_ge76]);
    [3, 4, 5, 6].forEach((i) => (row.getCell(i).numFmt = pctFmt));
    row.getCell(3).fill = solid(RED_BG);
    row.getCell(4).fill = solid("FFFBE3CF");
    row.getCell(5).fill = solid(YELLOW_BG);
    row.getCell(6).fill = solid(GREEN_BG);
  }

  sectionTitle(ws, "Written vs live");
  const w = a.written_vs_live;
  const defRow = ws.addRow([w.definition]);
  defRow.getCell(1).font = { italic: true, size: 9, color: { argb: MUTED } };
  header(ws, ["Measure", "Value"]);
  const kv = (k: string, v: ExcelJS.CellValue, fmt?: string) => {
    const row = ws.addRow([k, v]);
    if (fmt) row.getCell(2).numFmt = fmt;
  };
  kv("Written mean (Aptitude & Technical)", w.test_mean, "0.0");
  kv("Live mean (Communication)", w.live_mean, "0.0");
  kv("Gap (live − written)", w.gap, "+0.0;-0.0;0");
  kv("Correlation r (written ↔ live)", w.r, "0.00");
  kv("Students with both", w.n);
  const gapNote = ws.addRow([
    w.gap === null
      ? "Not enough data for the gap."
      : Math.abs(w.gap) < 5
        ? "Written and live performance move together — no delivery gap in this cohort."
        : w.gap < 0
          ? "Students clear the written bars but lose ground when the assessment becomes a live conversation — coach delivery, not content."
          : "Live communication runs ahead of the written fundamentals — strengthen aptitude and technical depth.",
  ]);
  gapNote.getCell(1).font = { italic: true, size: 9, color: { argb: MUTED } };

  sectionTitle(ws, "What moves together (Pearson r; |r| ≥ 0.5 strong · 0.3–0.5 moderate · < 0.3 weak)");
  header(ws, ["Measure A", "Measure B", "r", "Students", "Note"]);
  const corrRows = [...a.correlations.map((x) => [x.a, x.b, x.r, x.n, x.indicative ? "Indicative — fewer than 30 students" : ""]), ["CGPA", "Overall readiness", a.cgpa_vs_overall.r, a.cgpa_vs_overall.n, a.cgpa_vs_overall.r === null ? "Not enough CGPA data" : a.cgpa_vs_overall.indicative ? "Indicative — fewer than 30 students" : ""]];
  for (const c of corrRows) {
    const row = ws.addRow(c);
    row.getCell(3).numFmt = "0.00";
  }
  if (!a.correlations.length) ws.addRow(["Fewer than 10 students share any pair of pillars — correlations are not reported."]).getCell(1).font = { italic: true, size: 9, color: { argb: MUTED } };

  sectionTitle(ws, "Branch view");
  header(ws, ["Branch", "Students", "Median", "At-risk share", "Weakest pillar"]);
  for (const b of r.cohort.by_branch) {
    const row = ws.addRow([b.branch, b.n, b.median, b.at_risk_pct, b.weakest_pillar ?? ""]);
    row.getCell(3).numFmt = "0.0";
    row.getCell(4).numFmt = pctFmt;
  }

  sectionTitle(ws, "What to do next");
  header(ws, ["#", "Priority", "Why", "Actions"]);
  a.recommendations.forEach((rec, i) => {
    const row = ws.addRow([i + 1, rec.title, rec.why, rec.actions.map((x) => `• ${x}`).join("\n")]);
    row.getCell(2).font = { bold: true };
    [2, 3, 4].forEach((n) => (row.getCell(n).alignment = { wrapText: true, vertical: "top" }));
    row.height = Math.max(32, 16 * rec.actions.length + 4);
  });
  if (!a.recommendations.length) ws.addRow(["No assessed students in scope — nothing to recommend yet."]);

  widths(ws, [38, 34, 16, 18, 60, 18]);
}

function sheetNotAssessed(wb: ExcelJS.Workbook, r: EmployabilityReport) {
  const ws = wb.addWorksheet("Not Assessed");
  title(ws, "Not-assessed students — excluded from scoring", `${r.meta.counts.not_assessed_total} students in scope have no scored stage, so they have no readiness data. Listed for follow-up (make-up assessment / nudge).`);
  header(ws, ["Enrollment No.", "Student Name", "Institute", "Course", "Branch", "Batch", "Reason"]);
  for (const s of r.not_assessed) {
    const row = ws.addRow([s.roll, s.name, s.institute, s.course, s.branch, s.batch, s.reason]);
    row.getCell(1).numFmt = "@";
  }
  const more = r.meta.counts.not_assessed_total - r.not_assessed.length;
  if (more > 0) ws.addRow([`… and ${more} more (list capped at ${r.not_assessed.length})`]).getCell(1).font = { italic: true, color: { argb: MUTED } };
  if (!r.not_assessed.length) ws.addRow(["Every student in scope has at least one scored stage."]).getCell(1).font = { italic: true, color: { argb: MUTED } };
  widths(ws, [16, 30, 26, 26, 26, 10, 34]);
  ws.views = [{ state: "frozen", ySplit: 3 }];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Build the workbook (no DOM needed — also used by the node-side verification script). */
export function buildEmployabilityWorkbook(report: EmployabilityReport): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "PlaceReady";
  wb.created = new Date(report.meta.generated_at);
  wb.calcProperties.fullCalcOnLoad = true;
  const layout = sheetReportCards(wb, report);
  sheetIndividualCard(wb, report, layout);
  sheetDetailedScores(wb, report);
  sheetSkills(wb, report);
  sheetAiSummaries(wb, report);
  sheetCohortSummary(wb, report);
  sheetAnalysis(wb, report);
  sheetNotAssessed(wb, report);
  return wb;
}

export function employabilityReportFilename(report: EmployabilityReport): string {
  const slug = (report.meta.drive?.name ?? report.meta.scope_label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "all";
  const d = new Date(report.meta.generated_at);
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `employability-report-${slug}-${ymd}.xlsx`;
}

/** Build + trigger the browser download. */
export async function downloadEmployabilityReport(report: EmployabilityReport): Promise<string> {
  const wb = buildEmployabilityWorkbook(report);
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = employabilityReportFilename(report);
  a.click();
  URL.revokeObjectURL(url);
  return a.download;
}
