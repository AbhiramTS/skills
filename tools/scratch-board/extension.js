const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const board = require('./server');

let server;
let panel;

function scanOptions(cfg) {
  return { maxDepth: cfg.get('maxScanDepth', 6), names: cfg.get('folderNames', ['.scratch', '.signoff']) };
}

function findProjects() {
  const dirs = (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
  const cfg = vscode.workspace.getConfiguration('scratchBoard');
  return board.discoverProjects(dirs, cfg.get('extraRoots', []), scanOptions(cfg));
}

async function ensureServer() {
  const projects = findProjects();
  if (server) board.setProjects(projects);
  else server = await board.start({ projects });
  return projects;
}

function ticketFile(projects, projectId, id) {
  const project = projects.find((p) => p.id === projectId);
  if (!project || typeof id !== 'string') return null;
  const full = path.resolve(project.root, id);
  const inside = (project.folders || []).some((f) => full.startsWith(path.join(project.root, f) + path.sep));
  return inside && full.endsWith('.md') && fs.existsSync(full) ? full : null;
}

async function addFolder() {
  const cfg = vscode.workspace.getConfiguration('scratchBoard');
  const names = cfg.get('folderNames', ['.scratch', '.signoff']);
  const [dir] = (await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Use as project root', title: `Choose a project folder (or a folder of projects) containing ${names.join(' or ')}` })) || [];
  if (!dir) return;
  const isWorkFolder = names.includes(path.basename(dir.fsPath));
  const found = board.discoverProjects(isWorkFolder ? [] : [dir.fsPath], isWorkFolder ? [dir.fsPath] : [], scanOptions(cfg));
  if (!found.length) return void vscode.window.showWarningMessage(`No ${names.join(' or ')} folder found in that folder or its subfolders.`);
  const roots = new Set(cfg.get('extraRoots', []));
  found.forEach((p) => p.folders.forEach((f) => roots.add(path.join(p.root, f))));
  await cfg.update('extraRoots', [...roots], vscode.ConfigurationTarget.Global);
  await ensureServer();
  return found[0].id;
}

async function openBoard(context) {
  if (panel) return panel.reveal();
  await ensureServer();
  const base = (await vscode.env.asExternalUri(vscode.Uri.parse(`http://127.0.0.1:${server.address().port}/`))).toString();
  const last = context.workspaceState.get('scratchBoard.project');
  const src = last ? `${base}#p=${encodeURIComponent(last)}` : base;
  const nonce = crypto.randomBytes(16).toString('hex');

  panel = vscode.window.createWebviewPanel('scratchBoard', 'Scratch Board', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
  panel.iconPath = vscode.Uri.file(path.join(__dirname, 'icon.svg'));
  panel.webview.html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${new URL(base).origin}; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>html,body,iframe{margin:0;padding:0;width:100%;height:100%;border:0;overflow:hidden}body{background:#eef1f4}</style></head>
<body><iframe id="f" src="${src}" title="Scratch Board"></iframe>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const f = document.getElementById('f');
window.addEventListener('message', (e) => { if (e.source === f.contentWindow) vscode.postMessage(e.data); else f.contentWindow.postMessage(e.data, '*'); });
</script></body></html>`;

  panel.webview.onDidReceiveMessage(async (m) => {
    if (m?.type === 'project' && typeof m.id === 'string') context.workspaceState.update('scratchBoard.project', m.id);
    if (m?.type === 'addFolder') {
      const id = await addFolder();
      if (id) panel?.webview.postMessage({ type: 'select-project', id });
    }
    if (m?.type === 'open') {
      const file = ticketFile(findProjects(), m.project, m.id);
      if (file) await vscode.window.showTextDocument(vscode.Uri.file(file), { viewColumn: vscode.ViewColumn.Beside, preview: true });
    }
  });
  panel.onDidDispose(() => { panel = undefined; });
}

function activate(context) {
  context.subscriptions.push(vscode.commands.registerCommand('scratchBoard.open', () => openBoard(context)));
  context.subscriptions.push(vscode.commands.registerCommand('scratchBoard.addFolder', async () => {
    const id = await addFolder();
    if (id) await context.workspaceState.update('scratchBoard.project', id);
    await openBoard(context);
    if (id) panel?.webview.postMessage({ type: 'select-project', id });
  }));
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  item.text = '$(project) Scratch Board';
  item.tooltip = 'Open the ticket board';
  item.command = 'scratchBoard.open';
  item.show();
  context.subscriptions.push(item);
}

function deactivate() {
  server?.close();
}

module.exports = { activate, deactivate };
