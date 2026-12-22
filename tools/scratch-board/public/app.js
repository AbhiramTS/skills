(() => {
  // Decision tickets (wayfinder) use open/progress/parked/done. Build tickets walk the gated pipeline:
  // needs-design -> design-review -> needs-plan -> plan-review -> ready -> progress -> done.
  const COLUMNS = [
    { key: 'open', title: 'Open', kinds: ['decision'], color: 'var(--s-open)', text: 'var(--s-open)', on: '#fff', empty: 'Nothing waiting.' },
    { key: 'needs-design', title: 'Needs design', kinds: ['build'], color: 'var(--s-design)', text: 'var(--s-design)', on: '#fff', empty: 'Every ticket has a design.' },
    { key: 'design-review', title: 'Design review', kinds: ['build'], color: 'var(--s-dreview)', text: 'var(--s-dreview-text)', on: 'var(--ink)', empty: 'No design waiting for you.' },
    { key: 'needs-plan', title: 'Needs plan', kinds: ['build'], color: 'var(--s-plan)', text: 'var(--s-plan)', on: '#fff', empty: 'No approved design without a plan.' },
    { key: 'plan-review', title: 'Plan review', kinds: ['build'], color: 'var(--s-preview)', text: 'var(--s-preview)', on: '#fff', empty: 'No plan waiting for you.' },
    { key: 'ready', title: 'Ready to implement', kinds: ['build'], color: 'var(--s-ready)', text: 'var(--s-ready)', on: '#fff', empty: 'Nothing cleared yet.' },
    { key: 'progress', title: 'In progress', kinds: ['decision', 'build'], color: 'var(--s-progress)', text: 'var(--s-progress-text)', on: 'var(--ink)', empty: 'Nothing claimed.' },
    { key: 'parked', title: 'Parked', kinds: ['decision', 'build'], color: 'var(--s-parked)', text: 'var(--s-parked)', on: '#fff', empty: 'Nothing parked.' },
    { key: 'done', title: 'Done', kinds: ['decision', 'build'], color: 'var(--s-done)', text: 'var(--s-done)', on: '#fff', empty: 'Nothing resolved yet.' },
  ];
  const TYPES = ['research', 'prototype', 'grilling', 'task', 'build'];
  const hash = new URLSearchParams(location.hash.slice(1));
  const embedded = window.parent !== window;
  if (embedded) document.documentElement.classList.add('embedded');
  const state = { projects: [], project: hash.get('p') || null, board: null, effort: hash.get('e') || null, q: '', types: new Set(), frontier: false, selected: hash.get('t') || null, tab: 'ticket', dragging: null, json: '', showAllDone: false, ready: false };
  const DONE_LIMIT = 10;
  function syncHash() {
    const p = new URLSearchParams();
    if (state.project) p.set('p', state.project);
    if (state.effort) p.set('e', state.effort);
    if (state.selected) p.set('t', state.selected);
    history.replaceState(null, '', p.toString() ? '#' + p : location.pathname);
  }
  const byId = new Map();
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const typeColor = (t) => `var(--t-${t})`;
  const colOf = (k) => COLUMNS.find((c) => c.key === k);

  const api = (path, opts) => fetch(path + (path.includes('?') ? '&' : '?') + 'p=' + encodeURIComponent(state.project || ''), opts);

  async function loadProjects() {
    try {
      state.projects = await (await fetch('/api/projects')).json();
    } catch { return; }
    if (!state.projects.some((p) => p.id === state.project)) state.project = state.projects[0]?.id || null;
  }

  async function load(force) {
    let text;
    try {
      if (!state.projects.length) await loadProjects();
      const res = await api('/api/board');
      if (!res.ok) throw new Error(res.statusText);
      text = await res.text();
    } catch (err) {
      if (!state.board) showBanner('Could not read tickets. Is the server still running?');
      return;
    }
    hideBanner();
    if (!force && text === state.json) return;
    state.json = text;
    state.board = JSON.parse(text);
    byId.clear();
    state.board.efforts.forEach((e) => e.tickets.forEach((t) => byId.set(t.id, t)));
    if (state.effort && !state.board.efforts.some((e) => e.slug === state.effort)) state.effort = null;
    render();
    if (!state.ready) {
      state.ready = true;
      if (state.selected && byId.has(state.selected)) openTicket(state.selected);
      else { state.selected = null; syncHash(); }
    }
  }

  function showBanner(msg) {
    $('#board').innerHTML = `<div class="banner" role="alert">${esc(msg)} <button class="btn" id="retry">Retry</button></div>`;
  }
  function hideBanner() { $('#board .banner')?.remove(); }

  function visible() {
    const efforts = state.board.efforts.filter((e) => !state.effort || e.slug === state.effort);
    const q = state.q.trim().toLowerCase();
    return efforts.flatMap((e) => e.tickets).filter((t) =>
      (!state.types.size || state.types.has(t.type)) &&
      (!state.frontier || t.frontier) &&
      (!q || `${t.title} ${t.summary} ${t.num} ${t.effort}`.toLowerCase().includes(q)));
  }

  function renderRail() {
    const all = state.board.efforts.flatMap((e) => e.tickets);
    const item = (slug, name, tickets) => {
      const grp = (t) => (['done', 'progress', 'parked'].includes(t.status) ? t.status : 'open');
      const n = (s) => tickets.filter((t) => grp(t) === s).length;
      const seg = ['done', 'progress', 'parked', 'open'].map((s) => `<i class="t-${s}" style="flex:${n(s)}"></i>`).join('');
      return `<button class="effort" data-effort="${esc(slug || '')}" aria-current="${state.effort === slug}">
        <div class="name"><span>${esc(name)}</span><span class="count">${n('done')}/${tickets.length}</span></div>
        <div class="trail" aria-hidden="true">${seg}</div></button>`;
    };
    $('#efforts').innerHTML = item(null, 'All efforts', all) + state.board.efforts.map((e) => item(e.slug, e.slug, e.tickets)).join('');
    $('#root-path').textContent = '…' + state.board.root.split(/[\\/]/).slice(-2).join('/');
    $('#root-path').title = state.board.root;
  }

  function renderProject() {
    const cur = state.projects.find((p) => p.id === state.project);
    const all = state.board.efforts.flatMap((e) => e.tickets);
    const done = all.filter((t) => t.status === 'done').length;
    if (cur) { cur.total = all.length; cur.done = done; }
    $('#proj-name').textContent = cur ? cur.name : 'Scratch Board';
    $('#proj-sub').textContent = `${done}/${all.length} done`;
    const solo = !embedded && state.projects.length < 2;
    $('#proj-btn').disabled = solo;
    $('#proj-btn .chev').style.display = solo ? 'none' : '';
  }

  const menu = () => $('#proj-menu');
  function openMenu() {
    loadProjects().then(() => {
      menu().innerHTML = state.projects.map((p) => `<li role="option" tabindex="-1" data-project="${esc(p.id)}" aria-selected="${p.id === state.project}"><span>${esc(p.name)}</span><span class="n">${p.done}/${p.total}</span></li>`).join('') + (embedded ? '<li role="option" class="add" tabindex="-1" data-add>Choose folder…</li>' : '');
      menu().hidden = false;
      $('#proj-btn').setAttribute('aria-expanded', 'true');
      (menu().querySelector('[aria-selected="true"]') || menu().firstElementChild)?.focus();
    });
  }
  function closeMenu(refocus) {
    menu().hidden = true;
    $('#proj-btn').setAttribute('aria-expanded', 'false');
    if (refocus) $('#proj-btn').focus();
  }
  function switchProject(id) {
    closeMenu(true);
    if (id === state.project) return;
    state.project = id;
    state.effort = null; state.selected = null; state.types.clear(); state.q = ''; state.frontier = false; state.showAllDone = false;
    $('#q').value = ''; $('#frontier').checked = false;
    syncHash();
    if (embedded) parent.postMessage({ type: 'project', id }, '*');
    load(true);
  }

  function renderHeader() {
    const eff = state.board.efforts.find((e) => e.slug === state.effort);
    $('#board-title').textContent = eff ? eff.slug : 'All efforts';
    $('#board-dest').textContent = eff ? eff.destination : '';
    $('#type-chips').innerHTML = TYPES.map((t) => `<button class="chip" style="--c:${typeColor(t)}" data-type="${t}" aria-pressed="${state.types.has(t)}">${t}</button>`).join('');
  }

  function cardHtml(t) {
    const crit = t.criteria.total ? `<span class="flag crit" title="Acceptance criteria"><span class="bar"><i style="width:${(t.criteria.done / t.criteria.total) * 100}%"></i></span>${t.criteria.done}/${t.criteria.total}</span>` : '';
    const flag = t.blocked
      ? `<span class="flag blocked" title="Waiting on unresolved tickets">Blocked · ${t.blockedBy.filter((id) => byId.get(id).status !== 'done').length}</span>`
      : t.frontier ? '<span class="flag ready">Ready</span>' : '';
    const stale = t.stale && t.stale.length ? `<span class="flag stale" title="${esc(t.stale.join('; '))}">Stale approval</span>` : '';
    const chips = t.kind === 'build' ? `<span class="docs">${t.docs.filter((d) => d.key === 'design' || d.key === 'plan').map((d) => `<span class="doc ${d.state.replace(' ', '-')}" title="${d.label}: ${d.state}">${d.key === 'design' ? 'D' : 'P'}</span>`).join('')}</span>` : '';
    const pill = t.label || (t.status === 'progress' && t.assignee ? t.assignee.replace(/\s*\d{4}.*$/, '') : '');
    return `<div class="card${t.id === state.selected ? ' selected' : ''}${t.blocked ? ' blocked' : ''}" role="button" tabindex="0" draggable="true" data-id="${esc(t.id)}">
      <div class="card-top"><span class="id">${t.num != null ? String(t.num).padStart(2, '0') : '··'}</span>
        <span class="type" style="--c:${typeColor(t.type)}">${t.type}${t.exec ? ' · ' + t.exec : ''}</span>
        ${pill ? `<span class="pill">${esc(pill)}</span>` : ''}</div>
      <h3>${esc(t.title)}</h3>
      ${t.summary ? `<p>${esc(t.summary)}</p>` : ''}
      <div class="card-foot">${flag}${stale}${crit}${chips}${state.effort ? '' : `<span class="effort-tag">${esc(t.effort)}</span>`}</div></div>`;
  }

  function renderBoard() {
    highlight.last = null;
    const tickets = visible();
    const order = new Map(state.board.efforts.map((e, i) => [e.slug, i]));
    const filtered = state.q.trim() || state.types.size || state.frontier;
    $('#board').style.setProperty('--cols', COLUMNS.length);
    $('#board').innerHTML = COLUMNS.map((c) => {
      let items = tickets.filter((t) => t.status === c.key);
      items.sort((a, b) => (c.key === 'open' || c.key === 'ready' ? a.blocked - b.blocked : 0) || order.get(a.effort) - order.get(b.effort) || a.dir.localeCompare(b.dir) || a.num - b.num);
      if (c.key === 'done') items.sort((a, b) => b.mtime - a.mtime);
      const total = items.length;
      const hidden = c.key === 'done' && !state.showAllDone && !filtered ? Math.max(0, items.length - DONE_LIMIT) : 0;
      if (hidden) items = items.slice(0, DONE_LIMIT);
      const more = hidden ? `<button class="more" data-more>Show ${hidden} older</button>` : '';
      return `<section class="column" data-col="${c.key}" aria-label="${c.title}">
        <h2 class="col-head"><span class="dot" style="--c:${c.color}"></span>${c.title}<span class="n">${total}</span></h2>
        <div class="cards">${items.map(cardHtml).join('') || `<div class="empty">${filtered ? 'No matching tickets.' : c.empty}</div>`}${more}</div></section>`;
    }).join('');
  }

  function render() {
    renderProject();
    renderRail();
    renderHeader();
    renderBoard();
    if (state.selected && byId.has(state.selected)) renderDrawerHead(false);
    else closeDrawer();
  }

  // Relationship trail: transitive blockers and dependents of the hovered ticket.
  function trail(id, key) {
    const seen = new Set();
    const walk = (x) => byId.get(x)[key].forEach((n) => { if (!seen.has(n)) { seen.add(n); walk(n); } });
    walk(id);
    return seen;
  }
  function highlight(id) {
    if (highlight.last === id) return;
    highlight.last = id;
    document.querySelectorAll('.card').forEach((el) => el.classList.remove('dim', 'rel-block', 'rel-dep'));
    if (!id) return;
    const up = trail(id, 'blockedBy'), down = trail(id, 'blocks');
    document.querySelectorAll('.card').forEach((el) => {
      const cid = el.dataset.id;
      if (cid === id) return;
      if (up.has(cid)) el.classList.add('rel-block');
      else if (down.has(cid)) el.classList.add('rel-dep');
      else el.classList.add('dim');
    });
  }

  async function setStatus(id, status) {
    const t = byId.get(id);
    if (!t || t.status === status) return;
    const from = t.status;
    const res = await api('/api/status', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Scratch-Board': '1' }, body: JSON.stringify({ id, status }) });
    if (!res.ok) {
      let msg = 'Could not update ticket';
      try { msg = (await res.json()).error || msg; } catch { /* keep default */ }
      return toast(msg, 5000);
    }
    await load(true);
    const el = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    el?.classList.add('just-moved');
    if (t.kind === 'build' && status === 'needs-plan' && ['needs-design', 'design-review'].includes(from)) toast('Design approved');
    else if (t.kind === 'build' && status === 'ready' && ['needs-plan', 'plan-review'].includes(from)) toast('Plan approved');
    else toast(`Moved to ${colOf(status).title}`);
  }

  function toast(msg, ms = 1800) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove('show'), ms);
  }

  // Drawer
  function md(src, isTicket) {
    src = src.replace(/\r/g, '').replace(/^---\n[\s\S]*?\n---\n?/, '');
    const lines = src.split('\n');
    const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    let out = '', list = false, code = false, para = [], skippedTitle = !isTicket, n = 0, rows = [];
    const META = /^\*{0,2}(Type|Status|Blocked by|Assignee|Label|Design|Design-hash|Design-approved|Plan|Plan-hash|Plan-approved):?\*{0,2}:?/i;
    const flush = () => { if (para.length) out += `<p>${inline(para.join(' '))}</p>`; para = []; };
    const endList = () => { if (list) out += '</ul>'; list = false; };
    const cells = (r) => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    const table = () => {
      const body = rows.filter((r) => !cells(r).every((c) => /^:?-{2,}:?$/.test(c)));
      const [head, ...rest] = body.map(cells);
      out += `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rest.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      rows = [];
    };
    for (const l of lines) {
      n++;
      if (!code) {
        const isRow = /^\s*\|.*\|\s*$/.test(l);
        if (!isRow && rows.length) table();
        if (isRow) { flush(); endList(); rows.push(l); continue; }
      }
      if (isTicket && n <= 24 && !code && META.test(l)) continue;
      if (/^```/.test(l)) { flush(); endList(); out += code ? '</code></pre>' : '<pre><code>'; code = !code; continue; }
      if (code) { out += esc(l) + '\n'; continue; }
      let m;
      if (!skippedTitle && /^#\s/.test(l)) { skippedTitle = true; continue; }
      if ((m = l.match(/^(#{1,4})\s+(.*)/))) { flush(); endList(); out += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; }
      else if ((m = l.match(/^\s*[-*]\s+(\[[ xX]\]\s+)?(.*)/))) {
        flush(); if (!list) out += '<ul>'; list = true;
        out += m[1] ? `<li class="task">${/[xX]/.test(m[1]) ? '☑' : '☐'} ${inline(m[2])}</li>` : `<li>${inline(m[2])}</li>`;
      } else if (/^---+$/.test(l.trim())) { flush(); endList(); out += '<hr>'; }
      else if (!l.trim()) { flush(); endList(); }
      else para.push(l.trim());
    }
    if (rows.length) table();
    flush(); endList();
    return out;
  }

  function relList(title, ids) {
    if (!ids.length) return '';
    return `<div class="rel"><h4>${title}</h4>${ids.map((id) => {
      const t = byId.get(id);
      return `<button data-open="${esc(id)}"><span class="id">${String(t.num).padStart(2, '0')}</span><span>${esc(t.title)}</span><span class="st" style="--c:${colOf(t.status).text}">${colOf(t.status).title}</span></button>`;
    }).join('')}</div>`;
  }

  function approveBar(t) {
    if (t.kind !== 'build') return '';
    const doc = (k) => t.docs.find((d) => d.key === k);
    let btn = '';
    if (['needs-design', 'design-review'].includes(t.status) && doc('design')?.exists) btn = ['Approve design', 'needs-plan'];
    else if (['needs-plan', 'plan-review'].includes(t.status) && doc('plan')?.exists) btn = ['Approve plan', 'ready'];
    const stale = t.stale.length ? `<div class="callout" role="alert"><strong>Stale approval.</strong> ${esc(t.stale.join('; '))}. The ticket went back to review.</div>` : '';
    const who = t.approvals && (t.approvals.design || t.approvals.plan) ? `<div class="approvals">${t.approvals.design ? `Design: ${esc(t.approvals.design.replace(/\s*"[^"]*"\s*$/, ''))}` : ''}${t.approvals.plan ? `<br>Plan: ${esc(t.approvals.plan.replace(/\s*"[^"]*"\s*$/, ''))}` : ''}</div>` : '';
    return `${stale}<div class="gatebar"><span class="next">${esc(t.next)}</span>${btn ? `<button class="approve" data-status="${btn[1]}" title="You are approving the document as it reads now. Editing it later sends the ticket back to review.">${btn[0]}</button>` : ''}</div>${who}`;
  }

  function tabsHtml(t) {
    const tabs = [{ key: 'ticket', label: 'Ticket', exists: true, state: '' }, ...t.docs];
    return `<div class="tabs" role="tablist">${tabs.map((d) => `<button class="tab" role="tab" data-tab="${d.key}" aria-selected="${state.tab === d.key}" ${d.exists ? '' : 'disabled'} title="${d.exists ? '' : d.label + ' not written yet'}">${d.label}${d.state && d.state !== 'draft' ? `<span class="st">${esc(d.state)}</span>` : d.exists || d.key === 'ticket' ? '' : '<span class="st">none</span>'}</button>`).join('')}</div>`;
  }

  function loadDoc() {
    const t = byId.get(state.selected);
    if (!t) return;
    const doc = state.tab === 'ticket' ? null : t.docs.find((d) => d.key === state.tab);
    const id = doc ? doc.id : state.selected;
    const sel = state.selected, tab = state.tab;
    api('/api/ticket?id=' + encodeURIComponent(id)).then((r) => r.json()).then((j) => {
      if (state.selected === sel && state.tab === tab) $('#drawer .md').innerHTML = j.body == null ? '<p>Could not load this document.</p>' : md(j.body, tab === 'ticket');
    });
  }

  function renderDrawerHead(fetchBody) {
    const t = byId.get(state.selected);
    const d = $('#drawer');
    $('.shell').classList.add('has-drawer');
    d.hidden = false;
    if (!t.docs.some((x) => x.key === state.tab) && state.tab !== 'ticket') state.tab = 'ticket';
    const prev = d.querySelector('.d-body');
    const body = prev ? prev.querySelector('.md')?.innerHTML : '';
    const cols = COLUMNS.filter((c) => c.kinds.includes(t.kind));
    d.innerHTML = `<div class="d-head">
      <div class="d-meta"><span class="id">${t.effort} · ${String(t.num).padStart(2, '0')}</span>
        <span class="type" style="--c:${typeColor(t.type)}">${t.type}${t.exec ? ' · ' + t.exec : ''}</span>
        ${t.label ? `<span class="pill" style="margin-left:0">${esc(t.label)}</span>` : ''}
        ${embedded ? '<button class="d-open" data-edit title="Open this file in the editor">Open in editor</button>' : ''}<button class="d-copy" data-copy title="Copy the ticket path for an agent prompt">Copy path</button>
        <button class="d-close" aria-label="Close detail">×</button></div>
      <h2>${esc(t.title)}</h2>
      <div class="seg" role="group" aria-label="Status">${cols.map((c) => `<button data-status="${c.key}" style="--c:${c.color};--on:${c.on}" aria-pressed="${t.status === c.key}">${c.title}</button>`).join('')}</div></div>
      <div class="d-body">${approveBar(t)}${tabsHtml(t)}${relList('Blocked by', t.blockedBy)}${relList('Blocks', t.blocks)}<div class="md">${body || ''}</div></div>`;
    if (fetchBody) loadDoc();
  }

  function openTicket(id) {
    if (state.selected !== id) state.tab = 'ticket';
    state.selected = id;
    syncHash();
    renderBoard();
    renderDrawerHead(true);
  }
  function closeDrawer() {
    const id = state.selected;
    state.selected = null;
    syncHash();
    $('#drawer').hidden = true;
    $('.shell').classList.remove('has-drawer');
    if (state.board) renderBoard();
    if (id) document.querySelector(`.card[data-id="${CSS.escape(id)}"]`)?.focus();
  }

  // Events
  document.addEventListener('click', (e) => {
    const eff = e.target.closest('.effort');
    if (eff) { state.effort = eff.dataset.effort || null; syncHash(); return render(); }
    if (e.target.closest('[data-more]')) { state.showAllDone = true; return renderBoard(); }
    const tab = e.target.closest('[data-tab]');
    if (tab && !tab.disabled) { state.tab = tab.dataset.tab; renderDrawerHead(true); return; }
    if (e.target.closest('[data-edit]')) {
      const t = byId.get(state.selected), doc = state.tab === 'ticket' ? null : t.docs.find((x) => x.key === state.tab);
      return parent.postMessage({ type: 'open', project: state.project, id: doc ? doc.id : state.selected }, '*');
    }
    if (e.target.closest('#proj-btn')) return menu().hidden ? openMenu() : closeMenu(true);
    if (e.target.closest('[data-add]')) { closeMenu(true); return parent.postMessage({ type: 'addFolder' }, '*'); }
    const po = e.target.closest('[data-project]');
    if (po) return switchProject(po.dataset.project);
    if (!menu().hidden) closeMenu();
    if (e.target.closest('[data-copy]')) {
      navigator.clipboard?.writeText((state.tab === 'ticket' ? null : byId.get(state.selected).docs.find((x) => x.key === state.tab)?.id) || state.selected).then(() => toast('Path copied'), () => toast('Copy not available'));
      return;
    }
    const chip = e.target.closest('.chip');
    if (chip) { const t = chip.dataset.type; state.types.has(t) ? state.types.delete(t) : state.types.add(t); return render(); }
    const card = e.target.closest('.card');
    if (card) return openTicket(card.dataset.id);
    const rel = e.target.closest('[data-open]');
    if (rel) return openTicket(rel.dataset.open);
    const st = e.target.closest('[data-status]');
    if (st) return setStatus(state.selected, st.dataset.status);
    if (e.target.closest('.d-close')) return closeDrawer();
  });
  document.addEventListener('keydown', (e) => {
    if (!menu().hidden) {
      const items = [...menu().children], i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); return closeMenu(true); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
      if ((e.key === 'Enter' || e.key === ' ') && i >= 0) { e.preventDefault(); return items[i].click(); }
    }
    if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); $('#q').focus(); return; }
    if (e.key === 'Escape' && state.selected) return closeDrawer();
    const card = e.target.closest?.('.card');
    if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTicket(card.dataset.id); }
  });
  $('#board').addEventListener('click', (e) => { if (e.target.id === 'retry') load(true); });
  $('#q').addEventListener('input', (e) => { state.q = e.target.value; renderBoard(); });
  $('#frontier').addEventListener('change', (e) => { state.frontier = e.target.checked; renderBoard(); });
  $('#refresh').addEventListener('click', () => load(true));

  const board = $('#board');
  board.addEventListener('mouseover', (e) => { if (!state.dragging) highlight(e.target.closest('.card')?.dataset.id); });
  board.addEventListener('mouseleave', () => highlight(null));
  board.addEventListener('focusin', (e) => highlight(e.target.closest('.card')?.dataset.id));
  board.addEventListener('focusout', () => highlight(null));
  board.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    state.dragging = card.dataset.id;
    card.classList.add('dragging');
    e.dataTransfer.setData('text/plain', state.dragging);
    e.dataTransfer.effectAllowed = 'move';
  });
  board.addEventListener('dragend', () => { state.dragging = null; document.querySelectorAll('.dragging,.over').forEach((el) => el.classList.remove('dragging', 'over')); });
  board.addEventListener('dragover', (e) => {
    const col = e.target.closest('.column');
    if (!col) return;
    e.preventDefault();
    document.querySelectorAll('.over').forEach((el) => el !== col && el.classList.remove('over'));
    col.classList.add('over');
  });
  board.addEventListener('drop', (e) => {
    const col = e.target.closest('.column');
    if (!col || !state.dragging) return;
    e.preventDefault();
    const id = state.dragging;
    state.dragging = null;
    setStatus(id, col.dataset.col);
  });

  window.addEventListener('message', async (e) => {
    if (e.source !== parent || e.data?.type !== 'select-project') return;
    await loadProjects();
    switchProject(e.data.id);
  });

  load(true);
  setInterval(() => { if (!state.dragging && !document.hidden) load(false); }, 8000);
})();
