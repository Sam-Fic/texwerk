// Shared standalone `tw` helper script written into .texwerk/ for agents.
// Imported by both the folder mirror bridge and the TeXWerk HTTP server
// (which serves it at /texwerk-tw for direct in-place agent setups).
export const TW_SCRIPT = `#!/usr/bin/env node
// TeXWerk helper for agents: compile on the server and report.
const cfg = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, 'mirror.json'), 'utf8'));
const name = cfg.name ? '&name=' + encodeURIComponent(cfg.name) : '';
const base = cfg.origin + '/api/compile?project=' + encodeURIComponent(cfg.project) + name;
const cmd = process.argv[2] || 'compile';
const args = process.argv.slice(3);
const commentsUrl = cfg.origin + '/api/comments?project=' + encodeURIComponent(cfg.project) + name;
const chatUrl = cfg.origin + '/api/chat?project=' + encodeURIComponent(cfg.project) + name;
const pdfUrl = cfg.origin + '/pdf/' + encodeURIComponent(cfg.project) + '/output.pdf' + (cfg.name ? '?name=' + encodeURIComponent(cfg.name) : '');
const savePdf = async () => {
  try {
    const r = await fetch(pdfUrl);
    if (r.ok) require('fs').writeFileSync(require('path').join(__dirname, 'output.pdf'), Buffer.from(await r.arrayBuffer()));
    const lr = await fetch(base, { headers: { 'x-texwerk-bridge': '1' } });
    const lj = await lr.json();
    if (lj && (lj.log || lj.output)) require('fs').writeFileSync(require('path').join(__dirname, 'output.log'), String(lj.log || lj.output), 'utf8');
  } catch {}
};

const stamp = (ts) => new Date(ts).toISOString().slice(0, 16).replace('T', ' ');
const line = (m) => '[' + m.id + '] ' + stamp(m.ts) + ' ' + m.author + ': ' + m.text.split('\\n').join('\\n    ')
  + (m.ref ? ' [→ ' + (m.ref.commentId ? 'comment ' + m.ref.commentId : m.ref.file + ':' + m.ref.line) + ']' : '')
  + (m.replyTo ? ' [reply to ' + m.replyTo + ']' : '');
const getChat = async (since, wait) => {
  const r = await fetch(chatUrl + (since ? '&since=' + encodeURIComponent(since) : '') + (wait ? '&wait=1' : ''), { headers: { 'x-texwerk-bridge': '1' } });
  const j = await r.json();
  if (!r.ok) { console.error(j.error); process.exit(1); }
  return j.messages;
};
const opt = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const optList = (flag) => {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && i + 1 < args.length) {
      for (const part of String(args[i + 1]).split(',')) if (part.trim()) out.push(part.trim());
    }
  }
  return out;
};
const post = async (body) => {
  const r = await fetch(commentsUrl, { method: 'POST', headers: { 'x-texwerk-bridge': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) { console.error(j.error); process.exit(1); }
  return j;
};
const show = (c) => {
  const errors = c.issues.filter((i) => i.level === 'error');
  const warnings = c.issues.filter((i) => i.level === 'warning');
  console.log((c.ok ? 'OK' : 'FAILED') + ' — ' + c.mainFile + ': ' + errors.length + ' error(s), ' + warnings.length + ' warning(s)' + (c.hasPdf ? '' : ', no PDF'));
  for (const i of [...errors, ...warnings]) console.log((i.level === 'error' ? 'error  ' : 'warning') + '  ' + (i.file ? i.file + (i.line ? ':' + i.line : '') + '  ' : '') + i.message);
};
(async () => {
  const headers = { 'x-texwerk-bridge': '1' };
  if (cmd === 'comments') {
    const r = await fetch(commentsUrl, { headers });
    const j = await r.json();
    if (!r.ok) { console.error(j.error); process.exit(1); }
    const ids = optList('--id');
    const file = opt('--file');
    let list;
    if (ids.length) {
      const byId = new Map(j.threads.map((t) => [t.id, t]));
      list = [];
      for (const id of ids) {
        const t = byId.get(id);
        if (!t) { console.error('no such comment: ' + id); process.exit(1); }
        if (!list.includes(t)) list.push(t);
      }
    } else {
      list = j.threads.filter((t) => (args.includes('--all') || !t.resolved) && (!file || t.path === file));
    }
    if (args.includes('--json')) { console.log(JSON.stringify(list, null, 2)); return; }
    if (!list.length) console.log(args.includes('--all') ? 'No comments.' : 'No open comments.');
    for (const t of list) {
      console.log('[' + t.id + '] ' + (t.line ? t.path + ':' + t.line : t.path + ' (text deleted)') + (t.resolved ? '  (resolved)' : ''));
      console.log('  > ' + t.quote.split('\\n').join('\\n  > '));
      for (const m of t.messages) console.log('  ' + m.author + ': ' + m.text.split('\\n').join('\\n    '));
      console.log('');
    }
    return;
  }
  if (cmd === 'prompt') {
    const ids = optList('--id');
    const file = opt('--file');
    const preset = opt('--preset');
    const template = opt('--template');
    const body = {
      ...(ids.length ? { ids } : {}),
      ...(file ? { file } : {}),
      ...(args.includes('--all') ? { all: true } : {}),
      ...(preset ? { preset } : {}),
      ...(template ? { template } : {}),
    };
    const url = cfg.origin + '/api/comment-prompt?project=' + encodeURIComponent(cfg.project) + name;
    const r = await fetch(url, { method: 'POST', headers: { 'x-texwerk-bridge': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) { console.error(j.error); process.exit(1); }
    console.log(args.includes('--json') ? JSON.stringify(j, null, 2) : j.prompt);
    return;
  }
  if (cmd === 'presets') {
    const presetsUrl = cfg.origin + '/api/prompt-presets?project=' + encodeURIComponent(cfg.project) + name;
    const action = args[0];
    if (action === 'add') {
      const pname = args[1];
      const template = args.slice(2).join(' ');
      if (!pname || !template) { console.error('usage: tw presets add <name> "template"'); process.exit(2); }
      const r = await fetch(presetsUrl, { method: 'POST', headers: { 'x-texwerk-bridge': '1', 'content-type': 'application/json' }, body: JSON.stringify({ op: 'create', name: pname, template }) });
      const j = await r.json();
      if (!r.ok) { console.error(j.error); process.exit(1); }
      console.log('created ' + j.id);
      return;
    }
    if (action === 'delete') {
      const id = args[1];
      if (!id) { console.error('usage: tw presets delete <id>'); process.exit(2); }
      const r = await fetch(presetsUrl, { method: 'POST', headers: { 'x-texwerk-bridge': '1', 'content-type': 'application/json' }, body: JSON.stringify({ op: 'delete', id }) });
      const j = await r.json();
      if (!r.ok) { console.error(j.error); process.exit(1); }
      console.log('ok');
      return;
    }
    const r = await fetch(presetsUrl, { headers });
    const j = await r.json();
    if (!r.ok) { console.error(j.error); process.exit(1); }
    if (args.includes('--json')) { console.log(JSON.stringify(j.presets, null, 2)); return; }
    if (!j.presets.length) { console.log('No presets. Add one with: node .texwerk/tw presets add "Name" "instruction {{comments}}"'); return; }
    for (const p of j.presets) {
      console.log('[' + p.id + '] ' + p.name);
      console.log('  ' + p.template.split('\\n').join('\\n  '));
    }
    return;
  }
  if (cmd === 'reply' || cmd === 'resolve' || cmd === 'reopen') {
    if (!args[0] || (cmd === 'reply' && !args[1])) { console.error('usage: tw ' + cmd + ' <id>' + (cmd === 'reply' ? ' "text"' : '')); process.exit(2); }
    await post({ op: cmd, id: args[0], text: args[1] });
    console.log('ok');
    return;
  }
  if (cmd === 'comment') {
    const qi = args.indexOf('--quote');
    const quote = qi >= 0 ? args[qi + 1] : undefined;
    const rest = qi >= 0 ? args.slice(0, qi).concat(args.slice(qi + 2)) : args;
    const [file, line, text] = rest;
    if (!file || !line || !text) { console.error('usage: tw comment <file> <line> "text" [--quote "exact words"]'); process.exit(2); }
    const j = await post({ op: 'create', path: file, line: Number(line), quote, text });
    console.log('created ' + j.id);
    return;
  }
  if (cmd === 'chat' && args.includes('--wait')) {
    // Waits for a message by a person that mentions @agent (@all, @everyone),
    // or with --all for any message by a person.
    let since = opt('--since');
    if (!since) { const all = await getChat(); since = all.length ? all[all.length - 1].id : undefined; }
    for (;;) {
      const list = since ? await getChat(since, true) : await getChat();
      if (!since && !list.length) { await new Promise((r) => setTimeout(r, 2000)); continue; }
      if (list.length) since = list[list.length - 1].id;
      const hits = list.filter((m) => !m.agent && (args.includes('--all') || m.mentions.some((x) => x === 'agent' || x === 'all' || x === 'everyone')));
      if (hits.length) {
        for (const m of hits) console.log(line(m));
        console.error('Tip: run "tw context ' + hits[hits.length - 1].id + ' --fresh" to read full context (referenced comments, open comments index, editor selection).');
        return;
      }
    }
  }
  if (cmd === 'chat') {
    const list = await getChat(opt('--since'));
    if (!list.length) console.log('No messages.');
    for (const m of list) console.log(line(m));
    return;
  }
  if (cmd === 'say') {
    const mentionArgs = [];
    let replyTo = '';
    let ref;
    const textParts = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--mention') {
        if (i + 1 < args.length && !args[i + 1].startsWith('--')) mentionArgs.push(args[++i]);
      } else if (a.startsWith('--mention=')) {
        mentionArgs.push(a.slice('--mention='.length));
      } else if (a === '--reply-to') {
        if (i + 1 < args.length && !args[i + 1].startsWith('--')) replyTo = args[++i];
      } else if (a.startsWith('--reply-to=')) {
        replyTo = a.slice('--reply-to='.length);
      } else if (a === '--ref') {
        if (i + 1 < args.length) ref = args[++i];
      } else if (a.startsWith('--ref=')) {
        ref = a.slice('--ref='.length);
      } else {
        textParts.push(a);
      }
    }
    const text = textParts.join(' ');
    if (!text) { console.error('usage: tw say "text" [--mention <name>] [--reply-to <id>] [--ref file:line | --ref comment:<id>]'); process.exit(2); }
    const body = { text, ref };
    if (mentionArgs.length) body.mentions = mentionArgs;
    if (replyTo) body.replyTo = replyTo;
    const r = await fetch(chatUrl, { method: 'POST', headers: { 'x-texwerk-bridge': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) { console.error(j.error); process.exit(1); }
    console.log('sent ' + j.message.id);
    return;
  }
  if (cmd === 'context') {
    const fs = require('fs');
    const path = require('path');
    let messageId;
    let pid = cfg.project;
    let fresh = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--fresh') fresh = true;
      else if (a === '--project' && i + 1 < args.length) pid = args[++i];
      else if (a.startsWith('--project=')) pid = a.slice('--project='.length);
      else if (a.startsWith('--')) { /* ignore unknown flags */ }
      else if (messageId === undefined) messageId = a;
    }
    const safeId = String(messageId || '').replace(/[^\\w.-]+/g, '_').replace(/^[._]+|[._]+$/g, '').slice(0, 80) || 'context';
    const localDir = path.join(__dirname, 'agent-context');
    const localPath = path.join(localDir, safeId + '.md');
    if (!fresh && messageId && fs.existsSync(localPath)) {
      process.stdout.write(fs.readFileSync(localPath, 'utf8'));
      return;
    }
    try {
      const r = await fetch(cfg.origin + '/api/agent/context?project=' + encodeURIComponent(pid || '') + '&message=' + encodeURIComponent(messageId || '') + '&fresh=' + (fresh ? '1' : '0') + name, { headers: { 'x-texwerk-bridge': '1' } });
      const j = await r.json().catch(() => null);
      if (r.ok && j && j.ok && typeof j.markdown === 'string') {
        process.stdout.write(j.markdown);
        if (!j.markdown.endsWith('\\n')) process.stdout.write('\\n');
        if (messageId) {
          try { fs.mkdirSync(localDir, { recursive: true }); fs.writeFileSync(localPath, j.markdown, 'utf8'); } catch {}
        }
        return;
      }
    } catch {}
    if (messageId && fs.existsSync(localPath)) {
      process.stdout.write(fs.readFileSync(localPath, 'utf8'));
      return;
    }
    console.error('could not fetch agent context' + (messageId ? ' for ' + messageId : ''));
    process.exit(1);
  }
  if (cmd === 'help' || cmd === '-h' || cmd === '--help') {
    console.log([
      'node .texwerk/tw compile [--timeout <seconds>] | log | status',
      'node .texwerk/tw comments [--all] [--id <ids>] [--file <path>] [--json] | comment <file> <line> "text" [--quote "words"] | reply <id> "text" | resolve <id> | reopen <id>',
      'node .texwerk/tw prompt [--id <ids>] [--file <path>] [--all] [--preset <name|id>] [--template "text"] [--json]',
      'node .texwerk/tw presets [--json] | presets add <name> "template" | presets delete <id>',
      'node .texwerk/tw chat [--since <id>]          print the chat',
      'node .texwerk/tw chat --wait [--all]          wait for the next message to @agent (--all: any message by a person)',
      'node .texwerk/tw say "text" [--mention <name>] [--reply-to <id>] [--ref file:line | --ref comment:<id>]',
      'node .texwerk/tw context [messageId] [--fresh] [--project <pid>]   markdown bundle for answering @agent (cached in .texwerk/agent-context/)',
    ].join('\\n'));
    return;
  }
  if (cmd === 'compile') {
    const timeoutMs = (Number(opt('--timeout')) || 180) * 1000;
    const deadline = Date.now() + timeoutMs;
    const r = await fetch(base + '&wait=1', { method: 'POST', headers });
    const j = await r.json();
    if (!r.ok) { console.error(j.error); process.exit(1); }
    if (!j.external) { show(j.compile); await savePdf(); process.exit(j.compile.ok ? 0 : 1); }
    // NeoSetzer (externalCompile) compiles asynchronously on the host and
    // returns the PREVIOUS compile summary right away. Deny refuses; auto/ask
    // must poll until a newer finished compile (rev bump) arrives.
    if (!j.accepted || j.policy === 'deny') {
      console.error('Compile refused: compilation is controlled by the host (Web Compile Requests: deny). Only the host user can build right now.');
      process.exit(1);
    }
    const baseRev = j.compile && typeof j.compile.rev === 'number' ? j.compile.rev : -1;
    console.log(j.policy === 'ask'
      ? 'Compile requested — waiting for the host user to approve and build…'
      : 'Compile requested — waiting for the host build…');
    for (;;) {
      await new Promise((res) => setTimeout(res, 1000));
      const gr = await fetch(base, { headers });
      const gj = await gr.json();
      if (!gr.ok) { console.error(gj.error); process.exit(1); }
      const c = gj.compile;
      if (c && c.state === 'done' && c.rev !== baseRev) { show(c); await savePdf(); process.exit(c.ok ? 0 : 1); }
      if (Date.now() > deadline) {
        console.error('Timed out waiting for the host compile (it may still be pending approval or queued). Run node .texwerk/tw status to check later.');
        process.exit(1);
      }
    }
  }
  const r = await fetch(base, { headers });
  const j = await r.json();
  if (cmd === 'log') console.log(j.log || j.output);
  else show(j.compile);
})().catch((e) => { console.error(e.message); process.exit(1); });
`;
