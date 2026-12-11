import { describe, expect, it } from 'vitest';
import { checkLead, findDates, htmlToText, nameOnPage, reuFromNsf, siteUrlFromAbstract, updateWatch, watchNote, type Lead, type SourceCheck } from './refresh';

const fmt = (d: string) => d;

describe('reading pages', () => {
  it('strips scripts, tags and entities', () => {
    expect(htmlToText('<p>Due&nbsp;<b>Feb 1</b>, 2027</p><script>var x="Jan 1, 2030"</script>')).toBe('Due Feb 1 , 2027');
  });

  it('finds dates in the common formats', () => {
    expect(findDates('Apply by February 1, 2027. Opens 1 November 2026; decisions 4/15/2027 or 2027-05-01. Bad: Feb 30, 2027')).toEqual([
      '2026-11-01',
      '2027-02-01',
      '2027-04-15',
      '2027-05-01',
    ]);
    expect(findDates('Sept. 3rd, 2027')).toEqual(['2027-09-03']);
    expect(findDates(htmlToText('Due <b>Feb 1</b>, 2027'))).toEqual(['2027-02-01']);
  });
});

describe('rechecking entries', () => {
  const src = (upcoming: string[], status: number | null = 200): SourceCheck => ({ url: 'https://x.org', status, upcoming });
  const entry = { deadline: '2027-02-01' };

  it('records a baseline without flagging it', () => {
    const w = updateWatch(undefined, entry, [src(['2027-02-01', '2027-03-01'])], '2026-12-11');
    expect(w.changedOn).toBeUndefined();
    expect(w.nextCycle).toBeUndefined();
  });

  it('flags newly posted dates, ignoring the known deadline', () => {
    const first = updateWatch(undefined, entry, [src(['2027-02-01'])], '2026-12-11');
    const w = updateWatch(first, entry, [src(['2027-02-01', '2028-01-15'])], '2026-12-14');
    expect(w.added).toEqual(['2028-01-15']);
    expect(watchNote(w, '2026-12-20', fmt)).toContain('2028-01-15');
  });

  it('keeps the last dates when a page is down, so outages are not changes', () => {
    const first = updateWatch(undefined, entry, [src(['2027-03-01'])], '2026-12-11');
    const down = updateWatch(first, entry, [src([], null)], '2026-12-14');
    const back = updateWatch(down, entry, [src(['2027-03-01'])], '2026-12-18');
    expect(back.added).toBeUndefined();
  });

  it('notes a next cycle once the listed deadline has passed', () => {
    const w = updateWatch(undefined, { deadline: '2026-09-01' }, [src(['2027-09-01'])], '2026-12-11');
    expect(w.nextCycle).toBe(true);
  });

  it('flags pages that are gone', () => {
    expect(updateWatch(undefined, entry, [src([], 404)], '2026-12-11').broken).toBe(true);
    expect(updateWatch(undefined, entry, [src([], 403)], '2026-12-11').broken).toBeUndefined();
  });
});

describe('NSF REU sites', () => {
  const award = {
    id: '123',
    title: 'REU Site: Molecular Basis of Cancer',
    abstractText: 'This REU Site award will support 10 students during the summers of 2027-2029. Students apply through NSF ETAP (https://etap.nsf.gov). More information at https://bio.example.edu/reu.',
    awardeeName: 'Example University',
    perfCity: 'BALTIMORE',
    perfStateCode: 'MD',
    piFirstName: 'Ada',
    piLastName: 'Lovelace',
    expDate: '08/31/2029',
    dirAbbr: 'BIO',
  };

  it('maps an award to a site with its own page', () => {
    const s = reuFromNsf(award)!;
    expect(s).toMatchObject({ title: 'Molecular Basis of Cancer', city: 'Baltimore', region: 'baltimore-dc', url: 'https://bio.example.edu/reu', summers: '2027-2029', students: 10, etap: true, endsOn: '2029-08-31' });
    expect(s.interests).toContain('cancer');
  });

  it('skips non-REU awards and unrelated fields', () => {
    expect(reuFromNsf({ ...award, title: 'Ice core chronology' })).toBeNull();
    expect(reuFromNsf({ ...award, title: 'REU Site: Applied Terrestrial Ecology' })).toBeNull();
    expect(reuFromNsf({ ...award, title: 'REU Site: Environmental Health Disparities' })).not.toBeNull();
    expect(reuFromNsf({ ...award, title: 'REU Site: Extremal Graph Theory', abstractText: 'Pure mathematics.', dirAbbr: 'MPS' })).toBeNull();
  });

  it('keeps titles readable', () => {
    expect(reuFromNsf({ ...award, title: 'REU Site: in Neural Science' })!.title).toBe('REU Site in Neural Science');
  });

  it('skips NSF links when picking the site page', () => {
    expect(siteUrlFromAbstract('via https://etap.nsf.gov, see https://a.edu/x).')).toBe('https://a.edu/x');
  });
});

describe('leads', () => {
  const lead: Lead = { id: 'found-x', name: 'Smith Family Pre-Health Scholarship', host: 'Smith Foundation', kind: 'scholarship', url: 'https://s.org', description: '', deadline: '2027-03-01', interests: [], classYears: [], foundOn: '2026-12-11' };

  it('needs the name on the page', () => {
    expect(nameOnPage(lead.name, 'The Smith Family Pre-Health Scholarship supports...')).toBe(true);
    expect(checkLead(lead, 'An unrelated page')).toBeNull();
  });

  it('drops a deadline the page does not show', () => {
    expect(checkLead(lead, 'Smith Family Pre-Health Scholarship. Applications due March 1, 2027.')?.deadline).toBe('2027-03-01');
    expect(checkLead(lead, 'Smith Family Pre-Health Scholarship. Applications due soon.')?.deadline).toBeUndefined();
  });
});
