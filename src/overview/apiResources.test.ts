import { describe, expect, it } from 'vitest';
import type { CapturedResponse } from '../api/capture';
import type { ApiResourceInputs } from './apiResources';
import type { ValidationError } from '../types/api';
import { apiResources, documentChecks, documentOf, resourcePath } from './apiResources';
import { formatBytes, formatDuration } from '../utils/formatResponse';
import { causesOf } from '../validation/causes';
import { appFault, tally } from '../validation/severity';
import { HARVESTS, harvestedResult, type HarvestName } from '../validation/__fixtures__/findings';
import { unavailable, WebPageError } from '../validation/openapi/loadServiceDescription';

const API = 'https://a.example/edr';

const answer = (path: string, status = 200, timeMs = 76, sizeBytes = 1126): CapturedResponse => ({
  url: `${API}${path}?f=json`,
  response: { status, statusText: '', timeMs, sizeBytes, headers: [], contentType: 'application/json', requestUrlBytes: 10, timing: null },
  text: '{}',
  failure: null,
});
const noAnswer = (path: string): CapturedResponse => ({ url: `${API}${path}`, response: null, text: null, failure: 'Network error.' });

const doc = (paths: number) => Object.fromEntries(Array.from({ length: paths }, (_, i) => [`/p${i}`, {}]));

const inputs = (over: Partial<ApiResourceInputs> = {}): ApiResourceInputs => ({
  apiUrl: API,
  loading: false,
  captured: { landingPage: answer(''), conformance: answer('/conformance', 200, 85), collections: answer('/collections', 200, 310) },
  conformsTo: ['a', 'b'],
  collectionCount: 66,
  openApi: { status: 'none', url: null, description: null, captured: null },
  validation: { isValid: true, errors: null },
  ...over,
});
const readyOpenApi = (paths = 473): ApiResourceInputs['openApi'] => ({
  status: 'ready',
  url: `${API}/api`,
  description: { url: `${API}/api`, doc: { paths: doc(paths) }, format: 'json', bytes: 1, version: '3', captured: answer('/api', 200, 980, 792_000) },
  captured: answer('/api', 200, 980, 792_000),
});
const pick = (over: Partial<ApiResourceInputs>, key: string) => apiResources(inputs(over)).find(resource => resource.key === key)!;

describe('resourcePath', () => {
  it('says where it is under the API, without the query', () => {
    expect(resourcePath(`${API}/collections?f=json`, API)).toBe('/collections');
    expect(resourcePath(`${API}?f=json`, API)).toBe('/');
    expect(resourcePath(`${API}/`, API)).toBe('/');
  });

  it('copes with an API given with a slash, or at the root', () => {
    expect(resourcePath(`${API}/api`, `${API}/`)).toBe('/api');
    expect(resourcePath('https://a.example/api', 'https://a.example')).toBe('/api');
    expect(resourcePath('https://a.example/', 'https://a.example')).toBe('/');
  });

  it('gives the whole path for one elsewhere on the same host', () => {
    expect(resourcePath('https://a.example/docs/openapi.json', API)).toBe('/docs/openapi.json');
  });

  it('does not take a neighbour for something under the API', () => {
    expect(resourcePath('https://a.example/edr2/api', API)).toBe('/edr2/api');
  });

  it('names the host for one elsewhere', () => {
    expect(resourcePath('https://b.example/api', API)).toBe('b.example/api');
  });

  it('passes on what it cannot read', () => {
    expect(resourcePath('not a url', API)).toBe('not a url');
  });
});

describe('documentOf', () => {
  const documentOfOne = (finding: ValidationError) => documentOf(causesOf([finding])[0]);

  it('finds the document a section names, in whatever case it is written', () => {
    for (const section of ['Landing Page', 'landing page', 'LANDING PAGE', 'unknown endpoint']) expect(documentOfOne({ message: 'x', section })).toBe('landingPage');
    for (const section of ['Conformance', 'conformance']) expect(documentOfOne({ message: 'x', section })).toBe('conformance');
    for (const section of ['Collections', 'collections']) expect(documentOfOne({ message: 'x', section })).toBe('collections');
    for (const section of ['OpenAPI', 'openapi']) expect(documentOfOne({ message: 'x', section })).toBe('openApi');
    for (const section of ['Locations', 'locations']) expect(documentOfOne({ message: 'x', section })).toBe('locations');
  });

  it('counts a collection’s entry on the list, and a link the landing page lacks on the landing page, where its fix goes', () => {
    expect(documentOfOne({ message: 'x', section: 'Collections', path: '/collections/0/extent', collectionId: 'a' })).toBe('collections');
    expect(documentOfOne({ message: 'no data link', section: 'data link', check: 'landing.data-link' })).toBe('landingPage');
    expect(documentOfOne({ message: 'collections unreachable', section: 'collections endpoint' })).toBe('collections');
    expect(documentOfOne({ message: 'x' })).toBe('collections');
  });

  it('counts a collection’s own document and a response on none of the API’s', () => {
    expect(documentOfOne({ message: 'x', source: 'fields', check: 'fields.id' })).toBeNull();
    expect(documentOfOne({ message: 'x', section: 'query result' })).toBeNull();
  });
});

describe('documentChecks', () => {
  it('counts one document’s causes, and says it wasn’t checked where only the app’s own was said of it', () => {
    const causes = causesOf([
      { message: 'a', section: 'Landing Page' },
      { message: 'b', section: 'Landing Page', severity: 'info' },
      appFault('The conformance declaration couldn\u2019t be checked: boom', { section: 'conformance', check: 'app.not-checked' }),
    ]);
    expect(documentChecks(causes, 'landingPage')).toMatchObject({ counts: { problems: 1, errors: 1, notes: 1 }, checked: true });
    expect(documentChecks(causes, 'conformance')).toMatchObject({ counts: { problems: 0, errors: 0, notes: 0 }, checked: false });
    expect(documentChecks(causes, 'openApi')).toMatchObject({ causes: [], checked: true });
  });

  it('leaves each of the load’s documents unchecked where no schema could be loaded for it, and not the API definition', () => {
    const causes = causesOf([appFault('No schemas loaded. Validation skipped.', { check: 'app.no-schema' })]);
    for (const document of ['landingPage', 'conformance', 'collections'] as const) expect(documentChecks(causes, document).checked, document).toBe(false);
    expect(documentChecks(causes, 'openApi').checked).toBe(true);
    // A locations schema the app couldn't load is the locations' alone
    const locations = causesOf([appFault('Failed to load schema: X', { check: 'app.no-schema', section: 'Locations' })]);
    expect(documentChecks(locations, 'locations').checked).toBe(false);
    expect(documentChecks(locations, 'landingPage').checked).toBe(true);
  });
});

describe('apiResources', () => {
  it('lists the four, in the order they are in the sketch', () => {
    expect(apiResources(inputs()).map(resource => resource.name)).toEqual(['Landing page', 'Conformance', 'API definition', 'Collections']);
  });

  describe('the figures', () => {
    it('gives a landing page its time and size', () => {
      expect(pick({}, 'landingPage')).toMatchObject({ path: '/', status: 200, facts: ['76 ms', '1.1 KB'], note: null });
    });

    it('gives conformance its time and classes', () => {
      expect(pick({}, 'conformance')).toMatchObject({ path: '/conformance', status: 200, facts: ['85 ms', '2 classes'] });
      expect(pick({ conformsTo: ['a'] }, 'conformance').facts).toEqual(['85 ms', '1 class']);
    });

    it('gives the list its time and count', () => {
      expect(pick({}, 'collections')).toMatchObject({ path: '/collections', status: 200, facts: ['310 ms', '66'] });
    });

    it('gives OpenAPI its time, size and paths', () => {
      const openApi = pick({ openApi: readyOpenApi(), validation: { isValid: true, errors: null, openApiValidation: { isValid: true, errors: null } } }, 'openApi');
      expect(openApi).toMatchObject({ path: '/api', status: 200, facts: [formatDuration(980), formatBytes(792_000), '473 paths'], note: null });
      expect(pick({ openApi: readyOpenApi(1), validation: { isValid: true, errors: null, openApiValidation: { isValid: true, errors: null } } }, 'openApi').facts[2]).toBe('1 path');
    });

    it('counts no paths in a document without any', () => {
      const openApi = { ...readyOpenApi(), description: { ...readyOpenApi().description!, doc: {} } };
      expect(pick({ openApi, collectionCount: 0 }, 'openApi').facts).toContain('0 paths');
    });
  });

  describe('while loading', () => {
    it('says so, with nothing to open', () => {
      for (const resource of apiResources(inputs({ loading: true, captured: {}, conformsTo: null, collectionCount: 0 }))) {
        expect(resource.note).toBe('loading');
        expect(resource.captured).toBeNull();
        expect(resource.status).toBeNull();
        expect(resource.issues).toBeNull();
      }
    });

    it('says OpenAPI is loading until it has come', () => {
      expect(pick({ openApi: { status: 'loading', url: `${API}/api`, description: null, captured: null } }, 'openApi')).toMatchObject({ note: 'loading', path: '/api', captured: null });
    });
  });

  describe('checking OpenAPI', () => {
    it('says it is checking until it has reported', () => {
      expect(pick({ openApi: readyOpenApi() }, 'openApi')).toMatchObject({ note: 'checking', issues: null });
    });

    it('ends when it has reported', () => {
      const done = pick({ openApi: readyOpenApi(), validation: { isValid: true, errors: null, openApiValidation: { isValid: true, errors: null } } }, 'openApi');
      expect(done.note).toBeNull();
      expect(done.issues).toEqual({ problems: 0, errors: 0, notes: 0 });
    });

    it('ends with no collections, for which the check never comes', () => {
      expect(pick({ openApi: readyOpenApi(), collectionCount: 0 }, 'openApi').note).toBeNull();
    });
  });

  describe('what can go wrong', () => {
    it('shows an error status, with no figures from a body that is not what it should be', () => {
      expect(pick({ captured: { landingPage: answer(''), conformance: answer('/conformance', 500), collections: answer('/collections') } }, 'conformance')).toMatchObject({ status: 500, facts: ['76 ms'] });
      expect(pick({ captured: { landingPage: answer(''), collections: answer('/collections', 404, 40) } }, 'collections').facts).toEqual(['40 ms']);
    });

    it('says when no response came, and it can still be opened', () => {
      const resource = pick({ captured: { landingPage: noAnswer('') } }, 'landingPage');
      expect(resource).toMatchObject({ status: null, facts: [], note: 'no response' });
      expect(resource.captured?.failure).toBe('Network error.');
    });

    it('says what was not asked for was not checked, with nothing to open', () => {
      const resource = pick({ captured: { landingPage: answer('', 404) } }, 'collections');
      expect(resource).toMatchObject({ note: 'not checked', captured: null, path: null, issues: { problems: 0, errors: 0 } });
    });

    it('says an API links no OpenAPI document', () => {
      expect(pick({}, 'openApi')).toMatchObject({ note: 'not linked', captured: null, path: null });
    });

    it('does not say so when there was no landing page to tell, only that it was not checked', () => {
      expect(pick({ captured: { landingPage: answer('', 404) } }, 'openApi').note).toBe('not checked');
      expect(pick({ captured: { landingPage: noAnswer('') } }, 'openApi').note).toBe('not checked');
    });

    it('says a 200 was not a document, and it can be opened', () => {
      const resource = pick({ openApi: { status: 'error', url: `${API}/docs`, description: null, captured: answer('/docs') } }, 'openApi');
      expect(resource).toMatchObject({ status: 200, note: 'not a document' });
      expect(resource.captured).not.toBeNull();
    });

    it('shows an OpenAPI error status', () => {
      const resource = pick({ openApi: { status: 'error', url: `${API}/api`, description: null, captured: answer('/api', 404, 30) } }, 'openApi');
      expect(resource).toMatchObject({ status: 404, note: null, facts: ['30 ms', '1.1 KB'] });
    });

    it('says when no response came for OpenAPI', () => {
      expect(pick({ openApi: { status: 'error', url: `${API}/api`, description: null, captured: noAnswer('/api') } }, 'openApi')).toMatchObject({ status: null, note: 'no response' });
    });
  });

  describe('findings', () => {
    const errors = [
      { message: 'a', section: 'Landing Page' },
      { message: 'b', section: 'Landing Page', severity: 'info' as const },
      { message: 'c', section: 'Conformance' },
      { message: 'd', section: 'conformance', severity: 'warning' as const },
      { message: 'e', section: 'Collections' },
      { message: 'f', section: 'data link' },
      { message: 'g', section: 'collections endpoint' },
      { message: 'h' },
      { message: 'i', section: 'OpenAPI' },
      { message: 'j', section: 'Locations' },
      { message: 'k', section: 'landing page' },
      { message: 'l', section: 'unknown endpoint' },
    ];
    const validation = { isValid: false, errors, openApiValidation: { isValid: false, errors: null } };

    it('go to the resource they are about', () => {
      const of = (key: string) => pick({ validation, openApi: readyOpenApi() }, key).findings.map(finding => finding.message);
      expect(of('landingPage')).toEqual(['a', 'b', 'k', 'l']);
      expect(of('conformance')).toEqual(['c', 'd']);
      expect(of('collections')).toEqual(['e', 'f', 'g', 'h']);
      expect(of('openApi')).toEqual(['i']);
    });

    it('count problems and not notes, and which of them are errors', () => {
      expect(pick({ validation, openApi: readyOpenApi() }, 'landingPage').issues).toEqual({ problems: 3, errors: 3, notes: 1 });
      expect(pick({ validation, openApi: readyOpenApi() }, 'conformance').issues).toEqual({ problems: 2, errors: 1, notes: 0 });
    });

    it('count a cause once, however many findings it has', () => {
      const twice = { isValid: false, errors: [{ message: 'a', section: 'Landing Page' }, { message: 'a', section: 'Landing Page' }] };
      expect(pick({ validation: twice }, 'landingPage').issues).toEqual({ problems: 1, errors: 1, notes: 0 });
      // Its Checks still list each finding
      expect(pick({ validation: twice }, 'landingPage').findings).toHaveLength(2);
    });

    it('add up to what the validation badge says, apart from a collection locations', () => {
      const resources = apiResources(inputs({ validation, openApi: readyOpenApi() }));
      const total = resources.reduce((sum, resource) => sum + (resource.issues?.problems ?? 0), 0);
      expect(total).toBe(tally(validation.errors).problems - 1);
    });

    // A failed request or a missing link is a finding about a resource that has no response, or none at all. One whose
    // own request failed wasn't checked, whatever was found
    it('count also where no response came or nothing was asked for, as the badge does, and say what was not checked', () => {
      const failed = { isValid: false, errors: [
        { message: 'conformance blocked by CORS', section: 'conformance', type: 'cors' as const, severity: 'warning' as const, check: 'reach.cors' as const },
        { message: 'collections unreachable', section: 'collections endpoint', type: 'network' as const, severity: 'warning' as const, check: 'reach.unreachable' as const },
      ] };
      const captured = { landingPage: answer(''), conformance: noAnswer('/conformance'), collections: noAnswer('/collections') };
      expect(pick({ validation: failed, captured }, 'conformance')).toMatchObject({ note: 'not checked', issues: { problems: 1, errors: 0 } });
      expect(pick({ validation: failed, captured }, 'collections')).toMatchObject({ note: 'not checked', issues: { problems: 1, errors: 0 } });
      expect(pick({ validation: failed, captured }, 'landingPage')).toMatchObject({ note: null, issues: { problems: 0, errors: 0 } });
      // A link the landing page lacks is the landing page's, and the document it would lead to wasn't asked for
      const missing = { isValid: false, errors: [{ message: 'Conformance link missing', section: 'conformance' }] };
      expect(pick({ validation: missing, captured: { landingPage: answer(''), collections: answer('/collections') } }, 'conformance'))
        .toMatchObject({ note: 'not checked', captured: null, issues: { problems: 1, errors: 1 } });
    });

    // DMI's forecast EDR: its API definition answers, but sends no CORS headers, so the browser may not read it
    it('count an API definition the browser may not read, and say it was not checked', () => {
      const blocked = unavailable(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }));
      const validation = { isValid: false, errors: [blocked], openApiValidation: { isValid: false, errors: [blocked], schemaResults: [] } };
      const openApi = { status: 'error' as const, url: `${API}/api`, description: null, captured: noAnswer('/api') };
      expect(pick({ validation, openApi }, 'openApi')).toMatchObject({ status: null, note: 'not checked', issues: { problems: 1, errors: 0, notes: 0 } });
      // As is one that answered with a web page, and one whose request failed but only for want of credentials, uncounted
      const page = unavailable(new WebPageError(`${API}/docs is a web page, not an OpenAPI document`));
      expect(pick({ validation: { isValid: false, errors: [page] }, openApi: { ...openApi, captured: answer('/docs') } }, 'openApi'))
        .toMatchObject({ status: 200, note: 'not checked', issues: { problems: 1, errors: 0 } });
      const auth = unavailable(Object.assign(new Error('Request failed with status code 401'), { isAxiosError: true, response: { status: 401 } }));
      expect(pick({ validation: { isValid: true, errors: [auth] }, openApi: { ...openApi, captured: answer('/api', 401) } }, 'openApi'))
        .toMatchObject({ status: 401, note: 'not checked', issues: null });
    });

    // A check that threw, or a schema the app couldn't load, is the app's own fault: as the popover has it
    it('say a resource whose check couldn\u2019t run is not checked, rather than counting nothing', () => {
      const fault = (section: string) => ({ message: 'x couldn\u2019t be checked: boom', section, severity: 'info' as const, source: 'app' as const });
      const validation = { isValid: true, errors: [fault('collections'), fault('landing page'), fault('OpenAPI')] };
      const done = { ...readyOpenApi(), status: 'ready' as const };
      const all = { validation: { ...validation, openApiValidation: { isValid: true, errors: null } }, openApi: done };
      for (const key of ['collections', 'landingPage', 'openApi']) expect(pick(all, key), key).toMatchObject({ note: 'not checked', issues: null });
      expect(pick(all, 'conformance')).toMatchObject({ note: null, issues: { problems: 0, errors: 0 } });
      // Something found against the server beside it is counted, and the resource isn't called unchecked
      const both = { isValid: false, errors: [fault('collections'), { message: 'bad', section: 'collections', severity: 'error' as const }] };
      expect(pick({ validation: both }, 'collections')).toMatchObject({ note: null, issues: { problems: 1, errors: 1 } });
      // A note of the server's own isn't the app's
      const note = { isValid: true, errors: [{ message: 'fyi', section: 'collections', severity: 'info' as const }] };
      expect(pick({ validation: note }, 'collections')).toMatchObject({ note: null, issues: { problems: 0, errors: 0 } });
      // While loading, it says that
      expect(pick({ validation, loading: true }, 'collections')).toMatchObject({ note: 'loading', issues: null });
      // Where no response came as well, it says what that leaves it: not checked
      expect(pick({ validation, captured: { landingPage: answer(''), conformance: answer('/conformance'), collections: noAnswer('/collections') } }, 'collections').note).toBe('not checked');
    });

    it('count a link the landing page lacks on the landing page, and give it to its Checks', () => {
      const missing = { isValid: false, errors: [{ message: 'No data link', section: 'data link', check: 'landing.data-link' as const }] };
      expect(pick({ validation: missing }, 'landingPage')).toMatchObject({ issues: { problems: 1, errors: 1 }, findings: [{ message: 'No data link' }] });
      expect(pick({ validation: missing }, 'collections')).toMatchObject({ issues: { problems: 0 }, findings: [] });
    });

    it('count FMI’s list as 2 errors and 3 issues, its entries’ field checks’ among them, and its API definition as 2 issues', () => {
      const fmi = apiResources(inputs({ validation: harvestedResult('fmi'), openApi: readyOpenApi() }));
      const issues = Object.fromEntries(fmi.map(resource => [resource.key, resource.issues]));
      expect(issues).toEqual({
        landingPage: { problems: 0, errors: 0, notes: 0 },
        conformance: { problems: 0, errors: 0, notes: 0 },
        openApi: { problems: 2, errors: 0, notes: 0 },
        collections: { problems: 5, errors: 2, notes: 5 },
      });
      // Its Checks list every finding of the list's causes: the schemas' 1,920 and the field checks' 40
      expect(fmi.find(resource => resource.key === 'collections')!.findings).toHaveLength(1960);
    });

    it.each(Object.keys(HARVESTS) as HarvestName[])('add up to the badge on %s', name => {
      const validation = harvestedResult(name);
      const resources = apiResources(inputs({ validation, openApi: readyOpenApi() }));
      const sum = (key: 'problems' | 'errors') => resources.reduce((total, resource) => total + (resource.issues?.[key] ?? 0), 0);
      expect([sum('problems'), sum('errors')]).toEqual([tally(validation.errors).problems, tally(validation.errors).errors]);
    });

    it('come with the schema that found them', () => {
      const named = { isValid: true, errors: null, landingPageValidation: { isValid: true, errors: null, schemaResults: [{ schema: 'One', isValid: true }, { schema: 'Two', isValid: true }] } };
      expect(pick({ validation: named }, 'landingPage').schemaName).toBe('One, Two');
      expect(pick({ validation: named }, 'conformance').schemaName).toBeNull();
    });
  });
});
