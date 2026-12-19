// The code box (December 19, 2026): code runs under macOS's sandbox, reads the owner's files, writes only its own
// folder, can't reach Taurus or drive apps, and the owner's files change only through save_file (new files) or an
// approval card (files.change). Runs the real sandbox-exec against a fake home folder; nothing touches the real one.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const fakeHome = realpathSync(mkdtempSync(join(tmpdir(), 'taurus-box-home-')));
process.env.TAURUS_HOME = join(fakeHome, '.taurus');
process.env.TAURUS_SANDBOX_HOME = fakeHome;
process.env.TAURUS_BROKER_URL = '';
mkdirSync(join(fakeHome, 'Documents'), { recursive: true });
mkdirSync(join(fakeHome, 'Downloads'), { recursive: true });
mkdirSync(join(fakeHome, '.ssh'), { recursive: true });
writeFileSync(join(fakeHome, 'Documents', 'budget.csv'), 'item,cost\nrent,1200\nfood,300\n');
writeFileSync(join(fakeHome, '.ssh', 'id_test'), 'secret');
const { runCode, saveNew } = await import('../src/sandbox.ts');
const { store } = await import('../src/store.ts');
const { spec } = await import('../src/actions/approvals.ts');
writeFileSync(join(store.dir, 'secrets-probe.txt'), 'secret');
const mac = process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec');
// C needs Apple's compiler, which won't run until the Xcode license is accepted on this Mac.
const { spawnSync } = await import('node:child_process');
const clang = mac && spawnSync('/usr/bin/clang', ['--version'], { env: { ...process.env, ...(existsSync('/Library/Developer/CommandLineTools/usr/bin/clang') ? { DEVELOPER_DIR: '/Library/Developer/CommandLineTools' } : {}) } }).status === 0;

test('python reads the owner\'s files and writes its result in its own folder', { skip: !mac }, async () => {
  const r = await runCode({ language: 'python', code: `import csv, os\nrows = list(csv.DictReader(open(os.path.expanduser('~/Documents/budget.csv'))))\ntotal = sum(int(r['cost']) for r in rows)\nopen('total.txt','w').write(str(total))\nprint(total)` });
  assert.equal(r.exitCode, 0, r.stderr);
  assert.equal(r.stdout.trim(), '1500');
  assert.equal(r.files.length, 1);
  assert.equal(readFileSync(r.files[0].path, 'utf8'), '1500');
});

test('it can\'t write outside its folder or read keys and Taurus\'s own data', { skip: !mac }, async () => {
  const r = await runCode({ language: 'bash', code: `echo hi > ~/Documents/evil.txt 2>/dev/null && echo WROTE || echo nowrite\ncat ~/.ssh/id_test 2>/dev/null && echo READKEY || echo nokey\ncat ${JSON.stringify(join(store.dir, 'secrets-probe.txt'))} 2>/dev/null && echo READTAURUS || echo notaurus\nenv | grep -c _KEY || true` });
  assert.match(r.stdout, /nowrite/);
  assert.match(r.stdout, /nokey/);
  assert.match(r.stdout, /notaurus/);
  assert.equal(existsSync(join(fakeHome, 'Documents', 'evil.txt')), false);
  assert.match(r.stdout.trim().split('\n').at(-1)!, /^0$/);
});

test('it can\'t reach Taurus on this Mac or drive apps', { skip: !mac }, async () => {
  const server = createServer((_q, s) => s.end('ok')).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  const r = await runCode({ language: 'bash', code: `/usr/bin/curl -s -m 3 http://127.0.0.1:${port}/ && echo REACHED || echo blocked\n/usr/bin/osascript -e 'return 1' 2>/dev/null && echo SCRIPTED || echo noscript` });
  server.close();
  assert.match(r.stdout, /blocked/);
  assert.match(r.stdout, /noscript/);
});

test('C compiles and runs', { skip: !clang }, async () => {
  const c = await runCode({ language: 'c', code: '#include <stdio.h>\nint main(void){ int s=0; for(int i=1;i<=10;i++) s+=i; printf("%d\\n", s); return 0; }' });
  assert.equal(c.exitCode, 0, c.stderr);
  assert.equal(c.stdout.trim(), '55');
});

test('a run past its time limit is stopped', { skip: !mac }, async () => {
  const slow = await runCode({ language: 'node', code: 'setInterval(() => {}, 1000)', seconds: 1 });
  assert.equal(slow.timedOut, true, JSON.stringify(slow));
});

test('a made file is saved into Downloads as a new file, never over an old one', { skip: !mac }, async () => {
  const r = await runCode({ language: 'python', code: "open('chart.txt','w').write('bars')" });
  const first = saveNew(r.files[0].path, '~/Downloads');
  assert.ok('saved' in first && first.saved === join(fakeHome, 'Downloads', 'chart.txt'));
  assert.ok('exists' in saveNew(r.files[0].path, '~/Downloads/chart.txt'));
  assert.throws(() => saveNew(join(fakeHome, 'Documents', 'budget.csv'), '~/Downloads'), /code box made/);
  assert.throws(() => saveNew(r.files[0].path, '~/.ssh/x'), /hidden files/);
});

test('replacing or deleting the owner\'s files is an approval card, and deleting goes to the Trash', { skip: !mac }, async () => {
  const s = spec('files.change')!;
  const p = await s.prepare({ op: 'trash', path: '~/Documents/budget.csv' });
  assert.match(p.title, /Trash/);
  assert.equal(existsSync(join(fakeHome, 'Documents', 'budget.csv')), true);
  await s.run(p.payload);
  assert.equal(existsSync(join(fakeHome, 'Documents', 'budget.csv')), false);
  assert.equal(existsSync(join(fakeHome, '.Trash', 'budget.csv')), true);
  await assert.rejects(s.prepare({ op: 'trash', path: '~/Library/Preferences/x.plist' }), /Library/);
});
