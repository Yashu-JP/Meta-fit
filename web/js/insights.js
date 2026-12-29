// AI insights: data-grounded observations, structured Q&A page and shared slide-over drawer.
import { api, state, escapeHtml, num, toast } from './app.js';
import { icon } from './icons.js';
import { loadingHtml, errorHtml, bindRetry, emptyState, fmtDateTime } from './ui.js';

const CATEGORY_ICONS = {
  daily: 'sun', nutrition: 'apple', workout: 'dumbbell', athletic: 'activity', goal: 'target',
  weekly_report: 'calendar', monthly_report: 'chart', imbalance: 'layers', recommendation: 'sparkles',
  recovery: 'heart', prediction: 'trendingUp',
};

const FALLBACK_QUESTIONS = [
  'How is my fitness progress this week?',
  'Am I consuming enough protein?',
  'What should I focus on tomorrow?',
];

let suggestionsCache = null;
const listeners = new Set();
let lastObservations = null;

function aiState() {
  if (!state.ai || typeof state.ai !== 'object') state.ai = { messages: [], busy: false, loaded: false };
  if (!Array.isArray(state.ai.messages)) state.ai.messages = [];
  return state.ai;
}

function notify() {
  listeners.forEach((fn) => { try { fn(); } catch (err) { console.warn('insights listener failed', err); } });
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function loadSuggestions(force = false) {
  if (suggestionsCache && !force) return suggestionsCache;
  try {
    const res = await api('/ai/suggestions');
    const items = Array.isArray(res?.items) ? res.items.filter((x) => typeof x === 'string' && x.trim()) : [];
    if (items.length) suggestionsCache = items;
  } catch { /* suggestions are optional */ }
  return suggestionsCache || [];
}

function currentSuggestions() {
  const s = suggestionsCache;
  if (s && s.length) return s;
  const fromObs = lastObservations?.suggested_questions;
  if (Array.isArray(fromObs) && fromObs.length) return fromObs;
  const fromState = state.notifications;
  void fromState;
  return FALLBACK_QUESTIONS;
}

function pct(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n * 100)) : 0;
}

function confBar(confidence, label) {
  const c = Number(confidence) || 0;
  const low = c > 0 && c < 0.6;
  return `<span class="conf"><span class="conf-bar ${low ? 'low' : ''}"><i style="width:${c > 0 ? Math.max(6, pct(c)) : 0}%"></i></span> ${escapeHtml(label || (c ? `${Math.round(c * 100)}%` : 'Not available'))}</span>`;
}

function answerHtml(a, { interactive = true } = {}) {
  if (!a) return '';
  const primary = a.primary || {};
  const supporting = Array.isArray(a.supporting_data) ? a.supporting_data : [];
  const followUps = Array.isArray(a.follow_ups) ? a.follow_ups : [];
  const conf = Number(a.confidence) || 0;
  const rec = a.recommendation || primary.recommendation || '';
  const analysis = a.analysis || primary.analysis || '';
  const quality = a.data_quality || primary.data_quality || '';
  const metaBits = [];
  if (a.intent_label) metaBits.push(`<span class="chip chip-ghost">${icon('target', 12)} ${escapeHtml(a.intent_label)}</span>`);
  metaBits.push(`<span class="chip chip-ghost">${icon('shield', 12)} Data: ${escapeHtml(String(quality || 'n/a'))}</span>`);
  if (a.llm_refined) metaBits.push(`<span class="chip chip-sage">${icon('sparkles', 12)} LLM refined</span>`);
  return `<div class="ai-answer">
    <span class="aa-question">${escapeHtml(a.question || 'Your question')}</span>
    <h4>${escapeHtml(primary.title || a.intent_label || 'Meta-fit answer')}</h4>
    ${primary.observation ? `<div class="aa-section"><span class="aa-label">${icon('eye', 12)} Observation</span><p>${escapeHtml(primary.observation)}</p></div>` : ''}
    ${supporting.length ? `<div class="aa-section"><span class="aa-label">${icon('layers', 12)} Supporting data</span><ul class="aa-list">${supporting.slice(0, 6).map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul></div>` : ''}
    ${analysis ? `<div class="aa-section"><span class="aa-label">${icon('pulse', 12)} Analysis</span><p>${escapeHtml(analysis)}</p></div>` : ''}
    ${rec ? `<div class="aa-rec"><span class="aa-label">${icon('sparkles', 12)} Recommendation</span><p>${escapeHtml(rec)}</p></div>` : ''}
    <div class="aa-meta">
      ${metaBits.join('')}
      ${confBar(conf, a.confidence_label)}
    </div>
    ${interactive && followUps.length ? `<div class="ai-followups">${followUps.slice(0, 4).map((q) => `<button class="ai-chip" type="button" data-ask="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('')}</div>` : ''}
    <p class="aa-disclaimer">${escapeHtml(a.disclaimer || 'Structured coaching observation from your logged data — not medical advice.')}${a.engine ? ` · ${escapeHtml(a.engine)}` : ''}${a.generated_at ? ` · ${escapeHtml(fmtDateTime(a.generated_at))}` : ''}</p>
  </div>`;
}

function messagesHtml({ interactive = true, emptyMarkup = '' } = {}) {
  const ai = aiState();
  if (!ai.messages.length && !ai.busy) return emptyMarkup;
  const parts = ai.messages.map((m) => {
    if (m.role === 'user') {
      return `<div class="ai-msg user"><div class="ai-bubble">${escapeHtml(m.text)}</div><span class="ai-msg-meta">You</span></div>`;
    }
    if (m.role === 'error') {
      return `<div class="ai-msg ai"><div class="ai-bubble inline-note danger">${icon('alert', 15)} <span>${escapeHtml(m.text || 'Something went wrong.')}</span></div><span class="ai-msg-meta">${icon('alert', 12)} Could not answer</span></div>`;
    }
    return `<div class="ai-msg ai">${answerHtml(m.answer, { interactive })}<span class="ai-msg-meta">${icon('sparkles', 12)} Meta-fit AI</span></div>`;
  }).join('');
  const typing = ai.busy
    ? `<div class="ai-msg ai"><div class="ai-bubble"><span class="ai-typing" aria-label="Thinking"><i></i><i></i><i></i></span></div><span class="ai-msg-meta">Reviewing your logged data\u2026</span></div>`
    : '';
  return parts + typing;
}

async function ask(question) {
  const text = String(question || '').trim();
  if (!text) return;
  const ai = aiState();
  if (ai.busy) return;
  if (text.length < 2) { toast('Ask a slightly longer question.', 'info'); return; }
  ai.messages.push({ role: 'user', text });
  ai.busy = true;
  notify();
  try {
    const answer = await api('/ai/chat', { method: 'POST', body: { message: text.slice(0, 600) } });
    ai.messages.push({ role: 'ai', answer });
  } catch (err) {
    ai.messages.push({ role: 'error', text: err?.message || 'Unable to answer right now.' });
  } finally {
    ai.busy = false;
    notify();
  }
}

function observationCard(o) {
  const tone = o.tone === 'attention' ? 'attention' : '';
  const available = o.available !== false;
  const data = Array.isArray(o.supporting_data) ? o.supporting_data : [];
  const route = o.route || '#/app/home';
  return `<article class="obs-card ${tone}">
    <div class="obs-top">
      <div>
        <span class="obs-cat">${icon(CATEGORY_ICONS[o.category] || 'sparkles', 13)} ${escapeHtml(o.category_label || o.category || 'Insight')}</span>
        <h3>${escapeHtml(o.title || 'Observation')}</h3>
      </div>
      ${available
        ? `<span class="badge ${o.tone === 'positive' ? 'ok' : o.tone === 'attention' ? 'warn' : 'neutral'}">${escapeHtml(o.tone || 'neutral')}</span>`
        : `<span class="badge neutral">Awaiting data</span>`}
    </div>
    ${available ? `
      <div class="obs-block"><span class="obs-label">Observation</span><p>${escapeHtml(o.observation || '')}</p></div>
      ${data.length ? `<div class="obs-data">${data.slice(0, 5).map((d) => `<span>${escapeHtml(d)}</span>`).join('')}</div>` : ''}
      ${o.analysis ? `<div class="obs-block"><span class="obs-label">Analysis</span><p>${escapeHtml(o.analysis)}</p></div>` : ''}
      ${o.recommendation ? `<div class="obs-rec">${icon('sparkles', 15)}<div>${escapeHtml(o.recommendation)}</div></div>` : ''}
    ` : `<div class="obs-block"><p>${escapeHtml(o.observation || 'Log a few days of nutrition, activity, workouts or weight to unlock this insight.')}</p></div>`}
    <div class="obs-foot">
      <div class="grow">${confBar(o.confidence, o.confidence_label)}</div>
      <span class="chip chip-ghost">${icon('shield', 12)} ${escapeHtml(o.data_quality || 'n/a')}</span>
      <a href="${escapeHtml(route)}">Open ${icon('arrowRight', 13)}</a>
    </div>
  </article>`;
}

// ---------------------------------------------------------------------------
// Full page
// ---------------------------------------------------------------------------
export async function render(page, ctx) {
  const s = {
    observations: null,
    status: null,
    loading: true,
    error: '',
    filter: 'all',
    suggestions: [],
  };
  let pageRefresh = null;
  const unsub = subscribe(() => { if (pageRefresh && page.isConnected) pageRefresh(); });

  page.innerHTML = `<div id="insights-root">${loadingHtml('Loading your intelligence brief\u2026')}</div>`;
  const root = page.querySelector('#insights-root');

  async function load() {
    s.loading = true; paint();
    try {
      const [observations, status, suggestions] = await Promise.all([
        api('/ai/observations'),
        api('/ai/status').catch(() => null),
        loadSuggestions().then((list) => (list && list.length ? list : null)),
      ]);
      s.observations = observations;
      lastObservations = observations;
      s.status = status;
      s.suggestions = suggestions || (Array.isArray(observations?.suggested_questions) ? observations.suggested_questions : FALLBACK_QUESTIONS);
      s.error = '';
    } catch (err) {
      s.error = err?.message || 'Unable to load AI insights.';
    } finally {
      s.loading = false;
      paint();
    }
  }

  function chatEmptyHtml() {
    return `<div class="insights-empty">
      <span class="ai-drawer-avatar" style="width:46px;height:46px;border-radius:16px;background:linear-gradient(135deg,rgba(164,146,173,.3),rgba(206,174,159,.3));color:var(--plum-deep);display:inline-flex;align-items:center;justify-content:center">${icon('sparkles', 22)}</span>
      <h3>Ask about your own data</h3>
      <p>Meta-fit answers from your logged nutrition, movement, workouts and weigh-ins. It explains the numbers behind each answer and tells you when there is not enough data yet.</p>
      <div class="insights-scope-pills">
        ${s.suggestions.slice(0, 4).map((q) => `<button class="ai-chip" type="button" data-ask="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('')}
      </div>
    </div>`;
  }

  function chatHtml() {
    const ai = aiState();
    return `<section class="card insights-chat" aria-label="Ask Meta-fit AI">
      <div class="insights-chat-head">
        <span class="ai-drawer-avatar">${icon('sparkles', 19)}</span>
        <div class="grow">
          <strong>Meta-fit AI</strong>
          <small><span class="status-dot"></span> ${escapeHtml(s.status?.engine || s.observations?.engine || 'Meta-fit rules engine')}</small>
        </div>
        ${ai.messages.length ? `<button class="icon-btn" type="button" data-clear-chat aria-label="Clear conversation" title="Clear conversation" style="background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.2);color:#FBF5EF">${icon('trash', 16)}</button>` : ''}
      </div>
      <div class="insights-chat-body" data-chat-body>${messagesHtml({ emptyMarkup: chatEmptyHtml() })}</div>
      <div class="insights-chat-foot">
        <div class="ai-chips" aria-label="Suggested questions">
          ${s.suggestions.slice(0, 6).map((q) => `<button class="ai-chip" type="button" data-ask="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('')}
        </div>
        <form class="ai-form" data-chat-form novalidate>
          <textarea name="message" rows="1" maxlength="600" placeholder="Ask about protein, training load, recovery\u2026" aria-label="Your question" ${ai.busy ? 'disabled' : ''}></textarea>
          <button class="ai-send" type="submit" aria-label="Send question" ${ai.busy ? 'disabled' : ''}>${icon('arrowUp', 17)}</button>
        </form>
        <p class="ai-disclaimer">Answers are coaching observations from your records, not medical advice.${s.status?.configured ? ' LLM refinement is enabled.' : ' Deterministic rules engine active.'}</p>
      </div>
    </section>`;
  }

  function briefHtml() {
    const o = s.observations;
    if (!o) return '';
    const brief = o.brief || {};
    const m = o.metrics || {};
    const dq = o.data_quality || {};
    const items = Array.isArray(o.observations) ? o.observations : [];
    const filtered = s.filter === 'all' ? items : items.filter((x) => x.category === s.filter);
    const cats = [];
    items.forEach((x) => { if (x.category && !cats.some((c) => c.key === x.category)) cats.push({ key: x.category, label: x.category_label || x.category }); });

    return `<div class="stack">
      <section class="card">
        <div class="card-head">
          <div>
            <span class="eyebrow">${escapeHtml(o.engine || 'Intelligence brief')}${dq.note ? ` \u00b7 ${escapeHtml(dq.note)}` : ''}</span>
            <h3>${escapeHtml(brief.headline || 'Your intelligence brief')}</h3>
            <p class="card-sub">${escapeHtml(brief.summary || '')}</p>
          </div>
          ${brief.confidence_label ? `<span class="chip chip-plum">${icon('shield', 13)} ${escapeHtml(brief.confidence_label)} confidence</span>` : ''}
        </div>
        <div class="metric-strip" style="margin-top:.85rem">
          <div><small>Fitness index</small><strong>${num(m.index ?? 0)}<span class="muted"> / 100</span></strong></div>
          <div><small>Calories avg / target</small><strong>${num(m.calorie_intake_avg ?? 0)} / ${num(m.calorie_target ?? 0)}</strong></div>
          <div><small>Protein avg / target</small><strong>${num(m.protein_avg_g ?? 0, 1)} / ${num(m.protein_target_g ?? 0)} g</strong></div>
          <div><small>Steps avg / goal</small><strong>${num(m.avg_steps ?? 0)} / ${num(m.step_goal ?? 0)}</strong></div>
          <div><small>This week training</small><strong>${num(m.week_sessions ?? 0)} / ${num(m.week_target ?? 0)}</strong></div>
          <div><small>Endurance trend</small><strong>${escapeHtml(m.endurance_trend || '\u2014')}</strong></div>
        </div>
        ${dq.days_tracked != null ? `<p class="tiny muted" style="margin-top:.7rem">${icon('info', 13)} Based on ${num(dq.days_tracked)} tracked day${Number(dq.days_tracked) === 1 ? '' : 's'}${dq.label ? ` \u00b7 ${escapeHtml(dq.label)}` : ''}. Regenerate by logging new records.</p>` : ''}
      </section>

      <div class="row between wrap gap-sm">
        <div>
          <span class="eyebrow">All observations</span>
          <h3 style="font-size:1.2rem">What your data says right now</h3>
        </div>
        <div class="chips-wrap" role="tablist" aria-label="Filter observations">
          <button class="chip ${s.filter === 'all' ? 'chip-plum' : 'chip-ghost'}" type="button" data-filter="all">All <span class="muted">${items.length}</span></button>
          ${cats.map((c) => `<button class="chip ${s.filter === c.key ? 'chip-plum' : 'chip-ghost'}" type="button" data-filter="${escapeHtml(c.key)}">${escapeHtml(c.label)}</button>`).join('')}
        </div>
      </div>

      ${filtered.length
        ? `<div class="obs-grid">${filtered.map(observationCard).join('')}</div>`
        : emptyState('No observations in this category yet', 'Log a few days of records and Meta-fit will surface patterns here.', 'sparkles')}

      <div class="inline-note">
        ${icon('info', 15)}
        <div>${escapeHtml(o.disclaimer || 'Coaching observations are generated from your stored records and are not medical advice.')}${o.generated_at ? ` Updated ${escapeHtml(fmtDateTime(o.generated_at))}.` : ''}</div>
      </div>
    </div>`;
  }

  function paint() {
    if (!root.isConnected) return;
    if (s.loading && !s.observations) { root.innerHTML = loadingHtml('Loading your intelligence brief\u2026'); return; }
    if (s.error && !s.observations) { root.innerHTML = errorHtml(s.error); bindRetry(root, load); return; }
    root.innerHTML = `<div class="stack">
      <div class="section-head">
        <div>
          <span class="eyebrow">AI Insights</span>
          <h2>Your intelligence hub</h2>
          <p class="muted small">Structured answers and observations computed from the data you have logged. Nothing here is invented when records are missing.</p>
        </div>
        <div class="row wrap gap-sm">
          <button class="btn btn-ai btn-sm" type="button" data-open-drawer>${icon('sparkles', 15)} Quick chat</button>
        </div>
      </div>
      ${s.error ? `<div class="inline-note danger">${icon('alert', 16)}<div>${escapeHtml(s.error)}</div></div>` : ''}
      <div class="insights-layout">
        ${chatHtml()}
        ${briefHtml()}
      </div>
    </div>`;
    bind();
    scrollChat();
  }

  function scrollChat() {
    const body = root.querySelector('[data-chat-body]');
    if (body) body.scrollTop = body.scrollHeight;
  }

  pageRefresh = () => {
    const body = root.querySelector('[data-chat-body]');
    const form = root.querySelector('[data-chat-form]');
    if (!body) { paint(); return; }
    body.innerHTML = messagesHtml({ emptyMarkup: chatEmptyHtml() });
    bindChatBody();
    if (form) {
      const busy = aiState().busy;
      form.querySelector('textarea').disabled = busy;
      form.querySelector('button[type="submit"]').disabled = busy;
      const ta = form.querySelector('textarea');
      if (!busy) { ta.value = ''; autoGrow(ta); }
    }
    scrollChat();
  };

  function autoGrow(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight || 24, 116)}px`;
  }

  function bindChatBody() {
    root.querySelectorAll('[data-chat-body] [data-ask]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.ask)));
  }

  function bind() {
    bindChatBody();
    root.querySelectorAll('[data-ask]').forEach((b) => {
      if (b.closest('[data-chat-body]')) return;
      b.addEventListener('click', () => ask(b.dataset.ask));
    });
    root.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { s.filter = b.dataset.filter; paint(); }));
    root.querySelector('[data-open-drawer]')?.addEventListener('click', () => openAiDrawer());
    root.querySelector('[data-clear-chat]')?.addEventListener('click', async () => {
      aiState().messages = aiState().messages.filter((m) => m.role !== 'error');
      aiState().messages = [];
      notify();
    });
    const form = root.querySelector('[data-chat-form]');
    const ta = form?.querySelector('textarea');
    if (ta) {
      ta.addEventListener('input', () => autoGrow(ta));
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
      });
      if (!aiState().busy) ta.focus({ preventScroll: true });
    }
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) { ta.focus(); return; }
      ask(text);
    });
    scrollChat();
  }

  await load();

  return () => {
    unsub();
    pageRefresh = null;
  };
}

// ---------------------------------------------------------------------------
// Shared slide-over drawer
// ---------------------------------------------------------------------------
export async function openAiDrawer(question = null) {
  const root = document.getElementById('ai-drawer-root') || document.body;
  const existing = document.querySelector('.ai-drawer');
  if (existing) {
    const askInput = existing.querySelector('[data-drawer-input]');
    if (question) {
      await ask(question);
    } else {
      askInput?.focus();
    }
    return;
  }

  // Close any stale backdrops before mounting a fresh drawer.
  document.querySelectorAll('.drawer-backdrop:not(.mf-keep)').forEach((n) => n.remove());
  document.querySelectorAll('.ai-drawer').forEach((n) => n.remove());

  await loadSuggestions();
  const ai = aiState();

  const wrap = document.createElement('div');
  wrap.className = 'mf-drawer-wrap';
  wrap.innerHTML = `<div class="drawer-backdrop" data-drawer-backdrop></div>
    <aside class="ai-drawer" role="dialog" aria-modal="true" aria-label="Meta-fit AI assistant">
      <header class="ai-drawer-head">
        <span class="ai-drawer-avatar">${icon('sparkles', 20)}</span>
        <div class="ai-drawer-title">
          <strong>Meta-fit AI</strong>
          <small>Grounded in your logged records</small>
        </div>
        <button class="icon-btn" type="button" data-drawer-close aria-label="Close assistant">${icon('x', 18)}</button>
      </header>
      <div class="ai-chat-scroll" data-drawer-scroll></div>
      <div class="ai-drawer-foot">
        <div class="ai-chips" data-drawer-chips></div>
        <form class="ai-form" data-drawer-form novalidate>
          <textarea rows="1" maxlength="600" placeholder="Ask Meta-fit AI\u2026" aria-label="Ask Meta-fit AI" data-drawer-input></textarea>
          <button class="ai-send" type="submit" aria-label="Send question" data-drawer-send>${icon('arrowUp', 17)}</button>
        </form>
        <p class="ai-disclaimer">Coaching observations from your data \u2014 not medical advice.</p>
      </div>
    </aside>`;
  root.appendChild(wrap);

  const backdrop = wrap.querySelector('[data-drawer-backdrop]');
  const drawer = wrap.querySelector('.ai-drawer');
  const scrollEl = wrap.querySelector('[data-drawer-scroll]');
  const chipsEl = wrap.querySelector('[data-drawer-chips]');
  const form = wrap.querySelector('[data-drawer-form]');
  const input = wrap.querySelector('[data-drawer-input]');
  const sendBtn = wrap.querySelector('[data-drawer-send]');
  let closed = false;

  const drawerEmptyHtml = `<div class="insights-empty">
    <h3>How can I help?</h3>
    <p>Ask about your protein, calorie balance, training consistency, muscle balance, endurance or recovery. I only use records saved in your workspace.</p>
  </div>`;

  function renderChips() {
    const qs = currentSuggestions().slice(0, 5);
    chipsEl.innerHTML = qs.map((q) => `<button class="ai-chip" type="button" data-ask="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('');
    chipsEl.querySelectorAll('[data-ask]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.ask)));
  }

  function render() {
    if (closed) return;
    const busy = aiState().busy;
    scrollEl.innerHTML = messagesHtml({ emptyMarkup: drawerEmptyHtml });
    scrollEl.querySelectorAll('[data-ask]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.ask)));
    input.disabled = busy;
    sendBtn.disabled = busy;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight || 24, 116)}px`;
    scrollEl.scrollTop = scrollEl.scrollHeight;
  }

  const unsub = subscribe(render);

  function autoGrow() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight || 24, 116)}px`;
  }

  function destroy() {
    if (closed) return;
    closed = true;
    unsub();
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('hashchange', close);
    wrap.remove();
  }

  function close() { destroy(); }

  function onKey(e) { if (e.key === 'Escape') close(); }

  backdrop.addEventListener('click', close);
  wrap.querySelector('[data-drawer-close]')?.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', close);

  input.addEventListener('input', autoGrow);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    input.value = '';
    autoGrow();
    ask(text);
  });

  renderChips();
  render();
  requestAnimationFrame(() => { backdrop.classList.add('in'); drawer.classList.add('in'); });
  setTimeout(() => input.focus({ preventScroll: true }), 260);

  if (question) {
    await ask(question);
  }
}
