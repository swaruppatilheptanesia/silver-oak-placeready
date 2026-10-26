/**
 * Shared HTML/CSS for the report PDFs — styled after SOU's "Campus Employability Assessment" card
 * (dark header band, orange score ring, You-vs-cohort bars, /10 panel bars, amber/green topic bars).
 * Montserrat is embedded (base64) so the output never depends on the server's installed fonts.
 */
import fs from 'fs';
import path from 'path';

export const C = {
  ink: '#1b1c1f',
  muted: '#6b7079',
  faint: '#a0a4ad',
  line: '#e6e8ec',
  track: '#e3e5ea',
  cohort: '#c9cdd6',
  orange: '#f26b21',
  orangeSoft: '#fbe8dd',
  purple: '#5b2bb5',
  purpleSoft: '#ece5f7',
  green: '#2e9e6a',
  amber: '#eba01f',
  red: '#d64545',
  pinkSoft: '#fce6ee',
  pink: '#d81b60',
};

let fontCss: string | null = null;
function fonts(): string {
  if (fontCss !== null) return fontCss;
  try {
    const dir = path.dirname(require.resolve('@fontsource/montserrat/package.json'));
    fontCss = [400, 500, 600, 700, 800]
      .map((w) => {
        const b64 = fs.readFileSync(path.join(dir, 'files', `montserrat-latin-${w}-normal.woff2`)).toString('base64');
        return `@font-face{font-family:'Montserrat';font-style:normal;font-weight:${w};src:url(data:font/woff2;base64,${b64}) format('woff2');}`;
      })
      .join('\n');
  } catch {
    fontCss = '';
  }
  return fontCss;
}

export const esc = (v: unknown): string =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const fmtDate = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—';
export const fmtDateTime = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—';

/** Topic/test bar colour: green ≥ 70%, amber below (the reference's "priority revision" amber). */
export const pctColor = (pct: number | null | undefined) => (pct === null || pct === undefined ? C.faint : pct >= 70 ? C.green : pct >= 41 ? C.amber : C.red);

export function bar(pct: number, color: string, h = 9): string {
  const w = Math.max(0, Math.min(100, pct));
  return `<div class="track" style="height:${h}px"><div class="fill" style="width:${w}%;background:${color}"></div></div>`;
}

const CSS = `
@page { size: A4; margin: 0 0 12mm 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: 'Montserrat', Helvetica, Arial, sans-serif; color: ${C.ink}; font-size: 9.5pt; line-height: 1.45; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.doc { padding: 12mm 18mm 4mm; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.doc + .doc { break-before: page; }
.band { background: #161616; color: #fff; margin: -12mm -18mm 8mm; padding: 11mm 18mm 9mm; display: flex; justify-content: space-between; align-items: center; }
.eyebrow { color: ${C.orange}; font-weight: 700; font-size: 7.5pt; letter-spacing: .09em; text-transform: uppercase; }
.band h1 { font-size: 22pt; font-weight: 800; margin: 3px 0 2px; }
.band .sub { color: #c9cbd1; font-size: 9pt; }
.ring { width: 27mm; text-align: center; }
.ring .dot { width: 27mm; height: 27mm; border-radius: 50%; background: ${C.orange}; color: #fff; display: flex; align-items: center; justify-content: center; font-size: 26pt; font-weight: 800; }
.ring .lbl { color: ${C.orange}; font-weight: 700; font-size: 9pt; margin-top: 4px; }
h2 { font-size: 13pt; font-weight: 700; margin: 14px 0 6px; }
h2.big { font-size: 18pt; font-weight: 800; margin: 2px 0 10px; }
h3 { font-size: 10.5pt; font-weight: 700; margin: 10px 0 6px; }
p { margin: 0 0 6px; }
.muted { color: ${C.muted}; }
.small { font-size: 8pt; }
.legend { display: flex; gap: 16px; font-size: 7.5pt; color: ${C.muted}; margin: 0 0 6px 32mm; }
.legend i { display: inline-block; width: 14px; height: 7px; border-radius: 2px; margin-right: 5px; vertical-align: middle; }
.track { background: ${C.track}; border-radius: 99px; overflow: hidden; }
.fill { height: 100%; border-radius: 99px; }
.pillar { display: grid; grid-template-columns: 30mm 1fr 10mm; column-gap: 4mm; align-items: center; margin: 7px 0; break-inside: avoid; }
.pillar .name { text-align: right; font-weight: 600; font-size: 9pt; }
.pillar .bars > div + div { margin-top: 3px; }
.pillar .vals { font-size: 8pt; line-height: 1.55; }
.pillar .vals b { color: ${C.orange}; }
.pillar .vals span { color: ${C.faint}; }
.signals { display: flex; gap: 8mm; break-inside: avoid; }
.signal { flex: 1; border-radius: 8px; padding: 12px 14px; display: flex; gap: 12px; align-items: center; }
.signal .num { font-size: 26pt; font-weight: 800; }
.signal .t { font-weight: 700; font-size: 9.5pt; }
.todo { display: flex; gap: 10px; margin: 8px 0; break-inside: avoid; }
.todo .n { flex: 0 0 18px; height: 18px; border-radius: 50%; background: ${C.orange}; color: #fff; font-size: 8pt; font-weight: 700; display: flex; align-items: center; justify-content: center; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; column-gap: 12mm; row-gap: 2px; }
.dim { display: grid; grid-template-columns: 38mm 1fr 11mm; column-gap: 3mm; align-items: center; margin: 4px 0; font-size: 8.5pt; color: #3b3e44; }
.dim b { text-align: right; font-size: 8.5pt; }
.panel { break-inside: avoid; }
.note { border-radius: 8px; padding: 10px 14px; margin: 12px 0; break-inside: avoid; }
.note .t { font-weight: 700; margin-bottom: 3px; }
.tiles { display: flex; gap: 6mm; flex-wrap: wrap; break-inside: avoid; }
.tile { flex: 1 1 0; min-width: 34mm; border: 1.5px solid ${C.line}; border-radius: 8px; padding: 10px 14px; }
.tile .v { font-size: 22pt; font-weight: 800; }
.tile .k { font-weight: 700; font-size: 9pt; }
.topic { display: grid; grid-template-columns: 34mm 1fr 10mm; column-gap: 3mm; align-items: center; margin: 3px 0; font-size: 8.2pt; color: #3b3e44; break-inside: avoid; }
.topic b { text-align: right; }
.swot { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; break-inside: avoid; }
.swot > div { border-radius: 8px; padding: 9px 12px; }
.swot ul { margin: 4px 0 0; padding-left: 15px; }
.swot li { margin: 2px 0; }
table { width: 100%; border-collapse: collapse; font-size: 8.3pt; }
th { text-align: left; font-weight: 700; color: ${C.muted}; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .04em; border-bottom: 1.5px solid ${C.line}; padding: 5px 6px; }
td { border-bottom: 1px solid ${C.line}; padding: 5px 6px; vertical-align: top; }
tr { break-inside: avoid; }
td.num, th.num { text-align: right; }
.kpis { display: flex; gap: 5mm; margin: 4px 0 10px; }
.kpi { flex: 1; border: 1.5px solid ${C.line}; border-radius: 8px; padding: 9px 12px; }
.kpi .v { font-size: 18pt; font-weight: 800; }
.kpi .k { font-size: 7.5pt; color: ${C.muted}; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
.stack { display: flex; height: 14px; border-radius: 99px; overflow: hidden; }
.chip { display: inline-block; border-radius: 99px; padding: 1px 8px; font-size: 7.5pt; font-weight: 700; }
.transcript { font-size: 8pt; border-left: 3px solid ${C.line}; padding-left: 8px; margin: 4px 0 8px; }
.transcript p { margin: 2px 0; }
.avoid { break-inside: avoid; }
`;

export function htmlDoc(title: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${fonts()}\n${CSS}</style></head><body>${body}</body></html>`;
}

export function header(eyebrow: string, name: string, sub: string, ring?: { value: number | string; label: string }): string {
  return `<div class="band"><div><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(name)}</h1><div class="sub">${esc(sub)}</div></div>${
    ring ? `<div class="ring"><div class="dot">${esc(ring.value)}</div><div class="lbl">${esc(ring.label)}</div></div>` : ''
  }</div>`;
}

export const BAND_COLORS: Record<string, string> = {
  'Highly Recommended': '#1f7a4d',
  'Placement Ready': C.green,
  'Job Ready': '#3b82c4',
  Developing: C.amber,
  Beginner: C.red,
};
