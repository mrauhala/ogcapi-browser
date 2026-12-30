import { describe, expect, it } from 'vitest';
import { checksCount, responseTabs, shownTab } from './responseTabs';
import type { ValidationError } from './types/api';

const tabs = (hasDataView: boolean, hasImage = false, hasBinary = false) =>
  responseTabs({ hasResponse: true, hasDataView, hasImage, hasBinary });

describe('responseTabs', () => {
  it('offers Data when there is a view of the data', () => {
    expect(tabs(true)).toEqual(['data', 'raw', 'headers', 'sizes', 'checks']);
  });

  it('leaves it out rather than show an empty tab', () => {
    expect(tabs(false)).toEqual(['raw', 'headers', 'sizes', 'checks']);
  });

  it('has no Raw for an image, which has no text', () => {
    expect(tabs(true, true)).toEqual(['data', 'headers', 'sizes', 'checks']);
  });

  it('has no Raw for a binary response, which has no text', () => {
    expect(tabs(true, false, true)).toEqual(['data', 'headers', 'sizes', 'checks']);
  });

  it('has none without a response', () => {
    expect(responseTabs({ hasResponse: false, hasDataView: true, hasImage: false })).toEqual([]);
  });
});

describe('shownTab', () => {
  it('opens on Data if there is one, otherwise Raw', () => {
    expect(shownTab(null, tabs(true))).toBe('data');
    expect(shownTab(null, tabs(false))).toBe('raw');
  });

  it('stays on the tab asked for', () => {
    expect(shownTab('headers', tabs(true))).toBe('headers');
    expect(shownTab('raw', tabs(true))).toBe('raw');
  });

  it('falls back when this response lacks it, and goes back when one has it', () => {
    expect(shownTab('data', tabs(false))).toBe('raw');
    expect(shownTab('data', tabs(true))).toBe('data');
    expect(shownTab('raw', tabs(true, true))).toBe('data');
    expect(shownTab('raw', tabs(true, false, true))).toBe('data');
  });

  it('shows the text when there are no tabs', () => {
    expect(shownTab('headers', [])).toBe('raw');
    expect(shownTab(null, [])).toBe('raw');
  });
});

describe('checksCount', () => {
  // Findings of different faults, each with its own place
  const at = (path: string, severity?: ValidationError['severity'], extra: Partial<ValidationError> = {}): ValidationError => ({ message: `${path}: wrong`, path, ...(severity ? { severity } : {}), ...extra });

  it('has nothing to say with no findings', () => {
    expect(checksCount([])).toBeNull();
  });

  it('gives the whole tally of errors and issues, coloured by the worst', () => {
    expect(checksCount([at('/a', 'error'), at('/b', 'warning'), at('/c', 'error'), at('/d', 'info')])).toEqual({ label: '2 errors · 1 issue', color: 'error' });
    expect(checksCount([at('/b', 'warning'), at('/d', 'info')])).toEqual({ label: '1 issue', color: 'warning' });
    expect(checksCount([at('/a', 'error'), at('/c', 'error')])).toEqual({ label: '2 errors', color: 'error' });
  });

  it('gives the notes, in blue, only where there are no errors or issues', () => {
    expect(checksCount([at('/a', 'info'), at('/b', 'info')])).toEqual({ label: '2 notes', color: 'info' });
    expect(checksCount([at('/a', 'pass')])).toBeNull();
  });

  it('counts a finding without a severity as an error', () => {
    expect(checksCount([at('/a')])).toEqual({ label: '1 error', color: 'error' });
  });

  it('counts nothing of a fault in the app itself', () => {
    expect(checksCount([at('/a', 'info', { source: 'app' })])).toBeNull();
    expect(checksCount([at('/a', undefined, { source: 'app' }), at('/b', 'warning')])).toEqual({ label: '1 issue', color: 'warning' });
  });

  it('counts a fault once, however many places and schemas found it', () => {
    const type = (path: string, schema: string): ValidationError => ({
      message: `${path}: must be string,null`, path, keyword: 'type', check: 'schema.type', member: 'number', params: { type: 'string,null' }, data: 180, schema, collectionId: path.split('/')[2],
    });
    const findings = [type('/collections/0/extent/custom/0/values/0', 'EDR 1.2'), type('/collections/0/extent/custom/0/values/1', 'EDR 1.2'), type('/collections/3/extent/custom/1/values/0', 'EDR 1.2'), type('/collections/0/extent/custom/0/values/0', 'EDR 1.0')];
    expect(checksCount(findings)).toEqual({ label: '1 error', color: 'error' });
  });

  it('counts a member missing from every query type of every entry once, as the load does', () => {
    const missing = (index: number, type: string): ValidationError => ({
      message: `/collections/${index}/data_queries/${type}/link/variables: must have required property 'default_output_format'`, path: `/collections/${index}/data_queries/${type}/link/variables`,
      keyword: 'required', check: 'schema.required', member: 'default_output_format', severity: 'warning', section: 'Collections', collectionId: `c${index}`,
    });
    expect(checksCount([missing(0, 'position'), missing(0, 'radius'), missing(1, 'position'), missing(1, 'area')])).toEqual({ label: '1 issue', color: 'warning' });
  });
});
