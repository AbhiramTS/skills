#!/usr/bin/env node
'use strict';
// Gate engine for build tickets: design approval, then plan approval, then implementation.
// Zero dependencies. Shared by the signoff-design, signoff-plan, signoff-implement and signoff-implement-spec
// skills and by the Scratch Board extension (which ships an identical copy: keep them in sync
// with scripts/check-gate-sync.sh).
//
// Ticket header fields (first HEAD_LINES lines of .scratch/<feature>/issues/NN-slug.md):
//   Status: needs-design | design-review | design-approved | plan-review | plan-approved
//           | claimed | parked | resolved
//   Design / Plan: optional path overrides, relative to the feature folder
//   Design-hash / Design-approved / Plan-hash / Plan-approved: written only by `approve`
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HEAD_LINES = 40;
const STAGES = ['needs-design', 'design-review', 'design-approved', 'plan-review', 'plan-approved'];
const FIELDS = ['Status', 'Design', 'Design-hash', 'Design-approved', 'Plan', 'Plan-hash', 'Plan-approved'];
const FIELD_RE = new RegExp(`^\\*{0,2}(${FIELDS.join('|')})\\*{0,2}:\\*{0,2}\\s*(.*)$`, 'i');
const TYPE_RE = /^\*{0,2}Type\*{0,2}:\*{0,2}\s*\S/i;
const DONE_RE = /^(resolved|closed|completed|complete|answered|done|wontfix)/;
const PARK_RE = /^(parked|deferred|on hold)/;
const PROG_RE = /^(claimed|in[ -]?progress|partial|started|wip)/;
const CLEAR = {
  'needs-design': ['Design-hash', 'Design-approved', 'Plan-hash', 'Plan-approved'],
  'design-review': ['Design-hash', 'Design-approved', 'Plan-hash', 'Plan-approved'],
  'design-approved': ['Plan-hash', 'Plan-approved'],
  'plan-review': ['Plan-hash', 'Plan-approved'],
  'plan-approved': [],
};

class GateError extends Error {}
const fail = (msg) => { throw new GateError(msg); };

// ---------- hashing ----------
const normalize = (text) => text.replace(/\r\n/g, '\n').replace(/\s+$/, '');
const hashText = (text) => crypto.createHash('sha256').update(normalize(text)).digest('hex').slice(0, 16);
const hashFile = (file) => (fs.existsSync(file) ? hashText(fs.readFileSync(file, 'utf8')) : null);

// ---------- header read / write ----------
const eolOf = (content) => (content.includes('\r\n') ? '\r\n' : '\n');
const splitLines = (content) => content.split(/\r?\n/);
const canon = (name) => FIELDS.find((f) => f.toLowerCase() === name.toLowerCase());

function readHeader(lines) {
  const f = {};
  const idx = {};
  lines.slice(0, HEAD_LINES).forEach((l, i) => {
    const m = l.match(FIELD_RE);
    if (!m) return;
    const k = canon(m[1]);
    if (!(k in f)) { f[k] = m[2].trim(); idx[k] = i; }
  });
  return { f, idx };
}

function setField(lines, name, value) {
  const { idx } = readHeader(lines);
  if (value == null) {
    if (name in idx) lines.splice(idx[name], 1);
    return;
  }
  const bold = 'Status' in idx && /^\*\*/.test(lines[idx.Status]);
  const text = bold ? `**${name}:** ${value}` : `${name}: ${value}`;
  if (name in idx) { lines[idx[name]] = text; return; }
  const order = FIELDS.indexOf(name);
  let at = -1;
  for (const k of Object.keys(idx)) if (FIELDS.indexOf(k) < order && idx[k] > at) at = idx[k];
  if (at < 0) at = Math.max(lines.findIndex((l) => /^#\s/.test(l)), -1);
  lines.splice(at + 1, 0, text);
}

function edit(file, fn) {
  const content = fs.readFileSync(file, 'utf8');
  const lines = splitLines(content);
  fn(lines);
  fs.writeFileSync(file, lines.join(eolOf(content)), 'utf8');
}

// ---------- plan front matter ----------
const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---/;
function fmGet(content, key) {
  const m = content.match(FM_RE);
  if (!m) return null;
  const r = m[1].match(new RegExp(`^${key}:\\s*(.*)$`, 'im'));
  return r ? r[1].trim() : null;
}
function fmSet(content, key, value) {
  const e = eolOf(content);
  const m = content.match(FM_RE);
  if (!m) return `---${e}${key}: ${value}${e}---${e}${e}${content}`;
  const body = m[1];
  const has = new RegExp(`^${key}:.*$`, 'im').test(body);
  const next = has ? body.replace(new RegExp(`^${key}:.*$`, 'im'), `${key}: ${value}`) : `${body}${e}${key}: ${value}`;
  return content.replace(FM_RE, `---${e}${next}${e}---`);
}

// ---------- paths ----------
function ticketInfo(ticketFile) {
  const abs = path.resolve(ticketFile);
  if (!fs.existsSync(abs)) fail(`Ticket not found: ${ticketFile}`);
  return { abs, base: path.basename(abs), issuesDir: path.basename(path.dirname(abs)), featureDir: path.dirname(path.dirname(abs)) };
}
function docPath(info, kind, override) {
  const full = path.resolve(info.featureDir, override || `${kind}/${info.base}`);
  if (!full.startsWith(info.featureDir + path.sep) || !full.endsWith('.md')) fail(`${kind} path must be a .md file inside the feature folder`);
  return full;
}

// ---------- evaluation ----------
function evaluate(ticketFile) {
  const info = ticketInfo(ticketFile);
  const lines = splitLines(fs.readFileSync(info.abs, 'utf8'));
  const { f } = readHeader(lines);
  const hasType = lines.slice(0, HEAD_LINES).some((l) => TYPE_RE.test(l));
  const kind = hasType && info.issuesDir !== 'issues-impl' ? 'decision' : 'build';
  const raw = (f.Status || '').trim();
  const lower = raw.toLowerCase();
  const designFile = docPath(info, 'design', f.Design);
  const planFile = docPath(info, 'plan', f.Plan);
  const designNow = hashFile(designFile);
  const planNow = hashFile(planFile);
  const planLink = planNow ? fmGet(fs.readFileSync(planFile, 'utf8'), 'design-hash') : null;

  const designOk = !!f['Design-hash'] && designNow === f['Design-hash'];
  const planFileOk = !!f['Plan-hash'] && planNow === f['Plan-hash'];
  const planLinked = !!planLink && planLink === f['Design-hash'];
  const potential = designOk ? (planFileOk && planLinked ? 4 : 3) : designNow ? 1 : 0;

  const done = DONE_RE.test(lower);
  const parked = PARK_RE.test(lower);
  const claimed = PROG_RE.test(lower);
  let declared = 0;
  if (claimed) declared = 4;
  else STAGES.forEach((s, i) => { if (lower.startsWith(s)) declared = i; });

  const stale = [];
  if (kind === 'build' && !done && !parked) {
    if (declared >= 2 && !designOk) {
      stale.push(!f['Design-hash'] ? 'no design approval recorded' : designNow ? 'design changed after approval' : 'approved design file is missing');
    }
    if (declared >= 4 && designOk) {
      if (!f['Plan-hash']) stale.push('no plan approval recorded');
      else if (!planFileOk) stale.push(planNow ? 'plan changed after approval' : 'approved plan file is missing');
      else if (!planLinked) stale.push('plan was written against a different design');
    }
  }
  const rank = done || parked ? potential : Math.min(declared, potential);
  const effective = kind === 'decision' ? null : done ? 'done' : parked ? 'parked' : claimed && !stale.length ? 'claimed' : STAGES[rank];
  const ev = {
    ticket: info.abs, kind, raw, effective, rank, stale,
    ok: kind === 'decision' || effective === 'plan-approved' || effective === 'claimed',
    design: { path: designFile, exists: !!designNow, hash: designNow, approvedHash: f['Design-hash'] || null, approval: f['Design-approved'] || null },
    plan: { path: planFile, exists: !!planNow, hash: planNow, approvedHash: f['Plan-hash'] || null, approval: f['Plan-approved'] || null, designHash: planLink },
  };
  ev.next = nextAction(ev);
  return ev;
}

function nextAction(ev) {
  if (ev.kind === 'decision') return 'Decision ticket: the design and plan gates do not apply.';
  const why = ev.stale.length ? ` (${ev.stale.join('; ')})` : '';
  switch (ev.effective) {
    case 'needs-design': return `The design is not approved${why}. Run /signoff-design on this ticket in a fresh session.`;
    case 'design-review': return `The design is waiting for your approval${why}.`;
    case 'design-approved': return 'The design is approved. Run /signoff-plan on this ticket in a fresh session.';
    case 'plan-review': return `The plan is waiting for your approval${why}.`;
    case 'plan-approved': return 'Design and plan are approved. Ready to implement.';
    case 'claimed': return 'In progress, approvals are current.';
    default: return `Ticket is ${ev.effective}.`;
  }
}

// ---------- transitions ----------
const need = (ev) => { if (ev.kind !== 'build') fail('Gates apply to build tickets only (this one has a Type: line, so it is a decision ticket).'); return ev; };
const cleanQuote = (s) => String(s || '').replace(/\s+/g, ' ').replace(/"/g, "'").trim().slice(0, 120);

function moveTo(ticketFile, stage) {
  need(evaluate(ticketFile));
  if (!(stage in CLEAR)) fail(`Unknown stage: ${stage}`);
  edit(ticketFile, (lines) => {
    CLEAR[stage].forEach((k) => setField(lines, k, null));
    setField(lines, 'Status', stage);
  });
  return evaluate(ticketFile);
}

function setStatus(ticketFile, word) {
  need(evaluate(ticketFile));
  edit(ticketFile, (lines) => setField(lines, 'Status', word));
  return evaluate(ticketFile);
}

function requestReview(ticketFile, which) {
  const ev = need(evaluate(ticketFile));
  if (which === 'design') {
    if (!ev.design.exists) fail(`No design document yet. Expected ${ev.design.path}`);
    return moveTo(ticketFile, 'design-review');
  }
  if (which === 'plan') {
    if (ev.rank < 2) fail('The design must be approved before a plan can go to review.');
    if (!ev.plan.exists) fail(`No plan document yet. Expected ${ev.plan.path}`);
    const next = fmSet(fs.readFileSync(ev.plan.path, 'utf8'), 'design-hash', ev.design.approvedHash);
    fs.writeFileSync(ev.plan.path, next, 'utf8');
    return moveTo(ticketFile, 'plan-review');
  }
  return fail('Which document? Use design or plan.');
}

function approve(ticketFile, which, { by, confirmation } = {}) {
  if (!by || !String(by).trim()) fail('approve needs --by <name of the human approving>.');
  if (cleanQuote(confirmation).length < 2) fail('approve needs --confirmation "<the human\'s own words approving this>". Never approve without an explicit confirmation from the human.');
  const ev = need(evaluate(ticketFile));
  const stamp = `${String(by).trim()} ${new Date().toISOString()} "${cleanQuote(confirmation)}"`;
  if (which === 'design') {
    if (!ev.design.exists) fail(`No design document to approve. Expected ${ev.design.path}`);
    if (ev.rank >= 2) fail('The design is already approved. Use `move needs-design` or `request-review design` to reopen it.');
    edit(ticketFile, (lines) => {
      setField(lines, 'Design-hash', ev.design.hash);
      setField(lines, 'Design-approved', stamp);
      setField(lines, 'Plan-hash', null);
      setField(lines, 'Plan-approved', null);
      setField(lines, 'Status', 'design-approved');
    });
    return evaluate(ticketFile);
  }
  if (which === 'plan') {
    if (ev.rank < 2) fail('Approve the design first.');
    if (ev.rank >= 4) fail('The plan is already approved.');
    if (!ev.plan.exists) fail(`No plan document to approve. Expected ${ev.plan.path}`);
    if (ev.plan.designHash !== ev.design.approvedHash) fail('The plan was not written against the approved design. Run `request-review plan` to stamp it, then re-check the plan against the design.');
    edit(ticketFile, (lines) => {
      setField(lines, 'Plan-hash', ev.plan.hash);
      setField(lines, 'Plan-approved', stamp);
      setField(lines, 'Status', 'plan-approved');
    });
    return evaluate(ticketFile);
  }
  return fail('Which document? Use design or plan.');
}

function claim(ticketFile) {
  const ev = need(evaluate(ticketFile));
  if (ev.effective !== 'plan-approved') fail(ev.next);
  return setStatus(ticketFile, 'claimed');
}
const resolve = (ticketFile) => setStatus(ticketFile, 'resolved');

module.exports = { GateError, STAGES, FIELDS, FIELD_RE, HEAD_LINES, hashText, hashFile, evaluate, nextAction, moveTo, setStatus, requestReview, approve, claim, resolve };

// ---------- CLI ----------
if (require.main === module) {
  const argv = process.argv.slice(2);
  const opt = (name) => { const i = argv.indexOf(`--${name}`); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
  const by = opt('by');
  const confirmation = opt('confirmation');
  const [cmd, a, b] = argv;
  const out = (o) => console.log(JSON.stringify(o, null, 2));
  const usage = () => { console.error('Usage: gate.js status|check|claim|resolve <ticket> | request-review|approve <design|plan> <ticket> [--by N --confirmation "..."] | move <stage> <ticket> | hash <file>'); process.exit(2); };
  try {
    if (cmd === 'status' && a) out(evaluate(a));
    else if (cmd === 'check' && a) {
      const ev = evaluate(a);
      out({ ok: ev.ok, effective: ev.effective, stale: ev.stale, next: ev.next });
      process.exit(ev.ok ? 0 : 1);
    } else if (cmd === 'request-review' && a && b) out(requestReview(b, a));
    else if (cmd === 'approve' && a && b) out(approve(b, a, { by, confirmation }));
    else if (cmd === 'move' && a && b) out(moveTo(b, a));
    else if (cmd === 'claim' && a) out(claim(a));
    else if (cmd === 'resolve' && a) out(resolve(a));
    else if (cmd === 'hash' && a) console.log(hashFile(path.resolve(a)) || '');
    else usage();
  } catch (e) {
    if (!(e instanceof GateError)) throw e;
    console.error(e.message);
    process.exit(1);
  }
}
