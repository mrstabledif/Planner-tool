/* ============================================================
   Chuck Planner — application logic
   ============================================================ */
(() => {
  'use strict';

  // ---- Studio-standard phase palette (clean, muted, distinct hues) ----
  const PALETTE = [
    { id: 'pre',     name: 'Pre-production',  color: 'E4ECF7', text: '1A1A1A' },
    { id: 'shoot',   name: 'Shoot',           color: 'B9D4EC', text: '1A1A1A' },
    { id: 'post',    name: 'Post-production', color: 'CFE6C4', text: '1A1A1A' },
    { id: 'ppm',     name: 'PPM / Prep',      color: 'F7E5C0', text: '1A1A1A' },
    { id: 'review',  name: 'Review / Feedback', color: 'F8E0A8', text: '1A1A1A' },
    { id: 'travel',  name: 'Travel',          color: 'E7DAF0', text: '1A1A1A' },
    { id: 'delivery',name: 'Delivery',        color: 'F6D5BE', text: '1A1A1A' },
    { id: 'hold',    name: 'Hold / Buffer',   color: 'E6E8EB', text: '1A1A1A' },
  ];
  const paletteById = (id) => PALETTE.find(p => p.id === id) || PALETTE[0];

  const HOLIDAY_FILL = 'F8D7DC', HOLIDAY_TEXT = '8D0021', WEEKEND_FILL = 'F4F5F7';
  const LS_KEY = 'chuckPlanner.library.v1';
  const WD = ['M', 'T', 'W', 'T', 'F', 'S', 'S']; // Monday-first

  // Standard project-detail rows. Used as the default set for new plannings;
  // any of them can be removed, and removed ones can be re-added from the chips.
  const STANDARD_DETAILS = ['product', 'project name', 'project number', 'client poc', 'account'];

  // Chuck Studios business information shown as a grey footer on every page.
  const BUSINESS_INFO = [
    'Tussen de Bogen 28 · 1013 JB Amsterdam · The Netherlands · +31 20 42 02 886',
    'studio@chuckstudios.com · IBAN NL03RABO0167977229 · VAT NL851206852B01 · CoC 54169739',
  ];
  const footerHTML = () => `<div class="page-footer">${BUSINESS_INFO.map(l => `<div>${l}</div>`).join('')}</div>`;

  // ---------- Date helpers ----------
  const pad = (n) => String(n).padStart(2, '0');
  function parseISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); }
  function toISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function monthISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function mondayIndex(d) { return (d.getDay() + 6) % 7; } // Mon=0 ... Sun=6
  function isoWeek(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dayNum + 3);
    const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
    const diff = (d - firstThursday) / 86400000;
    return 1 + Math.round((diff - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  }
  function todayISO() { const n = new Date(); return toISO(n); }
  function yymmdd(d) { return `${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; }

  function slugify(s) {
    return (s || 'planning').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'planning';
  }

  // ---------- State ----------
  let state = null;
  let suppressEditorRebuild = false;

  function newProject() {
    const now = new Date();
    const y = now.getFullYear();
    return {
      id: 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      title: 'Untitled planning',
      version: 1,
      createdISO: toISO(now),
      updatedISO: toISO(now),
      meta: {
        coverTitle: '',
        product: '',
        projectName: '',
        projectNumber: '',
        year: String(y),
        scheduleWord: 'SCHEDULE',
      },
      details: STANDARD_DETAILS.map(label => ({ label, value: '' })),
      range: { mode: 'auto', startMonth: monthISO(now), endMonth: monthISO(new Date(y, now.getMonth() + 1, 1)) },
      holidays: { enabled: true, country: 'NL' },
      weekendPhases: false,   // when false, phase bands skip Sat/Sun (days off)
      milestones: [],
      phases: [],
    };
  }

  // ---------- Range computation ----------
  function effectiveRange() {
    const all = [];
    state.milestones.forEach(m => m.date && all.push(m.date));
    state.phases.forEach(p => { if (p.start) all.push(p.start); if (p.end) all.push(p.end); });
    if (state.range.mode === 'manual' || all.length === 0) {
      const s = state.range.startMonth, e = state.range.endMonth;
      return { startMonth: s, endMonth: (e >= s ? e : s) };
    }
    all.sort();
    return { startMonth: all[0].slice(0, 7), endMonth: all[all.length - 1].slice(0, 7) };
  }

  function monthsList() {
    const { startMonth, endMonth } = effectiveRange();
    const [sy, sm] = startMonth.split('-').map(Number);
    const [ey, em] = endMonth.split('-').map(Number);
    const out = [];
    let y = sy, m = sm;
    let guard = 0;
    while ((y < ey || (y === ey && m <= em)) && guard < 60) {
      out.push({ year: y, month: m - 1 });
      m++; if (m > 12) { m = 1; y++; }
      guard++;
    }
    return out;
  }

  // ---------- Lookups for a given day ----------
  function holidayMap() {
    if (!state.holidays.enabled) return {};
    const ms = monthsList();
    if (!ms.length) return {};
    const startISO = `${ms[0].year}-${pad(ms[0].month + 1)}-01`;
    const last = ms[ms.length - 1];
    const endISO = `${last.year}-${pad(last.month + 1)}-${pad(daysInMonth(last.year, last.month))}`;
    return Holidays.forRange(startISO, endISO);
  }
  function phaseForDay(iso) {
    // last matching phase wins (so a more specific later phase overrides)
    let found = null;
    for (const p of state.phases) {
      if (!p.start || !p.end) continue;
      if (iso >= p.start && iso <= p.end) found = p;
    }
    // by default phases pause on weekends; the "weekend planning" option overrides this
    if (found && !state.weekendPhases && mondayIndex(parseISO(iso)) >= 5) return null;
    return found;
  }
  function milestonesForDay(iso) {
    // returns [{ idx, text }] so chips can carry their milestone index for drag-and-drop.
    // include the milestone being edited even while its text is still empty.
    const out = [];
    state.milestones.forEach((m, i) => { if (m.date === iso && (m.text || i === editingMsIdx)) out.push({ idx: i, text: m.text }); });
    return out;
  }
  function usedPhases() {
    const ids = new Set(state.phases.map(p => p.paletteId));
    return PALETTE.filter(p => ids.has(p.id));
  }

  // ============================================================
  //  EDITOR
  // ============================================================
  const editorEl = () => document.getElementById('editor');
  const collapsed = {};   // section id -> true when collapsed (persists across rebuilds)

  function section(id, title, inner) {
    return `
      <div class="section ${collapsed[id] ? 'collapsed' : ''}" data-section="${id}">
        <button class="section-head" data-sec="${id}"><span class="chev"></span>${title}</button>
        <div class="section-body">${inner}</div>
      </div>`;
  }

  function buildEditor() {
    const m = state.meta;
    const detailRows = state.details.map((d, i) => `
      <div class="detail-row" data-detail="${i}">
        <input class="lbl" data-k="label" value="${esc(d.label)}" placeholder="label" />
        <input data-k="value" value="${esc(d.value)}" placeholder="value" />
        <button class="icon-btn" data-act="del-detail" data-i="${i}" title="Remove">&minus;</button>
      </div>`).join('');

    const milestoneRows = state.milestones.map((ms, i) => `
      <div class="item-row" data-ms="${i}">
        <input type="date" data-k="date" value="${ms.date || ''}" style="flex:0 0 140px" />
        <input type="text" data-k="text" value="${esc(ms.text)}" placeholder="e.g. PPM, Stage 1 presentation" />
        <button class="icon-btn" data-act="del-ms" data-i="${i}" title="Remove">&minus;</button>
      </div>`).join('');

    const phaseCards = state.phases.map((p, i) => {
      const pal = paletteById(p.paletteId);
      const options = PALETTE.map(opt =>
        `<option value="${opt.id}" ${opt.id === p.paletteId ? 'selected' : ''}>${esc(opt.name)}</option>`).join('');
      return `
        <div class="item-card" data-phase="${i}" style="background:#${pal.color}; border-color:rgba(0,0,0,.14)">
          <div class="item-head">
            <input class="grow" data-k="name" value="${esc(p.name)}" placeholder="${esc(pal.name)}" />
            <button class="icon-btn" data-act="del-phase" data-i="${i}" title="Remove">&minus;</button>
          </div>
          <div class="row2">
            <div class="field" style="margin:0"><label>Start</label><input type="date" data-k="start" value="${p.start || ''}" /></div>
            <div class="field" style="margin:0"><label>End</label><input type="date" data-k="end" value="${p.end || ''}" /></div>
          </div>
          <div class="field" style="margin:8px 0 0"><label>Category</label>
            <select data-k="paletteId">${options}</select>
          </div>
        </div>`;
    }).join('');

    const er = effectiveRange();
    const titlePlaceholder = derivedTitle() || 'Cover title';

    const projectInner = `
      <div class="field"><label>Cover title</label>
        <input type="text" data-meta="coverTitle" value="${esc(m.coverTitle)}" placeholder="${esc(titlePlaceholder)}" />
        <div class="hint">Leave blank to use the product + project name from the details below.</div>
      </div>
      <div class="hint">Schedule label &amp; year are in the <b>Options</b> menu (top right).</div>`;

    // quick-add chips for any STANDARD detail not currently present
    const present = new Set(state.details.map(d => (d.label || '').trim().toLowerCase()));
    const missingStd = STANDARD_DETAILS.filter(l => !present.has(l));
    const stdChips = missingStd.length ? `
      <div class="std-add">
        <span class="std-add-label">Add standard:</span>
        ${missingStd.map(l => `<button class="std-chip" data-act="add-std-detail" data-label="${esc(l)}">+ ${esc(l)}</button>`).join('')}
      </div>` : '';

    const detailsInner = `
      ${detailRows}
      ${stdChips}
      <button class="add-btn" data-act="add-detail">+ Add detail row</button>`;

    const calendarInner = `
      <label class="toggle" style="margin-bottom:8px">
        <input type="checkbox" data-meta="rangeAuto" ${state.range.mode === 'auto' ? 'checked' : ''} />
        Auto date range from events
      </label>
      <div class="row2" ${state.range.mode === 'auto' ? 'style="opacity:.5;pointer-events:none"' : ''}>
        <div class="field"><label>First month</label><input type="month" data-range="startMonth" value="${state.range.startMonth}" /></div>
        <div class="field"><label>Last month</label><input type="month" data-range="endMonth" value="${state.range.endMonth}" /></div>
      </div>
      <div class="hint" style="margin-bottom:14px">Showing ${er.startMonth} → ${er.endMonth} (${monthsList().length} month${monthsList().length === 1 ? '' : 's'}).</div>
      <label class="toggle">
        <input type="checkbox" data-meta="holidaysEnabled" ${state.holidays.enabled ? 'checked' : ''} />
        Auto-fill Dutch public holidays
      </label>
      <label class="toggle" style="margin-top:8px">
        <input type="checkbox" data-meta="weekendPhases" ${state.weekendPhases ? 'checked' : ''} />
        Allow phases on weekends
      </label>`;

    const milestonesInner = `
      ${milestoneRows || '<div class="hint" style="margin-bottom:8px">No milestones yet.</div>'}
      <button class="add-btn" data-act="add-ms">+ Add milestone</button>
      <div class="hint" style="margin-top:6px">Tip: double-click any day in the calendar to add one.</div>`;

    const phasesInner = `
      ${phaseCards || '<div class="hint" style="margin-bottom:8px">No phases yet.</div>'}
      <button class="add-btn" data-act="add-phase">+ Add phase</button>
      <div class="hint" style="margin-top:6px">Pick a start date to create the band; the end mirrors it until you extend it (here or by dragging the band's bottom edge).</div>`;

    editorEl().innerHTML =
      section('project', 'Project', projectInner) +
      section('details', 'Details', detailsInner) +
      section('calendar', 'Calendar', calendarInner) +
      section('milestones', 'Milestones', milestonesInner) +
      section('phases', 'Phases', phasesInner);
  }

  // ---------- Editor event handling ----------
  function onEditorInput(e) {
    const t = e.target;
    if (t.dataset.meta) {
      const key = t.dataset.meta;
      if (key === 'rangeAuto') { state.range.mode = t.checked ? 'auto' : 'manual'; rebuildAll(); return; }
      if (key === 'holidaysEnabled') { state.holidays.enabled = t.checked; renderDoc(); return; }
      if (key === 'weekendPhases') { state.weekendPhases = t.checked; renderDoc(); return; }
      state.meta[key] = t.value;
      if (key === 'product' || key === 'projectName') {
        // keep details table's product/name in sync if present & untouched? keep simple: just preview
      }
      renderDoc(); return;
    }
    if (t.dataset.range) { state.range[t.dataset.range] = t.value; renderDoc(); return; }

    const dRow = t.closest('[data-detail]');
    if (dRow) { state.details[+dRow.dataset.detail][t.dataset.k] = t.value; renderDoc(); return; }

    const msRow = t.closest('[data-ms]');
    if (msRow) { state.milestones[+msRow.dataset.ms][t.dataset.k] = t.value; if (state.range.mode === 'auto') updateRangeHint(); renderDoc(); return; }

    const phRow = t.closest('[data-phase]');
    if (phRow) {
      const p = state.phases[+phRow.dataset.phase];
      const k = t.dataset.k;
      p[k] = t.value;
      // picking a start auto-mirrors the end to it (creates a 1-day band you can extend);
      // keep start ≤ end valid in both directions.
      if (k === 'start') { if (!p.end || p.end < p.start) p.end = p.start; }
      else if (k === 'end') { if (!p.start || p.end < p.start) p.start = p.end; }
      if (k === 'name') { renderDoc(); }   // keep focus while typing the name
      else { rebuildAll(); }               // dates: refresh both fields + the preview band
      return;
    }
  }

  function onEditorClick(e) {
    // collapse / expand a section
    const head = e.target.closest('.section-head');
    if (head) {
      const id = head.dataset.sec;
      collapsed[id] = !collapsed[id];
      head.closest('.section').classList.toggle('collapsed', !!collapsed[id]);
      return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const i = btn.dataset.i !== undefined ? +btn.dataset.i : null;
    switch (act) {
      case 'add-detail': state.details.push({ label: '', value: '' }); break;
      case 'add-std-detail': state.details.push({ label: btn.dataset.label, value: '' }); break;
      case 'del-detail': state.details.splice(i, 1); break;
      case 'add-ms': state.milestones.push({ date: defaultNewDate(), text: '' }); break;
      case 'del-ms': state.milestones.splice(i, 1); break;
      case 'add-phase': {
        const used = new Set(state.phases.map(p => p.paletteId));
        const pal = PALETTE.find(p => !used.has(p.id)) || PALETTE[0];
        // no dates yet — picking a start will create the band (end mirrors start)
        state.phases.push({ paletteId: pal.id, name: '', start: '', end: '' });
        break;
      }
      case 'del-phase': state.phases.splice(i, 1); break;
      default: return;
    }
    rebuildAll();
  }

  function defaultNewDate() {
    const er = effectiveRange();
    return `${er.startMonth}-01`;
  }
  function updateRangeHint() {
    // lightweight: rebuild editor to refresh range hint without losing focus is hard;
    // only do it when not currently typing in a text field handled by renderDoc.
  }

  // ============================================================
  //  DOCUMENT RENDERING
  // ============================================================
  const previewEl = () => document.getElementById('preview');

  // reflect the current project's schedule label + year into the Options menu fields
  function syncOptions() {
    const sel = document.getElementById('optScheduleWord');
    const yr = document.getElementById('optYear');
    if (sel) sel.value = state.meta.scheduleWord;
    if (yr) yr.value = state.meta.year;
  }

  // value of the first details row whose label contains any of the given substrings
  function detailVal(...subs) {
    const d = state.details.find(d => subs.some(s => (d.label || '').toLowerCase().includes(s)));
    return d ? (d.value || '').trim() : '';
  }
  // title derived from the details table (used as the cover-title default)
  function derivedTitle() {
    return [detailVal('product'), detailVal('project name') || detailVal('name')].filter(Boolean).join(' ').trim();
  }
  function coverTitle() {
    const explicit = state.meta.coverTitle.trim();
    if (explicit) return explicit;
    const derived = derivedTitle();
    if (derived) return derived;
    if (state.title && state.title !== 'Untitled planning') return state.title;
    return 'Planning';
  }

  function renderDoc() {
    document.getElementById('docTitle').value = state.title;
    const ms = monthsList();
    const pages = [];

    // ---- Cover ----
    const detailHTML = state.details.map(d =>
      `<div class="dl">${esc(d.label)}</div><div class="dv">${esc(d.value)}</div>`).join('');
    pages.push(`
      <div class="page cover">
        <div class="cover-card">
          <div class="cover-header">
            <div class="ctitle">${esc(coverTitle())}</div>
            <div class="csub"><b>${esc(state.meta.scheduleWord)}</b> ${esc(state.meta.year)}</div>
          </div>
          <div class="cover-details">${detailHTML}</div>
          <div class="cover-foot"><div class="cover-spacer"></div><img src="assets/chuck-logo.png" alt="Chuck Studios" /></div>
        </div>
        ${footerHTML()}
      </div>`);

    // ---- Calendar pages (two months per page) ----
    if (ms.length === 0) {
      pages.push(`<div class="empty-hint">Add a milestone or phase, or set a manual date range, to generate the calendar.</div>`);
    } else {
      const hol = holidayMap();
      const metaHTML = state.details.map(d =>
        `<div class="m"><span class="ml">${esc(d.label)}:</span><span class="mv">${esc(d.value)}</span></div>`).join('');
      const legend = usedPhases().map(p =>
        `<span class="lg"><span class="box" style="background:#${p.color}"></span>${esc(p.name)}</span>`).join('') +
        (state.holidays.enabled ? `<span class="lg"><span class="box" style="background:#${HOLIDAY_FILL}"></span>Public holiday</span>` : '');

      for (let i = 0; i < ms.length; i += 2) {
        const pair = [ms[i], ms[i + 1]].filter(Boolean);
        const monthsHTML = pair.map(mo => renderMonth(mo, hol)).join('');
        const isLast = i + 2 >= ms.length;
        pages.push(`
          <div class="page calendar">
            <div class="cal-top">
              <div class="ct-logo"><img src="assets/chuck-logo-black.png" alt="Chuck Studios" /></div>
              <div class="ct-name">${esc(coverTitle())}</div>
              <div class="ct-right"><div class="l1">${esc(state.meta.scheduleWord)}</div><div class="l2">${esc(state.meta.year)}</div></div>
            </div>
            <div class="cal-meta">${metaHTML}</div>
            <div class="months">${monthsHTML}</div>
            ${isLast ? `<div class="legend">${legend}</div>` : ''}
            ${footerHTML()}
          </div>`);
      }
    }

    previewEl().innerHTML = pages.join('');
  }

  function renderMonth(mo, hol) {
    const { year, month } = mo;
    const dim = daysInMonth(year, month);
    const monthName = new Date(year, month, 1).toLocaleString('en-US', { month: 'long' }).toUpperCase();
    const tISO = todayISO();
    let rows = '';
    for (let day = 1; day <= dim; day++) {
      const date = new Date(year, month, day);
      const iso = toISO(date);
      const wd = mondayIndex(date);
      const isWeekend = wd >= 5;
      const h = hol[iso];
      const phase = phaseForDay(iso);
      const msList = milestonesForDay(iso); // [{ idx, text }]

      let cls = 'c-txt';
      let style = '';
      let labelHTML = '';
      let phaseAttrs = '';
      let handles = '';
      // a phase band is draggable (move) on its body and resizable at its start/end edges
      if (phase && !h) {
        const pal = paletteById(phase.paletteId);
        const pIdx = state.phases.indexOf(phase);
        style = ` style="background:#${pal.color};color:#${pal.text}"`;
        cls += ' phase';
        labelHTML = `<span class="c-phaselabel">${esc(phase.name || pal.name)}</span>`;
        phaseAttrs = ` draggable="true" data-phase="${pIdx}" title="Drag to move this phase"`;
        if (iso === phase.start) handles += `<span class="ph-resize ph-resize-top" draggable="true" data-phase="${pIdx}" data-edge="start" title="Drag to change start"></span>`;
        if (iso === phase.end) handles += `<span class="ph-resize ph-resize-bot" draggable="true" data-phase="${pIdx}" data-edge="end" title="Drag to change end"></span>`;
      } else if (h) {
        labelHTML = `<span class="c-holiday">${esc(h.name)}</span>`;
      }
      // each milestone is its own draggable chip carrying its index;
      // the one being edited renders as a focused contenteditable field
      const chipsHTML = msList.map(m => m.idx === editingMsIdx
        ? `<span class="ms-chip editing" data-ms="${m.idx}" contenteditable="true">${esc(m.text)}</span>`
        : `<span class="ms-chip" draggable="true" data-ms="${m.idx}" title="Drag to move · double-click to rename">${esc(m.text)}</span>`).join('');
      const content = [labelHTML, chipsHTML].filter(Boolean).join(' ');
      const trCls = [isWeekend ? 'weekend' : '', h ? 'holiday' : '', iso === tISO ? 'today' : ''].filter(Boolean).join(' ');
      const wk = wd === 0 ? isoWeek(date) : '';
      rows += `<tr class="${trCls}" data-date="${iso}">
        <td class="c-day">${day}</td>
        <td class="c-wd">${WD[wd]}</td>
        <td class="${cls}"${style}${phaseAttrs}>${handles}${content}</td>
        <td class="c-wk">${wk}</td>
      </tr>`;
    }
    return `<div class="month"><h4>${monthName} ${year}</h4><table class="cal"><tbody>${rows}</tbody></table></div>`;
  }

  // ============================================================
  //  EXPORT — XLSX
  // ============================================================
  function exportXlsx() {
    const ms = monthsList();
    const hol = holidayMap();
    const S = {
      title: { font: { bold: true, size: 16 } },
      sub: { font: { size: 11, color: '6B7280' } },
      dl: { fill: '8D0021', font: { bold: true, color: 'FFFFFF' }, border: true, valign: 'center' },
      dv: { fill: 'EDEDED', border: true, valign: 'center' },
      hdr: { font: { bold: true, color: 'FFFFFF' }, fill: '111111', border: true, align: 'center', valign: 'center' },
      monthHdr: { font: { bold: true, color: 'FFFFFF' }, fill: '8D0021', align: 'center', valign: 'center' },
      day: { border: true, align: 'center', valign: 'center' },
      cell: { border: true, valign: 'center' },
      weekend: { border: true, valign: 'center', fill: WEEKEND_FILL },
      holiday: { border: true, valign: 'center', fill: HOLIDAY_FILL, font: { bold: true, color: HOLIDAY_TEXT } },
    };

    // Sheet 1 — Cover / details
    const coverRows = [];
    coverRows.push([{ v: coverTitle(), s: S.title }]);
    coverRows.push([{ v: `${state.meta.scheduleWord} ${state.meta.year}`, s: S.sub }]);
    coverRows.push([]);
    state.details.forEach(d => coverRows.push([{ v: d.label, s: S.dl }, { v: d.value, s: S.dv }]));
    const coverSheet = { name: 'Cover', cols: [26, 40], rows: coverRows, rowHeights: [24, 16] };

    // Sheet 2 — full day-by-day planning
    const phaseStyleCache = {};
    function phaseStyle(p) {
      const pal = paletteById(p.paletteId);
      if (!phaseStyleCache[pal.id]) phaseStyleCache[pal.id] = { border: true, valign: 'center', fill: pal.color, font: { color: pal.text } };
      return phaseStyleCache[pal.id];
    }
    const planRows = [];
    planRows.push([
      { v: 'Date', s: S.hdr }, { v: 'Day', s: S.hdr }, { v: 'Wk', s: S.hdr },
      { v: 'Phase', s: S.hdr }, { v: 'Milestone / notes', s: S.hdr }, { v: 'Holiday', s: S.hdr },
    ]);
    ms.forEach(mo => {
      const { year, month } = mo;
      const dim = daysInMonth(year, month);
      const monthName = new Date(year, month, 1).toLocaleString('en-US', { month: 'long' }).toUpperCase();
      planRows.push([{ v: `${monthName} ${year}`, s: S.monthHdr }, { s: S.monthHdr }, { s: S.monthHdr }, { s: S.monthHdr }, { s: S.monthHdr }, { s: S.monthHdr }]);
      for (let day = 1; day <= dim; day++) {
        const date = new Date(year, month, day);
        const iso = toISO(date);
        const wd = mondayIndex(date);
        const isWeekend = wd >= 5;
        const h = hol[iso];
        const phase = phaseForDay(iso);
        const milestones = milestonesForDay(iso).map(m => m.text).join(' · ');
        const base = h ? S.holiday : (isWeekend ? S.weekend : S.cell);
        const phaseCellStyle = phase ? phaseStyle(phase) : base;
        planRows.push([
          { v: iso, s: base },
          { v: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][wd], s: base },
          { v: wd === 0 ? isoWeek(date) : '', s: base },
          { v: phase ? (phase.name || paletteById(phase.paletteId).name) : '', s: phaseCellStyle },
          { v: milestones, s: base },
          { v: h ? h.name : '', s: base },
        ]);
      }
    });
    const planSheet = { name: 'Planning', cols: [12, 6, 5, 22, 40, 22], rows: planRows };

    XlsxWriter.download(filename() + '.xlsx', [coverSheet, planSheet]);
  }

  // ============================================================
  //  EXPORT — PDF (native print)
  // ============================================================
  function exportPdf() {
    const prev = document.title;
    document.title = filename();
    window.print();
    setTimeout(() => { document.title = prev; }, 500);
  }

  function filename() {
    return `${yymmdd(new Date())}_${slugify(state.title === 'Untitled planning' ? coverTitle() : state.title)}_v${state.version}`;
  }

  // ============================================================
  //  PERSISTENCE / LIBRARY
  // ============================================================
  function loadLibrary() { try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch { return []; } }
  function saveLibrary(lib) { localStorage.setItem(LS_KEY, JSON.stringify(lib)); }

  function saveProject() {
    const lib = loadLibrary();
    state.updatedISO = todayISO();
    const idx = lib.findIndex(p => p.id === state.id);
    if (idx >= 0) {
      // re-version on re-save of an existing project
      state.version = (lib[idx].version || 1) + 1;
      lib[idx] = clone(state);
    } else {
      lib.unshift(clone(state));
    }
    saveLibrary(lib);
    flash(`Saved “${state.title}” as v${state.version}`);
    renderDoc();
  }

  function openProject(id) {
    const lib = loadLibrary();
    const p = lib.find(x => x.id === id);
    if (!p) return;
    state = clone(p);
    editingMsIdx = null;
    closeLibrary();
    rebuildAll();
    syncOptions();
    flash(`Opened “${state.title}” (v${state.version})`);
  }

  function deleteProject(id) {
    let lib = loadLibrary();
    lib = lib.filter(p => p.id !== id);
    saveLibrary(lib);
    renderLibrary();
  }

  function renderLibrary() {
    const lib = loadLibrary();
    const list = document.getElementById('libList');
    if (!lib.length) { list.innerHTML = '<div class="hint">No saved plannings yet. Build one and hit Save.</div>'; return; }
    const productOf = (p) => {
      const d = (p.details || []).find(d => (d.label || '').toLowerCase().includes('product'));
      return (d && d.value) || (p.meta && p.meta.product) || '—';
    };
    list.innerHTML = lib.map(p => `
      <div class="lib-item">
        <div class="li-main" data-open="${p.id}">
          <div class="li-name">${esc(p.title)}</div>
          <div class="li-meta">v${p.version} · ${esc(productOf(p))} · updated ${p.updatedISO}</div>
        </div>
        <button class="icon-btn" data-export="${p.id}" title="Download .json backup">⤓</button>
        <button class="icon-btn" data-del="${p.id}" title="Delete">&minus;</button>
      </div>`).join('');
  }

  function openLibrary() { renderLibrary(); document.getElementById('libModal').classList.add('open'); }
  function closeLibrary() { document.getElementById('libModal').classList.remove('open'); }

  // JSON import/export (portable backup)
  function exportJson(id) {
    const lib = loadLibrary();
    const p = id ? lib.find(x => x.id === id) : state;
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = (p.title ? slugify(p.title) : 'planning') + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 800);
  }
  function importJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const p = JSON.parse(reader.result);
        if (!p.meta || !p.details) throw new Error('bad');
        p.id = 'p_' + Date.now().toString(36);
        const lib = loadLibrary(); lib.unshift(p); saveLibrary(lib);
        renderLibrary();
        flash('Imported planning');
      } catch { flash('Could not read that file', true); }
    };
    reader.readAsText(file);
  }

  // ---------- Utilities ----------
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  let flashTimer = null;
  function flash(msg, isErr) {
    let el = document.getElementById('flash');
    if (!el) {
      el = document.createElement('div'); el.id = 'flash';
      el.style.cssText = 'position:fixed;bottom:18px;left:50%;transform:translateX(-50%);background:#111;color:#fff;padding:10px 18px;border-radius:9px;font-size:13px;z-index:99;box-shadow:0 6px 24px rgba(0,0,0,.25);transition:opacity .25s';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.background = isErr ? '#8D0021' : '#111';
    el.style.opacity = '1';
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { el.style.opacity = '0'; }, 2200);
  }

  function rebuildAll() { buildEditor(); renderDoc(); }

  // ============================================================
  //  DRAG & DROP — milestones (move) and phase bands (move / resize)
  // ============================================================
  let dragState = null; // { kind:'ms'|'phase'|'resize', ... }
  let editingMsIdx = null;   // index of the milestone currently being inline-edited
  let editOriginal = '';     // its text when editing began (for Escape-to-cancel)
  function dayDiff(aISO, bISO) { return Math.round((parseISO(bISO) - parseISO(aISO)) / 86400000); }
  function addDaysISO(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d); }
  function clearDropTargets() { previewEl().querySelectorAll('tr.drop-target').forEach(r => r.classList.remove('drop-target')); }
  function clearDragging() { previewEl().querySelectorAll('.dragging').forEach(el => el.classList.remove('dragging')); }

  function setupPreviewDrag() {
    const pv = previewEl();

    pv.addEventListener('dragstart', (e) => {
      const chip = e.target.closest('.ms-chip');
      const handle = e.target.closest('.ph-resize');
      const phaseCell = e.target.closest('td.c-txt.phase');
      if (chip) {
        dragState = { kind: 'ms', msIdx: +chip.dataset.ms };
        chip.classList.add('dragging');
      } else if (handle) {
        dragState = { kind: 'resize', phaseIdx: +handle.dataset.phase, edge: handle.dataset.edge };
      } else if (phaseCell) {
        const row = phaseCell.closest('tr[data-date]');
        dragState = { kind: 'phase', phaseIdx: +phaseCell.dataset.phase, grabDate: row.dataset.date };
        phaseCell.classList.add('dragging');
      } else { return; }
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragState.kind); // required for Firefox to start a drag
    });

    pv.addEventListener('dragend', () => { clearDragging(); clearDropTargets(); dragState = null; });

    pv.addEventListener('dragover', (e) => {
      if (!dragState) return;
      const row = e.target.closest('tr[data-date]');
      if (!row) return;
      e.preventDefault();                       // allow drop
      e.dataTransfer.dropEffect = 'move';
      if (!row.classList.contains('drop-target')) { clearDropTargets(); row.classList.add('drop-target'); }
    });

    pv.addEventListener('drop', (e) => {
      const row = e.target.closest('tr[data-date]');
      const ds = dragState;
      clearDropTargets(); clearDragging(); dragState = null;
      if (!row || !ds) return;
      e.preventDefault();
      const target = row.dataset.date;

      if (ds.kind === 'ms') {
        const m = state.milestones[ds.msIdx];
        if (!m || m.date === target) return;
        const label = m.text || 'milestone';
        m.date = target;
        rebuildAll();
        flash(`Moved “${label}” to ${target}`);
      } else if (ds.kind === 'phase') {
        const p = state.phases[ds.phaseIdx];
        if (!p || !p.start || !p.end) return;
        const delta = dayDiff(ds.grabDate, target);
        if (delta === 0) return;
        p.start = addDaysISO(p.start, delta);
        p.end = addDaysISO(p.end, delta);
        rebuildAll();
        flash(`Moved “${p.name || paletteById(p.paletteId).name}” → ${p.start}–${p.end}`);
      } else if (ds.kind === 'resize') {
        const p = state.phases[ds.phaseIdx];
        if (!p) return;
        if (ds.edge === 'start') p.start = target > p.end ? p.end : target;
        else p.end = target < p.start ? p.start : target;
        rebuildAll();
        flash(`Resized “${p.name || paletteById(p.paletteId).name}” → ${p.start}–${p.end}`);
      }
    });

    // ---- Double-click a day to add a milestone (or a chip to rename it) ----
    pv.addEventListener('dblclick', (e) => {
      if (e.target.closest('.ph-resize')) return;
      const chip = e.target.closest('.ms-chip');
      if (chip) { startEditMilestone(+chip.dataset.ms); return; }
      const row = e.target.closest('tr[data-date]');
      if (!row) return;
      const idx = state.milestones.push({ date: row.dataset.date, text: '' }) - 1;
      startEditMilestone(idx);
    });

    pv.addEventListener('keydown', (e) => {
      const el = e.target.closest('.ms-chip.editing');
      if (!el) return;
      if (e.key === 'Enter') { e.preventDefault(); commitEdit(+el.dataset.ms, el.textContent); }
      else if (e.key === 'Escape') { e.preventDefault(); commitEdit(+el.dataset.ms, editOriginal); }
    });

    // commit when focus leaves the chip (click elsewhere)
    pv.addEventListener('focusout', (e) => {
      const el = e.target.closest('.ms-chip.editing');
      if (!el) return;
      commitEdit(+el.dataset.ms, el.textContent);
    });
  }

  function startEditMilestone(idx) {
    editingMsIdx = idx;
    editOriginal = (state.milestones[idx] && state.milestones[idx].text) || '';
    rebuildAll();
    const el = previewEl().querySelector(`.ms-chip.editing[data-ms="${idx}"]`);
    if (el) {
      el.scrollIntoView({ block: 'center' });
      el.focus();
      const r = document.createRange(); r.selectNodeContents(el);
      const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }
  }

  function commitEdit(idx, raw) {
    if (editingMsIdx === null) return;
    editingMsIdx = null;
    const text = (raw || '').replace(/\s+/g, ' ').trim();
    const m = state.milestones[idx];
    if (!m) { rebuildAll(); return; }
    if (!text) { state.milestones.splice(idx, 1); rebuildAll(); return; } // discard empty
    const isNew = editOriginal === '';
    m.text = text;
    rebuildAll();
    flash(`${isNew ? 'Added' : 'Renamed to'} “${text}”`);
  }

  // ============================================================
  //  DRAFT FROM MEETING NOTES (AI)
  // ============================================================
  function openDraft() {
    setDraftStatus('');
    document.getElementById('draftModal').classList.add('open');
    setTimeout(() => document.getElementById('notesInput').focus(), 50);
  }
  function closeDraft() { document.getElementById('draftModal').classList.remove('open'); }
  function setDraftStatus(msg, kind) {
    const el = document.getElementById('draftStatus');
    el.textContent = msg;
    el.className = 'hint' + (kind ? ' ' + kind : '');
  }

  async function generateDraft() {
    const notes = document.getElementById('notesInput').value.trim();
    if (!notes) { setDraftStatus('Paste some meeting notes first.', 'err'); return; }
    const btn = document.getElementById('btnGenerateDraft');
    btn.disabled = true;
    setDraftStatus('Generating draft… this usually takes 20–40 seconds.', 'busy');
    try {
      const res = await fetch('/api/draft', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ notes, today: todayISO() }),
      });
      const data = await res.json().catch(() => ({ error: 'The server returned an unexpected response.' }));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      applyDraft(data);
      closeDraft();
      flash('Draft created from notes — review and refine it');
    } catch (e) {
      setDraftStatus(`Could not generate: ${e.message}. (Drafting only works on the deployed app, not the local file preview.)`, 'err');
    } finally {
      btn.disabled = false;
    }
  }

  // Merge an AI draft into a fresh project, sanitising every field.
  function applyDraft(d) {
    if (!d || typeof d !== 'object') throw new Error('Empty draft.');
    state = newProject();
    editingMsIdx = null;
    const str = (v) => (v == null ? '' : String(v));
    if (d.title) state.title = str(d.title);
    state.meta.coverTitle = str(d.coverTitle);
    if (d.year) state.meta.year = str(d.year);
    state.meta.scheduleWord = d.scheduleWord === 'PRODUCTION SCHEDULE' ? 'PRODUCTION SCHEDULE' : 'SCHEDULE';
    if (Array.isArray(d.details) && d.details.length) {
      state.details = d.details.map(x => ({ label: str(x && x.label), value: str(x && x.value) }));
    }
    const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
    state.milestones = Array.isArray(d.milestones)
      ? d.milestones.filter(m => m && isDate(m.date) && str(m.text).trim()).map(m => ({ date: m.date, text: str(m.text) }))
      : [];
    state.phases = Array.isArray(d.phases)
      ? d.phases.filter(p => p && isDate(p.start) && isDate(p.end) && p.end >= p.start).map(p => ({
          paletteId: PALETTE.some(x => x.id === p.paletteId) ? p.paletteId : 'pre',
          name: str(p.name),
          start: p.start,
          end: p.end,
        }))
      : [];
    state.range = { mode: 'auto', startMonth: state.range.startMonth, endMonth: state.range.endMonth };
    rebuildAll();
    syncOptions();
  }

  // ============================================================
  //  RESIZABLE EDITOR PANEL
  // ============================================================
  const EDITOR_W_KEY = 'chuckPlanner.editorWidth';
  function setupResizer() {
    const resizer = document.getElementById('resizer');
    const editor = editorEl();
    const main = document.querySelector('.main');
    const MIN = 280;
    const applyWidth = (w) => { editor.style.flexBasis = w + 'px'; editor.style.width = w + 'px'; };

    const saved = parseInt(localStorage.getItem(EDITOR_W_KEY), 10);
    if (saved) applyWidth(Math.max(MIN, Math.min(saved, window.innerWidth - 360)));

    let dragging = false;
    resizer.addEventListener('mousedown', (e) => { dragging = true; document.body.classList.add('resizing'); e.preventDefault(); });
    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const left = main.getBoundingClientRect().left;
      const w = Math.max(MIN, Math.min(e.clientX - left, window.innerWidth - 360));
      applyWidth(w);
    });
    document.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove('resizing');
      localStorage.setItem(EDITOR_W_KEY, String(parseInt(editor.style.flexBasis, 10) || 380));
    });
  }

  // ============================================================
  //  INIT
  // ============================================================
  function init() {
    state = newProject();

    editorEl().addEventListener('input', onEditorInput);
    editorEl().addEventListener('change', onEditorInput);
    editorEl().addEventListener('click', onEditorClick);

    document.getElementById('docTitle').addEventListener('input', (e) => { state.title = e.target.value || 'Untitled planning'; });

    document.getElementById('btnNew').addEventListener('click', () => {
      if (confirm('Start a new planning? Unsaved changes will be lost.')) { state = newProject(); editingMsIdx = null; rebuildAll(); syncOptions(); }
    });
    document.getElementById('btnSave').addEventListener('click', saveProject);
    document.getElementById('btnLibrary').addEventListener('click', openLibrary);

    // Export dropdown
    const exportMenu = document.getElementById('exportMenu');
    const optionsMenu = document.getElementById('optionsMenu');
    document.getElementById('btnExport').addEventListener('click', (e) => { e.stopPropagation(); optionsMenu.classList.remove('open'); exportMenu.classList.toggle('open'); });
    document.getElementById('btnExportPdf').addEventListener('click', () => { exportMenu.classList.remove('open'); exportPdf(); });
    document.getElementById('btnExportXlsx').addEventListener('click', () => { exportMenu.classList.remove('open'); exportXlsx(); });

    // Options dropdown (schedule label + year)
    document.getElementById('btnOptions').addEventListener('click', (e) => { e.stopPropagation(); exportMenu.classList.remove('open'); optionsMenu.classList.toggle('open'); });
    document.getElementById('optScheduleWord').addEventListener('change', (e) => { state.meta.scheduleWord = e.target.value; renderDoc(); });
    document.getElementById('optYear').addEventListener('input', (e) => { state.meta.year = e.target.value; renderDoc(); });

    document.addEventListener('click', (e) => {
      if (!exportMenu.contains(e.target)) exportMenu.classList.remove('open');
      if (!optionsMenu.contains(e.target)) optionsMenu.classList.remove('open');
    });
    syncOptions();

    const lib = document.getElementById('libModal');
    lib.addEventListener('click', (e) => {
      if (e.target.dataset.close !== undefined || e.target === lib) return closeLibrary();
      const open = e.target.closest('[data-open]'); if (open) return openProject(open.dataset.open);
      const del = e.target.closest('[data-del]'); if (del) { if (confirm('Delete this planning?')) deleteProject(del.dataset.del); return; }
      const exp = e.target.closest('[data-export]'); if (exp) return exportJson(exp.dataset.export);
    });
    document.getElementById('btnImport').addEventListener('click', () => document.getElementById('importFile').click());
    document.getElementById('importFile').addEventListener('change', (e) => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; });

    // Draft from notes
    document.getElementById('btnDraft').addEventListener('click', openDraft);
    document.getElementById('btnGenerateDraft').addEventListener('click', generateDraft);
    const draftModal = document.getElementById('draftModal');
    draftModal.addEventListener('click', (e) => {
      if (e.target.dataset.dclose !== undefined || e.target === draftModal) closeDraft();
    });
    document.getElementById('btnNotesFile').addEventListener('click', () => document.getElementById('notesFile').click());
    document.getElementById('notesFile').addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => { document.getElementById('notesInput').value = reader.result; };
      reader.readAsText(f);
      e.target.value = '';
    });

    setupPreviewDrag();
    setupResizer();

    // Seed with a small example so the preview isn't empty on first run
    seedExample();
    rebuildAll();
  }

  function seedExample() {
    state.title = 'Example planning';
    state.meta.product = 'Heineken';
    state.meta.projectName = 'Product Depiction';
    state.meta.projectNumber = '10C0147';
    state.meta.year = '2026';
    state.details = [
      { label: 'product', value: 'Heineken' },
      { label: 'project name', value: 'Product Depiction' },
      { label: 'project number', value: '10C0147' },
      { label: 'client poc', value: 'Jason Rosenberg' },
      { label: 'account', value: '' },
    ];
    state.range = { mode: 'auto', startMonth: '2026-01', endMonth: '2026-02' };
    state.milestones = [
      { date: '2026-01-26', text: 'Internal kick-off' },
      { date: '2026-02-03', text: 'PPM' },
      { date: '2026-02-05', text: 'PREP DAY' },
      { date: '2026-02-06', text: 'SHOOT' },
      { date: '2026-02-19', text: 'Heineken sign-off' },
    ];
    state.phases = [
      { paletteId: 'shoot', name: 'Shoot week', start: '2026-02-05', end: '2026-02-06' },
      { paletteId: 'post', name: 'Post-production', start: '2026-02-23', end: '2026-02-27' },
    ];
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
