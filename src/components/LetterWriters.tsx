import { useState } from 'react';
import { Mail, Pencil, Plus, Trash2 } from 'lucide-react';
import type { LetterWriter, Recommender } from '../types';
import { Empty } from './ui';
import { RecStage } from './ApplicationEditors';
import { formatDateShort } from '../lib/format';
import { localDate, setState, uid, useStore } from '../store/useStore';
import { findWriter, lettersBy, updateWriter } from '../engine/letterWriters';

type Kind = 'internship' | 'award';
interface Letter {
  kind: Kind;
  id: string;
  title: string;
  due?: string;
  r: Recommender;
}

function WriterForm({ initial, onDone, others }: { initial: LetterWriter; onDone: () => void; others: LetterWriter[] }) {
  const [w, setW] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const isNew = !others.some((x) => x.id === initial.id);
  const set = (k: keyof LetterWriter, v: string) => setW((p) => ({ ...p, [k]: v || undefined }));

  return (
    <form
      className="form rec-form"
      onSubmit={(e) => {
        e.preventDefault();
        const name = w.name.trim();
        const twin = findWriter(
          others.filter((x) => x.id !== w.id),
          { name, email: w.email },
        );
        if (twin) {
          setError(`${twin.name} is already in your list${twin.email && twin.email === w.email ? ' with that email' : ''}. Edit that card instead.`);
          return;
        }
        const saved = { ...w, name };
        setState((s) => (isNew ? { ...s, letterWriters: [...s.letterWriters, saved] } : updateWriter(s, saved)));
        onDone();
      }}
    >
      <label>
        Name
        <input required autoFocus value={w.name} onChange={(e) => setW((p) => ({ ...p, name: e.target.value }))} placeholder="e.g. Dr. Jane Smith" />
      </label>
      <label>
        Role
        <input value={w.role ?? ''} onChange={(e) => set('role', e.target.value)} placeholder="e.g. PI, Dunaif Lab" />
      </label>
      <label>
        Institution
        <input value={w.institution ?? ''} onChange={(e) => set('institution', e.target.value)} placeholder="e.g. Mount Sinai" />
      </label>
      <label>
        Email
        <input type="email" value={w.email ?? ''} onChange={(e) => set('email', e.target.value)} />
      </label>
      <label className="span-2">
        Notes
        <input value={w.notes ?? ''} onChange={(e) => set('notes', e.target.value)} placeholder="How they know you, what to send them, how they like to be asked" />
      </label>
      {error && (
        <p className="hint danger span-2" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions span-2">
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          {isNew ? 'Add recommender' : 'Save'}
        </button>
      </div>
      {!isNew && <p className="hint span-2">Changes to name, role and email are copied to every letter they’re writing.</p>}
    </form>
  );
}

/**
 * Everyone who writes letters for you. Add people here directly, or they're
 * added when you list them on an internship or award. Each card shows what
 * they're writing and what's still owed.
 */
export function LetterWriters({ here, onOpen }: { here: Kind; onOpen: (id: string) => void }) {
  const state = useStore();
  const { internships, awards, letterWriters } = state;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const letters: Letter[] = [
    ...internships.flatMap((i) => i.recommenders.map((r) => ({ kind: 'internship' as const, id: i.id, title: i.title, due: i.deadline, r }))),
    ...awards.flatMap((a) => a.recommenders.map((r) => ({ kind: 'award' as const, id: a.id, title: a.name, due: a.internalDeadline ?? a.deadline, r }))),
  ];
  const of = (w: LetterWriter) => letters.filter((l) => l.r.writerId === w.id);
  const waiting = (w: LetterWriter) => of(w).filter(({ r }) => r.status === 'asked' || r.status === 'agreed').length;
  const people = [...letterWriters].sort((a, b) => waiting(b) - waiting(a) || a.name.localeCompare(b.name));

  const remove = (w: LetterWriter) => {
    if (lettersBy(state, w.id) > 0) return;
    if (confirm(`Remove ${w.name} from your recommenders?`)) setState((s) => ({ ...s, letterWriters: s.letterWriters.filter((x) => x.id !== w.id) }));
  };

  return (
    <>
      <div className="rec-toolbar">
        <p className="muted small">One list for internships and awards. People you name on an application are added automatically, matched by email or name so nobody is listed twice.</p>
        {!adding && (
          <button className="btn btn-small btn-primary" onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden /> Add recommender
          </button>
        )}
      </div>
      {adding && (
        <section className="card">
          <WriterForm initial={{ id: uid(), name: '', addedOn: localDate() }} others={letterWriters} onDone={() => setAdding(false)} />
        </section>
      )}
      {!people.length && !adding ? (
        <Empty>No recommenders yet. Add someone here, or name them on an internship or award under Letters.</Empty>
      ) : (
        <div className="int-people">
          {people.map((w) => {
            const mine = of(w);
            const wait = waiting(w);
            const thanks = mine.filter(({ r }) => r.status === 'submitted' && !r.thanked).length;
            if (editing === w.id)
              return (
                <section key={w.id} className="card int-person">
                  <WriterForm initial={w} others={letterWriters} onDone={() => setEditing(null)} />
                </section>
              );
            return (
              <section key={w.id} className="card int-person">
                <div className="card-head">
                  <div>
                    <h3>{w.name}</h3>
                    <p className="muted small">
                      {[w.role, w.institution, `${mine.length} ${mine.length === 1 ? 'letter' : 'letters'}`, wait && `waiting on ${wait}`, thanks && `${thanks} thank-you${thanks === 1 ? '' : 's'} due`]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="row-actions tight">
                    {w.email && (
                      <a className="btn-icon" href={`mailto:${w.email}`} aria-label={`Email ${w.name}`} title={w.email}>
                        <Mail size={16} aria-hidden />
                      </a>
                    )}
                    <button className="btn-icon" onClick={() => setEditing(w.id)} aria-label={`Edit ${w.name}`}>
                      <Pencil size={16} aria-hidden />
                    </button>
                    {mine.length === 0 && (
                      <button className="btn-icon" onClick={() => remove(w)} aria-label={`Remove ${w.name}`}>
                        <Trash2 size={16} aria-hidden />
                      </button>
                    )}
                  </div>
                </div>
                {w.notes && <p className="muted small rec-notes">{w.notes}</p>}
                {mine.length ? (
                  <ul className="int-recs">
                    {mine.map(({ kind, id, title, due: appDue, r }) => {
                      const due = r.dueDate ?? appDue;
                      return (
                        <li key={`${kind}-${id}-${r.id}`}>
                          <div>
                            {kind === here ? (
                              <button className="link-btn int-name" onClick={() => onOpen(id)}>
                                {title}
                              </button>
                            ) : (
                              <a className="int-name" href={kind === 'award' ? '#awards' : '#internships'}>
                                {title}
                              </a>
                            )}{' '}
                            <span className="tag">{kind === 'award' ? 'Award' : 'Internship'}</span>
                            <p className="muted small num">{[r.askedOn && `Asked ${formatDateShort(r.askedOn)}`, due && `due ${formatDateShort(due)}`].filter(Boolean).join(' · ') || 'Not asked yet'}</p>
                          </div>
                          <div className="int-rec-side">
                            <RecStage status={r.status} />
                            {r.status === 'submitted' && (r.thanked ? <span className="tag tag-ok">Thanked</span> : <span className="tag tag-warn">Thank-you due</span>)}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="muted small">No letters yet. Pick them under Letters when you add an internship or award.</p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
