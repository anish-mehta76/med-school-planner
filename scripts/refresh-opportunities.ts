/**
 * Refreshes the program lists behind the Awards and Internships pages.
 *
 *   npm run refresh-opportunities
 *
 * 1. Rechecks every hand-checked award, scholarship and internship: fetches its source
 *    pages and notes pages that are gone, newly posted dates, and a next cycle going up.
 *    It never edits the hand-checked facts; the app shows a "recheck" note instead.
 * 2. Lists NSF REU sites relevant to pre-health students from NSF's public Award Search
 *    API (no key needed), each with the site's own page from NSF's abstract.
 *
 * Both steps use free public pages and APIs; nothing here needs a paid key.
 *
 * Output: src/data/opportunityRefresh.json (public data, safe to commit), plus a run report
 * in reports/ (kept out of git). The twice-weekly GitHub Action
 * (.github/workflows/refresh-opportunities.yml) runs this and commits the JSON.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { AWARD_CATALOG } from '../src/data/awardCatalog';
import { INTERNSHIP_CATALOG } from '../src/data/internshipCatalog';
import { type CatalogEntry } from '../src/data/catalog';
import {
  EMPTY_REFRESH,
  findDates,
  htmlToText,
  reuFromNsf,
  updateWatch,
  type NsfAward,
  type RefreshFile,
  type ReuSite,
  type SourceCheck,
} from '../src/engine/refresh';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'src/data/opportunityRefresh.json');
const GAP_MS = 500;
const UA = 'Mozilla/5.0 (compatible; MedSchoolPlanner-OpportunityRefresh/1.0)';
const today = new Date().toISOString().slice(0, 10);

try {
  process.loadEnvFile(join(root, '.env'));
} catch {
  // No .env: fall back to the environment.
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const prev: RefreshFile = existsSync(OUT) ? { ...EMPTY_REFRESH, ...JSON.parse(readFileSync(OUT, 'utf8')) } : EMPTY_REFRESH;

/** Fetches a page's text, politely; null text when it can't be read. */
async function getPage(url: string): Promise<{ status: number | null; text: string | null }> {
  await sleep(GAP_MS);
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' }, redirect: 'follow', signal: AbortSignal.timeout(25_000) });
    const type = res.headers.get('content-type') ?? '';
    const text = res.ok && /html|text/.test(type) ? htmlToText(await res.text()) : null;
    return { status: res.status, text };
  } catch {
    return { status: null, text: null };
  }
}

// ── 1. Recheck hand-checked entries ───────────────────────────────────────

const entries: CatalogEntry[] = [...AWARD_CATALOG, ...INTERNSHIP_CATALOG];
const pages = new Map<string, SourceCheck>();
console.log(`Rechecking ${entries.length} programs…`);
for (const url of new Set(entries.flatMap((e) => e.sourceUrls))) {
  const { status, text } = await getPage(url);
  pages.set(url, { url, status, upcoming: text ? findDates(text).filter((d) => d >= today) : [] });
}
const watch: RefreshFile['watch'] = {};
for (const e of entries) watch[e.id] = updateWatch(prev.watch[e.id], e, e.sourceUrls.map((u) => pages.get(u)!), today);

// ── 2. NSF REU sites ──────────────────────────────────────────────────────

async function nsfReuSites(): Promise<ReuSite[] | null> {
  const [m, d, y] = [today.slice(5, 7), today.slice(8, 10), today.slice(0, 4)];
  const sites: ReuSite[] = [];
  for (let offset = 1; offset < 5000; offset += 25) {
    await sleep(GAP_MS);
    const url = `https://api.nsf.gov/services/v1/awards.json?keyword=%22REU%20Site%22&expDateStart=${m}/${d}/${y}&rpp=25&offset=${offset}`;
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`NSF returned ${res.status}`);
      const body = (await res.json()) as { response: { award?: NsfAward[]; metadata?: { totalCount?: number } } };
      const page = body.response.award ?? [];
      for (const a of page) {
        const s = reuFromNsf(a);
        if (s) sites.push(s);
      }
      if (page.length < 25 || offset + 25 > (body.response.metadata?.totalCount ?? 0)) break;
    } catch (err) {
      console.warn(`NSF REU list: ${(err as Error).message}. Keeping the last list.`);
      return null;
    }
  }
  return [...new Map(sites.map((s) => [s.id, s])).values()].sort((a, b) => a.state.localeCompare(b.state) || a.host.localeCompare(b.host));
}

console.log('Listing NSF REU sites…');
const freshReu = await nsfReuSites();
const reuSites = freshReu ?? prev.reuSites;

// Earlier versions could add web-search finds here (a paid API step, now removed). Keep any
// already in the file until their deadline passes.
const leads = prev.leads.filter((l) => !l.deadline || l.deadline >= today);
const leadsCheckedOn = prev.leadsCheckedOn;

// ── Write ─────────────────────────────────────────────────────────────────

const out: RefreshFile = { refreshedAt: today, watch, reuCheckedOn: freshReu ? today : prev.reuCheckedOn, reuSites, leadsCheckedOn, leads };
writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);

const name = (id: string) => entries.find((e) => e.id === id)?.name ?? id;
const flagged = Object.entries(watch).filter(([, w]) => w.broken || w.nextCycle || w.changedOn === today);
const unreachable = [...pages.values()].filter((p) => p.status === null || p.status >= 400);
const report = [
  `# Opportunity refresh, ${today}`,
  '',
  `Rechecked ${entries.length} programs (${pages.size} pages). ${unreachable.length} pages couldn't be read.`,
  `NSF REU sites: ${freshReu ? `${reuSites.length} relevant active sites.` : `NSF unavailable; kept ${reuSites.length} from ${prev.reuCheckedOn ?? 'never'}.`}`,
  '',
  '## Programs to recheck',
  ...(flagged.length
    ? flagged.map(([id, w]) => `- ${name(id)}: ${w.broken ? 'pages gone' : w.changedOn === today ? `new dates ${w.added?.join(', ')}` : 'deadline passed; page shows upcoming dates'} (${w.sources.map((s) => s.url).join(', ')})`)
    : ['- None.']),
  '',
  '## Pages that could not be read',
  ...(unreachable.length ? unreachable.map((p) => `- ${p.url} (${p.status ?? 'no response'})`) : ['- None.']),
  '',
  '## Needs your decision',
  ...(flagged.length ? ['- Update the hand-checked entries above in src/data/awardCatalog.ts or internshipCatalog.ts after rechecking their pages.'] : []),
  ...(!flagged.length ? ['- Nothing this run.'] : []),
  '',
].join('\n');
mkdirSync(join(root, 'reports'), { recursive: true });
writeFileSync(join(root, `reports/${today}-opportunity-refresh.md`), report);
console.log(report);
