import { describe, expect, it } from 'vitest';
import type { ValidationError } from '../types/api';
import { causesOf, type Cause } from './causes';
import { causeExpected, causeFound, causeMessage, causePlaces, causeTitle, placePointer, placesHere, placesPage, valuesAt, valueWords } from './causeText';
import { appFault, notChecked } from './severity';
import { harvestedFindings, type HarvestName } from './__fixtures__/findings';

// Each cause of a harvest as its row says it: kind, title and places
const said = (name: HarvestName) => causesOf(harvestedFindings(name)).map(cause => `${cause.severity} | ${causeTitle(cause)} | ${causePlaces(cause)}`);

// One cause of findings made for the test
const causeOf = (...findings: ValidationError[]): Cause => {
  const causes = causesOf(findings);
  expect(causes).toHaveLength(1);
  return causes[0];
};
const schema = (keyword: string, extra: Partial<ValidationError> = {}): ValidationError => ({
  message: `/a: ${keyword} failed`, path: '/a', section: 'Landing Page', schema: 'S', keyword, ...extra,
});

describe('a cause’s title and places, on real APIs', () => {
  it('FMI: says what was found and where, never AJV’s words', () => {
    expect(said('fmi')).toEqual([
      'error | A number, not a string or null | 44 places in 22 collections',
      'error | A number, not a string or null | 131 places in 22 collections',
      'info | No title in variables | 329 places: 7 query types in 47 collections',
      'info | No description in variables | 329 places: 7 query types in 47 collections',
      'info | No output_formats in variables | 329 places: 7 query types in 47 collections',
      'warning | No default_output_format in variables | 329 places: 7 query types in 47 collections',
      'info | No crs_details in variables | 329 places: 7 query types in 47 collections',
      'info | Not a date-time | 100 places in 47 collections',
      // Missing at the entry itself, it names no place
      'warning | No description | 20 collections',
      'warning | No keywords | 20 collections',
      'warning | The API definition marks corridor-height optional; EDR requires it | 47 collections',
      'warning | The API definition marks height-units optional; EDR requires it | 47 collections',
    ]);
  });

  it('MSC GeoMet: gives the pointer of one place outside the collections, and counts the rest', () => {
    const geomet = said('geomet');
    expect(geomet[0]).toBe('error | An object, not a string | /links/0/href');
    expect(geomet[1]).toBe('error | Not a date-time | 4 collections');
    expect(geomet).toContain('error | Not one of the values allowed | 100 places');
    expect(geomet).toContain('error | contentMediaType isn\'t allowed here | 2 places');
  });

  it('Polytope: names the one collection a cause is in, and keeps a parameter’s name as it is', () => {
    const polytope = said('polytope');
    expect(polytope).toContain('error | No output_formats | 9 collections');
    expect(polytope).toContain('error | No height_units in variables | 14 places: 2 query types in 8 collections');
    expect(polytope).toContain('error | No width_units in variables | 6 collections');
    expect(polytope).toContain('error | No data_queries | local_grib_tiles');
    expect(polytope).toContain('warning | The API definition doesn\'t declare coords, which EDR requires | 34 places in 8 collections');
    expect(polytope).toContain('warning | f doesn\'t allow CoverageJSON, which the collection offers | 42 places in 8 collections');
  });

  it('KNMI: a finding with a title of its own keeps it, and says its message beside it', () => {
    const conformance = causesOf(harvestedFindings('knmi')).find(cause => cause.document === 'conformance')!;
    expect(causeTitle(conformance)).toBe('Unknown conformance class');
    expect(causeMessage(conformance)).toMatch(/^"http:\/\/www\.opengis\.net\/spec\/ogcapi-common-1\/1\.0\.conf\/core" isn't a conformance class/);
    // Its place is the document itself, which is said elsewhere
    expect(causePlaces(conformance)).toBe('');
    // A schema's cause says nothing beside its title
    const fmi = causesOf(harvestedFindings('fmi'));
    for (const cause of fmi.filter(each => each.check?.startsWith('schema.'))) expect(causeMessage(cause)).toBeNull();
    // A field check's says what its rule asks
    const description = fmi.find(cause => cause.check === 'fields.description')!;
    expect(causeTitle(description)).toBe('No description');
    expect(causeMessage(description)).toBe('Every Collection within a collections array SHOULD have a description parameter.');
  });
});

describe('causeTitle', () => {
  it('says the type found and the types expected, from AJV’s params or its message', () => {
    expect(causeTitle(causeOf(schema('type', { params: { type: ['string', 'null'] }, data: 3 })))).toBe('A number, not a string or null');
    expect(causeTitle(causeOf(schema('type', { params: { type: 'string,integer,null' }, data: {} })))).toBe('An object, not a string, an integer or null');
    expect(causeTitle(causeOf(schema('type', { message: '/a: must be array', data: 'x' })))).toBe('A string, not an array');
    expect(causeTitle(causeOf(schema('type', { message: '/a: must be array' })))).toBe('Not an array');
    expect(causeTitle(causeOf(schema('type', { data: null })))).toBe('Null, of a type not allowed here');
  });

  it('names what’s missing, extra, or not in its format', () => {
    expect(causeTitle(causeOf(schema('required', { params: { missingProperty: 'links' } })))).toBe('No links in a');
    expect(causeTitle(causeOf(schema('additionalProperties', { params: { additionalProperty: 'x-extra' } })))).toBe('x-extra isn\'t allowed here');
    expect(causeTitle(causeOf(schema('format', { params: { format: 'date-time' } })))).toBe('Not a date-time');
    expect(causeTitle(causeOf(schema('format', { params: { format: 'email' } })))).toBe('Not an email');
    expect(causeTitle(causeOf(schema('format', { params: { format: 'uri' } })))).toBe('Not a uri');
  });

  // So that a member missing in two places isn't two rows of one title
  it('names where a member is missing, by the last member its place names, and nothing where it’s the document or the entry', () => {
    const missing = (member: string, extra: Partial<ValidationError>) => causeTitle(causeOf(schema('required', { params: { missingProperty: member }, member, ...extra })));
    expect(missing('links', { path: '' })).toBe('No links');
    expect(missing('links', { path: 'root' })).toBe('No links');
    expect(missing('href', { path: '/links/3' })).toBe('No href in links');
    expect(missing('x', { path: '/a~1b/c~0d' })).toBe('No x in c~d');
    const entry = { section: 'Collections', collectionId: 'one' };
    expect(missing('description', { path: '/collections/2', ...entry })).toBe('No description');
    expect(missing('description', { path: '/collections/2/data_queries/position/link/variables', ...entry })).toBe('No description in variables');
    expect(missing('link', { path: '/collections/2/data_queries/position', ...entry })).toBe('No link in data_queries');
    expect(missing('description', { path: '/collections/2/data_queries/position/link/variables', ...entry, keyword: 'dependentRequired' })).toBe('No description in variables');
    // Another check's title names its own place
    expect(causeTitle(causeOf({ message: 'Not given.', title: 'No extent.spatial.crs', check: 'fields.extent-spatial', path: '/collections/0/extent/spatial', ...entry }))).toBe('No extent.spatial.crs');
    // And so in /collections sent, whose places are said whole: an entry is no member the title names
    const sent = (member: string, path: string) => causeTitle(causesOf([schema('required', { params: { missingProperty: member }, member, path, ...entry })], 'response')[0]);
    expect(sent('description', '/collections/2')).toBe('No description');
    expect(sent('description', '/collections/2/data_queries/position/link/variables')).toBe('No description in variables');
    expect(sent('collections', '')).toBe('No collections');
    expect(sent('href', '/collections/2/links/0')).toBe('No href in links');
  });

  it('lists the values allowed, up to six', () => {
    expect(causeTitle(causeOf(schema('enum', { params: { allowedValues: ['array', 'boolean', 'integer', 'number', 'object', 'string'] } }))))
      .toBe('Not one of array, boolean, integer, number, object, string');
    expect(causeTitle(causeOf(schema('enum', { params: { allowedValues: [1, 2, 3, 4, 5, 6, 7, 8] } })))).toBe('Not one of 1, 2, 3, 4, 5, 6 or 2 more');
    expect(causeTitle(causeOf(schema('enum')))).toBe('Not one of the values allowed');
    expect(causeTitle(causeOf(schema('const', { params: { allowedValue: 'Feature' } })))).toBe('Not "Feature"');
  });

  it('says other keywords in words, and one it doesn’t know by its name', () => {
    expect(causeTitle(causeOf(schema('minItems')))).toBe('Too few items');
    expect(causeTitle(causeOf(schema('maximum')))).toBe('Too large');
    expect(causeTitle(causeOf(schema('pattern', { params: { pattern: '^[a-z]+$' } })))).toBe('Doesn\'t match ^[a-z]+$');
    expect(causeTitle(causeOf(schema('x-custom')))).toBe('Fails the schema\'s x-custom');
  });

  it('says the app’s own in its words, a schema it couldn’t load in the popover’s', () => {
    expect(causeTitle(causeOf(appFault('No schemas loaded. Validation skipped.', { check: 'app.no-schema' }))))
      .toBe('Not checked: the app couldn\'t load its schemas. Reload to try again.');
    expect(causeTitle(causeOf(notChecked('The landing page', new Error('boom'), { section: 'landing page' })))).toBe('The landing page couldn\'t be checked: boom');
  });

  it('takes the query type, the pointer and the collections out of a message', () => {
    const lint: ValidationError = {
      message: 'radius queries: the API definition marks within optional; EDR requires it (2 collections: a, b)', path: '/paths/~1r/get/parameters/1',
      section: 'OpenAPI', check: 'openapi.edr-required-optional', member: 'within', severity: 'warning', places: [{ path: '/p', collectionId: 'a' }, { path: '/p', collectionId: 'b' }],
    };
    expect(causeTitle(causeOf(lint))).toBe('The API definition marks within optional; EDR requires it');
    expect(causeTitle(causeOf({ ...lint, message: 'radius queries: within-units doesn\'t allow mi (collection: a)', member: 'within-units' })))
      .toBe('within-units doesn\'t allow mi');
    expect(causeTitle(causeOf({ message: '/links: a link is missing', path: '/links', check: 'landing.data-link', section: 'data link' }))).toBe('A link is missing');
  });
});

describe('causePlaces', () => {
  const entry = (index: number, collectionId: string, within = '/extent'): ValidationError => ({
    message: 'm', path: `/collections/${index}${within}`, collectionId, section: 'Collections', keyword: 'type', check: 'schema.type', member: 'number',
  });

  it('says how many places in how many collections, with thousands separated', () => {
    const many = Array.from({ length: 1234 }, (_, i) => entry(i % 2, i % 2 ? 'b' : 'a', `/extent/custom/0/values/${i}`));
    expect(causePlaces(causeOf(...many))).toBe('1,234 places in 2 collections');
    expect(causePlaces(causeOf(entry(0, 'a'), entry(1, 'b')))).toBe('2 collections');
    expect(causePlaces(causeOf(entry(0, 'a', '/extent/0'), entry(0, 'a', '/extent/1')))).toBe('2 places in a');
    expect(causePlaces(causeOf(entry(0, 'a')))).toBe('a');
  });

  it('says how many query types the places are under, where they’re under more than one', () => {
    const under = (index: number, id: string, type: string) => entry(index, id, `/data_queries/${type}/link/variables`);
    expect(causePlaces(causeOf(under(0, 'a', 'position'), under(0, 'a', 'area'), under(1, 'b', 'position')))).toBe('3 places: 2 query types in 2 collections');
    expect(causePlaces(causeOf(under(0, 'a', 'position'), under(0, 'a', 'position'), under(1, 'b', 'position')))).toBe('2 collections');
    // More places than collections, all under one query type, say no query types
    const crs = (index: number, id: string, at: number) => entry(index, id, `/data_queries/position/link/variables/crs_details/${at}`);
    expect(causePlaces(causeOf(crs(0, 'a', 0), crs(0, 'a', 1), crs(1, 'b', 0)))).toBe('3 places in 2 collections');
  });

  it('gives the pointer of one place outside the collections, nothing for the document itself, and a count of more', () => {
    expect(causePlaces(causeOf(schema('required', { path: '/links/0' })))).toBe('/links/0');
    expect(causePlaces(causeOf(schema('required', { path: 'root' })))).toBe('');
    expect(causePlaces(causeOf({ message: 'no data link', section: 'data link', check: 'landing.data-link' }))).toBe('');
    expect(causePlaces(causeOf(schema('required', { path: '/links/0' }), schema('required', { path: '/links/1' })))).toBe('2 places');
  });
});

describe('placesHere', () => {
  const entry = (index: number, collectionId: string, within = '/extent'): ValidationError => ({
    message: 'm', path: `/collections/${index}${within}`, collectionId, section: 'Collections', keyword: 'type', check: 'schema.type', member: 'number',
  });

  it('FMI’s ecmwf: says its places out of how many in how many collections', () => {
    const fmi = causesOf(harvestedFindings('fmi'));
    const at = (where: string) => placesHere(fmi.find(cause => cause.where === where && cause.document === 'collectionEntry')!, 'ecmwf');
    expect(at('/extent/custom/*/values/*')).toBe('4 places here · 131 in 22 collections');
    expect(at('/extent/custom/*/interval/*/*')).toBe('2 places here · 44 in 22 collections');
  });

  it('says only how many collections where each has one, and nothing more where only this one has any', () => {
    expect(placesHere(causeOf(entry(0, 'a'), entry(1, 'b'), entry(2, 'c')), 'b')).toBe('1 place here · 3 collections');
    expect(placesHere(causeOf(entry(0, 'a', '/extent/0'), entry(0, 'a', '/extent/1')), 'a')).toBe('2 places here');
    const many = Array.from({ length: 1234 }, (_, i) => entry(i % 2, i % 2 ? 'b' : 'a', `/extent/custom/0/values/${i}`));
    expect(placesHere(causeOf(...many), 'a')).toBe('617 places here · 1,234 in 2 collections');
  });

  it('counts only the places in collections, where a cause has some outside them too', () => {
    const lint = (collections: string[]): ValidationError => ({
      message: 'm', path: '/paths/~1x/get', section: 'OpenAPI', check: 'openapi.edr-required-optional', member: 'coords', severity: 'warning',
      ...(collections.length > 0 ? { places: collections.map(collectionId => ({ path: `/paths/~1collections~1${collectionId}/get`, collectionId })) } : {}),
    });
    expect(placesHere(causeOf(lint(['a', 'b']), lint([])), 'a')).toBe('1 place here · 2 collections');
  });
});

describe('causeFound', () => {
  const fmi = causesOf(harvestedFindings('fmi'));
  const geomet = causesOf(harvestedFindings('geomet'));

  it('says the first values found, how many more different ones there are, and their JSON type', () => {
    const values = fmi.find(cause => cause.where === '/extent/custom/*/values/*')!;
    expect(causeFound(values)).toBe('180, 360, 720, 1440, 60 and 10 more (numbers)');
    expect(causeFound(geomet.find(cause => cause.check === 'schema.format')!)).toBe('1840-03-01, 1840-05-01 (strings)');
  });

  it('says one value with its article, and cuts a long one', () => {
    expect(causeFound(geomet[0])).toBe('{"en":"https://eccc-msc.github.io/open-data/msc-geomet/readme_en/","fr":"https:… (an object)');
    expect(causeFound(causeOf(schema('type', { data: null, params: { type: 'string' } })))).toBe('null');
  });

  it('names each type where the values are of several', () => {
    const at = (path: string, data: unknown) => schema('type', { path, data, check: 'schema.type', member: 'x' });
    expect(causeFound(causeOf(at('/a/0', 1), at('/a/1', 'one'), at('/a/2', 2)))).toBe('1, one, 2 (numbers or strings)');
  });

  it('says nothing for a member missing or not allowed, whose finding holds the object around it', () => {
    const missing = fmi.find(cause => causeTitle(cause) === 'No default_output_format in variables')!;
    expect(missing.found.length).toBeGreaterThan(0);
    expect(causeFound(missing)).toBeNull();
    expect(causeFound(causeOf(schema('additionalProperties', { data: { a: 1 }, params: { additionalProperty: 'a' } })))).toBeNull();
  });

  it('says nothing where no value was found, as in the API definition’s lint', () => {
    expect(causeFound(fmi.find(cause => cause.document === 'openApi')!)).toBeNull();
  });

  it('counts the values of the cause’s own findings, not of the alternatives folded into it', () => {
    const own = schema('type', { path: '/a/b', data: 1, params: { type: 'string' } });
    const folded = schema('oneOf', { path: '/a', data: { b: 1 } });
    expect(causeFound(causeOf(own, folded))).toBe('1 (a number)');
  });
});

describe('causeExpected', () => {
  it('says what the schema expected, from the check’s keyword', () => {
    const values = causesOf(harvestedFindings('fmi')).find(cause => cause.where === '/extent/custom/*/values/*')!;
    expect(causeExpected(values)).toBe('a string or null');
    expect(causeExpected(causeOf(schema('format', { params: { format: 'date-time' } })))).toBe('a date-time');
    expect(causeExpected(causeOf(schema('enum', { params: { allowedValues: ['a', 'b'] } })))).toBe('one of a, b');
    expect(causeExpected(causeOf(schema('minItems', { params: { limit: 1 } })))).toBe('at least 1 item');
    expect(causeExpected(causeOf(schema('maxLength', { params: { limit: 2000 } })))).toBe('at most 2,000 characters');
    expect(causeExpected(causeOf(schema('minimum', { params: { limit: 0, comparison: '>=' } })))).toBe('a number >= 0');
    expect(causeExpected(causeOf(schema('additionalProperties', { params: { additionalProperty: 'x' } })))).toBe('only the members its schema names');
  });

  it('says what each schema expected where they differ, with the schemas', () => {
    const one = schema('type', { schema: 'EDR 1.2', params: { type: 'string,null' }, data: 1 });
    const other = schema('type', { schema: 'Common 2', params: { type: 'string' }, data: 1 });
    expect(causeExpected(causeOf(one, other))).toBe('a string or null (EDR 1.2); a string (Common 2)');
    expect(causeExpected(causeOf(one, { ...one, schema: 'EDR 1.0' }))).toBe('a string or null');
  });

  it('says nothing for a check that isn’t a schema’s, or where its finding doesn’t say', () => {
    expect(causeExpected(causesOf(harvestedFindings('fmi')).find(cause => cause.document === 'openApi')!)).toBeNull();
    expect(causeExpected(causeOf(schema('required', { params: { missingProperty: 'id' } })))).toBeNull();
    expect(causeExpected(causeOf(schema('minimum')))).toBeNull();
  });
});

describe('a cause’s places, one by one', () => {
  const values = causesOf(harvestedFindings('fmi')).find(cause => cause.where === '/extent/custom/*/values/*')!;

  it('says a pointer in a collection’s entry from the entry, and others whole', () => {
    expect(values.places[0]).toEqual({ path: '/collections/0/extent/custom/0/values/0', collectionId: 'ecmwf' });
    expect(placePointer(values, values.places[0])).toBe('/extent/custom/0/values/0');
    const href = causesOf(harvestedFindings('geomet'))[0];
    expect(placePointer(href, href.places[0])).toBe('/links/0/href');
    expect(placePointer(values, { path: '/collections/6', collectionId: 'c' })).toBe('');
    expect(placePointer(href, { path: 'root' })).toBe('');
  });

  it('gives the value found at each place', () => {
    const found = valuesAt(values);
    expect(found.size).toBe(131);
    expect(found.get('ecmwf\u0000/collections/0/extent/custom/0/values/3')).toBe(1440);
  });

  it('cuts a long value', () => {
    expect(valueWords('x'.repeat(100))).toBe(`${'x'.repeat(79)}…`);
    expect(valueWords({ a: [1, 2] })).toBe('{"a":[1,2]}');
  });

  it('lists them a page of 100 at a time, of the collection chosen', () => {
    expect(placesPage(values.places, null, 0)).toMatchObject({ from: 0, total: 131, page: 0, pages: 2 });
    expect(placesPage(values.places, null, 0).places).toHaveLength(100);
    expect(placesPage(values.places, null, 1).places).toEqual(values.places.slice(100));
    // A page past the end is the last
    expect(placesPage(values.places, null, 5)).toMatchObject({ from: 100, page: 1 });
    const ecmwf = placesPage(values.places, 'ecmwf', 0);
    expect(ecmwf).toMatchObject({ from: 0, total: 4, pages: 1 });
    expect(ecmwf.places.every(place => place.collectionId === 'ecmwf')).toBe(true);
    expect(placesPage([], null, 0)).toMatchObject({ places: [], total: 0, pages: 1, page: 0 });
  });
});
