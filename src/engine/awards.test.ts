import { describe, expect, it } from 'vitest';
import type { Award } from '../types';
import { normalize } from '../store/useStore';
import { AWARD_CATALOG, catalogStale, fromCatalog, searchCatalog } from '../data/awardCatalog';
import { awardTasks, classYearOf, money, moneySummary, nextDeadline, openTo, sortAwards, withAwardStatus } from './awards';

const base = (p: Partial<Award> = {}): Award => ({
  id: 'a1',
  name: 'Summer PURA',
  funder: 'HOUR',
  description: '',
  classYears: [],
  status: 'preparing',
  requirements: [],
  recommenders: [],
  obligations: [],
  log: [],
  createdAt: '2026-11-01',
  ...p,
});

describe('award lookup', () => {
  it('finds programs by the names people type', () => {
    expect(searchCatalog('NIH SIP')).toEqual([]);
    expect(searchCatalog('pura')[0].id).toBe('jhu-pura');
    expect(searchCatalog('summer pura')[0].id).toBe('jhu-summer-pura');
    expect(searchCatalog('goldwater')[0].id).toBe('goldwater');
    expect(searchCatalog('woodrow wilson')[0].id).toBe('jhu-uurf');
    expect(searchCatalog('ursca').map((c) => c.id)).toContain('jhu-ursca');
    expect(searchCatalog('zzzz')).toEqual([]);
    expect(searchCatalog('  ')).toEqual([]);
  });

  it('every catalog entry has a source and a unique id', () => {
    const ids = AWARD_CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of AWARD_CATALOG) {
      expect(c.sourceUrls.length, c.id).toBeGreaterThan(0);
      for (const u of c.sourceUrls) expect(u, c.id).toMatch(/^https:\/\//);
      for (const d of [c.opensOn, c.internalDeadline, c.deadline, c.decisionExpected]) if (d) expect(d, c.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('finds the national, language and study-abroad awards', () => {
    expect(searchCatalog('UGSP')[0].id).toBe('nih-ugsp');
    expect(searchCatalog('boren')[0].id).toBe('boren-scholarship');
    expect(searchCatalog('hindi summer')[0].id).toBe('aiis-language');
    expect(searchCatalog('sigma xi')[0].id).toBe('sigma-xi-giar');
    expect(searchCatalog('vredenburg')[0].id).toBe('jhu-vredenburg');
  });

  it('entries checked on 2026-12-14 have a deadline still ahead, or say why there is none', () => {
    const batch = AWARD_CATALOG.filter((c) => c.checkedOn === '2026-12-14');
    expect(batch.length).toBeGreaterThanOrEqual(21);
    for (const c of batch) {
      if (c.deadline) expect(c.deadline > c.checkedOn, c.id).toBe(true);
      else expect(c.caution, c.id).toMatch(/deadline/i);
      if (c.opensOn && c.deadline) expect(c.opensOn < c.deadline, c.id).toBe(true);
    }
  });

  it('fills a tracked award from the catalog', () => {
    let n = 0;
    const c = AWARD_CATALOG.find((x) => x.id === 'jhu-summer-pura')!;
    const a = fromCatalog(c, '2026-11-30', () => `id${++n}`);
    expect(a.name).toBe('Summer PURA');
    expect(a.amount).toBe(6000);
    expect(a.deadline).toBe('2027-02-01');
    expect(a.status).toBe('interested');
    expect(a.catalogId).toBe('jhu-summer-pura');
    expect(a.requirements.map((r) => r.kind)).toEqual(['resume', 'proposal', 'recs']);
    expect(a.requirements.every((r) => r.status === 'todo' && r.id.startsWith('id'))).toBe(true);
    expect(a.obligations).toContain('course');
    // Changing the award never edits the catalog.
    a.requirements.pop();
    expect(c.requirements).toHaveLength(3);
  });

  it('flags last-cycle dates', () => {
    const c = AWARD_CATALOG.find((x) => x.id === 'jhu-summer-pura')!;
    expect(catalogStale(c, '2026-11-30')).toBe(false);
    expect(catalogStale(c, '2027-03-01')).toBe(true);
  });
});

describe('awards', () => {
  it('shows the campus deadline first, then the final one', () => {
    const a = base({ internalDeadline: '2026-12-07', internalDeadlineLabel: 'Pre-application', deadline: '2027-01-31' });
    expect(nextDeadline(a, '2026-11-30')).toEqual({ date: '2026-12-07', label: 'Pre-application' });
    expect(nextDeadline(a, '2026-12-08')).toEqual({ date: '2027-01-31', label: 'Deadline' });
    expect(nextDeadline({ ...a, status: 'campus-round' }, '2026-11-30')?.date).toBe('2027-01-31');
    expect(nextDeadline({ ...a, status: 'submitted' }, '2026-11-30')).toBeUndefined();
  });

  it('logs status changes and records the amount won', () => {
    const a = withAwardStatus(base({ amount: 6000 }), 'awarded', '2027-03-15');
    expect(a.decisionOn).toBe('2027-03-15');
    expect(a.amountAwarded).toBe(6000);
    expect(a.log.at(-1)?.text).toBe('Preparing → Awarded');
    expect(withAwardStatus(base(), 'submitted', '2027-01-30').submittedOn).toBe('2027-01-30');
  });

  it('adds up money won and still in play', () => {
    const list = [
      base({ id: '1', status: 'accepted', amount: 6000, amountAwarded: 5000 }),
      base({ id: '2', status: 'submitted', amount: 3000 }),
      base({ id: '3', status: 'not-selected', amount: 12000 }),
      base({ id: '4', status: 'interested' }),
    ];
    expect(moneySummary(list)).toEqual({ won: 5000, pending: 3000 });
  });

  it('lists deadlines, letters and thank-yous', () => {
    const a = base({
      internalDeadline: '2026-12-07',
      internalDeadlineLabel: 'Pre-application',
      deadline: '2027-01-31',
      requirements: [{ id: 'p', kind: 'proposal', status: 'drafting' }],
      recommenders: [{ id: 'r', name: 'Dr. Lee', status: 'to-ask' }],
    });
    const t = awardTasks([a], '2026-11-30');
    const due = t.find((x) => x.id === 'a1-deadline')!;
    expect(due.title).toContain('Pre-application');
    expect(due.date).toBe('2026-12-07');
    expect(due.urgent).toBe(true);
    expect(t.some((x) => x.title === 'Ask Dr. Lee for a letter')).toBe(true);
    const done = base({ status: 'submitted', recommenders: [{ id: 'r', name: 'Dr. Lee', status: 'submitted', submittedOn: '2027-01-20' }] });
    expect(awardTasks([done], '2027-02-01').map((x) => x.title)).toEqual(['Thank Dr. Lee']);
  });

  it('sorts open awards by next date and closed ones last', () => {
    const list = [base({ id: 'x', status: 'not-selected', deadline: '2026-12-01' }), base({ id: 'y', deadline: '2027-02-01' }), base({ id: 'z', deadline: '2026-12-15' })];
    expect(sortAwards(list, '2026-11-30').map((a) => a.id)).toEqual(['z', 'y', 'x']);
  });

  it('works out class year from graduation year', () => {
    expect(classYearOf(2030, '2026-11-30')).toBe('first-year');
    expect(classYearOf(2028, '2026-11-30')).toBe('junior');
    expect(classYearOf(2027, '2026-11-30')).toBe('graduating');
    expect(classYearOf(2030, '2027-09-01')).toBe('sophomore');
    expect(openTo({ classYears: ['sophomore', 'junior'] }, 'first-year')).toBe(false);
    expect(openTo({ classYears: [] }, 'first-year')).toBeUndefined();
  });

  it('formats money', () => {
    expect(money(6000)).toBe('$6,000');
    expect(money(6000, true)).toBe('$6k');
    expect(money(1500, true)).toBe('$1.5k');
    expect(money(32000, true)).toBe('$32k');
    expect(money(undefined)).toBe('');
  });

  it('keeps awards from older saves and fills in missing lists', () => {
    const s = normalize({ awards: [{ id: 'a', name: 'X' }, { name: 'no id' }] });
    expect(s.awards).toHaveLength(1);
    expect(s.awards[0]).toMatchObject({ classYears: [], requirements: [], obligations: [], status: 'interested' });
    expect(normalize({}).awards).toEqual([]);
  });
});
