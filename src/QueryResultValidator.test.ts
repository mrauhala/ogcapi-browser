import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryResultValidator, schemaRuleOf } from './QueryResultValidator';
import { COVJSON, EDR, EDR11, EDR12 } from './standards';
import { CHECK_IDS } from './validation/checks';

const POLYTOPE = readFileSync('src/coverage/__fixtures__/polytope-op-multipoint-area.json', 'utf8');
const edited = (edit: (json: Record<string, any>) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const json = JSON.parse(POLYTOPE);
  edit(json);
  return JSON.stringify(json);
};
const validate = (data: string) => QueryResultValidator.getInstance().validate(data, 'application/json');

// The validator fetches its schema from the app's public directory, and says what it found on the console
beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(join('public', url), 'utf8')));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('QueryResultValidator: CoverageJSON', () => {
  it('checks each coverage as the domainType it inherits, which finds Polytope’s coordinates', async () => {
    const result = await validate(POLYTOPE);
    expect(result).toMatchObject({ matched: true, schemaName: 'CoverageJSON 1.0', valid: false });
    expect(result.errors).toEqual([{
      check: 'schema.enum',
      params: { allowedValues: [['x', 'y', 'z'], ['x', 'y']] },
      data: ['latitude', 'longitude', 'levelist'],
      message: '/coverages/0/domain/axes/composite/coordinates: must be equal to one of the allowed values: ["x","y","z"], ["x","y"]',
      path: '/coverages/0/domain/axes/composite/coordinates',
      keyword: 'enum',
      schema: 'CoverageJSON 1.0',
      section: 'Query Result',
      type: 'schema',
    }]);
  });

  it('finds nothing of the kind without a type to inherit, as the schema alone checks it', async () => {
    expect(await validate(edited(json => { delete json.domainType; }))).toMatchObject({ valid: true, errors: [] });
  });

  it('passes the same points with the coordinates a MultiPoint has', async () => {
    expect(await validate(edited(json => { json.coverages[0].domain.axes.composite.coordinates = ['x', 'y', 'z']; }))).toMatchObject({ valid: true });
  });

  it('checks a coverage by its own domainType where it has one', async () => {
    const result = await validate(edited(json => { json.coverages[0].domain.domainType = 'Grid'; }));
    expect(result.errors?.map(error => error.message)).toEqual([
      "/coverages/0/domain/axes: must have required property 'x'",
      "/coverages/0/domain/axes: must have required property 'y'",
      '/coverages/0/domain/axes: must NOT have additional properties',
    ]);
  });

  it('leaves out what only says a deeper error is there', async () => {
    const result = await validate(edited(json => { json.coverages[0].domain.domainType = 'Grid'; }));
    expect(result.errors?.map(error => error.keyword)).not.toEqual(expect.arrayContaining(['if']));
    expect(result.errors?.some(error => /must match/.test(error.message))).toBe(false);
  });

  // CoverageJSON 10: application/vnd.cov+json. A wrong type isn't passed over as no schema applying
  it('knows CoverageJSON by its media type, whatever its type says', async () => {
    const wrong = JSON.stringify({ type: 'coverage', domain: { type: 'Domain', axes: {} }, ranges: {} });
    // A media type is the same in any case (RFC 9110)
    for (const contentType of ['application/vnd.cov+json', 'Application/VND.Cov+JSON', 'application/vnd.cov+json; profile="https://covjson.org/def/core#standalone"', 'application/prs.coverage+json']) {
      const result = await QueryResultValidator.getInstance().validate(wrong, contentType);
      expect(result, contentType).toMatchObject({ matched: true, schemaName: 'CoverageJSON 1.0', valid: false });
    }
    expect(await QueryResultValidator.getInstance().validate(wrong, 'application/json')).toMatchObject({ matched: false });
  });

  it('says what isn’t JSON, citing EDR’s "SHALL be a CoverageJSON Object"', async () => {
    expect(await QueryResultValidator.getInstance().validate('{"type":"Coverage",', 'application/prs.coverage+json')).toMatchObject({ valid: false, errors: [{ message: 'Failed to parse response as JSON', rule: EDR.covjsonContentA }] });
  });

  it('names the rule each schema’s findings rest on', () => {
    expect(schemaRuleOf('CoverageJSON 1.0')).toEqual([COVJSON.conformance, EDR.covjsonContentB]);
    // A locations list's, by the version it was checked against: EDR 1.0's text isn't cited, so 1.1's stands for it
    expect(schemaRuleOf('EDR 1.2 Locations')).toBe(EDR12.edrGeojsonContent);
    expect(schemaRuleOf('EDR 1.1 Locations')).toBe(EDR11.edrGeojsonContent);
    expect(schemaRuleOf('EDR 1.0 Locations')).toBe(EDR11.edrGeojsonContent);
    expect(schemaRuleOf('EDR 1.3 Locations')).toBeUndefined();
    // A list from an API that doesn't declare EDR GeoJSON, by the version cited
    expect(schemaRuleOf('GeoJSON FeatureCollection (the API declares GeoJSON, not EDR GeoJSON)')).toBe(EDR.geojsonContent);
    expect(schemaRuleOf('Something else')).toBeUndefined();
    expect(schemaRuleOf(null)).toBeUndefined();
  });
});

describe('QueryResultValidator: a schema the app couldn’t load', () => {
  // A fresh module, whose singleton has compiled nothing, and nothing to fetch its schema from
  it('is the app’s own fault, which says nothing of the response', async () => {
    vi.resetModules();
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const fresh = await import('./QueryResultValidator');
      expect(await fresh.QueryResultValidator.getInstance().validate(POLYTOPE, 'application/json')).toEqual({
        matched: true,
        schemaName: 'CoverageJSON 1.0',
        errors: [{ check: 'app.fault', message: 'Failed to load schema: CoverageJSON 1.0', type: 'schema', severity: 'info', source: 'app' }],
      });
    } finally {
      vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(join('public', url), 'utf8')));
    }
  });
});

describe('QueryResultValidator: the checks of its findings', () => {
  it('gives each schema finding its keyword’s check, with the params and the data found at its place', async () => {
    const result = await validate(edited(json => { json.coverages[0].domain.domainType = 5; delete json.coverages[0].ranges; }));
    expect(result.errors!.length).toBeGreaterThan(0);
    for (const error of result.errors!) {
      expect(error.check, error.message).toBe(`schema.${error.keyword}`);
      expect(CHECK_IDS.has(error.check!)).toBe(true);
      expect(error.params).toBeDefined();
      expect('data' in error).toBe(true);
    }
    const required = result.errors!.find(error => error.keyword === 'required');
    expect(required).toMatchObject({ check: 'schema.required', member: (required!.params as { missingProperty: string }).missingProperty });
  });

  it('gives a body that isn’t JSON its own check', async () => {
    const result = await QueryResultValidator.getInstance().validate('{"type":"Coverage",', 'application/prs.coverage+json');
    expect(result.errors).toMatchObject([{ check: 'response.not-json' }]);
    expect(CHECK_IDS.has(result.errors![0].check!)).toBe(true);
  });
});
