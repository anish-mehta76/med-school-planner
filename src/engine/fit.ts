import type { CatalogEntry } from '../data/catalog';
import { deadlinePassed, INTEREST_LABEL, REGION_LABEL } from '../data/catalog';
import type { ClassYear, FitPrefs, Interest } from '../types';
import { CLASS_YEAR_LABEL, CLASS_YEAR_ONE } from './awards';

/** fits: nothing rules you out · check: something isn't stated or set · no: you don't qualify · closed: this cycle's deadline passed. */
export type Verdict = 'fits' | 'check' | 'no' | 'closed';

export interface FitCheck {
  /** true = you meet it, false = you don't, undefined = can't tell. */
  ok: boolean | undefined;
  text: string;
}

export interface Fit {
  verdict: Verdict;
  checks: FitCheck[];
  interestHits: Interest[];
  regionMatch: boolean;
  score: number;
}

export interface Me {
  year?: ClassYear;
  school: string;
  gpa?: number;
  prefs: FitPrefs;
}

export const EMPTY_PREFS: FitPrefs = { interests: [], regions: [] };

const yearList = (ys: ClassYear[]) => ys.map((y) => CLASS_YEAR_LABEL[y].toLowerCase()).join(', ');

/**
 * Checks a program against what you've told the app: class year (from your
 * graduation year), citizenship, GPA and school are hard rules; interests and
 * places only rank programs.
 */
export function assessFit(c: CatalogEntry, me: Me, today: string): Fit {
  const checks: FitCheck[] = [];

  if (c.classYears.length) {
    if (!me.year) checks.push({ ok: undefined, text: `Open to ${yearList(c.classYears)}. Set your graduation year in Profile.` });
    else if (c.classYears.includes(me.year)) checks.push({ ok: true, text: `Open to ${CLASS_YEAR_LABEL[me.year].toLowerCase()}` });
    else checks.push({ ok: false, text: `Open to ${yearList(c.classYears)}; you’re ${CLASS_YEAR_ONE[me.year]} this year` });
  } else {
    checks.push({ ok: undefined, text: 'Class years not stated' });
  }

  const cit = me.prefs.citizenship;
  if (c.citizenship === 'any') checks.push({ ok: true, text: 'International students can apply' });
  else if (c.citizenship) {
    const need = c.citizenship === 'us-pr' ? 'US citizens and permanent residents' : 'US citizens only';
    const ok = !cit ? undefined : cit === 'citizen' || (cit === 'permanent-resident' && c.citizenship === 'us-pr');
    checks.push({ ok, text: ok === undefined ? `${need}. Set your citizenship to check.` : need });
  }

  if (c.minGpa !== undefined) {
    const ok = me.gpa === undefined ? undefined : me.gpa >= c.minGpa;
    checks.push({ ok, text: `GPA ${c.minGpa.toFixed(1)}+${me.gpa === undefined ? '. Add your GPA in Profile to check.' : ` (yours: ${me.gpa.toFixed(2)})`}` });
  }

  if (c.school) {
    const mine = me.school.toLowerCase();
    const ok = !mine.trim() ? undefined : c.school.match.some((m) => mine.includes(m));
    checks.push({ ok, text: ok === undefined ? `${c.school.name} students only. Add your school in Profile.` : `${c.school.name} students only` });
  }

  const interestHits = c.interests.filter((i) => me.prefs.interests.includes(i));
  if (c.interests.length === 0) checks.push({ ok: true, text: 'Any field' });
  else if (interestHits.length) checks.push({ ok: true, text: `Matches: ${interestHits.map((i) => INTEREST_LABEL[i]).join(', ')}` });

  const regionMatch = !!c.region && me.prefs.regions.includes(c.region);
  if (c.region && me.prefs.regions.length) checks.push({ ok: regionMatch || undefined, text: REGION_LABEL[c.region] });

  const closed = deadlinePassed(c, today);
  if (closed) checks.push({ ok: false, text: 'This cycle’s deadline has passed' });

  const verdict: Verdict = checks.some((x) => x.ok === false && x.text !== 'This cycle’s deadline has passed')
    ? 'no'
    : closed
      ? 'closed'
      : checks.some((x) => x.ok === undefined && !REGION_TEXTS.has(x.text))
        ? 'check'
        : 'fits';

  const score = interestHits.length * 10 + (c.interests.length === 0 ? 3 : 0) + (regionMatch ? 6 : 0) + (verdict === 'fits' ? 4 : 0);
  return { verdict, checks, interestHits, regionMatch, score };
}

const REGION_TEXTS = new Set(Object.values(REGION_LABEL));

export const VERDICT_LABEL: Record<Verdict, string> = {
  fits: 'You qualify',
  check: 'Worth checking',
  no: 'Not eligible',
  closed: 'Closed this cycle',
};
