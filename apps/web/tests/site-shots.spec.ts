import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// The website's pictures (apps/site/shots): real screenshots of today's app with fictional data and a fixed clock,
// Tuesday 3 November 2026, 9:48 AM in New York (the ring at 9:50). Every /api request is answered here (anything not
// listed gets a 404, never the real server) and nothing leaves 127.0.0.1, so no real Taurus home can reach a picture.
//
// Retake (from apps/web; Google Chrome, no bundled Chromium needed):
//   SITE_SHOTS=1 PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test site-shots --workers=1
// The raw PNGs land in $SITE_SHOTS_OUT (default /tmp/taurus-site-shots). Convert them into the site, still from apps/web:
//   o=${SITE_SHOTS_OUT:-/tmp/taurus-site-shots}; s=../site/shots
//   pic() { cwebp -quiet -metadata none "$@"; }
//   for n in deck-approval deck-bots bots brain; do
//     pic -q 80 -m 6 -sharp_yuv "$o/$n.png" -o "$s/$n.webp"; pic -q 80 -m 6 -sharp_yuv -resize 1600 1000 "$o/$n.png" -o "$s/$n-1600.webp"; done
//   for n in phone-deck phone-approval; do
//     pic -q 80 -m 6 -sharp_yuv "$o/$n.png" -o "$s/$n.webp"; pic -q 80 -m 6 -sharp_yuv -resize 800 1731 "$o/$n.png" -o "$s/$n-800.webp"; done
//   pic -lossless -m 4 -q 75 "$o/ring.png" -o "$s/ring.webp"; pic -lossless -m 4 -q 75 -resize 1600 1000 "$o/ring.png" -o "$s/ring-1600.webp"
//   pic -lossless -m 4 -q 75 "$o/phone-ring.png" -o "$s/phone-ring.webp"; pic -lossless -near_lossless 60 -m 6 -resize 800 1731 "$o/phone-ring.png" -o "$s/phone-ring-800.webp"
// Desktop pictures are 1440x900 at 2x (2880x1800), phone pictures 390x844 at 3x (1170x2532). The ring screens are
// lossless: smaller for one flat colour, and their red stays exactly the app's --ring, #C2341A, for the site to match.
// voice.png and deck-approval-tray.png aren't on the site; they're there to check those screens by eye.
//
// Built to survive restyling: it finds things by role, label and visible text, seeds localStorage the way the app reads
// it, runs with Reduce Motion (Taurus settles into his logo and stops; cursors fade in on their pages), and takes a
// picture only after fonts and images are ready and two frames in a row come out identical.
test.skip(!process.env.SITE_SHOTS, 'SITE_SHOTS=1 only');
// SITE_SHOTS_SCHEME=light takes the pictures in the app's light appearance (the site is light paper since December 20, 2026).
const scheme = process.env.SITE_SHOTS_SCHEME === 'light' ? 'light' : 'dark';
test.use({ timezoneId: 'America/New_York', locale: 'en-US', colorScheme: scheme, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

const out = process.env.SITE_SHOTS_OUT ?? '/tmp/taurus-site-shots';
const now = new Date('2026-11-03T09:48:00-05:00');
const ringTime = new Date('2026-11-03T09:50:00-05:00');
const iso = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();
const at = (hms: string) => new Date(`2026-11-03T${hms.length === 5 ? `${hms}:00` : hms}-05:00`).toISOString();
const section = (sources: string[]) => ({ live: true, sources, errors: [] as string[] });

// ---------- A fictional Tuesday ----------

const dashboard = {
  generatedAt: iso(-1), briefBy: 'Claude',
  brief: 'Dana needs your call on the board seat before the investor call at 10:00. Recovery 64%.',
  needs: [
    { id: 'n1', title: 'Term sheet redlines: board seat clause needs your call', who: 'Dana Whitfield', from: 'dana@example.com', detail: 'They accepted the valuation. Open item is the independent seat.', source: 'Gmail', at: iso(-38), vip: true, url: 'https://mail.example.com/1' },
    { id: 'n2', title: 'Can you approve the Q4 hiring plan before 3?', who: 'Priya Raman', detail: '#leadership', source: 'Slack', at: iso(-52) },
    { id: 'n3', title: 'Checkout fails on Safari for saved cards', who: 'Marcus Lee', detail: 'Urgent, assigned to you', source: 'Linear', at: iso(-71) },
  ],
  schedule: [
    { id: 'e1', title: 'Leadership sync', start: at('08:30'), end: at('09:00'), source: 'Google Calendar' },
    { id: 'e2', title: 'Investor call', start: at('10:00'), end: at('10:45'), joinUrl: 'https://meet.example.com/investors', source: 'Google Calendar' },
    { id: 'e3', title: 'Board prep', start: at('13:00'), end: at('14:00'), location: 'Room 4', source: 'Outlook' },
    { id: 'e4', title: '1:1 with Priya', start: at('15:30'), end: at('16:00'), source: 'Google Calendar' },
  ],
  inbox: [{ source: 'Gmail', unread: 23, label: 'unread' }, { source: 'Slack', unread: 6, label: 'mentions today' }],
  mail: [
    { id: 'm1', who: 'Dana Whitfield', from: 'dana@example.com', subject: 'Term sheet redlines', snippet: 'They accepted the valuation. The open item is the independent seat.', at: iso(-38), unread: true, source: 'Gmail' },
    { id: 'm2', who: 'Priya Raman', from: 'priya@example.com', subject: 'Q4 hiring plan', snippet: 'Two engineers and a designer. Can you approve before 3?', at: iso(-52), unread: true, source: 'Gmail' },
  ],
  body: { recovery: 64, hrv: 58, restingHr: 52, sleepMinutes: 412, sleepScore: 81, lastWorkout: { name: 'Run', km: 8.2, minutes: 41, at: iso(-900) }, weekKm: 31.4, sources: ['WHOOP', 'Strava'] },
  numbers: [{ label: 'Revenue, 30 days', value: '$184,200', change: '+6.2%', source: 'Stripe' }, { label: 'Runway', value: '21 months', source: 'Google Sheets' }],
  updates: [],
  sections: { needs: section(['Gmail', 'Slack', 'Linear']), schedule: section(['Google Calendar', 'Outlook']), inbox: section(['Gmail', 'Slack']), body: section(['WHOOP', 'Strava']), numbers: section(['Stripe', 'Google Sheets']), updates: section([]) },
};
const day = (offset: number) => { const d = new Date(now); d.setDate(d.getDate() + offset); return d.toLocaleDateString('en-CA'); };
const history = { sample: false, days: Array.from({ length: 30 }, (_, i) => ({ date: day(i - 29), recovery: Math.round(66 + Math.sin(i / 2.3) * 14 + Math.cos(i / 5) * 6), hrv: 52 + Math.round(Math.sin(i / 3) * 8), sleepMinutes: 400 + Math.round(Math.cos(i / 4) * 40) })) };
const prefs = {
  tint: 'graphite', ambient: true, taurus: true,
  profile: { name: '', tone: 'witty', greet: true, large: false },
  background: { kind: 'field', color: scheme === 'light' ? '#F4F2EC' : '#14161B', dim: 0, blur: 0, daylight: true },
  people: [{ id: 'p1', name: 'Sam Okafor', everyDays: 14 }],
  todos: [{ id: 't1', text: 'Send the board deck to Dana', done: false, at: iso(-60) }, { id: 't2', text: 'Book flights for the offsite', done: false, at: iso(-30) }],
  boards: [{ id: 'home', name: 'Home', widgets: [{ id: 'w1', type: 'brief', size: 'wide' }, { id: 'w2', type: 'needs', size: 'tall' }, { id: 'w3', type: 'schedule', size: 'tall' }] }],
};

// Waiting for your OK, shaped the way apps/server/src/actions makes them: a reply lasts 15 minutes, a purchase 10.
const reply = {
  id: '0b6f3c1e-1111-4000-8000-000000000001', kind: 'email.reply', app: 'Email', title: 'Reply to dana@example.com', to: 'dana@example.com',
  text: 'Thursday at 10 works. I’ll bring the revised board-seat language.', lines: [{ label: 'Subject', value: 'Re: Term sheet redlines' }, { label: 'From', value: 'Gmail, in the same thread' }],
  editable: true, from: 'ask', createdAt: at('09:47'), expiresAt: at('10:02'), state: 'pending', digest: 'digest-reply',
};
const lunch = {
  id: '0b6f3c1e-2222-4000-8000-000000000002', kind: 'food.order', app: 'Food', title: 'Order from Larkspur Kitchen', to: 'Larkspur Kitchen',
  purchase: { item: 'Harvest Bowl', place: 'Larkspur Kitchen', total: 'About $18.45' },
  lines: [{ label: 'Why', value: 'Your usual lunch, light because recovery is 64%.' }, { label: 'App', value: 'DoorDash' }],
  caution: 'No delivery app lets Taurus place an order. Approving opens DoorDash at Larkspur Kitchen, where you check the final total and tap Place order.',
  open: 'https://www.doordash.com/', editable: false, from: 'talk', createdAt: at('09:47'), expiresAt: at('09:57'), state: 'pending', digest: 'digest-lunch',
};
const ring = { id: '6f1c1d2e-0000-4000-8000-000000000001', title: 'Investor call', detail: 'Starts in 10 minutes.', reason: 'meeting', at: ringTime.toISOString(), state: 'ringing', channels: ['2 open screens'], url: 'https://meet.example.com/investors' };

// What Taurus did this morning (apps/server/src/activity.ts), for the Status window and the Bots page.
const morning = [
  { id: 1, at: at('09:46:12'), kind: 'read', state: 'done', text: 'Checking Gmail, Google Calendar and 3 more', ms: 900 },
  { id: 2, at: at('09:47:02'), kind: 'ai', state: 'done', text: 'Thinking with Claude', ms: 2400 },
  { id: 3, at: at('09:47:05'), kind: 'action', state: 'note', text: 'Waiting for your OK: Reply to dana@example.com' },
];

// ---------- The lamp job: five helpers on fictional shops ----------
// Shaped like apps/server/src/swarm.ts makes them (Scout n, its colour, "reading <host>", "$39.00: <line>").

const colours = ['#FF8A5B', '#5BC0FF', '#7BE08A', '#FFD25B', '#C79BFF'];
type Step = { doing: string; act?: string; state?: string; finding?: string; price?: number };
const scout = (n: number, time: string, step: Step) => ({
  id: `h${n}`, n, name: `Scout ${n}`, colour: colours[n - 1], label: `desk lamp on shop${n}.example.com`, host: `shop${n}.example.com`,
  url: `https://shop${n}.example.com/search?q=desk+lamp`, title: `Desk lamps · Shop ${n}`, state: 'working', moves: 3, at: at(time),
  point: { x: 220 + n * 60, y: 260 + n * 90 }, ...step,
});
// Each stage is what the server knows at that moment; the app turns the changes into each helper's steps.
const stages: Step[][] = [
  [1, 2, 3, 4, 5].map(n => ({ doing: `opening shop${n}.example.com`, act: 'look', state: 'opening' })),
  [1, 2, 3, 4, 5].map(n => ({ doing: `reading shop${n}.example.com`, act: 'read' })),
  [1, 2, 3, 4, 5].map(n => ({ doing: `searching shop${n}.example.com`, act: 'search' })),
  [1, 2, 3, 4, 5].map(n => ({ doing: `clicking shop${n}.example.com`, act: 'click' })),
  [1, 2, 3, 4, 5].map(n => ({ doing: n === 4 ? 'reading shop4.example.com' : `scrolling shop${n}.example.com`, act: n === 4 ? 'read' : 'scroll' })),
  [
    { doing: 'reading shop1.example.com', act: 'read' },
    { doing: 'found $39.00', state: 'done', price: 39, finding: '$39.00: LED desk lamp with a dimmer, matte black' },
    { doing: 'reading shop3.example.com', act: 'read' },
    { doing: 'clicking shop4.example.com', act: 'click' },
    { doing: 'reading shop5.example.com', act: 'read' },
  ],
];
const stageTimes = ['09:46:50', '09:46:58', '09:47:09', '09:47:18', '09:47:29', '09:47:41'];
const swarmAt = (i: number) => ({
  id: 'sw-lamps', job: 'Compare prices for a desk lamp', kind: 'prices', state: 'running', startedAt: at('09:46:48'), width: 800, height: 1000, parallel: 5,
  helpers: stages[i].map((step, k) => scout(k + 1, stageTimes[i], step)),
});
// What a helper's own browser shows: a plain fictional shop page.
const shopPage = (n: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000" font-family="Helvetica, Arial, sans-serif">
<rect width="800" height="1000" fill="#F6F5F1"/><rect width="800" height="86" fill="#1F2320"/><text x="36" y="55" font-size="28" fill="#F1F0E9">shop${n}.example.com</text>
<rect x="36" y="118" width="728" height="54" rx="27" fill="#FFFFFF" stroke="#D9D8D0"/><text x="64" y="153" font-size="24" fill="#62655C">desk lamp</text>
<text x="36" y="232" font-size="38" fill="#1F2320">Desk lamps</text>
${[0, 1, 2].map(r => `<rect x="36" y="${270 + r * 236}" width="196" height="196" rx="14" fill="#E4E2DA"/><path d="M${96} ${420 + r * 236} h76 M${134} ${420 + r * 236} v-86 l38 -34" stroke="#9C9A92" stroke-width="7" fill="none" stroke-linecap="round"/><circle cx="${176}" cy="${296 + r * 236}" r="20" fill="#9C9A92"/>
<text x="262" y="${318 + r * 236}" font-size="26" fill="#1F2320">${['LED desk lamp, matte black', 'Swing arm lamp, brass', 'Clip-on reading light'][r]}</text>
<text x="262" y="${362 + r * 236}" font-size="22" fill="#62655C">${['Dimmer, 3 colour temperatures', 'Steel and brass, E26 bulb', 'USB-C, 2 brightness levels'][r]}</text>
<text x="262" y="${420 + r * 236}" font-size="34" fill="#1F2320">$${(36 + n * 3 + r * 7).toFixed(2)}</text>`).join('')}</svg>`)}`;

// Bots the owner made (bots.ts keeps their profiles in localStorage as taurus-bots).
const madeBots = [
  { id: 'mine-inbox', name: 'Inbox Zero', roleId: 'inbox', job: 'Tell me what in my inbox needs a reply today', colour: '#F57EB6', face: { horn: 2, eyes: 0 } },
  { id: 'mine-ledger', name: 'Ledger', roleId: 'money', job: 'Watch revenue and spending, and flag anything odd', colour: '#9BE38A', face: { horn: 6, eyes: 3 } },
];

// ---------- The Brain: a folder of plain notes about a fictional founder ----------

// The map's layout is deterministic for this exact data (force-graph's seeded simulation): change a note or a link and
// look at the picture again, since a small change can tangle two groups.
const hubs = ['Me', 'Personality', 'Career', 'Projects', 'School', 'Friends', 'Family', 'Hobbies'];
const brainNotes: [string, string][] = [
  ['How I like to work', 'Personality'], ['Writing style', 'Personality'],
  ['Investors', 'Career'], ['Term sheet', 'Career'], ['Dana Whitfield', 'Career'], ['Board', 'Career'],
  ['Checkout redesign', 'Projects'], ['Q4 hiring plan', 'Projects'], ['Offsite', 'Projects'],
  ['Spanish lessons', 'School'], ['Statistics course', 'School'],
  ['Sam Okafor', 'Friends'], ['Priya Raman', 'Friends'], ['Book club', 'Friends'],
  ['Maya', 'Family'], ['Dad', 'Family'],
  ['Running', 'Hobbies'], ['Climbing', 'Hobbies'], ['Cooking', 'Hobbies'],
];
const brainFiles: [string, string][] = [['term-sheet-v3.pdf', 'Term sheet'], ['offsite-agenda.pdf', 'Offsite'], ['hiring-plan-q4.pdf', 'Q4 hiring plan']];
const brainGraph = {
  nodes: [
    ...hubs.map(t => ({ id: t, title: t, kind: 'hub', up: t === 'Me' ? undefined : 'Me', size: t === 'Me' ? 10 : 8 })),
    ...brainNotes.map(([t, up]) => ({ id: t, title: t, kind: 'note', up, size: 2.5 })),
    ...brainFiles.map(([f, up]) => ({ id: `file:${f}`, title: f, kind: 'file', up, size: 1.5 })),
    { id: 'Lisbon', title: 'Lisbon', kind: 'missing', size: 1 },
  ],
  links: [
    ...hubs.filter(t => t !== 'Me').map(t => ({ source: t, target: 'Me' })),
    ...brainNotes.map(([t, up]) => ({ source: t, target: up })),
    ...brainFiles.map(([f, up]) => ({ source: up, target: `file:${f}` })),
    { source: 'Dana Whitfield', target: 'Investors' }, { source: 'Term sheet', target: 'Investors' }, { source: 'Board', target: 'Term sheet' },
    { source: 'Priya Raman', target: 'Q4 hiring plan' }, { source: 'Offsite', target: 'Lisbon' }, { source: 'Sam Okafor', target: 'Climbing' },
  ],
};
const brainNote = (title: string) => ({ title, path: `${title}.md`, hub: hubs.includes(title), up: (brainGraph.nodes.find(n => n.id === title) as { up?: string } | undefined)?.up, tags: [], updated: iso(-90), body: `Notes about ${title}.\n`, links: [], files: [] });
const brainMemory = {
  picker: true, sharing: { on: false, url: 'http://127.0.0.1:8787/mcp', uses: 0 },
  core: [{ id: 'c-0a1b2c3d', text: 'Never book meetings before 9', kind: 'rule', at: iso(-900) }, { id: 'c-1a2b3c4d', text: 'Runs the company with Priya and Marcus', kind: 'fact', at: iso(-800) }],
  used: 68, budget: 3000, facts: 61, chars: 7480, report: '',
  stats: { questions: 9, factsSent: 31, charsSent: 2650, charsAll: 67320, last: { at: iso(-2), asked: 'what did dana ask for', facts: [{ id: 'Dana Whitfield#0', text: 'Leads the investors on the round. Prefers short emails.', from: 'note', where: 'Dana Whitfield' }], pool: 61, poolChars: 7480, sentChars: 52 } },
};

// Taurus's voices (apps/server/src/speech.ts), with the natural voice on and downloaded.
const voices = [
  ['am_michael', 'Michael', 'American', 'Male', 'Calm, low and steady.'], ['af_heart', 'Heart', 'American', 'Female', 'Warm and natural. Kokoro’s best.'],
  ['bm_george', 'George', 'British', 'Male', 'Butler energy.'], ['af_bella', 'Bella', 'American', 'Female', 'Bright and expressive.'],
  ['am_fenrir', 'Fenrir', 'American', 'Male', 'Deep, a little dramatic.'], ['bf_emma', 'Emma', 'British', 'Female', 'Clear and composed.'],
  ['am_puck', 'Puck', 'American', 'Male', 'Upbeat and quick.'], ['af_nicole', 'Nicole', 'American', 'Female', 'Soft and close.'],
  ['bm_fable', 'Fable', 'British', 'Male', 'A storyteller.'], ['af_aoede', 'Aoede', 'American', 'Female', 'Relaxed, conversational.'],
].map(([id, name, accent, gender, note]) => ({ id, name, accent, gender, note }));

// ---------- Answering every request ----------

const sse = (body: string, retry = 600_000) => ({ status: 200, headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }, body: `retry: ${retry}\n${body}` });
const ev = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

// hears: "Hey Taurus" and the double clap on, as the desktop app starts them (Voice.tsx readVoice). The browser's speech
// recognizer is swapped for one that never hears anything, so nothing opens the microphone or reaches a speech service.
interface Scene { clock?: Date; waiting?: unknown[]; ringing?: boolean; activity?: unknown[]; swarm?: boolean; hears?: boolean }

async function answer(page: Page, scene: Scene = {}) {
  const waiting = scene.waiting ?? [];
  // The clock starts at 9:48:00 (or 9:50:00) and runs: a frozen Date.now stalls debounced work (the Brain's map never
  // draws), and every picture shows minutes only. picture() checks the minute hasn't turned.
  await page.clock.install({ time: scene.clock ?? now });
  // How the app reads its own settings: dark, slate, the compact rail, Calendar on the right, the voice switches on.
  await page.addInitScript(([bots, hears, look]) => {
    try {
      const keep = localStorage.getItem('taurus-onboarded');
      localStorage.clear();
      localStorage.setItem('taurus-onboarded', keep ?? '1');
      localStorage.setItem('taurus-appearance', look);
      localStorage.setItem('taurus-palette', 'slate');
      localStorage.setItem('taurus-rail-expanded', 'false');
      localStorage.setItem('taurus-deck-panel', JSON.stringify('schedule'));
      localStorage.setItem('taurus-voice', JSON.stringify({ wake: Boolean(hears), speak: Boolean(hears), clap: Boolean(hears) }));
      localStorage.setItem('taurus-speech', JSON.stringify({ voice: 'am_michael', speed: 1 }));
      localStorage.setItem('taurus-bots', JSON.stringify(bots));
    } catch { /* storage blocked: the defaults are the same */ }
    // The same random numbers on every run (the Brain map's layout, Taurus's blinks), so a retake comes out the same.
    let seed = 20261103;
    Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    class Deaf { lang = ''; continuous = false; interimResults = false; onresult = null; onerror = null; onend = null; start() {} stop() {} abort() {} addEventListener() {} removeEventListener() {} }
    Object.assign(window, { SpeechRecognition: Deaf, webkitSpeechRecognition: Deaf });
    // The double clap only measures loudness; with no microphone here it simply stays quiet.
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('No microphone in the picture set', 'NotAllowedError'));
  }, [madeBots, scene.hears ?? false, scheme] as const);
  // Nothing leaves this machine: anything not on the dev server is refused.
  await page.route(url => url.hostname !== '127.0.0.1' && url.hostname !== 'localhost', r => r.abort());
  // Registered first, so matched last: anything not answered below is a 404, never the real server.
  const missed = new Set<string>();
  await page.route('**/api/**', r => { missed.add(`${r.request().method()} ${new URL(r.request().url()).pathname}`); return r.fulfill({ status: 404, json: { error: 'not in the picture set' } }); });
  await page.route('**/api/dashboard*', r => r.fulfill({ json: dashboard }));
  await page.route('**/api/prefs', r => r.fulfill({ json: r.request().method() === 'POST' ? r.request().postDataJSON() : prefs }));
  await page.route('**/api/history', r => r.fulfill({ json: history }));
  await page.route('**/api/approvals', r => r.fulfill({ json: { pending: waiting } }));
  await page.route('**/api/ask/warm', r => r.fulfill({ json: { ai: 'Claude' } }));
  await page.route('**/api/voice/presence', r => r.fulfill({ json: { ok: true } }));
  await page.route('**/api/phone', r => r.fulfill({ json: { settings: { leadMinutes: 10, escalateAfterSeconds: 60, vipSenders: ['dana@example.com'], quietStart: '22:30', quietEnd: '06:30', ringMeetings: true, ringVip: true }, channels: { screens: 2, ntfy: true, call: true }, ai: 'Claude', bound: '127.0.0.1', pairing: [], lanReady: false } }));
  await page.route('**/api/speech', r => r.fulfill({ json: { status: 'ready', progress: 1, on: true, voices } }));
  await page.route('**/api/ring/stream', r => r.fulfill(sse((scene.ringing ? ev('ring', ring) : ': idle\n\n') + waiting.map(p => ev('approval', p)).join(''))));
  await page.route('**/api/activity/stream', r => r.fulfill(sse(ev('hello', scene.activity ?? morning))));
  await page.route('**/api/browser/stream', r => r.fulfill(sse(': idle\n\n')));
  // The lamp job streams in stage by stage, one connection each, so every helper's steps are recorded in order.
  let served = 0;
  await page.route('**/api/swarm/stream', r => {
    if (!scene.swarm) return r.fulfill(sse(': idle\n\n'));
    const i = Math.min(served++, stages.length - 1), last = i === stages.length - 1;
    const frames = last ? [1, 3, 4, 5].map(n => ev('frame', { id: `h${n}`, frame: shopPage(n) })).join('') : '';
    return r.fulfill(sse(ev('swarm', swarmAt(i)) + frames, last ? 600_000 : 60));
  });
  await page.route('**/api/brain', r => r.fulfill({ json: { graph: brainGraph, suggestions: [{ id: 's-0a1b2c3d', fact: 'Prefers investor calls before noon', note: 'How I like to work', at: iso(-6) }], added: 0, folder: '~/.taurus/brain' } }));
  await page.route('**/api/brain/note?**', r => r.fulfill({ json: { note: brainNote(new URL(r.request().url()).searchParams.get('title') ?? '') } }));
  await page.route('**/api/brain/memory', r => r.fulfill({ json: brainMemory }));
  // The Brain's portrait (December 19, 2026): none written yet for the sample founder.
  await page.route('**/api/portrait', r => r.fulfill({ json: { portrait: null, facts: 0 } }));
  return {
    missed,
    swarmDone: () => expect.poll(() => served, { message: 'every stage of the lamp job was streamed' }).toBeGreaterThanOrEqual(stages.length),
  };
}

// ---------- Taking a picture ----------

// A click that leaves no hover or focus behind (React listens for click events on the root).
const tap = (l: Locator) => l.dispatchEvent('click');

type Clip = { x: number; y: number; width: number; height: number };
async function picture(page: Page, name: string, missed: Set<string>, { clock = now, clip }: { clock?: Date; clip?: Clip } = {}) {
  // Back to the scene's minute, so a slow machine can't carry the clock into the next one while the page settles.
  await page.clock.setSystemTime(clock);
  // Nothing half-loaded, no error, no stand-in data.
  await expect(page.getByText('Sample', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Not connected yet|Request failed|not in the picture set|isn’t running|Can’t reach your Mac|can’t hear you|Listening stopped|microphone is blocked/)).toHaveCount(0);
  await expect(page.getByText('Problem', { exact: true })).toHaveCount(0);
  await expect(page.locator('.banner-problem')).toHaveCount(0);
  await page.evaluate(async () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    await document.fonts.ready;
    await Promise.all([...document.images].map(i => i.decode().catch(() => undefined)));
  });
  // Still means two identical frames in a row; CSS animations and transitions are finished for the picture itself.
  let last = null as Buffer | null, same = false, tries = 0;
  const started = Date.now();
  for (let i = 0; i < 60 && !same; i++) {
    tries++;
    const frame = await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css', clip });
    same = Boolean(last?.equals(frame));
    last = frame;
    if (!same) await page.waitForTimeout(120);
  }
  console.log(`${name}: settled after ${tries} frames, ${Date.now() - started} ms`);
  expect(same, `${name}: the page kept moving`).toBe(true);
  const minute = clock.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
  expect(await page.evaluate(() => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })), `${name}: the clock moved past ${minute}`).toBe(minute);
  await page.screenshot({ path: join(out, `${name}.png`), type: 'png', animations: 'disabled', caret: 'hide', clip });
  if (missed.size) console.log(`${name}: answered with 404: ${[...missed].join(', ')}`);
}

test.beforeAll(() => mkdirSync(out, { recursive: true }));
test.beforeEach(() => test.setTimeout(60_000));

// ---------- Desktop, 1440x900 ----------

// The hero: you asked in the chat bar; the answer and the exact reply wait above it, nothing sent.
test('deck-approval: the reply to Dana, drafted and waiting on Home', async ({ page }) => {
  const { missed } = await answer(page, { hears: true });
  await page.route('**/api/ask', r => r.fulfill({ json: { provider: 'Claude', text: 'Drafted. It goes to Dana in the same Gmail thread once you approve.', proposals: [reply] } }));
  await page.goto('/');
  const box = page.getByRole('textbox', { name: 'Message Taurus' });
  await box.fill('Tell Dana Thursday at 10 works and I’ll bring the board-seat language');
  await box.press('Enter');
  const card = page.getByRole('article', { name: reply.title });
  await expect(card.getByText(reply.text)).toBeVisible();
  for (const name of ['Approve and send', 'Edit', 'Decline']) await expect(card.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(card.getByText('14 minutes left')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Waiting for your OK' })).toHaveCount(0);
  await picture(page, 'deck-approval', missed);
});

// The same reply waiting in the tray instead of the conversation. Not used by the site; kept as a fallback if the chat
// panel changes. Saved as deck-approval-tray.png, which the convert commands above leave alone.
test('deck-approval-tray: the same reply in the Waiting for your OK tray', async ({ page }) => {
  const { missed } = await answer(page, { waiting: [reply], hears: true });
  await page.goto('/');
  const tray = page.getByRole('complementary', { name: 'Waiting for your OK' });
  const card = tray.getByRole('article', { name: reply.title });
  await expect(card.getByText(reply.text)).toBeVisible();
  await expect(card.getByText('14 minutes left')).toBeVisible();
  for (const name of ['Approve and send', 'Edit', 'Decline']) await expect(card.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Good morning.');
  await expect(page.getByRole('list', { name: 'What Taurus did last' })).toContainText('Waiting for your OK: Reply to dana@example.com');
  await picture(page, 'deck-approval-tray', missed);
});

test('deck-bots: five helpers around Taurus, the Agents window on one of them', async ({ page }) => {
  const { missed, swarmDone } = await answer(page, { swarm: true, hears: true, activity: [
    { id: 11, at: at('09:46:40'), kind: 'ai', state: 'done', text: 'Thinking with Claude', ms: 1800, by: 'taurus' },
    { id: 12, at: at('09:46:45'), kind: 'tool', state: 'running', text: 'Sending 5 helpers: Compare prices for a desk lamp', by: 'taurus' },
  ] });
  await page.goto('/');
  await swarmDone();
  const ringOf = page.getByRole('group', { name: '5 bots working' });
  await expect(ringOf.getByRole('button', { name: /^Scout \d/ })).toHaveCount(5);
  await expect(page.getByRole('button', { name: /^Scout 2, Done/ })).toBeVisible();
  await tap(page.getByRole('button', { name: /^Scout 3, Working/ }));
  const agents = page.getByRole('region', { name: 'Agents' });
  await expect(agents.getByRole('group')).toHaveAccessibleName(/^Scout 3,/);
  await expect(agents.getByRole('img', { name: 'What Scout 3 sees on shop3.example.com' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'What Scout 3 is thinking' })).toContainText('reading shop3.example.com');
  await picture(page, 'deck-bots', missed);
});

test('bots: the Bots tab on a helper, its steps and what it found', async ({ page }) => {
  const { missed, swarmDone } = await answer(page, { swarm: true, hears: true, activity: [
    { id: 11, at: at('09:46:40'), kind: 'ai', state: 'done', text: 'Thinking with Claude', ms: 1800, by: 'taurus' },
    { id: 12, at: at('09:46:45'), kind: 'tool', state: 'running', text: 'Sending 5 helpers: Compare prices for a desk lamp', by: 'taurus' },
  ] });
  await page.goto('/#bots/h-h2');
  await swarmDone();
  const list = page.getByRole('navigation', { name: 'Bots' });
  await expect(list.getByRole('link', { name: /^Scout 2/ })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Scout 2', level: 1 })).toBeVisible();
  const log = page.getByRole('log', { name: 'Everything Scout 2 did' });
  await expect(log).toContainText('$39.00: LED desk lamp with a dimmer, matte black');
  await expect(log).toContainText('scrolling shop2.example.com');
  await picture(page, 'bots', missed);
});

test('brain: the map of plain notes', async ({ page }) => {
  const { missed } = await answer(page, { hears: true });
  await page.goto('/#brain');
  await expect(page.getByRole('heading', { name: 'Brain', level: 1 })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Brain graph: 27 notes, \d+ facts and 3 files/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Taurus learned one thing. Add it to your Brain?' })).toBeVisible();
  await picture(page, 'brain', missed);
});

test('voice: Settings, Personalize, Voice and Taurus’s voice', async ({ page }) => {
  // Scrolled, the sticky top bar runs over the sticky Settings list, so the page is laid out in a tall window instead and
  // the picture is a 1440x900 piece of it, from just above Voice.
  await page.setViewportSize({ width: 1440, height: 2600 });
  const { missed } = await answer(page, { hears: true });
  await page.goto('/#look');
  await expect(page.getByRole('heading', { name: 'Personalize', level: 1 })).toBeVisible();
  const voice = page.getByRole('group', { name: 'Voice', exact: true });
  await expect(voice.getByRole('checkbox', { name: /Hey Taurus/ })).toBeChecked();
  const kokoro = page.getByRole('group', { name: 'Taurus’s voice' });
  await expect(kokoro.getByText('Ready', { exact: true })).toBeVisible();
  await expect(kokoro.getByRole('radio', { name: /Michael/ })).toBeChecked();
  const top = Math.round((await voice.boundingBox())!.y) - 28;
  await picture(page, 'voice', missed, { clip: { x: 0, y: top, width: 1440, height: 900 } });
});

test('ring: the desktop ring screen', async ({ page }) => {
  const { missed } = await answer(page, { clock: ringTime, ringing: true, hears: true });
  await page.goto('/');
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByRole('heading', { name: ring.title })).toBeVisible();
  await expect(dialog.getByText('Starts in 10 minutes.')).toBeVisible();
  await expect(dialog.getByText('9:50 AM')).toBeVisible();
  await picture(page, 'ring', missed, { clock: ringTime });
});

// ---------- Phone, 390x844 ----------

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

  test('phone-deck: Home on a phone', async ({ page }) => {
    const { missed } = await answer(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Good morning.');
    await expect(page.getByRole('list', { name: 'What Taurus did last' })).toContainText('Thinking with Claude');
    await picture(page, 'phone-deck', missed);
  });

  test('phone-approval: lunch picked, waiting for one tap', async ({ page }) => {
    const { missed } = await answer(page, { waiting: [lunch] });
    await page.goto('/');
    const card = page.getByRole('complementary', { name: 'Waiting for your OK' }).getByRole('article', { name: lunch.title });
    await expect(card.getByText('Harvest Bowl')).toBeVisible();
    await expect(card.getByText('About $18.45')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Approve', exact: true })).toBeInViewport();
    await expect(card.getByRole('button', { name: 'Decline', exact: true })).toBeInViewport();
    await picture(page, 'phone-approval', missed);
  });

  test('phone-ring: the ring screen on a phone', async ({ page }) => {
    const { missed } = await answer(page, { clock: ringTime, ringing: true });
    await page.goto('/');
    await expect(page.getByRole('alertdialog').getByRole('heading', { name: ring.title })).toBeVisible();
    await picture(page, 'phone-ring', missed, { clock: ringTime });
  });
});

