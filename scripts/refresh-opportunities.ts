/**
 * Refreshes the program lists behind the Awards and Internships pages.
 *
 *   npm run refresh-opportunities            # all three steps below
 *   npm run refresh-opportunities -- --no-leads
 *
 * 1. Rechecks every hand-checked award, scholarship and internship: fetches its source
 *    pages and notes pages that are gone, newly posted dates, and a next cycle going up.
 *    It never edits the hand-checked facts; the app shows a "recheck" note instead.
 * 2. Lists NSF REU sites relevant to pre-health students from NSF's public Award Search
 *    API (no key needed), each with the site's own page from NSF's abstract.
 * 3. With ANTHROPIC_API_KEY set, searches the web for scholarships, research grants,
 *    fellowships and summer research programs not on the lists yet (once a week, or
 *    LEADS_EVERY_DAYS). Each find is kept only if its own page names it, and its deadline
 *    only if that date is on the page. The app labels these "Found automatically".
 *
 * Output: src/data/opportunityRefresh.json (public data, safe to commit), plus a run report
 * in reports/ (kept out of git). The twice-weekly GitHub Action
 * (.github/workflows/refresh-opportunities.yml) runs this and commits the JSON.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { AWARD_CATALOG } from '../src/data/awardCatalog';
import { INTERNSHIP_CATALOG } from '../src/data/internshipCatalog';
import { INTERESTS, norm, type CatalogEntry } from '../src/data/catalog';
import {
  checkLead,
  daysBetween,
  EMPTY_REFRESH,
  findDates,
  htmlToText,
  reuFromNsf,
  updateWatch,
  type Lead,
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
const noLeads = process.argv.includes('--no-leads');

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

// ── 3. New scholarships, grants and programs (Claude + web search) ────────

const LEAD_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['leads'],
  properties: {
    leads: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'host', 'kind', 'url', 'description', 'deadline', 'amount', 'amountNote', 'eligibility', 'interests', 'classYears', 'citizenship', 'location'],
        properties: {
          name: { type: 'string' },
          host: { type: 'string', description: 'Who runs or funds it' },
          kind: { type: 'string', enum: ['scholarship', 'research-grant', 'fellowship', 'summer-research'] },
          url: { type: 'string', description: "The program's own official page (not an aggregator)" },
          description: { type: 'string', description: 'One or two plain sentences, only what the official page says' },
          deadline: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }], description: 'Next application deadline as YYYY-MM-DD, only if the official page states it; else null' },
          amount: { anyOf: [{ type: 'integer' }, { type: 'null' }], description: 'Dollar amount per year or award, if stated' },
          amountNote: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          eligibility: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          interests: { type: 'array', items: { type: 'string', enum: INTERESTS } },
          classYears: { type: 'array', items: { type: 'string', enum: ['first-year', 'sophomore', 'junior', 'senior', 'graduating'] } },
          citizenship: { anyOf: [{ type: 'string', enum: ['any', 'us-pr', 'us-only'] }, { type: 'null' }] },
          location: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'City and state for in-person summer programs' },
        },
      },
    },
  },
} as const;

const AGGREGATORS = ['fastweb.com', 'scholarships.com', 'niche.com', 'bold.org', 'scholarshipowl.com', 'unigo.com', 'chegg.com', 'cappex.com', 'collegexpress.com', 'goingmerry.com', 'reddit.com'];

type RawLead = Omit<Lead, 'id' | 'foundOn' | 'deadline' | 'amount' | 'amountNote' | 'eligibility' | 'citizenship' | 'location'> & {
  deadline: string | null;
  amount: number | null;
  amountNote: string | null;
  eligibility: string | null;
  citizenship: Lead['citizenship'] | null;
  location: string | null;
};

async function searchLeads(known: string[]): Promise<RawLead[]> {
  const client = new Anthropic();
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: 'user',
      content: `Find up to 15 current opportunities for US undergraduates headed toward medicine, biomedical research or public health that are NOT in the list below. Cover a mix of:
- national scholarships (merit, need-based, STEM, pre-health, first-generation, and scholarships for students from underrepresented groups),
- research grants and fellowships an undergraduate applies for directly,
- paid summer research programs (medical schools, cancer centers, NIH and other federal labs, public health schools).

Rules:
- Use only each program's own official page as the url, never a scholarship aggregator or news article. Open the page to confirm it is current.
- Report only facts the official page states. If the page doesn't give the next deadline as a full date, set deadline to null. Don't estimate.
- Skip programs whose next cycle already closed with no new dates posted, and anything limited to one college's own students.
- Today is ${today}.

Already listed (skip these): ${known.join('; ')}`,
    },
  ];
  for (let turn = 0; turn < 6; turn++) {
    const res = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high', format: { type: 'json_schema', schema: LEAD_SCHEMA } },
      tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 25, blocked_domains: AGGREGATORS }],
      messages,
    });
    if (res.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: res.content });
      continue;
    }
    if (res.stop_reason === 'refusal') throw new Error('the search was declined');
    const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return (JSON.parse(text) as { leads: RawLead[] }).leads;
  }
  throw new Error('the search did not finish');
}

let leads = prev.leads.filter((l) => !l.deadline || l.deadline >= today);
let leadsCheckedOn = prev.leadsCheckedOn;
let leadNote = 'Skipped (--no-leads).';
const every = Number(process.env.LEADS_EVERY_DAYS ?? 7);
if (!noLeads && !process.env.ANTHROPIC_API_KEY) leadNote = 'Skipped: set ANTHROPIC_API_KEY to search for new scholarships, grants and programs.';
else if (!noLeads && leadsCheckedOn && daysBetween(leadsCheckedOn, today) < every) leadNote = `Skipped: last search was ${leadsCheckedOn} (runs every ${every} days).`;
else if (!noLeads) {
  const known = [...entries.map((e) => e.name), ...leads.map((l) => l.name)];
  console.log('Searching for new scholarships, grants and programs…');
  try {
    const raw = await searchLeads(known);
    let kept = 0;
    for (const r of raw) {
      const id = `found-${norm(r.name).replace(/ /g, '-').slice(0, 60)}`;
      if (known.some((k) => norm(k) === norm(r.name)) || leads.some((l) => l.id === id)) continue;
      if (AGGREGATORS.some((d) => new URL(r.url).hostname.endsWith(d))) continue;
      const { status, text } = await getPage(r.url);
      if (!text || status === null || status >= 400) continue;
      const lead: Lead = {
        ...r,
        id,
        foundOn: today,
        deadline: r.deadline ?? undefined,
        amount: r.amount ?? undefined,
        amountNote: r.amountNote ?? undefined,
        eligibility: r.eligibility ?? undefined,
        citizenship: r.citizenship ?? undefined,
        location: r.location ?? undefined,
        interests: r.interests.filter((i) => INTERESTS.includes(i)),
      };
      const checked = checkLead(lead, text);
      if (checked) {
        leads.push(checked);
        kept++;
      }
    }
    leadsCheckedOn = today;
    leadNote = `Found ${raw.length}; kept ${kept} whose own page names them.`;
  } catch (err) {
    leadNote = `Search failed: ${err instanceof Anthropic.APIError ? `API error ${err.status}` : (err as Error).message}. Kept the earlier finds.`;
  }
}
leads = leads.sort((a, b) => a.name.localeCompare(b.name));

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
  `New finds: ${leadNote} ${leads.length} in the list now.`,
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
  ...(leads.filter((l) => l.foundOn === today).map((l) => `- New find to review: ${l.name} (${l.url}). Move it into the hand-checked list if it holds up.`)),
  ...(!flagged.length && !leads.some((l) => l.foundOn === today) ? ['- Nothing this run.'] : []),
  '',
].join('\n');
mkdirSync(join(root, 'reports'), { recursive: true });
writeFileSync(join(root, `reports/${today}-opportunity-refresh.md`), report);
console.log(report);
