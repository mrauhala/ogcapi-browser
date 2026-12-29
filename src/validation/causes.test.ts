import { describe, expect, it } from 'vitest';
import type { ValidationError } from '../types/api';
import { COMMON1, EDR } from '../standards';
import { causesOf, MAX_FOUND, MAX_PLACES, type Cause } from './causes';
import { appFault } from './severity';
import { causePlaces, causeTitle } from './causeText';
import { documentChecks } from '../overview/apiResources';
import { harvestedFindings, type HarvestName } from './__fixtures__/findings';

const count = (causes: readonly Cause[], severity: Cause['severity']) => causes.filter(cause => cause.severity === severity).length;
const one = (causes: readonly Cause[], match: Partial<Pick<Cause, 'document' | 'where' | 'check' | 'member' | 'severity'>>) => {
  const found = causes.filter(cause => Object.entries(match).every(([key, value]) => cause[key as keyof Cause] === value));
  expect(found, JSON.stringify(match)).toHaveLength(1);
  return found[0];
};
const collectionsOf = (cause: Cause) => Object.fromEntries(cause.collections);

// A schema's finding about a collection's entry in /collections, as SchemaValidator gives one
const entry = (index: number, within: string, extra: Partial<ValidationError> = {}): ValidationError => ({
  message: `/collections/${index}${within}: must be string`,
  path: `/collections/${index}${within}`,
  collectionId: `c${index}`,
  section: 'Collections',
  schema: 'EDR 1.2',
  keyword: 'type',
  check: 'schema.type',
  member: 'number',
  ...extra,
});

// One in the API definition, as its structure's check gives one
const definition = (path: string, extra: Partial<ValidationError> = {}): ValidationError => ({
  message: `${path}: must be string`,
  path,
  section: 'OpenAPI',
  schema: 'OpenAPI 3.0 schema',
  keyword: 'type',
  check: 'schema.type',
  member: 'object',
  ...extra,
});

const alternative = (path: string, keyword = 'oneOf', extra: Partial<ValidationError> = {}) =>
  definition(path, { keyword, check: keyword === 'oneOf' ? 'schema.oneOf' : 'schema.required', member: keyword === 'required' ? '$ref' : undefined, ...extra });

describe('causesOf on five real APIs, as loaded on 2026-12-19, with the field checks of their entries', () => {
  it.each<[HarvestName, number, number, number, number, number]>([
    // name, findings, causes, errors, issues, notes
    ['fmi', 1962, 12, 2, 5, 5],
    ['geomet', 87, 12, 10, 0, 2],
    ['knmi', 83, 7, 0, 5, 2],
    ['polytope', 137, 20, 6, 9, 5],
    ['meteocore', 14, 1, 0, 1, 0],
  ])('%s: %i findings are %i causes, %i errors, %i issues and %i notes', (name, findings, causes, errors, issues, notes) => {
    const harvested = harvestedFindings(name);
    const grouped = causesOf(harvested);
    expect(harvested).toHaveLength(findings);
    expect(grouped).toHaveLength(causes);
    expect([count(grouped, 'error'), count(grouped, 'warning'), count(grouped, 'info')]).toEqual([errors, issues, notes]);
    // Every finding is in a cause
    expect(new Set(grouped.flatMap(cause => cause.findings)).size).toBe(findings);
  });

  it('FMI: the custom dimension’s numbers are 2 causes in 22 collections, one per member, with the values found', () => {
    const causes = causesOf(harvestedFindings('fmi'));
    const values = one(causes, { where: '/extent/custom/*/values/*' });
    expect(values).toMatchObject({ document: 'collectionEntry', check: 'schema.type', member: 'number', severity: 'error', placeCount: 131 });
    expect(values.collections.size).toBe(22);
    expect(values.found).toEqual([180, 360, 720, 1440, 60]);
    expect(values.schemas).toEqual(['OGC API EDR Part 1 v1.2']);
    const interval = one(causes, { where: '/extent/custom/*/interval/*/*' });
    expect([interval.placeCount, interval.collections.size]).toEqual([44, 22]);
  });

  it('FMI: what the variables lack is a cause per member, each in 7 query types of 47 collections', () => {
    const causes = causesOf(harvestedFindings('fmi')).filter(cause => cause.where === '/data_queries/*/link/variables');
    expect(causes.map(cause => `${cause.severity} ${cause.member}`).sort()).toEqual([
      'info crs_details', 'info description', 'info output_formats', 'info title', 'warning default_output_format',
    ]);
    for (const cause of causes) {
      expect(cause.placeCount).toBe(329);
      expect(cause.collections.size).toBe(47);
      expect(new Set(cause.places.map(place => place.path?.split('/')[4])).size).toBe(7);
    }
  });

  it('FMI: the lint’s finding for 47 collections is one cause with a place in each; 1,416 notes are 5 causes', () => {
    const causes = causesOf(harvestedFindings('fmi'));
    const height = one(causes, { check: 'openapi.edr-required-optional', member: 'corridor-height' });
    expect(height).toMatchObject({ document: 'openApi', where: '/paths/*/get/parameters/*', severity: 'warning', placeCount: 47 });
    expect(height.findings).toHaveLength(1);
    expect(height.collections.size).toBe(47);
    expect([...height.collections.values()].every(places => places === 1)).toBe(true);
    const notes = causes.filter(cause => cause.severity === 'info');
    expect(notes.reduce((sum, cause) => sum + cause.findings.length, 0)).toBe(1416);
  });

  it('GeoMet: one place found by 3 schemas is one cause, citing the 2 that cite a rule', () => {
    const href = one(causesOf(harvestedFindings('geomet')), { where: '/links/*/href' });
    expect(href).toMatchObject({ document: 'landingPage', check: 'schema.type', member: 'object', placeCount: 1, places: [{ path: '/links/0/href' }] });
    expect(href.findings).toHaveLength(3);
    expect(href.schemas).toHaveLength(3);
    expect(href.rules).toHaveLength(2);
  });

  it('GeoMet: the ltce-* collections’ dates are one cause in 4 collections, found by 2 schemas', () => {
    const dates = one(causesOf(harvestedFindings('geomet')), { where: '/extent/temporal/interval/*/*' });
    expect(dates).toMatchObject({ check: 'schema.format', member: 'date-time', placeCount: 4 });
    expect(dates.findings).toHaveLength(8);
    expect(dates.schemas).toHaveLength(2);
    expect(Object.keys(collectionsOf(dates)).every(id => id.startsWith('ltce-'))).toBe(true);
  });

  it('GeoMet: the $ref alternatives fold into what’s wrong at their places, and the repeated strings are a cause per place', () => {
    const causes = causesOf(harvestedFindings('geomet'));
    const types = one(causes, { where: '/paths/*/get/parameters/*/schema/type' });
    expect([types.placeCount, types.findings.length, types.folded]).toEqual([100, 3, 2]);
    // The 101st place of "101 schema: must have required property '$ref'" is the response's schema
    const media = one(causes, { member: 'contentMediaType' });
    expect([media.placeCount, media.findings.length, media.folded]).toEqual([2, 4, 3]);
    expect(causes.some(cause => cause.member === '$ref')).toBe(false);
    // "3 url" and "2 name" in the message, at 5 paths
    expect(causes.filter(cause => cause.document === 'openApi' && cause.check === 'schema.type').map(cause => cause.where).sort()).toEqual([
      '/info/contact/name', '/info/contact/url', '/info/license/name', '/info/license/url', '/info/termsOfService', '/tags/*/externalDocs/url',
    ]);
  });

  it('KNMI and Polytope: the conformance declaration’s classes, and one cause for a parameter undeclared on 5 query types', () => {
    expect(one(causesOf(harvestedFindings('knmi')), { document: 'conformance' })).toMatchObject({ check: 'conformance.class-uri', severity: 'warning', where: '' });
    const causes = causesOf(harvestedFindings('polytope'));
    const coords = one(causes, { check: 'openapi.edr-required-undeclared', member: 'coords' });
    expect(coords).toMatchObject({ where: '/paths/*/get', placeCount: 34 });
    expect(coords.findings).toHaveLength(5);
    expect(coords.collections.size).toBe(8);
    // Each query type's requirement, and Common's "not everything"
    expect(coords.rules).toHaveLength(6);
    expect(one(causes, { check: 'openapi.enum-vs-metadata', member: 'f' }).placeCount).toBe(42);
  });
});

describe('causesOf: the key', () => {
  it('generalises array indices, and a collection’s place in the list, which becomes the place', () => {
    const findings = [0, 1, 2, 3].map(i => entry(i % 2 === 0 ? 0 : 5, `/extent/custom/0/values/${i}`));
    const [cause] = causesOf(findings);
    expect(causesOf(findings)).toHaveLength(1);
    expect(cause.where).toBe('/extent/custom/*/values/*');
    expect(collectionsOf(cause)).toEqual({ c0: 2, c5: 2 });
    expect(cause.places).toEqual([0, 1, 2, 3].map(i => ({ path: `/collections/${i % 2 === 0 ? 0 : 5}/extent/custom/0/values/${i}`, collectionId: i % 2 === 0 ? 'c0' : 'c5' })));
  });

  it('generalises the keys of maps the server names, and only those', () => {
    const queries = ['position', 'radius'].map(type => entry(0, `/data_queries/${type}/link/variables`, { check: 'schema.required', member: 'title' }));
    expect(causesOf(queries).map(cause => cause.where)).toEqual(['/data_queries/*/link/variables']);
    const parameters = ['Temperature', 'Pressure'].map(id => entry(1, `/parameter_names/${id}/unit`));
    expect(causesOf(parameters).map(cause => cause.where)).toEqual(['/parameter_names/*/unit']);
    // Members a standard names are told apart
    expect(causesOf([entry(0, '/extent/spatial'), entry(0, '/extent/temporal')])).toHaveLength(2);
    // In the API definition: paths, status codes, media types, components, and a property named properties
    const definitions = [
      definition('/paths/~1a/get/responses/200/content/application~1json/schema'),
      definition('/paths/~1b/get/responses/404/content/text~1html/schema'),
      definition('/components/schemas/A/properties/properties/type'),
      definition('/components/schemas/B/properties/properties/type'),
      definition('/components/schemas/C/properties/x/properties/y/type'),
      definition('/info/contact/url'),
    ];
    expect(causesOf(definitions).map(cause => cause.where)).toEqual([
      '/paths/*/get/responses/*/content/*/schema',
      '/components/schemas/*/properties/*/type',
      '/components/schemas/*/properties/*/properties/*/type',
      '/info/contact/url',
    ]);
    // A collection's maps aren't the API definition's
    expect(causesOf([entry(0, '/paths/a'), entry(0, '/paths/b')])).toHaveLength(2);
  });

  it('tells apart the member at fault, the document, and the severity, but not the message', () => {
    expect(causesOf([entry(0, '/crs', { check: 'schema.required', member: 'title' }), entry(0, '/crs', { check: 'schema.required', member: 'description' })])).toHaveLength(2);
    // The same check and place in a collection's entry and in its own document
    const own = { ...entry(0, ''), path: '/crs', collectionId: undefined, section: 'Collection' };
    expect(causesOf([entry(0, '/crs'), own]).map(cause => [cause.document, cause.where])).toEqual([['collectionEntry', '/crs'], ['collection', '/crs']]);
    // The landing page's links and the list's
    expect(causesOf([definition('/links/0/href', { section: 'Landing Page' }), definition('/links/0/href', { section: 'Collections' })]).map(cause => cause.document)).toEqual(['landingPage', 'collections']);
    expect(causesOf([entry(0, '/crs'), entry(1, '/crs', { severity: 'info' })]).map(cause => cause.severity)).toEqual(['error', 'info']);
    expect(causesOf([entry(0, '/crs'), entry(1, '/crs', { message: 'something else' })])).toHaveLength(1);
  });

  it('keeps the app’s own apart from the server’s', () => {
    const causes = causesOf([
      { message: 'a note', section: 'OpenAPI', check: 'app.not-checked', severity: 'info' },
      appFault('The API definition could not be checked', { section: 'OpenAPI', check: 'app.not-checked' }),
    ]);
    expect(causes.map(cause => cause.severity)).toEqual(['info', 'app']);
  });

  it('files a link the landing page lacks or gives wrong under the landing page, and the list’s hrefs under the list', () => {
    const causes = causesOf([
      { title: 'Collections link missing', check: 'landing.data-link', message: 'No data link', section: 'data link' },
      { title: 'Conformance linked as data', check: 'landing.conformance-rel', message: 'As data', section: 'conformance', severity: 'error' },
      { title: 'Hrefs appended to the request URL', check: 'collections.hrefs', message: '3 hrefs', section: 'data link', severity: 'warning' },
      { title: 'Conformance not found', check: 'reach.not-found', message: '404', section: 'conformance' },
    ]);
    expect(causes.map(cause => `${cause.document} ${cause.check} ${cause.placeCount}`)).toEqual([
      'landingPage landing.data-link 1', 'landingPage landing.conformance-rel 1', 'collections collections.hrefs 1', 'conformance reach.not-found 1',
    ]);
  });

  it('counts each finding without a place as a place of its own', () => {
    const malformed = (uri: string): ValidationError => ({ message: `${uri} is malformed`, check: 'conformance.class-uri', section: 'conformance', severity: 'warning' });
    const [cause] = causesOf([malformed('a'), malformed('b')]);
    expect([cause.placeCount, cause.places]).toEqual([2, [{}, {}]]);
  });

  it('falls back to a schema keyword where a finding has no check, and else tells findings apart by what they say', () => {
    const response = (extra: Partial<ValidationError>): ValidationError => ({ message: 'm', section: 'Query Result', path: '/domain', ...extra });
    const causes = causesOf([
      response({ keyword: 'required', params: { missingProperty: 'axes' } }),
      response({ keyword: 'required', params: { missingProperty: 'type' } }),
      response({ keyword: 'required', params: { missingProperty: 'axes' } }),
      response({ keyword: 'coveragejson-axis' }),
      response({ message: 'The times are out of order' }),
      response({ message: 'The values are out of range' }),
      response({ message: 'The values are out of range', path: '/ranges/t' }),
    ]);
    expect(causes.map(cause => `${cause.document} ${cause.check ?? '-'} ${cause.member ?? '-'} ${cause.findings.length}`)).toEqual([
      'response schema.required axes 2', 'response schema.required type 1', 'response - - 1', 'response - - 1', 'response - - 1', 'response - - 1',
    ]);
  });
});

describe('causesOf: folding alternatives', () => {
  it('folds an alternative into a finding at the same place or deeper, by the same schema in the same document', () => {
    const [cause, ...rest] = causesOf([alternative('/a'), definition('/a/b'), alternative('/a/b', 'required'), alternative('root', 'anyOf')]);
    expect(rest).toEqual([]);
    expect([cause.where, cause.findings.length, cause.folded, cause.placeCount]).toEqual(['/a/b', 4, 3, 1]);
  });

  it('keeps an alternative with nothing at its place or deeper as its own', () => {
    const causes = causesOf([
      definition('/a/b'),
      alternative('/a/b/c'),
      alternative('/a/bc'),
      alternative('/a', 'oneOf', { schema: 'OpenAPI 3.1 schema' }),
      alternative('/a', 'oneOf', { section: 'Collections' }),
    ]);
    expect(causes.map(cause => `${cause.document} ${cause.where} ${cause.folded}`)).toEqual([
      'openApi /a/b 0', 'openApi /a/b/c 0', 'openApi /a/bc 0', 'openApi /a 0', 'collections /a 0',
    ]);
  });

  it('finds a deeper place past pointers that sort between', () => {
    // "/a/b-x" sorts before "/a/b/c"
    const causes = causesOf([definition('/a/b-x', { member: 'number' }), definition('/a/b/c'), alternative('/a/b')]);
    expect(causes.map(cause => `${cause.where} ${cause.folded}`)).toEqual(['/a/b-x 0', '/a/b/c 1']);
  });

  it('folds each place of an alternative that stands for many where it is, and keeps the rest', () => {
    const types = definition('/p/0/schema/type', { places: [{ path: '/p/0/schema/type' }, { path: '/p/1/schema/type' }] });
    const media = definition('/r/schema/oneOf/0', { member: 'string' });
    const refs = alternative('/p/0/schema', 'required', { places: [{ path: '/p/0/schema' }, { path: '/p/1/schema' }, { path: '/r/schema' }, { path: '/q/schema' }] });
    const causes = causesOf([types, media, refs]);
    expect(causes.map(cause => `${cause.where} ${cause.member} ${cause.folded} ${cause.placeCount}`)).toEqual([
      '/p/*/schema/type object 1 2', '/r/schema/oneOf/* string 1 1', '/q/schema $ref 0 1',
    ]);
    expect(causes.every(cause => cause.findings.includes(refs))).toBe(true);
  });
});

describe('causesOf: places', () => {
  it('counts a pointer found by several schemas once', () => {
    const [cause] = causesOf(['Features 1', 'Common 1', 'Common 2'].map(schema => definition('/links/0/href', { section: 'Landing Page', schema })));
    expect([cause.placeCount, cause.findings.length, cause.schemas]).toEqual([1, 3, ['Features 1', 'Common 1', 'Common 2']]);
  });

  it('takes the places of a finding that stands for many: the lint’s collections, repeated pointers, a list’s items', () => {
    // One operation for every collection, and one of a collection's own
    const generic = '/paths/~1collections~1{collectionId}~1position/get';
    const lint = definition(generic, {
      check: 'openapi.edr-required-undeclared', member: 'coords', schema: 'EDR consistency', severity: 'warning',
      places: [{ path: generic, collectionId: 'a' }, { path: generic, collectionId: 'b' }, { path: '/paths/~1collections~1c~1position/get', collectionId: 'c' }],
    });
    const locations: ValidationError = {
      message: "/features/*/properties: must have required property 'label' (3 of 3 features)", path: '/features/0/properties', section: 'Locations',
      keyword: 'required', check: 'schema.required', member: 'label', places: [0, 1, 2].map(i => ({ path: `/features/${i}/properties` })),
    };
    const [fromLint, fromList] = causesOf([lint, locations]);
    expect([fromLint.where, fromLint.placeCount, collectionsOf(fromLint)]).toEqual(['/paths/*/get', 3, { a: 1, b: 1, c: 1 }]);
    expect([fromList.document, fromList.where, fromList.placeCount, fromList.collections.size]).toEqual(['locations', '/features/*/properties', 3, 0]);
  });

  it(`keeps the first ${MAX_PLACES.toLocaleString('en')} places and a count per collection of all`, () => {
    const findings = Array.from({ length: 1500 }, (_, i) => entry(i % 3, `/extent/custom/${i}`));
    const [cause] = causesOf(findings);
    expect(cause.places).toHaveLength(MAX_PLACES);
    expect(cause.places[MAX_PLACES - 1]).toEqual({ path: '/collections/0/extent/custom/999', collectionId: 'c0' });
    expect(cause.placeCount).toBe(1500);
    expect(collectionsOf(cause)).toEqual({ c0: 500, c1: 500, c2: 500 });
  });

  it(`keeps up to ${MAX_FOUND} different values found, and each rule cited once`, () => {
    const values = [1, 1, '1', 2, { a: 1 }, { a: 1 }, null, 3, 4];
    const [cause] = causesOf(values.map((data, i) => entry(i, '/crs', { data, rule: i % 2 ? EDR.collectionsSuccessB : [EDR.collectionsSuccessB, { ...COMMON1.notEverything }] })));
    expect(cause.found).toEqual([1, '1', 2, { a: 1 }, null]);
    expect(cause.rules).toEqual([EDR.collectionsSuccessB, COMMON1.notEverything]);
  });
});

describe('causesOf within a response', () => {
  // A cause as both places say it: its kind, title, places in words and in numbers
  const said = (cause: Cause) => [cause.severity, causeTitle(cause), causePlaces(cause), cause.placeCount, cause.collections.size].join(' | ');
  // What the load found in one of its documents, as the strip opens it in the Response pane
  const openedFrom = (name: HarvestName, document: 'collections' | 'openApi' | 'landingPage') => {
    const harvested = harvestedFindings(name);
    const load = documentChecks(causesOf(harvested), document).causes;
    const of = new Set(load.flatMap(cause => cause.findings));
    return { load, findings: harvested.filter(finding => of.has(finding)) };
  };

  it.each<[HarvestName, number]>([['fmi', 10], ['geomet', 3], ['knmi', 4], ['polytope', 11], ['meteocore', 1]])(
    '%s: /collections has the causes the load counts in it, %i, said the same, each the response’s', (name, causes) => {
      const { load, findings } = openedFrom(name, 'collections');
      const response = causesOf(findings, 'response');
      expect(response).toHaveLength(causes);
      expect(response.map(said)).toEqual(load.map(said));
      expect(response.every(cause => cause.document === 'response')).toBe(true);
    },
  );

  it('folds the query types of every entry into one cause, and says its places whole', () => {
    const { findings } = openedFrom('fmi', 'collections');
    const variables = causesOf(findings, 'response').filter(cause => cause.where === '/collections/*/data_queries/*/link/variables');
    expect(variables.map(cause => cause.member).sort()).toEqual(['crs_details', 'default_output_format', 'description', 'output_formats', 'title']);
    const missing = one(variables, { member: 'default_output_format' });
    expect(causePlaces(missing)).toBe('329 places: 7 query types in 47 collections');
    expect(missing.places[0].path).toMatch(/^\/collections\/\d+\/data_queries\/[a-z]+\/link\/variables$/);
    // Without the maps of the document it is, a cause per query type
    const queries = ['position', 'radius'].map(type => entry(0, `/data_queries/${type}/link/variables`, { check: 'schema.required', member: 'title' }));
    expect(causesOf(queries, 'response').map(cause => cause.where)).toEqual(['/collections/*/data_queries/*/link/variables']);
    expect(causesOf([...queries, entry(1, '/parameter_names/T/unit'), entry(1, '/parameter_names/P/unit')], 'response')).toHaveLength(2);
  });

  it('folds an API definition’s paths and components as the load does', () => {
    for (const name of ['geomet', 'polytope'] as const) {
      const { load, findings } = openedFrom(name, 'openApi');
      expect(load.length).toBeGreaterThan(0);
      expect(causesOf(findings, 'response').map(said)).toEqual(load.map(said));
    }
  });

  it('keeps apart what the load keeps apart: the member, the severity, the schemas’ alternatives folded in', () => {
    const { load, findings } = openedFrom('geomet', 'landingPage');
    const response = causesOf(findings, 'response');
    expect(response.map(cause => [cause.where, cause.findings.length, cause.schemas.length, cause.folded])).toEqual(load.map(cause => [cause.where, cause.findings.length, cause.schemas.length, cause.folded]));
  });

  it('is worked out once per list, apart from the load’s', () => {
    const { findings } = openedFrom('knmi', 'collections');
    const response = causesOf(findings, 'response');
    expect(causesOf(findings, 'response')).toBe(response);
    expect(causesOf(findings)).not.toBe(response);
    expect(causesOf(findings).every(cause => cause.document === 'collectionEntry')).toBe(true);
  });
});

describe('causesOf: once per list, and fast', () => {
  it('gives the same causes for the same list, and works them out again for another', () => {
    const findings = harvestedFindings('polytope');
    const causes = causesOf(findings);
    expect(causesOf(findings)).toBe(causes);
    const again = causesOf([...findings]);
    expect(again).not.toBe(causes);
    expect(again).toEqual(causes);
    expect(causesOf(null)).toEqual([]);
  });

  it('groups 23,000 findings, half of them alternatives, without comparing every pair', () => {
    const findings = Array.from({ length: 11500 }, (_, i) => [
      { message: 'm', path: `/features/${i}/geometry`, section: 'Locations', schema: 'GeoJSON', keyword: 'oneOf', check: 'schema.oneOf' as const },
      { message: 'm', path: `/features/${i}/geometry/type`, section: 'Locations', schema: 'GeoJSON', keyword: 'enum', check: 'schema.enum' as const },
    ]).flat();
    const started = performance.now();
    const [cause, ...rest] = causesOf(findings);
    expect(performance.now() - started).toBeLessThan(1500);
    expect(rest).toEqual([]);
    expect([cause.where, cause.placeCount, cause.folded, cause.places.length]).toEqual(['/features/*/geometry/type', 11500, 11500, MAX_PLACES]);
  });
});
