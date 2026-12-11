import type { ClassYear, Citizenship, Interest, Region } from '../types';
import { norm, type CatalogEntry } from '../data/catalog';
import type { CatalogAward } from '../data/awardCatalog';
import type { CatalogInternship } from '../data/internshipCatalog';

/**
 * Pure helpers for the opportunity refresher (scripts/refresh-opportunities.ts),
 * which rechecks the built-in program lists, pulls NSF REU sites, and (with an API
 * key) looks for new scholarships, grants and research programs. Nothing here
 * changes a hand-checked entry: it only flags pages to recheck and adds clearly
 * labeled "found automatically" entries next to them.
 */

// ── Saved refresh data (src/data/opportunityRefresh.json) ─────────────────

/** What the last checks of one source page found. */
export interface SourceCheck {
  url: string;
  /** HTTP status, or null when the page couldn't be reached. */
  status: number | null;
  /** Full dates on the page that are today or later (YYYY-MM-DD). */
  upcoming: string[];
}

/** Recheck of one hand-checked program's source pages. */
export interface EntryWatch {
  checkedOn: string;
  sources: SourceCheck[];
  /** Every source page is gone (404/410). */
  broken?: boolean;
  /** The listed deadline is past (or missing) but the pages show upcoming dates. */
  nextCycle?: boolean;
  /** When new upcoming dates last appeared, and which. */
  changedOn?: string;
  added?: string[];
}

/** An NSF-funded REU site, from the NSF Award Search API. */
export interface ReuSite {
  id: string;
  title: string;
  host: string;
  city: string;
  state: string;
  pi: string;
  /** The site's own page, as given in NSF's award abstract. */
  url?: string;
  nsfUrl: string;
  /** "2027-2029" when the abstract says which summers. */
  summers?: string;
  students?: number;
  /** Applications go through NSF ETAP. */
  etap: boolean;
  interests: Interest[];
  region: Region;
  endsOn: string;
}

export type LeadKind = 'scholarship' | 'research-grant' | 'fellowship' | 'summer-research';

/** A program found by the automatic search, checked only against its own page. */
export interface Lead {
  id: string;
  name: string;
  host: string;
  kind: LeadKind;
  url: string;
  description: string;
  deadline?: string;
  amount?: number;
  amountNote?: string;
  eligibility?: string;
  interests: Interest[];
  classYears: ClassYear[];
  citizenship?: Citizenship;
  location?: string;
  foundOn: string;
}

export interface RefreshFile {
  refreshedAt: string;
  watch: Record<string, EntryWatch>;
  reuCheckedOn?: string;
  reuSites: ReuSite[];
  leadsCheckedOn?: string;
  leads: Lead[];
}

export const EMPTY_REFRESH: RefreshFile = { refreshedAt: '', watch: {}, reuSites: [], leads: [] };

// ── Reading pages ─────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: '&', nbsp: ' ', quot: '"', apos: "'", lt: '<', gt: '>', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

/** The visible text of an HTML page, on one line. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) =>
      e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e.toLowerCase()] ?? m),
    )
    .replace(/\s+/g, ' ')
    .trim();
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

function iso(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const monthNum = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;

/** Every full date written on a page ("Feb 1, 2027", "1 February 2027", "2/1/2027", "2027-02-01"), sorted. */
export function findDates(text: string): string[] {
  const out = new Set<string>();
  const add = (v: string | null) => v && out.add(v);
  for (const m of text.matchAll(new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s+(20\\d{2})\\b`, 'gi'))) add(iso(+m[3], monthNum(m[1]), +m[2]));
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH}\\.?,?\\s+(20\\d{2})\\b`, 'gi'))) add(iso(+m[3], monthNum(m[2]), +m[1]));
  for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/g)) add(iso(+m[3], +m[1], +m[2]));
  for (const m of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) add(iso(+m[1], +m[2], +m[3]));
  return [...out].sort();
}

// ── Rechecking hand-checked entries ───────────────────────────────────────

const GONE = new Set([404, 410]);

/**
 * Folds this run's page checks into an entry's watch record. A page that couldn't be
 * reached keeps what it showed last time, so an outage never looks like "new dates".
 */
export function updateWatch(prev: EntryWatch | undefined, entry: Pick<CatalogEntry, 'deadline' | 'opensOn' | 'rolling'>, checks: SourceCheck[], today: string): EntryWatch {
  const sources = checks.map((c) => (c.status === null || c.status >= 400 ? { ...c, upcoming: prev?.sources.find((p) => p.url === c.url)?.upcoming.filter((d) => d >= today) ?? [] } : c));
  const upcoming = new Set(sources.flatMap((s) => s.upcoming).filter((d) => d >= today));
  const before = new Set(prev?.sources.flatMap((s) => s.upcoming) ?? []);
  const known = new Set([entry.deadline, entry.opensOn].filter(Boolean));
  const added = prev ? [...upcoming].filter((d) => !before.has(d) && !known.has(d)).sort() : [];
  const w: EntryWatch = { checkedOn: today, sources };
  if (sources.length && sources.every((s) => s.status !== null && GONE.has(s.status))) w.broken = true;
  if (!entry.rolling && (!entry.deadline || entry.deadline < today) && upcoming.size) w.nextCycle = true;
  if (added.length) {
    w.changedOn = today;
    w.added = added;
  } else if (prev?.changedOn) {
    w.changedOn = prev.changedOn;
    w.added = prev.added?.filter((d) => d >= today);
  }
  return w;
}

/** What to tell someone looking at this entry, if anything. */
export function watchNote(w: EntryWatch | undefined, today: string, fmt: (d: string) => string): string | undefined {
  if (!w) return undefined;
  if (w.broken) return 'The program’s pages are gone (page not found). Search for its new page before relying on these details.';
  const recent = w.changedOn && daysBetween(w.changedOn, today) <= 60 && w.added?.length;
  if (recent) return `New dates appeared on the program’s page on ${fmt(w.changedOn!)}: ${w.added!.map(fmt).join(', ')}. Recheck the deadline.`;
  if (w.nextCycle) return 'The deadline listed here has passed, and the program’s page now shows upcoming dates. The next cycle may be posted.';
  return undefined;
}

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// ── NSF REU sites ─────────────────────────────────────────────────────────

/** The fields of an NSF Award Search API record that we use. */
export interface NsfAward {
  id: string;
  title: string;
  abstractText?: string;
  awardeeName?: string;
  perfCity?: string;
  awardeeCity?: string;
  perfStateCode?: string;
  awardeeStateCode?: string;
  piFirstName?: string;
  piLastName?: string;
  expDate?: string;
  dirAbbr?: string;
  divAbbr?: string;
}

const KEYWORDS: [Interest, RegExp][] = [
  ['cancer', /\bcancer|oncolog|tumou?r/i],
  ['public-health', /public health|epidemiolog|health disparit|population health|community health/i],
  ['computational', /computational|bioinformatic|data science|machine learning|artificial intelligence|\bAI\b|modeling/i],
  ['lab', /\bbiolog|biochem|molecular|cell(?:ular)?\b|microbio|genetic|genomic|immunolog|chemistry|chemical|physiolog/i],
  ['clinical', /clinical|patient|\bmedicine\b|\bmedical\b|biomedical|\bhealth care\b/i],
  ['neuroscience', /neuro|brain|cognitive/i],
  ['global', /\bglobal\b|international/i],
  ['policy', /\bpolicy\b/i],
  ['humanities', /psycholog|sociolog|anthropolog|econom|social science|behavio/i],
  ['engineering', /engineer|robotic|manufactur|materials/i],
];

export const interestsOf = (text: string): Interest[] => KEYWORDS.filter(([, re]) => re.test(text)).map(([i]) => i);

const BALT_DC = new Set(['MD', 'DC', 'VA']);
const NYC = new Set(['NY', 'NJ', 'CT']);
export const regionOfState = (st: string): Region => (BALT_DC.has(st) ? 'baltimore-dc' : NYC.has(st) ? 'nyc' : 'elsewhere');

/** Relevant to pre-health students: biology, chemistry, social science, or a health or biomedical topic. */
const RELEVANT = /biomedic|medic|health|cancer|neuro|biolog|biochem|molecular|genetic|immun|pharma|physiolog|disease|chemistry|psycholog/i;

const ECOLOGY = /ecolog|ecosystem|environment|climate|plant|marine|coastal|ocean|biodiversity|conservation|evolution|field station|forest|watershed|agricultur|soil/i;

/** NSF dates are MM/DD/YYYY. */
const nsfDate = (s?: string) => {
  const m = s?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : '';
};

/** The site's own page from the abstract ("More information … https://…"), skipping NSF's links. */
export function siteUrlFromAbstract(text: string): string | undefined {
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
    const url = m[0].replace(/[.,;:]+$/, '');
    if (!/\b(nsf\.gov|etap\.nsf\.gov|research\.gov)\b/i.test(url)) return url;
  }
  return undefined;
}

/** "REU Site: Molecular Biosciences" → "Molecular Biosciences"; "REU Site: in Neural Science" → "REU Site in Neural Science". */
function siteTitle(t: string): string {
  const rest = t.replace(/^\s*REU\s+Site\s*:?\s*/i, '').replace(/\s+/g, ' ').trim();
  return !rest || /^[a-z]/.test(rest) ? `REU Site ${rest}`.trim() : rest;
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());

/** An active NSF award as a REU site, or null if it isn't one or isn't relevant. */
export function reuFromNsf(a: NsfAward): ReuSite | null {
  if (!/^\s*REU\s+Site\b/i.test(a.title)) return null;
  const abstract = a.abstractText ?? '';
  // Interests from the title and the abstract's opening, where the research focus is stated.
  const topic = `${a.title} ${abstract.slice(0, 600)}`;
  // Biology, chemistry and behavioral science count, except field ecology and environmental work with no health angle.
  const field = (a.dirAbbr === 'BIO' || a.dirAbbr === 'SBE' || a.divAbbr === 'CHE') && !ECOLOGY.test(a.title);
  if (!field && !RELEVANT.test(a.title)) return null;
  const state = a.perfStateCode || a.awardeeStateCode || '';
  const summers = abstract.match(/summers? of (20\d{2}(?:\s*[-–]\s*20\d{2})?)/i)?.[1].replace(/\s+/g, '');
  const students = abstract.match(/\b(\d{1,2}) (?:undergraduate )?students\b/i)?.[1];
  return {
    id: `nsf-reu-${a.id}`,
    title: siteTitle(a.title),
    host: a.awardeeName ?? 'Unknown institution',
    city: titleCase(a.perfCity || a.awardeeCity || ''),
    state,
    pi: [a.piFirstName, a.piLastName].filter(Boolean).join(' '),
    url: siteUrlFromAbstract(abstract),
    nsfUrl: `https://www.nsf.gov/awardsearch/show-award/?AWD_ID=${a.id}`,
    summers,
    students: students ? Number(students) : undefined,
    etap: /\bETAP\b/.test(abstract),
    interests: interestsOf(topic),
    region: regionOfState(state),
    endsOn: nsfDate(a.expDate),
  };
}

// ── Leads from the automatic search ───────────────────────────────────────

/** True when most of the program's distinctive name words are on its page. */
export function nameOnPage(name: string, pageText: string): boolean {
  const page = ` ${norm(pageText)} `;
  const words = norm(name)
    .split(' ')
    .filter((w) => w.length > 3 && !['program', 'scholarship', 'fellowship', 'award', 'summer', 'research', 'undergraduate', 'grant'].includes(w));
  if (!words.length) return page.includes(` ${norm(name)} `);
  return words.filter((w) => page.includes(` ${w}`)).length / words.length >= 0.6;
}

/** Keeps a lead only if its page names it; drops a deadline the page doesn't show. */
export function checkLead(lead: Lead, pageText: string): Lead | null {
  if (!nameOnPage(lead.name, pageText)) return null;
  if (lead.deadline && !findDates(pageText).includes(lead.deadline)) {
    const { deadline: _d, ...rest } = lead;
    return rest;
  }
  return lead;
}

const FOUND = (on: string) => `Found by the automatic search on ${on} and checked only against its own page. Confirm eligibility, dates and amounts there before applying.`;

const AWARD_KIND = { scholarship: 'scholarship', 'research-grant': 'research-grant', fellowship: 'fellowship', 'summer-research': 'summer-program' } as const;

/** A lead as an Awards-page entry. */
export function leadToAward(l: Lead): CatalogAward {
  return {
    id: l.id,
    name: l.name,
    host: l.host,
    kind: AWARD_KIND[l.kind],
    level: 'national',
    description: l.description,
    programUrl: l.url,
    eligibility: l.eligibility,
    interests: l.interests,
    classYears: l.classYears,
    citizenship: l.citizenship,
    amount: l.amount,
    amountNote: l.amountNote,
    deadline: l.deadline,
    requirements: [],
    obligations: [],
    sourceUrls: [l.url],
    checkedOn: l.foundOn,
    caution: FOUND(l.foundOn),
    found: true,
  };
}

/** A lead as an Internships-page entry. */
export function leadToInternship(l: Lead): CatalogInternship {
  return {
    id: l.id,
    name: l.name,
    host: l.host,
    location: l.location,
    region: l.location ? regionFromText(l.location) : undefined,
    description: l.description,
    programUrl: l.url,
    eligibility: l.eligibility,
    interests: l.interests,
    classYears: l.classYears,
    citizenship: l.citizenship,
    amount: l.amount,
    amountNote: l.amountNote,
    compensation: l.amountNote,
    deadline: l.deadline,
    requirements: [],
    sourceUrls: [l.url],
    checkedOn: l.foundOn,
    caution: FOUND(l.foundOn),
    found: true,
  };
}

function regionFromText(s: string): Region {
  if (/baltimore|bethesda|rockville|maryland|\bMD\b|washington,? d\.?c|\bDC\b|virginia/i.test(s)) return 'baltimore-dc';
  if (/new york|\bNYC\b|\bNY\b|new jersey|\bNJ\b/i.test(s)) return 'nyc';
  return 'elsewhere';
}

/** A REU site as an Internships-page entry. */
export function reuToInternship(r: ReuSite, checkedOn: string): CatalogInternship {
  const facts = [r.summers && `Funded for the summers of ${r.summers}`, r.students && `about ${r.students} students a summer`, r.pi && `directed by ${r.pi}`].filter(Boolean).join(', ');
  return {
    id: r.id,
    name: /^REU\b/.test(r.title) ? `NSF ${r.title}` : `NSF REU: ${r.title}`,
    aliases: ['REU', 'NSF REU'],
    host: r.host,
    location: [r.city, r.state].filter(Boolean).join(', '),
    region: r.region,
    format: 'in-person',
    term: 'Summer',
    description: `An NSF Research Experiences for Undergraduates site.${facts ? ` ${facts}.` : ''} REU sites pay a stipend and usually cover housing and travel. ${r.etap ? 'Applications go through NSF ETAP.' : 'Apply on the site’s own page.'}`,
    programUrl: r.url ?? r.nsfUrl,
    portalUrl: r.etap ? 'https://etap.nsf.gov/' : undefined,
    interests: r.interests,
    classYears: [],
    citizenship: 'us-pr',
    eligibility: 'NSF-funded REU spots are for US citizens, US nationals and permanent residents enrolled as undergraduates.',
    compensation: 'Stipend; most sites also cover housing and travel',
    requirements: [],
    sourceUrls: [r.url, r.nsfUrl].filter(Boolean) as string[],
    checkedOn,
    caution: `Listed from NSF’s award records on ${checkedOn}. The deadline isn’t in NSF’s data: most REU sites close between February and March, so check the site’s page.`,
    found: true,
  };
}
