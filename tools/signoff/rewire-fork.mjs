#!/usr/bin/env node
// Makes a fork of mattpocock/skills use the signoff skills instead of the three originals they replace.
//   deletes   to-tickets, implement, implement-spec (and their docs pages)
//   rewrites  every live reference to them in the other skills, docs, READMEs, glossary and plugin manifest
//   patches   ask-matt's flow so it describes the design and plan gates
//   installs  docs pages for the signoff skills
// It is idempotent: run it again after merging upstream and it re-applies itself. History files (CHANGELOG,
// .changeset, .agents, .out-of-scope, .github) are left alone on purpose.
// Usage: node tools/signoff/rewire-fork.mjs [fork-dir] [--dry-run] [--work-folder]
//   --work-folder  also point the other skills at the .signoff folder instead of .scratch
import { readdirSync, readFileSync, writeFileSync, existsSync, rmSync, mkdirSync, copyFileSync, statSync } from 'node:fs';
import { join, resolve, dirname, relative, sep, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const inFork = here.endsWith(join('tools', 'signoff'));          // true when run from tools/signoff/ inside a fork
const assets = here;                                              // prefix.txt and folder.txt sit beside this script in both layouts
const docsSrc = existsSync(join(here, 'docs')) ? join(here, 'docs') : join(here, '..', 'docs');
const flagsFile = join(here, 'rewire.flags');

const args = process.argv.slice(2);
const has = (n) => { const i = args.indexOf(`--${n}`); if (i < 0) return false; args.splice(i, 1); return true; };
const dry = has('dry-run');
const explicitUnify = has('work-folder');
const fork = resolve(args[0] || '.');
const stored = inFork && existsSync(flagsFile) ? readFileSync(flagsFile, 'utf8') : '';
const unify = explicitUnify || stored.includes('--work-folder');

const prefix = readFileSync(join(assets, 'prefix.txt'), 'utf8').trim();
const folder = existsSync(join(assets, 'folder.txt')) ? readFileSync(join(assets, 'folder.txt'), 'utf8').trim() : '.signoff';
const ORIGINALS = ['implement-spec', 'implement', 'to-tickets'];        // longest first
const alt = ORIGINALS.join('|');
const SIGNOFF_EXTRA = ['design', 'plan', 'flow'];

const log = [];
const say = (m) => log.push(m);
const write = (f, text) => { if (!dry) writeFileSync(f, text); };
const remove = (p) => { if (!dry) rmSync(p, { recursive: true, force: true }); };
const posix = (p) => p.split(sep).join('/');

if (!existsSync(join(fork, 'skills'))) { console.error(`Not a mattpocock/skills clone: ${fork}/skills does not exist.`); process.exit(1); }

// ---------- find skills ----------
const skillDirs = new Map();
(function find(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name === 'node_modules') continue;
    const p = join(dir, e.name);
    if (existsSync(join(p, 'SKILL.md'))) skillDirs.set(e.name, p); else find(p);
  }
})(join(fork, 'skills'));

const missing = ORIGINALS.map((n) => prefix + n).filter((n) => !skillDirs.has(n));
if (missing.length) { console.error(`These skills are not in the fork yet: ${missing.join(', ')}. Run scripts/add-to-fork.sh first.`); process.exit(1); }
const frontDescription = (name) => {
  const fm = (readFileSync(join(skillDirs.get(name), 'SKILL.md'), 'utf8').match(/^---\n([\s\S]*?)\n---/) || [])[1] || '';
  return ((fm.match(/^description:\s*(.*)$/m) || [])[1] || '').trim().replace(/^"([\s\S]*)"$/, '$1').replace(/\\"/g, '"');
};

// ---------- 1. delete the originals ----------
for (const n of ORIGINALS) {
  if (skillDirs.has(n)) { say(`delete skill  ${posix(relative(fork, skillDirs.get(n)))}`); remove(skillDirs.get(n)); skillDirs.delete(n); }
}
const docsRoot = join(fork, 'docs');
if (existsSync(docsRoot)) {
  for (const b of readdirSync(docsRoot, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const n of ORIGINALS) {
      const page = join(docsRoot, b.name, `${n}.md`);
      if (existsSync(page)) { say(`delete page   ${posix(relative(fork, page))}`); remove(page); }
    }
  }
}

// ---------- 2. install docs pages for the signoff skills ----------
const docsDest = join(docsRoot, 'engineering');
if (existsSync(docsSrc)) {
  if (!dry) mkdirSync(docsDest, { recursive: true });
  for (const f of readdirSync(docsSrc).filter((x) => x.startsWith(prefix) && x.endsWith('.md'))) {
    if (!dry) copyFileSync(join(docsSrc, f), join(docsDest, f));
    say(`install page  docs/engineering/${f}`);
  }
}

// ---------- 3. rewrite references ----------
const docPage = (n) => join(docsDest, `${prefix}${n}.md`);
function rewrite(text, file) {
  const link = (target) => { const r = posix(relative(dirname(file), target)); return r.startsWith('.') ? r : `./${r}`; };
  let t = text;
  t = t.replace(new RegExp(`\\]\\(https://aihero\\.dev/skills-(${alt})\\)`, 'g'), (_, n) => `](${link(docPage(n))})`);
  t = t.replace(new RegExp(`\\[(${alt})\\]\\(((?:\\./)?(?:skills/[a-z-]+/)?)(${alt})/SKILL\\.md\\)`, 'g'), (m, a, pre, b) => (a === b ? `[${prefix}${a}](${pre}${prefix}${a}/SKILL.md)` : m));
  t = t.replace(new RegExp(`(\\.\\./)(${alt})(/SKILL\\.md)`, 'g'), `$1${prefix}$2$3`);
  t = t.replace(new RegExp(`skills/([a-z-]+)/(${alt})(?![\\w-])`, 'g'), `skills/$1/${prefix}$2`);
  t = t.replace(new RegExp(`\\[(${alt})\\](?=\\()`, 'g'), `[${prefix}$1]`);
  t = t.replace(new RegExp(`\`(${alt})\``, 'g'), `\`${prefix}$1\``);
  t = t.replace(new RegExp(`(?<![\\w/.\\-])/(${alt})(?![\\w\\-])`, 'g'), `/${prefix}$1`);
  t = t.replace(/(?<![\w/.\-])(implement-spec|to-tickets)(?![\w\-/])/g, `${prefix}$1`);
  t = t.replace(new RegExp('\\b([Aa])n ([`*/]*' + prefix + ')', 'g'), '$1 $2');      // "an `implement-spec`" became "a `signoff-implement-spec`"
  if (unify) t = t.replace(/(?<![\w])\.scratch(?![\w-])/g, folder);
  return t;
}

const SKIP_DIRS = new Set(['.git', 'node_modules', '.changeset', '.agents', '.out-of-scope', '.github', 'tools']);
const skipped = [];
const touched = [];
const descriptions = Object.fromEntries(ORIGINALS.map((n) => [n, frontDescription(prefix + n)]));

function listFix(text) {
  let t = text.replace(new RegExp(`^(- \\*\\*\\[${prefix}(${alt})\\]\\([^)]*\\)\\*\\*: ).*$`, 'gm'), (_, head, n) => head + descriptions[n]);
  if (!t.includes(`[${prefix}design]`)) {
    t = t.replace(new RegExp(`^- \\*\\*\\[${prefix}implement-spec\\]\\(([^)]*?)${prefix}implement-spec/SKILL\\.md\\)\\*\\*: .*$`, 'm'), (line, base) =>
      [line, ...SIGNOFF_EXTRA.filter((n) => skillDirs.has(prefix + n)).map((n) => `- **[${prefix}${n}](${base}${prefix}${n}/SKILL.md)**: ${frontDescription(prefix + n)}`)].join('\n'));
  }
  return t;
}

(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) { skipped.push(p); continue; }
      if (e.name.startsWith(prefix) && existsSync(join(p, 'SKILL.md'))) continue;      // our own skills
      walk(p);
    } else if (e.name.endsWith('.md')) {
      if (e.name === 'CHANGELOG.md') { skipped.push(p); continue; }
      if (e.name.startsWith(prefix) && posix(p).includes('/docs/')) continue;           // our own docs pages
      const before = readFileSync(p, 'utf8');
      let after = rewrite(before, p);
      if (/README\.md$/.test(e.name)) after = listFix(after);
      if (after !== before) { write(p, after); touched.push(posix(relative(fork, p))); }
    }
  }
})(fork);
touched.forEach((f) => say(`rewrite      ${f}`));

// ---------- 4. patch ask-matt's flow ----------
const patches = [];
if (skillDirs.has('ask-matt')) {
  const f = join(skillDirs.get('ask-matt'), 'SKILL.md');
  const text = readFileSync(f, 'utf8');
  if (text.includes(`/${prefix}design`)) patches.push('ask-matt flow: already patched');
  else if (text.includes('Then work the tickets one of two ways:')) {
    let next = text.replace('Then work the tickets one of two ways:', `Every build ticket then passes two **gates**, each in a **fresh session**: **\`/${prefix}design\`** interviews you and writes the design and algorithm doc, and **\`/${prefix}plan\`** writes \`plan.md\` from the approved design. You approve each one explicitly, and editing an approved document sends the ticket back to review. Only then can the tickets be worked, one of two ways:`);
    const where = 'one file per ticket under `.scratch/<feature>/issues/`';
    if (next.includes(where)) { next = next.replace(where, `one file per ticket under \`${folder}/<feature>/issues/\``); patches.push(`ask-matt flow: build tickets point at ${folder}`); }
    write(f, next);
    patches.push('ask-matt flow: gates added');
  } else patches.push('WARNING ask-matt flow: anchor text not found (upstream reworded it). Add the design and plan gates to its flow by hand.');
}

// ---------- 5. plugin manifest ----------
const manifest = join(fork, '.claude-plugin', 'plugin.json');
if (existsSync(manifest)) {
  const m = JSON.parse(readFileSync(manifest, 'utf8'));
  if (Array.isArray(m.skills)) {
    const before = JSON.stringify(m.skills);
    let list = m.skills.map((s) => s.replace(new RegExp(`^(.*/)(${alt})$`), (_, pre, n) => `${pre}${prefix}${n}`));
    const at = list.findIndex((s) => s.endsWith(`/${prefix}implement-spec`));
    if (at >= 0) {
      const pre = list[at].slice(0, -`${prefix}implement-spec`.length);
      const add = SIGNOFF_EXTRA.map((n) => `${pre}${prefix}${n}`).filter((s) => !list.includes(s));
      list.splice(at + 1, 0, ...add);
    }
    list = [...new Set(list)];
    if (JSON.stringify(list) !== before) { m.skills = list; write(manifest, JSON.stringify(m, null, 2) + '\n'); say('rewrite      .claude-plugin/plugin.json'); }
  }
}

// ---------- 6. remember the flags, then report ----------
if (inFork && !dry && explicitUnify) writeFileSync(flagsFile, '--work-folder\n');
patches.forEach((p) => say(p));
console.log(`${dry ? '[dry run] ' : ''}Rewiring ${fork} to the ${prefix}* skills${unify ? ` (and ${folder} as the work folder)` : ''}`);
log.forEach((l) => console.log('  ' + l));
const left = skipped.filter((p) => !p.endsWith('tools'));
if (left.length) console.log(`  left alone   ${left.map((p) => posix(relative(fork, p))).join(', ')}  (history and repo metadata)`);
if (patches.some((p) => p.startsWith('WARNING'))) console.log('\nSome patches need a manual edit; see WARNING above.');
console.log('\nNext: git diff --stat, node scripts/check-frontmatter.mjs, then commit.');
