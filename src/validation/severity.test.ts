import { describe, expect, it } from 'vitest';
import { alertSeverity, appFault, findingsSummary, isAppFault, isProblem, notChecked, serviceValid, tally, tallyText, toneOf } from './severity';
import type { ValidationError, ValidationResult } from '../types/api';

describe('isProblem', () => {
  it('counts errors (also without a severity) and warnings, not notes', () => {
    expect(isProblem({ message: 'x' })).toBe(true);
    expect(isProblem({ message: 'x', severity: 'warning' })).toBe(true);
    expect(isProblem({ message: 'x', severity: 'info' })).toBe(false);
    expect(isProblem({ message: 'x', severity: 'pass' })).toBe(false);
  });

  it('never counts a fault in the app itself, whatever its severity says', () => {
    expect(isProblem({ message: 'x', source: 'app' })).toBe(false);
    expect(isProblem({ message: 'x', source: 'app', severity: 'error' })).toBe(false);
    expect(isProblem({ message: 'x', source: 'collection', severity: 'warning' })).toBe(true);
  });
});

describe('appFault', () => {
  it('is the app’s, and a note to anything that doesn’t know the source', () => {
    const fault: ValidationError = appFault('Failed to load schema: X', { type: 'schema', section: 'Locations' });
    expect(fault).toEqual({ check: 'app.fault', message: 'Failed to load schema: X', type: 'schema', section: 'Locations', severity: 'info', source: 'app' });
    expect(isAppFault(fault)).toBe(true);
    expect(isAppFault({ source: 'collection' })).toBe(false);
    // What it's given can't make it the server's
    expect(appFault('x', { severity: 'error', source: 'collection' })).toMatchObject({ severity: 'info', source: 'app' });
  });
});

describe('notChecked', () => {
  it('says what wasn’t checked and why, as the app’s own notice in the section it’s given', () => {
    expect(notChecked('The landing page', new Error('schema blew up'), { section: 'landing page', type: 'unknown' })).toEqual({
      check: 'app.not-checked', message: "The landing page couldn't be checked: schema blew up", section: 'landing page', type: 'unknown', severity: 'info', source: 'app',
    });
  });

  it('says the error is unknown where what was thrown isn’t one, rather than [object Object]', () => {
    expect(notChecked('The response', { code: 1 }).message).toBe("The response couldn't be checked: unknown error");
  });
});

describe('serviceValid', () => {
  const section = (isValid: boolean) => ({ isValid, errors: null });

  it('is valid when every validated section is', () => {
    expect(serviceValid({ isValid: true, errors: null })).toBe(true);
    expect(serviceValid({ isValid: true, errors: null, landingPageValidation: section(true), openApiValidation: section(true) })).toBe(true);
    expect(serviceValid({ isValid: true, errors: null, landingPageValidation: section(true), openApiValidation: section(false) })).toBe(false);
  });

  it('takes a revalidated section\'s new verdict instead of the stored overall one', () => {
    const before: ValidationResult = { isValid: false, errors: null, landingPageValidation: section(true), openApiValidation: section(false) };
    expect(serviceValid({ ...before, openApiValidation: section(true) })).toBe(true);
  });

  it('counts a problem with a link the load worked around, which is in no section, so no ✓ stands beside a count', () => {
    const sections = { landingPageValidation: section(true), collectionsValidation: section(true), conformanceValidation: section(true) };
    expect(serviceValid({ isValid: true, errors: [{ message: 'not at {root}/', section: 'landing page', severity: 'error' }], ...sections })).toBe(false);
    expect(serviceValid({ isValid: true, errors: [{ message: 'conformance linked as data', section: 'conformance', severity: 'warning' }], ...sections })).toBe(false);
    expect(serviceValid({ isValid: true, errors: [{ message: 'collections link missing', section: 'data link' }], ...sections })).toBe(false);
    // A note of what the app did, or its own fault, is no problem
    expect(serviceValid({ isValid: true, errors: [{ message: 'multiple data links', section: 'data link', severity: 'info' }], ...sections })).toBe(true);
    expect(serviceValid({ isValid: true, errors: [appFault('No schemas loaded. Validation skipped.')], ...sections })).toBe(true);
  });
});

describe('tally', () => {
  const findings: ValidationError[] = [
    { message: 'empty temporal values', section: 'collections' },
    { message: 'a SHALL broken', section: 'Collections', severity: 'error' },
    { message: 'conformance linked as data', section: 'conformance', severity: 'warning' },
    { message: 'features lack datetime', section: 'Locations', severity: 'warning' },
    { message: 'bbox marked optional', section: 'OpenAPI', severity: 'info' },
    { message: 'checked', severity: 'pass' },
    { message: 'No schemas loaded. Validation skipped.', source: 'app' },
    { message: 'an app fault rated an error', source: 'app', severity: 'error' },
  ];

  it('counts the errors and warnings of every section, not notes, passes or the app’s own faults, as the badge does', () => {
    expect(tally(findings)).toEqual({ problems: 4, errors: 2 });
  });

  it('counts nothing in nothing', () => {
    expect(tally(null)).toEqual({ problems: 0, errors: 0 });
    expect(tally(undefined)).toEqual({ problems: 0, errors: 0 });
    expect(tally([])).toEqual({ problems: 0, errors: 0 });
  });
});

describe('toneOf', () => {
  it('is red only where one is an error, orange where there are only issues, and green with none', () => {
    expect(toneOf({ problems: 3, errors: 1 })).toBe('error');
    expect(toneOf({ problems: 1, errors: 1 })).toBe('error');
    expect(toneOf({ problems: 3, errors: 0 })).toBe('warning');
    expect(toneOf({ problems: 0, errors: 0 })).toBe('success');
  });

  it('never makes red of the app’s own faults', () => {
    expect(toneOf(tally([appFault('x', { severity: 'error' }), { message: 'w', severity: 'warning' }]))).toBe('warning');
  });
});

describe('tallyText', () => {
  it('names a count as its colour has it', () => {
    expect(tallyText({ problems: 0, errors: 0 })).toBe('0 issues');
    expect(tallyText({ problems: 1, errors: 0 })).toBe('1 issue');
    expect(tallyText({ problems: 2, errors: 0 })).toBe('2 issues');
    expect(tallyText({ problems: 1, errors: 1 })).toBe('1 error');
    expect(tallyText({ problems: 20, errors: 20 })).toBe('20 errors');
  });
  it('names each number where there are both, errors first, each word as its number has it', () => {
    expect(tallyText({ problems: 506, errors: 175 })).toBe('175 errors · 331 issues');
    expect(tallyText({ problems: 3, errors: 1 })).toBe('1 error · 2 issues');
    expect(tallyText({ problems: 3, errors: 2 })).toBe('2 errors · 1 issue');
    expect(tallyText({ problems: 2, errors: 1 })).toBe('1 error · 1 issue');
  });
});

describe('alertSeverity', () => {
  it('gives an alert the colour of a finding, a pass a success', () => {
    expect(alertSeverity(undefined)).toBe('error');
    expect(alertSeverity('warning')).toBe('warning');
    expect(alertSeverity('info')).toBe('info');
    expect(alertSeverity('pass')).toBe('success');
  });
});

describe('findingsSummary', () => {
  const note: ValidationError = { message: 'n', severity: 'info' };
  it('counts errors and issues, not notes', () => {
    expect(findingsSummary([])).toEqual({ text: '✓ Valid', tone: 'success' });
    expect(findingsSummary([note])).toEqual({ text: '✓ Valid · 1 note', tone: 'success' });
    expect(findingsSummary([note, note])).toEqual({ text: '✓ Valid · 2 notes', tone: 'success' });
    expect(findingsSummary([{ message: 'w', severity: 'warning' }, note])).toEqual({ text: '⚠ 1 issue', tone: 'warning' });
    expect(findingsSummary([{ message: 'w', severity: 'warning' }, { message: 'v', severity: 'warning' }])).toEqual({ text: '⚠ 2 issues', tone: 'warning' });
  });
  it('is red where one is an error, and says so', () => {
    expect(findingsSummary([{ message: 'e' }, note])).toEqual({ text: '⚠ 1 error', tone: 'error' });
    expect(findingsSummary([{ message: 'e', severity: 'error' }, { message: 'w', severity: 'warning' }])).toEqual({ text: '⚠ 1 error · 1 issue', tone: 'error' });
  });
  it('counts neither passes nor, as issues, the app’s own notices', () => {
    expect(findingsSummary([{ message: 'p', severity: 'pass' }])).toEqual({ text: '✓ Valid', tone: 'success' });
    expect(findingsSummary([appFault('not checked')])).toEqual({ text: '✓ Valid · 1 note', tone: 'success' });
  });
});
