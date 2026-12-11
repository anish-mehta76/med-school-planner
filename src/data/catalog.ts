import type { Citizenship, ClassYear, Interest, Region } from '../types';

export type { Interest, Region };

export const INTERESTS: Interest[] = ['cancer', 'public-health', 'computational', 'lab', 'clinical', 'neuroscience', 'global', 'policy', 'humanities', 'engineering'];

export const INTEREST_LABEL: Record<Interest, string> = {
  cancer: 'Cancer',
  'public-health': 'Public health & epidemiology',
  computational: 'Computational & data science',
  lab: 'Wet-lab biology',
  clinical: 'Clinical & patient-facing',
  neuroscience: 'Neuroscience',
  global: 'International & global',
  policy: 'Policy & public service',
  humanities: 'Humanities & social sciences',
  engineering: 'Engineering',
};

export const REGIONS: Region[] = ['baltimore-dc', 'nyc', 'elsewhere'];
export const REGION_LABEL: Record<Region, string> = { 'baltimore-dc': 'Baltimore / DC / Bethesda', nyc: 'New York area', elsewhere: 'Elsewhere in the US' };

/**
 * What every program in the built-in lists has, whether it's an award or an
 * internship: enough to search it, check whether you qualify, and cite it.
 */
export interface CatalogEntry {
  id: string;
  name: string;
  /** Other names people type: "SIP", "PURA", "Woodrow Wilson". */
  aliases?: string[];
  /** Who runs or pays for it. */
  host: string;
  description: string;
  programUrl?: string;
  /** Campus programs: which school, and words that identify it in your profile. */
  school?: { name: string; match: string[] };
  region?: Region;
  /** Empty means open to any field. */
  interests: Interest[];
  /** Empty means the program doesn't say. */
  classYears: ClassYear[];
  citizenship?: Citizenship;
  minGpa?: number;
  amount?: number;
  amountNote?: string;
  opensOn?: string;
  deadline?: string;
  rolling?: boolean;
  /** Pages the facts came from. */
  sourceUrls: string[];
  checkedOn: string;
  /** What we couldn't confirm. */
  caution?: string;
  /** Added by the automatic refresher (NSF records or the web search), not hand-checked. */
  found?: boolean;
}

export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Best matches for what someone typed: "nih sip", "pura", "qsure". */
export function searchEntries<T extends CatalogEntry>(list: T[], query: string, limit = 8): T[] {
  const q = norm(query);
  if (!q) return [];
  const words = q.split(' ');
  return list
    .map((c) => {
      const aliases = (c.aliases ?? []).map(norm);
      const name = norm(c.name);
      const hay = `${name} ${aliases.join(' ')} ${norm(c.host)} ${norm(c.school?.name ?? '')}`;
      const tokens = hay.split(' ');
      const hits = words.filter((w) => tokens.some((t) => t.startsWith(w))).length;
      if (hits < words.length) return { c, score: 0 };
      let score = hits * 5;
      if (aliases.includes(q)) score += 100;
      if (name === q) score += 90;
      if (name.startsWith(q) || aliases.some((a) => a.startsWith(q))) score += 40;
      if (hay.includes(q)) score += 20;
      return { c, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name))
    .slice(0, limit)
    .map((s) => s.c);
}

/** True when a listed deadline is already past (rolling programs never are). */
export const deadlinePassed = (c: Pick<CatalogEntry, 'deadline' | 'rolling'>, today: string) => !!c.deadline && !c.rolling && c.deadline < today;
