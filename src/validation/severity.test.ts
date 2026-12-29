import { describe, expect, it } from 'vitest';
import { alertSeverity, appFault, entryChecks, entrySummary, isAppFault, isProblem, notChecked, serviceValid, tally, tallyText, toneOf } from './severity';
import { harvestedFindings, harvestedResult } from './__fixtures__/findings';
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

  it('counts the errors and issues of every document, and the notes beside them, not passes or the app’s own faults', () => {
    expect(tally(findings)).toEqual({ problems: 4, errors: 2, notes: 1 });
  });

  it('counts a cause once, however many findings it has', () => {
    const at = (index: number, extra: Partial<ValidationError> = {}): ValidationError => ({
      message: `/collections/${index}/extent/custom/0/values/0: must be string,null`, path: `/collections/${index}/extent/custom/0/values/0`,
      collectionId: `c${index}`, section: 'Collections', keyword: 'type', check: 'schema.type', member: 'number', ...extra,
    });
    expect(tally([at(0), at(1), at(2)])).toEqual({ problems: 1, errors: 1, notes: 0 });
    // Another member at fault, or another rating, is another cause
    expect(tally([at(0), at(1, { member: 'object' }), at(2, { severity: 'warning' })])).toEqual({ problems: 3, errors: 2, notes: 0 });
  });

  it('counts FMI’s 1,962 findings, its entries’ field checks’ among them, as 2 errors, 5 issues and 5 notes', () => {
    expect(harvestedFindings('fmi')).toHaveLength(1962);
    expect(tally(harvestedFindings('fmi'))).toEqual({ problems: 7, errors: 2, notes: 5 });
  });

  it('counts nothing in nothing', () => {
    expect(tally(null)).toEqual({ problems: 0, errors: 0, notes: 0 });
    expect(tally(undefined)).toEqual({ problems: 0, errors: 0, notes: 0 });
    expect(tally([])).toEqual({ problems: 0, errors: 0, notes: 0 });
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
    expect(tallyText({ problems: 2_500, errors: 1_200 })).toBe('1,200 errors · 1,300 issues');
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

describe('entryChecks', () => {
  const checked = { isValid: true, errors: null, schemaResults: [{ schema: 'EDR 1.2', isValid: true }] };
  const finding: ValidationError = { message: 'x', collectionId: 'one', section: 'Collections' };

  it('gives a collection’s findings in its entry in /collections, and none where it has none', () => {
    const result: ValidationResult = { isValid: false, errors: [finding], collectionsValidation: checked, collectionErrors: { one: [finding] } };
    expect(entryChecks(result, 'one')).toEqual([finding]);
    expect(entryChecks(result, 'two')).toEqual([]);
    // An API with no findings at all has no collectionErrors
    expect(entryChecks({ isValid: true, errors: null, collectionsValidation: checked }, 'one')).toEqual([]);
  });

  it('has nothing to say before the list is checked, or with no schema to check it with', () => {
    expect(entryChecks({ isValid: true, errors: null }, 'one')).toBeNull();
    const noSchema = { isValid: true, errors: [appFault('No schemas loaded. Validation skipped.', { check: 'app.no-schema' })] };
    expect(entryChecks({ isValid: true, errors: null, collectionsValidation: noSchema }, 'one')).toBeNull();
  });

  it('says the list wasn’t checked where its check threw', () => {
    const threw = { isValid: true, errors: [notChecked('The list of collections', new Error('boom'), { section: 'collections' })] };
    expect(entryChecks({ isValid: true, errors: null, collectionsValidation: threw }, 'one')).toBe('not checked');
  });

  it('gives what the field checks found of an entry where no schema ran, as they ran all the same', () => {
    const field: ValidationError = { message: 'Every Collection … SHOULD have a description parameter.', title: 'No description', severity: 'warning', check: 'fields.description', collectionId: 'one', section: 'Collections', path: '/collections/0' };
    const noSchema = { isValid: false, errors: [appFault('No schemas loaded. Validation skipped.', { check: 'app.no-schema' }), field] };
    expect(entryChecks({ isValid: false, errors: noSchema.errors, collectionsValidation: noSchema, collectionErrors: { one: [field] } }, 'one')).toEqual([field]);
    const threw = { isValid: false, errors: [notChecked('The list of collections', new Error('boom'), { section: 'collections' }), field] };
    const result = { isValid: false, errors: threw.errors, collectionsValidation: threw, collectionErrors: { one: [field] } };
    expect(entryChecks(result, 'one')).toEqual([field]);
    // Where they found nothing, as before
    expect(entryChecks(result, 'two')).toBe('not checked');
  });
});

describe('entrySummary', () => {
  const note: ValidationError = { message: 'n', severity: 'info' };
  it('counts the causes that are errors and issues, not notes', () => {
    expect(entrySummary([])).toEqual({ text: 'No faults found', tone: 'success' });
    expect(entrySummary([note])).toEqual({ text: 'No faults found · 1 note', tone: 'success' });
    expect(entrySummary([note, { message: 'm', severity: 'info' }])).toEqual({ text: 'No faults found · 2 notes', tone: 'success' });
    expect(entrySummary([{ message: 'w', severity: 'warning' }, note])).toEqual({ text: '1 issue', tone: 'warning' });
    expect(entrySummary([{ message: 'w', severity: 'warning' }, { message: 'v', severity: 'warning' }])).toEqual({ text: '2 issues', tone: 'warning' });
  });
  it('is red where one is an error, and says so', () => {
    expect(entrySummary([{ message: 'e' }, note])).toEqual({ text: '1 error', tone: 'error' });
    expect(entrySummary([{ message: 'e', severity: 'error' }, { message: 'w', severity: 'warning' }])).toEqual({ text: '1 error · 1 issue', tone: 'error' });
  });
  it('counts neither passes nor the app’s own notices', () => {
    expect(entrySummary([{ message: 'p', severity: 'pass' }])).toEqual({ text: 'No faults found', tone: 'success' });
    expect(entrySummary([appFault('not checked')])).toEqual({ text: 'No faults found', tone: 'success' });
  });
  it('says nothing, or not checked, as its checks have it', () => {
    expect(entrySummary(null)).toBeNull();
    expect(entrySummary('not checked')).toEqual({ text: 'not checked', tone: null });
  });
  it('counts FMI’s ecmwf as 2 errors and 3 issues, and opendata as 1 issue, from their many findings', () => {
    const fmi = harvestedResult('fmi');
    const ecmwf = entryChecks(fmi, 'ecmwf');
    expect(Array.isArray(ecmwf) && ecmwf.length).toBeGreaterThan(3);
    // Its description and keywords missing among them, SHOULDs of EDR's
    expect(entrySummary(ecmwf)).toEqual({ text: '2 errors · 3 issues', tone: 'error' });
    expect(entrySummary(entryChecks(fmi, 'opendata'))).toEqual({ text: '1 issue', tone: 'warning' });
  });
});
