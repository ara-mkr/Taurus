import { api, HttpError } from './store.ts';
import type { JobWatch } from './types.ts';

const boards = {
  greenhouse: { name: 'Greenhouse', hosts: ['boards.greenhouse.io', 'job-boards.greenhouse.io'] },
  lever: { name: 'Lever', hosts: ['jobs.lever.co'], apiHost: 'api.lever.co' },
  'lever-eu': { name: 'Lever EU', hosts: ['jobs.eu.lever.co'], apiHost: 'api.eu.lever.co' },
  ashby: { name: 'Ashby', hosts: ['jobs.ashbyhq.com'] },
} as const;

type Provider = keyof typeof boards;
const providers = Object.keys(boards) as Provider[];
const boardPattern = /^(greenhouse|lever|lever-eu|ashby):([a-z0-9_-]{1,60})$/i;

function boardKey(value: string): string | undefined {
  const short = boardPattern.exec(value);
  if (short) return `${short[1].toLowerCase()}:${short[2]}`;
  const url = webUrl(value);
  if (!url) return;
  const provider = providers.find(key => boards[key].hosts.some(host => host === url.hostname));
  const slug = /^\/([a-z0-9_-]{1,60})(?:\/|$)/i.exec(url.pathname)?.[1];
  if (provider && slug) return `${provider}:${slug}`;
}

function webUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string') return;
  const url = URL.parse(value);
  if (url?.protocol === 'https:' && !url.port && !url.username && !url.password) return url;
}

function words(value: string) {
  return value.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim().replace(/\b(?:internships?|interns)\b/g, 'intern');
}

export function cleanJobWatch(input: Partial<JobWatch> | undefined): JobWatch {
  const entries = Array.isArray(input?.boards) ? input.boards : [];
  const roles = Array.isArray(input?.roles) ? input.roles : [];
  if (entries.length < 1 || entries.length > 10) throw new HttpError(400, 'Enter one to ten job boards.');
  if (roles.length < 1 || roles.length > 12) throw new HttpError(400, 'Enter one to twelve role phrases.');
  const keys = entries.map(value => typeof value === 'string' && value.length <= 300 ? boardKey(value.trim()) : undefined);
  if (keys.some(key => !key)) throw new HttpError(400, 'Use a Greenhouse, Lever or Ashby job-board link.');
  if (roles.some(role => typeof role !== 'string' || role.length > 80 || !words(role))) {
    throw new HttpError(400, 'Enter a role phrase of up to 80 characters on each line.');
  }
  return { boards: [...new Set(keys.filter((key): key is string => Boolean(key)))], roles: [...new Set(roles.map(role => role.trim()))] };
}

interface Job {
  key: string;
  title: string;
  location?: string;
  board: string;
  url: string;
}

interface GreenhouseJob { id?: number; title?: string; location?: { name?: string } }
interface LeverJob { text?: string; hostedUrl?: string; categories?: { location?: string; commitment?: string } }
interface AshbyJob { title?: string; jobUrl?: string; location?: string; isListed?: boolean; employmentType?: string }

const label = (value: unknown, limit: number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '';

// Only use stable links on the provider's own listing host.
function listingUrl(value: unknown, hostname: string, slug: string) {
  const url = webUrl(value);
  const path = url?.pathname.split('/').filter(Boolean);
  if (url?.hostname !== hostname || path?.length !== 2 || path[0].toLowerCase() !== slug.toLowerCase() ||
      !/^[a-z0-9_-]{1,120}$/i.test(path[1])) return;
  return `https://${hostname}/${slug}/${path[1]}`;
}

async function readBoard(key: string, phrases: string[]): Promise<Job[]> {
  const [provider, slug] = key.split(':') as [Provider, string];
  const options = { redirect: 'error' } as const;
  const jobs: Job[] = [];
  const add = (titleValue: unknown, locationValue: unknown, url: string | undefined, type?: unknown) => {
    const title = label(titleValue, 180);
    const location = label(locationValue, 120);
    const fields = [title, label(type, 50)].map(value => ` ${words(value)} `);
    if (url && title && phrases.some(phrase => fields.some(field => field.includes(` ${phrase} `)))) {
      jobs.push({ key: `job:${url}`, title, location, board: `${slug} · ${boards[provider].name}`, url });
    }
  };
  if (provider === 'greenhouse') {
    const result = await api<{ jobs: GreenhouseJob[] }>(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`, options);
    for (const job of result.jobs) {
      const id = job?.id;
      if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) add(job.title, job.location?.name, `https://job-boards.greenhouse.io/${slug}/jobs/${id}`);
    }
  } else if (provider === 'lever' || provider === 'lever-eu') {
    const board = boards[provider];
    const result = await api<LeverJob[]>(`https://${board.apiHost}/v0/postings/${slug}?mode=json`, options);
    for (const job of result) add(job?.text, job?.categories?.location, listingUrl(job?.hostedUrl, board.hosts[0], slug), job?.categories?.commitment);
  } else {
    const result = await api<{ jobs: AshbyJob[] }>(`https://api.ashbyhq.com/posting-api/job-board/${slug}`, options);
    for (const job of result.jobs) {
      if (job?.isListed !== false) add(job?.title, job?.location, listingUrl(job?.jobUrl, 'jobs.ashbyhq.com', slug), job?.employmentType);
    }
  }
  return jobs;
}

export async function findJobs(watch: JobWatch) {
  const phrases = watch.roles.map(words);
  const results = await Promise.allSettled(watch.boards.map(key => readBoard(key, phrases)));
  const jobs = new Map<string, Job>();
  const errors: string[] = [];
  let checked = 0;
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      checked++;
      for (const job of result.value) jobs.set(job.key, job);
    } else {
      const status = result.reason instanceof HttpError ? ` (HTTP ${result.reason.status})` : '';
      errors.push(`Couldn’t read ${watch.boards[i]}${status}.`);
    }
  });
  return { jobs: [...jobs.values()], checked, errors };
}
