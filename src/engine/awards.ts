import { formatDateShort } from '../lib/format';
import type { Award, AwardKind, AwardLevel, AwardObligation, AwardStatus, Citizenship, ClassYear, RequirementKind } from '../types';
import { addDays, daysUntil, dueLabel, materials } from './internships';

/** Application stages in pipeline order. */
export const AWARD_STATUSES: AwardStatus[] = ['interested', 'preparing', 'campus-round', 'submitted', 'finalist', 'awarded', 'accepted', 'not-selected', 'declined', 'withdrawn'];

export const AWARD_STATUS_LABEL: Record<AwardStatus, string> = {
  interested: 'Interested',
  preparing: 'Preparing',
  'campus-round': 'Campus round / pre-application',
  submitted: 'Submitted',
  finalist: 'Finalist / interview',
  awarded: 'Awarded',
  accepted: 'Accepted award',
  'not-selected': 'Not selected',
  declined: 'Declined award',
  withdrawn: 'Withdrew',
};

/** Badge tone (reuses .stage-* styles). */
export const AWARD_TONE: Record<AwardStatus, string> = {
  interested: 'drafted',
  preparing: 'replied',
  'campus-round': 'follow-up',
  submitted: 'sent',
  finalist: 'meeting',
  awarded: 'joined',
  accepted: 'joined',
  'not-selected': 'drafted',
  declined: 'drafted',
  withdrawn: 'drafted',
};

/** Final application not yet in: deadlines still matter. */
export const AWARD_PRE_SUBMIT: AwardStatus[] = ['interested', 'preparing', 'campus-round'];
export const AWARD_PENDING: AwardStatus[] = ['submitted', 'finalist'];
export const AWARD_CLOSED: AwardStatus[] = ['accepted', 'not-selected', 'declined', 'withdrawn'];
export const AWARD_WON: AwardStatus[] = ['awarded', 'accepted'];

export const AWARD_KIND_LABEL: Record<AwardKind, string> = {
  'research-grant': 'Research grant',
  fellowship: 'Fellowship',
  scholarship: 'Scholarship',
  travel: 'Travel grant',
  'summer-program': 'Funded summer program',
  prize: 'Prize',
  other: 'Other',
};

export const AWARD_LEVEL_LABEL: Record<AwardLevel, string> = { campus: 'Campus', national: 'National', other: 'Other' };

export const CLASS_YEARS: ClassYear[] = ['first-year', 'sophomore', 'junior', 'senior', 'graduating'];
export const CLASS_YEAR_LABEL: Record<ClassYear, string> = {
  'first-year': 'First-years',
  sophomore: 'Sophomores',
  junior: 'Juniors',
  senior: 'Seniors (not graduating)',
  graduating: 'Graduating seniors',
};

/** "a first-year", "a junior". */
export const CLASS_YEAR_ONE: Record<ClassYear, string> = { 'first-year': 'a first-year', sophomore: 'a sophomore', junior: 'a junior', senior: 'a senior', graduating: 'a graduating senior' };

export const CITIZENSHIP_LABEL: Record<Citizenship, string> = {
  any: 'Open to all, including international students',
  'us-pr': 'US citizens and permanent residents',
  'us-only': 'US citizens (or nationals) only',
};

export const OBLIGATIONS: AwardObligation[] = ['progress-reports', 'final-paper', 'symposium', 'conference', 'receipts', 'course', 'full-time', 'gpa', 'other'];
export const OBLIGATION_LABEL: Record<AwardObligation, string> = {
  'progress-reports': 'Progress reports',
  'final-paper': 'Final paper or report',
  symposium: 'Present at a campus symposium',
  conference: 'Present at a conference',
  receipts: 'Keep receipts / budget updates',
  course: 'Required course or workshop',
  'full-time': 'Full-time effort (no other job)',
  gpa: 'Keep a minimum GPA',
  other: 'Other',
};

/** What award applications usually ask for (the chips on the Awards form). */
export const AWARD_REQUIREMENT_KINDS: RequirementKind[] = [
  'proposal',
  'abstract',
  'personal',
  'supplemental',
  'budget',
  'resume',
  'transcript',
  'recs',
  'endorsement',
  'nomination',
  'short',
  'interview',
  'irb',
  'other',
];

/** "$6,000", "$1.2k" style money. */
export function money(n: number | undefined, short = false): string {
  if (n === undefined || !Number.isFinite(n)) return '';
  if (short && n >= 10_000) return `$${Math.round(n / 1000)}k`;
  if (short && n >= 1000) return `$${(n / 1000).toFixed(n % 1000 ? 1 : 0)}k`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

/** Applies a status change, logs it, and stamps the submitted/decision date the first time. */
export function withAwardStatus(a: Award, status: AwardStatus, today: string): Award {
  if (a.status === status) return a;
  const next: Award = { ...a, status, log: [...a.log, { date: today, text: `${AWARD_STATUS_LABEL[a.status]} → ${AWARD_STATUS_LABEL[status]}` }] };
  if (status === 'submitted' && !next.submittedOn) next.submittedOn = today;
  if (['awarded', 'not-selected'].includes(status) && !next.decisionOn) next.decisionOn = today;
  if (status === 'awarded' && next.amountAwarded === undefined && next.amount !== undefined) next.amountAwarded = next.amount;
  return next;
}

/** The next date that matters before you submit: the campus deadline if it's still ahead, else the final one. */
export function nextDeadline(a: Award, today: string): { date: string; label: string } | undefined {
  if (!AWARD_PRE_SUBMIT.includes(a.status)) return undefined;
  if (a.internalDeadline && a.internalDeadline >= today && a.status !== 'campus-round') {
    return { date: a.internalDeadline, label: a.internalDeadlineLabel || 'Campus deadline' };
  }
  return a.deadline ? { date: a.deadline, label: 'Deadline' } : undefined;
}

/** Which of your class years an award is open to: true, false, or undefined when it doesn't say. */
export function openTo(a: Pick<Award, 'classYears'>, year: ClassYear | undefined): boolean | undefined {
  if (!year || !a.classYears.length) return undefined;
  return a.classYears.includes(year);
}

/** Your class year next fall... or now, based on expected graduation. Academic years start in August. */
export function classYearOf(gradYear: number | undefined, today: string): ClassYear | undefined {
  if (!gradYear) return undefined;
  const d = new Date(`${today}T00:00:00`);
  const springYear = d.getMonth() >= 7 ? d.getFullYear() + 1 : d.getFullYear();
  const left = gradYear - springYear; // 0 = graduating this spring
  return left <= 0 ? 'graduating' : left === 1 ? 'junior' : left === 2 ? 'sophomore' : 'first-year';
}

export interface AwardTask {
  id: string;
  awardId: string;
  date?: string;
  title: string;
  detail: string;
  urgent: boolean;
}

/**
 * What needs doing across all awards, soonest first: campus and final deadlines
 * in the next 3 weeks, letters to ask for or chase, interviews, awards to accept,
 * and thank-you notes.
 */
export function awardTasks(list: Award[], today: string): AwardTask[] {
  const out: AwardTask[] = [];
  for (const a of list) {
    if (AWARD_CLOSED.includes(a.status) && a.status !== 'accepted') continue;
    const name = a.funder ? `${a.name} · ${a.funder}` : a.name;
    const pre = AWARD_PRE_SUBMIT.includes(a.status);
    const due = nextDeadline(a, today);

    if (due && daysUntil(due.date, today) <= 21) {
      const m = materials(a);
      out.push({
        id: `${a.id}-deadline`,
        awardId: a.id,
        date: due.date,
        title: `${due.label === 'Deadline' ? dueLabel(due.date, today) : `${due.label}: ${dueLabel(due.date, today).toLowerCase()}`} · ${name}`,
        detail: m.total ? `${m.done} of ${m.total} materials ready` : 'Add what the application asks for',
        urgent: daysUntil(due.date, today) <= 7,
      });
    }

    if (pre || AWARD_PENDING.includes(a.status)) {
      const letterDue = due?.date ?? a.deadline;
      for (const r of a.recommenders) {
        if (r.status === 'to-ask') {
          out.push({
            id: `${a.id}-${r.id}-ask`,
            awardId: a.id,
            date: letterDue ? addDays(letterDue, -21) : undefined,
            title: `Ask ${r.name} for a letter`,
            detail: letterDue ? `For ${name}. Give at least 3 weeks before ${formatDateShort(letterDue)}.` : `For ${name}`,
            urgent: !!letterDue && daysUntil(letterDue, today) <= 21,
          });
        } else if (r.status === 'asked' || r.status === 'agreed') {
          const by = r.dueDate ?? letterDue;
          if (r.status === 'asked' && r.askedOn && daysUntil(r.askedOn, today) <= -7) {
            out.push({ id: `${a.id}-${r.id}-nudge`, awardId: a.id, date: addDays(r.askedOn, 7), title: `Follow up with ${r.name}`, detail: `No reply since you asked on ${formatDateShort(r.askedOn)} · ${name}`, urgent: true });
          } else if (by && daysUntil(by, today) <= 7) {
            out.push({ id: `${a.id}-${r.id}-remind`, awardId: a.id, date: by, title: `Remind ${r.name}: letter ${dueLabel(by, today).toLowerCase()}`, detail: name, urgent: true });
          }
        }
      }
    }

    if (a.interviewOn && daysUntil(a.interviewOn, today) >= 0 && daysUntil(a.interviewOn, today) <= 14) {
      out.push({ id: `${a.id}-interview`, awardId: a.id, date: a.interviewOn, title: dueLabel(a.interviewOn, today, 'Interview'), detail: name, urgent: daysUntil(a.interviewOn, today) <= 3 });
    }

    if (a.status === 'awarded' && a.acceptBy) {
      out.push({ id: `${a.id}-accept`, awardId: a.id, date: a.acceptBy, title: dueLabel(a.acceptBy, today, 'Accept award by'), detail: name, urgent: daysUntil(a.acceptBy, today) <= 5 });
    }

    if (!pre) {
      for (const r of a.recommenders) {
        if (r.status === 'submitted' && !r.thanked) {
          out.push({ id: `${a.id}-${r.id}-thanks`, awardId: a.id, date: r.submittedOn, title: `Thank ${r.name}`, detail: `Letter submitted for ${name}`, urgent: false });
        }
      }
    }
  }
  return out.sort((x, y) => Number(y.urgent) - Number(x.urgent) || (x.date ?? '9999').localeCompare(y.date ?? '9999'));
}

/** Open awards by next date, then closed ones. */
export function sortAwards(list: Award[], today: string): Award[] {
  const key = (a: Award) => {
    const d = nextDeadline(a, today);
    if (d) return d.date;
    if (a.status === 'awarded') return a.acceptBy ?? '9997';
    if (a.status === 'finalist' && a.interviewOn && a.interviewOn >= today) return a.interviewOn;
    return a.decisionExpected ?? '9999';
  };
  const rank = (a: Award) => (AWARD_CLOSED.includes(a.status) ? 1 : 0);
  return [...list].sort((x, y) => rank(x) - rank(y) || key(x).localeCompare(key(y)) || x.name.localeCompare(y.name));
}

/** Money you've won (accepted or awarded) and money still in play. */
export function moneySummary(list: Award[]): { won: number; pending: number } {
  let won = 0;
  let pending = 0;
  for (const a of list) {
    if (AWARD_WON.includes(a.status)) won += a.amountAwarded ?? a.amount ?? 0;
    else if (!AWARD_CLOSED.includes(a.status)) pending += a.amount ?? 0;
  }
  return { won, pending };
}
