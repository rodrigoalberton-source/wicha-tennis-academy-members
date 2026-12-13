// Feedback (head coach): comments the coaches left on the classes they ran. Opening a class marks its comments as read.
import { app, esc, api, go, isCoach, fmtDayShort, fmtTime, TYPES } from '../core.js';

const when = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export async function viewFeedback() {
  if (!isCoach()) return go('#/');
  const { unseen, items } = await api('GET', '/api/feedback');
  app.innerHTML = `
    <a href="#/club" class="back">‹ Club</a>
    <h1>Feedback</h1>
    <p class="muted small">What your coaches said about their classes: drills that couldn’t be done and comments. ${unseen ? `<strong>${unseen} new.</strong>` : ''}
      Open a class to read it all and reply.</p>
    <div class="stack">${items.map((c) => `
      <a class="card card-link comment ${c.kind === 'skipped' ? 'skipped' : ''} ${c.seen ? '' : 'unseen'}" href="#/plan/${c.plan_id}">
        <div class="row spread"><strong>${c.seen ? '' : '● '}${esc(c.user_name)}</strong><span class="muted small">${esc(when(c.created_at))}</span></div>
        <p class="muted small">${TYPES[c.type]?.icon || ''} ${esc(c.title || c.category_name || TYPES[c.type]?.label || 'Class')} · ${esc(fmtDayShort(c.date))}${c.start_time ? ` · ${fmtTime(c.start_time)}` : ''}</p>
        ${c.kind === 'skipped' ? `<p><span class="tag off">✕ Couldn’t do</span> ${esc(c.drill_title || 'a drill')}</p>` : c.drill_title ? `<p class="muted small">About: ${esc(c.drill_title)}</p>` : ''}
        ${c.body ? `<p class="pre">${esc(c.body)}</p>` : ''}
      </a>`).join('') || '<p class="muted">No feedback yet. Coaches can comment on any class you assign them.</p>'}</div>`;
}
