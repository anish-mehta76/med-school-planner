import { describe, expect, it } from 'vitest';
import type { ClubPosition } from '../types';
import { normalize } from '../store/useStore';
import { leadershipClubs, looksLikeLeadership, movePositions, normalizePositions, positionsKey, savePosition } from './positions';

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

  it('ignores positions whose club or entry is gone', () => {
    const lead = { ...member, leadership: true };
    expect(leadershipClubs({ 'abc health': [lead], 'exp:x': [lead], 'old club': [lead] }, [{ id: 'a', group: 'ABC Health' }, { id: 'x' }])).toBe(2);
  });

  it('survives a save round trip and drops bad entries', () => {
    expect(normalizePositions({ 'ABC Health ': [member, { id: 1 }] })).toEqual({
      'abc health': [member],
    });
    expect(normalize({ clubPositions: 'nope' }).clubPositions).toBeUndefined();
  });
});

describe('positions on single entries', () => {
  const officer: ClubPosition = { id: 'p', title: 'Teacher coordinator', startDate: '2027-02-01', leadership: true };
  const splash = { id: 's1' };

  it('keeps a single entry\'s positions under the entry, and a club\'s under the club', () => {
    expect(positionsKey(splash)).toBe('exp:s1');
    expect(positionsKey({ id: 'x', group: ' ABC Health ' })).toBe('abc health');
  });

  it('merges an entry\'s positions into the club it joins', () => {
    const pos = { 'exp:s1': [officer], 'abc health': [member] };
    const out = movePositions(pos, splash, { id: 's1', group: 'ABC Health' }, []);
    expect(out['exp:s1']).toBeUndefined();
    expect(out['abc health'].map((p) => p.id)).toEqual(['p', 'a']);
  });

  it('gives a club\'s positions to its last entry when it leaves', () => {
    const pos = { 'abc health': [member] };
    expect(movePositions(pos, { id: 'e1', group: 'ABC Health' }, { id: 'e1' }, [{ id: 'e1' }])).toEqual({ 'exp:e1': [member] });
  });

  it('leaves the club\'s positions when other entries remain in it', () => {
    const pos = { 'abc health': [member] };
    const others = [{ id: 'e1' }, { id: 'e2', group: 'ABC Health' }];
    expect(movePositions(pos, { id: 'e1', group: 'ABC Health' }, { id: 'e1' }, others)).toBe(pos);
  });

  it('carries positions along when a club\'s last entry renames it', () => {
    const pos = { 'abc health': [member] };
    const out = movePositions(pos, { id: 'e1', group: 'ABC Health' }, { id: 'e1', group: 'ABC Health Org' }, [{ id: 'e1', group: 'ABC Health Org' }]);
    expect(out).toEqual({ 'abc health org': [member] });
  });

  it('changes nothing for new entries or edits that keep the same home', () => {
    const pos = { 'exp:s1': [officer] };
    expect(movePositions(pos, undefined, splash, [])).toBe(pos);
    expect(movePositions(pos, splash, { id: 's1' }, [])).toBe(pos);
  });
});
