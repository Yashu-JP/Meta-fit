// Small shared helpers for page modules. No mock data lives here.
import { state, escapeHtml } from './app.js';
import { icon } from './icons.js';

export function loadingHtml(label = 'Loading\u2026') {
  return `<div class="loading-block"><span class="spinner" aria-hidden="true"></span><span>${escapeHtml(label)}</span></div>`;
}

export function errorHtml(message, retry = true) {
  return `<div class="page-error card"><span class="page-error-icon">${icon('alert', 26)}</span><h2>Something went wrong</h2><p>${escapeHtml(message || 'We could not load this view.')}</p>${retry ? `<button class="btn btn-primary" type="button" data-retry>${icon('refresh', 17)} Try again</button>` : ''}</div>`;
}

export function demoBannerHtml() {
  if (!state.user?.is_demo) return '';
  return `<div class="demo-banner">${icon('sparkles', 16)}<span><strong>Sample preview workspace.</strong> These are synthetic records for exploring Meta-fit, not your real health data.</span><a href="#/app/settings">Account settings</a></div>`;
}

export function debounce(fn, wait = 220) {
  let timer = 0;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function toNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function fmtDateTime(iso, opts = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) {
  if (!iso) return '\u2014';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, opts);
}

export function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function fmtDurationMin(min) {
  if (min === null || min === undefined || Number.isNaN(Number(min))) return '\u2014';
  const total = Math.max(0, Math.round(Number(min)));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m} min`;
}

export function statusTone(status) {
  const s = String(status || '').toLowerCase();
  if (['completed', 'positive', 'good', 'ok', 'available', 'on_track'].includes(s)) return 'positive';
  if (['planned', 'info', 'neutral'].includes(s)) return 'info';
  if (['missed', 'attention', 'warn', 'warning', 'limited'].includes(s)) return 'attention';
  return 'neutral';
}

export function bindRetry(root, handler) {
  root?.querySelector('[data-retry]')?.addEventListener('click', handler);
}

export function applyAppearance(preferences = {}) {
  document.documentElement.classList.toggle('reduce-motion', Boolean(preferences.reduce_motion));
  document.documentElement.classList.toggle('compact-mode', Boolean(preferences.compact_mode));
}

export function emptyState(title, text, iconName = 'sparkles', action = '') {
  return `<div class="empty-state"><span class="empty-icon">${icon(iconName, 22)}</span><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p>${action}</div>`;
}
