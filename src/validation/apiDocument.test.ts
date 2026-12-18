import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import SchemaValidator from '../SchemaValidator';
import { COMMON1, EDR11, EDR12 } from '../standards';
import { apiDocumentOf, validateApiDocument } from './apiDocument';
import { appFault, isProblem } from './severity';
// Vedur's (IMO's) EDR 1.1 API, https://api.vedur.is/weather/rodeo, fetched 2026-12-18 with a generic User-Agent:
// /collections/10min, its parameter_names cut to two and its custom extents' values to three
import vedur from './__fixtures__/vedur-collection-10min.json';

const API = 'https://api.vedur.is/weather/rodeo';
const VEDUR = [
  'http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core',
  'http://www.opengis.net/spec/ogcapi-common-1/1.0/conf/core',
  'http://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections',
];

describe('apiDocumentOf', () => {
  it('knows the API’s own documents by their path under it', () => {
    expect(apiDocumentOf(API, API)).toEqual({ kind: 'landingPage' });
    expect(apiDocumentOf(`${API}/`, API)).toEqual({ kind: 'landingPage' });
    expect(apiDocumentOf(`${API}?f=json`, `${API}/`)).toEqual({ kind: 'landingPage' });
    expect(apiDocumentOf(`${API}/conformance`, API)).toEqual({ kind: 'conformance' });
    expect(apiDocumentOf(`${API}/collections?f=json`, API)).toEqual({ kind: 'collections' });
    expect(apiDocumentOf(`${API}/collections/10min`, API)).toEqual({ kind: 'collection', id: '10min' });
    expect(apiDocumentOf(`${API}/collections/10min/?f=json`, API)).toEqual({ kind: 'collection', id: '10min' });
  });

  it('reads a collection’s id as it is, encoded or not', () => {
    expect(apiDocumentOf(`${API}/collections/a%20b`, API)).toEqual({ kind: 'collection', id: 'a b' });
    expect(apiDocumentOf(`${API}/collections/50%`, API)).toEqual({ kind: 'collection', id: '50%' });
  });

  it('knows nothing else of the API, as a collection’s items or queries', () => {
    for (const path of ['/collections/10min/items', '/collections/10min/position?coords=POINT(1 2)', '/collections/10min/instances', '/api', '/conformance/x']) {
      expect(apiDocumentOf(`${API}${path}`, API), path).toBeNull();
    }
  });

  it('knows nothing of another API, nor with none loaded', () => {
    expect(apiDocumentOf('https://meteocore.app.meteo.fi/edr/collections/obs', API)).toBeNull();
    // An API beside it on the same host, whose path only begins as this one's does
    expect(apiDocumentOf('https://api.vedur.is/weather/rodeo2/collections/obs', API)).toBeNull();
    expect(apiDocumentOf(`${API}/collections/10min`, null)).toBeNull();
  });
});

describe('validateApiDocument', () => {
  const fromPublic = async (url: string) => new Response(readFileSync(join('public', url), 'utf8'));
  const validator = SchemaValidator.getInstance();
  beforeAll(() => {
    for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  });
  beforeEach(() => vi.stubGlobal('fetch', fromPublic));
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('checks a collection’s own document against the schemas its entry in the list is held to, under the rule for it', async () => {
    await validator.loadSchemaBasedOnConformance(VEDUR);
    const result = await validateApiDocument({ kind: 'collection', id: '10min' }, JSON.stringify(vedur));
    expect(result).toMatchObject({ matched: true, valid: true, schemaName: 'OGC API EDR Part 1 v1.1, OGC API Common Part 2: Collections (v1.0)', schemaRule: EDR11.collectionSuccessB });
    // Its repeating interval, as EDR 1.1's schema has it: a note, at its place in this document, not the list's
    expect(result.errors?.map(error => [error.path, error.severity])).toEqual([['/extent/temporal/values/0', 'info']]);
  });

  it('finds what’s wrong in it, at its place in the document', async () => {
    await validator.loadSchemaBasedOnConformance(VEDUR);
    const { crs: _crs, ...withoutCrs } = vedur;
    const result = await validateApiDocument({ kind: 'collection', id: '10min' }, JSON.stringify(withoutCrs));
    expect(result).toMatchObject({ matched: true, valid: false, schemaRule: EDR11.collectionSuccessB });
    expect(result.errors?.filter(isProblem).map(error => [error.schema, error.path, error.message, error.severity ?? 'error'])).toEqual([
      ['OGC API EDR Part 1 v1.1', 'root', ": must have required property 'crs'", 'error'],
    ]);
  });

  it('cites the rule of the version the API declares', async () => {
    await validator.loadSchemaBasedOnConformance(['http://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core']);
    const result = await validateApiDocument({ kind: 'collection', id: '10min' }, JSON.stringify(vedur));
    expect(result).toMatchObject({ matched: true, schemaName: 'OGC API EDR Part 1 v1.2', schemaRule: EDR12.collectionSuccessB });
  });

  it('checks the landing page and conformance as the load does, under each schema’s rule', async () => {
    await validator.loadSchemaBasedOnConformance(VEDUR);
    const landing = await validateApiDocument({ kind: 'landingPage' }, JSON.stringify({ links: [{ href: API, rel: 'self' }] }));
    expect(landing).toMatchObject({ matched: true, valid: true, schemaRule: [EDR11.rootSuccessB, COMMON1.rootSuccessB] });
    const conformance = await validateApiDocument({ kind: 'conformance' }, JSON.stringify({ conformsTo: 'not a list' }));
    expect(conformance).toMatchObject({ matched: true, valid: false });
    expect(conformance.errors!.length).toBeGreaterThan(0);
  });

  it('passes on the app’s notice where it couldn’t check the document against any schema', async () => {
    const notice = appFault('OGC API EDR Part 1 v1.1 could not be checked: unknown error', { schema: 'OGC API EDR Part 1 v1.1' });
    const check = vi.spyOn(validator, 'validateCollection').mockResolvedValueOnce({ valid: true, errors: [notice] });
    try {
      expect(await validateApiDocument({ kind: 'collection', id: '10min' }, JSON.stringify(vedur))).toEqual({ matched: true, valid: true, errors: [notice] });
    } finally {
      check.mockRestore();
    }
  });

  it('has nothing to check in a body that isn’t JSON', async () => {
    await validator.loadSchemaBasedOnConformance(VEDUR);
    expect(await validateApiDocument({ kind: 'collection', id: '10min' }, '<html></html>')).toEqual({ matched: false });
  });
});
