import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import SchemaValidator, { entrySchemaOf } from './SchemaValidator';
import { COMMON1, EDR11, EDR12, FEATURES1, FEATURES2, MAPS1, RECORDS1 } from './standards';
import { isProblem } from './validation/severity';
import meteocore from './query/__fixtures__/meteocore-fmi-obs.json';
import polytope from './validation/__fixtures__/polytope-edr-maps.json';

// The schemas come from the app's public directory, unless a test has nothing for them to come from
const fromPublic = async (url: string) => new Response(readFileSync(join('public', url), 'utf8'));
const EDR_1_2 = ['https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core'];
const validator = SchemaValidator.getInstance();
const copy = <T,>(value: T): T => structuredClone(value);
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(() => {
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
beforeEach(() => vi.stubGlobal('fetch', fromPublic));
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SchemaValidator: faults in the app itself', () => {
  it('says it couldn’t check when no schema loaded, as its own notice, and counts nothing against the server', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await validator.loadSchemaBasedOnConformance(EDR_1_2);
    for (const result of [await validator.validateCollections({}), await validator.validateLandingPage({}), await validator.validateConformance({})]) {
      expect(result).toEqual({ valid: true, errors: [{ check: 'app.no-schema', message: 'No schemas loaded. Validation skipped.', severity: 'info', source: 'app' }] });
      expect(result.errors!.filter(isProblem)).toEqual([]);
    }
  });

  it('says a schema whose check threw wasn’t checked, without failing the server', async () => {
    await validator.loadSchemaBasedOnConformance(EDR_1_2);
    // Its compiled check, as one that throws on what it's given
    const sets = (validator as unknown as { validators: Map<string, Record<string, unknown>> }).validators;
    const set = sets.get('edr-p1-v1.2')!;
    const kept = { ...set };
    for (const part of ['collections', 'landingPage', 'conformance']) set[part] = () => { throw new Error('boom'); };
    try {
      for (const result of [await validator.validateCollections({}), await validator.validateLandingPage({}), await validator.validateConformance({})]) {
        expect(result.valid).toBe(true);
        expect(result.errors).toEqual([expect.objectContaining({ message: 'OGC API EDR Part 1 v1.2 could not be checked: boom', schema: 'OGC API EDR Part 1 v1.2', severity: 'info', source: 'app' })]);
        expect(result.schemaResults).toBeUndefined();
      }
    } finally {
      Object.assign(set, kept);
    }
  });
});

describe('SchemaValidator: EDR 1.2’s data query variables, by its text over its schema', () => {
  const VARIABLES = '/collections/0/data_queries/position/link/variables';
  const without = (...fields: string[]) => {
    const collection = copy(meteocore) as Json;
    for (const field of fields) delete collection.data_queries.position.link.variables[field];
    return { links: [], collections: [collection] };
  };
  const findings = async (data: unknown) => {
    await validator.loadSchemaBasedOnConformance(EDR_1_2);
    return validator.validateCollections(data);
  };

  it('passes MeteoCore’s collection as it is', async () => {
    expect(await findings(without())).toMatchObject({ valid: true, errors: null });
  });

  // B, C and F: "A variables property MAY include" a title, output_formats and crs_details; the text says nothing of a
  // description. Each is a note, citing its statement, and the schema passes for what counts
  it('notes a MAY left out, where its schema requires it', async () => {
    const result = await findings(without('title', 'output_formats', 'crs_details', 'description'));
    const found = Object.fromEntries((result.errors ?? []).map((error: Json) => [error.message, [error.severity, error.rule]]));
    expect(found).toEqual({
      [`${VARIABLES}: no title. EDR 1.2 says a variables property MAY include one, where its schema requires it`]: ['info', EDR12.variablesTitle],
      [`${VARIABLES}: no output_formats. EDR 1.2 says a variables property MAY include one, where its schema requires it`]: ['info', EDR12.variablesOutputFormats],
      [`${VARIABLES}: no crs_details. EDR 1.2 says a variables property MAY include one, where its schema requires it`]: ['info', EDR12.variablesCrsDetails],
      [`${VARIABLES}: no description. EDR 1.2's text doesn't ask for one, where its schema requires it`]: ['info', EDR12.collectionsSuccessB],
    });
    expect(result.valid).toBe(true);
    expect(result.schemaResults).toEqual([{ schema: 'OGC API EDR Part 1 v1.2', isValid: true }]);
    // As the collection's Checks show them
    expect(result.collectionErrors?.[meteocore.id]).toHaveLength(4);
  });

  // D: "A variables property SHOULD include a default_output_format property of type string"
  it('makes an issue of the SHOULD left out', async () => {
    const result = await findings(without('default_output_format'));
    expect(result.errors).toEqual([expect.objectContaining({
      message: `${VARIABLES}: no default_output_format. EDR 1.2 says a variables property SHOULD include one`, severity: 'warning', rule: EDR12.variablesDefaultOutputFormat,
    })]);
    expect(result.valid).toBe(false);
  });

  it('keeps what the text does ask for as the schema’s error', async () => {
    const collection = copy(meteocore) as Json;
    collection.data_queries.position.link.variables.title = 5;
    const result = await findings({ links: [], collections: [collection] });
    expect(result.errors).toEqual([expect.objectContaining({ keyword: 'type', path: `${VARIABLES}/title`, rule: EDR12.collectionsSuccessB })]);
    expect(result.errors![0]).not.toHaveProperty('severity');
    expect(result.valid).toBe(false);
  });
});

describe('SchemaValidator: a schema the API doesn’t declare', () => {
  // With no conformance, or none it has a schema for, the app checks against EDR 1.1, which the server doesn't claim
  it('makes issues, not errors, of what the assumed schema finds, and says it was assumed', async () => {
    for (const conformsTo of [undefined, ['http://www.opengis.net/spec/ogcapi-unknown-1/1.0/conf/core']]) {
      await validator.loadSchemaBasedOnConformance(conformsTo);
      const result = await validator.validateCollections({ links: [] });
      expect(result.valid, String(conformsTo)).toBe(false);
      expect(result.errors!.length).toBeGreaterThan(0);
      expect(result.errors!.every((error: Json) => error.severity === 'warning' && error.schema === 'OGC API EDR Part 1 v1.1 (not declared: assumed)')).toBe(true);
      expect(result.schemaResults).toEqual([{ schema: 'OGC API EDR Part 1 v1.1 (not declared: assumed)', isValid: false }]);
      const landing = await validator.validateLandingPage({});
      expect(landing.errors!.every((error: Json) => error.severity === 'warning')).toBe(true);
    }
  });

  it('makes errors again once the API declares it', async () => {
    await validator.loadSchemaBasedOnConformance(['http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core']);
    const result = await validator.validateCollections({ links: [] });
    expect(result.errors!.length).toBeGreaterThan(0);
    expect(result.errors!.every((error: Json) => error.severity === undefined && error.schema === 'OGC API EDR Part 1 v1.1')).toBe(true);
  });
});

describe('SchemaValidator: the rules Features Part 2’s, Records’ and Maps’ schemas rest on', () => {
  const rulesOf = (result: { errors: Json[] | null }) => [...new Set((result.errors ?? []).map(error => JSON.stringify(error.rule ?? null)))];
  const cited = (rule: unknown) => JSON.stringify(rule);

  // Its one statement: "Each CRS supported by a server SHALL be referenceable by a uniform resource identifier"
  it('cites Features Part 2’s crs-uri on its crs list', async () => {
    await validator.loadSchemaBasedOnConformance(['http://www.opengis.net/spec/ogcapi-features-2/1.0/conf/crs']);
    const result = await validator.validateCollections({ links: [], collections: [], crs: ['not a uri'] });
    expect(result.errors?.length).toBeGreaterThan(0);
    expect(rulesOf(result)).toEqual([cited(FEATURES2.crsUri)]);
  });

  // The landing page is Features Part 1's, which records-api requires; a catalog has Table 11's properties, in the
  // schema catalog-response defines
  it('cites Records for its catalogs, and Features Part 1 through Records for its landing page', async () => {
    await validator.loadSchemaBasedOnConformance(['http://www.opengis.net/spec/ogcapi-records-1/1.0/conf/core']);
    const catalogs = await validator.validateCollections({ links: [], collections: [{ id: 'one', links: [] }] });
    expect(catalogs.errors?.length).toBeGreaterThan(0);
    expect(rulesOf(catalogs)).toEqual([cited([RECORDS1.catalogsResponseB, RECORDS1.catalogProperties])]);
    const landing = await validator.validateLandingPage({});
    expect(landing.errors?.length).toBeGreaterThan(0);
    expect(rulesOf(landing)).toEqual([cited([RECORDS1.featuresApi, FEATURES1.rootSuccessB])]);
  });

  // Maps names no schema of its own but the extent's for a dimension beyond space and time: the landing page and
  // conformance are Common Part 1's shapes, and the rest of the collections Common Part 2's, not yet published, cited nowhere yet
  it('cites Common Part 1 for Maps’ landing page and conformance, and Maps for a dimension’s extent only', async () => {
    await validator.loadSchemaBasedOnConformance(['https://www.opengis.net/spec/ogcapi-maps-1/1.0/conf/core']);
    expect(rulesOf(await validator.validateLandingPage({}))).toEqual([cited(COMMON1.rootSuccessB)]);
    expect(rulesOf(await validator.validateConformance({}))).toEqual([cited(COMMON1.conformanceSuccessB)]);
    // EDR's custom dimensions, an array, where Maps' extent has an object per dimension; a box that isn't one; no id.
    // Then, in a second collection, a time that isn't one, and a dimension whose name only begins as time's does
    const result = await validator.validateCollections({ links: [], collections: [
      { links: [], extent: { custom: [], spatial: { bbox: 'nope' } } },
      { id: 'two', links: [], extent: { temporal: { interval: 'nope' }, temporalResolution: [] } },
    ] });
    const byPath = (pattern: RegExp) => (result.errors ?? []).filter((error: Json) => pattern.test(error.path));
    const citing = (pattern: RegExp, rule: unknown) => {
      expect(byPath(pattern).length, String(pattern)).toBeGreaterThan(0);
      expect(byPath(pattern).every((error: Json) => error.rule === rule), String(pattern)).toBe(true);
    };
    citing(/^\/collections\/0\/extent\/custom/, MAPS1.additionalDimensions);
    citing(/^\/collections\/0\/extent\/spatial/, undefined);
    expect(byPath(/^\/collections\/0$/).every((error: Json) => error.rule === undefined)).toBe(true);
    citing(/^\/collections\/1\/extent\/temporal(?:\/|$)/, undefined);
    citing(/^\/collections\/1\/extent\/temporalResolution/, MAPS1.additionalDimensions);
  });
});

describe('SchemaValidator: a collection held to the schemas of the standard it’s served under', () => {
  const OGC = 'http://www.opengis.net/spec';
  const EDR = (version: string) => `${OGC}/ogcapi-edr-1/${version}/conf/core`;
  const FEATURES = `${OGC}/ogcapi-features-1/1.0/conf/core`;
  const RECORDS = `${OGC}/ogcapi-records-1/1.0/conf/core`;
  const MAPS = `${OGC}/ogcapi-maps-1/1.0/conf/core`;
  const ITEMS = { href: 'https://a.example/collections/obs/items', rel: 'items', type: 'application/geo+json' };
  const MAP_LINK = { href: 'https://a.example/collections/obs/map', rel: 'http://www.opengis.net/def/rel/ogc/1.0/map', type: 'image/png' };
  // DestinE Polytope's map collection, with a map link and no data_queries, and MeteoCore's EDR collection
  const mapCollection = (): Json => copy(polytope.collections[0]);
  const edrCollection = (): Json => copy(meteocore);
  const SHORT: Record<string, string> = {
    'OGC API EDR Part 1 v1.0 (1.0.1 corrigendum schemas)': 'EDR 1.0', 'OGC API EDR Part 1 v1.1': 'EDR 1.1', 'OGC API EDR Part 1 v1.2': 'EDR 1.2',
    'OGC API EDR Part 1 v1.1 (not declared: assumed)': 'EDR 1.1 assumed', 'OGC API Features Part 1 v1.0': 'Features 1',
    'OGC API Records Part 1: Core (v1.0)': 'Records 1', 'OGC API Maps Part 1: Core (v1.0)': 'Maps 1', 'OGC API Common Part 2: Collections (v1.0)': 'Common 2',
  };
  // Which schema found something where: in which collection, or elsewhere in the document
  const places = (result: { errors: Json[] | null }) =>
    [...new Set((result.errors ?? []).map(error => `${SHORT[error.schema] ?? error.schema}: ${/^\/collections\/\d+/.exec(error.path)?.[0] ?? error.path}`))].sort();
  const check = async (conformsTo: string[] | undefined, collections: unknown[], document: Json = { links: [] }) => {
    await validator.loadSchemaBasedOnConformance(conformsTo);
    return validator.validateCollections({ ...document, collections });
  };

  for (const version of ['1.0', '1.1', '1.2']) {
    it(`doesn’t hold a Maps collection to EDR ${version}’s schema where the API declares Maps, and does where it doesn’t`, async () => {
      const edrOnly = await check([EDR(version)], [mapCollection()]);
      expect(places(edrOnly)).toEqual([`EDR ${version}: /collections/0`]);
      expect(edrOnly.collectionErrors?.operational_map_server?.length).toBeGreaterThan(0);
      const withMaps = await check([EDR(version), MAPS], [mapCollection()]);
      expect(places(withMaps)).toEqual([]);
      expect(withMaps).toMatchObject({ valid: true, errors: null, collectionErrors: undefined });
    });
  }

  it('holds Polytope’s map collection to Maps’ and Common Part 2’s schemas, and an EDR collection beside it to EDR’s', async () => {
    // Polytope's map collection as it is: before, EDR 1.2's schema found four required properties missing from it
    const asServed = await check(polytope.conformsTo, [mapCollection()]);
    expect(asServed).toMatchObject({ valid: true, errors: null, collectionErrors: undefined });
    expect(asServed.schemaResults).toEqual([
      { schema: 'OGC API EDR Part 1 v1.2', isValid: true },
      { schema: 'OGC API Common Part 2: Collections (v1.0)', isValid: true },
      { schema: 'OGC API Maps Part 1: Core (v1.0)', isValid: true },
    ]);
    // A title that isn't a string, in both. The EDR collection has a map link too, which doesn't make it Maps', and EDR
    // 1.2's custom dimensions, an array, where Maps' extent has an object per dimension
    const map = { ...mapCollection(), title: 5 };
    const edr = { ...edrCollection(), title: 5, links: [MAP_LINK], extent: { ...meteocore.extent, custom: [] } };
    const result = await check(polytope.conformsTo, [map, edr]);
    expect(places(result)).toEqual(['Common 2: /collections/0', 'Common 2: /collections/1', 'EDR 1.2: /collections/1', 'Maps 1: /collections/0']);
    expect(result.schemaResults).toEqual([
      { schema: 'OGC API EDR Part 1 v1.2', isValid: false },
      { schema: 'OGC API Common Part 2: Collections (v1.0)', isValid: false },
      { schema: 'OGC API Maps Part 1: Core (v1.0)', isValid: false },
    ]);
    expect(places({ errors: result.collectionErrors?.operational_map_server ?? null })).toEqual(['Common 2: /collections/0', 'Maps 1: /collections/0']);
    expect(places({ errors: result.collectionErrors?.[meteocore.id] ?? null })).toEqual(['Common 2: /collections/1', 'EDR 1.2: /collections/1']);
  });

  it('holds an items-only collection to Features’ schema and not EDR’s, and an EDR one to EDR’s and not Features’, where the API declares both', async () => {
    const features = { id: 'obs', title: 5, links: [ITEMS], itemType: 'feature' };
    const edr = { ...edrCollection(), itemType: 5 };
    const result = await check([EDR('1.0'), FEATURES], [features, edr]);
    expect(places(result)).toEqual(['Features 1: /collections/0']);
    expect(result.collectionErrors).toEqual({ obs: [expect.objectContaining({ path: '/collections/0/title' })] });
  });

  it('holds a Records catalog to Features’ schema too, and a Features collection to Features’ only', async () => {
    const features = { id: 'obs', title: 5, links: [ITEMS], itemType: 'feature' };
    const catalog = { id: 'catalog', title: 5, links: [], itemType: 'record' };
    const result = await check([FEATURES, RECORDS], [features, catalog]);
    expect(places(result)).toEqual(['Features 1: /collections/0', 'Features 1: /collections/1', 'Records 1: /collections/1']);
  });

  it('holds the document’s own fields and links to every schema', async () => {
    const result = await check(polytope.conformsTo, [mapCollection()], { links: 'nope' });
    expect(places(result)).toEqual(['Common 2: /links', 'EDR 1.2: /links', 'Maps 1: /links']);
    expect(result.collectionErrors).toBeUndefined();
  });

  it('holds a collection served under none of the standards the API declares to every schema, as before', async () => {
    // No items link, no itemType and no map link: on a Features and Maps API, neither's collection
    const neither = { id: 'coverage', title: 5, links: [] };
    const result = await check([FEATURES, MAPS], [neither]);
    expect(places(result)).toEqual(['Features 1: /collections/0', 'Maps 1: /collections/0']);
    expect(places({ errors: result.collectionErrors?.coverage ?? null })).toEqual(['Features 1: /collections/0', 'Maps 1: /collections/0']);
  });

  it('holds a collection it can’t place, as one that isn’t an object, to every schema', async () => {
    const result = await check(polytope.conformsTo, [5, 'nope']);
    expect(places(result)).toEqual(['Common 2: /collections/0', 'Common 2: /collections/1', 'EDR 1.2: /collections/0', 'EDR 1.2: /collections/1',
      'Maps 1: /collections/0', 'Maps 1: /collections/1']);
  });

  it('finds a collection by its place in the list, as one without an id', async () => {
    const edr = edrCollection();
    const map = mapCollection();
    delete edr.id;
    delete map.id;
    const result = await check(polytope.conformsTo, [edr, map]);
    expect(places(result)).toEqual(['Common 2: /collections/0', 'Common 2: /collections/1', 'EDR 1.2: /collections/0', 'Maps 1: /collections/1']);
    expect(result.collectionErrors).toBeUndefined();
  });

  // Where the API declares no standard the app has a schema for, EDR 1.1's is assumed, and holds every collection
  it('holds every collection to the schema assumed, as before', async () => {
    for (const conformsTo of [undefined, [`${OGC}/ogcapi-tiles-1/1.0/conf/core`]]) {
      const result = await check(conformsTo, [mapCollection()]);
      expect(places(result), String(conformsTo)).toEqual(['EDR 1.1 assumed: /collections/0']);
      expect(result.collectionErrors?.operational_map_server?.length).toBeGreaterThan(0);
    }
  });
});

describe('SchemaValidator: EDR 1.0.1’s and 1.1’s temporal values, by their own description over their format', () => {
  const VALUES = '/collections/0/extent/temporal/values';
  const withValues = (values: unknown[]) => {
    const collection = copy(meteocore) as Json;
    collection.extent.temporal.values = values;
    return { links: [], collections: [collection] };
  };
  const valueFindings = async (version: string) => {
    await validator.loadSchemaBasedOnConformance([`http://www.opengis.net/spec/ogcapi-edr-1/${version}/conf/core`]);
    const result = await validator.validateCollections(withValues(['R80/2026-12-10T18:00:00Z/PT1H', '2026-12-10 18:00', '2020-11-12T12:15Z', '2026-12-10T18:00:00Z']));
    return (result.errors ?? []).filter(error => error.path?.startsWith(VALUES)).map(error => [error.path, error.severity ?? 'error', error.message]);
  };
  const fault = { '1.0': "EDR 1.0.1's schema (the 1.0 corrigendum)", '1.1': "EDR 1.1's schema" };

  for (const version of ['1.0', '1.1'] as const) {
    it(`notes a value in a form the ${version} schema’s description gives, and keeps the error on anything else`, async () => {
      expect(await valueFindings(version)).toEqual([
        [`${VALUES}/0`, 'info', `${VALUES}/0: "R80/2026-12-10T18:00:00Z/PT1H" is a repeating interval, as the schema's own description and examples give these values, though its format says date-time. That's a fault of ${fault[version]}, not of the server: EDR 1.2 dropped the format.`],
        [`${VALUES}/1`, 'error', `${VALUES}/1: must match format "date-time"`],
        [`${VALUES}/2`, 'info', `${VALUES}/2: "2020-11-12T12:15Z" is a time without seconds, as the schema's own description and examples give these values, though its format says date-time. That's a fault of ${fault[version]}, not of the server: EDR 1.2 dropped the format.`],
      ]);
    });
  }

  it('keeps the error on a time without seconds elsewhere, where the format is the schema’s word', async () => {
    await validator.loadSchemaBasedOnConformance(['http://www.opengis.net/spec/ogcapi-edr-1/1.0/conf/core']);
    const collection = copy(meteocore) as Json;
    collection.extent.temporal.interval = [['2020-11-12T12:15Z', null]];
    const result = await validator.validateCollections({ links: [], collections: [collection] });
    const INTERVAL = '/collections/0/extent/temporal/interval/0/0';
    expect((result.errors ?? []).filter(error => error.path === INTERVAL).map(error => [error.severity ?? 'error', error.message]))
      .toEqual([['error', `${INTERVAL}: must match format "date-time"`]]);
  });

  it('finds nothing in them against 1.2, which has no format', async () => {
    expect(await valueFindings('1.2')).toEqual([]);
  });

  it('says the 1.0 schemas are the 1.0.1 corrigendum’s, and counts a note against no collection', async () => {
    await validator.loadSchemaBasedOnConformance(['http://www.opengis.net/spec/ogcapi-edr-1/1.0/conf/core']);
    const result = await validator.validateCollections(withValues(['R80/2026-12-10T18:00:00Z/PT1H']));
    const notes = (result.errors ?? []).filter(error => error.path?.startsWith(VALUES));
    expect(notes.map(note => note.schema)).toEqual(['OGC API EDR Part 1 v1.0 (1.0.1 corrigendum schemas)']);
    expect(notes.some(isProblem)).toBe(false);
  });
});

describe('SchemaValidator: EDR 1.0’s bbox, as 1.0.0 had it rather than the 1.0.1 corrigendum', () => {
  it('takes four or six numbers and nothing else', async () => {
    await validator.loadSchemaBasedOnConformance(['http://www.opengis.net/spec/ogcapi-edr-1/1.0/conf/core']);
    const bboxFindings = async (bbox: number[][]) => {
      const collection = copy(meteocore) as Json;
      collection.extent.spatial.bbox = bbox;
      const result = await validator.validateCollections({ links: [], collections: [collection] });
      return (result.errors ?? []).filter(error => error.path?.startsWith('/collections/0/extent/spatial/bbox')).length;
    };
    expect(await bboxFindings([[19, 59, 32, 71]])).toBe(0);
    expect(await bboxFindings([[19, 59, 0, 32, 71, 1000]])).toBe(0);
    expect(await bboxFindings([[19, 59, 32, 71, 1]])).toBeGreaterThan(0);
  });
});

describe('SchemaValidator: conformance classes it can’t read, and what they left unchecked', () => {
  const OGC = 'http://www.opengis.net/spec';
  const findingsFor = async (conformsTo: string[]) => {
    await validator.loadSchemaBasedOnConformance(conformsTo);
    return validator.conformanceClassFindings(conformsTo).map(finding => finding.message);
  };

  it('says KNMI’s Common Part 1 core left Common Part 1 unchecked, beside the EDR it does declare', async () => {
    const knmi = [`${OGC}/ogcapi-edr-1/1.0/conf/core`, `${OGC}/ogcapi-common-1/1.0.conf/core`, `${OGC}/ogcapi-common-2/1.0/conf/collections`, `${OGC}/ogcapi-edr-1/1.0/conf/geojson`];
    expect(await findingsFor(knmi)).toEqual([
      `"${OGC}/ogcapi-common-1/1.0.conf/core" isn't a conformance class: OGC API Common Part 1's are …/ogcapi-common-1/{version}/conf/{class}. So no OGC API Common Part 1 schema checked this API.`,
    ]);
  });

  it('says no EDR schema checked an API whose only EDR core is a corrigendum’s, where Common Part 2’s was read', async () => {
    const found = await findingsFor([`${OGC}/ogcapi-edr-1/1.0.1/conf/core`, `${OGC}/ogcapi-common-2/1.0/conf/collections`]);
    expect(found).toHaveLength(1);
    expect(found[0].endsWith('…/ogcapi-edr-1/1.0/conf/core. So no OGC API EDR Part 1 schema checked this API.')).toBe(true);
  });

  it('says EDR 1.1 was assumed where nothing at all could be read', async () => {
    const found = await findingsFor([`${OGC}/ogcapi-edr-1/1.0.1/conf/core`]);
    expect(found).toHaveLength(1);
    expect(found[0].endsWith('So this API was checked against OGC API EDR Part 1 v1.1, assumed.')).toBe(true);
  });

  it('says no more than the class where the standard was checked by another', async () => {
    const uri = 'https://www.opengis.net/spec/ogcapi-edr-1/1.2/req/oas31';
    expect(await findingsFor(['https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core', uri])).toEqual([
      `"${uri}" is a requirements class (/req/), not a conformance class (/conf/), which is what conformsTo lists.`,
    ]);
  });
});

describe('SchemaValidator: a collection’s own document, against what its entry in the list is held to', () => {
  const OGC = 'http://www.opengis.net/spec';
  const read = (path: string) => JSON.parse(readFileSync(join('public/schemas/individual', path), 'utf8'));
  const outcome = (result: { errors: Json[] | null; schemaResults?: unknown }) => ({
    schemaResults: result.schemaResults,
    found: (result.errors ?? []).map(error => [error.schema, error.path, error.severity ?? 'error', error.section]),
  });

  it('takes a collections schema’s part for one collection, through Records’ allOf, and none from Features Part 2’s', () => {
    const edr = read('edr-p1-v1.2/collections.json');
    expect(entrySchemaOf(edr)).toBe(edr.properties.collections.items);
    const records = entrySchemaOf(read('records-p1-v1.0/catalogs.json'));
    expect((records?.allOf as unknown[] | undefined)?.length).toBeGreaterThan(0);
    expect(entrySchemaOf(read('features-p2-v1.0/collections.json'))).toBeNull();
    // Nor from an allOf with no part for one, which would hold a collection to nothing
    expect(entrySchemaOf({ allOf: [{ properties: { crs: { type: 'array' } } }] })).toBeNull();
    expect(entrySchemaOf(undefined)).toBeNull();
  });

  it('holds Polytope’s map collection to Common Part 2’s and Maps’ schemas, and MeteoCore’s EDR one to EDR’s', async () => {
    await validator.loadSchemaBasedOnConformance(polytope.conformsTo);
    expect(outcome(await validator.validateCollection(copy(polytope.collections[0])))).toEqual({
      schemaResults: [{ schema: 'OGC API Common Part 2: Collections (v1.0)', isValid: true }, { schema: 'OGC API Maps Part 1: Core (v1.0)', isValid: true }],
      found: [],
    });
    const edr = await validator.validateCollection({ ...copy(meteocore), title: 5 });
    expect(edr.schemaResults).toEqual([{ schema: 'OGC API EDR Part 1 v1.2', isValid: false }, { schema: 'OGC API Common Part 2: Collections (v1.0)', isValid: false }]);
    expect(edr.errors?.filter(isProblem).map(error => [error.schema, error.path, error.rule])).toEqual([
      ['OGC API EDR Part 1 v1.2', '/title', EDR12.collectionSuccessB],
      ['OGC API Common Part 2: Collections (v1.0)', '/title', undefined],
    ]);
  });

  it('rates its findings as the list’s, by their place in the collection: EDR 1.1’s temporal values and 1.2’s variables', async () => {
    const collection = copy(meteocore) as Json;
    collection.extent.temporal.values = ['R80/2026-12-10T18:00:00Z/PT1H'];
    await validator.loadSchemaBasedOnConformance([`${OGC}/ogcapi-edr-1/1.1/conf/core`]);
    const v11 = await validator.validateCollection(collection);
    expect(v11.errors?.find(error => error.path === '/extent/temporal/values/0')).toMatchObject({ severity: 'info', section: 'Collection', rule: EDR11.collectionSuccessB });
    expect(v11.valid).toBe(true);
    delete collection.data_queries.position.link.variables.title;
    await validator.loadSchemaBasedOnConformance([`${OGC}/ogcapi-edr-1/1.2/conf/core`]);
    const v12 = await validator.validateCollection(collection);
    expect(v12.errors?.map(error => [error.path, error.severity])).toEqual([['/data_queries/position/link/variables', 'info']]);
    expect(v12.valid).toBe(true);
  });

  it('cites Maps for a dimension’s extent, Features 1 for a Features collection and Records for a catalog', async () => {
    await validator.loadSchemaBasedOnConformance([`${OGC}/ogcapi-maps-1/1.0/conf/core`]);
    const map = await validator.validateCollection({ id: 'm', links: [], extent: { temporalResolution: [], temporal: { interval: 'nope' } } });
    const cited = (rule: unknown) => (rule === MAPS1.additionalDimensions ? 'Maps' : String(rule));
    expect([...new Set(map.errors?.map(error => `${String(error.path).split('/').slice(0, 3).join('/')} ${cited(error.rule)}`))].sort())
      .toEqual(['/extent/temporal undefined', '/extent/temporalResolution Maps']);
    await validator.loadSchemaBasedOnConformance([`${OGC}/ogcapi-features-1/1.0/conf/core`]);
    const features = await validator.validateCollection({ id: 'f', links: [], title: 5 });
    expect(features.errors?.map(error => error.rule)).toEqual([FEATURES1.collectionSuccessB]);
    await validator.loadSchemaBasedOnConformance([`${OGC}/ogcapi-records-1/1.0/conf/core`]);
    const catalog = await validator.validateCollection({ id: 'c', links: [] });
    expect(catalog.errors?.length).toBeGreaterThan(0);
    expect(new Set(catalog.errors?.map(error => error.rule))).toEqual(new Set([RECORDS1.catalogResponseA]));
  });

  it('makes issues of what the assumed schema finds, as the list’s', async () => {
    await validator.loadSchemaBasedOnConformance(undefined);
    const result = await validator.validateCollection({ id: 'x', links: [] });
    expect(result.schemaResults).toEqual([{ schema: 'OGC API EDR Part 1 v1.1 (not declared: assumed)', isValid: false }]);
    expect(result.errors!.length).toBeGreaterThan(0);
    expect(result.errors!.every(error => error.severity === 'warning')).toBe(true);
  });

  it('holds any collection to the assumed schema, as the list’s, though the classes it can’t place would make it a Features one', async () => {
    await validator.loadSchemaBasedOnConformance([`${OGC}/ogcapi-features-1/1.0/conf/geojson`]);
    const result = await validator.validateCollection({ id: 'x', links: [{ href: 'https://a.example/collections/x/items', rel: 'items' }] });
    expect(result.schemaResults).toEqual([{ schema: 'OGC API EDR Part 1 v1.1 (not declared: assumed)', isValid: false }]);
  });

  it('checks nothing against a schema with no part for a collection', async () => {
    await validator.loadSchemaBasedOnConformance([`${OGC}/ogcapi-features-2/1.0/conf/crs`]);
    expect(await validator.validateCollection({ id: 'x', links: [] })).toEqual({ valid: true, errors: null, schemaResults: undefined });
  });

  it('gives each schema’s rule for each document, by the name its results have', async () => {
    await validator.loadSchemaBasedOnConformance([`${OGC}/ogcapi-edr-1/1.1/conf/core`]);
    expect(validator.ruleOf('OGC API EDR Part 1 v1.1', 'collection')).toBe(EDR11.collectionSuccessB);
    expect(validator.ruleOf('OGC API Common Part 2: Collections (v1.0)', 'collection')).toBeUndefined();
  });
});
