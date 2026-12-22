#!/usr/bin/env node
// Scratch Board: Kanban view over <work folder>/<effort>/issues/NN-*.md tickets. A work folder is .scratch or .signoff
// (configurable); a project is the folder that holds them, so both appear on one board.
// Ticket schema follows /wayfinder (Type, Status claimed|resolved, Blocked by) and /signoff-to-tickets
// (Status, "- [ ]" acceptance criteria). Build tickets (no Type: line) also carry the design/plan gate
// stages from gate.js; decision tickets (Type: line) do not. Usage: node scratch-board/server.js [--root <.scratch> | --workspace <dir>] [--port 4800]
const http = require('http');
const fs = require('fs');
const path = require('path');
const gate = require('./gate');

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
let ROOT = '';
let FOLDERS = [];
let PROJECTS = [];
const PUBLIC = path.join(__dirname, 'public');
const HEAD_LINES = gate.HEAD_LINES;
const TICKET_DIRS = new Set(['issues', 'issues-impl']);
const TYPES = ['research', 'prototype', 'grilling', 'task'];
const TRIAGE = ['needs-triage', 'needs-info', 'ready-for-agent', 'ready-for-human', 'wontfix'];
const DEFAULT_EXEC = { research: 'AFK', prototype: 'HITL', grilling: 'HITL', task: '' };

const STATUS_RE = /^(\*{0,2})Status:?(\*{0,2}):?\s*(.*)$/i;
const BLOCKED_RE = /^\*{0,2}Blocked by:?\*{0,2}:?\s*(.*)$/i;
const TYPE_RE = /^\*{0,2}Type:?\*{0,2}:?\s*(.*)$/i;
const ASSIGNEE_RE = /^\*{0,2}Assignee:?\*{0,2}:?\s*(.*)$/i;

function normalizeStatus(raw, hasAnswer) {
  if (!raw) return hasAnswer ? 'done' : 'open';
  const s = raw.toLowerCase();
  if (/^(resolved|closed|completed|complete|answered|done|wontfix)/.test(s)) return 'done';
  if (/^(parked|deferred|on hold)/.test(s)) return 'parked';
  if (/^(claimed|in[ -]?progress|partial|started|wip)/.test(s)) return 'progress';
  return 'open';
}

const STAGE_COL = { 'needs-design': 'needs-design', 'design-review': 'design-review', 'design-approved': 'needs-plan', 'plan-review': 'plan-review', 'plan-approved': 'ready' };
const PRE_START = new Set(['open', 'needs-design', 'design-review', 'needs-plan', 'plan-review', 'ready']);

// Documents shown as tabs in the ticket drawer: design and plan for build tickets, spec and map for all.
function docsFor(effort, ev) {
  const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
  const docs = [];
  if (ev && ev.kind === 'build') {
    const designStale = ev.stale.some((m) => /^(no design|design changed|approved design)/.test(m));
    const planStale = ev.stale.some((m) => /^(no plan|plan |approved plan)/.test(m));
    docs.push({
      key: 'design', label: 'Design', id: rel(ev.design.path), exists: ev.design.exists,
      state: !ev.design.exists ? 'missing' : ev.rank >= 2 ? 'approved' : designStale ? 'stale' : ev.effective === 'design-review' ? 'in review' : 'draft',
    });
    docs.push({
      key: 'plan', label: 'Plan', id: rel(ev.plan.path), exists: ev.plan.exists,
      state: !ev.plan.exists ? 'missing' : ev.rank >= 4 ? 'approved' : planStale ? 'stale' : ev.effective === 'plan-review' ? 'in review' : 'draft',
    });
  }
  for (const [key, label, file] of [['spec', 'Spec', 'spec.md'], ['map', 'Map', 'map.md']]) {
    const folder = FOLDERS.find((f) => fs.existsSync(path.join(ROOT, f, effort, file)));
    if (folder) docs.push({ key, label, id: `${folder}/${effort}/${file}`, exists: true, state: '' });
  }
  return docs;
}

function titleFromSlug(slug) {
  const t = slug.replace(/^\d+-/, '').replace(/\.md$/, '').split('-').join(' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function summarize(lines) {
  let i = lines.findIndex((l) => /^##\s+Question/i.test(l));
  if (i < 0) i = lines.findIndex((l) => /^\*{0,2}What to build/i.test(l));
  const text = [];
  for (let j = Math.max(i, 0); j < lines.length && text.join(' ').length < 220; j++) {
    const l = lines[j].trim();
    if (!l || /^#/.test(l) || STATUS_RE.test(l) || BLOCKED_RE.test(l) || TYPE_RE.test(l) || ASSIGNEE_RE.test(l) || gate.FIELD_RE.test(l) || /^Label:/i.test(l)) continue;
    text.push(l.replace(/^\*{0,2}What to build:?\*{0,2}:?\s*/i, ''));
  }
  const out = text.join(' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`_]/g, '');
  return out.length > 200 ? out.slice(0, 197).trimEnd() + '…' : out;
}

function parseTicket(folder, effort, dir, file) {
  const full = path.join(ROOT, folder, effort, dir, file);
  const content = fs.readFileSync(full, 'utf8');
  const lines = content.split(/\r?\n/);
  const slug = file.replace(/\.md$/, '');
  const h1 = lines.find((l) => /^#\s+/.test(l));

  let rawStatus = '', rawType = '', blockedLine = '', assignee = '';
  for (const l of lines.slice(0, HEAD_LINES)) {
    let m;
    if (!rawStatus && (m = l.match(STATUS_RE))) rawStatus = m[3].trim();
    else if (!blockedLine && (m = l.match(BLOCKED_RE))) blockedLine = m[1].trim();
    else if (!rawType && (m = l.match(TYPE_RE))) rawType = m[1].trim();
    else if (!assignee && (m = l.match(ASSIGNEE_RE))) assignee = m[1].trim();
  }
  const type = TYPES.find((t) => rawType.toLowerCase().startsWith(t)) || TYPES.find((t) => slug.replace(/^\d+-/, '').startsWith(t)) || 'task';
  const exec = /afk/i.test(rawType) ? 'AFK' : /hitl/i.test(rawType) ? 'HITL' : DEFAULT_EXEC[type];
  const label = TRIAGE.find((t) => rawStatus.toLowerCase().startsWith(t)) || '';
  let ev = null;
  try { ev = gate.evaluate(full); } catch { /* bad Design:/Plan: override; treat as ungated */ }
  const kind = ev ? ev.kind : rawType ? 'decision' : 'build';
  let status = normalizeStatus(rawStatus, /^##\s+Answer/im.test(content));
  if (kind === 'build' && ev && ((status === 'open' && !/^(needs-triage|needs-info)/i.test(rawStatus)) || (status === 'progress' && ev.effective !== 'claimed'))) status = STAGE_COL[ev.effective] || 'needs-design';

  const blockerNums = /^(none|—|-)/i.test(blockedLine)
    ? []
    : [...blockedLine.replace(/\(.*?\)/g, '').matchAll(/\b\d{1,3}\b/g)].map((m) => Number(m[0]));
  const boxes = content.match(/^\s*[-*]\s+\[[ xX]\]/gm) || [];
  const numMatch = file.match(/^(\d+)-/);

  return {
    id: `${folder}/${effort}/${dir}/${file}`,
    folder,
    effort,
    dir,
    num: numMatch ? Number(numMatch[1]) : null,
    title: h1 ? h1.replace(/^#\s+/, '').replace(/^\d+\s*[—–-]\s*/, '').trim() : titleFromSlug(file),
    kind,
    type: kind === 'build' ? 'build' : type,
    exec: kind === 'build' ? '' : exec,
    label,
    assignee,
    status,
    rawStatus,
    stale: ev && kind === 'build' ? ev.stale : [],
    next: ev && kind === 'build' ? ev.next : '',
    approvals: ev && kind === 'build' ? { design: ev.design.approval, plan: ev.plan.approval } : null,
    docs: docsFor(effort, ev),
    blockerNums,
    criteria: { done: boxes.filter((b) => /[xX]/.test(b)).length, total: boxes.length },
    summary: summarize(lines),
    mtime: fs.statSync(full).mtimeMs,
  };
}

function parseMap(effort) {
  const folder = FOLDERS.find((f) => fs.existsSync(path.join(ROOT, f, effort, 'map.md')));
  if (!folder) return { destination: '' };
  const file = path.join(ROOT, folder, effort, 'map.md');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const i = lines.findIndex((l) => /^##\s+Destination/i.test(l));
  let destination = '';
  if (i >= 0) {
    const buf = [];
    for (let j = i + 1; j < lines.length && !/^##\s/.test(lines[j]); j++) buf.push(lines[j]);
    destination = buf.join(' ').replace(/\s+/g, ' ').replace(/[*`]/g, '').trim();
  }
  return { destination: destination.length > 320 ? destination.slice(0, 317).trimEnd() + '…' : destination };
}

function buildBoard() {
  const bySlug = new Map();
  const byId = new Map();
  for (const folder of FOLDERS) {
    let features;
    try { features = fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { continue; }
    for (const effort of features) {
      const tickets = bySlug.get(effort.name) || [];
      for (const dir of fs.readdirSync(path.join(ROOT, folder, effort.name), { withFileTypes: true })) {
        if (!dir.isDirectory() || !TICKET_DIRS.has(dir.name)) continue;
        for (const f of fs.readdirSync(path.join(ROOT, folder, effort.name, dir.name))) {
          if (/^\d+-.*\.md$/.test(f)) tickets.push(parseTicket(folder, effort.name, dir.name, f));
        }
      }
      if (tickets.length) bySlug.set(effort.name, tickets);
    }
  }
  const efforts = [];
  for (const [slug, tickets] of bySlug) {
    tickets.sort((a, b) => a.dir.localeCompare(b.dir) || a.num - b.num || a.folder.localeCompare(b.folder));
    tickets.forEach((t) => byId.set(t.id, t));
    efforts.push({ slug, ...parseMap(slug), tickets });
  }

  for (const eff of efforts) {
    for (const t of eff.tickets) {
      t.blockedBy = [];
      for (const n of t.blockerNums) {
        const dep = eff.tickets.find((x) => x.num === n && x.folder === t.folder && x.dir === t.dir) || eff.tickets.find((x) => x.num === n && x.dir === t.dir) || eff.tickets.find((x) => x.num === n);
        if (dep && dep.id !== t.id && !t.blockedBy.includes(dep.id)) t.blockedBy.push(dep.id);
      }
      delete t.blockerNums;
    }
    for (const t of eff.tickets) t.blocks = eff.tickets.filter((x) => x.blockedBy.includes(t.id)).map((x) => x.id);
    for (const t of eff.tickets) {
      t.blocked = PRE_START.has(t.status) && t.blockedBy.some((id) => byId.get(id).status !== 'done');
      t.frontier = !t.blocked && (t.kind === 'build' ? t.status === 'ready' : t.status === 'open');
    }
  }
  const live = (e) => e.tickets.some((t) => t.status !== 'done');
  const latest = (e) => Math.max(...e.tickets.map((t) => t.mtime));
  efforts.sort((a, b) => live(b) - live(a) || latest(b) - latest(a));
  return { root: ROOT, folders: FOLDERS, efforts };
}

function resolveTicketPath(id) {
  const full = path.resolve(ROOT, id);
  const inside = FOLDERS.some((f) => full.startsWith(path.join(ROOT, f) + path.sep));
  if (!inside || !full.endsWith('.md') || !fs.existsSync(full)) return null;
  return full;
}

// open keeps an existing triage label; otherwise AFK-capable types get ready-for-agent, HITL get ready-for-human.
function statusWord(status, current, type, exec) {
  if (status === 'progress') return 'claimed';
  if (status === 'done') return 'resolved';
  if (status === 'parked') return 'parked';
  if (status === 'open') {
    if (TRIAGE.filter((t) => t !== 'wontfix').some((t) => current.toLowerCase().startsWith(t))) return current;
    return exec === 'HITL' ? 'ready-for-human' : 'ready-for-agent';
  }
  throw new Error('Unknown status');
}

function writeStatus(full, status) {
  const t = parseTicket(...path.relative(ROOT, full).split(path.sep));
  const content = fs.readFileSync(full, 'utf8');
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  const word = statusWord(status, t.rawStatus, t.type, t.exec);
  const idx = lines.slice(0, HEAD_LINES).findIndex((l) => STATUS_RE.test(l));
  if (idx >= 0) {
    lines[idx] = /^\*\*/.test(lines[idx]) ? `**Status:** ${word}` : `Status: ${word}`;
  } else {
    const typeIdx = lines.slice(0, HEAD_LINES).findIndex((l) => TYPE_RE.test(l));
    if (typeIdx >= 0) lines.splice(typeIdx + 1, 0, `Status: ${word}`);
    else lines.splice(Math.max(lines.findIndex((l) => /^#\s+/.test(l)), 0) + 1, 0, '', `**Status:** ${word}`);
  }
  fs.writeFileSync(full, lines.join(eol), 'utf8');
}

// Moves for build tickets go through the gate engine, so a drag can never skip a gate. Dragging a card into
// an approval column is the human approving (the user chose this); the stamp records that it came from the board.
const BOARD_APPROVER = { by: 'Scratch Board', confirmation: 'approved by the user in the Scratch Board UI' };
function moveBuild(full, target) {
  const ev = gate.evaluate(full);
  const r = ev.rank;
  const stop = (m) => { throw new gate.GateError(m); };
  switch (target) {
    case 'needs-design': gate.moveTo(full, 'needs-design'); break;
    case 'design-review': gate.requestReview(full, 'design'); break;
    case 'needs-plan':
      if (r <= 1) gate.approve(full, 'design', BOARD_APPROVER);
      else gate.moveTo(full, 'design-approved');
      break;
    case 'plan-review':
      if (r < 2) stop('Approve the design first.');
      if (ev.plan.designHash && ev.plan.designHash !== ev.design.approvedHash) gate.moveTo(full, 'plan-review');
      else gate.requestReview(full, 'plan');
      break;
    case 'ready':
      if (r < 2) stop('Approve the design first.');
      if (r >= 4) { gate.setStatus(full, 'plan-approved'); break; }
      if (ev.plan.exists && !ev.plan.designHash) gate.requestReview(full, 'plan');
      gate.approve(full, 'plan', BOARD_APPROVER);
      break;
    case 'progress': if (ev.effective !== 'claimed') gate.claim(full); break;
    case 'parked': gate.setStatus(full, 'parked'); break;
    case 'done': gate.resolve(full); break;
    default: stop('Build tickets start at Needs design. They cannot go back to Open.');
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

const projectOf = (id) => PROJECTS.find((p) => p.id === id) || PROJECTS[0];

// A project is a folder holding one or more work folders (.scratch, .signoff, or the names you configure). Each
// workspace folder is searched recursively (default depth 6), so docs/<project>/.signoff is found as well as
// <project>/.scratch. Hidden folders, symlinks, and the usual dependency and build folders are skipped, and a found
// work folder is not searched inside.
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'bin', 'obj', 'vendor', 'venv', '__pycache__', 'coverage']);
const SCAN_DEFAULTS = { maxDepth: 6, maxDirs: 20000 };
const DEFAULT_FOLDER_NAMES = ['.scratch', '.signoff'];

function discoverProjects(dirs, extraRoots = [], options = {}) {
  const { maxDepth, maxDirs } = { ...SCAN_DEFAULTS, ...options };
  const names = (options.names && options.names.length ? options.names : DEFAULT_FOLDER_NAMES).filter((n) => /^[^/\\]+$/.test(n) && n !== '.' && n !== '..');
  const nameSet = new Set(names);
  const projects = new Map(); // holding folder -> { parent, base, folders }
  const add = (folderPath, base) => {
    try { if (!fs.statSync(folderPath).isDirectory()) return; } catch { return; }
    const parent = path.dirname(folderPath);
    if (!projects.has(parent)) projects.set(parent, { parent, base, folders: new Set() });
    projects.get(parent).folders.add(path.basename(folderPath));
  };
  for (const dir of dirs) {
    const base = path.resolve(dir);
    for (const n of names) add(path.join(base, n), base);
    let budget = maxDirs;
    const stack = [[base, 0]];
    while (stack.length && budget-- > 0) {
      const [cur, depth] = stack.pop();
      let entries;
      try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch { continue; } // unreadable folder
      for (const name of entries.filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
        if (nameSet.has(name)) { if (cur !== base) add(path.join(cur, name), base); continue; }
        if (name.startsWith('.') || SKIP_DIRS.has(name) || depth >= maxDepth) continue;
        stack.push([path.join(cur, name), depth + 1]);
      }
    }
  }
  for (const r of extraRoots.map((x) => path.resolve(x))) add(r, path.dirname(r));

  // Name a project after its folder; if two share a name, show the path from the workspace folder instead.
  const list = [...projects.values()];
  const nameOf = (p) => path.basename(p.parent);
  const counts = new Map();
  list.forEach((p) => counts.set(nameOf(p), (counts.get(nameOf(p)) || 0) + 1));
  const label = (p) => {
    if (counts.get(nameOf(p)) === 1) return nameOf(p);
    const rel = path.relative(p.base, p.parent).split(path.sep).join('/');
    return rel ? `${path.basename(p.base)}/${rel}` : path.basename(p.base);
  };
  return list
    .map((p) => ({ id: Buffer.from(p.parent).toString('base64url'), name: label(p), root: p.parent, folders: [...p.folders].sort(), sort: path.relative(p.base, p.parent) }))
    .sort((a, b) => a.sort.localeCompare(b.sort) || a.root.localeCompare(b.root))
    .map(({ sort, ...p }) => p);
}

const useProject = (p) => { ROOT = p.root; FOLDERS = p.folders; };

function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname === '/api/projects' && req.method === 'GET') {
      return json(res, 200, PROJECTS.map((p) => {
        useProject(p);
        const all = buildBoard().efforts.flatMap((e) => e.tickets);
        return { id: p.id, name: p.name, root: p.root, done: all.filter((t) => t.status === 'done').length, total: all.length };
      }));
    }
    if (!PROJECTS.length) return json(res, 404, { error: 'No work folders (.scratch or .signoff) found' });
    useProject(projectOf(url.searchParams.get('p')));
    if (url.pathname === '/api/board' && req.method === 'GET') return json(res, 200, buildBoard());

    if (url.pathname === '/api/ticket' && req.method === 'GET') {
      const full = resolveTicketPath(url.searchParams.get('id') || '');
      if (!full) return json(res, 404, { error: 'Not found' });
      return json(res, 200, { body: fs.readFileSync(full, 'utf8') });
    }

    if (url.pathname === '/api/status' && req.method === 'POST') {
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') || req.headers['x-scratch-board'] !== '1') return json(res, 403, { error: 'Forbidden' });
      const ctx = { root: ROOT, folders: FOLDERS };
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        try {
          useProject(ctx);
          const { id, status } = JSON.parse(raw);
          const full = resolveTicketPath(id || '');
          if (!full) return json(res, 404, { error: 'Not found' });
          const parts = path.relative(ROOT, full).split(path.sep);
          if (parts.length !== 4 || !TICKET_DIRS.has(parts[2])) return json(res, 400, { error: 'Not a ticket' });
          if (parseTicket(...parts).kind === 'build') moveBuild(full, status);
          else writeStatus(full, status);
          json(res, 200, { ok: true });
        } catch (e) {
          json(res, e instanceof gate.GateError ? 409 : 400, { error: e.message });
        }
      });
      return;
    }

    const file = path.resolve(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file)) {
      res.writeHead(404);
      return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    json(res, 500, { error: e.message });
  }
}

function start({ projects, port = 0 }) {
  PROJECTS = projects;
  return new Promise((resolve, reject) => {
    const server = http.createServer(handle);
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

module.exports = { start, discoverProjects, setProjects: (p) => { PROJECTS = p; } };

if (require.main === module) {
  const root = arg('root', process.env.SCRATCH_ROOT);
  const names = arg('folders', process.env.SCRATCH_FOLDERS || '').split(',').map((n) => n.trim()).filter(Boolean);
  const projects = root ? discoverProjects([], [root], { names }) : discoverProjects([arg('workspace', path.join(__dirname, '..'))], [], { names });
  start({ projects, port: Number(arg('port', process.env.PORT || 4800)) }).then((s) =>
    console.log(`Scratch Board  http://localhost:${s.address().port}\n${projects.map((p) => '  ' + p.name + '  ' + p.root + '  [' + p.folders.join(', ') + ']').join('\n')}`));
}
