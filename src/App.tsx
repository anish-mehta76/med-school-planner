import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Award as AwardIcon, BookOpen, BriefcaseMedical, CalendarRange, ClipboardCheck, Ellipsis, FileText, Gauge, LayoutDashboard, Microscope, UserRoundCog, type LucideIcon } from 'lucide-react';
import shield from './assets/jhu-shield.jpg';
import Dashboard from './pages/Dashboard';
import Experiences from './pages/Experiences';
import Outputs from './pages/Outputs';
import Research from './pages/Research';
import Internships from './pages/Internships';
import Awards from './pages/Awards';
import Gaps from './pages/Gaps';
import Guides from './pages/Guides';
import Settings from './pages/Settings';
import Planner from './pages/Planner';
import Banners from './components/Banners';
import { useAnalysis } from './engine/useAnalysis';
import { getConfig, useSyncStatus } from './lib/sync';

const PAGES: readonly { id: string; label: string; icon: LucideIcon }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'experiences', label: 'Experiences', icon: BriefcaseMedical },
  { id: 'planner', label: 'Four-year plan', icon: CalendarRange },
  { id: 'research', label: 'Research targeting', icon: Microscope },
  { id: 'outputs', label: 'Research output', icon: FileText },
  { id: 'internships', label: 'Internships', icon: ClipboardCheck },
  { id: 'awards', label: 'Awards & grants', icon: AwardIcon },
  { id: 'gaps', label: 'Gap analysis', icon: Gauge },
  { id: 'guides', label: 'Guides', icon: BookOpen },
  { id: 'settings', label: 'Profile & academics', icon: UserRoundCog },
] as const;

/** Phone tab bar: three main pages plus "More" for the rest. */
const TABS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'research', label: 'Research' },
  { id: 'experiences', label: 'Experiences' },
];
const MORE = PAGES.filter((p) => !TABS.some((t) => t.id === p.id));

type PageId = 'dashboard' | 'experiences' | 'planner' | 'research' | 'outputs' | 'internships' | 'awards' | 'gaps' | 'guides' | 'settings';

function currentPage(): PageId {
  // "#internships/suggested" opens a tab inside a page; the old Opportunities page now lives there.
  const h = window.location.hash.slice(1).split('/')[0];
  if (h === 'opportunities') return 'internships';
  return (PAGES.find((p) => p.id === h)?.id ?? 'dashboard') as PageId;
}

/** Small numbered label shown above each page title, e.g. "01 / Dashboard". */
function eyebrow(page: PageId) {
  const i = PAGES.findIndex((p) => p.id === page);
  return { '--eyebrow': `"${String(i + 1).padStart(2, '0')} / ${PAGES[i].label}"` } as CSSProperties;
}

const ICON = { size: 18, strokeWidth: 1.75, 'aria-hidden': true } as const;

export default function App() {
  const [page, setPage] = useState<PageId>(currentPage);
  const [moreOpen, setMoreOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const { gaps } = useAnalysis();
  const behind = gaps.filter((g) => g.severity === 'critical').length;
  useSyncStatus(); // re-render when sync connects or disconnects
  const synced = !!getConfig();

  useEffect(() => {
    const onHash = () => {
      setPage(currentPage());
      setMoreOpen(false);
      window.scrollTo(0, 0);
      // Move focus to the new page's heading so screen readers announce it.
      requestAnimationFrame(() => {
        const h1 = mainRef.current?.querySelector('h1');
        if (h1) {
          h1.setAttribute('tabindex', '-1');
          h1.focus({ preventScroll: true });
        }
      });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const label = PAGES.find((p) => p.id === page)?.label;
    document.title = page === 'dashboard' ? 'Med School Planner' : `${label} · Med School Planner`;
  }, [page]);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMoreOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moreOpen]);

  const go = (p: string) => {
    window.location.hash = p;
  };

  const badge = (id: string) =>
    id === 'gaps' && behind > 0 ? (
      <span className="nav-count" title={`${behind} ${behind === 1 ? 'area' : 'areas'} behind`}>
        {behind}
        <span className="visually-hidden"> behind</span>
      </span>
    ) : null;

  const moreActive = MORE.some((p) => p.id === page);

  return (
    <div className="app">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <img className="brand-mark" src={shield} alt="" aria-hidden />
          <span className="brand-name">
            <span>Med School Planner</span>
            <span className="brand-sub">Johns Hopkins</span>
          </span>
        </div>
        <ul>
          {PAGES.map((p) => (
            <li key={p.id}>
              <a href={`#${p.id}`} className={page === p.id ? 'active' : ''} aria-current={page === p.id ? 'page' : undefined}>
                <span className="nav-icon">
                  <p.icon {...ICON} />
                </span>
                <span className="nav-label">{p.label}</span>
                {badge(p.id)}
              </a>
            </li>
          ))}
        </ul>
        <p className="sidebar-foot muted small">
          {synced ? 'Synced with your private GitHub repo. Manage it in Profile & academics.' : 'Your data stays in this browser. Back it up or sync it from Profile & academics.'}
        </p>
      </nav>

      <main ref={mainRef} style={eyebrow(page)}>
        <Banners />
        <div className="page-swap" key={page}>
        {page === 'dashboard' && <Dashboard go={go} />}
        {page === 'experiences' && <Experiences />}
        {page === 'planner' && <Planner />}
        {page === 'research' && <Research />}
        {page === 'outputs' && <Outputs go={go} />}
        {page === 'internships' && <Internships />}
        {page === 'awards' && <Awards />}
        {page === 'gaps' && <Gaps go={go} />}
        {page === 'guides' && <Guides />}
        {page === 'settings' && <Settings />}
        </div>
      </main>

      {moreOpen && <div className="sheet-backdrop" onClick={() => setMoreOpen(false)} aria-hidden />}
      {moreOpen && (
        <div className="sheet" id="more-sheet" role="dialog" aria-modal="false" aria-label="More pages">
          <ul>
            {MORE.map((p) => (
              <li key={p.id}>
                <a href={`#${p.id}`} className={page === p.id ? 'active' : ''} aria-current={page === p.id ? 'page' : undefined}>
                  <p.icon {...ICON} />
                  <span>{p.label}</span>
                  {badge(p.id)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <nav className="tabbar" aria-label="Main (phone)">
        {TABS.map((t) => {
          const Icon = PAGES.find((p) => p.id === t.id)!.icon;
          return (
            <a key={t.id} href={`#${t.id}`} className={page === t.id && !moreOpen ? 'active' : ''} aria-current={page === t.id ? 'page' : undefined}>
              <Icon size={22} strokeWidth={1.75} aria-hidden />
              <span>{t.label}</span>
            </a>
          );
        })}
        <button
          type="button"
          className={moreActive || moreOpen ? 'active' : ''}
          aria-expanded={moreOpen}
          aria-controls="more-sheet"
          onClick={() => setMoreOpen((o) => !o)}
        >
          <span className="tab-icon">
            <Ellipsis size={22} strokeWidth={1.75} aria-hidden />
            {behind > 0 && <span className="tab-dot" aria-hidden />}
          </span>
          <span>More</span>
          {behind > 0 && <span className="visually-hidden">, {behind} areas behind in Gap analysis</span>}
        </button>
      </nav>
    </div>
  );
}
