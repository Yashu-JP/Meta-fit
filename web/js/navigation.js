// Application shell: collapsible sidebar, top bar, notifications, mobile bottom nav.
import { state, logout, api, escapeHtml, avatarHtml, greeting } from './app.js';
import { icon, logoSvg } from './icons.js';

const SIDEBAR_KEY = 'mf_sidebar_collapsed';

const SIDE_GROUPS = [
  { label: 'Overview', items: [
    { key: 'home', label: 'Home', icon: 'home', href: '#/app/home' },
    { key: 'analytics', label: 'Analytics', icon: 'chart', href: '#/app/analytics' },
  ] },
  { label: 'Intelligence', items: [
    { key: 'nutrition', label: 'Nutrition', icon: 'apple', href: '#/app/nutrition' },
    { key: 'anatomy', label: 'Body Anatomy', icon: 'body', href: '#/app/anatomy' },
    { key: 'workouts', label: 'Workout Planner', icon: 'dumbbell', href: '#/app/workouts' },
    { key: 'activity', label: 'Activity Tracker', icon: 'route', href: '#/app/activity' },
    { key: 'insights', label: 'AI Insights', icon: 'sparkles', href: '#/app/insights' },
  ] },
  { label: 'Account', items: [
    { key: 'settings', label: 'Profile & Settings', icon: 'sliders', href: '#/app/settings' },
  ] },
];

const BOTTOM_ITEMS = [
  { key: 'home', label: 'Home', icon: 'home', href: '#/app/home' },
  { key: 'nutrition', label: 'Nutrition', icon: 'apple', href: '#/app/nutrition' },
  { key: 'anatomy', label: 'Anatomy', icon: 'body', href: '#/app/anatomy' },
  { key: 'workouts', label: 'Workouts', icon: 'dumbbell', href: '#/app/workouts' },
  { key: 'activity', label: 'Activity', icon: 'route', href: '#/app/activity' },
  { key: 'insights', label: 'Insights', icon: 'sparkles', href: '#/app/insights' },
  { key: 'settings', label: 'Profile', icon: 'user', href: '#/app/settings' },
];

let globalListenersBound = false;

function sidebarCollapsed() { return localStorage.getItem(SIDEBAR_KEY) === '1'; }
function setSidebarCollapsed(v) {
  localStorage.setItem(SIDEBAR_KEY, v ? '1' : '0');
  const shell = document.getElementById('app-shell');
  if (shell) shell.classList.toggle('sidebar-collapsed', v);
  const btn = document.getElementById('sidebar-toggle');
  if (btn) { btn.setAttribute('aria-label', v ? 'Expand sidebar' : 'Collapse sidebar'); btn.title = v ? 'Expand sidebar' : 'Collapse sidebar'; btn.setAttribute('aria-expanded', String(!v)); }
}
function closeSidebarMobile() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-backdrop')?.classList.remove('show');
}
function closePanels() {
  document.getElementById('notif-panel')?.setAttribute('hidden', '');
  document.getElementById('profile-panel')?.setAttribute('hidden', '');
}

function shellMarkup(user, pageKey) {
  const collapsed = sidebarCollapsed();
  const side = SIDE_GROUPS.map((g) => `<div class="side-group"><span class="side-label">${g.label}</span>${g.items.map((it) => `<a class="side-link" href="${it.href}" data-nav="${it.key}" title="${it.label}">${icon(it.icon, 20)}<span class="side-link-text">${it.label}</span></a>`).join('')}</div>`).join('');
  const bottom = BOTTOM_ITEMS.map((it) => `<a class="bnav-link" href="${it.href}" data-nav="${it.key}">${icon(it.icon, 20)}<span>${it.label}</span></a>`).join('');
  const demo = Boolean(user?.is_demo);
  return `<div class="app-shell ${collapsed ? 'sidebar-collapsed' : ''}" id="app-shell">
    <a class="skip-link" href="#page">Skip to main content</a>
    <aside class="sidebar" id="sidebar" aria-label="Primary">
      <div class="sidebar-head">
        <a class="brand" href="#/app/home" aria-label="Meta-fit home">
          <span class="brand-mark">${logoSvg(42)}</span>
          <span class="brand-text"><strong>Meta-fit</strong><small>360° Fitness Intelligence</small></span>
        </a>
        <button class="sidebar-collapse" id="sidebar-toggle" type="button" aria-label="${collapsed ? 'Expand sidebar' : 'Collapse sidebar'}" aria-expanded="${!collapsed}" title="${collapsed ? 'Expand sidebar' : 'Collapse sidebar'}">${icon(collapsed ? 'chevronRight' : 'chevronLeft', 16)}</button>
      </div>
      <nav class="side-nav" aria-label="Modules">${side}</nav>
      <div class="sidebar-foot">
        <div class="side-card ${demo ? 'is-demo' : ''}">
          <span class="side-card-icon">${icon(demo ? 'sparkles' : 'shield', 17)}</span>
          <div class="side-card-text">
            <strong>${demo ? 'Sample preview workspace' : 'Private by design'}</strong>
            <span>${demo ? 'Synthetic records for exploring Meta-fit. Not your real data.' : 'Your logs stay on this deployment. Estimates are always labelled.'}</span>
          </div>
        </div>
        <button class="side-user" id="side-profile" type="button" aria-label="Account menu">
          ${avatarHtml(user, 36)}
          <span class="side-user-text"><strong>${escapeHtml(user?.name || 'Athlete')}</strong><small>${escapeHtml(user?.email || '')}</small></span>
          ${icon('more', 18)}
        </button>
      </div>
    </aside>
    <div class="sidebar-backdrop" id="sidebar-backdrop"></div>
    <div class="main-wrap">
      <header class="topbar" id="topbar">
        <div class="topbar-left">
          <button class="icon-btn mobile-menu-btn" id="mobile-menu" type="button" aria-label="Open navigation">${icon('menu', 21)}</button>
          <div class="topbar-title"><span class="eyebrow" id="topbar-eyebrow">Meta-fit Intelligence</span><h1 id="topbar-page">Home</h1></div>
        </div>
        <div class="topbar-right">
          ${demo ? `<span class="demo-chip" title="This workspace contains synthetic sample records">${icon('sparkles', 13)} Sample preview</span>` : ''}
          <span class="topbar-date">${icon('calendar', 15)}<span id="topbar-date"></span></span>
          <button class="icon-btn topbar-bell" id="notif-btn" type="button" aria-label="Notifications" aria-haspopup="true" aria-expanded="false">${icon('bell', 20)}<span class="notif-count" id="notif-count" hidden></span></button>
          <button class="btn btn-ai btn-sm" id="ai-btn" type="button">${icon('sparkles', 16)}<span>Ask Meta-fit AI</span></button>
          <button class="topbar-avatar" id="profile-btn" type="button" aria-label="Account menu" aria-haspopup="true" aria-expanded="false">${avatarHtml(user, 38)}</button>
        </div>
        <div class="dropdown-panel notif-panel" id="notif-panel" hidden></div>
        <div class="dropdown-panel profile-panel" id="profile-panel" hidden></div>
      </header>
      <main id="page" class="page" tabindex="-1"></main>
    </div>
    <nav class="bottom-nav" aria-label="Mobile navigation">${bottom}</nav>
    <div id="ai-drawer-root"></div>
  </div>`;
}

function setActiveNav(pageKey) {
  const mapped = pageKey === 'settings' ? 'settings' : pageKey;
  document.querySelectorAll('[data-nav]').forEach((el) => {
    const active = el.dataset.nav === mapped;
    el.classList.toggle('active', active);
    if (active) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
  });
}

function renderProfilePanel() {
  const u = state.user || {};
  return `<div class="panel-head">${avatarHtml(u, 44)}<div><strong>${escapeHtml(u.name || 'Athlete')}</strong><span>${escapeHtml(u.email || '')}</span></div></div>
    <div class="panel-meta"><span class="chip ${u.is_demo ? 'chip-apricot' : 'chip-sage'}">${u.is_demo ? 'Sample preview account' : u.auth_provider === 'google' ? 'Google account' : 'Meta-fit account'}</span></div>
    <div class="panel-list">
      <a href="#/app/settings" class="panel-item">${icon('user', 17)} Profile & settings</a>
      <a href="#/app/analytics" class="panel-item">${icon('chart', 17)} Analytics & reports</a>
      <a href="#/app/insights" class="panel-item">${icon('sparkles', 17)} AI insights</a>
    </div>
    <button class="panel-item danger" id="panel-logout" type="button">${icon('logout', 17)} Sign out</button>`;
}

function renderNotifPanel() {
  const items = state.notifications;
  if (!items) return `<div class="panel-loading"><span class="spinner"></span> Loading notifications…</div>`;
  const list = items.length ? items : [{ id: 'none', title: 'Nothing new', text: 'Observations appear as your data changes.', route: '#/app/insights', tone: 'info' }];
  return `<div class="panel-head-row"><strong>Notifications</strong><span class="panel-count">${items.length}</span></div>
    <div class="notif-list">${list.map((n) => `<a class="notif-item tone-${n.tone || 'info'}" href="${n.route || '#/app/home'}"><span class="notif-dot tone-${n.tone || 'info'}"></span><div><strong>${escapeHtml(n.title)}</strong><p>${escapeHtml(n.text)}</p></div>${icon('chevronRight', 15)}</a>`).join('')}</div>
    <div class="panel-foot"><span>${state.user?.is_demo ? 'Sample preview data' : 'Based on your logged records'}</span><a href="#/app/insights">Open intelligence ${icon('arrowRight', 13)}</a></div>`;
}

async function toggleNotifications() {
  const panel = document.getElementById('notif-panel');
  const btn = document.getElementById('notif-btn');
  if (!panel) return;
  const isOpen = !panel.hasAttribute('hidden');
  closePanels();
  if (isOpen) { btn?.setAttribute('aria-expanded', 'false'); return; }
  panel.innerHTML = renderNotifPanel();
  panel.removeAttribute('hidden'); btn?.setAttribute('aria-expanded', 'true');
  if (!state.notifications) {
    try {
      const d = await api('/dashboard');
      state.notifications = d.notifications || [];
      renderNotifCount();
      panel.innerHTML = renderNotifPanel();
    } catch (e) {
      panel.innerHTML = `<div class="panel-error">${icon('alert', 18)}<span>${escapeHtml(e.message)}</span></div>`;
    }
  }
}
function renderNotifCount() {
  const el = document.getElementById('notif-count');
  if (!el) return;
  const n = (state.notifications || []).length;
  el.textContent = n > 9 ? '9+' : String(n);
  el.hidden = !n;
}

function toggleProfilePanel() {
  const panel = document.getElementById('profile-panel');
  const btn = document.getElementById('profile-btn');
  if (!panel) return;
  const isOpen = !panel.hasAttribute('hidden');
  closePanels();
  if (isOpen) { btn?.setAttribute('aria-expanded', 'false'); return; }
  panel.innerHTML = renderProfilePanel();
  panel.removeAttribute('hidden'); btn?.setAttribute('aria-expanded', 'true');
}

function bindShellEvents() {
  const shell = document.getElementById('app-shell');
  if (!shell) return;
  if (shell.dataset.bound === '1') return;
  shell.dataset.bound = '1';
  shell.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('#sidebar-toggle')) { setSidebarCollapsed(!sidebarCollapsed()); return; }
    if (t.closest('#mobile-menu')) { document.getElementById('sidebar')?.classList.add('open'); document.getElementById('sidebar-backdrop')?.classList.add('show'); return; }
    if (t.closest('#sidebar-backdrop')) { closeSidebarMobile(); return; }
    if (t.closest('.side-link') || t.closest('.bnav-link')) { closeSidebarMobile(); closePanels(); return; }
    if (t.closest('#notif-btn')) { e.stopPropagation(); toggleNotifications(); return; }
    if (t.closest('#profile-btn') || t.closest('#side-profile')) { e.stopPropagation(); toggleProfilePanel(); return; }
    if (t.closest('#ai-btn')) { closePanels(); import('./app.js').then((m) => m.openAiDrawer()); return; }
    if (t.closest('#panel-logout')) { closePanels(); logout(); return; }
    if (t.closest('.notif-item')) { closePanels(); return; }
    if (!t.closest('.dropdown-panel')) closePanels();
  });
  shell.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closePanels(); closeSidebarMobile(); }
  });
  window.addEventListener('mf:close-sidebar', closeSidebarMobile);
  window.addEventListener('mf:route', () => { closePanels(); closeSidebarMobile(); });
  window.addEventListener('mf:session', () => { state.notifications = null; });
}

function fillTopbar(pageTitle) {
  const u = state.user;
  const pg = document.getElementById('topbar-page'); if (pg) pg.textContent = pageTitle;
  const eyebrow = document.getElementById('topbar-eyebrow');
  if (eyebrow) eyebrow.textContent = greeting('').replace(',', '') + ' · ' + (u?.is_demo ? 'Sample preview' : 'Your intelligence hub');
  const date = document.getElementById('topbar-date');
  if (date) date.textContent = new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  renderNotifCount();
}

export function mountShell(pageKey, pageTitle) {
  const app = document.getElementById('app');
  // Remove any stale drawer/backdrop left from the previous page
  document.querySelectorAll('.drawer-backdrop, .ai-drawer').forEach((n) => n.remove());
  document.documentElement.classList.remove('drawer-open');
  app.innerHTML = shellMarkup(state.user, pageKey);
  bindShellEvents();
  setActiveNav(pageKey);
  fillTopbar(pageTitle || 'Meta-fit');
  if (!globalListenersBound) {
    globalListenersBound = true;
    window.addEventListener('resize', () => { if (window.innerWidth > 960) closeSidebarMobile(); });
    window.addEventListener('mf:notifications', (e) => { state.notifications = e.detail || []; renderNotifCount(); });
  }
}

export async function refreshShell(pageKey, pageTitle) {
  if (!document.getElementById('app-shell')) { mountShell(pageKey, pageTitle); return; }
  const avatarHosts = document.querySelectorAll('#profile-btn, #side-profile');
  const user = state.user;
  if (avatarHosts[0]) avatarHosts[0].innerHTML = avatarHtml(user, 38);
  if (avatarHosts[1]) avatarHosts[1].innerHTML = `${avatarHtml(user, 36)}<span class="side-user-text"><strong>${escapeHtml(user?.name || 'Athlete')}</strong><small>${escapeHtml(user?.email || '')}</small></span>${icon('more', 18)}`;
  setActiveNav(pageKey);
  fillTopbar(pageTitle || 'Meta-fit');
}

export function unmountShell() {
  document.querySelectorAll('.drawer-backdrop, .ai-drawer').forEach((n) => n.remove());
  document.documentElement.classList.remove('drawer-open', 'modal-open');
  const app = document.getElementById('app');
  if (app) app.innerHTML = '';
}
