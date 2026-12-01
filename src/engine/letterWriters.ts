import type { AppState, LetterWriter, Recommender } from '../types';

/**
 * One list of people who write letters for you. Any recommender you type on an
 * internship or award joins it, and picking someone from it fills in their
 * details. People are matched by email, or by name ignoring titles, case and
 * punctuation ("Dr. Jane Smith" = "jane smith"), so nobody appears twice.
 */

const TITLES = /^(dr|prof|professor|mr|mrs|ms|mx)\s+/;

export function writerKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[.,'’]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(TITLES, '')
    .replace(/,?\s+(phd|md|mph|ms|ma|bs)$/g, '');
}

const sameEmail = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The saved person this is, if any: same id, same email, or same name. */
export function findWriter(writers: LetterWriter[], p: { writerId?: string; name: string; email?: string }): LetterWriter | undefined {
  return (
    (p.writerId && writers.find((w) => w.id === p.writerId)) ||
    writers.find((w) => sameEmail(w.email, p.email)) ||
    (writerKey(p.name) ? writers.find((w) => writerKey(w.name) === writerKey(p.name)) : undefined)
  );
}

/** Keeps the first non-empty value. */
const fill = <T,>(a: T | undefined, b: T | undefined) => (a === undefined || a === '' ? b : a);

/**
 * Links every recommender on every application to a saved person, adding new
 * people and merging any duplicates. Details flow both ways but never overwrite:
 * blanks on the person are filled from the letter, and blanks on the letter from
 * the person.
 */
export function syncWriters(state: AppState, today: string, makeId: () => string): AppState {
  // Merge duplicates already in the list (e.g. from an older save).
  const writers: LetterWriter[] = [];
  const remap = new Map<string, string>();
  for (const w of state.letterWriters) {
    const twin = findWriter(writers, { name: w.name, email: w.email });
    if (twin) {
      Object.assign(twin, { role: fill(twin.role, w.role), email: fill(twin.email, w.email), institution: fill(twin.institution, w.institution), notes: fill(twin.notes, w.notes) });
      remap.set(w.id, twin.id);
    } else writers.push({ ...w });
  }

  const link = (r: Recommender): Recommender => {
    if (!r.name.trim()) return r;
    const lookup = { ...r, writerId: r.writerId && (remap.get(r.writerId) ?? r.writerId) };
    let w = findWriter(writers, lookup);
    if (!w) {
      w = { id: makeId(), name: r.name.trim(), role: r.role || undefined, email: r.email || undefined, addedOn: today };
      writers.push(w);
    } else {
      w.role = fill(w.role, r.role || undefined);
      w.email = fill(w.email, r.email || undefined);
    }
    return { ...r, writerId: w.id, role: fill(r.role || undefined, w.role), email: fill(r.email || undefined, w.email) };
  };

  /** Links each letter, and keeps one letter per person on an application (the first one listed). */
  const linkAll = (list: Recommender[]) => {
    const seen = new Set<string>();
    return list.map(link).filter((r) => !r.writerId || (!seen.has(r.writerId) && !!seen.add(r.writerId)));
  };

  return {
    ...state,
    internships: state.internships.map((i) => ({ ...i, recommenders: linkAll(i.recommenders) })),
    awards: state.awards.map((a) => ({ ...a, recommenders: linkAll(a.recommenders) })),
    letterWriters: writers,
  };
}

/** Saves edits to a person and copies their new name, role and email onto every letter they're writing. */
export function updateWriter(state: AppState, w: LetterWriter): AppState {
  const apply = (r: Recommender): Recommender => (r.writerId === w.id ? { ...r, name: w.name, role: w.role, email: w.email } : r);
  return {
    ...state,
    letterWriters: state.letterWriters.map((x) => (x.id === w.id ? w : x)),
    internships: state.internships.map((i) => ({ ...i, recommenders: i.recommenders.map(apply) })),
    awards: state.awards.map((a) => ({ ...a, recommenders: a.recommenders.map(apply) })),
  };
}

/** How many letters someone is on, across internships and awards. */
export function lettersBy(state: Pick<AppState, 'internships' | 'awards'>, writerId: string): number {
  return [...state.internships, ...state.awards].reduce((n, x) => n + x.recommenders.filter((r) => r.writerId === writerId).length, 0);
}

/** Whether this saved person is already on an application's letter list. */
export function onLetterList(list: Recommender[], w: LetterWriter): boolean {
  return list.some((r) => r.writerId === w.id || writerKey(r.name) === writerKey(w.name) || sameEmail(r.email, w.email));
}

/** Adds a saved person to a letter list with their details filled in. Does nothing if they're already on it. */
export function addWriter(list: Recommender[], w: LetterWriter, makeId: () => string): Recommender[] {
  if (onLetterList(list, w)) return list;
  return [...list, { id: makeId(), writerId: w.id, name: w.name, role: w.role, email: w.email, status: 'to-ask' }];
}
