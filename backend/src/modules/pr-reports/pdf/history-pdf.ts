/** Student History PDF (SR 43 + SR 18): the full record of one student. */
import type { StudentHistory } from '../student-history';
import { BAND_COLORS, C, bar, esc, fmtDate, fmtDateTime, header, htmlDoc, pctColor } from './html';

const pctOrDash = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v}`);

function breakdownText(b: Record<string, unknown> | null | undefined): string {
  if (!b) return '';
  const nums = Object.entries(b)
    .filter(([, v]) => typeof v === 'number')
    .map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`)
    .join(' · ');
  const summary = typeof b.summary === 'string' ? `<div>${esc(b.summary)}</div>` : '';
  return `${nums ? `<div class="muted small">${esc(nums)}</div>` : ''}${summary}`;
}

export function historyPdfHtml(h: StudentHistory): string {
  const s = h.student;
  const sub = [s.branch, s.institute, s.roll ? `Enrollment ${s.roll}` : '', s.batch ? `Batch ${s.batch}` : ''].filter(Boolean).join(' · ');
  const profile = `<h2>Profile</h2><table>
    <tr><td><b>Course</b></td><td>${esc(s.course || '—')}</td><td><b>CGPA</b></td><td>${pctOrDash(s.cgpa)}</td></tr>
    <tr><td><b>Email</b></td><td>${esc(s.email ?? '—')}</td><td><b>Mobile</b></td><td>${esc(s.mobile ?? '—')}</td></tr>
    <tr><td><b>Semester</b></td><td>${esc(s.semester ?? '—')}</td><td><b>Passing year</b></td><td>${pctOrDash(s.passing_year)}</td></tr>
    <tr><td><b>Attendance</b></td><td>${s.attendance_pct !== null && s.attendance_pct !== undefined ? `${s.attendance_pct}%` : '—'}</td><td><b>Joined PlaceReady</b></td><td>${fmtDate(s.joined_at)}</td></tr>
  </table>`;

  const r = h.readiness;
  const pillars = r.pillars
    .map((p) => `<div class="pillar"><div class="name">${esc(p.label)}</div><div class="bars">${bar(p.score, C.orange, 9)}</div><div class="vals"><b>${p.score}</b></div></div>`)
    .join('');
  const trend = r.history.length
    ? `<h3>Readiness over time</h3><table><tr><th>Date</th><th class="num">Overall</th><th>Band</th></tr>${r.history
        .map((x) => `<tr><td>${fmtDateTime(x.at)}</td><td class="num">${x.overall}</td><td><span class="chip" style="background:${BAND_COLORS[x.band] ?? C.faint};color:#fff">${esc(x.band)}</span></td></tr>`)
        .join('')}</table>`
    : '<p class="muted small">Readiness history is recorded from this release onward.</p>';

  const ai = h.ai_summary?.content;
  const aiBlock = ai
    ? `<h2>AI summary</h2>${ai.verdict ? `<p><b>Verdict:</b> ${esc(ai.verdict)}</p>` : ''}<div class="swot">${(
        [
          ['Strengths', ai.swot.strengths, '#e3f4ec', C.green],
          ['Weaknesses', ai.swot.weaknesses, '#fdf0dc', '#b7791f'],
          ['Opportunities', ai.swot.opportunities, '#e4eefa', '#2f6db0'],
          ['Threats', ai.swot.threats, '#fbe4e4', C.red],
        ] as [string, string[], string, string][]
      )
        .map(([t, xs, bg, fg]) => `<div style="background:${bg}"><b style="color:${fg}">${t}</b><ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('') || '<li>—</li>'}</ul></div>`)
        .join('')}</div>`
    : '';

  const drives = h.drives
    .map((d) => {
      const stages = d.stages
        .map((st) => {
          const attempts = st.attempts
            .map((a) => {
              const transcript = a.transcript?.length
                ? `<div class="transcript">${a.transcript.map((t) => `<p><b>${t.role === 'candidate' ? 'Student' : 'Interviewer'}:</b> ${esc(t.text)}</p>`).join('')}</div>`
                : '';
              return `<tr><td>${esc(a.type)}${a.attempt_no ? ` #${a.attempt_no}` : ''}</td><td>${fmtDateTime(a.at)}</td><td>${esc(a.status)}</td><td class="num" style="color:${pctColor(a.score)};font-weight:700">${pctOrDash(a.score)}</td><td>${breakdownText(a.breakdown)}${a.notes ? `<div class="small">${esc(a.notes)}</div>` : ''}${transcript}</td></tr>`;
            })
            .join('');
          return `<div class="avoid"><h3>${esc(st.stage_key)} <span class="muted small" style="font-weight:600">· ${esc(st.pillar)} · ${esc(st.status)}${st.score !== null ? ` · stage score ${st.score}` : ''}${st.score_rule ? ` (${esc(st.score_rule)})` : ''}</span></h3></div>
            ${attempts ? `<table style="table-layout:fixed"><colgroup><col style="width:20mm"><col style="width:34mm"><col style="width:20mm"><col style="width:13mm"><col></colgroup><tr><th>Attempt</th><th>When</th><th>Status</th><th class="num">Score</th><th>Details</th></tr>${attempts}</table>` : '<p class="muted small">No attempts recorded for this stage.</p>'}`;
        })
        .join('');
      const skills = d.skills.filter((t) => t.skills.length)
        .map((t) => `<div class="small"><b>${esc(t.test)}</b> ${t.earned}/${t.possible}: ${t.skills.map((x) => `<span style="color:${x.weak ? C.amber : C.green}">${esc(x.skill)} ${x.earned}/${x.possible}</span>`).join(' · ')}</div>`)
        .join('');
      return `<div class="avoid" style="margin-top:9mm;border-top:2px solid ${C.line};padding-top:5mm"><div class="eyebrow">Drive</div><h2 class="big">${esc(d.name)}</h2>
        <p class="muted">${esc(d.company)} · ${esc(d.type)} · ${esc(d.status)} · registered ${fmtDate(d.registered_at)}${d.excluded ? ' · excluded' : ''}</p></div>${stages}${skills ? `<h3>Topic-level results</h3>${skills}` : ''}`;
    })
    .join('');

  const mocks = h.mocks.length
    ? `<h2>Mock interviews</h2><table><tr><th>Interview</th><th>Type</th><th>Status</th><th class="num">Score</th><th>Feedback</th></tr>${h.mocks
        .map((m) => `<tr><td>${esc(m.interview)}<div class="muted small">${fmtDate(m.submitted_at ?? m.started_at)}</div></td><td>${m.practice ? 'Practice' : esc(m.drive ?? 'Drive')}</td><td>${esc(m.status)}${m.reviewed_by ? `<div class="muted small">by ${esc(m.reviewed_by)}</div>` : ''}</td><td class="num">${pctOrDash(m.score)}</td><td>${m.comments.map((c) => `<div class="small">${esc(c.body)}${c.author ? ` <span class="muted">— ${esc(c.author)}</span>` : ''}</div>`).join('')}</td></tr>`)
        .join('')}</table>`
    : '';
  const practice = `<h2>Practice</h2>${
    h.practice.attempts.length
      ? `<table><tr><th>Test</th><th>Category</th><th class="num">Score</th><th>Band</th><th>Date</th></tr>${h.practice.attempts
          .map((a) => `<tr><td>${esc(a.test)}</td><td>${esc(a.category)}</td><td class="num">${pctOrDash(a.pct)}</td><td>${esc(a.band ?? '—')}</td><td>${fmtDate(a.at)}</td></tr>`)
          .join('')}</table>`
      : '<p class="muted small">No practice tests taken.</p>'
  }${
    h.practice.videos.length
      ? `<h3>Videos watched</h3><table><tr><th>Video</th><th class="num">Progress</th><th class="num">Views</th><th>Last viewed</th></tr>${h.practice.videos
          .map((v) => `<tr><td>${esc(v.title)}</td><td class="num">${v.completed ? 'Completed' : `${v.progress_pct}%`}</td><td class="num">${v.views}</td><td>${fmtDate(v.last_viewed_at)}</td></tr>`)
          .join('')}</table>`
      : ''
  }`;

  return htmlDoc(
    `Student History — ${s.name}`,
    `<section class="doc">${header('PlaceReady · Student History', s.name, sub, { value: r.overall, label: r.band })}
      ${profile}
      <h2>Readiness</h2><p class="muted">${r.stages_total} scored stages across ${r.drives_total} drive${r.drives_total === 1 ? '' : 's'}.</p>${pillars}${trend}
      ${aiBlock}${mocks}${practice}<h2 style="margin-top:8mm">Drives</h2>${drives}
    </section>`,
  );
}
