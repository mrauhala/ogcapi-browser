import { describe, expect, it } from 'vitest';
import type { CapturedResponse } from '../api/capture';
import type { ResponseDetails } from '../api/sendRequest';
import type { ValidationError } from '../types/api';
import { causesOf } from './causes';
import { canOpen, causeSource, openedCause, placeFindings, rawDetail, rawFlags, rawPlaces, type SourceInputs } from './openCause';
import { harvestedFindings, harvestedResult } from './__fixtures__/findings';

const API = 'https://opendata.fmi.fi/edr';
const details = (contentType: string): ResponseDetails => ({ status: 200, statusText: 'OK', timeMs: 1, sizeBytes: 2, headers: [], contentType, requestUrlBytes: 0, timing: null });
const captured = (url: string, contentType: string, text = '{"a":1}'): CapturedResponse => ({ url, response: details(contentType), text, failure: null });
const inputs = (extra: Partial<SourceInputs> = {}): SourceInputs => ({
  captured: { collections: captured(`${API}/collections?f=json`, 'application/json') },
  openApi: null,
  urls: {},
  responses: {},
  validation: harvestedResult('fmi'),
  ...extra,
});

describe('the document a cause opens', () => {
  it('is what came back for it, with its details and the schemas it was checked against', () => {
    expect(causeSource('collections', inputs())).toEqual({
      url: `${API}/collections?f=json`, data: '{"a":1}', response: details('application/json'), schemaName: expect.stringContaining('EDR'),
    });
  });

  it('is what was read from it where it didn’t come as JSON, as an API definition in YAML, or wasn’t kept, as locations', () => {
    const yaml = inputs({ openApi: captured(`${API}/api`, 'application/vnd.oai.openapi;version=3.0', 'openapi: 3.0.3'), urls: { openApi: `${API}/api` }, responses: { openApi: { openapi: '3.0.3' } } });
    expect(causeSource('openApi', yaml)).toMatchObject({ url: `${API}/api`, data: '{\n  "openapi": "3.0.3"\n}' });
    expect(causeSource('openApi', yaml)).not.toHaveProperty('response');
    const locations = inputs({ urls: { locations: `${API}/collections/c/locations` }, responses: { locations: { type: 'FeatureCollection' } } });
    expect(causeSource('locations', locations)).toMatchObject({ url: `${API}/collections/c/locations`, data: '{\n  "type": "FeatureCollection"\n}' });
  });

  it('is none where nothing came, or the cause is about no document of the load', () => {
    expect(causeSource('landingPage', inputs())).toBeNull();
    expect(canOpen('landingPage', inputs())).toBe(false);
    expect(causeSource(null, inputs())).toBeNull();
    expect(canOpen(null, inputs())).toBe(false);
    expect(canOpen('collections', inputs())).toBe(true);
    const failed = inputs({ captured: { landingPage: { url: `${API}/`, response: null, text: null, failure: 'Network Error' } } });
    expect(canOpen('landingPage', failed)).toBe(false);
  });
});

describe('a cause’s places in Raw', () => {
  const fmi = causesOf(harvestedFindings('fmi'));
  const values = fmi.find(cause => cause.where === '/extent/custom/*/values/*')!;

  it('marks each place with the cause’s own finding there', () => {
    const marked = placeFindings(values);
    expect(marked).toHaveLength(131);
    expect(marked[0]).toBe(values.findings[0]);
    expect(new Set(marked.map(finding => finding.path)).size).toBe(131);
  });

  it('marks each place of a finding that stands for many with a copy at that place, in its collection', () => {
    const corridor = fmi.find(cause => cause.document === 'openApi')!;
    const marked = placeFindings(corridor);
    expect(marked).toHaveLength(47);
    expect(marked.map(finding => finding.path)).toEqual(corridor.places.map(place => place.path));
    expect(marked[1]).toMatchObject({ message: corridor.findings[0].message, collectionId: corridor.places[1].collectionId });
    expect(marked[1]).not.toHaveProperty('places');
  });

  it('marks no place without a pointer, nor the document’s root', () => {
    const findings: ValidationError[] = [{ message: 'm', path: 'root', section: 'landing page', check: 'landing.data-link' }];
    expect(placeFindings(causesOf(findings)[0])).toEqual([]);
  });

  it('opens in Raw at the place asked for, or else at the first', () => {
    const source = causeSource('collections', inputs())!;
    const first = rawDetail(values, source);
    expect(first).toMatchObject({ url: source.url, data: source.data, response: source.response, tab: 'raw', scrollToPath: '/collections/0/extent/custom/0/values/0' });
    expect(first.errors).toHaveLength(131);
    expect(rawDetail(values, source, values.places[7]).scrollToPath).toBe(values.places[7].path);
  });

  it('marks the same places in a response the Response pane holds, as its own causes say them', () => {
    const response = causesOf(values.findings, 'response')[0];
    expect(rawPlaces(response)).toEqual({ errors: placeFindings(values), scrollToPath: '/collections/0/extent/custom/0/values/0' });
    expect(rawPlaces(response, response.places[7]).scrollToPath).toBe(values.places[7].path);
    // None to open at where no place has a pointer
    expect(rawPlaces(causesOf([{ message: 'm', path: 'root', check: 'landing.data-link' }], 'response')[0])).toEqual({ errors: [] });
  });
});

describe('a cause opened from the Response pane’s Checks', () => {
  const findings = harvestedFindings('fmi').filter(finding => finding.section === 'Collections');
  const values = causesOf(findings, 'response').find(cause => cause.where === '/collections/*/extent/custom/*/values/*')!;
  const data = '{"collections":[]}';

  it('flags only its places in Raw, at the place asked for or its first, under its title', () => {
    const opened = openedCause(values, data, findings, values.places[7]);
    expect(rawFlags(opened, data, findings, '/elsewhere')).toEqual({ findings: placeFindings(values), at: values.places[7].path, cause: 'A number, not a string or null' });
    expect(rawFlags(openedCause(values, data, findings), data, findings).at).toBe('/collections/0/extent/custom/0/values/0');
    expect(rawFlags(opened, data, findings).findings).toHaveLength(131);
  });

  it('flags every finding, where none is opened, or it was opened in another response', () => {
    const opened = openedCause(values, data, findings);
    const every = { findings, at: '/collections/3', cause: null };
    expect(rawFlags(null, data, findings, '/collections/3')).toEqual(every);
    expect(rawFlags(opened, '{"collections":[{}]}', findings, '/collections/3')).toEqual(every);
    const others = [...findings];
    expect(rawFlags(opened, data, others, '/collections/3')).toEqual({ findings: others, at: '/collections/3', cause: null });
  });
});
