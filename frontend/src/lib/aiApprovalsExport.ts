/**
 * SR 48: Excel download of the Super Admin's AI Round Approvals list (the rows for the current filters).
 * Lazy-imported so exceljs stays out of the main bundle.
 */
import ExcelJS from "exceljs";
import { AI_STAGE_STATUS_LABEL, type AiApprovalRow } from "@/services/placereadyService";

const HEADER_FILL = "FFEEF6F0";
const TITLE_COLOR = "FF14532D";
const MUTED = "FF5B6B63";

export async function downloadAiApprovals(rows: AiApprovalRow[], status: "pending" | "approved", scope: string): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(status === "pending" ? "Eligible for AI round" : "Approved");
  ws.addRow([status === "pending" ? "Students eligible for their next AI round" : "Approved AI rounds"]).font = {
    bold: true,
    size: 15,
    color: { argb: TITLE_COLOR },
  };
  ws.addRow([`${scope} · ${rows.length} student${rows.length === 1 ? "" : "s"} · exported ${new Date().toLocaleString()}`]).font = {
    size: 10,
    color: { argb: MUTED },
  };
  const headers = [
    "Student",
    "Enrollment No.",
    "Branch",
    "Drive",
    "Company",
    "AI round",
    "Earlier stages cleared",
    "Last gate",
    "Gate score",
    "Registered on",
    ...(status === "approved" ? ["Approved by", "Approved on", "AI round status"] : []),
  ];
  const h = ws.addRow(headers);
  h.eachCell((c) => {
    c.font = { bold: true };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
  });
  for (const r of rows) {
    ws.addRow([
      r.name,
      r.enrollment,
      r.branch ?? "",
      r.drive_name,
      r.company,
      r.stage_key,
      `${r.cleared_before} / ${r.total_before}`,
      r.last_gate?.key ?? "—",
      r.last_gate?.score ?? "",
      new Date(r.registered_at),
      ...(status === "approved" ? [r.approved_by ?? "", r.approved_at ? new Date(r.approved_at) : "", AI_STAGE_STATUS_LABEL[r.stage_status ?? ""] ?? r.stage_status ?? ""] : []),
    ]);
  }
  if (!rows.length) ws.addRow(["No students."]).getCell(1).font = { italic: true, color: { argb: MUTED } };
  [28, 16, 30, 30, 20, 18, 12, 16, 10, 14, 20, 14, 16].slice(0, headers.length).forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.getColumn(10).numFmt = "dd-mmm-yyyy";
  if (status === "approved") ws.getColumn(12).numFmt = "dd-mmm-yyyy";
  ws.views = [{ state: "frozen", ySplit: 3 }];

  const filename = `ai-round-${status}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.xlsx`;
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return filename;
}
