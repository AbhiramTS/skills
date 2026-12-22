'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { discoverProjects } = require('./server');

function tree(dirs) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'disc-'));
  for (const d of dirs) fs.mkdirSync(path.join(base, d), { recursive: true });
  return base;
}
const rel = (ws, ps) => ps.map((p) => path.relative(ws, p.root).split(path.sep).join('/')).sort();

test('finds both .scratch and .signoff, directly, nested, and nested several levels deep', () => {
  const ws = tree(['.scratch', 'PKM/.signoff', 'docs/billing/.signoff', 'docs/audit/.scratch', 'a/b/c/.signoff', 'x/y/z/w/.scratch']);
  const ps = discoverProjects([ws]);
  assert.deepEqual(rel(ws, ps), ['', 'PKM', 'a/b/c', 'docs/audit', 'docs/billing', 'x/y/z/w']);
  assert.equal(ps[0].root, ws, 'the workspace folder itself comes first');
});

test('.scratch and .signoff next to each other are one project with both folders', () => {
  const ws = tree(['docs/pkm/.scratch', 'docs/pkm/.signoff']);
  const ps = discoverProjects([ws]);
  assert.equal(ps.length, 1);
  assert.equal(ps[0].name, 'pkm');
  assert.deepEqual(ps[0].folders, ['.scratch', '.signoff']);
});

test('a project with only the new folder is still found', () => {
  const ws = tree(['svc/.signoff']);
  const ps = discoverProjects([ws]);
  assert.equal(ps.length, 1);
  assert.deepEqual(ps[0].folders, ['.signoff']);
});

test('skips node_modules, hidden folders, build output and does not search inside a work folder', () => {
  const ws = tree(['node_modules/pkg/.scratch', '.git/x/.signoff', '.hidden/.scratch', 'dist/a/.signoff', '.scratch/inner/.signoff', 'app/.signoff']);
  assert.deepEqual(rel(ws, discoverProjects([ws])), ['', 'app']);
});

test('respects maxDepth', () => {
  const ws = tree(['a/b/c/d/.signoff']);
  assert.equal(discoverProjects([ws], [], { maxDepth: 3 }).length, 0);
  assert.equal(discoverProjects([ws], [], { maxDepth: 4 }).length, 1);
});

test('two projects with the same folder name are told apart by path', () => {
  const ws = tree(['docs/pkm/.signoff', 'archive/docs/pkm/.scratch']);
  const base = path.basename(ws);
  assert.deepEqual(discoverProjects([ws]).map((p) => p.name).sort(), [`${base}/archive/docs/pkm`, `${base}/docs/pkm`]);
});

test('the folder names are configurable, and only those names are tracked', () => {
  const ws = tree(['one/.work', 'two/.scratch']);
  assert.deepEqual(rel(ws, discoverProjects([ws], [], { names: ['.work'] })), ['one']);
  assert.deepEqual(rel(ws, discoverProjects([ws], [], { names: ['.work', '.scratch'] })), ['one', 'two']);
});

test('unsafe folder names are ignored', () => {
  const ws = tree(['a/.scratch']);
  assert.deepEqual(rel(ws, discoverProjects([ws], [], { names: ['../a', 'a/.scratch', '..'] })), []);
});

test('extra roots may have any folder name, and are not duplicated when also found by the scan', () => {
  const ws = tree(['docs/pkm/.signoff', 'misc/tickets']);
  const ps = discoverProjects([ws], [path.join(ws, 'docs/pkm/.signoff'), path.join(ws, 'misc/tickets')]);
  assert.deepEqual(rel(ws, ps), ['docs/pkm', 'misc']);
  assert.deepEqual(ps.find((p) => p.name === 'misc').folders, ['tickets']);
  assert.deepEqual(ps.find((p) => p.name === 'pkm').folders, ['.signoff']);
});

test('symlinked folders are not followed (no loops)', () => {
  const ws = tree(['real/.signoff']);
  fs.symlinkSync(ws, path.join(ws, 'loop'), 'dir');
  assert.equal(discoverProjects([ws]).length, 1);
});

test('unreadable or missing workspace folders do not throw', () => {
  assert.deepEqual(discoverProjects(['/definitely/not/here']), []);
});
