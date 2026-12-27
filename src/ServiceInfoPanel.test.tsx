import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ServiceInfoPanel from './ServiceInfoPanel';
import { NOTHING_LOADED, type LoadedApi } from './api/loadedApi';
import type { ValidationError, ValidationResult } from './types/api';
import { words } from './coverage/cellsTestData';
import { harvestedResult } from './validation/__fixtures__/findings';

const state = vi.hoisted(() => ({
  api: {} as unknown,
  validation: {} as unknown,
}));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => state.api }));
vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => ({ validationResult: state.validation }) }));

const render = (api: Partial<LoadedApi> = {}, validation: ValidationResult = { isValid: true, errors: null }) => {
  state.api = { ...NOTHING_LOADED, ...api };
  state.validation = validation;
  return renderToStaticMarkup(<ServiceInfoPanel />);
};

describe('ServiceInfoPanel', () => {
  it('shows what the API says about itself', () => {
    const html = render({ title: 'A title', description: 'A description', keywords: ['weather'] });
    expect(html).toContain('A title');
    expect(html).toContain('A description');
    expect(html).toContain('weather');
  });

  it('leaves out what the API left out', () => {
    const html = render();
    expect(html).not.toContain('Conformance Classes');
    expect(html).not.toContain('Service Links');
  });

  it('counts the conformance classes it can name, once each', () => {
    const core = 'http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core';
    expect(render({ conformsTo: [core, core, 'http://example.com/not-ogc'] })).toContain('Conformance Classes (1)');
  });

  it('counts the links', () => {
    const links = [{ href: 'https://a.example/', rel: 'self' }, { href: 'https://a.example/x', rel: 'data' }];
    expect(render({ links })).toContain('Service Links (2)');
  });

  describe('Schema Validation Status', () => {
    const valid = { isValid: true, errors: null };
    const sections = { landingPageValidation: valid, collectionsValidation: valid, conformanceValidation: valid };
    const status = (errors: ValidationError[] | null, more: Partial<ValidationResult> = {}) =>
      render({}, { isValid: !errors?.length, errors, schemaCount: 1, ...sections, ...more });
    const head = (html: string) => words(html).split('Schema Validation Status')[1]?.trim() ?? null;
    const RED = 'rgba(211, 47, 47, 0.08)';
    const ORANGE = 'rgba(237, 108, 2, 0.08)';
    const GREEN = 'rgba(46, 125, 50, 0.08)';

    it('passes a service with nothing found, with no count', () => {
      const html = status(null);
      expect(head(html)).toBe('');
      expect(html).toContain('CheckCircle');
      expect(html).toContain(GREEN);
    });

    it('counts FMI’s causes as the badge does, not its findings', () => {
      expect(head(render({}, harvestedResult('fmi')))).toBe('2 errors · 3 issues');
    });

    it('counts as the badge does: errors and issues, not notes', () => {
      const html = status([{ message: 'a', severity: 'warning' }, { message: 'b', severity: 'info' }, { message: 'c', source: 'app' }], { isValid: false });
      expect(head(html)).toBe('1 issue');
      expect(html).toContain('MuiChip-colorWarning');
      expect(html).toContain(ORANGE);
      expect(html).not.toContain(RED);
    });

    it('is red where one is an error, and says so', () => {
      const html = status([{ message: 'a' }, { message: 'b', severity: 'warning' }], { isValid: false });
      expect(head(html)).toBe('1 error · 1 issue');
      expect(html).toContain('MuiChip-colorError');
      expect(html).toContain(RED);
      expect(html).not.toContain(ORANGE);
    });

    it('has no ✓ beside a count, as a link the load worked around was beside one', () => {
      // Every section valid, and the landing page read from the root as given
      const html = status([{ message: 'not at {root}/', section: 'landing page', severity: 'error' }], { isValid: true });
      expect(head(html)).toBe('1 error');
      expect(html).not.toContain('CheckCircle');
    });

    it('counts what went wrong also where the schemas were skipped', () => {
      const html = status([{ message: 'conformance blocked', section: 'conformance', type: 'cors', severity: 'warning' }], { isValid: false, schemaCount: 0 });
      expect(head(html)).toBe('Skipped 1 issue');
      // The count's mark, not the skipped one's
      expect(html).toContain('data-testid="ErrorIcon"');
      expect(html).not.toContain('data-testid="InfoIcon"');
      const skipped = status(null, { schemaCount: 0 });
      expect(head(skipped)).toBe('Skipped');
      expect(skipped).toContain('data-testid="InfoIcon"');
      expect(skipped).toContain(ORANGE);
    });
  });
});
