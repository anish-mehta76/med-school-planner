import { describe, expect, it } from 'vitest';
import { AWARD_CATALOG } from '../data/awardCatalog';
import { INTERNSHIP_CATALOG, internshipFromCatalog, searchInternshipCatalog } from '../data/internshipCatalog';
import { assessFit, EMPTY_PREFS, type Me } from './fit';

const me = (p: Partial<Me> = {}): Me => ({ year: 'first-year', school: 'Johns Hopkins University', gpa: 3.8, prefs: { citizenship: 'citizen', interests: ['cancer'], regions: ['nyc'] }, ...p });
const get = (id: string) => INTERNSHIP_CATALOG.find((c) => c.id === id)!;
const award = (id: string) => AWARD_CATALOG.find((c) => c.id === id)!;
const NOW = '2026-11-30';

describe('internship list', () => {
  it('finds programs by the names people type', () => {
    expect(searchInternshipCatalog('NIH SIP')[0].id).toBe('nih-sip');
    expect(searchInternshipCatalog('qsure')[0].id).toBe('msk-qsure');
    expect(searchInternshipCatalog('fred hutch')[0].id).toBe('fred-hutch-surp');
    expect(searchInternshipCatalog('pura')).toEqual([]);
  });

  it('keeps paid internships out of the award list and vice versa', () => {
    const awards = new Set(AWARD_CATALOG.map((c) => c.id));
    expect(awards.has('nih-sip')).toBe(false);
    expect(awards.has('amgen-scholars')).toBe(false);
    expect(INTERNSHIP_CATALOG.some((c) => awards.has(c.id))).toBe(false);
  });

  it('every entry has a source and well-formed dates', () => {
    const ids = INTERNSHIP_CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of INTERNSHIP_CATALOG) {
      expect(c.sourceUrls.length, c.id).toBeGreaterThan(0);
      for (const d of [c.opensOn, c.deadline, c.startDate, c.endDate, c.decisionExpected]) if (d) expect(d, c.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (c.startDate && c.endDate) expect(c.startDate < c.endDate, c.id).toBe(true);
    }
  });

  it('fills a tracked internship', () => {
    let n = 0;
    const i = internshipFromCatalog(get('nci-cri'), NOW, () => `id${++n}`);
    expect(i).toMatchObject({ title: 'NCI Cancer Research Interns Summer Program (CRI)', deadline: '2027-01-22', status: 'interested', catalogId: 'nci-cri' });
    expect(i.eligibility).toContain('Minimum GPA 3.0');
    expect(i.requirements.find((r) => r.kind === 'recs')?.count).toBe(2);
    expect(i.notes).toMatch(/^To confirm: /);
  });
});

describe('fit', () => {
  it('qualifies a first-year citizen for the NIH SIP', () => {
    const f = assessFit(get('nih-sip'), me(), NOW);
    expect(f.verdict).toBe('fits');
    expect(f.interestHits).toEqual(['cancer']);
  });

  it('rules out by class year, citizenship, GPA and school', () => {
    expect(assessFit(get('msk-mechanistic'), me(), NOW).verdict).toBe('no');
    expect(assessFit(get('nih-sip'), me({ prefs: { ...EMPTY_PREFS, citizenship: 'international' } }), NOW).verdict).toBe('no');
    expect(assessFit(get('nci-cri'), me({ gpa: 2.9 }), NOW).verdict).toBe('no');
    expect(assessFit(award('jhu-summer-pura'), me({ school: 'Towson University' }), NOW).verdict).toBe('no');
    expect(assessFit(get('rockefeller-surf'), me({ year: 'junior', prefs: { ...EMPTY_PREFS, citizenship: 'international' } }), NOW).verdict).not.toBe('no');
  });

  it('asks you to check when a rule or a profile field is missing', () => {
    expect(assessFit(get('nih-sip'), me({ prefs: EMPTY_PREFS }), NOW).verdict).toBe('check');
    expect(assessFit(get('nci-cri'), me({ gpa: undefined }), NOW).verdict).toBe('check');
    expect(assessFit(get('jhu-som-sip'), me(), NOW).verdict).toBe('check');
  });

  it('marks programs whose deadline has passed', () => {
    expect(assessFit(get('nih-sip'), me(), '2027-02-01').verdict).toBe('closed');
  });

  it('ranks matching interests and places higher', () => {
    const a = assessFit(get('msk-qsure'), me({ year: 'sophomore' }), NOW);
    const b = assessFit(get('sinai-bigdata'), me({ year: 'sophomore' }), NOW);
    expect(a.score).toBeGreaterThan(b.score);
    expect(a.regionMatch).toBe(true);
  });
});

describe('programs added from your links', () => {
  it('can be looked up and filled in', () => {
    for (const [q, idx] of [
      ['CURE-RAI', 'hcc-cure-rai'],
      ['dana-farber', 'hcc-cure-rai'],
      ['cancer research interns', 'nci-cri'],
      ['weill cornell biostat', 'wcm-biostat'],
      ['cancer dynamics', 'columbia-iicd'],
      ['immigrant health', 'msk-immigrant-health'],
    ]) expect(searchInternshipCatalog(q)[0]?.id, q).toBe(idx);
  });

  it('marks first-year fit correctly', () => {
    expect(assessFit(get('columbia-iicd'), me(), NOW).verdict).toBe('fits');
    expect(assessFit(get('hcc-cure-rai'), me(), NOW).verdict).toBe('fits');
    expect(assessFit(get('wcm-biostat'), me(), NOW).verdict).toBe('fits');
  });
});
