'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start, discoverProjects } = require('./server');

// proj/.scratch/audit    map, spec, decision ticket 01 (upstream's folder)
// proj/.signoff/audit    build ticket 02 blocked by 01, with a design (this package's folder)
function fixture() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'board-'));
  const w = (rel, text) => { const f = path.join(ws, 'proj', rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  w('README.md', 'private project readme\n');
  w('.scratch/audit/map.md', '# Map\n\n## Destination\n\nExport the audit trail.\n');
  w('.scratch/audit/spec.md', '# Spec\n\nExport it.\n');
  w('.scratch/audit/issues/01-store.md', '# 01 Which store?\n\nType: grilling (HITL)\nStatus: resolved\n\n## Answer\nPostgres.\n');
  w('.signoff/audit/issues/02-export.md', '# 02: Export endpoint\n\n**What to build:** x\n\n**Blocked by:** 01\n\n**Status:** needs-design\n\n- [ ] returns CSV\n');
  w('.signoff/audit/design/02-export.md', '# Design\n\nStream rows.\n');
  w('.signoff/other/issues/01-solo.md', '# 01: Solo\n\n**Blocked by:** None\n\n**Status:** needs-design\n\n- [ ] a\n');
  return ws;
}

async function boot() {
  const ws = fixture();
  const projects = discoverProjects([ws]);
  const server = await start({ projects, port: 0 });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (p) => (await fetch(base + p)).json();
  const post = (id, status) => fetch(base + '/api/status', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Scratch-Board': '1' }, body: JSON.stringify({ id, status }) });
  return { ws, projects, server, get, post, base };
}

test('both folders form one project, and a feature in both folders is one effort', async () => {
  const { projects, server, get } = await boot();
  try {
    assert.equal(projects.length, 1);
    assert.deepEqual(projects[0].folders, ['.scratch', '.signoff']);
    const board = await get('/api/board');
    assert.deepEqual(board.efforts.map((e) => e.slug).sort(), ['audit', 'other']);
    const audit = board.efforts.find((e) => e.slug === 'audit');
    assert.deepEqual(audit.tickets.map((t) => t.id).sort(), ['.scratch/audit/issues/01-store.md', '.signoff/audit/issues/02-export.md']);
    assert.match(audit.destination, /Export the audit trail/);
  } finally { server.close(); }
});

test('a build ticket in .signoff is blocked by, and unblocked by, a decision ticket in .scratch', async () => {
  const { server, get } = await boot();
  try {
    const t = (await get('/api/board')).efforts.find((e) => e.slug === 'audit').tickets.find((x) => x.num === 2);
    assert.deepEqual(t.blockedBy, ['.scratch/audit/issues/01-store.md']);
    assert.equal(t.blocked, false, 'the decision ticket is resolved');
    assert.equal(t.kind, 'build');
    assert.equal(t.status, 'needs-design');
  } finally { server.close(); }
});

test('documents come from whichever folder has them: design from .signoff, spec and map from .scratch', async () => {
  const { server, get } = await boot();
  try {
    const t = (await get('/api/board')).efforts.find((e) => e.slug === 'audit').tickets.find((x) => x.num === 2);
    const doc = Object.fromEntries(t.docs.map((d) => [d.key, d]));
    assert.equal(doc.design.id, '.signoff/audit/design/02-export.md');
    assert.equal(doc.design.exists, true);
    assert.equal(doc.spec.id, '.scratch/audit/spec.md');
    assert.equal(doc.map.id, '.scratch/audit/map.md');
    assert.equal(doc.plan.exists, false);
    const body = await get('/api/ticket?id=' + encodeURIComponent(doc.spec.id));
    assert.match(body.body, /Export it/);
  } finally { server.close(); }
});

test('files outside the work folders cannot be read, even inside the same project folder', async () => {
  const { server, base } = await boot();
  try {
    for (const id of ['README.md', '../README.md', '.signoff/../README.md', '.signoff/audit/../../README.md', '/etc/passwd', '.scratch']) {
      const res = await fetch(`${base}/api/ticket?id=${encodeURIComponent(id)}`);
      assert.equal(res.status, 404, id);
    }
  } finally { server.close(); }
});

test('the gated pipeline works on a ticket in .signoff, and writes only that ticket', async () => {
  const { ws, server, get, post } = await boot();
  const id = '.signoff/audit/issues/02-export.md';
  const file = path.join(ws, 'proj', id);
  try {
    assert.equal((await post(id, 'progress')).status, 409, 'cannot skip the gates');
    assert.equal((await post(id, 'needs-plan')).status, 200, 'approving the design by dragging');
    assert.match(fs.readFileSync(file, 'utf8'), /Status:\*{0,2} design-approved/);
    assert.equal((await post(id, 'ready')).status, 409, 'no plan written yet');
    fs.mkdirSync(path.join(ws, 'proj/.signoff/audit/plan'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'proj/.signoff/audit/plan/02-export.md'), '# Plan\n\n1. Do it.\n');
    assert.equal((await post(id, 'ready')).status, 200);
    assert.equal((await post(id, 'progress')).status, 200);
    const t = (await get('/api/board')).efforts.find((e) => e.slug === 'audit').tickets.find((x) => x.num === 2);
    assert.equal(t.status, 'progress');
    assert.equal(fs.readFileSync(path.join(ws, 'proj/.scratch/audit/issues/01-store.md'), 'utf8').includes('design-approved'), false);
  } finally { server.close(); }
});

test('a design file is not a ticket and cannot be moved', async () => {
  const { server, post } = await boot();
  try {
    assert.equal((await post('.signoff/audit/design/02-export.md', 'done')).status, 400);
    assert.equal((await post('.scratch/audit/spec.md', 'done')).status, 400);
    assert.equal((await post('README.md', 'done')).status, 404, 'a file outside the work folders is not even found');
  } finally { server.close(); }
});

test('decision tickets in .scratch still move as before', async () => {
  const { ws, server, post } = await boot();
  try {
    const id = '.scratch/audit/issues/01-store.md';
    assert.equal((await post(id, 'parked')).status, 200);
    assert.match(fs.readFileSync(path.join(ws, 'proj', id), 'utf8'), /Status: parked/);
  } finally { server.close(); }
});
