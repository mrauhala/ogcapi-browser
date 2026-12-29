import type { CheckedFinding, ValidationError, ValidationResult } from '../types/api';
import { causesOf, type Cause } from './causes';

// A fault in the app itself, such as a schema it couldn't load or a list it cut short: the app's own notice, which
// says nothing of the server
export const isAppFault = (error: Pick<ValidationError, 'source'>) => error.source === 'app';

// A notice of the app's own, as each validator gives one. A note, so that anything that doesn't know the source still
// counts it for nothing. What was checked is app.fault unless the notice says
export const appFault = (message: string, extra: Partial<ValidationError> = {}): CheckedFinding => ({ check: 'app.fault', ...extra, message, severity: 'info', source: 'app' });

// A check that threw: the app's own notice that what it was to check wasn't checked, and why. Not a pass, and nothing
// against the server
export const notChecked = (what: string, error: unknown, extra: Partial<ValidationError> = {}): CheckedFinding =>
  appFault(`${what} couldn't be checked: ${error instanceof Error ? error.message : 'unknown error'}`, { check: 'app.not-checked', ...extra });

// Errors and warnings are problems; notes (info), passes and the app's own faults are listed but don't count against
// the service
export const isProblem = (error: ValidationError) => !isAppFault(error) && ((error.severity ?? 'error') === 'error' || error.severity === 'warning');

// The colour an alert gives a finding: undefined is an error, and a pass is a success
export const alertSeverity = (severity: ValidationError['severity']) => (severity === 'pass' ? 'success' : (severity ?? 'error'));

// A loaded service is valid when every section validated so far is and none of its findings is a problem, such as a
// link its load worked around, which is in no section. Computed from the sections and the findings, so a section
// that's validated again replaces its old verdict
export function serviceValid(result: ValidationResult): boolean {
  return [
    result.landingPageValidation,
    result.collectionsValidation,
    result.conformanceValidation,
    result.locationsValidation,
    result.openApiValidation,
  ].every(section => section?.isValid ?? true) && !(result.errors ?? []).some(isProblem);
}

// Causes as every place that counts them counts them: the problems, errors and issues, of which so many are errors, and
// the notes beside them, which no badge or chip counts. A cause is counted once however many findings it has, and the
// app's own are never counted
export interface Tally {
  problems: number;
  errors: number;
  notes: number;
}

export function tallyCauses(causes: readonly Cause[]): Tally {
  let errors = 0;
  let issues = 0;
  let notes = 0;
  for (const cause of causes) {
    if (cause.severity === 'error') errors++;
    else if (cause.severity === 'warning') issues++;
    else if (cause.severity === 'info') notes++;
  }
  return { problems: errors + issues, errors, notes };
}

export const tally = (findings: readonly ValidationError[] | null | undefined): Tally => tallyCauses(causesOf(findings));

// What a count's colour and words go by
type Counted = Pick<Tally, 'problems' | 'errors'>;

// The colour of a count, as MUI names it: red where one of them is an error, orange where they're only issues, and
// green with none
export type Tone = 'error' | 'warning' | 'success';

export const toneOf = ({ problems, errors }: Counted): Tone => (errors > 0 ? 'error' : problems > 0 ? 'warning' : 'success');

export const counted = (count: number, word: string) => `${count.toLocaleString('en')} ${word}${count === 1 ? '' : 's'}`;

// A count in words, which follow its colour: errors where there are, issues where there are only issues, and each
// number where there are both, errors first
export function tallyText({ problems, errors }: Counted): string {
  if (errors === 0) return counted(problems, 'issue');
  return errors === problems ? counted(errors, 'error') : `${counted(errors, 'error')} · ${counted(problems - errors, 'issue')}`;
}

// What a collection's row, its map panel and the Request pane count: the findings in its entry in /collections, its
// schemas' and its field checks'. Its own document, /collections/{id}, is another request, checked only when it's sent.
// Where no schema ran, what the field checks found, or else not checked where the list's check couldn't run, and null
// where there's nothing to say: no list checked yet, or no schema the app could check it with
export type EntryChecks = readonly ValidationError[] | 'not checked' | null;

const NOTHING_FOUND: readonly ValidationError[] = [];

export function entryChecks(result: ValidationResult, collectionId: string): EntryChecks {
  const list = result.collectionsValidation;
  if (!list) return null;
  const found = result.collectionErrors?.[collectionId];
  if (list.schemaResults?.length || found?.length) return found ?? NOTHING_FOUND;
  // No schema ran: there was none to run, or each one threw
  return list.errors?.some(finding => finding.check === 'app.not-checked') ? 'not checked' : null;
}

// An entry's checks as its line sums them up: its causes' errors and issues, or no faults found, with any notes. Tone
// null where it wasn't checked
export function entrySummary(checks: EntryChecks): { text: string; tone: Tone | null } | null {
  if (checks === null) return null;
  if (checks === 'not checked') return { text: 'not checked', tone: null };
  const counts = tally(checks);
  if (counts.problems > 0) return { text: tallyText(counts), tone: toneOf(counts) };
  return { text: counts.notes > 0 ? `No faults found · ${counted(counts.notes, 'note')}` : 'No faults found', tone: 'success' };
}
