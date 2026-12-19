import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { uncheckedDefinition, validateOpenApiStructure, withOpenApiValidation, type OasVersion } from './validateStructure';
import type { ValidationError } from '../../types/api';
import { COMMON1, EDR, FEATURES1 } from '../../standards';
import { parseServiceDescription } from './loadServiceDescription';
import { fixtureText, SERVERS, type ServerName } from './__fixtures__/servers';
import { isProblem } from '../severity';

// The schemas as the app serves them (public/schemas/openapi, written by scripts/download-schemas.js)
const loadSchema = async (version: OasVersion) =>
  JSON.parse(readFileSync(new URL(`../../../public/schemas/openapi/${version}/schema.json`, import.meta.url), 'utf8'));

describe('validateOpenApiStructure', () => {
  it.each(Object.keys(SERVERS) as ServerName[])('%s: the real document is valid', async server => {
    const { doc } = await parseServiceDescription(fixtureText(SERVERS[server].doc));
    const result = await validateOpenApiStructure(doc, loadSchema);
    expect(result.errors).toEqual([]);
    expect(result.schemaName).toMatch(/^OpenAPI 3\.[01] schema$/);
  });

  it('reports a broken 3.1 document with condensed, readable errors', async () => {
    const doc = {
      openapi: '3.1.0',
      info: { title: 'Broken' },
      paths: { '/a': { get: { parameters: [{ name: 'p' }], responses: {} } } },
    };
    const { errors } = await validateOpenApiStructure(doc, loadSchema);
    const lines = errors.map(error => `${error.path} ${error.keyword}: ${error.message.replace(/^[^:]*: /, '')}`);
    expect(lines).toEqual(expect.arrayContaining([
      "/info required: must have required property 'version'",
      "/paths/~1a/get/parameters/0 required: must have required property 'in'",
      '/paths/~1a/get/parameters/0 required: must have one of: schema, content',
    ]));
    // oneOf/if umbrella errors are dropped in favour of the specific ones
    expect(errors.some(error => ['oneOf', 'if', 'else'].includes(error.keyword ?? ''))).toBe(false);
    expect(errors.every(error => error.section === 'OpenAPI' && error.severity === 'error')).toBe(true);
  });

  it('reports a problem repeated across parameters once, naming them (Meteogate)', async () => {
    // Meteogate's parameters have examples but neither schema nor content, 153 times
    const parameter = (name: string) => ({ name, in: 'query', examples: { a: { value: 'x' } } });
    const doc = {
      openapi: '3.1.0',
      info: { title: 'Repeated', version: '1' },
      paths: {
        '/a': { get: { parameters: [parameter('f'), parameter('datetime')], responses: { 200: { description: 'OK' } } } },
        '/b': { get: { parameters: [parameter('f'), parameter('bbox')], responses: { 200: { description: 'OK' } } } },
      },
    };
    const { errors } = await validateOpenApiStructure(doc, loadSchema);
    expect(errors.map(({ path, message }) => [path, message])).toEqual([
      ['/paths/~1a/get/parameters/0', '4 parameters (f, datetime, bbox): must have one of: schema, content'],
    ]);
    // Each place it was found at, the first first
    expect(errors[0].places).toEqual(['a/get/parameters/0', 'a/get/parameters/1', 'b/get/parameters/0', 'b/get/parameters/1'].map(at => ({ path: `/paths/~1${at}` })));
    // The examples weren't flagged as unevaluated properties: that only followed from the missing schema
    expect(errors.some(error => error.keyword === 'unevaluatedProperties')).toBe(false);
  });

  it('keeps unevaluatedProperties when nothing else explains it', async () => {
    const doc = { openapi: '3.1.0', info: { title: 'x', version: '1', extra: true }, paths: {} };
    const { errors } = await validateOpenApiStructure(doc, loadSchema);
    expect(errors.map(error => [error.path, error.keyword])).toEqual([['/info', 'unevaluatedProperties']]);
  });

  it('caps the list with a last "+N more"', async () => {
    const paths = Object.fromEntries(Array.from({ length: 205 }, (_, i) => [`/p${i}`, { [`x${i}`]: {} }]));
    const { errors } = await validateOpenApiStructure({ openapi: '3.1.0', info: { title: 'x', version: '1' }, paths }, loadSchema);
    expect(errors).toHaveLength(201);
    // The app cut the list short: its own notice, not one more error of the server's
    expect(errors[200]).toMatchObject({ keyword: 'truncated', message: '+5 more errors not shown', source: 'app', severity: 'info' });
    expect(errors.filter(isProblem)).toHaveLength(200);
  });

  it('says a check that couldn’t run is the app’s, which counts nothing against the server', () => {
    expect(uncheckedDefinition(new Error('OpenAPI 3.1 schema not available (404)'))).toEqual({
      check: 'app.not-checked', message: 'The API definition could not be checked (OpenAPI 3.1 schema not available (404))', section: 'OpenAPI', schema: 'OpenAPI', type: 'unknown', severity: 'info', source: 'app',
    });
    expect(uncheckedDefinition('odd').message).toBe('The API definition could not be checked (unknown error)');
    expect(isProblem(uncheckedDefinition(new Error('x')))).toBe(false);
  });

  it('validates 3.0 documents with the draft-04 based schema', async () => {
    const { errors } = await validateOpenApiStructure({ openapi: '3.0.3', info: { title: 'x', version: '1' }, paths: { a: {} } }, loadSchema);
    expect(errors.map(error => error.path)).toContain('/paths');
  });

  it('notes documents it cannot validate (Swagger 2.0)', async () => {
    const { errors } = await validateOpenApiStructure({ swagger: '2.0' }, loadSchema);
    expect(errors).toEqual([expect.objectContaining({ severity: 'info', keyword: 'version' })]);
    // The app's limit, which no rule is behind
    expect(errors[0].rule).toBeUndefined();
  });

  it('cites the OpenAPI class of its version: EDR’s, Common’s and Features’ for 3.0, EDR 1.2’s for 3.1', async () => {
    const thirty = await validateOpenApiStructure({ openapi: '3.0.3', info: { title: 'x', version: '1' }, paths: { a: {} } }, loadSchema);
    expect(thirty.errors.length).toBeGreaterThan(0);
    expect(thirty.errors.every(error => JSON.stringify(error.rule) === JSON.stringify([EDR.oas30Definition, COMMON1.oas30Definition, FEATURES1.oas30Definition]))).toBe(true);
    const thirtyOne = await validateOpenApiStructure({ openapi: '3.1.0', info: { title: 'x' }, paths: {} }, loadSchema);
    expect(thirtyOne.errors.length).toBeGreaterThan(0);
    expect(thirtyOne.errors.every(error => error.rule === EDR.oas31Definition)).toBe(true);
  });
});

describe('withOpenApiValidation', () => {
  const valid = { isValid: true, errors: null };
  const sections = { landingPageValidation: valid, collectionsValidation: valid, conformanceValidation: valid };
  const link: ValidationError = { message: 'not at {root}/', section: 'landing page', severity: 'error' };
  const old: ValidationError = { message: 'bbox optional', section: 'OpenAPI', severity: 'warning' };

  it('puts the check in place of the one before, the other findings kept', () => {
    const merged = withOpenApiValidation({ ...sections, isValid: false, errors: [link, old] }, { isValid: true, errors: null });
    expect(merged.openApiValidation).toEqual({ isValid: true, errors: null });
    expect(merged.errors).toEqual([link]);
    expect(withOpenApiValidation({ ...sections, isValid: false, errors: [old] }, { isValid: true, errors: null }).errors).toBeNull();
  });

  it('leaves the service invalid for a problem found elsewhere, which is in no section, and valid for a note', () => {
    expect(withOpenApiValidation({ ...sections, isValid: false, errors: [link] }, { isValid: true, errors: null }).isValid).toBe(false);
    expect(withOpenApiValidation({ ...sections, isValid: false, errors: [old] }, { isValid: true, errors: null }).isValid).toBe(true);
    const unchecked = uncheckedDefinition(new Error('x'));
    expect(withOpenApiValidation({ ...sections, isValid: true, errors: null }, { isValid: true, errors: [unchecked] })).toMatchObject({ isValid: true, errors: [unchecked] });
    expect(withOpenApiValidation({ ...sections, isValid: true, errors: null }, { isValid: false, errors: [old] }).isValid).toBe(false);
  });
});
