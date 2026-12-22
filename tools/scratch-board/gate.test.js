'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const gate = require('./gate');

const TICKET = (status = '**Status:** ready-for-agent') => `# 03: Export audit trail\n\n**What to build:** an export button.\n\n**Blocked by:** None (can start immediately)\n\n${status}\n\n- [ ] Criterion 1\n- [ ] Criterion 2\n`;
const BY = { by: 'Abhiram', confirmation: 'yes, approve it' };

function fixture({ ticket = TICKET(), name = '03-export.md', dir = 'issues', eol = '\n' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  const feature = path.join(root, 'audit');
  fs.mkdirSync(path.join(feature, dir), { recursive: true });
  fs.mkdirSync(path.join(feature, 'design'), { recursive: true });
  fs.mkdirSync(path.join(feature, 'plan'), { recursive: true });
  const file = path.join(feature, dir, name);
  fs.writeFileSync(file, ticket.replace(/\n/g, eol));
  return { file, design: path.join(feature, 'design', name), plan: path.join(feature, 'plan', name), read: () => fs.readFileSync(file, 'utf8') };
}
const writeDesign = (fx, text = '# Design\n\nUse a streaming export.\n') => fs.writeFileSync(fx.design, text);
const writePlan = (fx, text = '# Plan\n\n1. Add endpoint.\n') => fs.writeFileSync(fx.plan, text);

function toPlanApproved(fx) {
  writeDesign(fx);
  gate.requestReview(fx.file, 'design');
  gate.approve(fx.file, 'design', BY);
  writePlan(fx);
  gate.requestReview(fx.file, 'plan');
  return gate.approve(fx.file, 'plan', BY);
}

test('a fresh build ticket with a legacy ready-for-agent label still needs a design', () => {
  const fx = fixture();
  const ev = gate.evaluate(fx.file);
  assert.equal(ev.kind, 'build');
  assert.equal(ev.effective, 'needs-design');
  assert.equal(ev.ok, false);
});

test('happy path walks every stage and ends claimable', () => {
  const fx = fixture();
  writeDesign(fx);
  assert.equal(gate.requestReview(fx.file, 'design').effective, 'design-review');
  assert.equal(gate.approve(fx.file, 'design', BY).effective, 'design-approved');
  writePlan(fx);
  assert.equal(gate.requestReview(fx.file, 'plan').effective, 'plan-review');
  const ev = gate.approve(fx.file, 'plan', BY);
  assert.equal(ev.effective, 'plan-approved');
  assert.equal(ev.ok, true);
  assert.equal(gate.claim(fx.file).effective, 'claimed');
  assert.equal(gate.evaluate(fx.file).ok, true);
  assert.equal(gate.resolve(fx.file).effective, 'done');
});

test('approve refuses without a human confirmation', () => {
  const fx = fixture();
  writeDesign(fx);
  gate.requestReview(fx.file, 'design');
  assert.throws(() => gate.approve(fx.file, 'design', { by: 'Abhiram' }), /confirmation/);
  assert.throws(() => gate.approve(fx.file, 'design', { confirmation: 'yes' }), /--by/);
  assert.equal(gate.evaluate(fx.file).effective, 'design-review');
});

test('approval records who, when and the confirming words', () => {
  const fx = fixture();
  writeDesign(fx);
  gate.requestReview(fx.file, 'design');
  gate.approve(fx.file, 'design', { by: 'Abhiram', confirmation: 'yes "approve"' });
  assert.match(fx.read(), /Design-approved:\*{0,2} Abhiram \d{4}-\d\d-\d\dT.*"yes 'approve'"/);
});

test('cannot request review or approve a document that does not exist', () => {
  const fx = fixture();
  assert.throws(() => gate.requestReview(fx.file, 'design'), /No design document/);
  assert.throws(() => gate.approve(fx.file, 'design', BY), /No design document/);
});

test('plan cannot be reviewed or approved before the design is approved', () => {
  const fx = fixture();
  writeDesign(fx);
  writePlan(fx);
  assert.throws(() => gate.requestReview(fx.file, 'plan'), /design must be approved/);
  assert.throws(() => gate.approve(fx.file, 'plan', BY), /design first/i);
});

test('editing the approved design drops the ticket to design-review and flags it', () => {
  const fx = fixture();
  toPlanApproved(fx);
  fs.appendFileSync(fx.design, '\nA late change.\n');
  const ev = gate.evaluate(fx.file);
  assert.equal(ev.effective, 'design-review');
  assert.equal(ev.ok, false);
  assert.deepEqual(ev.stale, ['design changed after approval']);
  assert.throws(() => gate.claim(fx.file), /design/i);
});

test('editing the approved plan drops the ticket to plan-review only', () => {
  const fx = fixture();
  toPlanApproved(fx);
  fs.appendFileSync(fx.plan, '\n2. Extra step.\n');
  const ev = gate.evaluate(fx.file);
  assert.equal(ev.effective, 'plan-review');
  assert.deepEqual(ev.stale, ['plan changed after approval']);
});

test('line-ending or trailing-whitespace churn is not a change', () => {
  const fx = fixture();
  toPlanApproved(fx);
  fs.writeFileSync(fx.design, fs.readFileSync(fx.design, 'utf8').replace(/\n/g, '\r\n') + '\r\n\r\n');
  assert.equal(gate.evaluate(fx.file).effective, 'plan-approved');
});

test('re-approving a changed design invalidates the old plan approval', () => {
  const fx = fixture();
  toPlanApproved(fx);
  fs.appendFileSync(fx.design, '\nChanged.\n');
  gate.requestReview(fx.file, 'design');
  const ev = gate.approve(fx.file, 'design', BY);
  assert.equal(ev.effective, 'design-approved');
  assert.equal(ev.plan.approvedHash, null);
  assert.equal(ev.plan.designHash === ev.design.approvedHash, false);
  assert.throws(() => gate.approve(fx.file, 'plan', BY), /not written against the approved design/);
  gate.requestReview(fx.file, 'plan');
  assert.equal(gate.approve(fx.file, 'plan', BY).effective, 'plan-approved');
});

test('editing an approved document sends a claimed ticket back to that review stage', () => {
  const fx = fixture();
  toPlanApproved(fx);
  gate.claim(fx.file);
  fs.appendFileSync(fx.plan, '\nOops.\n');
  let ev = gate.evaluate(fx.file);
  assert.equal(ev.effective, 'plan-review');
  assert.equal(ev.ok, false);
  assert.throws(() => gate.claim(fx.file), /waiting for your approval/);
  gate.approve(fx.file, 'plan', BY);
  fs.appendFileSync(fx.design, '\nRethink.\n');
  ev = gate.evaluate(fx.file);
  assert.equal(ev.effective, 'design-review');
});

test('request-review plan stamps the approved design hash into the plan front matter', () => {
  const fx = fixture();
  writeDesign(fx);
  gate.requestReview(fx.file, 'design');
  const d = gate.approve(fx.file, 'design', BY);
  writePlan(fx, '---\nticket: 03\n---\n\n# Plan\n');
  gate.requestReview(fx.file, 'plan');
  assert.match(fs.readFileSync(fx.plan, 'utf8'), new RegExp(`design-hash: ${d.design.approvedHash}`));
  assert.match(fs.readFileSync(fx.plan, 'utf8'), /ticket: 03/);
});

test('move rewinds a stage and clears the approvals above it', () => {
  const fx = fixture();
  toPlanApproved(fx);
  assert.equal(gate.moveTo(fx.file, 'plan-review').effective, 'plan-review');
  assert.equal(gate.evaluate(fx.file).plan.approvedHash, null);
  assert.equal(gate.moveTo(fx.file, 'needs-design').effective, 'needs-design');
  assert.equal(gate.evaluate(fx.file).design.approvedHash, null);
});

test('decision tickets (Type: line) are exempt, and gate commands refuse them', () => {
  const fx = fixture({ ticket: '# 01 Which store?\n\nType: grilling (HITL)\nStatus: claimed\n\n## Question\nx\n' });
  const ev = gate.evaluate(fx.file);
  assert.equal(ev.kind, 'decision');
  assert.equal(ev.ok, true);
  assert.throws(() => gate.requestReview(fx.file, 'design'), /decision ticket/);
});

test('tickets in issues-impl are build tickets even with a Type: line', () => {
  const fx = fixture({ dir: 'issues-impl', ticket: '# 02 Add it\n\nType: task\nStatus: ready-for-agent\n' });
  assert.equal(gate.evaluate(fx.file).kind, 'build');
});

test('status line styles and CRLF line endings are preserved on write', () => {
  const plain = fixture({ ticket: '# 03 x\n\nStatus: ready-for-agent\n\nBody\n', eol: '\r\n' });
  writeDesign(plain);
  gate.requestReview(plain.file, 'design');
  gate.approve(plain.file, 'design', BY);
  const text = plain.read();
  assert.match(text, /^Status: design-approved\r$/m);
  assert.match(text, /^Design-hash: [0-9a-f]{16}\r$/m);
  assert.equal(text.includes('\r\n'), true);
  assert.equal(/[^\r]\n/.test(text), false);

  const bold = fixture();
  writeDesign(bold);
  gate.requestReview(bold.file, 'design');
  gate.approve(bold.file, 'design', BY);
  assert.match(bold.read(), /^\*\*Status:\*\* design-approved$/m);
  assert.match(bold.read(), /^\*\*Design-hash:\*\* [0-9a-f]{16}$/m);
});

test('Design and Design-hash fields are not confused for each other', () => {
  const fx = fixture({ ticket: '# 03 x\n\nStatus: needs-design\nDesign: design/custom.md\n' });
  fs.writeFileSync(path.join(path.dirname(fx.design), 'custom.md'), '# Custom\n');
  gate.requestReview(fx.file, 'design');
  const ev = gate.approve(fx.file, 'design', BY);
  assert.equal(ev.design.path.endsWith(path.join('design', 'custom.md')), true);
  assert.equal(ev.effective, 'design-approved');
});

test('a Design override cannot escape the feature folder', () => {
  const fx = fixture({ ticket: '# 03 x\n\nStatus: needs-design\nDesign: ../../etc/passwd\n' });
  assert.throws(() => gate.evaluate(fx.file), /inside the feature folder/);
});
