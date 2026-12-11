import { useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ExternalLink, Plus, Search } from 'lucide-react';
import type { Award, AwardKind, AwardLevel, AwardObligation, AwardStatus, Citizenship, ClassYear, Recommender, RequirementStatus } from '../types';
import { localDate, setState, uid, useStore } from '../store/useStore';
import {
  AWARD_CLOSED,
  AWARD_KIND_LABEL,
  AWARD_LEVEL_LABEL,
  AWARD_PENDING,
  AWARD_PRE_SUBMIT,
  AWARD_REQUIREMENT_KINDS,
  AWARD_STATUS_LABEL,
  AWARD_STATUSES,
  AWARD_TONE,
  AWARD_WON,
  awardTasks,
  CITIZENSHIP_LABEL,
  CLASS_YEAR_LABEL,
  CLASS_YEARS,
  classYearOf,
  money,
  moneySummary,
  nextDeadline,
  OBLIGATION_LABEL,
  OBLIGATIONS,
  openTo,
  sortAwards,
  withAwardStatus,
} from '../engine/awards';
import { daysUntil, dueLabel, lettersIn, lettersNeeded, materials, waitingOn } from '../engine/internships';
import { fromCatalog, type CatalogAward } from '../data/awardCatalog';
import { ProgramLookup, RecheckNote, SuggestedView } from '../components/Programs';
import { ALL_AWARDS } from '../data/refreshData';
import { LetterWriters } from '../components/LetterWriters';
import { Ext, LettersPanel, Progress, RecommendersEditor, RequirementsEditor, RequirementsPanel } from '../components/ApplicationEditors';
import { Empty, Modal } from '../components/ui';
import { syncWriters } from '../engine/letterWriters';
import { formatDate, formatDateShort } from '../lib/format';
import { StackBar, Timeline } from '../components/viz';

const STATUS_COLOR: Record<AwardStatus, string> = {
  interested: 'var(--border-control)',
  preparing: 'var(--c4)',
  'campus-round': 'var(--behind)',
  submitted: 'var(--c2)',
  finalist: 'var(--c5)',
  awarded: 'var(--c3)',
  accepted: 'var(--strong)',
  'not-selected': 'var(--muted)',
  declined: 'var(--c7)',
  withdrawn: 'var(--line)',
};

const today = () => localDate();

function blank(): Award {
  return { id: uid(), name: '', funder: '', description: '', classYears: [], status: 'interested', requirements: [], recommenders: [], obligations: [], log: [], createdAt: today() };
}

function upsert(a: Award) {
  // Any new recommender joins your Recommenders list; known ones are linked, never duplicated.
  setState((s) => syncWriters({ ...s, awards: s.awards.some((x) => x.id === a.id) ? s.awards.map((x) => (x.id === a.id ? a : x)) : [...s.awards, a] }, today(), uid));
}

function patch(id: string, fn: (a: Award) => Award) {
  setState((s) => ({ ...s, awards: s.awards.map((x) => (x.id === id ? fn(x) : x)) }));
}

function Stage({ status }: { status: AwardStatus }) {
  return <span className={`stage stage-${AWARD_TONE[status]}`}>{AWARD_STATUS_LABEL[status]}</span>;
}

// ── Program list ──────────────────────────────────────────────────────────

const groupAward = (c: CatalogAward) => (c.found ? 'Found automatically (not hand-checked)' : c.level === 'national' ? 'National' : c.school?.name ?? 'Other');
const LOOKUP = {
  all: ALL_AWARDS,
  groupOf: groupAward,
  placeholder: 'Type an award, e.g. PURA, UURF, Goldwater, Truman',
  addHint: 'Add it by hand with Add award; the form takes the same details. Paid internships like the NIH SIP are on the Internships page.',
};

// ── Form ──────────────────────────────────────────────────────────────────

function ChipSet<T extends string>({ all, label, value, onChange, labels }: { all: T[]; label: string; value: T[]; onChange: (v: T[]) => void; labels: Record<T, string> }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {all.map((k) => {
        const on = value.includes(k);
        return (
          <button key={k} type="button" className={`chip int-chip ${on ? 'active' : ''}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])}>
            {on && <Check size={14} aria-hidden />} {labels[k]}
          </button>
        );
      })}
    </div>
  );
}

function AwardForm({ initial, onClose, onDelete }: { initial: Award; onClose: () => void; onDelete?: () => void }) {
  const [a, setA] = useState(initial);
  const { awards: all, letterWriters } = useStore();
  const isNew = !all.some((x) => x.id === initial.id);
  const set = <K extends keyof Award>(k: K, v: Award[K]) => setA((p) => ({ ...p, [k]: v }));
  const str = (v: string) => v || undefined;
  const num = (v: string) => (v === '' || Number.isNaN(Number(v)) ? undefined : Number(v));
  const funders = [...new Set(all.map((x) => x.funder).filter(Boolean))];

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        const saved = initial.status === a.status ? a : withAwardStatus({ ...a, status: initial.status }, a.status, today());
        upsert({ ...saved, recommenders: saved.recommenders.filter((r) => r.name.trim()) });
        onClose();
      }}
    >
      {isNew && !a.catalogId && (
        <div className="span-2 aw-form-lookup">
          <p className="field-label">Start from a known program</p>
          <ProgramLookup {...LOOKUP} compact trackedIds={new Set()} onPick={(c) => setA({ ...fromCatalog(c, today(), uid), id: a.id })} />
        </div>
      )}
      {a.catalogId && a.sourceUrls?.length ? (
        <div className="callout span-2 aw-source">
          <p>
            Filled in from the program’s pages (checked {formatDate(a.checkedOn)}). Check them before you rely on a date.{' '}
            {a.sourceUrls.map((u, n) => (
              <a key={u} href={u} target="_blank" rel="noreferrer">
                Source {n + 1}
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            ))}
          </p>
        </div>
      ) : null}

      <h3 className="form-section span-2">The award</h3>
      <label className="span-2">
        Name
        <input required value={a.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Summer PURA" />
      </label>
      <label>
        Given by
        <input value={a.funder} onChange={(e) => set('funder', e.target.value)} list="aw-funders" placeholder="e.g. Hopkins Office for Undergraduate Research" />
        <datalist id="aw-funders">
          {funders.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      </label>
      <label>
        Type
        <select value={a.kind ?? ''} onChange={(e) => set('kind', (e.target.value || undefined) as AwardKind)}>
          <option value="">Not set</option>
          {Object.entries(AWARD_KIND_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Amount (largest, in $)
        <input type="number" min={0} step={100} inputMode="numeric" value={a.amount ?? ''} onChange={(e) => set('amount', num(e.target.value))} placeholder="e.g. 6000" />
      </label>
      <label>
        Level
        <select value={a.level ?? ''} onChange={(e) => set('level', (e.target.value || undefined) as AwardLevel)}>
          <option value="">Not set</option>
          {Object.entries(AWARD_LEVEL_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="span-2">
        Money details
        <input value={a.amountNote ?? ''} onChange={(e) => set('amountNote', str(e.target.value))} placeholder="e.g. Up to $12,000 over three years; paid as a lump sum" />
      </label>
      <label>
        Term
        <input value={a.term ?? ''} onChange={(e) => set('term', str(e.target.value))} placeholder="e.g. Summer 2027" />
      </label>
      <label>
        Your priority
        <select value={a.priority ?? ''} onChange={(e) => set('priority', (e.target.value || undefined) as Award['priority'])}>
          <option value="">Not set</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </label>
      <label className="span-2">
        Description
        <textarea rows={3} value={a.description} onChange={(e) => set('description', e.target.value)} placeholder="What it funds and what they look for" />
      </label>

      <h3 className="form-section span-2">Who can apply</h3>
      <div className="span-2">
        <p className="field-label">Class years</p>
        <ChipSet all={CLASS_YEARS} label="Class years" value={a.classYears} onChange={(v) => set('classYears', v)} labels={CLASS_YEAR_LABEL} />
        <span className="hint">Leave all off if the program doesn’t say.</span>
      </div>
      <label>
        Citizenship
        <select value={a.citizenship ?? ''} onChange={(e) => set('citizenship', (e.target.value || undefined) as Citizenship)}>
          <option value="">Not stated</option>
          {Object.entries(CITIZENSHIP_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Minimum GPA
        <input type="number" min={0} max={4.3} step={0.01} value={a.minGpa ?? ''} onChange={(e) => set('minGpa', num(e.target.value))} placeholder="e.g. 3.0" />
      </label>
      <label className="check span-2">
        <input type="checkbox" checked={!!a.nominationRequired} onChange={(e) => set('nominationRequired', e.target.checked || undefined)} />
        Your school has to nominate you (campus round first)
      </label>
      <label className="span-2">
        Other eligibility
        <input value={a.eligibility ?? ''} onChange={(e) => set('eligibility', str(e.target.value))} placeholder="e.g. KSAS primary major, Pell Grant recipients, research in brain science" />
      </label>

      <h3 className="form-section span-2">Dates & status</h3>
      <label>
        Status
        <select value={a.status} onChange={(e) => set('status', e.target.value as AwardStatus)}>
          {AWARD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {AWARD_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Application opens
        <input type="date" value={a.opensOn ?? ''} onChange={(e) => set('opensOn', str(e.target.value))} />
      </label>
      <label>
        Campus or pre-application deadline
        <input type="date" value={a.internalDeadline ?? ''} onChange={(e) => set('internalDeadline', str(e.target.value))} />
      </label>
      <label>
        What that deadline is called
        <input value={a.internalDeadlineLabel ?? ''} onChange={(e) => set('internalDeadlineLabel', str(e.target.value))} placeholder="e.g. Pre-application, Campus nomination" />
      </label>
      <label>
        Final deadline
        <input type="date" value={a.deadline ?? ''} onChange={(e) => set('deadline', str(e.target.value))} />
      </label>
      <label>
        Decisions expected
        <input type="date" value={a.decisionExpected ?? ''} onChange={(e) => set('decisionExpected', str(e.target.value))} />
      </label>
      <label className="check span-2">
        <input type="checkbox" checked={!!a.rolling} onChange={(e) => set('rolling', e.target.checked || undefined)} />
        Rolling (closes when the money runs out, so apply early)
      </label>
      <label>
        Submitted on
        <input type="date" value={a.submittedOn ?? ''} onChange={(e) => set('submittedOn', str(e.target.value))} />
      </label>
      <label>
        Interview
        <input type="date" value={a.interviewOn ?? ''} onChange={(e) => set('interviewOn', str(e.target.value))} />
      </label>
      <label>
        Decision received
        <input type="date" value={a.decisionOn ?? ''} onChange={(e) => set('decisionOn', str(e.target.value))} />
      </label>
      <label>
        Accept award by
        <input type="date" value={a.acceptBy ?? ''} onChange={(e) => set('acceptBy', str(e.target.value))} />
      </label>
      <label>
        Amount you received ($)
        <input type="number" min={0} step={50} value={a.amountAwarded ?? ''} onChange={(e) => set('amountAwarded', num(e.target.value))} />
      </label>

      <h3 className="form-section span-2">What it asks for</h3>
      <RequirementsEditor list={a.requirements} onChange={(l) => set('requirements', l)} kinds={AWARD_REQUIREMENT_KINDS} hint="Pick everything that applies. You can add more than one essay." />

      <h3 className="form-section span-2">Letters</h3>
      <RecommendersEditor list={a.recommenders} onChange={(l) => set('recommenders', l)} known={letterWriters} requirements={a.requirements} />

      <h3 className="form-section span-2">If you win</h3>
      <div className="span-2">
        <ChipSet all={OBLIGATIONS} label="What you owe if you win" value={a.obligations} onChange={(v) => set('obligations', v as AwardObligation[])} labels={OBLIGATION_LABEL} />
      </div>
      <label className="span-2">
        Details
        <textarea rows={2} value={a.obligationNotes ?? ''} onChange={(e) => set('obligationNotes', str(e.target.value))} placeholder="e.g. Monthly reports; 10-page paper; talk at the spring symposium" />
      </label>

      <h3 className="form-section span-2">Links & notes</h3>
      <label>
        Program page
        <input type="url" value={a.programUrl ?? ''} onChange={(e) => set('programUrl', str(e.target.value))} placeholder="https://" />
      </label>
      <label>
        Application portal
        <input type="url" value={a.portalUrl ?? ''} onChange={(e) => set('portalUrl', str(e.target.value))} placeholder="https://" />
      </label>
      <label className="span-2">
        Portal username or email
        <input value={a.portalLogin ?? ''} onChange={(e) => set('portalLogin', str(e.target.value))} autoComplete="off" />
        <span className="hint">Which account you used. Keep passwords in your password manager, not here.</span>
      </label>
      <label>
        Contact
        <input value={a.contactName ?? ''} onChange={(e) => set('contactName', str(e.target.value))} placeholder="Advisor or program coordinator" />
      </label>
      <label>
        Contact email
        <input type="email" value={a.contactEmail ?? ''} onChange={(e) => set('contactEmail', str(e.target.value))} />
      </label>
      <label className="span-2">
        Why it fits you
        <textarea rows={2} value={a.fitNotes ?? ''} onChange={(e) => set('fitNotes', str(e.target.value))} placeholder="Points for your proposal and interview" />
      </label>
      <label className="span-2">
        Other notes
        <textarea rows={2} value={a.notes ?? ''} onChange={(e) => set('notes', str(e.target.value))} />
      </label>

      <div className="form-actions span-2">
        {onDelete && (
          <button type="button" className="btn btn-ghost danger spacer" onClick={onDelete}>
            Delete
          </button>
        )}
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          Save
        </button>
      </div>
    </form>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────

function DateLine({ a, now }: { a: Award; now: string }) {
  const due = nextDeadline(a, now);
  if (due) {
    const n = daysUntil(due.date, now);
    const text = due.label === 'Deadline' ? dueLabel(due.date, now) : `${due.label} ${dueLabel(due.date, now).toLowerCase().replace(/^due /, '')}`;
    return <span className={`int-date num ${n < 0 ? 'danger' : n <= 7 ? 'soon' : ''}`}>{text}</span>;
  }
  if (AWARD_PRE_SUBMIT.includes(a.status)) return <span className="int-date muted">{a.rolling ? 'Rolling' : 'No deadline set'}</span>;
  if (a.status === 'awarded' && a.acceptBy) return <span className="int-date soon num">{dueLabel(a.acceptBy, now, 'Accept')}</span>;
  if (a.status === 'finalist' && a.interviewOn && a.interviewOn >= now) return <span className="int-date num">{dueLabel(a.interviewOn, now, 'Interview')}</span>;
  if (AWARD_PENDING.includes(a.status) && a.decisionExpected) return <span className="int-date muted num">Decision ~{formatDateShort(a.decisionExpected)}</span>;
  if (a.submittedOn) return <span className="int-date muted num">Submitted {formatDateShort(a.submittedOn)}</span>;
  return null;
}

function Fact({ label, children, prose }: { label: string; children: React.ReactNode; prose?: boolean }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className={prose ? 'prose' : undefined}>{children}</dd>
    </>
  );
}

function AwardCard({ a, open, onToggle, onEdit, now, year }: { a: Award; open: boolean; onToggle: () => void; onEdit: () => void; now: string; year?: ClassYear }) {
  const { letterWriters } = useStore();
  const m = materials(a);
  const need = lettersNeeded(a);
  const wait = waitingOn(a);
  const bodyId = `aw-body-${a.id}`;
  const fit = openTo(a, year);
  const setReq = (rid: string, status: RequirementStatus) => patch(a.id, (x) => ({ ...x, requirements: x.requirements.map((r) => (r.id === rid ? { ...r, status } : r)) }));
  const setRec = (rid: string, p: Partial<Recommender>) => patch(a.id, (x) => ({ ...x, recommenders: x.recommenders.map((r) => (r.id === rid ? { ...r, ...p } : r)) }));
  const shownAmount = AWARD_WON.includes(a.status) ? (a.amountAwarded ?? a.amount) : a.amount;

  return (
    <article className={`mentor int-card ${open ? 'open' : ''} ${AWARD_CLOSED.includes(a.status) && a.status !== 'accepted' ? 'int-closed' : ''}`} id={`aw-${a.id}`}>
      <button className="int-head aw-head" onClick={onToggle} aria-expanded={open} aria-controls={bodyId}>
        <span className="aw-amount num" aria-label={shownAmount ? `Amount ${money(shownAmount)}` : 'Amount not set'}>
          {shownAmount ? money(shownAmount, true) : '—'}
        </span>
        <span className="int-id">
          <strong>{a.name}</strong>
          <span className="muted small">{[a.funder, a.term, a.kind && AWARD_KIND_LABEL[a.kind]].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="int-meta">
          <Progress done={m.done} total={m.total} label="Materials" />
          <Progress done={lettersIn(a)} total={need} label="Letters" />
        </span>
        <span className="int-right">
          <Stage status={a.status} />
          <DateLine a={a} now={now} />
        </span>
        <ChevronDown className="chev" size={20} aria-hidden />
      </button>
      {open && (
        <div className="mentor-body int-body" id={bodyId}>
          <div className="int-toolbar">
            <label className="int-status">
              <span className="muted small">Status</span>
              <select value={a.status} onChange={(e) => patch(a.id, (x) => withAwardStatus(x, e.target.value as AwardStatus, now))}>
                {AWARD_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {AWARD_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            <div className="row-actions tight">
              {a.portalUrl && <Ext href={a.portalUrl}>Open portal</Ext>}
              {a.programUrl && <Ext href={a.programUrl}>Program page</Ext>}
              <button className="btn btn-small" onClick={onEdit}>
                Edit
              </button>
            </div>
          </div>

          {fit === false && AWARD_PRE_SUBMIT.includes(a.status) && (
            <div className="callout int-callout warn">
              <p>
                This award lists {a.classYears.map((y) => CLASS_YEAR_LABEL[y].toLowerCase()).join(', ')}. Going by the graduation year in your profile, you don’t fit that this cycle. Check before you put time in.
              </p>
            </div>
          )}
          {a.nominationRequired && AWARD_PRE_SUBMIT.includes(a.status) && !a.internalDeadline && (
            <div className="callout int-callout">
              <p>This needs a campus nomination first. Ask your fellowships office for the campus deadline and add it under Edit.</p>
            </div>
          )}
          {a.status === 'campus-round' && a.deadline && (
            <div className="callout int-callout">
              <p>
                You’re through the campus step. The final application is {dueLabel(a.deadline, now).toLowerCase()} ({formatDate(a.deadline)}).
              </p>
            </div>
          )}
          {AWARD_PRE_SUBMIT.includes(a.status) && wait.length > 0 && a.deadline && daysUntil(a.deadline, now) <= 7 && (
            <div className="callout int-callout warn">
              <p>
                {dueLabel(a.deadline, now, 'The deadline is')} and {wait.length} {wait.length === 1 ? 'letter is' : 'letters are'} still out.
              </p>
            </div>
          )}

          <div className="int-grid">
            <RequirementsPanel app={a} onStatus={setReq} onEdit={onEdit} order={AWARD_REQUIREMENT_KINDS} />
            <LettersPanel app={a} onChange={setRec} onEdit={onEdit} now={now} known={letterWriters} onAdd={(r) => setState((s) => syncWriters({ ...s, awards: s.awards.map((x) => (x.id === a.id ? { ...x, recommenders: [...x.recommenders, r] } : x)) }, today(), uid))} />
          </div>

          <dl className="facts int-facts">
            {a.description && <Fact label="About" prose>{a.description}</Fact>}
            {(a.amount !== undefined || a.amountNote) && (
              <Fact label="Money">
                {a.amountNote || `Up to ${money(a.amount)}`}
                {a.amountAwarded !== undefined && AWARD_WON.includes(a.status) && <strong> · You received {money(a.amountAwarded)}</strong>}
              </Fact>
            )}
            {a.classYears.length > 0 && <Fact label="Class years">{a.classYears.map((y) => CLASS_YEAR_LABEL[y]).join(', ')}</Fact>}
            {a.citizenship && <Fact label="Citizenship">{CITIZENSHIP_LABEL[a.citizenship]}</Fact>}
            {a.minGpa !== undefined && <Fact label="Minimum GPA">{a.minGpa.toFixed(2)}</Fact>}
            {a.nominationRequired && <Fact label="Nomination">Your school nominates you first</Fact>}
            {a.eligibility && <Fact label="Eligibility">{a.eligibility}</Fact>}
            {a.opensOn && <Fact label="Opens">{formatDate(a.opensOn)}</Fact>}
            {a.internalDeadline && <Fact label={a.internalDeadlineLabel || 'Campus deadline'}>{formatDate(a.internalDeadline)}</Fact>}
            {a.deadline && (
              <Fact label="Final deadline">
                {formatDate(a.deadline)}
                {a.rolling && ' (rolling, may close sooner)'}
              </Fact>
            )}
            {!a.deadline && a.rolling && <Fact label="Deadline">Rolling</Fact>}
            {a.decisionExpected && <Fact label="Decisions expected">{formatDate(a.decisionExpected)}</Fact>}
            {a.interviewOn && <Fact label="Interview">{formatDate(a.interviewOn)}</Fact>}
            {a.acceptBy && <Fact label="Accept by">{formatDate(a.acceptBy)}</Fact>}
            {(a.obligations.length > 0 || a.obligationNotes) && (
              <Fact label="If you win" prose>
                {a.obligations.length > 0 && (
                  <span className="aw-oblig">
                    {a.obligations.map((o) => (
                      <span key={o} className="tag">
                        {OBLIGATION_LABEL[o]}
                      </span>
                    ))}
                  </span>
                )}
                {a.obligationNotes}
              </Fact>
            )}
            {a.portalLogin && <Fact label="Portal account">{a.portalLogin}</Fact>}
            {(a.contactName || a.contactEmail) && (
              <Fact label="Contact">
                {a.contactName}
                {a.contactEmail && (
                  <>
                    {a.contactName && ' · '}
                    <a href={`mailto:${a.contactEmail}`}>{a.contactEmail}</a>
                  </>
                )}
              </Fact>
            )}
            {a.priority && <Fact label="Priority">{a.priority[0].toUpperCase() + a.priority.slice(1)}</Fact>}
            {a.fitNotes && <Fact label="Why it fits" prose>{a.fitNotes}</Fact>}
            {a.notes && <Fact label="Notes" prose>{a.notes}</Fact>}
            {a.sourceUrls?.length ? (
              <Fact label="Sources">
                <span className="aw-sources">
                  {a.sourceUrls.map((u) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer">
                      {u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')} <ExternalLink size={12} aria-hidden />
                    </a>
                  ))}
                  {a.checkedOn && <span className="muted small">Checked {formatDate(a.checkedOn)}</span>}
                  <RecheckNote id={a.catalogId} />
                </span>
              </Fact>
            ) : null}
          </dl>

          {a.log.length > 0 && (
            <details className="disclosure">
              <summary>
                Activity <span className="muted small">· {a.log.length}</span>
                <ChevronDown className="chev" size={16} aria-hidden />
              </summary>
              <ol className="int-log">
                {[...a.log].reverse().map((l, n) => (
                  <li key={n}>
                    <span className="muted small num">{formatDate(l.date)}</span> {l.text}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      )}
    </article>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────

type Sort = 'next' | 'amount' | 'priority' | 'added';

export default function Awards() {
  const { awards, letterWriters, profile } = useStore();
  const now = today();
  const year = classYearOf(profile.gradYear, now);
  const [editing, setEditing] = useState<Award | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<'apps' | 'letters' | 'suggested'>(() => (window.location.hash.endsWith('/suggested') ? 'suggested' : 'apps'));
  const [status, setStatus] = useState<AwardStatus | 'all' | 'open'>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('next');
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<number>();

  const counts = Object.fromEntries(AWARD_STATUSES.map((s) => [s, awards.filter((a) => a.status === s).length])) as Record<AwardStatus, number>;
  const openCount = awards.filter((a) => !AWARD_CLOSED.includes(a.status)).length;
  const submitted = awards.filter((a) => !AWARD_PRE_SUBMIT.includes(a.status) && a.status !== 'withdrawn').length;
  const wonCount = awards.filter((a) => AWARD_WON.includes(a.status)).length;
  const { won, pending } = moneySummary(awards);
  const tasks = useMemo(() => awardTasks(awards, now), [awards, now]);
  const trackedIds = new Set(awards.map((a) => a.catalogId).filter(Boolean) as string[]);

  const shown = useMemo(() => {
    const prio = { high: 0, medium: 1, low: 2 };
    const list = awards.filter(
      (a) =>
        (status === 'all' || (status === 'open' ? !AWARD_CLOSED.includes(a.status) : a.status === status)) &&
        (!q || `${a.name} ${a.funder} ${a.description} ${a.recommenders.map((r) => r.name).join(' ')}`.toLowerCase().includes(q.toLowerCase())),
    );
    if (sort === 'next') return sortAwards(list, now);
    if (sort === 'amount') return [...list].sort((x, y) => (y.amount ?? -1) - (x.amount ?? -1));
    if (sort === 'priority') return [...list].sort((x, y) => (prio[x.priority ?? 'low'] ?? 3) - (prio[y.priority ?? 'low'] ?? 3) || (x.deadline ?? '9999').localeCompare(y.deadline ?? '9999'));
    return [...list].sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  }, [awards, status, q, sort, now]);

  const openCard = (id: string) => {
    setTab('apps');
    setStatus('all');
    setQ('');
    setOpen(id);
    requestAnimationFrame(() => document.getElementById(`aw-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  const pick = (c: CatalogAward) => {
    const existing = awards.find((a) => a.catalogId === c.id);
    if (existing) return openCard(existing.id);
    const a = fromCatalog(c, now, uid);
    upsert(a);
    openCard(a.id);
    setFlash(`Added ${c.name}. Check the dates against the program page, then add who you’ll ask for letters.`);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), 8000);
  };

  const remove = (a: Award) => {
    if (confirm(`Delete "${a.name}"? This removes its requirements, letters and notes.`)) {
      setState((s) => ({ ...s, awards: s.awards.filter((x) => x.id !== a.id) }));
      setEditing(null);
    }
  };

  const timelineItems = awards.flatMap((a) => {
    if (!AWARD_PRE_SUBMIT.includes(a.status)) return [];
    const items = [];
    if (a.internalDeadline && a.status !== 'campus-round') items.push({ id: `${a.id}|campus`, label: `${a.name} · ${a.internalDeadlineLabel || 'campus deadline'}`, date: a.internalDeadline, confirmed: true });
    if (a.deadline) items.push({ id: a.id, label: a.name, date: a.deadline, confirmed: true });
    return items;
  });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Awards & grants</h1>
          <p className="muted">Research grants, fellowships and scholarships you’re applying for: money, deadlines, materials, letters and what you owe if you win.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing(blank())}>
          <Plus size={16} aria-hidden /> Add award
        </button>
      </header>

      <section className="card aw-lookup-card" aria-labelledby="aw-lookup-h">
        <div className="card-head">
          <h2 id="aw-lookup-h">Add a program by name</h2>
        </div>
        <ProgramLookup {...LOOKUP} onPick={pick} trackedIds={trackedIds} autoFocus={awards.length === 0} />
      </section>

      {flash && (
        <p className="callout aw-flash" role="status">
          {flash}
        </p>
      )}

      {awards.length === 0 && tab !== 'suggested' ? (
        <Empty>
          <strong>No awards yet</strong>
          <p>Look one up above, add any award by hand, or see which awards you qualify for.</p>
          <div className="row-actions">
            <button className="btn" onClick={() => setTab('suggested')}>
              See suggested awards
            </button>
            <button className="btn btn-primary" onClick={() => setEditing(blank())}>
              <Plus size={16} aria-hidden /> Add your first award
            </button>
          </div>
        </Empty>
      ) : (
        <>
          {awards.length > 0 && (
          <>
          <section className="stats" aria-label="Summary">
            <div className="stat">
              <span className="stat-label">In progress</span>
              <span className="stat-value">{openCount}</span>
              <span className="muted small">{awards.length} tracked in all</span>
            </div>
            <div className="stat">
              <span className="stat-label">Submitted</span>
              <span className="stat-value">{submitted}</span>
              <span className="muted small">{counts.interested + counts.preparing} not yet started or sent</span>
            </div>
            <div className="stat">
              <span className="stat-label">Won</span>
              <span className="stat-value num">{money(won) || '$0'}</span>
              <span className="muted small">
                {wonCount} {wonCount === 1 ? 'award' : 'awards'}
              </span>
            </div>
            <div className="stat">
              <span className="stat-label">Still in play</span>
              <span className="stat-value num">{money(pending) || '$0'}</span>
              <span className="muted small">Largest amounts of open applications</span>
            </div>
          </section>

          {tasks.length > 0 && (
            <section className="card" aria-labelledby="aw-next">
              <div className="card-head">
                <h2 id="aw-next">Up next</h2>
                <span className="muted small">Campus and final deadlines in the next 3 weeks, letters, interviews</span>
              </div>
              <ul className="int-tasks">
                {tasks.slice(0, 8).map((t) => (
                  <li key={t.id} className={t.urgent ? 'urgent' : ''}>
                    <button className="link-btn" onClick={() => openCard(t.awardId)}>
                      {t.title}
                    </button>
                    <span className="muted small">{t.detail}</span>
                  </li>
                ))}
              </ul>
              {tasks.length > 8 && <p className="muted small">And {tasks.length - 8} more.</p>}
            </section>
          )}

          <section className="card research-viz" aria-labelledby="aw-pipe">
            <div className="card-head">
              <h2 id="aw-pipe">Pipeline</h2>
              <span className="muted small">Click a stage to filter</span>
            </div>
            <StackBar
              label="Awards by status. Pick one to filter"
              picked={status === 'all' || status === 'open' ? undefined : status}
              onPick={(k) => {
                setTab('apps');
                setStatus(status === k ? 'all' : (k as AwardStatus));
              }}
              segments={AWARD_STATUSES.map((s) => ({ key: s, label: AWARD_STATUS_LABEL[s], value: counts[s], color: STATUS_COLOR[s] }))}
            />
            {timelineItems.some((t) => t.date >= now) && (
              <>
                <h3 className="viz-sub">Deadlines ahead</h3>
                <Timeline today={now} items={timelineItems} onPick={(id) => openCard(id.split('|')[0])} />
              </>
            )}
          </section>
          </>
          )}

          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'apps'} className={tab === 'apps' ? 'active' : ''} onClick={() => setTab('apps')}>
              Awards <span className="muted">{awards.length}</span>
            </button>
            <button role="tab" aria-selected={tab === 'letters'} className={tab === 'letters' ? 'active' : ''} onClick={() => setTab('letters')}>
              Recommenders <span className="muted">{letterWriters.length}</span>
            </button>
            <button role="tab" aria-selected={tab === 'suggested'} className={tab === 'suggested' ? 'active' : ''} onClick={() => setTab('suggested')}>
              Suggested
            </button>
          </div>

          {tab === 'letters' ? (
            <LetterWriters here="award" onOpen={openCard} />
          ) : tab === 'suggested' ? (
            <SuggestedView all={ALL_AWARDS} trackedIds={trackedIds} onPick={pick} noun="awards" showRegions={false} extra={(c) => c.amountNote} />
          ) : (
            <>
              <div className="chips chips-scroll" role="group" aria-label="Filter by status">
                <button className={`chip ${status === 'all' ? 'active' : ''}`} aria-pressed={status === 'all'} onClick={() => setStatus('all')}>
                  All <span className="muted">{awards.length}</span>
                </button>
                <button className={`chip ${status === 'open' ? 'active' : ''}`} aria-pressed={status === 'open'} onClick={() => setStatus('open')}>
                  In progress <span className="muted">{openCount}</span>
                </button>
                {AWARD_STATUSES.filter((s) => counts[s] > 0 || status === s).map((s) => (
                  <button key={s} className={`chip ${status === s ? 'active' : ''}`} aria-pressed={status === s} onClick={() => setStatus(s)}>
                    {AWARD_STATUS_LABEL[s]} <span className="muted">{counts[s]}</span>
                  </button>
                ))}
              </div>
              <div className="filters">
                <span className="search-field">
                  <Search size={16} aria-hidden />
                  <input type="search" placeholder="Search your awards" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search your awards" />
                </span>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
                  <option value="next">Sort: next date</option>
                  <option value="amount">Sort: amount</option>
                  <option value="priority">Sort: priority</option>
                  <option value="added">Sort: recently added</option>
                </select>
              </div>
              <div className="mentor-list">
                {shown.map((a) => (
                  <AwardCard key={a.id} a={a} now={now} year={year} open={open === a.id} onToggle={() => setOpen(open === a.id ? null : a.id)} onEdit={() => setEditing(a)} />
                ))}
                {shown.length === 0 && (
                  <Empty>
                    <p>No awards match those filters.</p>
                    <button
                      className="btn"
                      onClick={() => {
                        setStatus('all');
                        setQ('');
                      }}
                    >
                      Clear filters
                    </button>
                  </Empty>
                )}
              </div>
            </>
          )}
        </>
      )}

      {editing && (
        <Modal title={awards.some((x) => x.id === editing.id) ? 'Edit award' : 'Add award'} onClose={() => setEditing(null)}>
          <AwardForm initial={awards.find((x) => x.id === editing.id) ?? editing} onClose={() => setEditing(null)} onDelete={awards.some((x) => x.id === editing.id) ? () => remove(editing) : undefined} />
        </Modal>
      )}
    </div>
  );
}
