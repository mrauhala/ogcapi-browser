import type { ValidationError } from './types/api';
import { causesOf } from './validation/causes';
import { counted, tallyCauses, tallyText } from './validation/severity';

export type ResponseTab = 'data' | 'raw' | 'headers' | 'sizes' | 'checks';

// The ways to read a response. Data only if there's a view of the data, and Raw only if there's text
// to show or none at all to say so: an image or binary response has no text. A stored response or a
// failure with no response has no tabs, since there's only its text, if that.
export function responseTabs({ hasResponse, hasDataView, hasImage, hasBinary = false }: {
  hasResponse: boolean;
  hasDataView: boolean;
  hasImage: boolean;
  hasBinary?: boolean;
}): ResponseTab[] {
  if (!hasResponse) return [];
  return [
    ...(hasDataView ? ['data' as const] : []),
    ...(hasImage || hasBinary ? [] : ['raw' as const]),
    'headers', 'sizes', 'checks',
  ];
}

// The tab asked for, if this response has it: it's still asked for, for a later response that does.
export function shownTab(preferred: ResponseTab | null, tabs: ResponseTab[]): ResponseTab {
  if (preferred && tabs.includes(preferred)) return preferred;
  return tabs[0] ?? 'raw';
}

// What the Checks tab says on it: the response's causes, counted as everywhere, the errors and issues in the colour of
// the worst, or else its notes, in blue. Each fault once, however many places it has. The app's own faults aren't the
// server's, so they aren't counted
export function checksCount(findings: readonly ValidationError[]): { label: string; color: 'error' | 'warning' | 'info' } | null {
  const counts = tallyCauses(causesOf(findings, 'response'));
  if (counts.problems > 0) return { label: tallyText(counts), color: counts.errors > 0 ? 'error' : 'warning' };
  return counts.notes > 0 ? { label: counted(counts.notes, 'note'), color: 'info' } : null;
}
