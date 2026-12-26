import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { startServer } from './server.ts';

/**
 * TeXWerk collaboration server:
 *   npm run serve -- <projectsRootDir> [--port 5810] [--host 0.0.0.0] [--access <adminLogin>] [--allow-host <name>]
 *                    [--tls-host <tailnet IP> --tls-port 10000 --tls-cert <cert.pem> --tls-key <key.pem>]
 *                    [--project <dir>]... [--project-map <id>=<dir>]...
 *
 * Every top-level folder of <projectsRootDir> is a LaTeX project and a git
 * repository. Binds all interfaces by default so tailnet peers can reach it.
 * --project (repeatable) also exposes an arbitrary existing folder directly
 * as a project (id = basename); --project-map <id>=<dir> sets an explicit
 * logical id. <projectsRootDir> may be omitted when --project / --project-map
 * is given (an internal state root ~/.texwerk-projects is used).
 *
 * --external-compile (with --control-token or TEXWERK_CONTROL_TOKEN) lets an
 * external host application (NeoSetzer) own compilation instead of latexmk.
 *
 * --access <adminLogin> takes identity from `tailscale serve`'s
 * Tailscale-User-Login headers (trusted on loopback only — pair with
 * --host 127.0.0.1 and `tailscale serve`). Without it, people type a name.
 *
 * --tls-* also serves HTTPS on the tailnet address with `tailscale cert`'s
 * certificate, instead of behind `tailscale serve` (much faster; see
 * tailscaleIdentity.ts). With --access, identity there is tailscaled's
 * `whois` for each connection.
 *
 * --allow-host <name> (repeatable): a DNS name people reach the server by,
 * besides IP addresses, localhost, single-label, *.ts.net and *.local names,
 * which are always allowed (see origin.ts).
 */
const args = process.argv.slice(2);
let rootDir: string | null = null;
let port = 5810;
let host = '0.0.0.0';
let access: string | null = null;
const allowHosts: string[] = [];
let tlsHost: string | null = null;
let tlsPort = 0;
let tlsCert: string | null = null;
let tlsKey: string | null = null;
let externalCompile = false;
let controlToken: string | null = process.env.TEXWERK_CONTROL_TOKEN ?? null;
const agentBridgeUrl = process.env.TEXWERK_AGENT_URL ?? null;
const agentBridgeToken = process.env.TEXWERK_AGENT_TOKEN ?? null;
let compilerLabel = 'NeoSetzer';
const projectDirs: Record<string, string> = {};
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--external-compile') { externalCompile = true; continue; }
  if (args[i] === '--control-token') { controlToken = args[++i]; continue; }
  if (args[i] === '--compiler-label') { compilerLabel = args[++i]; continue; }
  if (args[i] === '--project') {
    const value = args[++i];
    if (!value || value.startsWith('--')) {
      process.stderr.write('--project requires a directory path\n');
      process.exit(2);
    }
    const dir = resolve(value);
    const id = basename(dir);
    if (!id || Object.prototype.hasOwnProperty.call(projectDirs, id)) {
      process.stderr.write(`--project basename "${id}" is invalid or duplicated; use --project-map <id>=<dir> to disambiguate\n`);
      process.exit(2);
    }
    projectDirs[id] = dir;
    continue;
  }
  if (args[i] === '--project-map') {
    const value = args[++i];
    const eq = value ? value.indexOf('=') : -1;
    if (!value || eq <= 0 || eq === value.length - 1) {
      process.stderr.write('--project-map expects <id>=<directory>\n');
      process.exit(2);
    }
    const id = value.slice(0, eq).trim();
    const dir = resolve(value.slice(eq + 1));
    if (!id || Object.prototype.hasOwnProperty.call(projectDirs, id)) {
      process.stderr.write(`--project-map id "${id}" is empty or duplicated\n`);
      process.exit(2);
    }
    projectDirs[id] = dir;
    continue;
  }
  if (args[i] === '--port') port = Number(args[++i]);
  else if (args[i] === '--host') host = args[++i];
  else if (args[i] === '--access') access = args[++i];
  else if (args[i] === '--allow-host') allowHosts.push(...args[++i].split(','));
  else if (args[i] === '--tls-host') tlsHost = args[++i];
  else if (args[i] === '--tls-port') tlsPort = Number(args[++i]);
  else if (args[i] === '--tls-cert') tlsCert = args[++i];
  else if (args[i] === '--tls-key') tlsKey = args[++i];
  else if (!args[i].startsWith('-') && !rootDir) rootDir = args[i];
}
const tlsFlags = [tlsHost, tlsPort || null, tlsCert, tlsKey];
if (tlsFlags.some(Boolean) && !tlsFlags.every(Boolean)) {
  process.stderr.write('--tls-host, --tls-port, --tls-cert and --tls-key go together.\n');
  process.exit(2);
}
if (externalCompile && !controlToken) {
  process.stderr.write('--external-compile requires --control-token (or TEXWERK_CONTROL_TOKEN).\n');
  process.exit(2);
}
const hasProjectDirs = Object.keys(projectDirs).length > 0;
if ((!rootDir && !hasProjectDirs) || Number.isNaN(port)) {
  process.stderr.write('usage: npm run serve -- [<projectsRootDir>] [--port 5810] [--host 0.0.0.0] [--project <dir>]... [--project-map <id>=<dir>]... [--access <adminLogin>] [--allow-host <name>]\n');
  process.exit(2);
}
const resolvedRoot = resolve(rootDir ?? join(homedir(), '.texwerk-projects'));
if (access && !['127.0.0.1', 'localhost', '::1'].includes(host)) {
  process.stderr.write('warning: --access trusts identity headers on loopback only. Bind --host 127.0.0.1 and front the server with `tailscale serve`.\n');
}

const appDir = resolve(import.meta.dirname, '..', '..');
const clientDir = join(appDir, 'dist', 'client');
const bridgeFile = join(appDir, 'dist', 'texwerk-connect.mjs');
let server;
try {
  server = await startServer({
    rootDir: resolvedRoot,
    clientDir: existsSync(join(clientDir, 'index.html')) ? clientDir : null,
    bridgeFile: existsSync(bridgeFile) ? bridgeFile : null,
    port,
    host,
    access: access ? { admin: access } : null,
    allowHosts,
    tls: tlsHost && tlsCert && tlsKey ? { host: tlsHost, port: tlsPort, certFile: tlsCert, keyFile: tlsKey } : undefined,
    externalCompile,
    controlToken: externalCompile ? controlToken : null,
    agentBridgeUrl,
    agentBridgeToken,
    compilerLabel,
    projectDirs,
  });
} catch (err) {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(2);
}
process.stdout.write(`${JSON.stringify({ status: 'serving', rootDir: resolvedRoot, projectDirs, access, urls: server.urls })}\n`);

const stop = () => { void server.close().then(() => process.exit(0)); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
