import { describe, expect, it } from 'vitest';
import type { ClubPosition } from '../types';
import { normalize } from '../store/useStore';
import { leadershipClubs, looksLikeLeadership, normalizePositions, savePosition } from './positions';

const member: ClubPosition = {
  id: 'a',
  title: 'General member',
  startDate: '2026-09-01',
  leadership: false,
};

describe('club positions', () => {
  it('moves the current position to past when a new one starts', () => {
    const list = savePosition([member], {
      id: 'b',
      title: 'Treasurer',
      startDate: '2027-01-15',
      leadership: true,
    });
    expect(list.map((p) => p.title)).toEqual(['Treasurer', 'General member']);
    expect(list[1].endDate).toBe('2027-01-15');
    expect(list[0].endDate).toBeUndefined();
  });

  it('can keep holding the other position', () => {
    const list = savePosition(
      [member],
      {
        id: 'b',
        title: 'Events chair',
        startDate: '2027-01-15',
        leadership: true,
      },
      true,
    );
    expect(list.every((p) => !p.endDate)).toBe(true);
  });

  it('adding a past position leaves the current one alone', () => {
    const list = savePosition([member], {
      id: 'b',
      title: 'Volunteer',
      startDate: '2026-01-01',
      endDate: '2026-05-01',
      leadership: false,
    });
    expect(list.find((p) => p.id === 'a')!.endDate).toBeUndefined();
  });

  it('editing does not end other positions', () => {
    const two = savePosition(
      [member],
      {
        id: 'b',
        title: 'Treasurer',
        startDate: '2027-01-15',
        leadership: true,
      },
      true,
    );
    const edited = savePosition(two, { ...two[0], title: 'Co-Treasurer' });
    expect(edited.every((p) => !p.endDate)).toBe(true);
  });

  it('guesses leadership from the title', () => {
    expect(looksLikeLeadership('General member')).toBe(false);
    expect(looksLikeLeadership('Treasurer')).toBe(true);
    expect(looksLikeLeadership('Committee chair')).toBe(true);
  });

  it('counts clubs with a leadership position once', () => {
    expect(
      leadershipClubs({
        'abc health': [member, { ...member, id: 'b', leadership: true }, { ...member, id: 'c', leadership: true }],
        other: [member],
      }),
    ).toBe(1);
  });

  it('survives a save round trip and drops bad entries', () => {
    expect(normalizePositions({ 'ABC Health ': [member, { id: 1 }] })).toEqual({
      'abc health': [member],
    });
    expect(normalize({ clubPositions: 'nope' }).clubPositions).toBeUndefined();
  });
});
