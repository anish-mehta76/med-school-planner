import { describe, expect, it } from 'vitest';
import type { AppState, LetterWriter, Recommender } from '../types';
import { defaultState, normalize } from '../store/useStore';
import { addWriter, findWriter, lettersBy, onLetterList, syncWriters, updateWriter, writerKey } from './letterWriters';

let n = 0;
const id = () => `w${++n}`;
const rec = (p: Partial<Recommender>): Recommender => ({ id: `r${++n}`, name: '', status: 'to-ask', ...p });
const withApps = (int: Recommender[][], aw: Recommender[][] = [], writers: AppState['letterWriters'] = []): AppState => ({
  ...defaultState(),
  letterWriters: writers,
  internships: int.map((recommenders, k) => ({ id: `i${k}`, title: `I${k}`, organization: '', description: '', status: 'preparing', requirements: [], recommenders, log: [], createdAt: '' })),
  awards: aw.map((recommenders, k) => ({ id: `a${k}`, name: `A${k}`, funder: '', description: '', classYears: [], status: 'preparing', requirements: [], recommenders, obligations: [], log: [], createdAt: '' })),
});

describe('recommender list', () => {
  it('matches names ignoring titles, case and punctuation', () => {
    expect(writerKey('Dr. Jane Smith')).toBe('jane smith');
    expect(writerKey('  JANE   smith, PhD')).toBe('jane smith');
    expect(writerKey('Prof. José Núñez')).toBe('jose nunez');
    const ws = [{ id: 'x', name: 'Jane Smith', email: 'js@uni.edu', addedOn: '' }];
    expect(findWriter(ws, { name: 'Dr. Jane Smith' })?.id).toBe('x');
    expect(findWriter(ws, { name: 'J. Smith', email: 'JS@uni.edu ' })?.id).toBe('x');
    expect(findWriter(ws, { name: 'John Smith' })).toBeUndefined();
  });

  it('adds a manually typed recommender once, even across internships and awards', () => {
    const s = syncWriters(
      withApps([[rec({ name: 'Dr. Jane Smith', role: 'PI', email: 'js@uni.edu' })], [rec({ name: 'jane smith' })]], [[rec({ name: 'Jane Smith' })]]),
      '2026-11-30',
      id,
    );
    expect(s.letterWriters).toHaveLength(1);
    const w = s.letterWriters[0];
    expect(w).toMatchObject({ name: 'Dr. Jane Smith', role: 'PI', email: 'js@uni.edu', addedOn: '2026-11-30' });
    // Every letter links to her, and the blank ones pick up her details.
    const all = [...s.internships, ...s.awards].flatMap((x) => x.recommenders);
    expect(all.every((r) => r.writerId === w.id && r.email === 'js@uni.edu' && r.role === 'PI')).toBe(true);
    expect(lettersBy(s, w.id)).toBe(3);
  });

  it('links to someone added by hand and fills blanks without overwriting', () => {
    const saved = { id: 'jane', name: 'Jane Smith', role: 'PI, Dunaif Lab', email: 'js@uni.edu', addedOn: '2026-11-01' };
    const s = syncWriters(withApps([[rec({ name: 'Dr. Jane Smith', role: 'Mentor' })]], [], [saved]), '2026-11-30', id);
    expect(s.letterWriters).toEqual([saved]);
    expect(s.internships[0].recommenders[0]).toMatchObject({ writerId: 'jane', role: 'Mentor', email: 'js@uni.edu' });
  });

  it('merges duplicates already in the list and keeps their letters', () => {
    const s = syncWriters(
      withApps([[rec({ name: 'Jane', writerId: 'b' })]], [], [
        { id: 'a', name: 'Jane Smith', addedOn: '' },
        { id: 'b', name: 'Dr Jane Smith', email: 'js@uni.edu', addedOn: '' },
      ]),
      '2026-11-30',
      id,
    );
    expect(s.letterWriters).toHaveLength(1);
    expect(s.letterWriters[0]).toMatchObject({ id: 'a', email: 'js@uni.edu' });
    expect(s.internships[0].recommenders[0].writerId).toBe('a');
  });

  it('copies edits to every letter the person is writing', () => {
    const s0 = syncWriters(withApps([[rec({ name: 'Jane Smith' })]], [[rec({ name: 'Jane Smith' })]]), '2026-11-30', id);
    const w = s0.letterWriters[0];
    const s = updateWriter(s0, { ...w, name: 'Jane Smith-Lee', email: 'new@uni.edu' });
    expect([...s.internships, ...s.awards].map((x) => x.recommenders[0])).toEqual([
      expect.objectContaining({ name: 'Jane Smith-Lee', email: 'new@uni.edu' }),
      expect.objectContaining({ name: 'Jane Smith-Lee', email: 'new@uni.edu' }),
    ]);
  });

  it('builds the list from older saves that only had recommenders on applications', () => {
    const old = withApps([[rec({ name: 'Dr. Lee' }), rec({ name: '' })]]) as Partial<AppState>;
    delete old.letterWriters;
    const s = normalize(old);
    expect(s.letterWriters.map((w) => w.name)).toEqual(['Dr. Lee']);
    expect(normalize(s).letterWriters).toHaveLength(1);
  });
});

describe('adding a saved recommender to an application', () => {
  const jane: LetterWriter = { id: 'w1', name: 'Dr. Jane Smith', role: 'PI', email: 'jsmith@jhu.edu', addedOn: '2026-11-01' };
  let n = 0;
  const id = () => `r${++n}`;

  it('fills in their details and links them', () => {
    expect(addWriter([], jane, id)).toEqual([{ id: 'r1', writerId: 'w1', name: 'Dr. Jane Smith', role: 'PI', email: 'jsmith@jhu.edu', status: 'to-ask' }]);
  });

  it('never adds the same person twice', () => {
    const typed: Recommender[] = [{ id: 'x', name: 'jane smith', status: 'to-ask' }];
    expect(addWriter(typed, jane, id)).toBe(typed);
    const byEmail: Recommender[] = [{ id: 'x', name: 'J. Smith', email: 'JSmith@jhu.edu ', status: 'asked' }];
    expect(addWriter(byEmail, jane, id)).toBe(byEmail);
    const linked: Recommender[] = [{ id: 'x', writerId: 'w1', name: 'Jane', status: 'asked' }];
    expect(onLetterList(linked, jane)).toBe(true);
  });
});

describe('one letter per person on an application', () => {
  it('drops a second copy of the same person when saving', () => {
    const s = syncWriters(
      withApps([[rec({ name: 'Dr. Jane Smith', status: 'asked' }), rec({ name: 'jane smith' }), rec({ name: 'Bob Lee' })]]),
      '2026-12-01',
      id,
    );
    expect(s.internships[0].recommenders.map((r) => r.name)).toEqual(['Dr. Jane Smith', 'Bob Lee']);
    expect(s.internships[0].recommenders[0].status).toBe('asked');
    expect(s.letterWriters).toHaveLength(2);
  });
});
