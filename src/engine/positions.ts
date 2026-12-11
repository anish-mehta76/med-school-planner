import type { ClubPosition } from '../types';

/** The key positions are stored under: the "Part of" name, trimmed and lowercased. */
export const clubKey = (name: string) => name.trim().toLowerCase();

/** Common titles offered as suggestions. */
export const POSITION_SUGGESTIONS = [
  'General member',
  'Committee member',
  'Committee chair',
  'Site coordinator',
  'Secretary',
  'Treasurer',
  'Vice President',
  'President',
  'Co-President',
  'Co-founder',
];

/** Titles that are plainly not leadership, used to preset the checkbox. */
export const looksLikeLeadership = (title: string) => !/\bmember\b|volunteer|participant/i.test(title.trim());

/** Newest first: current positions on top, then by start date. */
export function sortPositions(list: ClubPosition[]): ClubPosition[] {
  return [...list].sort((a, b) => Number(!b.endDate) - Number(!a.endDate) || b.startDate.localeCompare(a.startDate));
}

/**
 * Adds or updates a position. A new current position ends the other current ones on its start date
 * (so "General member" moves to past positions when you become Treasurer), unless keepOthers is set.
 */
export function savePosition(list: ClubPosition[], p: ClubPosition, keepOthers = false): ClubPosition[] {
  const exists = list.some((x) => x.id === p.id);
  let next = exists ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p];
  if (!exists && !p.endDate && !keepOthers) {
    next = next.map((x) => (x.id !== p.id && !x.endDate && x.startDate <= p.startDate ? { ...x, endDate: p.startDate } : x));
  }
  return sortPositions(next);
}

/** Number of clubs where you hold or held a leadership position. */
export function leadershipClubs(positions: Record<string, ClubPosition[]> | undefined): number {
  return Object.values(positions ?? {}).filter((list) => list.some((p) => p.leadership)).length;
}

/** Keeps only well-formed positions from a saved state. */
export function normalizePositions(raw: unknown): Record<string, ClubPosition[]> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, ClubPosition[]> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(v)) continue;
    const list = v.filter(
      (p): p is ClubPosition => !!p && typeof p.id === 'string' && typeof p.title === 'string' && typeof p.startDate === 'string',
    );
    if (list.length)
      out[clubKey(k)] = list.map((p) => ({
        ...p,
        leadership: p.leadership ?? looksLikeLeadership(p.title),
      }));
  }
  return Object.keys(out).length ? out : undefined;
}
