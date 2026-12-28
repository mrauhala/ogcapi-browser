import { documentOf, type FindingDocument } from '../overview/apiResources';
import type { Cause, CauseSeverity } from './causes';
import { counted } from './severity';

// Which causes the popover lists: of one kind, in one document, or both. Null for any
export interface CauseFilter {
  severity: Exclude<CauseSeverity, 'pass' | 'app'> | null;
  document: FindingDocument | null;
}

export const NO_FILTER: CauseFilter = { severity: null, document: null };

export const isFiltered = ({ severity, document }: CauseFilter) => severity !== null || document !== null;

// The causes the filter lets through. A kind leaves the app's own out, as it isn't one of them
export const filterCauses = (causes: readonly Cause[], { severity, document }: CauseFilter): Cause[] =>
  causes.filter(cause => (severity === null || cause.severity === severity) && (document === null || documentOf(cause) === document));

// The filter after pressing one of its parts: that part chosen, or cleared where it was chosen already
export function toggled(filter: CauseFilter, change: Partial<CauseFilter>): CauseFilter {
  const next = { ...filter };
  if (change.severity !== undefined) next.severity = filter.severity === change.severity ? null : change.severity;
  if (change.document !== undefined) next.document = filter.document === change.document ? null : change.document;
  return next;
}

const KINDS: Record<NonNullable<CauseFilter['severity']>, string> = { error: 'error', warning: 'issue', info: 'note' };

// What the list shows, in words, with the document's label: "2 of 10 causes: errors in Collections", or that there's none
export function filterWords({ severity }: CauseFilter, label: string | null, shown: number, of: number): string {
  const kind = severity === null ? null : `${KINDS[severity]}s`;
  const what = kind && label ? `${kind} in ${label}` : kind ?? (label ? `in ${label}` : '');
  if (shown === 0) return kind ? `No ${what}` : `Nothing ${what}`;
  return `${shown.toLocaleString('en')} of ${counted(of, 'cause')}: ${what}`;
}
