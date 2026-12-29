import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import axios from 'axios';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getCollections, landingUrlOf } from './client';
import SchemaValidator from '../SchemaValidator';
import type { AuthCredentials } from '../types/api';
import { tally } from '../validation/severity';
import { apiResources, documentChecks, type ApiResource } from '../overview/apiResources';
import { checkedAgainst } from '../validation/checkedAgainst';
import { causesOf } from '../validation/causes';
import { COMMON1, EDR, EDR11, EDR12, FEATURES1, MAPS1 } from '../standards';
import meteogate from './__fixtures__/meteogate-climate.json';
import vedur from '../validation/__fixtures__/vedur-collection-10min.json';

const MG = 'https://api.meteogate.eu/eu-eumetnet-climate-observations/v1';
type Responses = Record<string, unknown>;

// Serve the given responses by URL; anything else is a 404
const serve = (responses: Responses) => vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
  if (!(url in responses)) throw Object.assign(new Error(`Request failed with status code 404: ${url}`), { response: { headers: {}, statusText: 'Not Found', status: 404 } });
  return { data: responses[url], status: 200, headers: {}, request: { responseURL: url } };
});

// Schemas come from the app's public directory
beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(join('public', url), 'utf8')));
});
afterAll(() => vi.unstubAllGlobals());
afterEach(() => vi.restoreAllMocks());

// The recorded responses with the landing page at {root}/, where the client asks first
const atRoot = (responses: Responses, root: string): Responses =>
  Object.fromEntries(Object.entries(responses).map(([url, body]) => [url === `${root}?f=json` ? `${root}/?f=json` : url, body]));

const titles = (errors: { title?: string; severity?: string }[] | null | undefined) =>
  (errors ?? []).map(error => `${error.severity ?? 'error'}: ${error.title}`);

describe('getCollections', () => {
  it('uses a conformance link misfiled as data, and the collections from /collections (Meteogate)', async () => {
    const get = serve(atRoot(meteogate as Responses, MG));
    const result = await getCollections(MG);

    expect(result.collections.map(collection => collection.id)).toEqual(['nl-daily']);
    // The conformance declaration is fetched once, as conformance, not tried as a collections list
    expect(get.mock.calls.map(([url]) => url)).toEqual([`${MG}/?f=json`, `${MG}/conformance?f=json`, `${MG}/collections?f=json`]);

    // No rel="conformance" link breaks root-success B, as no link at all does: an error, said once
    const problems = titles(result.validation.errors);
    expect(problems).toContain('error: Conformance linked as data');
    expect(problems).not.toContain('error: Conformance link missing');
    expect(problems.some(problem => problem.endsWith('Multiple data links'))).toBe(false);
    expect(result.validation.errors?.find(error => error.title === 'Conformance linked as data')?.message)
      .toBe(`The landing page links its conformance declaration (${MG}/conformance) as rel="data" and has no rel="conformance" link. It was used as the conformance link.`);
    expect(result.validation.conformanceValidation?.isValid).toBe(true);
  });

  // OpenApiProvider tries each in turn, and reads the first that loads
  it('gives every link to an API definition, best first: Meteogate’s document before its web page', async () => {
    serve(atRoot(meteogate as Responses, MG));
    const { serviceDescLinks } = await getCollections(MG);
    expect(serviceDescLinks?.map(link => link.href)).toEqual([`${MG}/openapi.json`, `${MG}/docs`]);
  });

  it('counts a link the load worked around toward the service’s verdict where it’s a problem, and a note not', async () => {
    // Its collection with keywords, which it has none of: nothing found of its fields
    const list = (meteogate as Responses)[`${MG}/collections?f=json`] as { collections: object[] };
    const keyworded = { ...(meteogate as Responses), [`${MG}/collections?f=json`]: { ...list, collections: list.collections.map(each => ({ ...each, keywords: ['observations'] })) } };
    serve(atRoot(keyworded, MG));
    const { validation } = await getCollections(MG);
    // Every section passes, and the landing page links its conformance as data, an error in no section
    const sections = [validation.landingPageValidation, validation.collectionsValidation, validation.conformanceValidation];
    expect(sections.map(section => section?.isValid)).toEqual([true, true, true]);
    expect(validation.errors?.filter(error => error.severity !== 'info').map(error => `${error.section}: ${error.title}`)).toEqual(['conformance: Conformance linked as data']);
    expect(validation.isValid).toBe(false);

    // The list linked twice as data, with a conformance link: a note of what the app did, which leaves it valid
    const landing = { links: [{ rel: 'data', href: `${MG}/collections` }, { rel: 'data', href: `${MG}/collections/` }, { rel: 'conformance', href: `${MG}/conformance` }] };
    serve({ ...keyworded, [`${MG}/?f=json`]: landing });
    const noted = await getCollections(MG);
    expect(noted.validation.errors?.find(error => error.title === 'Multiple data links')?.severity).toBe('info');
    const all = [noted.validation.landingPageValidation, noted.validation.collectionsValidation, noted.validation.conformanceValidation];
    expect(all.map(section => section?.isValid)).toEqual([true, true, true]);
    expect(noted.validation.isValid).toBe(true);
  });

  it('cites the rule a finding rests on: Meteogate’s conformance linked as data', async () => {
    serve(meteogate as Responses);
    const { validation } = await getCollections(MG);
    expect(validation.errors?.find(error => error.title === 'Conformance linked as data')?.rule).toEqual([EDR.rootConformanceLink, COMMON1.rootConformanceLink, FEATURES1.rootSuccessB]);
  });

  it('cites a schema’s findings by the requirement its schema is, in the version declared', async () => {
    const API = 'https://edr12.example/edr';
    const declares = (version: string) => serve({
      [`${API}?f=json`]: { links: [{ rel: 'data', href: `${API}/collections` }, { rel: 'conformance', href: `${API}/conformance` }] },
      [`${API}/conformance?f=json`]: { conformsTo: [`https://www.opengis.net/spec/ogcapi-edr-1/${version}/conf/core`] },
      [`${API}/collections?f=json`]: { links: [], collections: [{ id: 'one', links: [] }] },
    });
    for (const [version, schema, rule] of [['1.2', 'OGC API EDR Part 1 v1.2', EDR12.collectionsSuccessB], ['1.1', 'OGC API EDR Part 1 v1.1', EDR11.collectionsSuccessB]] as const) {
      declares(version);
      const { validation } = await getCollections(API);
      const found = validation.errors?.filter(error => error.schema === schema && error.section === 'Collections') ?? [];
      expect(found.length, version).toBeGreaterThan(0);
      expect(found.every(error => error.rule === rule), version).toBe(true);
      // As the collection's Checks show them, beside its field checks' own
      expect(validation.collectionErrors?.one?.filter(error => error.schema === schema).every(error => error.rule === rule), version).toBe(true);
      vi.restoreAllMocks();
    }
  });

  it('checks each entry’s fields on the list in hand, after its schemas, saying each fault once and asking for nothing more', async () => {
    const API = 'https://edr12.example/edr';
    const get = serve({
      [`${API}/?f=json`]: { links: [{ rel: 'data', href: `${API}/collections` }, { rel: 'conformance', href: `${API}/conformance` }] },
      [`${API}/conformance?f=json`]: { conformsTo: ['https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core'] },
      [`${API}/collections?f=json`]: { links: [], collections: [{ id: 'one', links: [] }] },
    });
    const { validation } = await getCollections(API);
    // Never its own document, /collections/one
    expect(get.mock.calls.map(([url]) => url)).toEqual([`${API}/?f=json`, `${API}/conformance?f=json`, `${API}/collections?f=json`]);
    const fields = (validation.errors ?? []).filter(error => error.check?.startsWith('fields.'));
    // What the schema didn't find: the SHOULDs. What it found missing (extent, crs, …) is its, once
    expect(fields.map(error => [error.title, error.severity, error.path, error.collectionId])).toEqual([
      ['No title', 'warning', '/collections/0', 'one'], ['No description', 'warning', '/collections/0', 'one'], ['No keywords', 'warning', '/collections/0', 'one'],
    ]);
    expect(validation.errors?.filter(error => error.member === 'extent' || error.check === 'fields.extent').map(error => error.check)).toEqual(['schema.required']);
    // In the list's section, after its schema's findings, and in the collection's entry, as its row counts it
    const list = validation.collectionsValidation!.errors!;
    expect(list.slice(-3)).toEqual(fields);
    expect(validation.collectionErrors?.one?.slice(-3)).toEqual(fields);
    expect(causesOf(validation.errors).filter(cause => cause.check?.startsWith('fields.')).map(cause => cause.document)).toEqual(['collectionEntry', 'collectionEntry', 'collectionEntry']);
  });

  // Vedur's 10min, which its schema passes, given keywords: the list's only fault is the second's missing description
  it('checks every entry’s fields, not only the first, and a fault they find makes the list not valid', async () => {
    const API = 'https://edr11.example/edr';
    const one = { ...vedur, keywords: ['weather'] };
    const { description: _description, ...two } = { ...one, id: 'two' };
    serve({
      [`${API}/?f=json`]: { links: [{ rel: 'data', href: `${API}/collections` }, { rel: 'conformance', href: `${API}/conformance` }] },
      [`${API}/conformance?f=json`]: { conformsTo: ['http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core'] },
      [`${API}/collections?f=json`]: { links: [{ rel: 'self', href: `${API}/collections` }], collections: [one, two] },
    });
    const { validation } = await getCollections(API);
    const list = validation.collectionsValidation!;
    expect(list.errors?.filter(error => !error.check?.startsWith('fields.') && (error.severity ?? 'error') !== 'info' && error.severity !== 'pass')).toEqual([]);
    expect(list.errors?.filter(error => error.check?.startsWith('fields.')).map(error => [error.title, error.path, error.collectionId]))
      .toEqual([['No description', '/collections/1', 'two']]);
    // In the second's entry, as its row counts it, and nothing of the fields in the first's
    expect(validation.collectionErrors?.two?.filter(error => error.check?.startsWith('fields.')).map(error => error.title)).toEqual(['No description']);
    expect(validation.collectionErrors?.[vedur.id]?.some(error => error.check?.startsWith('fields.')) ?? false).toBe(false);
    expect(list.isValid).toBe(false);
  });

  it('says which declared class it couldn’t read, with the conformance findings (KNMI’s Common Part 1 core)', async () => {
    const API = 'https://edr10.example/edr';
    const typo = 'http://www.opengis.net/spec/ogcapi-common-1/1.0.conf/core';
    serve({
      [`${API}/?f=json`]: { links: [{ rel: 'data', href: `${API}/collections` }, { rel: 'conformance', href: `${API}/conformance` }] },
      [`${API}/conformance?f=json`]: { conformsTo: ['http://www.opengis.net/spec/ogcapi-edr-1/1.0/conf/core', typo] },
      [`${API}/collections?f=json`]: { links: [], collections: [] },
    });
    const { validation } = await getCollections(API);
    const found = validation.errors?.filter(error => error.title === 'Unknown conformance class') ?? [];
    expect(found.map(error => [error.section, error.severity])).toEqual([['conformance', 'warning']]);
    expect(found[0].message.startsWith(`"${typo}" isn't a conformance class`)).toBe(true);
    // Read against what loaded: EDR 1.0's schemas did, Common Part 1's didn't
    expect(validation.collectionsValidation?.schemaResults?.map(result => result.schema)).toEqual(['OGC API EDR Part 1 v1.0 (1.0.1 corrigendum schemas)']);
    expect(found[0].message.endsWith('So no OGC API Common Part 1 schema checked this API.')).toBe(true);
    // The conformance's own findings, which its verdict and the API's count
    expect(validation.conformanceValidation?.errors?.filter(error => error.title === 'Unknown conformance class')).toHaveLength(1);
    expect(validation.conformanceValidation?.isValid).toBe(false);
    expect(validation.isValid).toBe(false);
  });

  it('counts a class it couldn’t read as no problem of the conformance where it’s the app’s own notice', async () => {
    const API = 'https://edr13.example/edr';
    serve({
      [`${API}/?f=json`]: { links: [{ rel: 'data', href: `${API}/collections` }, { rel: 'conformance', href: `${API}/conformance` }] },
      [`${API}/conformance?f=json`]: { conformsTo: ['http://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core', 'http://www.opengis.net/spec/ogcapi-edr-1/1.3/conf/core'] },
      [`${API}/collections?f=json`]: { links: [], collections: [] },
    });
    const { validation } = await getCollections(API);
    expect(validation.conformanceValidation?.errors?.map(error => [error.title, error.source])).toEqual([['Unknown conformance class', 'app']]);
    expect(validation.conformanceValidation?.isValid).toBe(true);
  });

  it('moves on from a data link that answers without a collections list', async () => {
    const landing = { links: [{ rel: 'data', href: `${MG}/other` }, { rel: 'data', href: `${MG}/collections` }] };
    serve({ [`${MG}/?f=json`]: landing, [`${MG}/other?f=json`]: { hello: 'world' }, [`${MG}/collections?f=json`]: meteogate[`${MG}/collections?f=json`] });
    const result = await getCollections(MG);

    expect(result.collections.map(collection => collection.id)).toEqual(['nl-daily']);
    // The landing page links "at least" /collections as data, so more break nothing: a note of what the app did
    const multiple = result.validation.errors?.find(error => error.title === 'Multiple data links');
    expect(multiple?.severity).toBe('info');
    expect(multiple?.message).toContain(`The collections came from ${MG}/collections.`);
  });

  it('says so when no data link gives a collections list', async () => {
    serve({ [`${MG}/?f=json`]: { links: [{ rel: 'data', href: `${MG}/other` }] }, [`${MG}/other?f=json`]: { hello: 'world' } });
    const result = await getCollections(MG);

    expect(result.collections).toEqual([]);
    expect(result.validation.errors?.find(error => error.title === 'No collections list')?.message)
      .toBe(`${MG}/other answered without a "collections" array, so no collections can be listed.`);
    expect(result.validation.errors?.find(error => error.title === 'No collections list')?.rule).toEqual([EDR.collectionsSuccessB, FEATURES1.collectionsSuccessB]);
    // No conformance link either: EDR's root-success B and Common's name it
    expect(result.validation.errors?.find(error => error.title === 'Conformance link missing')?.rule).toEqual([EDR.rootConformanceLink, COMMON1.rootConformanceLink, FEATURES1.rootSuccessB]);
  });

  it('cites the landing page’s /collections link where it has none', async () => {
    serve({ [`${MG}?f=json`]: { links: [] }, [`${MG}/collections?f=json`]: meteogate[`${MG}/collections?f=json`] });
    const result = await getCollections(MG);
    expect(result.validation.errors?.find(error => error.title === 'Collections link missing')?.rule).toEqual([EDR.rootDataLink, FEATURES1.rootSuccessB]);
    serve({ [`${MG}?f=json`]: {}, [`${MG}/collections?f=json`]: meteogate[`${MG}/collections?f=json`] });
    const bare = await getCollections(MG);
    expect(bare.validation.errors?.find(error => error.message.startsWith('Landing page has no links array'))?.rule).toEqual([EDR.rootSuccessB, FEATURES1.rootSuccessB]);
  });

  it('cites a 200 for a conformance declaration not found', async () => {
    const landing = { links: [{ rel: 'data', href: `${MG}/collections` }, { rel: 'conformance', href: `${MG}/conformance` }] };
    serve({ [`${MG}?f=json`]: landing, [`${MG}/collections?f=json`]: meteogate[`${MG}/collections?f=json`] });
    const result = await getCollections(MG);
    expect(result.validation.errors?.find(error => error.title === 'Conformance not found')?.rule).toEqual([EDR.conformanceSuccessA, FEATURES1.conformanceSuccessA]);
  });

  it("asks for the landing page at {root}/, as OGC API Common has it, and from there on as before", async () => {
    // KNMI answers 404 at https://geoservices.knmi.nl/edr and 200 at …/edr/, which a link's root, worked out without
    // the slash, missed
    const get = serve(atRoot(meteogate as Responses, MG));
    const result = await getCollections(MG);
    expect(get.mock.calls[0][0]).toBe(`${MG}/?f=json`);
    expect(result.landingPageUrl).toBe(`${MG}/?f=json`);
    expect(titles(result.validation.errors).some(title => title.endsWith('Landing page not at {root}/'))).toBe(false);
  });

  // EDR's and Features' /req/core/root-op A, "The server SHALL support the HTTP GET operation at the path /", and
  // Common's, on "the URI {root}/": an error, citing all three
  it('reads it from the root as given when {root}/ answers 404, and makes an error of it', async () => {
    const get = serve(meteogate as Responses);
    const result = await getCollections(MG);
    expect(result.collections.map(collection => collection.id)).toEqual(['nl-daily']);
    expect(get.mock.calls.map(([url]) => url).slice(0, 2)).toEqual([`${MG}/?f=json`, `${MG}?f=json`]);
    expect(result.landingPageUrl).toBe(`${MG}?f=json`);
    const found = result.validation.errors?.find(error => error.title === 'Landing page not at {root}/');
    expect(found?.severity).toBe('error');
    expect(found?.message).toBe(`${MG}/?f=json answered 404, so the landing page was read from ${MG}?f=json. OGC API puts it at {root}/, with the slash.`);
    expect(found?.rule).toEqual([EDR.rootOpA, FEATURES1.rootOpA, COMMON1.rootOpA]);
  });

  it('makes an issue of CORS and of a link after the landing page that gets no answer, and notes the rest', async () => {
    const landing = { links: [{ rel: 'data', href: `${MG}/collections` }, { rel: 'conformance', href: `${MG}/conformance` }] };
    const failing = (failure: Error) => vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url === `${MG}/?f=json`) return { status: 200, data: landing, headers: {}, request: { responseURL: url } };
      throw failure;
    });
    const network = Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', config: { url: `${MG}/conformance?f=json` } });
    failing(network);
    const unreached = await getCollections(MG);
    // A browser can't tell CORS from a server that's down: once the landing page answered, the server's to fix
    expect(titles(unreached.validation.errors)).toEqual(expect.arrayContaining(['warning: Collections unreachable', 'warning: Conformance unreachable']));
    vi.restoreAllMocks();
    failing(Object.assign(new Error('Request failed with status code 401'), { config: { url: `${MG}/collections?f=json` } }));
    expect(titles((await getCollections(MG)).validation.errors)).toContain('info: Collections authentication error');
    vi.restoreAllMocks();
    // The landing page itself: maybe the user's network or address
    vi.spyOn(axios, 'get').mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', config: { url: `${MG}/?f=json` } }));
    expect(titles((await getCollections(MG)).validation.errors)).toEqual(['info: Connection failed']);
    vi.restoreAllMocks();
    vi.spyOn(axios, 'get').mockRejectedValue(Object.assign(new Error('CORS: no Access-Control-Allow-Origin'), { config: { url: `${MG}/?f=json` } }));
    expect((await getCollections(MG)).validation.errors?.[0]).toMatchObject({ title: 'CORS error', severity: 'warning', rule: [EDR.crossOrigin, FEATURES1.crossOrigin] });
  });

  it('asks once for a root that ends in a slash', async () => {
    const get = serve({});
    await getCollections(`${MG}/`);
    expect(get.mock.calls.map(([url]) => url)).toEqual([`${MG}/?f=json`]);
  });
});

// A check that throws is the app's own fault: the section wasn't checked, which says nothing of the server either way
describe('getCollections when a check throws', () => {
  const API = 'https://edr14.example/edr';
  const responses = {
    [`${API}/?f=json`]: { links: [{ rel: 'data', href: `${API}/collections` }, { rel: 'conformance', href: `${API}/conformance` }] },
    [`${API}/conformance?f=json`]: { conformsTo: ['http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core'] },
    [`${API}/collections?f=json`]: { links: [], collections: [] },
  };

  it.each([
    ['validateLandingPage', 'landingPageValidation', 'landingPage', 'landing page', "The landing page couldn't be checked: schema blew up"],
    ['validateCollections', 'collectionsValidation', 'collections', 'collections', "The list of collections couldn't be checked: schema blew up"],
    ['validateConformance', 'conformanceValidation', 'conformance', 'conformance', "The conformance declaration couldn't be checked: schema blew up"],
  ] as const)('%s: says so, as the app’s own fault, counted for nothing', async (method, key, document, section, message) => {
    serve(responses);
    const clean = (await getCollections(API)).validation;
    expect(clean[key]?.errors ?? []).toEqual([]);

    serve(responses);
    vi.spyOn(SchemaValidator.prototype, method).mockRejectedValue(new Error('schema blew up'));
    const { validation } = await getCollections(API);
    expect(validation[key]?.errors).toEqual([{ check: 'app.not-checked', message, section, type: 'unknown', severity: 'info', source: 'app' }]);
    // Among the causes of its document, where the popover, the strip and the panel find it, as no problem: not checked
    const checks = documentChecks(causesOf(validation.errors), document);
    expect(checks.causes.flatMap(cause => cause.findings).map(finding => finding.message)).toEqual([message]);
    expect(checks.checked).toBe(false);
    expect(tally(validation.errors)).toEqual({ problems: 0, errors: 0, notes: 0 });
    // The service's verdict and every other section are as they were
    expect(validation.isValid).toBe(clean.isValid);
    for (const other of ['landingPageValidation', 'collectionsValidation', 'conformanceValidation'] as const) {
      if (other !== key) expect(validation[other]).toEqual(clean[other]);
    }
  });
});

// What a load says, as the strip's cells and the checks' footer say it
describe('getCollections, on the strip', () => {
  const API = 'https://edr15.example/edr';
  const fromPublic = async (url: string) => new Response(readFileSync(join('public', url), 'utf8'));
  const cellsOf = async () => {
    const { validation, captured, conformsTo, collections } = await getCollections(API);
    const cells = apiResources({
      apiUrl: API, loading: false, captured: captured ?? {}, conformsTo: conformsTo ?? null, collectionCount: collections.length,
      openApi: { status: 'none', url: null, description: null, captured: null }, validation,
    });
    return { validation, cell: (key: ApiResource['key']) => cells.find(each => each.key === key)! };
  };
  const conformance = { [`${API}/conformance?f=json`]: { conformsTo: ['http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core'] } };
  const collections = { [`${API}/collections?f=json`]: { links: [], collections: [] } };

  it('counts a landing page with no data link on the Landing page cell, where its fix goes, and not on the list’s', async () => {
    serve({ [`${API}/?f=json`]: { links: [{ rel: 'conformance', href: `${API}/conformance` }] }, ...conformance, ...collections });
    const { cell } = await cellsOf();
    expect(cell('landingPage')).toMatchObject({ issues: { problems: 1, errors: 1 }, note: null });
    expect(cell('landingPage').findings.map(finding => finding.title)).toEqual(['Collections link missing']);
    expect(cell('collections').findings.map(finding => finding.title)).not.toContain('Collections link missing');
    expect(cell('collections').issues?.problems).toBe(0);
  });

  it('no schema: the load’s three cells not checked, nothing counted, and nothing said to be checked against', async () => {
    serve({ [`${API}/?f=json`]: { links: [{ rel: 'data', href: `${API}/collections` }, { rel: 'conformance', href: `${API}/conformance` }] }, ...conformance, ...collections });
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    try {
      const { validation, cell } = await cellsOf();
      for (const key of ['landingPage', 'conformance', 'collections'] as const) expect(cell(key), key).toMatchObject({ note: 'not checked', issues: null });
      expect(tally(validation.errors)).toEqual({ problems: 0, errors: 0, notes: 0 });
      expect(checkedAgainst(validation)).toBeNull();
    } finally {
      vi.stubGlobal('fetch', fromPublic);
    }
  });
});

describe('landingUrlOf', () => {
  it('is {root}/ with f=json, or the root as given, keeping what the root asks with', () => {
    expect(landingUrlOf('https://geoservices.knmi.nl/edr', true)).toBe('https://geoservices.knmi.nl/edr/?f=json');
    expect(landingUrlOf('https://geoservices.knmi.nl/edr', false)).toBe('https://geoservices.knmi.nl/edr?f=json');
    expect(landingUrlOf('https://geoservices.knmi.nl/edr/', true)).toBe('https://geoservices.knmi.nl/edr/?f=json');
    expect(landingUrlOf('https://api.test/edr?f=html&key=1', true)).toBe('https://api.test/edr/?f=html&key=1');
    expect(landingUrlOf('https://api.test', true)).toBe(landingUrlOf('https://api.test', false));
  });
});

describe('getCollections when a request fails', () => {
  // The first request goes to {root}/; only a 404 there is tried again without the slash
  const LANDING = `${MG}/?f=json`;
  const COLLECTIONS = `${MG}/collections?f=json`;

  // The landing page answers unless it is the URL that fails; the failing URL throws like axios does
  const failAt = (failingUrl: string, error: Error) => vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
    if (url === failingUrl) throw Object.assign(error, { config: { url } });
    if (url === LANDING) return { data: { links: [{ rel: 'data', href: `${MG}/collections` }] }, status: 200, headers: {}, request: { responseURL: url } };
    throw new Error(`unexpected request: ${url}`);
  });
  const fatal = async () => (await getCollections(MG)).validation.errors?.[0];

  it.each([
    [LANDING, new Error('Network Error'), 'Connection failed', 'network',
      `Unable to connect to landing page. This may be due to CORS restrictions or the service being unavailable. URL: ${LANDING}`],
    [COLLECTIONS, new Error('Network Error'), 'Collections unreachable', 'network',
      `Unable to connect to collections endpoint. This may be due to CORS restrictions or the service being unavailable. URL: ${COLLECTIONS}`],
    [COLLECTIONS, new Error('Blocked by CORS policy'), 'Collections CORS error', 'cors',
      `collections endpoint does not allow cross-origin requests from web browsers. URL: ${COLLECTIONS}`],
    [COLLECTIONS, new Error('Request failed with status code 404'), 'Collections not found', 'network',
      `collections endpoint returned 404. URL: ${COLLECTIONS}`],
    [LANDING, new Error('Request failed with status code 401'), 'Authentication error', 'network',
      `landing page requires authentication or returned access denied. URL: ${LANDING}`],
    [LANDING, new Error('socket hang up'), 'Error', 'unknown',
      `Failed to fetch landing page: socket hang up. URL: ${LANDING}`],
  ])('%s: %s → %s', async (url, error, title, type, message) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failAt(url, error);
    expect(await fatal()).toMatchObject({ title, type, message });
  });

  // CORS is EDR's Recommendation 3 and Features Part 1's /rec/core/cross-origin A, SHOULDs; a 404 breaks the 200 the
  // landing page and the collections SHALL answer with, in EDR and Features alike; nothing is cited for a request that
  // got no answer, or for authentication
  it.each([
    [COLLECTIONS, new Error('Blocked by CORS policy'), [EDR.crossOrigin, FEATURES1.crossOrigin]],
    [COLLECTIONS, new Error('Request failed with status code 404'), [EDR.collectionsSuccessA, FEATURES1.collectionsSuccessA]],
    [LANDING, new Error('Request failed with status code 404'), [EDR.rootSuccessA, FEATURES1.rootSuccessA]],
    [LANDING, new Error('Network Error'), undefined],
    [LANDING, new Error('Request failed with status code 401'), undefined],
  ])('%s: %s cites its rule', async (url, error, rule) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failAt(url, error);
    expect((await fatal())?.rule).toEqual(rule);
  });

  // Maps' cors class makes it a SHALL, where the API declares it: known once the conformance has answered, as it has
  // beside a collections list that failed
  it('cites Maps’ cors for a collections list blocked by CORS, where the API declares that class', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const CONFORMANCE = `${MG}/conformance?f=json`;
    const declaring = (classes: string[]) => vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url === COLLECTIONS) throw Object.assign(new Error('Blocked by CORS policy'), { config: { url } });
      if (url === CONFORMANCE) return { data: { conformsTo: classes }, status: 200, headers: {}, request: { responseURL: url } };
      if (url === LANDING) {
        return { data: { links: [{ rel: 'data', href: `${MG}/collections` }, { rel: 'conformance', href: `${MG}/conformance` }] }, status: 200, headers: {}, request: { responseURL: url } };
      }
      throw new Error(`unexpected request: ${url}`);
    });
    declaring(['https://www.opengis.net/spec/ogcapi-maps-1/1.0/conf/core', 'https://www.opengis.net/spec/ogcapi-maps-1/1.0/conf/cors']);
    expect((await fatal())?.rule).toEqual([EDR.crossOrigin, FEATURES1.crossOrigin, MAPS1.cors]);
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Either scheme, as the conformance is matched by its path
    declaring(['http://www.opengis.net/spec/ogcapi-maps-1/1.0/conf/cors']);
    expect((await fatal())?.rule).toEqual([EDR.crossOrigin, FEATURES1.crossOrigin, MAPS1.cors]);
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    declaring(['https://www.opengis.net/spec/ogcapi-maps-1/1.0/conf/core']);
    expect((await fatal())?.rule).toEqual([EDR.crossOrigin, FEATURES1.crossOrigin]);
  });

  it('treats an unclassified ERR_NETWORK as unreachable, without assuming CORS', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failAt(LANDING, Object.assign(new Error('xhr failed'), { code: 'ERR_NETWORK' }));
    expect(await fatal()).toMatchObject({
      title: 'Connection failed',
      type: 'network',
      message: `Unable to connect to landing page. The service may be unreachable or blocking cross-origin requests. URL: ${LANDING}`,
    });
  });

  describe('what it keeps of its requests', () => {
    const API = 'https://capture.example/edr';
    const LANDING = {
      title: 'Captured',
      links: [
        { href: `${API}/collections`, rel: 'data', type: 'application/json' },
        { href: `${API}/conformance`, rel: 'conformance', type: 'application/json' },
      ],
    };
    const responses = {
      [`${API}/?f=json`]: LANDING,
      [`${API}/conformance?f=json`]: { conformsTo: ['a', 'b'] },
      [`${API}/collections?f=json`]: { links: [], collections: [{ id: 'one', links: [], extent: {} }] },
    };

    it('keeps each answer, with the URL as asked for', async () => {
      serve(responses);
      const { captured } = await getCollections(API);
      expect(captured?.landingPage?.url).toBe(`${API}/?f=json`);
      expect(captured?.landingPage?.response?.status).toBe(200);
      expect(captured?.conformance?.url).toBe(`${API}/conformance?f=json`);
      expect(captured?.collections?.url).toBe(`${API}/collections?f=json`);
      expect(captured?.collections?.response?.status).toBe(200);
    });

    it('adds no requests', async () => {
      const get = serve(responses);
      await getCollections(API);
      expect(get).toHaveBeenCalledTimes(3);
    });

    it('asks with the API key, and keeps the URL without it', async () => {
      const keyed = Object.fromEntries(Object.entries(responses).map(([url, body]) => [`${url}&api-key=sekret1`, body]));
      const get = serve(keyed);
      const { captured } = await getCollections(API, () => ({ apiKey: 'sekret1', apiKeyParam: 'api-key' }));
      expect(get.mock.calls.every(([url]) => String(url).includes('api-key=sekret1'))).toBe(true);
      for (const capture of [captured?.landingPage, captured?.conformance, captured?.collections]) {
        expect(capture?.url).not.toContain('sekret1');
        expect(capture?.response?.status).toBe(200);
      }
    });

    it('keeps what came back from a failed conformance request, and carries on', async () => {
      serve({ [`${API}/?f=json`]: LANDING, [`${API}/collections?f=json`]: responses[`${API}/collections?f=json`] });
      const { captured, collections } = await getCollections(API);
      expect(captured?.conformance?.response?.status).toBe(404);
      expect(captured?.collections?.response?.status).toBe(200);
      expect(collections).toHaveLength(1);
    });

    it('keeps what it got when the load fails at the list', async () => {
      serve({ [`${API}/?f=json`]: LANDING, [`${API}/conformance?f=json`]: { conformsTo: ['a'] } });
      const { captured, collections } = await getCollections(API);
      expect(collections).toEqual([]);
      expect(captured?.landingPage?.response?.status).toBe(200);
      expect(captured?.collections?.response?.status).toBe(404);
    });

    it('still says what conformance declares when the load fails at the list', async () => {
      serve({ [`${API}/?f=json`]: LANDING, [`${API}/conformance?f=json`]: { conformsTo: ['a'] } });
      const { conformsTo } = await getCollections(API);
      expect(conformsTo).toEqual(['a']);
    });

    it('keeps what it got when the load fails at the landing page, at {root}/ and then as given, and asks for nothing more', async () => {
      const get = serve({});
      const { captured } = await getCollections(API);
      expect(captured?.landingPage?.url).toBe(`${API}?f=json`);
      expect(captured?.landingPage?.response?.status).toBe(404);
      expect(captured?.conformance).toBeUndefined();
      expect(captured?.collections).toBeUndefined();
      expect(get.mock.calls.map(([url]) => url)).toEqual([`${API}/?f=json`, `${API}?f=json`]);
    });

    it('says when no response came', async () => {
      vi.spyOn(axios, 'get').mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }));
      const { captured } = await getCollections(API);
      expect(captured?.landingPage?.response).toBeNull();
      expect(captured?.landingPage?.failure).toMatch(/^Network error/);
    });

    it('keeps the answer it used, with several links to try', async () => {
      const second = `${API}/second`;
      serve({
        [`${API}/?f=json`]: { links: [...LANDING.links, { href: second, rel: 'data', type: 'application/json' }] },
        [`${API}/conformance?f=json`]: { conformsTo: [] },
        [`${API}/collections?f=json`]: { nothing: 'here' },
        [`${second}?f=json`]: { links: [], collections: [{ id: 'one', links: [], extent: {} }] },
      });
      const { captured, collections } = await getCollections(API);
      expect(collections).toHaveLength(1);
      expect(captured?.collections?.url).toBe(`${second}?f=json`);
    });

    it('keeps the first answer when none has a list, as it does for the validation', async () => {
      const second = `${API}/second`;
      serve({
        [`${API}/?f=json`]: { links: [...LANDING.links, { href: second, rel: 'data', type: 'application/json' }] },
        [`${API}/conformance?f=json`]: { conformsTo: [] },
        [`${API}/collections?f=json`]: { first: true },
        [`${second}?f=json`]: { second: true },
      });
      const { captured } = await getCollections(API);
      expect(captured?.collections?.url).toBe(`${API}/collections?f=json`);
    });
  });
});

// A credential saved for one API goes with that API's own requests only, wherever its landing page links
describe('getCollections with a saved credential', () => {
  const API = 'https://api.a.test/edr';
  const OTHER = 'https://other.b.test';
  const KEY: AuthCredentials = { apiKey: 'DUMMYKEY1234', apiKeyParam: 'api-key' };
  const BEARER: AuthCredentials = { bearerToken: 'DUMMY-TOKEN' };
  // As the service is saved: for the API's path and below on its origin, and nothing else
  const savedFor = (auth: AuthCredentials) => (url: string) => {
    const { origin, pathname } = new URL(url);
    return origin === 'https://api.a.test' && (pathname === '/edr' || pathname.startsWith('/edr/')) ? auth : undefined;
  };
  // Answers by origin and path, whatever the query, and records what each request carried
  const answering = (bodies: Record<string, unknown>, withResponseUrl = true) => vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
    const { origin, pathname } = new URL(url);
    if (!(`${origin}${pathname}` in bodies)) throw Object.assign(new Error(`404 ${url}`), { response: { headers: {}, statusText: 'Not Found', status: 404 } });
    return { data: bodies[`${origin}${pathname}`], status: 200, headers: {}, request: withResponseUrl ? { responseURL: url } : {} };
  });
  const sent = (get: ReturnType<typeof answering>) => get.mock.calls.map(([url, config]) =>
    [String(url), (config?.headers as Record<string, string> | undefined)?.Authorization ?? null]);
  // A landing page whose conformance and collections are at the base given
  const linking = (base: string, collections: unknown = { links: [], collections: [{ id: 'c', links: [] }] }) => ({
    [`${API}/`]: { links: [{ rel: 'conformance', href: `${base}/conformance` }, { rel: 'data', href: `${base}/collections` }] },
    [`${base}/conformance`]: { conformsTo: [] },
    [`${base}/collections`]: collections,
  });

  it('sends no API key to another host the landing page links its conformance and collections to', async () => {
    const get = answering(linking(OTHER));
    const { collections } = await getCollections(API, savedFor(KEY));
    expect(collections.map(collection => collection.id)).toEqual(['c']);
    expect(sent(get)).toEqual([
      [`${API}/?f=json&api-key=DUMMYKEY1234`, null],
      [`${OTHER}/conformance?f=json`, null],
      [`${OTHER}/collections?f=json`, null],
    ]);
  });

  it('sends no bearer token there either', async () => {
    const get = answering(linking(OTHER));
    await getCollections(API, savedFor(BEARER));
    expect(sent(get)).toEqual([
      [`${API}/?f=json`, 'Bearer DUMMY-TOKEN'],
      [`${OTHER}/conformance?f=json`, null],
      [`${OTHER}/collections?f=json`, null],
    ]);
  });

  it("still sends it with the API's own links", async () => {
    let get = answering(linking(API));
    await getCollections(API, savedFor(KEY));
    expect(sent(get)).toEqual([
      [`${API}/?f=json&api-key=DUMMYKEY1234`, null],
      [`${API}/conformance?f=json&api-key=DUMMYKEY1234`, null],
      [`${API}/collections?f=json&api-key=DUMMYKEY1234`, null],
    ]);
    vi.restoreAllMocks();
    get = answering(linking(API));
    await getCollections(API, savedFor(BEARER));
    expect(sent(get).map(([, authorization]) => authorization)).toEqual(['Bearer DUMMY-TOKEN', 'Bearer DUMMY-TOKEN', 'Bearer DUMMY-TOKEN']);
  });

  it('and with the landing page where it answers without the slash', async () => {
    const { [`${API}/`]: landing, ...rest } = linking(API);
    const get = answering({ ...rest, [API]: landing });
    await getCollections(API, savedFor(KEY));
    expect(sent(get).map(([url]) => url)).toEqual([
      `${API}/?f=json&api-key=DUMMYKEY1234`,
      `${API}?f=json&api-key=DUMMYKEY1234`,
      `${API}/conformance?f=json&api-key=DUMMYKEY1234`,
      `${API}/collections?f=json&api-key=DUMMYKEY1234`,
    ]);
  });

  it("repairs another host's appended hrefs by the URL it asked, which had no key", async () => {
    // DMI's way of linking, from a list that came without the URL it was answered from
    const appended = `${OTHER}/collections?f=json/c/position`;
    const get = answering(linking(OTHER, { links: [], collections: [{ id: 'c', links: [], data_queries: { position: { link: { href: appended, rel: 'data' } } } }] }), false);
    const { collections } = await getCollections(API, savedFor(KEY));
    expect(sent(get)[2]).toEqual([`${OTHER}/collections?f=json`, null]);
    expect(collections[0].data_queries?.position?.link?.href).toBe(`${OTHER}/collections/c/position`);
  });
});
