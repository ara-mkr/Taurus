import type { ServerResponse } from 'node:http';
import { join as joinActivity } from './activity.ts';
import { join as joinBrowser } from './browser.ts';
import { join as joinRing } from './ring.ts';
import { join as joinSwarm } from './swarm.ts';

// Where a stream sends an event: its name, and its data already turned into JSON. The ring, activity, browser and swarm
// modules each keep a set of these, so their own routes and the one stream below share every event, the catch-up a
// new watcher gets, and the count of who is watching.
export type Sink = (event: string, json: string) => void;

// One Server-Sent Event; 'message' is EventSource's unnamed kind.
const sse = (event: string, json: string) => `${event === 'message' ? '' : `event: ${event}\n`}data: ${json}\n\n`;

// The other streams' event names on this one. The ring stream's (ring, approval, window, window-closed, go, voice and
// the rest) stay as they are.
const activityNames: Record<string, string> = { hello: 'activity-hello', message: 'activity' };
const browserNames: Record<string, string> = { message: 'browser' };
const swarmNames: Record<string, string> = { helper: 'swarm-helper', frame: 'swarm-frame' };

// The web app's one stream (December 18, 2026, the owner: "make sure all the parts of the taurus app is incredibly
// snappy"). The server speaks HTTP/1.1, where Chromium opens at most six connections to one host. The app held five
// streams open, so every other request queued for the sixth and a quick one waited about 3 s behind a slow one. This
// carries all five, and counts once everywhere: one ring screen, one browser watcher, one swarm watcher. The old
// routes stay for the desktop app, the phone and pages saved before this.
export function events(res: ServerResponse) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  res.write(': connected\n\n');
  const renamed = (names: Record<string, string>): Sink => (event, json) => { res.write(sse(names[event] ?? event, json)); };
  const leave = [joinRing((event, json) => { res.write(sse(event, json)); }), joinActivity(renamed(activityNames)), joinBrowser(renamed(browserNames)), joinSwarm(renamed(swarmNames))];
  const heartbeat = setInterval(() => res.write(': beat\n\n'), 25_000);
  res.on('close', () => { clearInterval(heartbeat); for (const stop of leave) stop(); });
}
