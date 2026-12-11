import { useMemo, useState } from 'react';
import { Check, CircleHelp, ExternalLink, RefreshCw, Sparkles, X } from 'lucide-react';
import type { FitPrefs } from '../types';
import { localDate, setState, useStore } from '../store/useStore';
import { INTEREST_LABEL, INTERESTS, REGION_LABEL, REGIONS, searchEntries, type CatalogEntry } from '../data/catalog';
import { assessFit, EMPTY_PREFS, VERDICT_LABEL, type Fit, type Me, type Verdict } from '../engine/fit';
import { CLASS_YEAR_ONE, classYearOf, money } from '../engine/awards';
import { formatDate, formatDateShort } from '../lib/format';
import { dueLabel } from '../engine/internships';
import { watchNote } from '../engine/refresh';
import { REFRESHED_AT, watchFor } from '../data/refreshData';

/** What the twice-weekly recheck of a hand-checked program's pages turned up, if anything. */
export const recheckNote = (id: string | undefined, now: string) => (id ? watchNote(watchFor(id), now, formatDate) : undefined);

/** A note under a tracked card whose program pages changed since it was filled in. */
export function RecheckNote({ id }: { id?: string }) {
  const note = recheckNote(id, localDate());
  if (!note) return null;
  return (
    <p className="recheck-note small">
      <RefreshCw size={14} aria-hidden /> {note}
    </p>
  );
}

function SourceTags({ c, now }: { c: CatalogEntry; now: string }) {
  return (
    <>
      {c.found && <span className="tag tag-found">Found automatically</span>}
      {recheckNote(c.id, now) && <span className="tag tag-recheck">Recheck dates</span>}
    </>
  );
}

/** You, as far as eligibility checks are concerned. */
export function useMe(): Me {
  const { profile, academics } = useStore();
  return { year: classYearOf(profile.gradYear, localDate()), school: profile.school ?? '', gpa: academics.gpa, prefs: profile.fit ?? EMPTY_PREFS };
}

const setPrefs = (fn: (p: FitPrefs) => FitPrefs) => setState((s) => ({ ...s, profile: { ...s.profile, fit: fn(s.profile.fit ?? EMPTY_PREFS) } }));

const VERDICT_TAG: Record<Verdict, string> = { fits: 'tag-ok', check: '', no: 'tag-warn', closed: 'tag-warn' };

function VerdictTag({ fit }: { fit: Fit }) {
  return <span className={`tag ${VERDICT_TAG[fit.verdict]}`}>{VERDICT_LABEL[fit.verdict]}</span>;
}

/** One line of money and deadline for a program. */
function summary(c: CatalogEntry, now: string, withPay = true): string {
  const pay = withPay && c.amount ? `${c.amountNote?.startsWith('Up to') ? 'up to ' : ''}${money(c.amount)}` : '';
  const due = c.deadline ? (c.deadline < now && !c.rolling ? `closed ${formatDateShort(c.deadline)}` : `due ${formatDateShort(c.deadline)}`) : c.rolling ? 'rolling' : 'deadline not posted';
  return [c.school?.name ?? ('location' in c ? (c as { location?: string }).location : undefined), pay, due].filter(Boolean).join(' · ');
}

// ── Lookup ────────────────────────────────────────────────────────────────

/** Type a program name ("NIH SIP", "PURA") and fill in everything we know about it. */
export function ProgramLookup<T extends CatalogEntry>({
  all,
  onPick,
  trackedIds,
  placeholder,
  autoFocus,
  compact,
  addHint,
  groupOf,
}: {
  all: T[];
  onPick: (c: T) => void;
  trackedIds: Set<string>;
  placeholder: string;
  autoFocus?: boolean;
  compact?: boolean;
  /** What to do when nothing matches. */
  addHint: string;
  groupOf: (c: T) => string;
}) {
  const [q, setQ] = useState('');
  const [browse, setBrowse] = useState(false);
  const me = useMe();
  const now = localDate();
  const hits = useMemo(() => searchEntries(all, q), [all, q]);
  const groups = useMemo(() => {
    const m = new Map<string, T[]>();
    for (const c of all) m.set(groupOf(c), [...(m.get(groupOf(c)) ?? []), c]);
    return [...m.entries()];
  }, [all, groupOf]);

  const row = (c: T) => {
    const fit = assessFit(c, me, now);
    const tracked = trackedIds.has(c.id);
    return (
      <li key={c.id} className="aw-result">
        <div className="aw-result-main">
          <strong>{c.name}</strong>
          <span className="muted small">{summary(c, now)}</span>
          <span className="aw-result-tags">
            <VerdictTag fit={fit} />
            <SourceTags c={c} now={now} />
          </span>
        </div>
        <button type="button" className={`btn btn-small ${tracked ? '' : 'btn-primary'}`} onClick={() => onPick(c)}>
          {tracked ? 'Open' : 'Add & fill in'}
        </button>
      </li>
    );
  };

  return (
    <div className={`aw-lookup ${compact ? 'compact' : ''}`}>
      <label className="aw-lookup-field">
        <span className="visually-hidden">Look up a program</span>
        <Sparkles size={18} aria-hidden />
        <input type="search" value={q} autoFocus={autoFocus} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
      </label>
      <p className="hint">
        Fills in dates, eligibility, pay, materials and letters from the program’s own pages. {all.length} programs so far
        {REFRESHED_AT && `, rechecked ${formatDate(REFRESHED_AT)}`}.{' '}
        <button type="button" className="link-btn small" onClick={() => setBrowse(!browse)} aria-expanded={browse}>
          {browse ? 'Hide the list' : 'Browse all'}
        </button>
      </p>
      {q.trim() && (
        <ul className="aw-results" aria-live="polite">
          {hits.map(row)}
          {hits.length === 0 && (
            <li className="muted small aw-none">
              Nothing matches “{q.trim()}” yet. {addHint}
            </li>
          )}
        </ul>
      )}
      {browse && !q.trim() && (
        <div className="aw-browse">
          {groups.map(([g, list]) => (
            <section key={g}>
              <h3 className="viz-sub">{g}</h3>
              <ul className="aw-results">{list.map(row)}</ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

// ── About you ─────────────────────────────────────────────────────────────

function AboutYou({ showRegions }: { showRegions: boolean }) {
  const { profile, academics } = useStore();
  const me = useMe();
  const p = me.prefs;
  const toggle = <K extends 'interests' | 'regions'>(k: K, v: FitPrefs[K][number]) =>
    setPrefs((x) => ({ ...x, [k]: (x[k] as string[]).includes(v) ? (x[k] as string[]).filter((y) => y !== v) : [...x[k], v] }));

  return (
    <section className="card sg-about" aria-labelledby="sg-about-h">
      <div className="card-head">
        <h2 id="sg-about-h">About you</h2>
        <a className="link small" href="#settings">
          Edit profile
        </a>
      </div>
      <p className="muted small">
        {[
          me.year ? `You’re ${CLASS_YEAR_ONE[me.year]} (Class of ${profile.gradYear})` : 'Add your graduation year in Profile',
          profile.school ? profile.school : 'no school set',
          academics.gpa !== undefined ? `GPA ${academics.gpa.toFixed(2)}` : 'no GPA set',
        ].join(' · ')}
        . Saved in this browser with the rest of your data.
      </p>
      <div className="sg-about-grid">
        <label>
          Citizenship
          <select value={p.citizenship ?? ''} onChange={(e) => setPrefs((x) => ({ ...x, citizenship: (e.target.value || undefined) as FitPrefs['citizenship'] }))}>
            <option value="">Not set</option>
            <option value="citizen">US citizen</option>
            <option value="permanent-resident">US permanent resident</option>
            <option value="international">International student</option>
          </select>
        </label>
        <div>
          <p className="field-label">Interests</p>
          <div className="chips" role="group" aria-label="Interests">
            {INTERESTS.map((i) => {
              const on = p.interests.includes(i);
              return (
                <button key={i} type="button" className={`chip int-chip ${on ? 'active' : ''}`} aria-pressed={on} onClick={() => toggle('interests', i)}>
                  {on && <Check size={14} aria-hidden />} {INTEREST_LABEL[i]}
                </button>
              );
            })}
          </div>
        </div>
        {showRegions && (
          <div>
            <p className="field-label">Where you’d go</p>
            <div className="chips" role="group" aria-label="Places">
              {REGIONS.map((r) => {
                const on = p.regions.includes(r);
                return (
                  <button key={r} type="button" className={`chip int-chip ${on ? 'active' : ''}`} aria-pressed={on} onClick={() => toggle('regions', r)}>
                    {on && <Check size={14} aria-hidden />} {REGION_LABEL[r]}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

// ── Suggested ─────────────────────────────────────────────────────────────

const ICON = { true: Check, false: X, undefined: CircleHelp } as const;

const RANK: Record<Verdict, number> = { fits: 0, check: 1, closed: 2, no: 3 };

/** Qualify first, then worth checking; within each, best interest match, then soonest deadline. */
function byFit<T extends CatalogEntry>(a: { c: T; fit: Fit }, b: { c: T; fit: Fit }): number {
  return (
    RANK[a.fit.verdict] - RANK[b.fit.verdict] ||
    b.fit.score - a.fit.score ||
    Number(!!a.c.found) - Number(!!b.c.found) ||
    (a.c.deadline ?? '9999').localeCompare(b.c.deadline ?? '9999')
  );
}

/** The programs you can apply to that you aren't tracking yet, best first. Same order as the Suggested tab. */
export function topSuggestions<T extends CatalogEntry>(all: T[], me: Me, now: string, trackedIds: Set<string>, n: number): { c: T; fit: Fit }[] {
  return all
    .filter((c) => !trackedIds.has(c.id))
    .map((c) => ({ c, fit: assessFit(c, me, now) }))
    .filter((r) => r.fit.verdict === 'fits' || r.fit.verdict === 'check')
    .sort(byFit)
    .slice(0, n);
}

/** A short Suggested card for the Dashboard: name, money and deadline, verdict, and what matched. */
export function SuggestionTile<T extends CatalogEntry>({ c, fit, now, extra, onOpen }: { c: T; fit: Fit; now: string; extra?: string; onOpen: () => void }) {
  const misses = fit.checks.filter((x) => x.ok !== true).slice(0, 1);
  const hits = fit.checks.filter((x) => x.ok === true).slice(0, 2);
  return (
    <li className="sg-tile">
      <button type="button" className="sg-tile-btn" onClick={onOpen}>
        <span className="sg-tile-head">
          <strong>{c.name}</strong>
          <VerdictTag fit={fit} />
        </span>
        <span className="muted small">{c.host}</span>
        {extra && <span className="muted small">{extra}</span>}
        <span className="muted small num">
          {summary(c, now, !extra)}
          {c.deadline && c.deadline >= now && !c.rolling && ` (${dueLabel(c.deadline, now).toLowerCase()})`}
        </span>
        <ul className="sg-checks">
          {[...hits, ...misses].map((x) => {
            const I = ICON[String(x.ok) as 'true' | 'false' | 'undefined'];
            return (
              <li key={x.text} className={x.ok === true ? 'ok' : x.ok === false ? 'no' : 'unk'}>
                <I size={14} aria-hidden />
                {x.text}
              </li>
            );
          })}
        </ul>
      </button>
    </li>
  );
}

/**
 * Programs from the built-in list ranked for you: ones you qualify for first,
 * then ones worth checking, sorted by how well they match your interests and
 * by deadline. Ones you can't apply to are hidden unless you ask.
 */
export function SuggestedView<T extends CatalogEntry>({
  all,
  trackedIds,
  onPick,
  noun,
  showRegions,
  extra,
}: {
  all: T[];
  trackedIds: Set<string>;
  onPick: (c: T) => void;
  noun: string;
  showRegions: boolean;
  /** Extra facts to show for an entry, e.g. location and dates. */
  extra?: (c: T) => string | undefined;
}) {
  const me = useMe();
  const now = localDate();
  const [show, setShow] = useState<Verdict | 'open'>('open');
  const [onlyInterests, setOnlyInterests] = useState(false);
  const [source, setSource] = useState<'all' | 'hand' | 'found'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const foundCount = all.filter((c) => c.found).length;

  const rated = useMemo(
    () => all.filter((c) => source === 'all' || (source === 'found') === !!c.found).map((c) => ({ c, fit: assessFit(c, me, now) })),
    [all, me, now, source],
  );
  const count = (v: Verdict) => rated.filter((r) => r.fit.verdict === v).length;
  const list = rated
    .filter((r) => (show === 'open' ? r.fit.verdict === 'fits' || r.fit.verdict === 'check' : r.fit.verdict === show))
    .filter((r) => !onlyInterests || !me.prefs.interests.length || r.fit.interestHits.length > 0)
    .sort(byFit);

  return (
    <>
      <AboutYou showRegions={showRegions} />
      <div className="chips chips-scroll" role="group" aria-label="Show">
        <button className={`chip ${show === 'open' ? 'active' : ''}`} aria-pressed={show === 'open'} onClick={() => setShow('open')}>
          You can apply <span className="muted">{count('fits') + count('check')}</span>
        </button>
        {(['fits', 'check', 'closed', 'no'] as Verdict[]).map((v) => (
          <button key={v} className={`chip ${show === v ? 'active' : ''}`} aria-pressed={show === v} onClick={() => setShow(v)}>
            {VERDICT_LABEL[v]} <span className="muted">{count(v)}</span>
          </button>
        ))}
        {me.prefs.interests.length > 0 && (
          <label className="check small sg-only">
            <input type="checkbox" checked={onlyInterests} onChange={(e) => setOnlyInterests(e.target.checked)} />
            Only my interests
          </label>
        )}
      </div>
      {foundCount > 0 && (
        <div className="chips" role="group" aria-label="Source">
          {(
            [
              ['all', 'All sources', all.length],
              ['hand', 'Hand-checked', all.length - foundCount],
              ['found', 'Found automatically', foundCount],
            ] as const
          ).map(([k, label, n]) => (
            <button key={k} className={`chip ${source === k ? 'active' : ''}`} aria-pressed={source === k} onClick={() => setSource(k)}>
              {label} <span className="muted">{n}</span>
            </button>
          ))}
        </div>
      )}
      <p className="muted small">
        “You qualify” means nothing in the program’s published eligibility rules you out, not that you’re competitive. “Worth checking” means a rule isn’t stated or a profile field isn’t
        set. “Found automatically” programs come from NSF’s award records or a web search{REFRESHED_AT ? ` (last run ${formatDate(REFRESHED_AT)})` : ''} and haven’t been
        checked by hand.
      </p>

      <div className="sg-list">
        {list.map(({ c, fit }) => {
          const tracked = trackedIds.has(c.id);
          const isOpen = open === c.id;
          return (
            <article key={c.id} className="card sg-card">
              <div className="sg-head">
                <div className="sg-id">
                  <strong>{c.name}</strong>
                  <span className="muted small">{c.host}</span>
                  {extra?.(c) && <span className="muted small">{extra(c)}</span>}
                  <span className="muted small num">
                    {summary(c, now, !extra?.(c))}
                    {c.deadline && c.deadline >= now && !c.rolling && ` (${dueLabel(c.deadline, now).toLowerCase()})`}
                  </span>
                </div>
                <div className="sg-side">
                  <VerdictTag fit={fit} />
                  <SourceTags c={c} now={now} />
                  <button type="button" className={`btn btn-small ${tracked ? '' : 'btn-primary'}`} onClick={() => onPick(c)}>
                    {tracked ? 'Open' : 'Add & fill in'}
                  </button>
                </div>
              </div>
              <ul className="sg-checks">
                {fit.checks.map((x) => {
                  const I = ICON[String(x.ok) as 'true' | 'false' | 'undefined'];
                  return (
                    <li key={x.text} className={x.ok === true ? 'ok' : x.ok === false ? 'no' : 'unk'}>
                      <I size={14} aria-hidden />
                      <span className="visually-hidden">{x.ok === true ? 'Yes: ' : x.ok === false ? 'No: ' : 'Unclear: '}</span>
                      {x.text}
                    </li>
                  );
                })}
              </ul>
              {isOpen && (
                <div className="sg-more">
                  <p>{c.description}</p>
                  {recheckNote(c.id, now) && (
                    <p className="recheck-note small">
                      <RefreshCw size={14} aria-hidden /> {recheckNote(c.id, now)}
                    </p>
                  )}
                  {c.caution && <p className="muted small">To confirm: {c.caution}</p>}
                  <p className="muted small">
                    {c.found ? 'Found' : 'Checked'} {formatDate(c.checkedOn)} ·{' '}
                    {c.sourceUrls.map((u, n) => (
                      <a key={u} href={u} target="_blank" rel="noreferrer" className="sg-src">
                        Source {n + 1} <ExternalLink size={12} aria-hidden />
                        <span className="visually-hidden"> (opens in a new tab)</span>
                      </a>
                    ))}
                  </p>
                </div>
              )}
              <button type="button" className="link-btn small sg-toggle" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : c.id)}>
                {isOpen ? 'Less' : 'What it is'}
              </button>
            </article>
          );
        })}
        {list.length === 0 && <p className="muted">No {noun} in this group.</p>}
      </div>
    </>
  );
}
