import { useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, Mail, Pencil, Plus, Trash2, X } from 'lucide-react';
import { formatDateShort } from '../lib/format';
import type { LetterWriter, Recommender, RecommenderStatus, Requirement, RequirementKind, RequirementStatus } from '../types';
import { addWriter, findWriter, onLetterList, writerKey } from '../engine/letterWriters';
import { localDate, uid } from '../store/useStore';
import { lettersIn, lettersNeeded, RECOMMENDER_STATUS_LABEL, RECOMMENDER_TONE, REPEATABLE, REQUIREMENT_KINDS, REQUIREMENT_LABEL, REQUIREMENT_STATUS_LABEL, requirementName, waitingOn, WRITTEN } from '../engine/internships';

/** Form pieces shared by the Internships and Awards pages. */

const today = () => localDate();

export function RecStage({ status }: { status: RecommenderStatus }) {
  return <span className={`stage stage-${RECOMMENDER_TONE[status]}`}>{RECOMMENDER_STATUS_LABEL[status]}</span>;
}

export function Ext({ href, children }: { href: string; children: string }) {
  const url = /^https?:\/\//i.test(href) ? href : `https://${href}`;
  return (
    <a className="btn btn-small" href={url} target="_blank" rel="noreferrer">
      {children} <ExternalLink size={14} aria-hidden />
      <span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}

export function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  if (!total) return null;
  return (
    <span className="int-progress">
      <span className="muted small">
        {label} <strong className="ink num">{done}/{total}</strong>
      </span>
      <span className="int-progress-bar" aria-hidden>
        <span style={{ width: `${Math.min(100, (done / total) * 100)}%` }} className={done >= total ? 'full' : ''} />
      </span>
    </span>
  );
}

export function RequirementsEditor({ list, onChange, kinds = REQUIREMENT_KINDS, hint }: { list: Requirement[]; onChange: (l: Requirement[]) => void; kinds?: RequirementKind[]; hint?: string }) {
  const has = (k: RequirementKind) => list.some((r) => r.kind === k);
  const toggle = (k: RequirementKind) =>
    onChange(has(k) ? list.filter((r) => r.kind !== k) : [...list, { id: uid(), kind: k, status: 'todo', count: k === 'recs' ? 2 : undefined }]);
  const add = (k: RequirementKind) => onChange([...list, { id: uid(), kind: k, status: 'todo' }]);
  const set = (id: string, p: Partial<Requirement>) => onChange(list.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const remove = (id: string) => onChange(list.filter((r) => r.id !== id));
  const ordered = [...kinds, ...REQUIREMENT_KINDS.filter((k) => !kinds.includes(k))].flatMap((k) => list.filter((r) => r.kind === k));

  return (
    <>
      <div className="span-2">
        <p className="field-label">What does it ask for?</p>
        <div className="chips" role="group" aria-label="Application requirements">
          {kinds.map((k) => (
            <button key={k} type="button" className={`chip int-chip ${has(k) ? 'active' : ''}`} aria-pressed={has(k)} onClick={() => toggle(k)}>
              {has(k) && <Check size={14} aria-hidden />} {REQUIREMENT_LABEL[k]}
            </button>
          ))}
        </div>
        <span className="hint">{hint ?? 'Pick everything that applies. You can add more than one essay or short-answer set.'}</span>
      </div>
      {ordered.length > 0 && (
        <ul className="int-req-edit span-2">
          {ordered.map((r, idx) => {
            const lastOfKind = ordered[idx + 1]?.kind !== r.kind;
            return (
              <li key={r.id}>
                <div className="int-req-edit-head">
                  <strong>{REQUIREMENT_LABEL[r.kind]}</strong>
                  <select aria-label={`Status of ${requirementName(r)}`} value={r.status} onChange={(e) => set(r.id, { status: e.target.value as RequirementStatus })}>
                    {Object.entries(REQUIREMENT_STATUS_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn-icon" onClick={() => remove(r.id)} aria-label={`Remove ${requirementName(r)}`}>
                    <X size={16} aria-hidden />
                  </button>
                </div>
                <div className="int-req-edit-fields">
                  {r.kind === 'recs' ? (
                    <label>
                      How many letters
                      <input type="number" min={1} max={10} value={r.count ?? ''} onChange={(e) => set(r.id, { count: e.target.value ? Number(e.target.value) : undefined })} />
                      <span className="hint">Add who you're asking under Letters below.</span>
                    </label>
                  ) : (
                    <>
                      {(REPEATABLE.includes(r.kind) || WRITTEN.includes(r.kind)) && (
                        <label>
                          Name (optional)
                          <input value={r.label ?? ''} onChange={(e) => set(r.id, { label: e.target.value })} placeholder={r.kind === 'supplemental' ? 'e.g. Why this program?' : ''} />
                        </label>
                      )}
                      {WRITTEN.includes(r.kind) && (
                        <label>
                          Length limit
                          <input value={r.limit ?? ''} onChange={(e) => set(r.id, { limit: e.target.value })} placeholder="e.g. 500 words, 1 page" />
                        </label>
                      )}
                      {WRITTEN.includes(r.kind) && (
                        <label className="span-2">
                          Prompt
                          <textarea rows={2} value={r.prompt ?? ''} onChange={(e) => set(r.id, { prompt: e.target.value })} placeholder="Paste the question exactly as written" />
                        </label>
                      )}
                      {!WRITTEN.includes(r.kind) && (
                        <label className="span-2">
                          Notes
                          <input
                            value={r.notes ?? ''}
                            onChange={(e) => set(r.id, { notes: e.target.value })}
                            placeholder={r.kind === 'transcript' ? 'Official or unofficial? Sent from SIS?' : r.kind === 'fee' ? 'Amount, or fee waiver' : r.kind === 'budget' ? 'Template? Cap? What it can pay for' : r.kind === 'nomination' ? 'Who nominates, and the campus deadline' : ''}
                          />
                        </label>
                      )}
                    </>
                  )}
                </div>
                {lastOfKind && REPEATABLE.includes(r.kind) && (
                  <button type="button" className="link-btn small" onClick={() => add(r.kind)}>
                    <Plus size={14} aria-hidden /> Add another {REQUIREMENT_LABEL[r.kind].toLowerCase()}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function RecommendersEditor({ list, onChange, known, requirements = [] }: { list: Recommender[]; onChange: (l: Recommender[]) => void; known: LetterWriter[]; requirements?: Requirement[] }) {
  const set = (id: string, p: Partial<Recommender>) => onChange(list.map((r) => (r.id === id ? { ...r, ...p } : r)));
  /** Typing a saved person's name links them and fills in their role and email. */
  const pickName = (id: string, name: string) => {
    const cur = list.find((r) => r.id === id)!;
    const k = findWriter(known, { name });
    const was = known.find((w) => w.id === cur.writerId);
    set(id, {
      name,
      writerId: k?.id,
      // Clear details that came from the person you just un-picked.
      role: k ? cur.role || k.role : was && cur.role === was.role ? undefined : cur.role,
      email: k ? cur.email || k.email : was && cur.email === was.email ? undefined : cur.email,
    });
  };
  const available = known.filter((w) => !onLetterList(list, w)).sort((a, b) => a.name.localeCompare(b.name));
  /** Saved person whose email this matches, when the name doesn't. They're saved as one person. */
  const emailTwin = (r: Recommender) => (r.writerId || !r.email?.trim() ? undefined : known.find((w) => findWriter([w], { name: '', email: r.email })));
  const dupes = new Set(list.map((r) => writerKey(r.name)).filter((k, n, all) => k && all.indexOf(k) !== n));
  return (
    <div className="span-2">
      {list.length === 0 && <p className="hint">Who you'll ask, or have asked, for a letter. New names are saved to your Recommenders list when you save, so you only type someone’s details once.</p>}
      <ul className="int-rec-edit">
        {list.map((r) => (
          <li key={r.id}>
            <label>
              Name
              <input required value={r.name} onChange={(e) => pickName(r.id, e.target.value)} list="known-recommenders" placeholder="e.g. Dr. Jane Smith" />
              {dupes.has(writerKey(r.name)) ? (
                <span className="hint danger">Already listed on this application. Only the first one is kept when you save.</span>
              ) : r.writerId ? (
                <span className="hint">From your Recommenders list</span>
              ) : r.name.trim() ? (
                <span className="hint">New: added to your Recommenders list when you save</span>
              ) : null}
            </label>
            <label>
              Role
              <input value={r.role ?? ''} onChange={(e) => set(r.id, { role: e.target.value })} placeholder="e.g. PI of your lab" />
            </label>
            <label>
              Email
              <input type="email" value={r.email ?? ''} onChange={(e) => set(r.id, { email: e.target.value })} />
              {emailTwin(r) && <span className="hint">Same email as {emailTwin(r)!.name} in your list, so they’re kept as one person</span>}
            </label>
            <label>
              Status
              <select
                value={r.status}
                onChange={(e) => {
                  const status = e.target.value as RecommenderStatus;
                  set(r.id, {
                    status,
                    askedOn: status !== 'to-ask' && !r.askedOn ? today() : r.askedOn,
                    submittedOn: status === 'submitted' && !r.submittedOn ? today() : r.submittedOn,
                  });
                }}
              >
                {Object.entries(RECOMMENDER_STATUS_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Asked on
              <input type="date" value={r.askedOn ?? ''} onChange={(e) => set(r.id, { askedOn: e.target.value || undefined })} />
            </label>
            <label>
              Letter due
              <input type="date" value={r.dueDate ?? ''} onChange={(e) => set(r.id, { dueDate: e.target.value || undefined })} />
            </label>
            <label className="span-all">
              Notes
              <input value={r.notes ?? ''} onChange={(e) => set(r.id, { notes: e.target.value })} placeholder="What you sent them (resume, draft points), how they submit" />
            </label>
            <button type="button" className="btn btn-small btn-ghost danger int-rec-remove" onClick={() => onChange(list.filter((x) => x.id !== r.id))}>
              <Trash2 size={14} aria-hidden /> Remove
            </button>
          </li>
        ))}
      </ul>
      <datalist id="known-recommenders">
        {available.map((w) => (
          <option key={w.id} value={w.name}>
            {[w.role, w.institution].filter(Boolean).join(', ')}
          </option>
        ))}
      </datalist>
      <QuickPick app={{ requirements, recommenders: list }} known={known} onAdd={(w) => onChange(addWriter(list, w, uid))} always />
      <div className="rec-add">
        <button type="button" className="btn btn-small" onClick={() => onChange([...list, { id: uid(), name: '', status: 'to-ask' }])}>
          <Plus size={14} aria-hidden /> Someone new
        </button>
      </div>
    </div>
  );
}

// ── Read views on an application card ─────────────────────────────────────

type App = { requirements: Requirement[]; recommenders: Recommender[] };

/**
 * One-click buttons for saved recommenders who aren't on this application yet,
 * with a count against how many letters it asks for. On a card it shows only
 * while letters are still short; in the form (`always`) it's always there.
 */
export function QuickPick({ app, known, onAdd, always }: { app: App; known: LetterWriter[]; onAdd: (w: LetterWriter) => void; always?: boolean }) {
  const list = app.recommenders;
  const count = app.requirements.find((r) => r.kind === 'recs')?.count;
  const picked = list.filter((r) => r.status !== 'declined' && r.name.trim()).length;
  const available = known.filter((w) => !onLetterList(list, w)).sort((a, b) => a.name.localeCompare(b.name));
  const short = count ? picked < count : list.length === 0;
  if (!available.length || (!always && !short)) return null;
  const lead = count
    ? short
      ? `${picked} of ${count} ${count === 1 ? 'recommender' : 'recommenders'} picked. Add from your list:`
      : `All ${count} picked. Add another from your list:`
    : 'Add from your recommenders:';
  return (
    <div className="rec-quick">
      <p className="muted small">{lead}</p>
      <div className="rec-chips">
        {available.map((w) => (
          <button key={w.id} type="button" className="rec-chip" onClick={() => onAdd(w)} title={[w.role, w.institution, w.email].filter(Boolean).join(' · ') || undefined}>
            <Plus size={12} aria-hidden />
            <span>
              {w.name}
              {w.role && <span className="muted"> · {w.role}</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Requirement checklist with a status picker for each item you prepare yourself. */
export function RequirementsPanel({ app, onStatus, onEdit, order = REQUIREMENT_KINDS }: { app: App; onStatus: (id: string, s: RequirementStatus) => void; onEdit: () => void; order?: RequirementKind[] }) {
  const need = lettersNeeded(app);
  const all = [...order, ...(Object.keys(REQUIREMENT_LABEL) as RequirementKind[]).filter((k) => !order.includes(k))];
  return (
    <section>
      <h3>Requirements</h3>
      {app.requirements.length ? (
        <ul className="int-reqs">
          {all.flatMap((k) => app.requirements.filter((r) => r.kind === k)).map((r) => (
            <li key={r.id} className={`int-req-${r.status}`}>
              <div>
                <span className="int-name">{requirementName(r)}</span>
                {r.kind === 'recs' ? (
                  <span className="muted small">
                    {' '}
                    · {lettersIn(app)} of {need} in
                  </span>
                ) : (
                  r.limit && <span className="muted small"> · {r.limit}</span>
                )}
                {r.prompt && <p className="muted small int-prompt">{r.prompt}</p>}
                {r.notes && <p className="muted small int-prompt">{r.notes}</p>}
              </div>
              {r.kind !== 'recs' && (
                <select aria-label={`Status of ${requirementName(r)}`} value={r.status} onChange={(e) => onStatus(r.id, e.target.value as RequirementStatus)}>
                  {Object.entries(REQUIREMENT_STATUS_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">
          None listed.{' '}
          <button className="link-btn" onClick={onEdit}>
            Add what it asks for
          </button>
        </p>
      )}
    </section>
  );
}

/** Who you asked for letters, with status, dates and the thank-you checkbox. */
export function LettersPanel({
  app,
  onChange,
  onEdit,
  now,
  known = [],
  onAdd,
}: {
  app: App;
  onChange: (id: string, p: Partial<Recommender>) => void;
  onEdit: () => void;
  now: string;
  known?: LetterWriter[];
  onAdd?: (r: Recommender) => void;
}) {
  const need = lettersNeeded(app);
  const wait = waitingOn(app);
  const setStatus = (r: Recommender, status: RecommenderStatus) =>
    onChange(r.id, {
      status,
      askedOn: status !== 'to-ask' && !r.askedOn ? now : r.askedOn,
      submittedOn: status === 'submitted' && !r.submittedOn ? now : r.submittedOn,
    });
  return (
    <section>
      <h3>
        Letters
        {wait.length > 0 && <span className="muted small"> · waiting on {wait.map((r) => r.name).join(', ')}</span>}
      </h3>
      {app.recommenders.length ? (
        <ul className="int-recs">
          {app.recommenders.map((r) => (
            <li key={r.id}>
              <div>
                <span className="int-name">{r.name}</span>
                {r.role && <span className="muted small"> · {r.role}</span>}
                <p className="muted small">
                  {[r.askedOn && `Asked ${formatDateShort(r.askedOn)}`, r.dueDate && `due ${formatDateShort(r.dueDate)}`, r.submittedOn && r.status === 'submitted' && `submitted ${formatDateShort(r.submittedOn)}`]
                    .filter(Boolean)
                    .join(' · ') || 'Not asked yet'}
                </p>
                {r.status === 'submitted' && (
                  <label className="check small int-thanks">
                    <input type="checkbox" checked={!!r.thanked} onChange={(e) => onChange(r.id, { thanked: e.target.checked })} />
                    Thank-you sent
                  </label>
                )}
              </div>
              <div className="int-rec-side">
                {r.email && (
                  <a className="btn-icon" href={`mailto:${r.email}`} aria-label={`Email ${r.name}`} title={r.email}>
                    <Mail size={16} aria-hidden />
                  </a>
                )}
                <select aria-label={`Letter status for ${r.name}`} value={r.status} onChange={(e) => setStatus(r, e.target.value as RecommenderStatus)}>
                  {Object.entries(RECOMMENDER_STATUS_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">
          {need ? `This needs ${need} ${need === 1 ? 'letter' : 'letters'}.` : 'No letters listed.'}
          {!onAdd && (
            <>
              {' '}
              <button className="link-btn" onClick={onEdit}>
                Add recommenders
              </button>
            </>
          )}
        </p>
      )}
      {onAdd && <AddRecommender app={app} known={known} onAdd={onAdd} />}
    </section>
  );
}

/**
 * "Add recommender" on an application card. Opens a small popup: pick someone
 * from your list (their details fill in), or enter just a name, role and email.
 * Someone entered by hand joins your list; someone already on this application
 * can't be added twice.
 */
export function AddRecommender({ app, known, onAdd }: { app: App; known: LetterWriter[]; onAdd: (r: Recommender) => void }) {
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(false);
  const [d, setD] = useState({ name: '', role: '', email: '' });
  const [error, setError] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const list = app.recommenders;
  const count = app.requirements.find((r) => r.kind === 'recs')?.count;
  const picked = list.filter((r) => r.status !== 'declined' && r.name.trim()).length;
  const available = known.filter((w) => !onLetterList(list, w)).sort((a, b) => a.name.localeCompare(b.name));

  const close = () => {
    setOpen(false);
    setManual(false);
    setD({ name: '', role: '', email: '' });
    setError(null);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const onDown = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && close();
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const pick = (w: LetterWriter) => {
    onAdd({ id: uid(), writerId: w.id, name: w.name, role: w.role, email: w.email, status: 'to-ask' });
    close();
  };
  const twin = d.name.trim() || d.email.trim() ? findWriter(known, { name: d.name, email: d.email }) : undefined;
  const save = () => {
    const name = d.name.trim();
    if (!name) return setError('Add their name.');
    const probe = twin ?? { id: '', name, email: d.email.trim() || undefined, addedOn: '' };
    if (onLetterList(list, probe)) return setError(`${twin?.name ?? name} is already on this application.`);
    if (twin) {
      onAdd({ id: uid(), writerId: twin.id, name: twin.name, role: twin.role || d.role.trim() || undefined, email: twin.email || d.email.trim() || undefined, status: 'to-ask' });
    } else {
      onAdd({ id: uid(), name, role: d.role.trim() || undefined, email: d.email.trim() || undefined, status: 'to-ask' });
    }
    close();
  };

  return (
    <div className="rec-pop-wrap" ref={wrap}>
      <div className="rec-pop-bar">
        {count ? (
          <span className="muted small">
            {picked} of {count} {count === 1 ? 'recommender' : 'recommenders'} picked
          </span>
        ) : (
          <span />
        )}
        <button type="button" className="btn btn-small" aria-expanded={open} aria-haspopup="dialog" onClick={() => (open ? close() : setOpen(true))}>
          <Plus size={14} aria-hidden /> Add recommender
        </button>
      </div>
      {open && (
        <div className="rec-pop" role="dialog" aria-label="Add a recommender">
          {!manual ? (
            <>
              {available.length > 0 ? (
                <>
                  <p className="rec-pop-title">From your recommenders</p>
                  <ul className="rec-pop-list">
                    {available.map((w) => (
                      <li key={w.id}>
                        <button type="button" onClick={() => pick(w)}>
                          <strong>{w.name}</strong>
                          {(w.role || w.institution) && <span className="muted small">{[w.role, w.institution].filter(Boolean).join(', ')}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="muted small rec-pop-title">{known.length ? 'Everyone on your list is already on this one.' : 'No saved recommenders yet.'}</p>
              )}
              <button type="button" className="link-btn small rec-pop-manual" onClick={() => setManual(true)}>
                <Pencil size={14} aria-hidden /> Enter someone manually
              </button>
            </>
          ) : (
            <div className="rec-pop-form">
              <label>
                Name
                <input
                  autoFocus
                  value={d.name}
                  list="rec-pop-known"
                  onChange={(e) => {
                    setD({ ...d, name: e.target.value });
                    setError(null);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), save())}
                  placeholder="e.g. Dr. Jane Smith"
                />
              </label>
              <datalist id="rec-pop-known">
                {available.map((w) => (
                  <option key={w.id} value={w.name} />
                ))}
              </datalist>
              <label>
                Role
                <input value={d.role} onChange={(e) => setD({ ...d, role: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), save())} placeholder="e.g. PI of your lab" />
              </label>
              <label>
                Email
                <input
                  type="email"
                  value={d.email}
                  onChange={(e) => {
                    setD({ ...d, email: e.target.value });
                    setError(null);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), save())}
                />
              </label>
              {error ? (
                <p className="hint danger" role="alert">
                  {error}
                </p>
              ) : twin ? (
                <p className="hint">Matches {twin.name} in your list. Their saved details will be used.</p>
              ) : d.name.trim() ? (
                <p className="hint">New: they’ll be added to your Recommenders list too.</p>
              ) : null}
              <div className="rec-pop-actions">
                <button type="button" className="btn btn-small btn-ghost" onClick={() => (available.length ? (setManual(false), setError(null)) : close())}>
                  {available.length ? 'Back' : 'Cancel'}
                </button>
                <button type="button" className="btn btn-small btn-primary" onClick={save}>
                  Add
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
