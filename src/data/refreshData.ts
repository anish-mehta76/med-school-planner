import refresh from './opportunityRefresh.json';
import { AWARD_CATALOG, type CatalogAward } from './awardCatalog';
import { INTERNSHIP_CATALOG, type CatalogInternship } from './internshipCatalog';
import { EMPTY_REFRESH, leadToAward, leadToInternship, reuToInternship, type EntryWatch, type RefreshFile } from '../engine/refresh';

/**
 * The hand-checked program lists plus what the refresher (npm run refresh-opportunities,
 * run twice a week by a GitHub Action) found: NSF REU sites and searched-for scholarships,
 * grants and programs. Found entries carry `found: true` and a caution saying they
 * weren't hand-checked.
 */
const data: RefreshFile = { ...EMPTY_REFRESH, ...(refresh as Partial<RefreshFile>) };

export const REFRESHED_AT = data.refreshedAt;

const AWARD_KINDS = new Set(['scholarship', 'research-grant', 'fellowship']);
const handNames = new Set([...AWARD_CATALOG, ...INTERNSHIP_CATALOG].map((c) => c.name.toLowerCase()));
const fresh = data.leads.filter((l) => !handNames.has(l.name.toLowerCase()));

export const FOUND_AWARDS: CatalogAward[] = fresh.filter((l) => AWARD_KINDS.has(l.kind)).map(leadToAward);
export const FOUND_INTERNSHIPS: CatalogInternship[] = [
  ...fresh.filter((l) => !AWARD_KINDS.has(l.kind)).map(leadToInternship),
  ...data.reuSites.map((r) => reuToInternship(r, data.reuCheckedOn ?? data.refreshedAt)),
];

/** Every award to look up or suggest: hand-checked first. */
export const ALL_AWARDS: CatalogAward[] = [...AWARD_CATALOG, ...FOUND_AWARDS];
/** Every internship to look up or suggest: hand-checked first. */
export const ALL_INTERNSHIPS: CatalogInternship[] = [...INTERNSHIP_CATALOG, ...FOUND_INTERNSHIPS];

/** The last recheck of a hand-checked entry's pages. */
export const watchFor = (id: string): EntryWatch | undefined => data.watch[id];
