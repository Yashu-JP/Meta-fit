// Meta-fit application core: state, API client, router, overlays, formatting helpers.
import { icon, logoSvg } from './icons.js';

export const API = '/api/v1';
const TOKEN_KEY = 'mf_token';
const SIDEBAR_KEY = 'mf_sidebar_collapsed';

export const state = {
  token: null,
  user: null,
  profile: null,
  config: null,
  route: null,
  pageParams: {},
  cleanup: null,
  notifications: null,
  ai: { messages: [], busy: false, loaded: false },
  booted: false,
};

let toastRoot;
let modalStack = [];
let routing = false;

export class ApiError extends Error {
  constructor(message, status = 0, code = 'error', fields = null, details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields || {};
    this.details = details || {};
  }
}

export function getToken() {
  state.token = state.token || localStorage.getItem(TOKEN_KEY) || null;
  return state.token;
}
export function setToken(token) {
  state.token = token || null;
  if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY);
}

function cleanError(data, status) {
  const d = data?.detail;
  if (typeof d === 'string') return { message: d, code: 'error', fields: null, details: null };
  if (d && typeof d === 'object') {
    return { message: d.message || 'Request failed.', code: d.code || 'error', fields: d.details?.fields || d.fields || null, details: d.details || null };
  }
  return { message: status ? `Request failed (${status}).` : 'Request failed.', code: 'error', fields: null, details: null };
}

const AUTH_FREE = new Set(['/auth/logout', '/auth/signup', '/auth/login', '/auth/google/url', '/auth/google', '/config/public', '/health']);

export async function api(path, { method = 'GET', body = undefined, form = null, auth = true, signal = undefined, quiet401 = false } = {}) {
  const headers = { Accept: 'application/json' };
  const token = getToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) { payload = form; }
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try {
    res = await fetch(`${API}${path}`, { method, headers, body: payload, credentials: 'include', signal });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Unable to reach the Meta-fit server. Check your connection and try again.', 0, 'network_error');
  }
  const ct = res.headers.get('content-type') || '';
  let data = null;
  try { data = ct.includes('application/json') ? await res.json() : await res.text(); } catch { data = null; }
  if (!res.ok) {
    const { message, code, fields, details } = cleanError(data, res.status);
    if (res.status === 401 && auth && !AUTH_FREE.has(path) && !quiet401) handleSessionExpired();
    throw new ApiError(message, res.status, code, fields, details);
  }
  return data;
}

export async function loadConfig() {
  try { state.config = await api('/config/public', { auth: false }); } catch { state.config = state.config || { app_name: 'Meta-fit', version: '1.0.0', google_oauth_configured: false, maps: { provider: 'google_embed', api_key: null }, ai_configured: false, ai_label: 'Meta-fit rules engine', features: {} }; }
  return state.config;
}

export async function refreshProfile() {
  try { state.profile = await api('/profile'); } catch (e) { if (e.status !== 401) console.warn('profile refresh failed', e); }
  return state.profile;
}

export function handleSessionExpired() {
  if (!state.user && !getToken()) return;
  setToken(null);
  state.user = null; state.profile = null; state.notifications = null; state.ai = { messages: [], busy: false, loaded: false };
  toast('Your session has ended. Please sign in again.', 'info');
  if (location.hash.startsWith('#/app') || location.hash.startsWith('#/onboarding')) navigate('#/login');
  window.dispatchEvent(new Event('mf:session'));
}

// ---------------------------------------------------------------------------
// Formatting + unit helpers
// ---------------------------------------------------------------------------
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const num = (v, d = 0) => (v == null || v === '' || Number.isNaN(Number(v)) ? '—' : Number(v).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }));
export const uid = (p = 'id') => `${p}-${Math.random().toString(36).slice(2, 9)}`;

export function isoDate(d = new Date()) {
  const y = d.getFullYear(); const m = String(d.getMonth() + 1).padStart(2, '0'); const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function todayISO() { return isoDate(new Date()); }
export function parseISO(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }
export function addDaysISO(s, days) { const d = parseISO(s); d.setDate(d.getDate() + days); return isoDate(d); }
export function fmtDate(s, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  if (!s) return '—';
  const d = typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? parseISO(s) : new Date(s);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, opts);
}
export function fmtLongDate(s) { return fmtDate(s, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
export function greeting(name = '') {
  const h = new Date().getHours();
  const part = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  return name ? `${part}, ${String(name).split(' ')[0]}` : part;
}
export function initialsOf(name = '') { return String(name || 'MF').trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase() || 'MF'; }

export const units = () => state.profile?.units || 'metric';
export const weightUnit = () => (units() === 'imperial' ? 'lb' : 'kg');
export const distUnit = () => (units() === 'imperial' ? 'mi' : 'km');
export const volUnit = () => (units() === 'imperial' ? 'fl oz' : 'ml');
export const toDisplayWeight = (kg) => (units() === 'imperial' ? Number(kg) * 2.2046226218 : Number(kg));
export const fromDisplayWeight = (v) => (units() === 'imperial' ? Number(v) / 2.2046226218 : Number(v));
export const toDisplayDistance = (km) => (units() === 'imperial' ? Number(km) * 0.621371192 : Number(km));
export const fromDisplayDistance = (v) => (units() === 'imperial' ? Number(v) / 0.621371192 : Number(v));
export const toDisplayVolume = (ml) => (units() === 'imperial' ? Number(ml) / 29.5735 : Number(ml));
export const fromDisplayVolume = (v) => (units() === 'imperial' ? Number(v) * 29.5735 : Number(v));
export function formatWeight(kg, digits = 1) { return kg == null ? '—' : `${num(toDisplayWeight(kg), digits)} ${weightUnit()}`; }
export function formatDistance(km, digits = 1) { return km == null ? '—' : `${num(toDisplayDistance(km), digits)} ${distUnit()}`; }
export function formatHeight(cm) {
  if (cm == null) return '—';
  if (units() === 'imperial') { const totalIn = Number(cm) / 2.54; const ft = Math.floor(totalIn / 12); const inch = Math.round(totalIn - ft * 12); return `${ft}′${inch}″`; }
  return `${num(cm, 0)} cm`;
}
export function formatVolume(ml) {
  if (ml == null) return '—';
  return units() === 'imperial' ? `${num(toDisplayVolume(ml), 0)} fl oz` : `${num(ml, 0)} ml`;
}
export function formatPace(secPerKm) {
  if (!secPerKm || !isFinite(secPerKm)) return '—';
  const convert = units() === 'imperial' ? 1.609344 : 1;
  const s = Math.round(secPerKm * convert);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} /${distUnit()}`;
}
export function formatSpeed(kmh) { return kmh == null ? '—' : `${num(units() === 'imperial' ? kmh * 0.621371 : kmh, 1)} ${distUnit()}/h`; }
export function formatClock(totalSec) {
  const s = Math.max(0, Math.floor(totalSec)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
export function avatarHtml(user, size = 40, extraClass = '') {
  const cls = `avatar ${extraClass}`;
  const style = `width:${size}px;height:${size}px;font-size:${Math.max(11, Math.round(size * 0.34))}px`;
  if (user?.avatar_url) return `<span class="${cls}" style="${style}"><img src="${escapeHtml(user.avatar_url)}" alt="" loading="lazy"></span>`;
  return `<span class="${cls}" style="${style}">${escapeHtml(initialsOf(user?.name || 'Meta Fit'))}</span>`;
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
function ensureToastRoot() {
  if (!toastRoot || !toastRoot.isConnected) { toastRoot = document.getElementById('toast-root'); if (!toastRoot) { toastRoot = document.createElement('div'); toastRoot.id = 'toast-root'; document.body.appendChild(toastRoot); } }
  return toastRoot;
}
export function toast(message, type = 'success', title = '') {
  const root = ensureToastRoot();
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const ic = type === 'error' ? 'xCircle' : type === 'warning' ? 'alert' : type === 'info' ? 'info' : 'checkCircle';
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `<span class="toast-icon">${icon(ic, 19)}</span><div class="toast-text">${title ? `<strong>${escapeHtml(title)}</strong>` : ''}<span>${escapeHtml(message)}</span></div><button class="toast-x" type="button" aria-label="Dismiss notification">${icon('x', 15)}</button>`;
  const remove = () => { el.classList.add('toast-out'); setTimeout(() => el.remove(), 220); };
  el.querySelector('.toast-x').addEventListener('click', remove);
  root.appendChild(el);
  setTimeout(remove, type === 'error' ? 6500 : 4200);
  return remove;
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------
function syncModalState() {
  const open = modalStack.length > 0;
  document.documentElement.classList.toggle('modal-open', open);
}
export function openModal({ title = '', subtitle = '', body = '', footer = '', size = '', variant = '', onClose = null, dismissible = true, headerClass = '', className = '' }) {
  const root = document.getElementById('modal-root') || document.body;
  const layer = document.createElement('div');
  layer.className = 'modal-layer';
  layer.innerHTML = `<div class="modal-backdrop" data-modal-backdrop></div>
    <section class="modal ${size} ${variant} ${className}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title || 'Dialog')}" tabindex="-1">
      ${title || dismissible ? `<header class="modal-head ${headerClass}"><div class="modal-titles">${title ? `<h2 class="modal-title">${escapeHtml(title)}</h2>` : ''}${subtitle ? `<p class="modal-sub">${escapeHtml(subtitle)}</p>` : ''}</div>${dismissible ? `<button type="button" class="icon-btn modal-close" aria-label="Close dialog" data-modal-close>${icon('x', 19)}</button>` : ''}</header>` : ''}
      <div class="modal-body">${body}</div>
      ${footer ? `<footer class="modal-foot">${footer}</footer>` : ''}
    </section>`;
  root.appendChild(layer);
  const entry = { layer, dismissible, close: null };
  let closed = false;
  const close = (result) => {
    if (closed) return; closed = true;
    layer.classList.add('modal-out');
    modalStack = modalStack.filter((m) => m !== entry);
    syncModalState();
    setTimeout(() => layer.remove(), 190);
    if (onClose) onClose(result);
  };
  entry.close = close;
  layer.addEventListener('click', (e) => { if (e.target.closest('[data-modal-close]') || (dismissible && e.target.matches('[data-modal-backdrop]'))) close(false); });
  if (layer.querySelector('.modal-body')) layer.querySelector('.modal-body').addEventListener('click', (e) => { if (e.target.closest('[data-modal-close]')) close(false); });
  modalStack.push(entry); syncModalState();
  requestAnimationFrame(() => layer.classList.add('modal-in'));
  const modal = layer.querySelector('.modal');
  const focusable = () => Array.from(modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter((n) => !n.disabled && n.offsetParent !== null);
  setTimeout(() => { const f = modal.querySelector('[autofocus]') || focusable()[0]; if (f) f.focus({ preventScroll: true }); }, 40);
  layer.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const items = focusable(); if (!items.length) return;
    const first = items[0]; const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  return {
    close, layer, modal,
    body: layer.querySelector('.modal-body'),
    footer: layer.querySelector('.modal-foot'),
    setTitle(t, s = '') { const tt = layer.querySelector('.modal-title'); if (tt) tt.textContent = t; const ss = layer.querySelector('.modal-sub'); if (ss) ss.textContent = s; },
  };
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalStack.length) { const top = modalStack[modalStack.length - 1]; if (top.dismissible) top.close(false); }
  if (e.key === 'Escape') { const sb = document.getElementById('sidebar-backdrop'); if (sb && sb.classList.contains('show')) window.dispatchEvent(new Event('mf:close-sidebar')); }
});

export function confirmDialog({ title = 'Are you sure?', message = '', confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary', requireText = null, iconName = null }) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => { if (settled) return; settled = true; resolve(val); };
    const m = openModal({
      title, size: 'modal-sm', onClose: () => done(false),
      body: `<div class="confirm-body">${iconName ? `<span class="confirm-icon ${tone}">${icon(iconName, 24)}</span>` : ''}<p class="confirm-msg">${escapeHtml(message)}</p>${requireText ? `<label class="field"><span class="field-label">Type <strong>${escapeHtml(requireText)}</strong> to confirm</span><input class="input" data-confirm-text autocomplete="off" spellcheck="false" autofocus></label>` : ''}</div>`,
      footer: `<button type="button" class="btn btn-ghost" data-modal-close>${escapeHtml(cancelLabel)}</button><button type="button" class="btn ${tone === 'danger' ? 'btn-danger' : tone === 'plum' ? 'btn-plum' : 'btn-primary'}" data-confirm-ok ${requireText ? 'disabled' : ''}>${escapeHtml(confirmLabel)}</button>`,
    });
    const ok = m.footer.querySelector('[data-confirm-ok]');
    const inp = m.body.querySelector('[data-confirm-text]');
    if (inp) inp.addEventListener('input', () => { ok.disabled = inp.value.trim() !== requireText; });
    ok.addEventListener('click', () => { done(true); m.close(true); });
  });
}

export function setBusy(btn, busy, busyText = null) {
  if (!btn) return;
  if (busy) {
    if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
    btn.disabled = true; btn.classList.add('is-busy'); btn.setAttribute('aria-busy', 'true');
    btn.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(busyText || 'Working…')}</span>`;
  } else {
    btn.disabled = false; btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy');
    if (btn.dataset.originalHtml) { btn.innerHTML = btn.dataset.originalHtml; delete btn.dataset.originalHtml; }
  }
}
export function setFieldError(form, name, message = '') {
  const field = form?.querySelector(`[name="${name}"]`);
  if (!field) return;
  const wrap = field.closest('.field') || field.parentElement;
  wrap?.classList.toggle('has-error', Boolean(message));
  let err = wrap?.querySelector('.field-error');
  if (message) {
    if (!err) { err = document.createElement('span'); err.className = 'field-error'; wrap.appendChild(err); }
    err.textContent = message;
    field.setAttribute('aria-invalid', 'true');
  } else { if (err) err.remove(); field.removeAttribute('aria-invalid'); }
}
export function clearFormErrors(form) { form?.querySelectorAll('.has-error').forEach((f) => f.classList.remove('has-error')); form?.querySelectorAll('.field-error').forEach((e) => e.remove()); form?.querySelectorAll('[aria-invalid]').forEach((f) => f.removeAttribute('aria-invalid')); }

// ---------------------------------------------------------------------------
// Auth session
// ---------------------------------------------------------------------------
export function applySession(data) {
  if (data?.access_token) setToken(data.access_token);
  if (data?.user) state.user = data.user;
  state.notifications = null;
}
export async function logout() {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  setToken(null); state.user = null; state.profile = null; state.notifications = null;
  state.ai = { messages: [], busy: false, loaded: false };
  navigate('#/login');
  toast('You have been signed out.', 'info');
}
export function navigate(hash) {
  const target = hash.startsWith('#') ? hash : `#${hash}`;
  if (location.hash === target) route(true); else location.hash = target;
}
export async function rerender() { await route(true); }

// ---------------------------------------------------------------------------
// Router + shell lifecycle
// ---------------------------------------------------------------------------
const PAGE_TITLES = { home: 'Home', twin: 'Twin Studio', nutrition: 'Nutrition', anatomy: '3D Evolution', workouts: 'Workout Planner', activity: 'Activity Tracker', insights: 'AI Insights', analytics: 'Analytics', settings: 'Profile & Settings' };

export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean);
  const query = {};
  const qIndex = parts[parts.length - 1]?.indexOf('?');
  if (qIndex >= 0) { const last = parts.pop(); const [p, qs] = last.split('?'); if (p) parts.push(p); new URLSearchParams(qs).forEach((v, k) => { query[k] = v; }); }
  if (parts[0] === 'app') { const page = parts[1] && PAGE_TITLES[parts[1]] ? parts[1] : 'home'; return { area: 'app', page, query }; }
  if (parts[0] === 'onboarding') return { area: 'onboarding', page: 'onboarding', query };
  return { area: 'login', page: 'login', query };
}

export async function route(force = false) {
  if (routing) return;
  routing = true;
  try {
    if (!state.booted) await bootstrap();
    const parsed = parseHash();
    const authed = Boolean(state.user);
    const onboarded = Boolean(state.user?.onboarding_complete);
    let target = null;
    if (parsed.area === 'app') {
      if (!authed) target = '#/login';
      else if (!onboarded) target = '#/onboarding';
    } else if (parsed.area === 'onboarding') {
      if (!authed) target = '#/login';
      else if (onboarded && parsed.query?.edit !== '1') target = '#/app/home';
    } else if (parsed.area === 'login') {
      if (authed) target = onboarded ? '#/app/home' : '#/onboarding';
    }
    if (target) { routing = false; location.replace(target); return; }
    if (parsed.area === 'app' && !state.profile) await refreshProfile();
    if (state.cleanup) { try { state.cleanup(); } catch (e) { console.warn('cleanup failed', e); } state.cleanup = null; }
    state.route = parsed;
    window.dispatchEvent(new CustomEvent('mf:route', { detail: parsed }));
    const app = document.getElementById('app');
    const nav = await import('./navigation.js');
    if (parsed.area === 'app') {
      if (!force) nav.mountShell(parsed.page, PAGE_TITLES[parsed.page]);
      else await nav.refreshShell(parsed.page, PAGE_TITLES[parsed.page]);
      const page = document.getElementById('page');
      page.innerHTML = '';
      page.dataset.page = parsed.page;
      const ctx = { page: parsed.page, query: parsed.query, navigate, rerender, openAi: (q) => openAiDrawer(q) };
      try {
        if (parsed.page === 'home') { const m = await import('./dashboard.js'); state.cleanup = await m.render(page, ctx); }
        else if (parsed.page === 'twin') { const m = await import('./twin.js'); state.cleanup = await m.render(page, ctx); }
        else if (parsed.page === 'nutrition') { const m = await import('./nutrition.js'); state.cleanup = await m.render(page, ctx); }
        else if (parsed.page === 'anatomy') { const m = await import('./anatomy.js'); state.cleanup = await m.render(page, ctx); }
        else if (parsed.page === 'workouts') { const m = await import('./workout.js'); state.cleanup = await m.render(page, ctx); }
        else if (parsed.page === 'activity') { const m = await import('./activity.js'); state.cleanup = await m.render(page, ctx); }
        else if (parsed.page === 'insights') { const m = await import('./insights.js'); state.cleanup = await m.render(page, ctx); }
        else if (parsed.page === 'analytics') { const m = await import('./analytics.js'); state.cleanup = await m.render(page, ctx); }
        else if (parsed.page === 'settings') { const m = await import('./settings.js'); state.cleanup = await m.render(page, ctx); }
      } catch (err) {
        console.error('Page render failed', err);
        page.innerHTML = `<div class="page-error card"><span class="page-error-icon">${icon('alert', 26)}</span><h2>We couldn't open this page</h2><p>${escapeHtml(err?.message || 'Something went wrong while loading this view.')}</p><button class="btn btn-primary" type="button" id="page-retry">${icon('refresh', 17)} Try again</button></div>`;
        document.getElementById('page-retry')?.addEventListener('click', () => route(true));
      }
    } else if (parsed.area === 'onboarding') {
      nav.unmountShell();
      const root = document.getElementById('app');
      const page = document.createElement('div'); page.id = 'page'; page.className = 'bare-page'; root.appendChild(page);
      const authMod = await import('./auth.js');
      state.cleanup = await authMod.renderOnboarding(page, { navigate, rerender });
    } else {
      nav.unmountShell();
      const root = document.getElementById('app');
      const page = document.createElement('div'); page.id = 'page'; page.className = 'bare-page'; root.appendChild(page);
      const authMod = await import('./auth.js');
      state.cleanup = await authMod.renderLogin(page, { navigate, rerender });
    }
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  } catch (err) {
    console.error('Routing failed', err);
  } finally {
    routing = false;
  }
}

export async function openAiDrawer(question = null) {
  const m = await import('./insights.js');
  return m.openAiDrawer(question);
}

export async function bootstrap() {
  if (state.booted) return;
  state.booted = true;
  await loadConfig();
  try {
    const me = await api('/auth/me', { auth: true, quiet401: true });
    if (me?.id) { state.user = me; }
  } catch { state.user = null; }
  // Handle OAuth redirect query params (?auth=success#/app/home or ?auth=error&reason=...#/login)
  const params = new URLSearchParams(location.search);
  if (params.has('auth')) {
    const status = params.get('auth');
    if (status === 'success') { toast('Signed in with Google.', 'success'); if (!location.hash || location.hash === '#/login') location.hash = '#/app/home'; }
    else if (status === 'error') {
      const reason = params.get('reason');
      const map = { access_denied: 'Google sign-in was cancelled.', not_configured: 'Google sign-in is not configured on this server yet.', state: 'The sign-in request expired. Please try again.', exchange: 'Google sign-in could not be completed. Please try again.' };
      setTimeout(() => toast(map[reason] || 'Google sign-in failed. Please try again.', 'error'), 60);
    }
    history.replaceState(null, '', `${location.pathname}${location.hash || '#/login'}`);
  }
  if (!location.hash) location.replace(state.user ? (state.user.onboarding_complete ? '#/app/home' : '#/onboarding') : '#/login');
}

window.addEventListener('hashchange', () => route());
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => { route(); });
} else {
  route();
}
