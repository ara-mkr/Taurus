import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { note } from './activity.ts';
import { register } from './actions/approvals.ts';
import { HttpError, store } from './store.ts';

// Taurus's code box (owner, December 19, 2026). Asked what code Taurus writes may touch, the owner answered "jusr
// everything like c or whatever the box and internet and my files but if its deleting anything or altering anything
// it has to notify u and get confirmation if its acc like important". So:
// - Python, Node, Bash and C, each run under macOS's sandbox (sandbox-exec) in its own folder in ~/.taurus/sandbox.
// - It may read the owner's files and use the internet.
// - It may write only inside its own folder. It can't send Apple events (so it can't drive Messages, Mail or any other
//   app), can't run osascript, shortcuts, open, security and the like, can't reach Taurus on this Mac, and can't read
//   Taurus's own data, keys, SSH keys, keychains, browser profiles, Mail or Messages.
// - Nothing from the server's environment (API keys) goes to it.
// - A new file it made is copied out to the owner's folders with save_file, and the owner is told; overwriting,
//   moving or deleting a file of theirs is an approval card (files.change). Deleting moves to the Trash.

export type Language = 'python' | 'node' | 'bash' | 'c';
export const LANGUAGES: Language[] = ['python', 'node', 'bash', 'c'];
const MAX_SECONDS = 300, DEFAULT_SECONDS = 60, OUTPUT_MAX = 20_000, KEEP_RUNS = 40;

const home = () => process.env.TAURUS_SANDBOX_HOME ?? homedir();
export const sandboxRoot = () => join(store.dir, 'sandbox');
const runsDir = () => join(sandboxRoot(), 'runs');

// Paths code in the box may never read, whatever the owner's files are.
function hidden(h: string): string[] {
  return ['.ssh', '.aws', '.gnupg', '.netrc', '.docker', '.kube', '.npmrc', '.pypirc', '.config/gh', '.zsh_history', '.bash_history',
    'Library/Keychains', 'Library/Cookies', 'Library/Messages', 'Library/Mail', 'Library/Safari', 'Library/Application Support/Google/Chrome',
    'Library/Application Support/Firefox', 'Library/Application Support/BraveSoftware', 'Library/Application Support/Arc', 'Library/Application Support/1Password',
    'Library/Group Containers/2BUA8C4S2C.com.1password', 'Library/Application Support/com.apple.TCC'].map(p => join(h, p));
}
const NO_RUN = ['/usr/bin/osascript', '/usr/bin/shortcuts', '/usr/bin/open', '/usr/bin/security', '/usr/sbin/screencapture', '/usr/bin/sudo', '/usr/bin/su',
  '/bin/launchctl', '/usr/bin/defaults', '/usr/bin/tccutil', '/usr/bin/crontab', '/usr/bin/pmset', '/usr/sbin/networksetup', '/usr/sbin/systemsetup', '/usr/bin/automator'];

const q = (path: string) => `"${path.replace(/["\\]/g, c => `\\${c}`)}"`;
export function profile(work: string, h = home(), taurus = store.dir): string {
  return `(version 1)
(allow default)
(deny file-write*)
(allow file-write* (subpath ${q(work)}) (literal "/dev/null") (literal "/dev/stdout") (literal "/dev/stderr") (literal "/dev/dtracehelper") (regex #"^/dev/tty") (regex #"^/dev/fd/"))
(deny file-read-data file-read-xattr ${[taurus, ...hidden(h)].map(p => `(subpath ${q(p)})`).join(' ')})
(allow file-read-data file-read-xattr (subpath ${q(work)}))
(deny appleevent-send)
(deny network-outbound (remote ip "localhost:*"))
(deny network-outbound (remote unix-socket))
(allow network-outbound (remote unix-socket (path-literal "/private/var/run/mDNSResponder")))
(deny process-exec ${NO_RUN.map(p => `(literal ${q(p)})`).join(' ')})
`;
}

function which(name: string): string | undefined {
  for (const d of (process.env.PATH ?? '').split(':').concat(['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'])) {
    const p = join(d, name);
    try { if (statSync(p).isFile()) return p; } catch { /* not here */ }
  }
  return undefined;
}

// Python from python.org doesn't trust this Mac's certificates until its installer step is run; certifi's bundle (when
// installed) works for it and for everything else.
let certs: string | undefined;
function certFile(): string {
  if (certs) return certs;
  const py = which('python3');
  try {
    const out = py ? execFileSync(py, ['-c', 'import certifi;print(certifi.where())'], { timeout: 5000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() : '';
    certs = out && existsSync(out) ? out : '/etc/ssl/cert.pem';
  } catch { certs = '/etc/ssl/cert.pem'; }
  return certs;
}

function command(language: Language): { file: string; argv: (file: string) => string[] } {
  if (language === 'python') { const py = which('python3'); if (!py) throw new HttpError(400, 'Python isn’t installed on this Mac.'); return { file: 'main.py', argv: f => [py, '-u', f] }; }
  if (language === 'node') return { file: 'main.mjs', argv: f => [process.execPath, f] };
  if (language === 'bash') return { file: 'main.sh', argv: f => ['/bin/bash', f] };
  return { file: 'main.c', argv: f => ['/bin/bash', '-c', `/usr/bin/clang -O2 -o main ${q(f)} -lm && ./main`] };
}

export interface RunResult { language: Language; exitCode: number | null; timedOut: boolean; seconds: number; stdout: string; stderr: string; folder: string; files: { path: string; bytes: number }[] }

const clip = (s: string) => s.length > OUTPUT_MAX ? `${s.slice(0, OUTPUT_MAX / 2)}\n… (${s.length - OUTPUT_MAX} characters cut) …\n${s.slice(-OUTPUT_MAX / 2)}` : s;

function made(folder: string): RunResult['files'] {
  const out: RunResult['files'] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 4 || out.length > 200) return;
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = lstatSync(p);
      if (st.isDirectory()) { if (name !== 'tmp' && name !== 'node_modules' && name !== '__pycache__') walk(p, depth + 1); }
      else if (st.isFile() && !/^main\.(py|mjs|sh|c)$/.test(name) && name !== 'main' && name !== 'profile.sb') out.push({ path: p, bytes: st.size });
    }
  };
  walk(folder, 0);
  return out;
}

function prune() {
  try {
    const runs = readdirSync(runsDir()).sort();
    for (const old of runs.slice(0, Math.max(0, runs.length - KEEP_RUNS))) rmSync(join(runsDir(), old), { recursive: true, force: true });
  } catch { /* nothing to prune */ }
}

export async function runCode(input: { language?: unknown; code?: unknown; seconds?: unknown }): Promise<RunResult> {
  const language = String(input.language ?? '').toLowerCase().replace(/^(py|python3)$/, 'python').replace(/^(js|javascript)$/, 'node').replace(/^(sh|shell|zsh)$/, 'bash') as Language;
  if (!LANGUAGES.includes(language)) throw new HttpError(400, `language must be one of ${LANGUAGES.join(', ')}`);
  const code = String(input.code ?? '');
  if (!code.trim()) throw new HttpError(400, 'code is empty');
  if (code.length > 200_000) throw new HttpError(400, 'code is too long');
  const seconds = Math.max(1, Math.min(MAX_SECONDS, Number(input.seconds) || DEFAULT_SECONDS));
  mkdirSync(runsDir(), { recursive: true, mode: 0o700 });
  prune();
  const folder = join(runsDir(), `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}`);
  mkdirSync(join(folder, 'tmp'), { recursive: true, mode: 0o700 });
  const work = realpathSync(folder);
  const { file, argv } = command(language);
  writeFileSync(join(work, file), code, { mode: 0o600 });
  writeFileSync(join(work, 'profile.sb'), profile(work), { mode: 0o600 });
  const started = Date.now();
  note('tool', `Running ${language} in the code box (${code.split('\n').length} lines)`, { by: 'taurus' });
  const env: Record<string, string> = {
    PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin', HOME: home(), LANG: 'en_US.UTF-8', TMPDIR: join(work, 'tmp'),
    SSL_CERT_FILE: certFile(), REQUESTS_CA_BUNDLE: certFile(),
    // Apple's compiler through the Command Line Tools, which work even when Xcode's license hasn't been accepted.
    ...(existsSync('/Library/Developer/CommandLineTools/usr/bin/clang') ? { DEVELOPER_DIR: '/Library/Developer/CommandLineTools' } : {}), PYTHONDONTWRITEBYTECODE: '1', MPLCONFIGDIR: join(work, 'tmp'), TAURUS_OUT: work,
  };
  const args = argv(join(work, file));
  return await new Promise<RunResult>((done, fail) => {
    const child = spawn('/usr/bin/sandbox-exec', ['-f', join(work, 'profile.sb'), ...args], { cwd: work, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false;
    const cap = (s: string, more: Buffer) => s.length > OUTPUT_MAX * 2 ? s : s + more.toString('utf8');
    child.stdout.on('data', d => { stdout = cap(stdout, d); });
    child.stderr.on('data', d => { stderr = cap(stderr, d); });
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* gone */ } }, seconds * 1000);
    child.on('error', error => { clearTimeout(timer); fail(error); });
    child.on('close', exitCode => {
      clearTimeout(timer);
      const r: RunResult = { language, exitCode, timedOut, seconds: Math.round((Date.now() - started) / 100) / 10, stdout: clip(stdout), stderr: clip(stderr), folder: work, files: made(work) };
      note('tool', `Code box ${timedOut ? `stopped after ${seconds} s` : exitCode === 0 ? 'finished' : `failed (exit ${exitCode})`}${r.files.length ? `, made ${r.files.length} file${r.files.length === 1 ? '' : 's'}` : ''}`, { by: 'taurus' });
      done(r);
    });
  });
}

// ---------- Getting files out of the box, and changing the owner's files ----------

// Folders a new file may land in without asking.
const SAVE_TO = ['Downloads', 'Desktop', 'Documents', 'Pictures', 'Movies', 'Music'];
const expand = (p: unknown) => resolve(String(p ?? '').trim().replace(/^~(?=$|\/)/, home()));
const inside = (p: string, dir: string) => p === dir || p.startsWith(dir + sep);

// A path of the owner's that Taurus may change through an approval card: in their home folder, not hidden, not Library,
// not Taurus's own data.
export function ownerPath(raw: unknown): string {
  const p = expand(raw);
  const h = home();
  if (!inside(p, h) || p === h) throw new HttpError(400, 'Only files in your home folder.');
  const rel = p.slice(h.length + 1);
  if (rel.split(sep).some(part => part.startsWith('.')) || /^Library(\/|$)/.test(rel) || inside(p, store.dir)) throw new HttpError(400, 'Not hidden files, Library or Taurus’s own data.');
  return p;
}
export function boxPath(raw: unknown): string {
  const p = expand(raw);
  const runs = existsSync(runsDir()) ? realpathSync(runsDir()) : runsDir();
  if (!inside(p, runs) && !inside(p, runsDir())) throw new HttpError(400, 'from must be a file the code box made (a path from run_code’s files).');
  if (!existsSync(p) || !statSync(p).isFile()) throw new HttpError(404, 'That file isn’t there any more.');
  return p;
}

// A free name next to the wanted one: "report.pdf" → "report 2.pdf".
function freeName(p: string) {
  if (!existsSync(p)) return p;
  const ext = extname(p), stem = p.slice(0, p.length - ext.length);
  for (let i = 2; i < 1000; i++) if (!existsSync(`${stem} ${i}${ext}`)) return `${stem} ${i}${ext}`;
  throw new HttpError(409, 'Too many files with that name.');
}

// save_file: a new file from the box into the owner's folders, straight away. An existing file is never overwritten
// here: that is files.change.
export function saveNew(fromRaw: unknown, toRaw: unknown): { saved: string } | { exists: string } {
  const from = boxPath(fromRaw);
  let to = ownerPath(toRaw || join(home(), 'Downloads', basename(from)));
  if (existsSync(to) && statSync(to).isDirectory()) to = join(to, basename(from));
  if (!SAVE_TO.some(d => inside(to, join(home(), d)))) throw new HttpError(400, `New files go in ${SAVE_TO.join(', ')}.`);
  if (existsSync(to)) return { exists: to };
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  note('tool', `Saved ${to.slice(home().length + 1)} from the code box`, { by: 'taurus' });
  return { saved: to };
}

function trash(p: string) {
  const bin = join(home(), '.Trash');
  mkdirSync(bin, { recursive: true });
  const to = freeName(join(bin, basename(p)));
  renameSync(p, to);
  return to;
}

register({
  kind: 'files.change', app: 'Files',
  help: 'Change one of the owner\'s files: op "overwrite" (replace path with from, a file the code box made), "move" (path to to) or "trash" (move path to the Trash). New files don\'t need this: use save_file.',
  missing: () => undefined,
  async prepare(args) {
    const op = String(args.op ?? '');
    if (op === 'overwrite') {
      const from = boxPath(args.from), path = ownerPath(args.path);
      if (!existsSync(path)) throw new HttpError(404, `${path} isn’t there: save it as a new file with save_file instead.`);
      return { title: `Replace ${basename(path)}`, to: path, caution: 'The old version goes to the Trash first.', lines: [{ label: 'File', value: path }, { label: 'New version', value: `${basename(from)}, ${statSync(from).size} bytes` }], payload: { op, from, path } };
    }
    if (op === 'move') {
      const path = ownerPath(args.path), to = ownerPath(args.to);
      if (!existsSync(path)) throw new HttpError(404, `${path} isn’t there.`);
      if (existsSync(to)) throw new HttpError(409, `${to} already exists.`);
      return { title: `Move ${basename(path)}`, to, lines: [{ label: 'From', value: path }, { label: 'To', value: to }], payload: { op, path, to } };
    }
    if (op === 'trash') {
      const path = ownerPath(args.path);
      if (!existsSync(path)) throw new HttpError(404, `${path} isn’t there.`);
      const st = statSync(path);
      return { title: `Move ${basename(path)} to the Trash`, to: path, caution: 'You can take it back out of the Trash.', lines: [{ label: 'File', value: path }, { label: 'Size', value: st.isDirectory() ? 'a folder' : `${st.size} bytes` }], payload: { op, path } };
    }
    throw new HttpError(400, 'op must be overwrite, move or trash');
  },
  async run(p) {
    if (p.op === 'overwrite') { trash(p.path); copyFileSync(p.from, p.path); return `Replaced ${basename(p.path)}; the old one is in the Trash.`; }
    if (p.op === 'move') { mkdirSync(dirname(p.to), { recursive: true }); renameSync(p.path, p.to); return `Moved to ${p.to}.`; }
    trash(p.path); return `${basename(p.path)} is in the Trash.`;
  },
});

export const codeToolLines = `- run_code {"language": "python", "node", "bash" or "c", "code": the whole program, "seconds": time limit up to 300 (default 60)}: runs code in Taurus's code box on this Mac and returns its output, errors and the files it made. The code may read the owner's files (use full paths like ~/Documents/budget.xlsx) and use the internet; it can only write in its own folder (the current folder: put results there). It can't control apps or send anything. Python has whatever the owner installed (pandas, matplotlib and so on, if present: check, and say so if a library is missing). Read the error, fix the code and run it again until it works.
- save_file {"from": a path from run_code's files, "to": where, like "~/Downloads/chart.png" or "~/Documents"}: copies a file the code box made into the owner's Downloads, Desktop, Documents, Pictures, Movies or Music as a new file. It never overwrites: replacing, moving or deleting the owner's files is the files.change action to propose.`;
