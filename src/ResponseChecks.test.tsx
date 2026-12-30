import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ResponseChecks, { ChecksTabLabel } from './ResponseChecks';
import type { Collection, ValidationError } from './types/api';
import { COMMON2_UNPUBLISHED, COVJSON, EDR, EDR12, MAPS1 } from './standards';
import { documentChecks } from './overview/apiResources';
import { causesOf } from './validation/causes';
import { harvestedFindings } from './validation/__fixtures__/findings';
import type { MapFindings } from './query/mapFindings';
import { appFault, notChecked } from './validation/severity';
import { words } from './coverage/cellsTestData';
import { askedFormatFindings } from './requestFit/formatFit';
import { askedParameterFindings } from './requestFit/parameterFit';
import knmi from './requestFit/__fixtures__/knmi-hagl-collection.json';
import knmiNone from './requestFit/__fixtures__/knmi-hagl-none.json';
import knmiComponents from './requestFit/__fixtures__/knmi-hagl-components.json';

// The loaded API's conformance, which says which EDR version is cited
const api = vi.hoisted(() => ({ conformsTo: null as string[] | null, apiUrl: 'https://a.example/edr/' }));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => api }));
afterEach(() => { api.conformsTo = null; });
const EDR_1_2 = ['http://www.opengis.net/spec/ogcapi-common-1/1.0/conf/core', 'https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core'];
const EDR_1_1 = ['http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core'];
const UNDECLARED = 'The API declares no EDR version; cited against EDR 1.1';

const render = (props: Partial<ComponentProps<typeof ResponseChecks>>) => renderToStaticMarkup(
  <ResponseChecks schemaName={null} findings={[]} {...props} />,
);

// What the load found in FMI's /collections, as the strip's Collections cell opens it in the pane: the findings of the
// document's causes, in the order found
const fmiCollections = () => {
  const harvested = harvestedFindings('fmi');
  const of = new Set(documentChecks(causesOf(harvested), 'collections').causes.flatMap(cause => cause.findings));
  return harvested.filter(finding => of.has(finding));
};
// The rows listed, each as its kind, title and where its places are
const rows = (html: string) => [...html.matchAll(/<li[^>]*data-severity="([a-z]+)"[^>]*>(.*?)<\/li>/g)].map(([, severity, row]) => `${severity}: ${words(row).replace(/\s+/g, ' ').trim()}`);

const FINDING: ValidationError = { path: '/ranges/t', message: '/ranges/t: must be number', severity: 'error' };

describe('ResponseChecks', () => {
  it('says so when there was nothing to check against', () => {
    expect(render({})).toContain('No schema applies');
  });

  it('says the schema found nothing', () => {
    const html = render({ schemaName: 'CoverageJSON 1.0' });
    expect(html).toContain('CoverageJSON 1.0 schema: No faults found');
    expect(html).toContain('aria-label="Passed"');
    expect(html).not.toContain('No schema applies');
  });

  it('says what the coverages were checked as, when they inherit the collection’s domainType', () => {
    // On the schema's own line, under what it found
    expect(render({ schemaName: 'CoverageJSON 1.0', checkedAs: 'MultiPoint' })).toMatch(/schema: No faults found<(?:(?!<li).)*>Each coverage checked as a MultiPoint, the collection&#x27;s domainType, which it inherits<\/span><\/div><\/li>/);
    expect(render({ schemaName: 'CoverageJSON 1.0' })).not.toContain('checked as');
    expect(render({ checkedAs: 'MultiPoint', findings: [FINDING] })).not.toContain('checked as');
  });

  it('lists a finding as its cause, said in words, where it is and how many places it has, not as the schema words it', () => {
    const type = (path: string, data: unknown): ValidationError => ({
      path, message: `${path}: must be number,null`, keyword: 'type', check: 'schema.type', member: typeof data, params: { type: 'number,null' }, data, schema: 'CoverageJSON 1.0', section: 'Query Result',
    });
    const html = render({ schemaName: 'CoverageJSON 1.0', findings: [type('/coverages/3/ranges/t/values/2', 'NaN'), type('/coverages/5/ranges/t/values/0', '-')] });
    expect(rows(html)).toEqual(['error: A string, not a number or null 2 places /coverages/*/ranges/t/values/*']);
    expect(html).toContain('CoverageJSON 1.0 schema: 1 error');
    expect(html).not.toContain('must be');
    expect(html).not.toContain('aria-label="Passed"');
    // Opened, it says what was found and where; closed at first
    expect(html).toContain('aria-expanded="false"');
  });

  it('lists one row per cause in FMI’s /collections, where 1,960 findings were each a row, the first 100 of them', () => {
    // FMI declares EDR 1.2
    api.conformsTo = EDR_1_2;
    const findings = fmiCollections();
    expect(findings).toHaveLength(1960);
    const html = render({ schemaName: 'OGC API EDR Part 1 v1.2, OGC API EDR Part 1 v1.0, OGC API Common Part 2: Collections (v1.0)', findings });
    expect(rows(html)).toEqual([
      'error: A number, not a string or null 44 places in 22 collections /collections/*/extent/custom/*/interval/*/* EDR 1.2 /req/collections/rc-md-success B, test B.10',
      'error: A number, not a string or null 131 places in 22 collections /collections/*/extent/custom/*/values/* EDR 1.2 /req/collections/rc-md-success B, test B.10',
      'warning: No default_output_format in variables 329 places: 7 query types in 47 collections /collections/*/data_queries/*/link/variables EDR 1.2 /req/edr/rc-common-variables D',
      'warning: No description 20 collections /collections/* · Every Collection within a collections array SHOULD have a description parameter. EDR 1.2 /req/edr/rc-collection-info C, test B.14',
      'warning: No keywords 20 collections /collections/* · Every Collection within a collections array SHOULD have a keywords parameter. EDR 1.2 /req/edr/rc-collection-info D, test B.14',
      ...['title', 'description', 'output_formats'].map(member => expect.stringMatching(new RegExp(`^info: No ${member} in variables 329 places: 7 query types in 47 collections`))),
      expect.stringMatching(/^info: No crs_details in variables 329 places/),
      expect.stringMatching(/^info: Not a date-time 100 places in 47 collections \/collections\/\*\/extent\/temporal\/values\/\*/),
    ]);
    // The notes folded under a heading that says what they are, and their count, the rest open to see; and the count on
    // the schema's line as on the tab
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>(?:(?!<\/button>).)*>Notes<\/span>(?:(?!<\/button>).)*>5 notes<(?:(?!<\/button>).)*<\/button>/);
    expect(html).toContain('schema: 2 errors · 3 issues · 5 notes');
    expect(renderToStaticMarkup(<ChecksTabLabel findings={findings} />)).toContain('>2 errors · 3 issues<');
    expect(html).not.toContain('more, flagged in Raw');
  });

  it('cites a cause’s own rule, and not again the one its schema’s line cites', () => {
    api.conformsTo = EDR_1_2;
    const html = render({ schemaName: 'OGC API EDR Part 1 v1.2', schemaRule: EDR12.collectionsSuccessB, findings: fmiCollections() });
    // On the schema's line, and on no cause's, though 3 of them rest on it
    expect(html.split('>EDR 1.2 /req/collections/rc-md-success B, test B.10</a>').length - 1).toBe(1);
    expect(html.indexOf('>EDR 1.2 /req/collections/rc-md-success B, test B.10</a>')).toBeLessThan(html.search(/<li[^>]*data-severity/));
    expect(html.split('>EDR 1.2 /req/edr/rc-common-variables D</a>').length - 1).toBe(1);
  });

  it('counts a fault once on the schema’s line, however many schemas found it', () => {
    const at = (schema: string): ValidationError => ({ path: '/links/0/href', message: '/links/0/href: must be string', keyword: 'type', check: 'schema.type', member: 'object', params: { type: 'string' }, data: { en: 'a' }, schema });
    const html = render({ schemaName: 'Features 1, Common 1', findings: [at('Features 1'), at('Common 1')] });
    expect(html).toContain('schema: 1 error');
    expect(rows(html)).toEqual(['error: An object, not a string /links/0/href found by 2 schemas']);
  });

  it('names no schema when it was not told one', () => {
    const html = render({ findings: [FINDING] });
    expect(html).not.toContain('schema:');
    expect(html).toContain('Must be number');
  });

  it.each([['error', 'Error'], ['warning', 'Issue'], ['info', 'Note']] as const)('marks a finding as a %s', (severity, label) => {
    expect(render({ findings: [{ ...FINDING, severity }] })).toContain(`aria-label="${label}"`);
  });

  it('counts a finding without a severity as an error', () => {
    expect(render({ findings: [{ message: 'bad' }] })).toContain('aria-label="Error"');
  });

  it('says the notes on the schema\'s line, with no faults found', () => {
    const html = render({ schemaName: 'CoverageJSON 1.0', findings: [{ ...FINDING, severity: 'info' }, { ...FINDING, path: '/ranges/u', message: '/ranges/u: must be integer', severity: 'info' }] });
    expect(html).toContain('CoverageJSON 1.0 schema: No faults found · 2 notes');
  });

  describe('the format beyond its schema', () => {
    const PRS = { message: 'Content-Type is application/prs.coverage+json', severity: 'info' as const, rule: [COVJSON.mediaType, EDR.covjsonDefinition, { edr: { '1.2': EDR12.covjsonContentA } }] };
    const STANDALONE = { message: 'The profile says every domain and range is in the response, but t’s range is at a URL', severity: 'error' as const, line: 40, rule: COVJSON.standalone };

    it('says the media type under the format, after the schema line and before the schema’s findings, with its rules', () => {
      const html = render({ schemaName: 'CoverageJSON 1.0', findings: [FINDING], formatNotes: [PRS] });
      const at = (text: string) => html.indexOf(text);
      expect(at('schema: 1 error')).toBeGreaterThan(at('>The format<'));
      expect(at('Content-Type is application/prs.coverage+json')).toBeGreaterThan(at('schema: 1 error'));
      expect(at('>/<wbr/>ranges/<wbr/>t</span>')).toBeGreaterThan(at('Content-Type is'));
      expect(html).toContain('>CoverageJSON 10</a>');
      // The media type is /req/covjson/definition's, in the version the API declares: none here, so 1.1
      expect(html).toContain('href="https://docs.ogc.org/is/19-086r6/19-086r6.html#_da8d1d16-17c3-6009-f1e9-d07ea6096a7e"');
      expect(html).toContain('>EDR 1.1 /req/covjson/definition A, test B.31</a>');
      expect(html).not.toContain('/req/covjson/content');
      // Not under the data, which has nothing here
      expect(html).not.toContain('>The data<');
    });

    it('puts the worst first, and gives each its line', () => {
      const html = render({ schemaName: 'CoverageJSON 1.0', formatNotes: [PRS, STANDALONE] });
      expect(html.indexOf('The profile says')).toBeLessThan(html.indexOf('Content-Type is'));
      expect(html).toMatch(/<button[^>]*>line 40<\/button>/);
      expect(html.split('<button').length - 1).toBe(1);
    });

    it('is the format’s heading alone, and not "No schema applies"', () => {
      const html = render({ formatNotes: [PRS] });
      expect(html).toContain('>The format<');
      expect(html).toContain('Content-Type is application/prs.coverage+json');
      expect(html).not.toContain('No schema applies');
      expect(html).not.toContain('schema:');
    });

    it('puts the data’s heading apart from it', () => {
      const html = render({ formatNotes: [PRS], dataNotes: [{ message: 'a note', line: 2 }] });
      expect(html.indexOf('>The data<')).toBeGreaterThan(html.indexOf('Content-Type is'));
    });
  });

  describe('the data', () => {
    const NOTE = { message: '1 null in t2m, at Nov 5 00:00', line: 234 };

    it('lists what is worth knowing, with its line', () => {
      const html = render({ schemaName: 'CoverageJSON 1.0', dataNotes: [NOTE, { message: 'Time step changes', line: 97 }] });
      expect(html).toContain('>The format<');
      expect(html).toContain('>The data<');
      expect(html).toContain('1 null in t2m, at Nov 5 00:00');
      expect(html).toMatch(/<button[^>]*>line 234<\/button>/);
      expect(html).toMatch(/<button[^>]*>line 97<\/button>/);
      expect(html).toContain('aria-label="Note"');
    });

    it('cites the rule a finding rests on, linked to its section, apart from the words', () => {
      const html = render({ dataNotes: [{ message: 'Levels aren’t in order: 500, 1000, 850', line: 49, severity: 'error', rule: COVJSON.monotonic }, { message: 'a note', line: 2 }] });
      expect(html).toContain('href="https://docs.ogc.org/cs/21-069r2/21-069r2.html#_1284a2fe-77c6-4f27-072d-271dc4ab8263"');
      expect(html).toContain('>CoverageJSON 9.6.1.1</a>');
      expect(html).toContain('target="_blank"');
      expect(html).toContain('rel="noopener noreferrer"');
      // A space between them, so that it's read and copied as two
      expect(html).toMatch(/850 (<style[^>]*>[^<]*<\/style>)*<a /);
      // Only the finding with a rule has a link
      expect(html.split('href="https://docs.ogc.org/').length - 1).toBe(1);
    });

    it('cites two rules where two standards differ, each a link of its own after a space', () => {
      const html = render({ dataNotes: [{ message: 't’s unit type is https://www.opengis.net/def/uom/UCUM/', line: 9, severity: 'info', rule: [COVJSON.unit, EDR12.parameterUnit] }] });
      expect(html).toContain('>CoverageJSON 9.3</a>');
      expect(html).toContain('href="https://docs.ogc.org/is/19-086r9/19-086r9.html#_5047a43b-0afc-3b92-6bab-228999e4d7ae"');
      expect(html).toContain('>EDR 1.2 /req/edr/rc-parameters G, test B.26</a>');
      expect(html.split('href="https://docs.ogc.org/').length - 1).toBe(2);
      expect(html.split('target="_blank"').length - 1).toBe(2);
      // Read and copied as words apart: a space before each
      expect(html).toMatch(/UCUM\/ (<style[^>]*>[^<]*<\/style>)*<a [^>]*>CoverageJSON 9\.3<\/a> (<style[^>]*>[^<]*<\/style>)*<a /);
    });

    it('stands alone with no schema', () => {
      const html = render({ dataNotes: [NOTE] });
      expect(html).toContain('>The data<');
      expect(html).not.toContain('>The format<');
      expect(html).not.toContain('No schema applies');
    });

    it('has no heading with nothing to say', () => {
      expect(render({ schemaName: 'CoverageJSON 1.0' })).not.toContain('>The data<');
    });

    it('puts what rests on the collection under it, with no line where the response has nothing to show', () => {
      const html = render({
        collectionId: 'ecmwf_painepinta',
        dataNotes: [
          { message: "The collection's vrs gives z's unit: hPa", severity: 'pass', source: 'collection' },
          { message: "z 4.8 isn't among the levels in the collection's extent", line: 45, severity: 'warning', source: 'collection' },
          { message: "z's unit, hPa, is only in a description", line: 44, severity: 'warning' },
        ],
      });
      const data = html.indexOf('>The data<');
      const collection = html.indexOf('>Against the collection: ecmwf_painepinta<');
      expect(data).toBeGreaterThan(-1);
      expect(collection).toBeGreaterThan(data);
      // As it's written in HTML
      const at = (text: string) => html.indexOf(text.replace(/'/g, '&#x27;'));
      expect(at("z's unit, hPa, is only in a description")).toBeGreaterThan(data);
      expect(at("z's unit, hPa, is only in a description")).toBeLessThan(collection);
      expect(at("The collection's vrs gives z's unit: hPa")).toBeGreaterThan(collection);
      expect(html.match(/>line \d+</g)).toEqual(['>line 44<', '>line 45<']);
    });

    it('puts what was asked for in its place: f with the format, the parameters asked for with the data, every one with the collection', () => {
      // KNMI's, which declares EDR 1.0: cited against 1.1
      api.conformsTo = ['http://www.opengis.net/spec/ogcapi-edr-1/1.0/conf/core'];
      const url = 'https://geoservices.knmi.nl/edr/collections/uwcw-ha-det-dini-5p5km.hagl/position?coords=POINT(5.18 52.1)&datetime=2026-11-12T00:00:00Z';
      const collection = knmi as unknown as Collection;
      api.apiUrl = 'https://geoservices.knmi.nl/edr/';
      try {
        const html = render({
          url, collectionId: collection.id,
          formatNotes: askedFormatFindings(knmiNone, 'application/prs.coverage+json', { url: `${url}&f=GeoJSON`, collection }),
          dataNotes: [
            ...askedParameterFindings(knmiComponents, { url: `${url}&parameter-name=wind_speed_components_hagl`, collection }),
            ...askedParameterFindings(knmiNone, { url, collection }),
          ],
        });
        const format = html.indexOf('>The format<');
        const data = html.indexOf('>The data<');
        const against = html.indexOf('>Against the collection: uwcw-ha-det-dini-5p5km.hagl<');
        const at = (text: string) => html.indexOf(text.replace(/'/g, '&#x27;'));
        expect(format).toBeGreaterThan(-1);
        expect(at("f=GeoJSON, and the response isn't GeoJSON: it's CoverageJSON")).toBeGreaterThan(format);
        expect(at("f=GeoJSON, and the response isn't GeoJSON: it's CoverageJSON")).toBeLessThan(data);
        expect(at('Asked for wind_speed_components_hagl, and the response has 6 parameters named after it instead')).toBeGreaterThan(data);
        expect(at('Asked for wind_speed_components_hagl, and the response has 6 parameters named after it instead')).toBeLessThan(against);
        expect(at('No parameter-name was asked for, so every parameter the collection lists must come back')).toBeGreaterThan(against);
        expect(html).toContain('>EDR 1.1 /req/edr/REQ_rc-f-response A</a>');
        expect(html.split('>EDR 1.1 /req/edr/parameter-name-response A</a>').length - 1).toBe(2);
        expect(html).toContain('The API declares EDR 1.0; cited against EDR 1.1');
        expect([...html.matchAll(/aria-label="(Error|Issue|Note|Passed)"/g)].map(match => match[1])).toEqual(['Issue', 'Error', 'Error']);
      } finally {
        api.apiUrl = 'https://a.example/edr/';
      }
    });

    it('puts a collection’s own document’s checks under its fields and its entry in the list, after the schema’s', () => {
      const html = render({
        schemaName: 'OGC API EDR Part 1 v1.1',
        schemaRule: EDR.collectionSuccessB,
        dataNotes: [
          { message: 'links: the list’s data link isn’t here (this has it as self).', line: 5, severity: 'info', source: 'listing', rule: COMMON2_UNPUBLISHED.descriptionSuccessC },
          { message: 'Given.', field: 'id', line: 2, severity: 'pass', source: 'fields', rule: EDR.collectionId },
          { message: 'id, title, description, extent: the same as in the list.', severity: 'pass', source: 'listing', rule: EDR.collectionSuccessC },
          { message: 'Every Collection SHOULD have a keywords parameter.', field: 'keywords', severity: 'warning', source: 'fields', rule: EDR.collectionKeywords },
        ],
      });
      const format = html.indexOf('>The format<');
      const fields = html.indexOf('>The collection&#x27;s fields<');
      const listing = html.indexOf('>Against its entry in the list of collections<');
      expect(format).toBeGreaterThan(-1);
      expect(fields).toBeGreaterThan(format);
      expect(listing).toBeGreaterThan(fields);
      expect(html).not.toContain('>The data<');
      const at = (text: string) => html.indexOf(text);
      // The worst first in each, a field's note led by the field as the JSON spells it, in a code font
      expect(at('<code')).toBeGreaterThan(fields);
      expect(at('>keywords</code>Every Collection SHOULD')).toBeGreaterThan(fields);
      expect(at('>id</code>Given.')).toBeGreaterThan(at('>keywords</code>'));
      expect(at('>id</code>Given.')).toBeLessThan(listing);
      expect(html.match(/<code/g)).toHaveLength(2);
      expect(at('the list’s data link')).toBeGreaterThan(listing);
      expect(at('id, title, description, extent: the same as in the list.')).toBeGreaterThan(at('the list’s data link'));
      expect(html).toContain('>EDR 1.1 /req/collections/src-md-success B, test B.12</a>');
      expect(html).toContain('>EDR 1.1 /req/collections/src-md-success C, test B.12</a>');
      expect(html).toContain('>Common 2 (not yet published) /req/collections/description-success C</a>');
      expect(html.match(/>line \d+</g)).toEqual(['>line 2<', '>line 5<']);
    });

    it('has no heading for the collection with nothing against it, and no name without one', () => {
      expect(render({ dataNotes: [{ message: 'a', line: 1 }] })).not.toContain('Against the collection');
      expect(render({ dataNotes: [{ message: 'a', line: 1, source: 'collection' }] })).toContain('>Against the collection<');
    });

    it('shows each finding as what it is, the worst first and what passed last', () => {
      const html = render({
        dataNotes: [
          { message: 'passed', line: 1, severity: 'pass' },
          { message: 'noted', line: 2, severity: 'info' },
          { message: 'an issue', line: 3, severity: 'warning' },
          { message: 'broken', line: 4, severity: 'error' },
          { message: 'noted too', line: 5 },
        ],
      });
      const order = ['broken', 'an issue', 'noted', 'noted too', 'passed'].map(message => html.indexOf(`>${message}<`));
      expect(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]))).toBe(true);
      const icons = [...html.matchAll(/aria-label="(Error|Issue|Note|Passed)"/g)].map(match => match[1]);
      expect(icons).toEqual(['Error', 'Issue', 'Note', 'Note', 'Passed']);
    });
  });

  describe('the rules', () => {
    const SCHEMA_RULE = [COVJSON.conformance, EDR.covjsonContentB];

    it('cites the schema’s rule on its line, and not again on each finding that rests on it', () => {
      const html = render({ schemaName: 'CoverageJSON 1.0', schemaRule: SCHEMA_RULE, findings: [{ ...FINDING, rule: SCHEMA_RULE }, { ...FINDING, path: '/a', message: '/a: must be string', rule: SCHEMA_RULE }] });
      expect(html.split('>CoverageJSON 2</a>').length - 1).toBe(1);
      expect(html.split('>EDR 1.1 /req/covjson/content B, test B.32</a>').length - 1).toBe(1);
      expect(html.indexOf('>CoverageJSON 2</a>')).toBeGreaterThan(html.indexOf('schema: 2 errors'));
      expect(html.indexOf('>CoverageJSON 2</a>')).toBeLessThan(html.indexOf('>/<wbr/>ranges/<wbr/>t</span>'));
      // Passing too
      expect(render({ schemaName: 'CoverageJSON 1.0', schemaRule: SCHEMA_RULE })).toContain('>CoverageJSON 2</a>');
    });

    it('cites a schema finding’s own rule beside it', () => {
      const html = render({ schemaName: 'CoverageJSON 1.0', schemaRule: SCHEMA_RULE, findings: [{ path: 'root', message: 'Failed to parse response as JSON', rule: EDR.covjsonContentA }] });
      const words = html.indexOf('Failed to parse response as JSON');
      expect(html.indexOf('>EDR 1.1 /req/covjson/content A, test B.32</a>')).toBeGreaterThan(words);
    });

    it('cites EDR in the version the API declares, and says nothing of it then', () => {
      api.conformsTo = EDR_1_2;
      const html = render({ schemaName: 'CoverageJSON 1.0', schemaRule: SCHEMA_RULE, dataNotes: [{ message: 'outside', line: 3, severity: 'error', rule: EDR.datetimeResponse }] });
      expect(html).toContain('>EDR 1.2 /req/covjson/content B, test B.34</a>');
      expect(html).toContain('>EDR 1.2 /req/core/datetime-response A, test B.53</a>');
      expect(html).toContain('href="https://docs.ogc.org/is/19-086r9/19-086r9.html#_fab3a148-185f-b720-f07c-2b384ea2ba73"');
      expect(html).not.toContain('EDR 1.1');
      expect(html).not.toContain('The API declares');
      api.conformsTo = EDR_1_1;
      const older = render({ dataNotes: [{ message: 'outside', line: 3, severity: 'error', rule: EDR.datetimeResponse }] });
      expect(older).toContain('>EDR 1.1 /req/core/datetime-response A</a>');
      expect(older).not.toContain('The API declares');
    });

    it('says once, above the findings, that an API declaring no EDR version is cited against 1.1', () => {
      const html = render({
        schemaName: 'CoverageJSON 1.0', schemaRule: SCHEMA_RULE,
        dataNotes: [{ message: 'outside', line: 3, severity: 'error', rule: EDR.datetimeResponse }, { message: 'outside the extent', line: 4, severity: 'warning', source: 'collection', rule: EDR.extent }],
      });
      expect(html.split(UNDECLARED).length - 1).toBe(1);
      expect(html.indexOf(UNDECLARED)).toBeLessThan(html.indexOf('>The format<'));
      expect(html).toContain('>EDR 1.1 /req/core/datetime-response A</a>');
    });

    it('cites the loaded API’s version only for a response of that API, and says so of one from elsewhere', () => {
      api.conformsTo = EDR_1_2;
      const notes = [{ message: 'outside', line: 3, severity: 'error' as const, rule: EDR.datetimeResponse }];
      const own = render({ dataNotes: notes, url: 'https://a.example/edr/collections/c/position?coords=POINT(1 2)' });
      expect(own).toContain('>EDR 1.2 /req/core/datetime-response A, test B.53</a>');
      expect(own).not.toContain('The API declares');
      const other = render({ dataNotes: notes, schemaName: 'CoverageJSON 1.0', schemaRule: [COVJSON.conformance, EDR.covjsonContentB], url: 'http://localhost:5193/saved.json' });
      expect(other).toContain('>EDR 1.1 /req/core/datetime-response A</a>');
      expect(other).toContain('>EDR 1.1 /req/covjson/content B, test B.32</a>');
      expect(other).not.toContain('EDR 1.2');
      expect(other.split("This response isn&#x27;t from the API that&#x27;s loaded, so its EDR version isn&#x27;t known; cited against EDR 1.1").length - 1).toBe(1);
    });

    it('says nothing of EDR’s version where nothing cites EDR', () => {
      const html = render({ dataNotes: [{ message: 'Levels aren’t in order', line: 4, severity: 'error', rule: COVJSON.monotonic }] });
      expect(html).not.toContain('The API declares');
      // Nor where EDR's rule has nothing in the version cited
      expect(render({ dataNotes: [{ message: 'a', line: 1, rule: { edr: { '1.2': EDR12.zIgnored } } }] })).not.toContain('The API declares');
    });
  });

});

describe('ResponseChecks: a map', () => {
  // Findings as mapFindings gives them, for a map that came back and one that was refused
  const FINDINGS: MapFindings = {
    map: [
      { severity: 'pass', message: 'Status 200', rule: MAPS1.mapResponseA },
      { severity: 'error', message: 'No Content-Datetime, though the collection has a temporal extent', rule: MAPS1.mapResponseF },
      { severity: 'info', message: 'Content-Datetime 2026-11-16T12:00:00Z, not the 2026-11-16T12:02:00Z asked', rule: MAPS1.datetimeClosest },
    ],
    request: [{ severity: 'info', message: "Pixels aren't square: 4,658 m wide and 4,617 m tall, since 478 × 721 isn't the box's shape. 715 tall would keep it" }],
    browser: [{ severity: 'pass', message: 'Content-Crs and Content-Bbox reached the browser: Access-Control-Expose-Headers: *' }],
  };
  const headings = (html: string) => [...html.matchAll(/<h3[^>]*>(.*?)<\/h3>/g)].map(([, text]) => text);

  it('has its checks under three headings: the map against Maps 1.0, the request, and what the browser could read', () => {
    const html = render({ map: { findings: FINDINGS, success: true } });
    expect(headings(html)).toEqual(['The map, against OGC API – Maps 1.0', 'About the request, not the server', 'What the browser could read']);
    expect(html).not.toContain('No schema applies');
    // The worst first, each with its rule
    const shown = words(html).replace(/\s+/g, ' ');
    expect(shown).toContain('The map, against OGC API – Maps 1.0 No Content-Datetime, though the collection has a temporal extent Maps 1 /req/core/map-response F '
      + 'Content-Datetime 2026-11-16T12:00:00Z, not the 2026-11-16T12:02:00Z asked Maps 1 /per/datetime/closest A Status 200 Maps 1 /req/core/map-response A');
    expect(html).toContain(`href="${MAPS1.mapResponseF.url}"`);
    expect(shown).toContain("About the request, not the server Pixels aren't square");
    expect(['Error', 'Note', 'Passed'].map(label => html.split(`aria-label="${label}"`).length - 1)).toEqual([1, 2, 2]);
  });

  it("calls a refusal's the answer, and leaves out a heading with nothing under it", () => {
    const html = render({ map: { findings: { map: FINDINGS.map, request: [], browser: [] }, success: false } });
    expect(headings(html)).toEqual(['The answer, against OGC API – Maps 1.0 and the API']);
    expect(headings(render({ map: { findings: { map: [], request: FINDINGS.request, browser: [] }, success: false } }))).toEqual(['About the request, not the server']);
  });

  it('says there was nothing to check where a map has no findings', () => {
    expect(render({ map: { findings: { map: [], request: [], browser: [] }, success: false } })).toContain('No schema applies');
  });

  it('puts what else was found under its own headings, apart from the map’s', () => {
    const html = render({ map: { findings: FINDINGS, success: true }, formatNotes: [{ message: 'odd', severity: 'warning' }] });
    expect(headings(html)).toEqual(['The map, against OGC API – Maps 1.0', 'About the request, not the server', 'What the browser could read', 'The format']);
  });
});

describe('ResponseChecks: a fault in the app itself', () => {
  const LOAD = appFault('Failed to load schema: CoverageJSON 1.0', { type: 'schema' });

  it('says the schema wasn’t checked, and why, apart from what’s found of the response', () => {
    const shown = words(render({ schemaName: 'CoverageJSON 1.0', findings: [LOAD] }));
    expect(shown).toContain('CoverageJSON 1.0 schema: not checked');
    expect(shown).toContain('Failed to load schema: CoverageJSON 1.0 A fault in the app, not in the response: not counted against the server');
    expect(shown).not.toContain('No faults found');
  });

  it('marks it as the app’s, and as none of the server’s classes', () => {
    const html = render({ schemaName: 'CoverageJSON 1.0', findings: [LOAD] });
    expect(html.split('aria-label="The app’s"').length - 1).toBe(2);
    for (const label of ['Passed', 'Error', 'Issue', 'Note']) expect(html, label).not.toContain(`aria-label="${label}"`);
  });

  it('counts only the server’s findings beside it', () => {
    const html = render({ schemaName: 'CoverageJSON 1.0', findings: [LOAD, FINDING] });
    expect(words(html)).toContain('CoverageJSON 1.0 schema: not checked');
    expect(html.split('aria-label="Error"').length - 1).toBe(1);
    expect(renderToStaticMarkup(<ChecksTabLabel findings={[LOAD]} />)).toBe('<span>Checks</span>');
    expect(renderToStaticMarkup(<ChecksTabLabel findings={[LOAD, FINDING]} />)).toContain('>1 error<');
  });

  // A validator that threw: not the same as no schema applying
  it('says a check that couldn’t run couldn’t check the response, counting it for nothing', () => {
    const crashed = notChecked('The response', new Error("can't resolve reference #/definitions/x"));
    const html = render({ findings: [crashed] });
    expect(words(html)).toContain("The format The response couldn't be checked: can't resolve reference #/definitions/x A fault in the app, not in the response: not counted against the server");
    expect(html).not.toContain('No schema applies');
    expect(html).toContain('aria-label="The app’s"');
    for (const label of ['Passed', 'Error', 'Issue', 'Note']) expect(html, label).not.toContain(`aria-label="${label}"`);
    expect(renderToStaticMarkup(<ChecksTabLabel findings={[crashed]} />)).toBe('<span>Checks</span>');
  });
});

describe('ChecksTabLabel', () => {
  it('is just the name with no findings', () => {
    expect(renderToStaticMarkup(<ChecksTabLabel findings={[]} />)).toBe('<span>Checks</span>');
  });

  it('adds the whole tally, coloured by the worst, or the notes where there are only notes', () => {
    const colour = (severity: 'error' | 'warning' | 'info') => {
      const html = renderToStaticMarkup(<ChecksTabLabel findings={[{ message: 'a', severity }]} />);
      const name = html.match(/css-[A-Za-z0-9-]+/)?.[0];
      return html.match(new RegExp(`\\.${name}\\{[^}]*[^-]color:([^;}]+)`))?.[1];
    };
    expect(renderToStaticMarkup(<ChecksTabLabel findings={[{ message: 'a', severity: 'error' }, { message: 'b', severity: 'warning' }, { message: 'c', severity: 'info' }]} />)).toContain('>1 error · 1 issue<');
    expect(renderToStaticMarkup(<ChecksTabLabel findings={[{ message: 'a', severity: 'info' }, { message: 'b', severity: 'info' }]} />)).toContain('>2 notes<');
    expect(new Set([colour('error'), colour('warning'), colour('info')]).size).toBe(3);
  });
});
