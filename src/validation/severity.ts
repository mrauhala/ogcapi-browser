import type { CheckedFinding, ValidationError, ValidationResult } from '../types/api';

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

// Findings as every place that counts them counts them: the problems, of which so many are errors
export interface Tally {
  problems: number;
  errors: number;
}

export function tally(findings: readonly ValidationError[] | null | undefined): Tally {
  const problems = (findings ?? []).filter(isProblem);
  return { problems: problems.length, errors: problems.filter(problem => (problem.severity ?? 'error') === 'error').length };
}

// The colour of a count, as MUI names it: red where one of them is an error, orange where they're only issues, and
// green with none
export type Tone = 'error' | 'warning' | 'success';

export const toneOf = ({ problems, errors }: Tally): Tone => (errors > 0 ? 'error' : problems > 0 ? 'warning' : 'success');

const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

// A count in words, which follow its colour: errors where there are, issues where there are only issues, and each
// number where there are both, errors first
export function tallyText({ problems, errors }: Tally): string {
  if (errors === 0) return counted(problems, 'issue');
  return errors === problems ? counted(errors, 'error') : `${counted(errors, 'error')} · ${counted(problems - errors, 'issue')}`;
}

// A collection's findings as its line sums them up: the problems if there are any, else valid, with any notes. A note
// isn't counted as an issue, as the shield's counts don't
export function findingsSummary(findings: readonly ValidationError[]): { text: string; tone: Tone } {
  const counts = tally(findings);
  if (counts.problems > 0) return { text: `⚠ ${tallyText(counts)}`, tone: toneOf(counts) };
  const notes = findings.filter(finding => finding.severity !== 'pass').length;
  return { text: notes > 0 ? `✓ Valid · ${counted(notes, 'note')}` : '✓ Valid', tone: 'success' };
}
