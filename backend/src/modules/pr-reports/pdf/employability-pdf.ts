/**
 * Drive / employability report PDF (SR 18): cohort pages + one individual card per student, laid out
 * after SOU's Campus Employability Assessment card. Sections with no data for a student are omitted.
 */
import type { ReportCard } from '../pr-reports.service';
import type { buildEmployabilityReport } from '../pr-reports.service';
import { BAND_COLORS, C, bar, esc, fmtDateTime, header, htmlDoc, pctColor } from './html';

type Report = Awaited<ReturnType<typeof buildEmployabilityReport>>;

const EYEBROW_CARD = 'Campus Employability Assessment · Individual Report';
const EYEBROW_COHORT = 'Campus Employability Assessment · Cohort Report';

// ---------------------------------------------------------------------------
// Individual card
// ---------------------------------------------------------------------------

function confidenceSignals(c: ReportCard): string {
  const sig = c.rounds
    .filter((r) => r.kind === 'ai')
    .map((r) => ({ stage: r.stage_key, v: r.dims.find((d) => d.label === 'Confidence')?.score10 }))
    .filter((x): x is { stage: string; v: number } => typeof x.v === 'number')
    .slice(0, 2);
  if (!sig.length) return '';
  const styles = [
    { bg: C.orangeSoft, fg: C.orange },
    { bg: C.purpleSoft, fg: C.purple },
  ];
  const cards = sig
    .map((s, i) => `<div class="signal" style="background:${styles[i].bg}"><div class="num" style="color:${styles[i].fg}">${s.v * 10}</div><div><div class="t">${esc(s.stage)}<br>confidence</div><div class="muted small">AI interview round</div></div></div>`)
    .join('');
  let caption = '';
  if (sig.length === 2) {
    const gap = Math.abs(sig[0].v - sig[1].v) * 10;
    caption =
      gap >= 10
        ? `A ${gap}-point gap between ${esc(sig[0].stage)} and ${esc(sig[1].stage)} — the clearest signal of where interview coaching will help you most.`
        : `Your confidence is consistent across both interview rounds.`;
  }
  return `<h2>Your confidence signal${sig.length > 1 ? 's' : ''}</h2><div class="signals">${cards}</div>${caption ? `<p class="muted" style="margin-top:8px">${caption}</p>` : ''}`;
}

function writtenVsSpoken(c: ReportCard): string {
  if (c.written === null || c.live === null) return '';
  const tail =
    c.live < c.written - 5
      ? 'Strong on paper — the gap is in delivering it out loud, under pressure.'
      : c.live > c.written + 5
        ? 'Your delivery is ahead of your test scores — firm up the fundamentals behind it.'
        : 'Your written and spoken performance are consistent.';
  return `<div class="note" style="background:${C.orangeSoft}"><div class="t">Written vs spoken</div>You averaged ${c.written}% on the written tests (Aptitude &amp; Technical) and ${c.live}/100 on live communication. ${tail}</div>`;
}

export function studentCardHtml(c: ReportCard, r: Report): string {
  const cohortMean = new Map(r.cohort.pillar_means.map((p) => [p.label, p.mean]));
  const order = new Map(r.pillars.map((label, i) => [label, i]));
  const pillarRows = Object.entries(c.pillars)
    .sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99))
    .map(
      ([label, v]) => `<div class="pillar"><div class="name">${esc(label)}</div><div class="bars">${bar(v, C.orange, 9)}${bar(cohortMean.get(label) ?? 0, C.cohort, 9)}</div>
      <div class="vals"><b>${v}</b><br><span>${Math.round(cohortMean.get(label) ?? 0)}</span></div></div>`,
    )
    .join('');
  const n = r.cohort.n;
  const sub = [c.branch, c.institute, c.roll ? `Enrollment ${c.roll}` : ''].filter(Boolean).join(' · ');
  const pillarCount = Object.keys(c.pillars).length;
  const todo = c.work_on
    .map((t, i) => `<div class="todo"><div class="n">${i + 1}</div><div><b>${esc(t.title)}</b>${t.detail ? ` — ${esc(t.detail)}` : ''}</div></div>`)
    .join('');

  const swot = c.ai_summary
    ? `<h2>AI SWOT analysis</h2>${c.ai_summary.verdict ? `<p><b>Verdict:</b> ${esc(c.ai_summary.verdict)}</p>` : ''}<div class="swot">${(
        [
          ['Strengths', c.ai_summary.swot.strengths, '#e3f4ec', C.green],
          ['Weaknesses', c.ai_summary.swot.weaknesses, '#fdf0dc', '#b7791f'],
          ['Opportunities', c.ai_summary.swot.opportunities, '#e4eefa', '#2f6db0'],
          ['Threats', c.ai_summary.swot.threats, '#fbe4e4', C.red],
        ] as [string, string[], string, string][]
      )
        .map(([t, xs, bg, fg]) => `<div style="background:${bg}"><b style="color:${fg}">${t}</b><ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('') || '<li>—</li>'}</ul></div>`)
        .join('')}</div>`
    : '';

  const page1 = `${header(EYEBROW_CARD, c.name, sub, { value: c.overall, label: c.band })}
    <h2>Where you stand</h2>
    <p class="muted">Overall employability score of ${c.overall} / 100 — placing you in the ${esc(c.band)} band${
      n > 1 ? `, ahead of ${c.ahead_pct}% of the ${n} students assessed (rank ${c.rank} of ${n})` : ''
    }. Below is how you performed across the ${pillarCount} pillar${pillarCount === 1 ? '' : 's'}.</p>
    <div class="legend"><span><i style="background:${C.orange}"></i>You</span><span><i style="background:${C.cohort}"></i>Cohort average</span></div>
    ${pillarRows}
    ${confidenceSignals(c)}
    <h2>What to work on</h2>${todo}
    ${swot}`;

  // ---- Page 2: round-by-round ----
  const roundColors = [C.orange, C.purple];
  const panels = c.rounds
    .map(
      (rd, i) => `<div class="panel"><h3>${esc(rd.stage_key)}${rd.kind === 'gd' ? '' : ' panel'}</h3>${rd.dims
        .map((d) => `<div class="dim"><span>${esc(d.label)}</span>${bar(d.score10 * 10, roundColors[i % 2], 9)}<b>${d.score10}/10</b></div>`)
        .join('')}</div>`,
    )
    .join('');
  const roundKeys = new Set(c.rounds.map((x) => x.stage_key));
  const tiles = Object.entries(c.stages)
    .filter(([k, v]) => v !== null && !roundKeys.has(k))
    .map(([k, v]) => `<div class="tile"><div class="v" style="color:${pctColor(v)}">${v}%</div><div class="k">${esc(k)}</div></div>`)
    .join('');
  const topics = c.skills
    .filter((t) => t.skills.length)
    .map(
      (t) => `<h3>${esc(t.test)} <span class="muted" style="font-weight:600">· ${t.earned}/${t.possible}</span></h3><div class="grid2">${t.skills
        .map((s) => `<div class="topic"><span>${esc(s.skill)}</span>${bar(s.pct, s.weak ? C.amber : C.green, 9)}<b style="color:${s.weak ? C.amber : C.green}">${s.earned}/${s.possible}</b></div>`)
        .join('')}</div>`,
    )
    .join('');
  const observation = c.ai_summary?.observation || c.rounds.find((x) => x.summary)?.summary || '';

  const hasPage2 = panels || tiles || topics || observation || (c.written !== null && c.live !== null);
  const page2 = hasPage2
    ? `<div style="break-before:page"></div><div class="eyebrow">Interview &amp; test breakdown</div><h2 class="big">How you performed, round by round</h2>
      ${panels ? `<div class="grid2">${panels}</div>` : ''}
      ${writtenVsSpoken(c)}
      ${tiles ? `<h2>Test scores</h2><div class="tiles">${tiles}</div>` : ''}
      ${topics ? `<h2>Topic-level diagnostic — where your marks were won and lost</h2>${topics}<p class="muted small" style="margin-top:6px">Amber = priority revision areas (below 70% of the marks for that topic).</p>` : ''}
      ${observation ? `<div class="note" style="background:${C.pinkSoft}"><div class="t" style="color:${C.pink}">Panel observation</div>${esc(observation)}</div>` : ''}`
    : '';
  return `<section class="doc">${page1}${page2}</section>`;
}

// ---------------------------------------------------------------------------
// Cohort pages
// ---------------------------------------------------------------------------

export function cohortHtml(r: Report): string {
  const co = r.cohort;
  const kpis = [
    ['Assessed', co.n],
    ['Mean', co.mean ?? '—'],
    ['Median', co.median ?? '—'],
    ['At risk', `${Math.round(co.at_risk_pct * 100)}%`],
    ['Not assessed', r.meta.counts.not_assessed],
  ]
    .map(([k, v]) => `<div class="kpi"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`)
    .join('');
  const stack = co.band_mix
    .filter((b) => b.count)
    .map((b) => `<div title="${esc(b.band)}" style="width:${b.pct * 100}%;background:${BAND_COLORS[b.band] ?? C.faint}"></div>`)
    .join('');
  const bandLegend = co.band_mix
    .map((b) => `<span style="margin-right:12px"><span class="chip" style="background:${BAND_COLORS[b.band] ?? C.faint};color:#fff">${b.count}</span> ${esc(b.band)}</span>`)
    .join('');
  const pillars = co.pillar_means
    .map((p) => `<div class="pillar"><div class="name">${esc(p.label)}</div><div class="bars">${bar(p.mean, C.orange, 10)}</div><div class="vals"><b>${Math.round(p.mean)}</b></div></div>`)
    .join('');
  const branches = co.by_branch.length
    ? `<h2>By branch</h2><table><tr><th>Branch</th><th class="num">Students</th><th class="num">Mean</th><th class="num">Median</th><th class="num">At risk</th><th>Weakest pillar</th></tr>${co.by_branch
        .map((b) => `<tr><td>${esc(b.branch)}</td><td class="num">${b.n}</td><td class="num">${b.mean}</td><td class="num">${b.median}</td><td class="num">${Math.round(b.at_risk_pct * 100)}%</td><td>${esc(b.weakest_pillar ?? '—')}</td></tr>`)
        .join('')}</table>`
    : '';
  const skills = co.skills.length
    ? `<h2>Skill-wise results (weakest first)</h2><table><tr><th>Test</th><th>Skill</th><th class="num">Students</th><th class="num">Mean %</th><th class="num">Weak (&lt;70%)</th></tr>${co.skills
        .slice(0, 40)
        .map((s) => `<tr><td>${esc(s.test)}</td><td>${esc(s.skill)}</td><td class="num">${s.students}</td><td class="num" style="color:${pctColor(s.mean_pct)};font-weight:700">${s.mean_pct}%</td><td class="num">${s.weak_students}</td></tr>`)
        .join('')}</table>`
    : '';
  const ai = r.ai_drive_summary;
  const aiBlock = ai
    ? `<h2>AI summary</h2><p>${esc(ai.summary)}</p><div class="swot">${
        ai.highlights.length ? `<div style="background:#e3f4ec"><b style="color:${C.green}">Highlights</b><ul>${ai.highlights.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''
      }${ai.risks.length ? `<div style="background:#fbe4e4"><b style="color:${C.red}">Risks</b><ul>${ai.risks.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}</div>`
    : '';
  const recs = (ai?.recommendations.length ? ai.recommendations.map((x) => ({ title: x.title, why: x.detail, actions: [] as string[] })) : r.analysis.recommendations)
    .map((x, i) => `<div class="todo"><div class="n">${i + 1}</div><div><b>${esc(x.title)}</b>${x.why ? ` — ${esc(x.why)}` : ''}${x.actions.length ? `<ul style="margin:3px 0 0;padding-left:15px">${x.actions.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}</div></div>`)
    .join('');
  const wl = r.analysis.written_vs_live;
  const wlBlock =
    wl.test_mean !== null && wl.live_mean !== null
      ? `<div class="note" style="background:${C.orangeSoft}"><div class="t">Written vs live</div>Written tests average ${wl.test_mean}; live communication averages ${wl.live_mean} (gap ${wl.gap! > 0 ? '+' : ''}${wl.gap}, n=${wl.n}).</div>`
      : '';
  return `<section class="doc">${header(EYEBROW_COHORT, r.meta.drive ? r.meta.drive.name : 'All drives', r.meta.scope_label, co.mean !== null ? { value: Math.round(co.mean), label: 'Cohort mean' } : undefined)}
    <p class="muted small">${esc(r.meta.score_basis)} · generated ${fmtDateTime(r.meta.generated_at)}</p>
    <div class="kpis">${kpis}</div>
    <h2>Band distribution</h2><div class="stack">${stack}</div><p class="small" style="margin-top:6px">${bandLegend}</p>
    <h2>Pillar means</h2>${pillars}
    ${wlBlock}
    ${aiBlock}
    ${recs ? `<h2>What to do next</h2>${recs}` : ''}
    ${branches}
    ${skills}</section>`;
}

export function employabilityPdfHtml(r: Report, mode: 'cohort' | 'cards' | 'full', studentIds?: Set<string>): string {
  const cards = r.report_cards.filter((c) => !studentIds || studentIds.has(c.student_id));
  const parts = [mode !== 'cards' ? cohortHtml(r) : '', ...(mode !== 'cohort' ? cards.map((c) => studentCardHtml(c, r)) : [])].filter(Boolean);
  return htmlDoc('Employability Report', parts.join('\n'));
}
