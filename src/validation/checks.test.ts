import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import axios from 'axios';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import SchemaValidator from '../SchemaValidator';
import { getCollections } from '../api/client';
import { collectionFieldFindings } from '../collectionFieldChecks';
import type { Collection, ValidationError } from '../types/api';
import { CHECK_IDS, FIELD_CHECKS, jsonTypeOf, schemaCheck } from './checks';
import { agreementFindings } from './collectionAgreement';
import { conformanceClassFindings } from './conformanceClasses';
import { validateLocationsResponse } from './locationsValidator';
import { lintOpenApiForEdr } from './openapi/lintEdr';
import { NotADocumentError, parseServiceDescription, unavailable, WebPageError } from './openapi/loadServiceDescription';
import { buildOperationIndex } from './openapi/operationIndex';
import { uncheckedDefinition, validateOpenApiStructure, type OasVersion } from './openapi/validateStructure';
import { fixtureCollections, fixtureText, SERVERS, type ServerName } from './openapi/__fixtures__/servers';
import { appFault, notChecked } from './severity';
import meteocore from '../query/__fixtures__/meteocore-fmi-obs.json';
import meteogate from '../api/__fixtures__/meteogate-climate.json';
import meteogateLocations from './__fixtures__/meteogate-nl-daily-locations.json';
import polytope from './__fixtures__/polytope-edr-maps.json';
import vedur from './__fixtures__/vedur-collection-10min.json';
import vedurListing from './__fixtures__/vedur-collections-10min.json';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const copy = <T,>(value: T): T => structuredClone(value);
const OGC = 'http://www.opengis.net/spec';
const EDR_1_1 = [`${OGC}/ogcapi-edr-1/1.1/conf/core`];
const EDR_1_2 = [`${OGC}/ogcapi-edr-1/1.2/conf/core`];

// Each finding's check, and its member after it where it has one, once every check is held to the table
const checks = (findings: readonly ValidationError[] | null | undefined) => (findings ?? []).map(finding => {
  expect(CHECK_IDS.has(finding.check!), `${finding.check} for "${finding.message}"`).toBe(true);
  return finding.member === undefined ? finding.check : `${finding.check} ${finding.member}`;
});
// The check of the one finding whose message starts so
const checkOf = (findings: readonly ValidationError[] | null | undefined, start: string) => {
  const found = (findings ?? []).filter(finding => finding.message.startsWith(start));
  expect(found, start).toHaveLength(1);
  return checks(found)[0];
};

beforeAll(() => {
  // The schemas come from the app's public directory
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(join('public', url), 'utf8')));
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the table of checks', () => {
  it('has each id in a family, as <family>.<what>', () => {
    const families = new Set([...CHECK_IDS].map(id => id.split('.')[0]));
    expect([...families].sort()).toEqual(['app', 'asked', 'collections', 'conformance', 'coverage', 'fields', 'landing', 'listing', 'locations', 'map', 'openapi', 'reach', 'response', 'schema']);
    for (const id of CHECK_IDS) expect(id).toMatch(/^[a-z]+\.[A-Za-z_-]+$/);
    expect([...CHECK_IDS]).toEqual(expect.arrayContaining(['schema.type', 'schema.required', 'openapi.edr-required-optional', 'fields.map-tilesets', 'app.not-checked']));
  });
});

describe('schemaCheck', () => {
  it('names the member each keyword names: the property missing or extra, and the format', () => {
    expect(schemaCheck('required', { missingProperty: 'default_output_format' }, {})).toEqual({ check: 'schema.required', member: 'default_output_format' });
    expect(schemaCheck('dependentRequired', { property: 'a', missingProperty: 'b' }, {})).toEqual({ check: 'schema.dependentRequired', member: 'b' });
    expect(schemaCheck('dependencies', { property: 'a', missingProperty: 'c' }, {})).toEqual({ check: 'schema.dependencies', member: 'c' });
    expect(schemaCheck('additionalProperties', { additionalProperty: 'contentMediaType' }, {})).toEqual({ check: 'schema.additionalProperties', member: 'contentMediaType' });
    expect(schemaCheck('unevaluatedProperties', { unevaluatedProperty: 'extra' }, {})).toEqual({ check: 'schema.unevaluatedProperties', member: 'extra' });
    expect(schemaCheck('format', { format: 'date-time' }, '1840-03-01')).toEqual({ check: 'schema.format', member: 'date-time' });
  });

  it('names the JSON type found for type, as a number where a string belongs isn’t an object there', () => {
    expect(schemaCheck('type', { type: 'string,null' }, 180)).toEqual({ check: 'schema.type', member: 'number' });
    expect(schemaCheck('type', { type: 'string' }, { en: 'a', fr: 'b' })).toEqual({ check: 'schema.type', member: 'object' });
    expect([1.5, 'x', true, null, [1], {}].map(jsonTypeOf)).toEqual(['number', 'string', 'boolean', 'null', 'array', 'object']);
    // Where the value isn't known, none
    expect(schemaCheck('type', { type: 'string' }, undefined)).toEqual({ check: 'schema.type' });
  });

  it('names no member for the others, nor where the keyword’s parameter isn’t a name', () => {
    expect(schemaCheck('enum', { allowedValues: ['a', 'b'] }, 'c')).toEqual({ check: 'schema.enum' });
    expect(schemaCheck('pattern', { pattern: '^a' }, 'b')).toEqual({ check: 'schema.pattern' });
    expect(schemaCheck('required', {}, {})).toEqual({ check: 'schema.required' });
    expect(schemaCheck('required', undefined, {})).toEqual({ check: 'schema.required' });
    expect(schemaCheck('format', { format: 5 }, 'x')).toEqual({ check: 'schema.format' });
  });

  it('gives a keyword it doesn’t list as schema.other, and AJV’s own words for the rest', () => {
    expect(schemaCheck('truncated', {}, undefined)).toEqual({ check: 'schema.other' });
    expect(schemaCheck('constructor', {}, undefined)).toEqual({ check: 'schema.other' });
    expect(schemaCheck('false schema', {}, 1)).toEqual({ check: 'schema.false-schema' });
  });
});

describe('the load’s schema checks', () => {
  const validator = SchemaValidator.getInstance();
  // FMI's custom dimension: values and interval in numbers, where EDR 1.2's schema has strings or null
  const fmiLike = () => {
    const collection = copy(meteocore) as Json;
    collection.extent.custom = [{ id: 'forecast_length', interval: [[180, 360]], values: [180, 360], reference: 'minutes' }];
    delete collection.data_queries.position.link.variables.default_output_format;
    return collection;
  };
  const VALUES = '/collections/0/extent/custom/0/values/0';
  const VARIABLES = '/collections/0/data_queries/position/link/variables';

  it('says FMI’s numbers in a custom extent’s values are a type found, a number, and a missing default_output_format the property', async () => {
    await validator.loadSchemaBasedOnConformance(EDR_1_2);
    const { errors } = await validator.validateCollections({ links: [], collections: [fmiLike()] });
    expect(checks(errors?.filter(error => error.path === VALUES))).toEqual(['schema.type number']);
    expect(checkOf(errors, `${VARIABLES}: no default_output_format`)).toBe('schema.required default_output_format');
    // As rated by the text, a SHOULD: the check is still the schema's
    expect(errors?.find(error => error.member === 'default_output_format')?.severity).toBe('warning');
    // The collection's own document, the same
    const own = await validator.validateCollection(fmiLike());
    expect(checks(own.errors?.filter(error => error.path === '/extent/custom/0/values/0'))).toEqual(['schema.type number']);
  });

  it('says GeoMet’s href in two languages is an object, on the landing page, and a conformsTo that isn’t a list a string', async () => {
    await validator.loadSchemaBasedOnConformance(EDR_1_2);
    const landing = await validator.validateLandingPage({ title: 'x', links: [{ href: { en: 'https://a.example', fr: 'https://a.example/fr' }, rel: 'self' }] });
    expect(checks(landing.errors?.filter(error => error.path === '/links/0/href'))).toEqual(['schema.type object']);
    const conformance = await validator.validateConformance({ conformsTo: 'x' });
    expect(checks(conformance.errors)).toEqual(['schema.type string']);
  });

  it('keeps the format as the member of EDR 1.1’s date-time, noted for a repeating interval', async () => {
    await validator.loadSchemaBasedOnConformance(EDR_1_1);
    const collection = copy(meteocore) as Json;
    collection.extent.temporal.values = ['R5/2020-01-01T00:00:00Z/PT1H'];
    const { errors } = await validator.validateCollections({ links: [], collections: [collection] });
    const found = errors?.filter(error => error.path === '/collections/0/extent/temporal/values/0');
    expect(checks(found)).toEqual(['schema.format date-time']);
    expect(found?.[0].severity).toBe('info');
  });

  it('says what the app couldn’t check as its own', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    try {
      await validator.loadSchemaBasedOnConformance(EDR_1_2);
      expect(checks((await validator.validateLandingPage({})).errors)).toEqual(['app.no-schema']);
    } finally {
      vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(join('public', url), 'utf8')));
    }
    await validator.loadSchemaBasedOnConformance(EDR_1_2);
    const set = (validator as unknown as { validators: Map<string, Record<string, unknown>> }).validators.get('edr-p1-v1.2')!;
    const kept = { ...set };
    for (const part of ['collections', 'landingPage', 'conformance', 'collection']) set[part] = () => { throw new Error('boom'); };
    try {
      for (const result of [await validator.validateCollections({}), await validator.validateLandingPage({}), await validator.validateConformance({}), await validator.validateCollection({})]) {
        expect(checks(result.errors)).toEqual(['app.not-checked']);
      }
    } finally {
      Object.assign(set, kept);
    }
  });
});

describe('the load’s own checks', () => {
  const MG = 'https://api.meteogate.eu/eu-eumetnet-climate-observations/v1';
  type Responses = Record<string, unknown>;
  const serve = (responses: Responses) => vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
    if (!(url in responses)) throw Object.assign(new Error(`Request failed with status code 404: ${url}`), { response: { headers: {}, statusText: 'Not Found', status: 404 } });
    return { data: responses[url], status: 200, headers: {}, request: { responseURL: url } };
  });
  const COLLECTIONS = meteogate[`${MG}/collections?f=json`];
  const byTitle = async (responses: Responses) => {
    serve(responses);
    const { validation } = await getCollections(MG);
    return Object.fromEntries((validation.errors ?? []).filter(error => error.title).map(error => [error.title, checks([error])[0]]));
  };
  afterEach(() => vi.mocked(axios.get).mockRestore?.());

  it('gives every finding of Meteogate’s load a check from the table: its conformance linked as data, and the landing page not at {root}/', async () => {
    serve(meteogate as Responses);
    const { validation } = await getCollections(MG);
    expect(validation.errors?.length).toBeGreaterThan(0);
    checks(validation.errors);
    const titled = Object.fromEntries((validation.errors ?? []).filter(error => error.title).map(error => [error.title, error.check]));
    expect(titled).toMatchObject({ 'Conformance linked as data': 'landing.conformance-rel', 'Landing page not at {root}/': 'landing.root' });
  });

  it('says what each of the landing page’s links lacked', async () => {
    const conformance = `${MG}/conformance`;
    expect(await byTitle({ [`${MG}/?f=json`]: { links: [{ rel: 'data', href: `${MG}/collections` }, { rel: 'data', href: `${MG}/collections/` }, { rel: 'conformance', href: conformance }] }, [`${MG}/collections?f=json`]: COLLECTIONS }))
      .toMatchObject({ 'Multiple data links': 'landing.data-link-count', 'Conformance not found': 'reach.not-found' });
    expect(await byTitle({ [`${MG}/?f=json`]: { links: [] }, [`${MG}/collections?f=json`]: COLLECTIONS }))
      .toMatchObject({ 'Collections link missing': 'landing.data-link', 'Conformance link missing': 'landing.conformance-link' });
    expect(checkOf((serve({ [`${MG}/?f=json`]: {}, [`${MG}/collections?f=json`]: COLLECTIONS }), (await getCollections(MG)).validation.errors), 'Landing page has no links array'))
      .toBe('landing.data-link');
    expect(await byTitle({ [`${MG}/?f=json`]: { links: [{ rel: 'data', href: `${MG}/other` }] }, [`${MG}/other?f=json`]: { hello: 'world' } }))
      .toMatchObject({ 'No collections list': 'collections.list' });
  });

  it('says the collections’ hrefs added their path after the collections request’s query', async () => {
    const collection = { id: 'c', links: [], data_queries: { position: { link: { href: `${MG}/collections?f=json/c/position`, rel: 'data' } } } };
    expect(await byTitle({ [`${MG}/?f=json`]: { links: [{ rel: 'data', href: `${MG}/collections` }] }, [`${MG}/collections?f=json`]: { links: [], collections: [collection] } }))
      .toMatchObject({ 'Hrefs appended to the request URL': 'collections.hrefs' });
  });

  it('says which way a request got no good answer, the conformance’s and the load’s', async () => {
    const LANDING = `${MG}/?f=json`;
    const failing = (failingUrl: string, error: Error) => vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url === failingUrl) throw Object.assign(error, { config: { url } });
      if (url === LANDING) return { data: { links: [{ rel: 'data', href: `${MG}/collections` }, { rel: 'conformance', href: `${MG}/conformance` }] }, status: 200, headers: {}, request: { responseURL: url } };
      if (url === `${MG}/collections?f=json`) return { data: COLLECTIONS, status: 200, headers: {}, request: { responseURL: url } };
      throw new Error(`unexpected request: ${url}`);
    });
    const first = async (failingUrl: string, error: Error) => {
      failing(failingUrl, error);
      const { validation } = await getCollections(MG);
      // Its collection's fields aside, which have no keywords
      return checks(validation.errors?.filter(finding => finding.title && !finding.check?.startsWith('fields.'))).join(', ');
    };
    const CONFORMANCE = `${MG}/conformance?f=json`;
    expect(await first(CONFORMANCE, new Error('Blocked by CORS policy'))).toBe('reach.cors');
    expect(await first(CONFORMANCE, new Error('Network Error'))).toBe('reach.unreachable');
    expect(await first(CONFORMANCE, Object.assign(new Error('xhr failed'), { code: 'ERR_NETWORK' }))).toBe('reach.unreachable');
    expect(await first(CONFORMANCE, new Error('socket hang up'))).toBe('reach.failed');
    // The load itself
    const COLLECTIONS_URL = `${MG}/collections?f=json`;
    expect(await first(LANDING, new Error('Network Error'))).toBe('reach.unreachable');
    expect(await first(LANDING, Object.assign(new Error('xhr failed'), { code: 'ERR_NETWORK' }))).toBe('reach.unreachable');
    expect(await first(LANDING, new Error('Request failed with status code 401'))).toBe('reach.auth');
    expect(await first(LANDING, new Error('socket hang up'))).toBe('reach.failed');
    expect(await first(COLLECTIONS_URL, new Error('Blocked by CORS policy'))).toMatch(/^reach\.cors/);
    expect(await first(COLLECTIONS_URL, new Error('Request failed with status code 404'))).toMatch(/^reach\.not-found/);
    expect(await first(COLLECTIONS_URL, new Error('Request failed with status code 403'))).toMatch(/^reach\.auth/);
    expect(await first(COLLECTIONS_URL, new Error('Network Error'))).toMatch(/^reach\.unreachable/);
  });

  it('says what each conformance class it can’t read is', () => {
    const standards = [{ id: 'ogcapi-edr-1', versions: ['1.0', '1.1', '1.2'], checked: 'declared' as const }];
    expect(checks(conformanceClassFindings([
      `${OGC}/ogcapi-edr-1/1.0.1/conf/core`,
      `${OGC}/ogcapi-edr-1/1.2/req/core`,
      `${OGC}/ogcapi-edr-1/1.2/conformance/core`,
      `${OGC}/ogcapi-edr-1/1.3/conf/core`,
    ], standards))).toEqual(['conformance.class-version', 'conformance.class-kind', 'conformance.class-uri', 'app.class-version']);
  });
});

describe('the API definition', () => {
  const loadSchema = async (version: OasVersion) =>
    JSON.parse(readFileSync(new URL(`../../public/schemas/openapi/${version}/schema.json`, import.meta.url), 'utf8'));

  it('says what its schema found, with the member: a property missing, one extra, the type found', async () => {
    const doc = {
      openapi: '3.1.0',
      info: { title: 'x', termsOfService: { en: 'a' }, extra: true },
      paths: { '/a': { get: { parameters: [{ name: 'p' }], responses: {} } } },
    };
    const found = checks((await validateOpenApiStructure(doc, loadSchema)).errors);
    expect(found).toEqual(expect.arrayContaining(['schema.required version', 'schema.type object', 'schema.required in', 'schema.required schema | content']));
  });

  it('keeps the check of the first of a repeated finding, and says what it couldn’t check or cut short as its own', async () => {
    const parameter = (name: string) => ({ name, in: 'query', examples: { a: { value: 'x' } } });
    const repeated = { openapi: '3.1.0', info: { title: 'x', version: '1' }, paths: { '/a': { get: { parameters: [parameter('f'), parameter('bbox')], responses: { 200: { description: 'OK' } } } } } };
    expect(checks((await validateOpenApiStructure(repeated, loadSchema)).errors)).toEqual(['schema.required schema | content']);
    expect(checks((await validateOpenApiStructure({ swagger: '2.0' }, loadSchema)).errors)).toEqual(['openapi.version']);
    const paths = Object.fromEntries(Array.from({ length: 205 }, (_, i) => [`/p${i}`, { [`x${i}`]: {} }]));
    const capped = (await validateOpenApiStructure({ openapi: '3.1.0', info: { title: 'x', version: '1' }, paths }, loadSchema)).errors;
    expect(checks(capped.slice(200))).toEqual(['app.truncated']);
    expect(checks([uncheckedDefinition(new Error('boom'))])).toEqual(['app.not-checked']);
  });

  it('says why it couldn’t be loaded', () => {
    const answered = (status: number) => Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status } });
    expect(checks([404, 401, 403, 500].map(status => unavailable(answered(status))))).toEqual(['reach.not-found', 'reach.auth', 'reach.auth', 'reach.failed']);
    const noAnswer = Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' });
    expect(checks([unavailable(new WebPageError('a web page')), unavailable(new NotADocumentError('neither')), unavailable(noAnswer), unavailable(new Error('boom'))]))
      .toEqual(['openapi.document', 'openapi.document', 'reach.unreachable', 'app.not-checked']);
  });

  it('gives the lint’s own checks, the parameter the member: FMI’s and the Met Office’s', async () => {
    const lint = async (server: ServerName) => {
      const { doc } = await parseServiceDescription(fixtureText(SERVERS[server].doc));
      return lintOpenApiForEdr(buildOperationIndex({ url: SERVERS[server].docUrl, doc }), doc, fixtureCollections(server));
    };
    expect(checks(await lint('fmi')).sort()).toEqual([
      'openapi.edr-required-optional corridor-height',
      'openapi.edr-required-optional height-units',
      'openapi.required-beyond-edr coords',
      'openapi.schema-items-without-array resolution-x',
      'openapi.schema-items-without-array resolution-y',
      'openapi.schema-items-without-array resolution-z',
    ]);
    const metoffice = checks(await lint('metoffice'));
    expect(metoffice).toContain('openapi.unit-not-string within-units');
    expect(metoffice.filter(check => check === 'openapi.missing-operation')).toHaveLength(8);
  });

  it('names the parameter of each enum and declaration it finds wanting, and nothing for refs and servers', () => {
    const collection = {
      id: 'c', links: [], crs: [], output_formats: null,
      parameter_names: { temp: { type: 'Parameter' }, wind: { type: 'Parameter' } },
      data_queries: { radius: { link: { href: 'https://x.org/edr/collections/c/radius', variables: { query_type: 'radius', output_formats: ['CoverageJSON', 'GeoJSON'], within_units: ['km', 'mi'] } } } },
    } as unknown as Collection;
    const param = (name: string, schema: object, required = true) => ({ name, in: 'query', required, schema });
    const run = (parameters: unknown[], server = 'https://x.org/edr') => {
      const doc = { openapi: '3.1.0', servers: [{ url: server }], paths: { '/collections/{id}/radius': { get: { parameters } } } };
      return checks(lintOpenApiForEdr(buildOperationIndex({ url: 'https://x.org/edr/api', doc }), doc, [collection])).sort();
    };
    expect(run([
      { name: 'id', in: 'path', required: true, schema: { enum: ['other'] } },
      param('coords', {}), param('within', {}), param('within-units', { type: 'number', enum: ['km'] }, false),
      param('f', { enum: ['coveragejson'] }, false), param('parameter-name', { type: 'array', items: { enum: ['temp'] } }, false),
      param('limit', {}),
    ])).toEqual([
      'openapi.edr-required-optional within-units',
      'openapi.enum-case f',
      'openapi.enum-vs-metadata f',
      'openapi.enum-vs-metadata id',
      'openapi.enum-vs-metadata parameter-name',
      'openapi.enum-vs-metadata within-units',
      'openapi.required-beyond-edr limit',
      'openapi.unit-not-string within-units',
    ]);
    expect(run([param('coords', {}), { $ref: '#/components/parameters/gone' }, param('within-units', { items: {} })])).toEqual([
      'openapi.broken-ref', 'openapi.edr-required-undeclared within', 'openapi.f-undeclared f', 'openapi.schema-items-without-array within-units',
    ]);
    expect(run([param('coords', {}), param('within', {}), param('within-units', {}), param('f', { enum: ['CoverageJSON', 'GeoJSON'] }, false)], 'https://x.org/v2'))
      .toEqual(['openapi.servers-mismatch']);
  });
});

describe('a collection’s locations', () => {
  it('says what EDR GeoJSON’s schema found, the property missing as the member (Meteogate)', async () => {
    const { errors } = await validateLocationsResponse(meteogateLocations.response, { kind: 'edr-geojson', version: '1.1', name: 'EDR 1.1 Locations' });
    expect(checks(errors)).toEqual(expect.arrayContaining(['schema.required datetime', 'schema.required label']));
  });

  it('says what GeoJSON’s found, a string where a number belongs', async () => {
    const broken = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: ['x', 1] } }] };
    const { errors } = await validateLocationsResponse(broken, { kind: 'geojson', name: 'GeoJSON FeatureCollection' });
    expect(checkOf(errors, '/features/0/geometry/coordinates/0')).toBe('schema.type string');
  });
});

describe('a collection’s own document', () => {
  const fields = (collection: object, conformsTo: string[]) => collectionFieldFindings(collection as Collection, conformsTo, '1.1');
  // The check of the finding of a field, as the JSON spells it
  const fieldCheck = (found: readonly ValidationError[], field: string) => found.find(finding => finding.field === field)?.check;

  it('says which field each finding is of, and which part of the extent (Vedur)', () => {
    const withLevels = copy(vedur) as Json;
    withLevels.extent.vertical = { interval: [['2', '10']], vrs: 'height' };
    const found = fields(withLevels, EDR_1_1);
    expect(fieldCheck(found, 'id')).toBe('fields.id');
    expect(fieldCheck(found, 'keywords')).toBe('fields.keywords');
    expect(checks(found.filter(finding => finding.field?.startsWith('extent.'))))
      .toEqual(['fields.extent-spatial', 'fields.extent-temporal', 'fields.extent-vertical']);
    expect(fieldCheck(found, 'extent')).toBe('fields.extent');
    for (const name of ['DATA_QUERIES', 'OUTPUT_FORMATS', 'PARAMETER_NAMES'] as const) {
      expect(fieldCheck(found, name.toLowerCase())).toBe(FIELD_CHECKS[name]);
    }
    const flat = copy(vedur) as Json;
    flat.extent.spatial.bbox = [-25, 63, -13, 67];
    expect(fieldCheck(fields(flat, EDR_1_1), 'extent.spatial.bbox')).toBe('fields.extent-bbox');
  });

  it('says so of a map’s links, a catalog’s type and items, and a collection under no standard checked', () => {
    const maps = ['core', 'collection-map', 'tilesets'].map(name => `${OGC}/ogcapi-maps-1/1.0/conf/${name}`);
    const map = fields(polytope.collections[0], maps);
    expect(fieldCheck(map, 'links[rel=map]')).toBe('fields.map');
    expect(fieldCheck(map, 'links[rel=tilesets-map]')).toBe('fields.map-tilesets');
    expect(fieldCheck(fields({ ...polytope.collections[0], crs: ['EPSG:4326'] }, maps), 'crs')).toBe('fields.crs');
    const records = [`${OGC}/ogcapi-records-1/1.0/conf/core`, `${OGC}/ogcapi-features-1/1.0/conf/core`];
    const catalog = fields({ id: 'c', itemType: 'record', type: 'Feature', links: [] }, records);
    expect(fieldCheck(catalog, 'type')).toBe('fields.type');
    expect(fieldCheck(catalog, 'links[rel=items]')).toBe('fields.items');
    expect(checks(fields({ id: 'c', links: [{ href: 'https://a.example/c/coverage', rel: 'http://www.opengis.net/def/rel/ogc/1.0/coverage' }] }, [`${OGC}/ogcapi-features-1/1.0/conf/core`])).slice(0, 1))
      .toEqual(['fields.standard']);
  });

  it('says which field differs from its entry in the list, and what else it compared', () => {
    const API = 'https://api.vedur.is/weather/rodeo';
    const context = { id: '10min', standard: 'edr' as const, documentUrl: `${API}/collections/10min`, listingUrl: `${API}/collections` };
    const here = copy(vedur) as Json;
    here.title = 'Another';
    here.extra = 1;
    here.links = [];
    const found = agreementFindings(here, copy(vedurListing.collections[0]), context);
    expect(checkOf(found, 'title')).toBe('listing.field title');
    expect(checks(found.filter(finding => finding.message.startsWith('links:')))[0]).toBe('listing.links');
    expect(checkOf(found, 'Only here')).toBe('listing.extra');
    expect(checks(found.filter(finding => finding.severity === 'pass'))).toEqual(['listing.field', 'listing.field']);
    expect(checks(agreementFindings(here, null, context))).toEqual(['listing.entry']);
  });
});

describe('the app’s own', () => {
  it('is app.fault unless it says, and app.not-checked for a check that threw', () => {
    expect(checks([appFault('x')])).toEqual(['app.fault']);
    expect(checks([appFault('x', { check: 'app.truncated' })])).toEqual(['app.truncated']);
    expect(checks([notChecked('The landing page', new Error('boom'), { section: 'landing page' })])).toEqual(['app.not-checked']);
  });
});
