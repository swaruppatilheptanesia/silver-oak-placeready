/** Practice report PDF (SR 44 + SR 18): cohort practice activity + the per-student table. */
import type { buildPracticeReport } from '../practice-report';
import { C, bar, esc, fmtDate, fmtDateTime, header, htmlDoc, pctColor } from './html';

type Practice = Awaited<ReturnType<typeof buildPracticeReport>>;

export function practicePdfHtml(r: Practice): string {
  const co = r.cohort;
  const kpis = [
    ['Students', co.students],
    ['Active', co.active],
    ['Practice tests', co.tests.attempts],
    ['Mock interviews', co.mocks.submitted],
    ['Videos watched', co.videos.views],
  ]
    .map(([k, v]) => `<div class="kpi"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`)
    .join('');
  const cats = co.tests.by_category.length
    ? `<h2>Practice tests by category</h2><table><tr><th>Category</th><th class="num">Attempts</th><th class="num">Students</th><th class="num">Mean best %</th></tr>${co.tests.by_category
        .map((c) => `<tr><td>${esc(c.category)}</td><td class="num">${c.attempts}</td><td class="num">${c.students}</td><td class="num" style="color:${pctColor(c.mean_best_pct)};font-weight:700">${c.mean_best_pct ?? '—'}${c.mean_best_pct !== null ? '%' : ''}</td></tr>`)
        .join('')}</table>`
    : '';
  const mocks = `<h2>Mock interviews</h2><p>${co.mocks.sessions} started · ${co.mocks.submitted} submitted · ${co.mocks.reviewed} reviewed${
    co.mocks.mean_score !== null ? ` · mean reviewer score <b>${co.mocks.mean_score}</b>/100` : ''
  } · ${co.mocks.students} students.</p>`;
  const videos = co.videos.top.length
    ? `<h2>Most-watched videos</h2>${co.videos.top
        .map((v) => `<div class="pillar" style="grid-template-columns:70mm 1fr 18mm"><div class="name" style="text-align:left">${esc(v.title)}</div>${bar(co.students ? (v.viewers / co.students) * 100 : 0, C.orange, 9)}<div class="vals">${v.viewers} · ${v.completed}✓</div></div>`)
        .join('')}`
    : `<h2>Videos</h2><p class="muted">No per-student video views recorded yet.</p>`;
  const skills = co.skills.length
    ? `<h2>Skill-wise practice results</h2><table><tr><th>Test</th><th>Skill</th><th class="num">Students</th><th class="num">Mean %</th></tr>${co.skills
        .slice(0, 30)
        .map((s) => `<tr><td>${esc(s.test)}</td><td>${esc(s.skill)}</td><td class="num">${s.students}</td><td class="num" style="color:${pctColor(s.mean_pct)};font-weight:700">${s.mean_pct}%</td></tr>`)
        .join('')}</table>`
    : '';
  const rows = r.students
    .map(
      (s) => `<tr><td>${esc(s.name)}<div class="muted small">${esc(s.roll)}</div></td><td>${esc(s.branch)}</td><td class="num">${s.tests_attempted}</td><td class="num">${s.best_pct ?? '—'}</td><td class="num">${s.avg_pct ?? '—'}</td><td class="num">${s.mocks_submitted}</td><td class="num">${s.mock_avg ?? '—'}</td><td class="num">${s.videos_watched}</td><td>${fmtDate(s.last_activity_at)}</td></tr>`,
    )
    .join('');
  return htmlDoc(
    'Practice Report',
    `<section class="doc">${header('PlaceReady · Practice Report', 'Practice activity', r.meta.scope_label)}
      <p class="muted small">${esc(r.meta.note)} Generated ${fmtDateTime(r.meta.generated_at)}.</p>
      <div class="kpis">${kpis}</div>${cats}${mocks}${videos}${skills}
      <h2>Students</h2><table><tr><th>Student</th><th>Branch</th><th class="num">Tests</th><th class="num">Best %</th><th class="num">Avg %</th><th class="num">Mocks</th><th class="num">Mock score</th><th class="num">Videos</th><th>Last active</th></tr>${rows}</table>
    </section>`,
  );
}
