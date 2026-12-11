import { useMemo, useState } from 'react';
import { BriefcaseMedical, ChevronDown, Plus, Search } from 'lucide-react';
import { Ext, LettersPanel, Progress, RecommendersEditor, RequirementsEditor, RequirementsPanel } from '../components/ApplicationEditors';
import type { Internship, InternshipStatus, Recommender, RequirementStatus } from '../types';
import { localDate, setState, uid, useStore } from '../store/useStore';
import {
  CLOSED,
  daysUntil,
  dueLabel,
  INTERNSHIP_STATUS_LABEL,
  INTERNSHIP_STATUSES,
  INTERNSHIP_TONE,
  internshipTasks,
  joinInternship,
  lettersIn,
  lettersNeeded,
  materials,
  PENDING,
  PRE_SUBMIT,
  sortInternships,
  waitingOn,
  withStatus,
} from '../engine/internships';
import { Empty, Modal } from '../components/ui';
import { syncWriters } from '../engine/letterWriters';
import { ProgramLookup, RecheckNote, SuggestedView } from '../components/Programs';
import { ALL_INTERNSHIPS } from '../data/refreshData';
import { LetterWriters } from '../components/LetterWriters';
import { internshipFromCatalog, type CatalogInternship } from '../data/internshipCatalog';
import { REGION_LABEL } from '../data/catalog';
import { formatDate, formatDateShort } from '../lib/format';
import { StackBar, Timeline } from '../components/viz';

const STATUS_COLOR: Record<InternshipStatus, string> = {
  interested: 'var(--border-control)',
  preparing: 'var(--c4)',
  'awaiting-recs': 'var(--behind)',
  applied: 'var(--c2)',
  interview: 'var(--c5)',
  waitlisted: 'var(--below)',
  accepted: 'var(--c3)',
  committed: 'var(--strong)',
  rejected: 'var(--muted)',
  declined: 'var(--c7)',
  withdrawn: 'var(--line)',
};

const today = () => localDate();

function blank(): Internship {
  return { id: uid(), title: '', organization: '', description: '', status: 'interested', requirements: [], recommenders: [], log: [], createdAt: today() };
}

function upsert(i: Internship) {
  setState((s) => {
    const exists = s.internships.some((x) => x.id === i.id);
    // Any new recommender joins your Recommenders list; known ones are linked, never duplicated.
    return syncWriters({ ...s, internships: exists ? s.internships.map((x) => (x.id === i.id ? i : x)) : [...s.internships, i] }, today(), uid);
  });
}

function patch(id: string, fn: (i: Internship) => Internship) {
  setState((s) => ({ ...s, internships: s.internships.map((x) => (x.id === id ? fn(x) : x)) }));
}

function Stage({ status }: { status: InternshipStatus }) {
  return <span className={`stage stage-${INTERNSHIP_TONE[status]}`}>{INTERNSHIP_STATUS_LABEL[status]}</span>;
}

// ── Program list ──────────────────────────────────────────────────────────

const groupInternship = (c: CatalogInternship) =>
  c.id.startsWith('nsf-reu-') ? `NSF REU sites · ${REGION_LABEL[c.region ?? 'elsewhere']}` : c.found ? 'Found automatically (not hand-checked)' : REGION_LABEL[c.region ?? 'elsewhere'];
const LOOKUP = {
  all: ALL_INTERNSHIPS,
  groupOf: groupInternship,
  placeholder: 'Type a program, e.g. NIH SIP, QSURE, Fred Hutch, CRI',
  addHint: 'Add it by hand with Add internship; the form takes the same details.',
};

// ── Form ──────────────────────────────────────────────────────────────────

function InternshipForm({ initial, onClose, onDelete }: { initial: Internship; onClose: () => void; onDelete?: () => void }) {
  const [i, setI] = useState(initial);
  const { internships: all, letterWriters } = useStore();
  const set = <K extends keyof Internship>(k: K, v: Internship[K]) => setI((p) => ({ ...p, [k]: v }));
  const str = (v: string) => v || undefined;
  const orgs = [...new Set(all.map((x) => x.organization).filter(Boolean))];

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        const saved = initial.status === i.status ? i : withStatus({ ...i, status: initial.status }, i.status, today());
        upsert({ ...saved, recommenders: saved.recommenders.filter((r) => r.name.trim()) });
        onClose();
      }}
    >
      {!all.some((x) => x.id === initial.id) && !i.catalogId && (
        <div className="span-2 aw-form-lookup">
          <p className="field-label">Start from a known program</p>
          <ProgramLookup {...LOOKUP} compact trackedIds={new Set()} onPick={(c) => setI({ ...internshipFromCatalog(c, today(), uid), id: i.id })} />
        </div>
      )}
      {i.catalogId && i.sourceUrls?.length ? (
        <div className="callout span-2 aw-source">
          <p>
            Filled in from the program’s pages (checked {formatDate(i.checkedOn)}). Check them before you rely on a date.{' '}
            {i.sourceUrls.map((u, n) => (
              <a key={u} href={u} target="_blank" rel="noreferrer">
                Source {n + 1}
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            ))}
          </p>
        </div>
      ) : null}
      <h3 className="form-section span-2">The internship</h3>
      <label className="span-2">
        Title
        <input required value={i.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Summer Undergraduate Research Fellowship" />
      </label>
      <label>
        Organization
        <input value={i.organization} onChange={(e) => set('organization', e.target.value)} list="int-orgs" placeholder="e.g. Memorial Sloan Kettering" />
        <datalist id="int-orgs">
          {orgs.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      </label>
      <label>
        Location
        <input value={i.location ?? ''} onChange={(e) => set('location', str(e.target.value))} placeholder="e.g. New York, NY" />
      </label>
      <label>
        Format
        <select value={i.format ?? ''} onChange={(e) => set('format', (e.target.value || undefined) as Internship['format'])}>
          <option value="">Not sure</option>
          <option value="in-person">In person</option>
          <option value="hybrid">Hybrid</option>
          <option value="remote">Remote</option>
        </select>
      </label>
      <label>
        Term
        <input value={i.term ?? ''} onChange={(e) => set('term', str(e.target.value))} placeholder="e.g. Summer 2027" />
      </label>
      <label>
        Program starts
        <input type="date" value={i.startDate ?? ''} onChange={(e) => set('startDate', str(e.target.value))} />
      </label>
      <label>
        Program ends
        <input type="date" value={i.endDate ?? ''} onChange={(e) => set('endDate', str(e.target.value))} />
      </label>
      <label>
        Pay or stipend
        <input value={i.compensation ?? ''} onChange={(e) => set('compensation', str(e.target.value))} placeholder="e.g. $5,000 + housing, Unpaid" />
      </label>
      <label>
        Your priority
        <select value={i.priority ?? ''} onChange={(e) => set('priority', (e.target.value || undefined) as Internship['priority'])}>
          <option value="">Not set</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </label>
      <label className="span-2">
        Description
        <textarea rows={4} value={i.description} onChange={(e) => set('description', e.target.value)} placeholder="What you'd do, who runs it, what it offers" />
      </label>
      <label className="span-2">
        Eligibility
        <input value={i.eligibility ?? ''} onChange={(e) => set('eligibility', str(e.target.value))} placeholder="e.g. Rising juniors and seniors, US citizens or permanent residents, GPA 3.0+" />
      </label>

      <h3 className="form-section span-2">Portal & links</h3>
      <label>
        Application portal
        <input type="url" value={i.portalUrl ?? ''} onChange={(e) => set('portalUrl', str(e.target.value))} placeholder="https://" />
      </label>
      <label>
        Program page
        <input type="url" value={i.programUrl ?? ''} onChange={(e) => set('programUrl', str(e.target.value))} placeholder="https://" />
      </label>
      <label className="span-2">
        Portal username or email
        <input value={i.portalLogin ?? ''} onChange={(e) => set('portalLogin', str(e.target.value))} autoComplete="off" />
        <span className="hint">Which account you used. Don't store passwords here; keep them in your password manager.</span>
      </label>
      <label>
        Program contact
        <input value={i.contactName ?? ''} onChange={(e) => set('contactName', str(e.target.value))} placeholder="Coordinator or PI" />
      </label>
      <label>
        Contact email
        <input type="email" value={i.contactEmail ?? ''} onChange={(e) => set('contactEmail', str(e.target.value))} />
      </label>

      <h3 className="form-section span-2">Dates & status</h3>
      <label>
        Status
        <select value={i.status} onChange={(e) => set('status', e.target.value as InternshipStatus)}>
          {INTERNSHIP_STATUSES.map((s) => (
            <option key={s} value={s}>
              {INTERNSHIP_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Application deadline
        <input type="date" value={i.deadline ?? ''} onChange={(e) => set('deadline', str(e.target.value))} />
      </label>
      <label className="check span-2">
        <input type="checkbox" checked={!!i.rolling} onChange={(e) => set('rolling', e.target.checked || undefined)} />
        Rolling admissions (apply early)
      </label>
      <label>
        Applied on
        <input type="date" value={i.appliedOn ?? ''} onChange={(e) => set('appliedOn', str(e.target.value))} />
      </label>
      <label>
        Decisions expected
        <input type="date" value={i.decisionExpected ?? ''} onChange={(e) => set('decisionExpected', str(e.target.value))} />
      </label>
      <label>
        Interview
        <input type="date" value={i.interviewOn ?? ''} onChange={(e) => set('interviewOn', str(e.target.value))} />
      </label>
      <label>
        Decision received
        <input type="date" value={i.decisionOn ?? ''} onChange={(e) => set('decisionOn', str(e.target.value))} />
      </label>
      <label>
        Reply to offer by
        <input type="date" value={i.offerDeadline ?? ''} onChange={(e) => set('offerDeadline', str(e.target.value))} />
      </label>

      <h3 className="form-section span-2">Requirements</h3>
      <RequirementsEditor list={i.requirements} onChange={(l) => set('requirements', l)} />

      <h3 className="form-section span-2">Letters</h3>
      <RecommendersEditor list={i.recommenders} onChange={(l) => set('recommenders', l)} known={letterWriters} requirements={i.requirements} />

      <h3 className="form-section span-2">Notes</h3>
      <label className="span-2">
        Why it fits you
        <textarea rows={3} value={i.fitNotes ?? ''} onChange={(e) => set('fitNotes', str(e.target.value))} placeholder="Points for your essays and interview" />
      </label>
      <label className="span-2">
        Interview notes
        <textarea rows={2} value={i.interviewNotes ?? ''} onChange={(e) => set('interviewNotes', str(e.target.value))} placeholder="Who you spoke with, what they asked" />
      </label>
      <label className="span-2">
        Other notes
        <textarea rows={2} value={i.notes ?? ''} onChange={(e) => set('notes', str(e.target.value))} />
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

function DateLine({ i, now }: { i: Internship; now: string }) {
  if (PRE_SUBMIT.includes(i.status)) {
    if (i.deadline) {
      const n = daysUntil(i.deadline, now);
      return <span className={`int-date num ${n < 0 ? 'danger' : n <= 7 ? 'soon' : ''}`}>{dueLabel(i.deadline, now)}</span>;
    }
    return <span className="int-date muted">{i.rolling ? 'Rolling' : 'No deadline set'}</span>;
  }
  if (i.status === 'accepted' && i.offerDeadline) return <span className="int-date soon num">{dueLabel(i.offerDeadline, now, 'Reply')}</span>;
  if (i.status === 'interview' && i.interviewOn && i.interviewOn >= now) return <span className="int-date num">{dueLabel(i.interviewOn, now, 'Interview')}</span>;
  if (PENDING.includes(i.status) && i.decisionExpected) return <span className="int-date muted num">Decision ~{formatDateShort(i.decisionExpected)}</span>;
  if (i.appliedOn) return <span className="int-date muted num">Applied {formatDateShort(i.appliedOn)}</span>;
  return null;
}

function InternshipCard({ i, open, onToggle, onEdit, now }: { i: Internship; open: boolean; onToggle: () => void; onEdit: () => void; now: string }) {
  const { letterWriters } = useStore();
  const m = materials(i);
  const need = lettersNeeded(i);
  const wait = waitingOn(i);
  const bodyId = `int-body-${i.id}`;
  const setReq = (rid: string, status: RequirementStatus) => patch(i.id, (x) => ({ ...x, requirements: x.requirements.map((r) => (r.id === rid ? { ...r, status } : r)) }));
  const setRec = (rid: string, p: Partial<Recommender>) => patch(i.id, (x) => ({ ...x, recommenders: x.recommenders.map((r) => (r.id === rid ? { ...r, ...p } : r)) }));
  const allLettersIn = need > 0 && lettersIn(i) >= need;

  return (
    <article className={`mentor int-card ${open ? 'open' : ''} ${CLOSED.includes(i.status) && i.status !== 'committed' ? 'int-closed' : ''}`} id={`int-${i.id}`}>
      <button className="int-head" onClick={onToggle} aria-expanded={open} aria-controls={bodyId}>
        <span className="int-id">
          <strong>{i.title}</strong>
          <span className="muted small">{[i.organization, i.location, i.term].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="int-meta">
          <Progress done={m.done} total={m.total} label="Materials" />
          <Progress done={lettersIn(i)} total={need} label="Letters" />
        </span>
        <span className="int-right">
          <Stage status={i.status} />
          <DateLine i={i} now={now} />
        </span>
        <ChevronDown className="chev" size={20} aria-hidden />
      </button>
      {open && (
        <div className="mentor-body int-body" id={bodyId}>
          <div className="int-toolbar">
            <label className="int-status">
              <span className="muted small">Status</span>
              <select value={i.status} onChange={(e) => patch(i.id, (x) => withStatus(x, e.target.value as InternshipStatus, now))}>
                {INTERNSHIP_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {INTERNSHIP_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            <div className="row-actions tight">
              {i.portalUrl && <Ext href={i.portalUrl}>Open portal</Ext>}
              {i.programUrl && <Ext href={i.programUrl}>Program page</Ext>}
              <button className="btn btn-small" onClick={onEdit}>
                Edit
              </button>
            </div>
          </div>

          {i.status === 'awaiting-recs' && allLettersIn && (
            <div className="callout int-callout">
              <p>All {need} letters are in. Mark this application complete?</p>
              <button className="btn btn-small btn-primary" onClick={() => patch(i.id, (x) => withStatus(x, 'applied', now))}>
                Mark complete
              </button>
            </div>
          )}
          {PRE_SUBMIT.includes(i.status) && wait.length > 0 && i.deadline && daysUntil(i.deadline, now) <= 7 && (
            <div className="callout int-callout warn">
              <p>
                {dueLabel(i.deadline, now, 'The deadline is')} and {wait.length} {wait.length === 1 ? 'letter is' : 'letters are'} still out. Many portals let you submit
                first; letters can follow. Check this program's rules.
              </p>
            </div>
          )}
          {i.status === 'committed' && !i.experienceId && (
            <div className="callout int-callout">
              <p>You accepted this offer. Add it to Experiences so you can log hours and write your AMCAS description.</p>
              <button className="btn btn-small btn-primary" onClick={() => setState((s) => joinInternship(s, i, now))}>
                <BriefcaseMedical size={14} aria-hidden /> Add to Experiences
              </button>
            </div>
          )}

          <div className="int-grid">
            <RequirementsPanel app={i} onStatus={setReq} onEdit={onEdit} />
            <LettersPanel app={i} onChange={setRec} onEdit={onEdit} now={now} known={letterWriters} onAdd={(r) => setState((s) => syncWriters({ ...s, internships: s.internships.map((x) => (x.id === i.id ? { ...x, recommenders: [...x.recommenders, r] } : x)) }, today(), uid))} />
          </div>

          <dl className="facts int-facts">
            {i.description && (
              <>
                <dt>Description</dt>
                <dd className="prose">{i.description}</dd>
              </>
            )}
            {i.eligibility && (
              <>
                <dt>Eligibility</dt>
                <dd>{i.eligibility}</dd>
              </>
            )}
            {(i.startDate || i.endDate) && (
              <>
                <dt>Program dates</dt>
                <dd className="num">
                  {formatDate(i.startDate) || '?'} – {formatDate(i.endDate) || '?'}
                </dd>
              </>
            )}
            {i.format && (
              <>
                <dt>Format</dt>
                <dd>{i.format === 'in-person' ? 'In person' : i.format === 'hybrid' ? 'Hybrid' : 'Remote'}</dd>
              </>
            )}
            {i.compensation && (
              <>
                <dt>Pay</dt>
                <dd>{i.compensation}</dd>
              </>
            )}
            {i.deadline && (
              <>
                <dt>Deadline</dt>
                <dd className="num">{formatDate(i.deadline)}</dd>
              </>
            )}
            {i.decisionExpected && (
              <>
                <dt>Decisions expected</dt>
                <dd className="num">{formatDate(i.decisionExpected)}</dd>
              </>
            )}
            {i.interviewOn && (
              <>
                <dt>Interview</dt>
                <dd className="num">{formatDate(i.interviewOn)}</dd>
              </>
            )}
            {i.offerDeadline && (
              <>
                <dt>Reply to offer by</dt>
                <dd className="num">{formatDate(i.offerDeadline)}</dd>
              </>
            )}
            {i.portalLogin && (
              <>
                <dt>Portal account</dt>
                <dd>{i.portalLogin}</dd>
              </>
            )}
            {(i.contactName || i.contactEmail) && (
              <>
                <dt>Contact</dt>
                <dd>
                  {i.contactName}
                  {i.contactEmail && (
                    <>
                      {i.contactName && ' · '}
                      <a href={`mailto:${i.contactEmail}`}>{i.contactEmail}</a>
                    </>
                  )}
                </dd>
              </>
            )}
            {i.priority && (
              <>
                <dt>Priority</dt>
                <dd>{i.priority[0].toUpperCase() + i.priority.slice(1)}</dd>
              </>
            )}
            {i.fitNotes && (
              <>
                <dt>Why it fits</dt>
                <dd className="prose">{i.fitNotes}</dd>
              </>
            )}
            {i.interviewNotes && (
              <>
                <dt>Interview notes</dt>
                <dd className="prose">{i.interviewNotes}</dd>
              </>
            )}
            {i.notes && (
              <>
                <dt>Notes</dt>
                <dd className="prose">{i.notes}</dd>
              </>
            )}
            {i.sourceUrls?.length ? (
              <>
                <dt>Sources</dt>
                <dd className="aw-sources">
                  {i.sourceUrls.map((u) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer">
                      {u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
                    </a>
                  ))}
                  {i.checkedOn && <span className="muted small">Checked {formatDate(i.checkedOn)}</span>}
                  <RecheckNote id={i.catalogId} />
                </dd>
              </>
            ) : null}
          </dl>

          {i.log.length > 0 && (
            <details className="disclosure">
              <summary>
                Activity <span className="muted small">· {i.log.length}</span>
                <ChevronDown className="chev" size={16} aria-hidden />
              </summary>
              <ol className="int-log">
                {[...i.log].reverse().map((l, n) => (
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

type Sort = 'next' | 'deadline' | 'priority' | 'added';

export default function Internships() {
  const { internships, letterWriters } = useStore();
  const now = today();
  const [flash, setFlash] = useState<string | null>(null);
  const trackedIds = new Set(internships.map((i) => i.catalogId).filter(Boolean) as string[]);
  const [editing, setEditing] = useState<Internship | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<'apps' | 'letters' | 'suggested'>(() => (window.location.hash.endsWith('/suggested') ? 'suggested' : 'apps'));
  const [status, setStatus] = useState<InternshipStatus | 'all' | 'open'>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('next');

  const counts = Object.fromEntries(INTERNSHIP_STATUSES.map((s) => [s, internships.filter((i) => i.status === s).length])) as Record<InternshipStatus, number>;
  const openCount = internships.filter((i) => !CLOSED.includes(i.status)).length;
  const submitted = internships.filter((i) => !PRE_SUBMIT.includes(i.status) && i.status !== 'withdrawn').length;
  const offers = internships.filter((i) => i.status === 'accepted' || i.status === 'committed').length;
  const decided = internships.filter((i) => ['accepted', 'committed', 'declined', 'rejected'].includes(i.status)).length;
  const lettersOut = internships.filter((i) => !CLOSED.includes(i.status)).flatMap(waitingOn);
  const tasks = useMemo(() => internshipTasks(internships, now), [internships, now]);

  const shown = useMemo(() => {
    const prio = { high: 0, medium: 1, low: 2 };
    const list = internships.filter(
      (i) =>
        (status === 'all' || (status === 'open' ? !CLOSED.includes(i.status) : i.status === status)) &&
        (!q || `${i.title} ${i.organization} ${i.location ?? ''} ${i.description} ${i.recommenders.map((r) => r.name).join(' ')}`.toLowerCase().includes(q.toLowerCase())),
    );
    if (sort === 'next') return sortInternships(list, now);
    if (sort === 'deadline') return [...list].sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999'));
    if (sort === 'priority') return [...list].sort((a, b) => (prio[a.priority ?? 'low'] ?? 3) - (prio[b.priority ?? 'low'] ?? 3) || (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999'));
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [internships, status, q, sort, now]);

  const openCard = (id: string) => {
    setTab('apps');
    setStatus('all');
    setQ('');
    setOpen(id);
    requestAnimationFrame(() => document.getElementById(`int-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  const pick = (c: CatalogInternship) => {
    const existing = internships.find((i) => i.catalogId === c.id);
    if (existing) return openCard(existing.id);
    const i = internshipFromCatalog(c, now, uid);
    upsert(i);
    openCard(i.id);
    setFlash(`Added ${c.name}. Check the dates against the program page, then add who you’ll ask for letters.`);
  };

  const remove = (i: Internship) => {
    if (confirm(`Delete "${i.title}"? This removes its requirements, letters and notes.`)) {
      setState((s) => ({ ...s, internships: s.internships.filter((x) => x.id !== i.id) }));
      setEditing(null);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Internships</h1>
          <p className="muted">Every internship and summer program you're applying to: portals, requirements, letters and decisions in one place.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing(blank())}>
          <Plus size={16} aria-hidden /> Add internship
        </button>
      </header>

      <section className="card aw-lookup-card" aria-labelledby="int-lookup-h">
        <div className="card-head">
          <h2 id="int-lookup-h">Add a program by name</h2>
        </div>
        <ProgramLookup {...LOOKUP} onPick={pick} trackedIds={trackedIds} />
      </section>

      {flash && (
        <p className="callout aw-flash" role="status">
          {flash}
        </p>
      )}

      {internships.length === 0 && tab !== 'suggested' ? (
        <Empty>
          <strong>No internships yet</strong>
          <p>Look one up above, add one by hand, or see programs that fit you.</p>
          <div className="row-actions">
            <button className="btn" onClick={() => setTab('suggested')}>
              See suggested internships
            </button>
            <button className="btn btn-primary" onClick={() => setEditing(blank())}>
              <Plus size={16} aria-hidden /> Add your first internship
            </button>
          </div>
        </Empty>
      ) : (
        <>
          {internships.length > 0 && (
          <>
          <section className="stats" aria-label="Summary">
            <div className="stat">
              <span className="stat-label">In progress</span>
              <span className="stat-value">{openCount}</span>
              <span className="muted small">{internships.length} tracked in all</span>
            </div>
            <div className="stat">
              <span className="stat-label">Submitted</span>
              <span className="stat-value">{submitted}</span>
              <span className="muted small">{counts.interested + counts.preparing} not yet sent</span>
            </div>
            <div className="stat">
              <span className="stat-label">Letters outstanding</span>
              <span className="stat-value">{lettersOut.length}</span>
              <span className="muted small">{lettersOut.length ? `From ${[...new Set(lettersOut.map((r) => r.name))].length} ${[...new Set(lettersOut.map((r) => r.name))].length === 1 ? 'person' : 'people'}` : 'None pending'}</span>
            </div>
            <div className="stat">
              <span className="stat-label">Offers</span>
              <span className="stat-value">{offers}</span>
              <span className="muted small">{decided ? `${offers} of ${decided} decisions` : 'No decisions yet'}</span>
            </div>
          </section>

          {tasks.length > 0 && (
            <section className="card" aria-labelledby="int-next">
              <div className="card-head">
                <h2 id="int-next">Up next</h2>
                <span className="muted small">Deadlines in the next 3 weeks, letters, interviews and offers</span>
              </div>
              <ul className="int-tasks">
                {tasks.slice(0, 8).map((t) => (
                  <li key={t.id} className={t.urgent ? 'urgent' : ''}>
                    <button className="link-btn" onClick={() => openCard(t.internshipId)}>
                      {t.title}
                    </button>
                    <span className="muted small">{t.detail}</span>
                  </li>
                ))}
              </ul>
              {tasks.length > 8 && <p className="muted small">And {tasks.length - 8} more.</p>}
            </section>
          )}

          <section className="card research-viz" aria-labelledby="int-pipe">
            <div className="card-head">
              <h2 id="int-pipe">Pipeline</h2>
              <span className="muted small">Click a stage to filter</span>
            </div>
            <StackBar
              label="Applications by status. Pick one to filter"
              picked={status === 'all' || status === 'open' ? undefined : status}
              onPick={(k) => {
                setTab('apps');
                setStatus(status === k ? 'all' : (k as InternshipStatus));
              }}
              segments={INTERNSHIP_STATUSES.map((s) => ({ key: s, label: INTERNSHIP_STATUS_LABEL[s], value: counts[s], color: STATUS_COLOR[s] }))}
            />
            {internships.some((i) => PRE_SUBMIT.includes(i.status) && i.deadline && i.deadline >= now) && (
              <>
                <h3 className="viz-sub">Deadlines ahead</h3>
                <Timeline
                  today={now}
                  items={internships
                    .filter((i) => PRE_SUBMIT.includes(i.status) && i.deadline)
                    .map((i) => ({ id: i.id, label: `${i.title}${i.organization ? ` · ${i.organization}` : ''}`, date: i.deadline!, confirmed: true }))}
                  onPick={openCard}
                />
              </>
            )}
          </section>
          </>
          )}

          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'apps'} className={tab === 'apps' ? 'active' : ''} onClick={() => setTab('apps')}>
              Applications <span className="muted">{internships.length}</span>
            </button>
            <button role="tab" aria-selected={tab === 'letters'} className={tab === 'letters' ? 'active' : ''} onClick={() => setTab('letters')}>
              Recommenders <span className="muted">{letterWriters.length}</span>
            </button>
            <button role="tab" aria-selected={tab === 'suggested'} className={tab === 'suggested' ? 'active' : ''} onClick={() => setTab('suggested')}>
              Suggested
            </button>
          </div>

          {tab === 'letters' ? (
            <LetterWriters here="internship" onOpen={openCard} />
          ) : tab === 'suggested' ? (
            <SuggestedView
              all={ALL_INTERNSHIPS}
              trackedIds={trackedIds}
              onPick={pick}
              noun="internships"
              showRegions
              extra={(c) => c.compensation}
            />
          ) : (
            <>
              <div className="chips chips-scroll" role="group" aria-label="Filter by status">
                <button className={`chip ${status === 'all' ? 'active' : ''}`} aria-pressed={status === 'all'} onClick={() => setStatus('all')}>
                  All <span className="muted">{internships.length}</span>
                </button>
                <button className={`chip ${status === 'open' ? 'active' : ''}`} aria-pressed={status === 'open'} onClick={() => setStatus('open')}>
                  In progress <span className="muted">{openCount}</span>
                </button>
                {INTERNSHIP_STATUSES.filter((s) => counts[s] > 0 || status === s).map((s) => (
                  <button key={s} className={`chip ${status === s ? 'active' : ''}`} aria-pressed={status === s} onClick={() => setStatus(s)}>
                    {INTERNSHIP_STATUS_LABEL[s]} <span className="muted">{counts[s]}</span>
                  </button>
                ))}
              </div>
              <div className="filters">
                <span className="search-field">
                  <Search size={16} aria-hidden />
                  <input type="search" placeholder="Search title, organization or recommender" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search internships" />
                </span>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
                  <option value="next">Sort: next date</option>
                  <option value="deadline">Sort: deadline</option>
                  <option value="priority">Sort: priority</option>
                  <option value="added">Sort: recently added</option>
                </select>
              </div>
              <div className="mentor-list">
                {shown.map((i) => (
                  <InternshipCard key={i.id} i={i} now={now} open={open === i.id} onToggle={() => setOpen(open === i.id ? null : i.id)} onEdit={() => setEditing(i)} />
                ))}
                {shown.length === 0 && (
                  <Empty>
                    <p>No internships match those filters.</p>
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
        <Modal title={internships.some((x) => x.id === editing.id) ? 'Edit internship' : 'Add internship'} onClose={() => setEditing(null)}>
          <InternshipForm
            initial={internships.find((x) => x.id === editing.id) ?? editing}
            onClose={() => setEditing(null)}
            onDelete={internships.some((x) => x.id === editing.id) ? () => remove(editing) : undefined}
          />
        </Modal>
      )}
    </div>
  );
}
