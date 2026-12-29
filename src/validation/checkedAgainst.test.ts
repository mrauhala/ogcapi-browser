import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkedAgainst } from './checkedAgainst';
import { checkedSections, DECLARED, harvestedResult } from './__fixtures__/findings';
import { schemaNamed, UNDECLARED } from '../SchemaValidator';
import type { ValidationResult } from '../types/api';

beforeAll(() => vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(join('public', url), 'utf8'))));
afterAll(() => vi.unstubAllGlobals());

// The API definition as OpenApiContext reports it once checked: its OpenAPI schema, then against the collections
const definition = (version: string): ValidationResult['openApiValidation'] => ({
  isValid: true, errors: null, schemaResults: [{ schema: `OpenAPI ${version} schema`, isValid: true }, { schema: 'EDR consistency', isValid: true }],
});
const schemas = (...names: string[]) => ({ isValid: true, errors: null, schemaResults: names.map(schema => ({ schema, isValid: true })) });

describe('schemaNamed', () => {
  it('names each of the app’s schemas as a sentence does, and says where it was assumed', () => {
    expect(schemaNamed('OGC API EDR Part 1 v1.0 (1.0.1 corrigendum schemas)')).toEqual({ short: 'EDR 1.0 (1.0.1 corrigendum)', standard: 'edr', order: 4, assumed: false });
    expect(schemaNamed(`OGC API EDR Part 1 v1.1${UNDECLARED}`)).toMatchObject({ short: 'EDR 1.1', assumed: true });
    expect(schemaNamed('OGC API Common Part 2: Collections (v1.0)')?.short).toBe('Common 2 (not yet published)');
    expect(schemaNamed('OGC API Features Part 2 v1.0 (CRS)')?.short).toBe('Features 2 (CRS)');
    expect(schemaNamed('OpenAPI 3.1 schema')).toBeNull();
  });
});

describe('checkedAgainst', () => {
  it('FMI: EDR 1.2 and 1.0, then Common 1 and 2, its OpenAPI version, and the definition against the collections', async () => {
    const fmi = { ...harvestedResult('fmi'), ...await checkedSections(DECLARED.fmi), openApiValidation: definition('3.1') };
    expect(checkedAgainst(fmi)).toBe('Checked against EDR 1.2 and EDR 1.0 (1.0.1 corrigendum), Common 1 and Common 2 (not yet published); '
      + 'OpenAPI 3.1; the API definition against the collections.');
  });

  it('KNMI: one of each standard as a plain list, and no Common 1, whose class it misspells', async () => {
    const knmi = { ...harvestedResult('knmi'), ...await checkedSections(DECLARED.knmi), openApiValidation: definition('3.1') };
    expect(checkedAgainst(knmi)).toBe('Checked against EDR 1.0 (1.0.1 corrigendum) and Common 2 (not yet published); OpenAPI 3.1; the API definition against the collections.');
  });

  it('assumed: what it was held to, and why, where the API declares no class the app knows', async () => {
    const assumed = await checkedSections([]);
    expect(checkedAgainst({ isValid: false, errors: null, ...assumed })).toBe('Checked against EDR 1.1, assumed: the API declares no class the app knows.');
    expect(checkedAgainst({ isValid: false, errors: null, ...assumed, openApiValidation: definition('3.0') }))
      .toBe('Checked against EDR 1.1, assumed: the API declares no class the app knows; OpenAPI 3.0; the API definition against the collections.');
  });

  it('each standard once, its own together, and Common last; several standards of one each as a list', () => {
    const geomet = {
      isValid: true, errors: null,
      landingPageValidation: schemas('OGC API Features Part 1 v1.0', 'OGC API Common Part 1: Core (v1.0)', 'OGC API Common Part 2: Collections (v1.0)'),
      collectionsValidation: schemas('OGC API Features Part 1 v1.0', 'OGC API Features Part 2 v1.0 (CRS)', 'OGC API Common Part 2: Collections (v1.0)'),
    };
    expect(checkedAgainst(geomet)).toBe('Checked against Features 1 and Features 2 (CRS), Common 1 and Common 2 (not yet published).');
    const three = { isValid: true, errors: null, landingPageValidation: schemas('OGC API Common Part 1: Core (v1.0)', 'OGC API Features Part 1 v1.0', 'OGC API Records Part 1: Core (v1.0)') };
    expect(checkedAgainst(three)).toBe('Checked against Features 1, Records 1 and Common 1.');
  });

  it('nothing where nothing was checked: a load that failed, or no schema loaded', () => {
    expect(checkedAgainst({ isValid: false, errors: [{ message: 'A 404', check: 'reach.not-found' }], schemaCount: 0 })).toBeNull();
    const none = { isValid: true, errors: null };
    expect(checkedAgainst({ isValid: true, errors: null, landingPageValidation: none, collectionsValidation: none, conformanceValidation: none })).toBeNull();
  });

  it('only what the API definition was checked against, where the load’s schemas weren’t, and nothing of a version it can’t check', () => {
    expect(checkedAgainst({ isValid: true, errors: null, openApiValidation: definition('3.1') })).toBe('Checked against OpenAPI 3.1; the API definition against the collections.');
    // Swagger 2.0, whose structure the app doesn't check, still checked against the collections
    const swagger = { isValid: true, errors: null, schemaResults: [{ schema: 'OpenAPI', isValid: true }, { schema: 'EDR consistency', isValid: true }] };
    expect(checkedAgainst({ isValid: true, errors: null, openApiValidation: swagger })).toBe('Checked the API definition against the collections.');
    // One that couldn't be read: nothing
    expect(checkedAgainst({ isValid: true, errors: null, openApiValidation: { isValid: false, errors: null, schemaResults: [] } })).toBeNull();
  });
});
