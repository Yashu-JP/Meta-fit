// Lightweight dependency-free SVG chart toolkit for Meta-fit.
export const C = {
  plum: '#745E78', plumDeep: '#5C4962', lilac: '#A492AD', apricot: '#CEAE9F', apricotDeep: '#B58F7D',
  chiffon: '#E1D7CC', sage: '#A4B09C', sageDeep: '#7F9177', evergreen: '#4E5F4B', ink: '#33402F',
  muted: '#857D76', grid: 'rgba(78,95,75,.12)', paper: '#FBF7F2', rose: '#C98F87', gold: '#D8B36A',
};
let _uid = 0;
const uid = (p = 'c') => `${p}${++_uid}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
export const num = (v, d = 0) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }));
export const compact = (v) => (v == null ? '—' : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : num(Math.round(v)));
export const fmtDuration = (sec) => {
  if (sec == null) return '—';
  const s = Math.max(0, Math.round(sec)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(r).padStart(2, '0')}`;
};
export const fmtPace = (secPerKm) => {
  if (!secPerKm || !isFinite(secPerKm)) return '—';
  const s = Math.round(secPerKm); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function mountChart(el, draw) {
  if (!el) return () => {};
  const render = () => {
    if (!el.isConnected) return;
    const w = Math.max(240, Math.floor(el.clientWidth || 600));
    el.innerHTML = draw(w);
  };
  render();
  if (window.ResizeObserver) {
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { if (el.isConnected) render(); else ro.disconnect(); });
    });
    ro.observe(el);
  }
  return render;
}

function niceCeil(v) {
  if (!v || v <= 0) return 10;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / pow;
  const nice = n <= 1 ? 1 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 3 ? 3 : n <= 4 ? 4 : n <= 5 ? 5 : n <= 6 ? 6 : n <= 8 ? 8 : 10;
  return nice * pow;
}
function niceFloor(v) {
  if (v >= 0) return 0;
  return -niceCeil(-v);
}
function gradient(id, color, horizontal = false) {
  return `<linearGradient id="${id}" x1="0" y1="${horizontal ? 0 : 0}" x2="${horizontal ? 1 : 0}" y2="${horizontal ? 0 : 1}"><stop offset="0" stop-color="${color}" stop-opacity=".95"/><stop offset="1" stop-color="${color}" stop-opacity=".62"/></linearGradient>`;
}

function legendHtml(series, x, y, width) {
  let out = ''; let cx = x;
  const maxX = x + width;
  series.forEach((s) => {
    const label = s.name || ''; const tw = label.length * 6.3 + 22;
    if (cx + tw > maxX) return;
    out += `<g transform="translate(${cx},${y})"><circle cx="5" cy="0" r="4.5" fill="${s.color}"/><text x="15" y="3.8" font-size="11.5" font-weight="600" fill="#6B655F">${esc(label)}</text></g>`;
    cx += tw + 12;
  });
  return out;
}

/** Grouped / stacked bar chart. series: [{name,color,data:[num|null]}] */
export function barChart({
  width = 640, height = 232, labels = [], series = [], target = null, targetLabel = 'Target',
  valueFormat = (v) => num(v), yMax = null, stacked = false, legend = true, showValues = false, xLabelEvery = null,
}) {
  const n = Math.max(labels.length, ...series.map((s) => s.data.length), 1);
  const m = { top: legend && series.length > 1 ? 32 : 16, right: 14, bottom: 30, left: 46 };
  const pw = width - m.left - m.right; const ph = height - m.top - m.bottom;
  const allVals = [];
  for (let i = 0; i < n; i++) {
    if (stacked) { let sum = 0; series.forEach((s) => { sum += Number(s.data[i] || 0); }); allVals.push(sum); }
    else series.forEach((s) => { if (s.data[i] != null) allVals.push(Number(s.data[i])); });
  }
  if (target != null) allVals.push(target);
  const rawMax = Math.max(...allVals, 1);
  const max = yMax || niceCeil(rawMax * 1.08);
  const y = (v) => m.top + ph - (v / max) * ph;
  const ticks = 4;
  let out = `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Bar chart">`;
  const defs = series.map((s, i) => gradient(`bg-${uid()}-${i}`, s.color)).join('');
  // stable gradient ids
  out = `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Bar chart"><defs>${series.map((s, i) => { s._gid = s._gid || uid('bar'); return gradient(s._gid, s.color); }).join('')}</defs>`;
  for (let t = 0; t <= ticks; t++) {
    const val = (max / ticks) * t; const yy = y(val);
    out += `<line x1="${m.left}" x2="${width - m.right}" y1="${yy}" y2="${yy}" stroke="${C.grid}" stroke-width="1" ${t === 0 ? '' : 'stroke-dasharray="2 5"'}/>`;
    out += `<text x="${m.left - 8}" y="${yy + 3.5}" text-anchor="end" font-size="10.5" fill="${C.muted}">${esc(compact(val))}</text>`;
  }
  const gw = pw / n;
  const k = series.length;
  const barW = stacked ? Math.min(26, gw * 0.46) : Math.min(20, Math.max(4, (gw * 0.62) / k));
  const gap = k > 1 && !stacked ? 3 : 0;
  let stepLabel = xLabelEvery;
  if (!stepLabel) { const per = labels.reduce((a, l) => Math.max(a, String(l).length), 3) * 6.2 + 10; stepLabel = Math.max(1, Math.ceil((n * per) / pw)); }
  for (let i = 0; i < n; i++) {
    const gx = m.left + gw * i + gw / 2;
    const tip = [`${labels[i] ?? ''}`];
    if (stacked) {
      const total = series.reduce((a, s) => a + Number(s.data[i] || 0), 0);
      if (total > 0) {
        let acc = 0;
        series.forEach((s) => {
          const val = Number(s.data[i] || 0); if (val <= 0) return;
          const yTop = y(acc + val); const h = y(acc) - yTop; acc += val;
          out += `<rect x="${gx - barW / 2}" y="${yTop}" width="${barW}" height="${Math.max(h, 0.5)}" fill="url(#${s._gid})" rx="${h > 3 ? 2 : 0}"/>`;
          tip.push(`${s.name}: ${valueFormat(val)}`);
        });
      }
    } else {
      const totalW = k * barW + (k - 1) * gap; const startX = gx - totalW / 2;
      series.forEach((s, j) => {
        const raw = s.data[i];
        if (raw == null) return;
        const val = Number(raw); const by = y(val); const bh = m.top + ph - by;
        if (val > 0) out += `<rect x="${startX + j * (barW + gap)}" y="${by}" width="${barW}" height="${Math.max(bh, 1)}" rx="${Math.min(5, barW / 2)}" fill="url(#${s._gid})"><title>${esc(labels[i] ?? '')} · ${esc(s.name || '')}: ${esc(valueFormat(val))}</title></rect>`;
        tip.push(`${s.name || 'Value'}: ${valueFormat(val)}`);
        if (showValues && val > 0 && k <= 2 && gw > 34) out += `<text x="${startX + j * (barW + gap) + barW / 2}" y="${by - 5}" text-anchor="middle" font-size="10" font-weight="700" fill="${C.ink}">${esc(valueFormat(val))}</text>`;
      });
    }
    if (i % stepLabel === 0) out += `<text x="${gx}" y="${height - 9}" text-anchor="middle" font-size="10.5" fill="${C.muted}">${esc(labels[i] ?? '')}</text>`;
  }
  if (target != null && target <= max) {
    const ty = y(target);
    out += `<line x1="${m.left}" x2="${width - m.right}" y1="${ty}" y2="${ty}" stroke="${C.plum}" stroke-width="1.6" stroke-dasharray="6 5" stroke-linecap="round"/>`;
    out += `<g transform="translate(${width - m.right - 7},${Math.max(m.top + 2, ty - 19)})"><rect x="-${String(targetLabel).length * 5.8 + 46}" y="-11" width="${String(targetLabel).length * 5.8 + 54}" height="18" rx="9" fill="#FBF7F2" stroke="${C.chiffon}"/><text x="-6" y="2" text-anchor="end" font-size="10" font-weight="700" fill="${C.plum}">${esc(targetLabel)}</text></g>`;
  }
  if (legend && series.length > 1) out = out.replace('</defs>', `</defs>${legendHtml(series, m.left, 15, pw)}`);
  return out + '</svg>';
}

/** Line chart with optional smooth curve, area fill, nulls, target. series: [{name,color,data:[num|null], dashed?}] */
export function lineChart({
  width = 640, height = 232, labels = [], series = [], target = null, targetLabel = 'Target', valueFormat = (v) => num(v),
  yMin = null, yMax = null, fill = true, dots = true, legend = true, xLabelEvery = null, curve = true, zeroFloor = false,
}) {
  const n = Math.max(labels.length, ...series.map((s) => s.data.length), 1);
  const m = { top: legend && series.length > 1 ? 32 : 18, right: 16, bottom: 30, left: 46 };
  const pw = width - m.left - m.right; const ph = height - m.top - m.bottom;
  const vals = [];
  series.forEach((s) => s.data.forEach((v) => { if (v != null && !Number.isNaN(Number(v))) vals.push(Number(v)); }));
  if (target != null) vals.push(target);
  if (!vals.length) vals.push(0, 10);
  let lo = yMin != null ? yMin : Math.min(...vals); let hi = yMax != null ? yMax : Math.max(...vals);
  if (yMin == null) { if (zeroFloor) lo = 0; else { const pad = Math.max((hi - lo) * 0.16, hi * 0.02, 0.4); lo = lo - pad; } }
  if (yMax == null) { const pad = Math.max((hi - lo) * 0.14, hi * 0.02, 0.3); hi = hi + pad; }
  if (hi <= lo) hi = lo + 1;
  const y = (v) => m.top + ph - ((v - lo) / (hi - lo)) * ph;
  const x = (i) => m.left + (n === 1 ? pw / 2 : (i / (n - 1)) * pw);
  let out = `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Line chart"><defs>${series.map((s) => {
    s._lid = s._lid || uid('line');
    return `<linearGradient id="${s._lid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".34"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>`;
  }).join('')}</defs>`;
  const ticks = 4;
  for (let t = 0; t <= ticks; t++) {
    const val = lo + ((hi - lo) / ticks) * t; const yy = y(val);
    out += `<line x1="${m.left}" x2="${m.left + pw}" y1="${yy}" y2="${yy}" stroke="${C.grid}" stroke-width="1" ${t === 0 ? '' : 'stroke-dasharray="2 5"'}/>`;
    out += `<text x="${m.left - 8}" y="${yy + 3.5}" text-anchor="end" font-size="10.5" fill="${C.muted}">${esc(valueFormat(val))}</text>`;
  }
  // paths
  series.forEach((s) => {
    const pts = []; s.data.forEach((v, i) => { if (v != null && !Number.isNaN(Number(v))) pts.push({ x: x(i), y: y(Number(v)), v: Number(v), i }); });
    if (!pts.length) return;
    // split into contiguous runs
    const runs = []; let run = [pts[0]];
    for (let j = 1; j < pts.length; j++) { if (pts[j].i === pts[j - 1].i + 1) run.push(pts[j]); else { runs.push(run); run = [pts[j]]; } }
    runs.push(run);
    runs.forEach((r) => {
      let d = `M${r[0].x.toFixed(1)},${r[0].y.toFixed(1)}`;
      for (let j = 1; j < r.length; j++) {
        const p0 = r[j - 1]; const p1 = r[j];
        if (curve && r.length > 2) {
          const pPrev = r[j - 2] || p0; const pNext = r[j + 1] || p1;
          const c1x = p0.x + (p1.x - pPrev.x) / 6; const c1y = p0.y + (p1.y - pPrev.y) / 6;
          const c2x = p1.x - (pNext.x - p0.x) / 6; const c2y = p1.y - (pNext.y - p0.y) / 6;
          d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
        } else d += ` L${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
      }
      if (fill && r.length > 1) {
        const base = m.top + ph;
        out += `<path d="${d} L${r[r.length - 1].x.toFixed(1)},${base} L${r[0].x.toFixed(1)},${base} Z" fill="url(#${s._lid})"/>`;
      }
      out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.dashed ? 2 : 2.6}" stroke-linecap="round" stroke-linejoin="round" ${s.dashed ? 'stroke-dasharray="6 6"' : ''}/>`;
      if (dots && r.length <= 26) r.forEach((p) => { out += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.length === 1 ? 4.5 : 3.2}" fill="#FBF7F2" stroke="${s.color}" stroke-width="2.2"><title>${esc(labels[p.i] ?? '')} · ${esc(s.name || '')}: ${esc(valueFormat(p.v))}</title></circle>`; });
      if (r.length > 26) { const last = r[r.length - 1]; const first = r[0]; [first, last].forEach((p) => { out += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="#FBF7F2" stroke="${s.color}" stroke-width="2.2"/>`; }); }
    });
  });
  if (target != null && target >= lo && target <= hi) {
    const ty = y(target);
    out += `<line x1="${m.left}" x2="${m.left + pw}" y1="${ty}" y2="${ty}" stroke="${C.plum}" stroke-width="1.5" stroke-dasharray="6 5" stroke-linecap="round"/>`;
    const tw = String(targetLabel).length * 5.9 + 18;
    out += `<g transform="translate(${m.left + pw - 4},${Math.max(m.top + 4, ty - 8)})"><rect x="${-tw}" y="-13" width="${tw}" height="18" rx="9" fill="#FBF7F2" stroke="${C.chiffon}"/><text x="${-tw / 2}" y="0" text-anchor="middle" font-size="10" font-weight="700" fill="${C.plum}">${esc(targetLabel)}</text></g>`;
  }
  let stepLabel = xLabelEvery;
  if (!stepLabel) { const per = labels.reduce((a, l) => Math.max(a, String(l).length), 3) * 6.2 + 14; stepLabel = Math.max(1, Math.ceil((n * per) / pw)); }
  labels.forEach((l, i) => { if (i % stepLabel === 0 || i === labels.length - 1 && (labels.length - 1) % stepLabel > stepLabel / 2) out += `<text x="${x(i)}" y="${height - 9}" text-anchor="middle" font-size="10.5" fill="${C.muted}">${esc(l)}</text>`; });
  if (legend && series.length > 1) out = out.replace('</defs>', `</defs>${legendHtml(series, m.left, 15, pw)}`);
  return out + '</svg>';
}

/** Donut chart. segments: [{label,value,color}] */
export function donutChart({ size = 190, thickness = 24, segments = [], centerValue = '', centerLabel = '', emptyText = 'No data yet', legend = false }) {
  const total = segments.reduce((a, s) => a + Math.max(0, Number(s.value) || 0), 0);
  const r = (size - thickness) / 2 - 2; const cx = size / 2; const cy = size / 2; const circ = 2 * Math.PI * r;
  let out = `<svg class="donut-svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${esc(centerLabel || 'Distribution')}">`;
  out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${C.chiffon}" stroke-opacity=".7" stroke-width="${thickness}"/>`;
  if (total > 0) {
    let offset = 0; const gap = segments.filter((s) => s.value > 0).length > 1 ? Math.min(4, circ * 0.012) : 0;
    segments.forEach((s) => {
      const v = Math.max(0, Number(s.value) || 0); if (v <= 0) return;
      const len = (v / total) * circ; const dash = Math.max(len - gap, 0.5);
      out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${thickness}" stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" stroke-linecap="butt"><title>${esc(s.label)}: ${esc(s.display ?? num(v))}${s.percent != null ? ` (${s.percent}%)` : ''}</title></circle>`;
      offset += len;
    });
  }
  if (centerValue !== '' || centerLabel !== '') {
    out += `<text x="${cx}" y="${cy + (centerLabel ? -1 : 6)}" text-anchor="middle" font-size="${size >= 170 ? 22 : 18}" font-weight="800" fill="${C.ink}" font-family="Manrope, sans-serif">${esc(centerValue || (total === 0 ? '—' : ''))}</text>`;
    if (centerLabel) out += `<text x="${cx}" y="${cy + 16}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${C.muted}" letter-spacing="1">${esc(centerLabel).toUpperCase()}</text>`;
    if (total === 0) out += `<text x="${cx}" y="${cy + 31}" text-anchor="middle" font-size="9.5" fill="${C.muted}">${esc(emptyText)}</text>`;
  }
  out += '</svg>';
  if (!legend) return out;
  return `<div class="donut-wrap"><div class="donut-graphic">${out}</div><ul class="donut-legend">${segments.map((s) => `<li><span class="dot" style="background:${s.color}"></span><span class="dl-label">${esc(s.label)}</span><span class="dl-val">${esc(s.display ?? num(s.value))}</span></li>`).join('')}</ul></div>`;
}

/** Circular progress ring wrapper with arbitrary center HTML. */
export function ring({ percent = 0, size = 200, stroke = 15, from = C.sage, to = C.evergreen, center = '', track = 'rgba(78,95,75,.12)', ticks = false, id = null }) {
  const pct = Math.max(0, Math.min(100, Number(percent) || 0));
  const r = (size - stroke) / 2 - 4; const cx = size / 2; const circ = 2 * Math.PI * r; const gid = id || uid('ring');
  const dash = (pct / 100) * circ;
  const tickMarks = ticks ? Array.from({ length: 60 }, (_, i) => {
    const a = (i / 60) * Math.PI * 2; const r1 = r + stroke / 2 + 4; const r2 = r1 + (i % 5 === 0 ? 7 : 4);
    return `<line x1="${(cx + Math.cos(a) * r1).toFixed(1)}" y1="${(cx + Math.sin(a) * r1).toFixed(1)}" x2="${(cx + Math.cos(a) * r2).toFixed(1)}" y2="${(cx + Math.sin(a) * r2).toFixed(1)}" stroke="${i % 5 === 0 ? 'rgba(78,95,75,.35)' : 'rgba(78,95,75,.16)'}" stroke-width="1.6" stroke-linecap="round"/>`;
  }).join('') : '';
  return `<div class="ring" style="width:${size}px;max-width:100%">
    <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${pct.toFixed(0)} percent">
      <defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
      ${tickMarks}
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="url(#${gid})" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" class="ring-progress"/>
    </svg>
    <div class="ring-center">${center}</div>
  </div>`;
}

/** Tiny inline sparkline. */
export function sparkline(values = [], { width = 110, height = 36, color = C.evergreen, fill = true } = {}) {
  const clean = values.map((v) => (v == null ? null : Number(v)));
  const nums = clean.filter((v) => v != null);
  if (nums.length < 2) return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"></svg>`;
  const lo = Math.min(...nums); const hi = Math.max(...nums); const span = hi - lo || 1;
  const x = (i) => 3 + (i / (clean.length - 1)) * (width - 6); const y = (v) => height - 4 - ((v - lo) / span) * (height - 9);
  let d = ''; let pen = false; clean.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
  const gid = uid('spark');
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" class="spark" aria-hidden="true"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".3"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>${fill ? `<path d="${d} L${width - 3},${height} L3,${height} Z" fill="url(#${gid})"/>` : ''}<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/** HTML horizontal bars: items [{label, value, percent, color, meta}] */
export function horizontalBars(items = [], { max = null, format = (v) => num(v) } = {}) {
  if (!items.length) return '';
  const top = max || Math.max(...items.map((i) => Number(i.value) || 0), 1);
  return `<div class="hbars">${items.map((it) => {
    const pct = Math.max(2, Math.min(100, ((Number(it.value) || 0) / top) * 100));
    return `<div class="hbar-row"><div class="hbar-head"><span class="hbar-label">${esc(it.label)}</span><span class="hbar-value">${esc(it.meta ?? format(it.value))}</span></div><div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(1)}%;background:linear-gradient(90deg, ${it.color || C.lilac}, ${it.color || C.lilac}cc)"></div></div></div>`;
  }).join('')}</div>`;
}

/** Mini vector map for a GPS route (used for thumbnails). */
export function miniRouteSvg(route = [], { width = 280, height = 120, accent = C.evergreen, bg = '#E7EBE1' } = {}) {
  const pts = (route || []).filter((p) => typeof p.lat === 'number' && typeof p.lng === 'number');
  const grid = `<g opacity=".5" stroke="#4E5F4B" stroke-width="1">${[1, 2, 3, 4, 5].map((i) => `<line x1="${(width / 6) * i}" y1="0" x2="${(width / 6) * i}" y2="${height}"/>`).join('')}${[1, 2].map((i) => `<line x1="0" y1="${(height / 3) * i}" x2="${width}" y2="${(height / 3) * i}"/>`).join('')}</g>`;
  if (pts.length < 2) return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="xMidYMid slice" class="mini-route"><rect width="${width}" height="${height}" fill="${bg}"/>${grid}<text x="${width / 2}" y="${height / 2 + 4}" text-anchor="middle" font-size="10" fill="${C.muted}">No GPS route recorded</text></svg>`;
  const lats = pts.map((p) => p.lat); const lngs = pts.map((p) => p.lng);
  const minLat = Math.min(...lats); const maxLat = Math.max(...lats); const minLng = Math.min(...lngs); const maxLng = Math.max(...lngs);
  const span = Math.max(maxLat - minLat, (maxLng - minLng) * 0.72, 0.0004);
  const midLat = (minLat + maxLat) / 2; const midLng = (minLng + maxLng) / 2;
  const pad = 12; const scale = Math.min((width - pad * 2) / Math.max(span * 0.72, 1e-9), (height - pad * 2) / span);
  const xy = (p) => [width / 2 + (p.lng - midLng) * scale, height / 2 - (p.lat - midLat) * scale];
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${xy(p).map((v) => v.toFixed(1)).join(',')}`).join(' ');
  const [sx, sy] = xy(pts[0]); const [ex, ey] = xy(pts[pts.length - 1]);
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="xMidYMid slice" class="mini-route" role="img" aria-label="Route preview"><rect width="${width}" height="${height}" fill="${bg}"/>${grid}<path d="${d}" fill="none" stroke="${accent}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" opacity=".92"/><circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="4.5" fill="#FBF7F2" stroke="${accent}" stroke-width="2.5"/><circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="5" fill="${C.apricot}" stroke="#FBF7F2" stroke-width="2"/></svg>`;
}
