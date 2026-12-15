import type { ClubPosition } from '../types';

/** The key positions are stored under: the "Part of" name, trimmed and lowercased. */
export const clubKey = (name: string) => name.trim().toLowerCase();

/**
 * Where an experience's positions are kept: under its club when "Part of" is filled in,
 * otherwise under the entry itself (e.g. Splash, a club with a single entry).
 */
export const positionsKey = (e: { id: string; group?: string }) => (e.group?.trim() ? clubKey(e.group) : `exp:${e.id}`);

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

/**
 * Moves positions when an edit changes where they're kept: an entry joins a club (its positions
 * merge into the club's), the last entry leaves a club or renames it (the club's go with it).
 * `experiences` is the list after the edit. Returns `pos` unchanged when nothing moves.
 */
export function movePositions(
  pos: Record<string, ClubPosition[]>,
  before: { id: string; group?: string } | undefined,
  after: { id: string; group?: string },
  experiences: { id: string; group?: string }[],
): Record<string, ClubPosition[]> {
  if (!before) return pos;
  const from = positionsKey(before);
  const to = positionsKey(after);
  if (from === to || !pos[from]?.length) return pos;
  // Others still in the old club keep its positions.
  if (!from.startsWith('exp:') && experiences.some((x) => x.id !== after.id && x.group?.trim() && clubKey(x.group) === from)) return pos;
  const { [from]: moved, ...rest } = pos;
  return { ...rest, [to]: sortPositions([...(pos[to] ?? []), ...moved]) };
}

/**
 * Number of clubs or single entries where you hold or held a leadership position. With
 * `experiences`, positions left under a club or entry that no longer exists are ignored.
 */
export function leadershipClubs(
  positions: Record<string, ClubPosition[]> | undefined,
  experiences?: { id: string; group?: string }[],
): number {
  const live = experiences && new Set(experiences.map(positionsKey));
  return Object.entries(positions ?? {}).filter(([k, list]) => (!live || live.has(k)) && list.some((p) => p.leadership)).length;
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
