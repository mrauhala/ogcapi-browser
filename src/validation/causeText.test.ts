import { describe, expect, it } from 'vitest';
import type { ValidationError } from '../types/api';
import { causesOf, type Cause } from './causes';
import { causeMessage, causePlaces, causeTitle } from './causeText';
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
      'info | No title | 329 places: 7 query types in 47 collections',
      'info | No description | 329 places: 7 query types in 47 collections',
      'info | No output_formats | 329 places: 7 query types in 47 collections',
      'warning | No default_output_format | 329 places: 7 query types in 47 collections',
      'info | No crs_details | 329 places: 7 query types in 47 collections',
      'info | Not a date-time | 100 places in 47 collections',
      'warning | The API docs mark corridor-height optional; EDR requires it | 47 collections',
      'warning | The API docs mark height-units optional; EDR requires it | 47 collections',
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
    expect(polytope).toContain('error | No height_units | 14 places: 2 query types in 8 collections');
    expect(polytope).toContain('error | No data_queries | local_grib_tiles');
    expect(polytope).toContain('warning | The API docs don\'t declare coords, which EDR requires | 34 places in 8 collections');
    expect(polytope).toContain('warning | f doesn\'t allow CoverageJSON, which the collection offers | 42 places in 8 collections');
  });

  it('KNMI: a finding with a title of its own keeps it, and says its message beside it', () => {
    const conformance = causesOf(harvestedFindings('knmi')).find(cause => cause.document === 'conformance')!;
    expect(causeTitle(conformance)).toBe('Unknown Conformance Class');
    expect(causeMessage(conformance)).toMatch(/^"http:\/\/www\.opengis\.net\/spec\/ogcapi-common-1\/1\.0\.conf\/core" isn't a conformance class/);
    // Its place is the document itself, which is said elsewhere
    expect(causePlaces(conformance)).toBe('');
    // A schema's cause says nothing beside its title
    for (const cause of causesOf(harvestedFindings('fmi'))) expect(causeMessage(cause)).toBeNull();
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
    expect(causeTitle(causeOf(schema('required', { params: { missingProperty: 'links' } })))).toBe('No links');
    expect(causeTitle(causeOf(schema('additionalProperties', { params: { additionalProperty: 'x-extra' } })))).toBe('x-extra isn\'t allowed here');
    expect(causeTitle(causeOf(schema('format', { params: { format: 'date-time' } })))).toBe('Not a date-time');
    expect(causeTitle(causeOf(schema('format', { params: { format: 'email' } })))).toBe('Not an email');
    expect(causeTitle(causeOf(schema('format', { params: { format: 'uri' } })))).toBe('Not a uri');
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
      message: 'radius queries: the API docs mark within optional; EDR requires it (2 collections: a, b)', path: '/paths/~1r/get/parameters/1',
      section: 'OpenAPI', check: 'openapi.edr-required-optional', member: 'within', severity: 'warning', places: [{ path: '/p', collectionId: 'a' }, { path: '/p', collectionId: 'b' }],
    };
    expect(causeTitle(causeOf(lint))).toBe('The API docs mark within optional; EDR requires it');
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
