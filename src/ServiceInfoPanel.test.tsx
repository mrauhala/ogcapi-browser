import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ServiceInfoPanel from './ServiceInfoPanel';
import { NOTHING_LOADED, type LoadedApi } from './api/loadedApi';
import { words } from './coverage/cellsTestData';
import { harvestedResult } from './validation/__fixtures__/findings';

const state = vi.hoisted(() => ({ api: {} as unknown, validation: { isValid: true, errors: null } as unknown }));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => state.api }));
vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => ({ validationResult: state.validation }) }));

const render = (api: Partial<LoadedApi> = {}) => {
  state.api = { ...NOTHING_LOADED, ...api };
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
    const html = render({ title: 'A title' });
    expect(html).not.toContain('Conformance Classes');
    expect(html).not.toContain('Service Links');
  });

  it('is nothing, not an empty card, where the API said nothing of itself', () => {
    expect(render()).toBe('');
    expect(render({ conformsTo: ['http://example.com/not-ogc'] })).toBe('');
  });

  it('counts the conformance classes it can name, once each', () => {
    const core = 'http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core';
    expect(render({ conformsTo: [core, core, 'http://example.com/not-ogc'] })).toContain('Conformance Classes (1)');
  });

  it('counts the links', () => {
    const links = [{ href: 'https://a.example/', rel: 'self' }, { href: 'https://a.example/x', rel: 'data' }];
    expect(render({ links })).toContain('Service Links (2)');
  });

  // What was found checking the API is in its checks: none of it here, whatever was found
  it('has no validation panel', () => {
    state.validation = harvestedResult('fmi');
    const html = render({ title: 'FMI', conformsTo: ['http://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core'], links: [{ href: 'https://a.example/', rel: 'self' }] });
    expect(words(html)).toBe('FMI Conformance Classes (1) Service Links (1)');
    expect(html).not.toMatch(/Validation|Skipped|error|issue/);
  });
});
