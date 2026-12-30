import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ValidationPopover, { CauseRow, DocumentRow } from './ValidationPopover';
import { words } from './coverage/cellsTestData';
import type { ValidationError, ValidationResult } from './types/api';
import { UNDECLARED } from './SchemaValidator';
import { causesOf } from './validation/causes';
import type { CauseFilter } from './validation/causeFilter';
import { appFault, notChecked } from './validation/severity';
import { checkedSections, DECLARED, harvestedResult } from './validation/__fixtures__/findings';
import { passedOverFinding, unavailable, WebPageError } from './validation/openapi/loadServiceDescription';

const state = vi.hoisted(() => ({
  validation: {} as Record<string, unknown>,
  title: null as string | null,
  apiUrl: '',
  conformsTo: null as string[] | null,
  openApi: { status: 'none' } as Record<string, unknown>,
  collections: [] as unknown[],
  // The causes the popover lists when it opens, as pressing a chip or a document's row would leave them
  filter: { severity: null, document: null } as CauseFilter,
  // A phone's width, where the checks are a sheet over the whole screen
  phone: false,
}));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => ({ conformsTo: state.conformsTo, apiUrl: state.apiUrl, title: state.title }) }));
vi.mock('./validation/causeFilter', async importOriginal => ({
  ...await importOriginal<typeof import('./validation/causeFilter')>(),
  get NO_FILTER() { return state.filter; },
}));
vi.mock('./contexts/ServiceContext', () => ({ useService: () => ({ customServices: [] }) }));
vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => state.validation }));
vi.mock('./contexts/OpenApiContext', () => ({ useOpenApi: () => state.openApi }));
vi.mock('./contexts/CollectionContext', () => ({ useCollection: () => ({ collections: state.collections }) }));
// Open, which the server renderer can't make it
vi.mock('@mui/material/Popover', () => ({ default: ({ children }: { children: unknown }) => <div>{children as never}</div> }));
vi.mock('@mui/material/Dialog', () => ({ default: ({ children }: { children: unknown }) => <div data-sheet="">{children as never}</div> }));
vi.mock('@mui/material/useMediaQuery', () => ({ default: () => state.phone }));

// The schemas a load picks come from the app's public directory
beforeAll(() => vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(join('public', url), 'utf8'))));
afterAll(() => vi.unstubAllGlobals());

const RED = 'color:#d32f2f';
const ORANGE = 'color:#ed6c02';

const API = 'https://a.example/edr';
const URLS = { landingPage: `${API}/`, conformance: `${API}/conformance`, collections: `${API}/collections` };
const section = (isValid = true, schema = 'EDR 1.2') => ({ isValid, errors: null, schemaResults: [{ schema, isValid }] });
const SECTIONS = { landingPageValidation: section(), collectionsValidation: section(), conformanceValidation: section() };

const render = (validationResult: ValidationResult, endpointUrls: object = URLS) => {
  state.validation = { validationResult, endpointUrls };
  return renderToStaticMarkup(<ValidationPopover />);
};
// The badge's classes and what it says
const badgeOf = (html: string) => html.match(/class="(MuiBadge-badge[^"]*)"[^>]*>([^<]*)</)!.slice(1);
// The kinds of the cause rows, in order
const rowsOf = (html: string) => [...html.matchAll(/<li[^>]*data-severity="([a-z]+)"/g)].map(match => match[1]);
// The text from the document rows on
const documentsOf = (html: string) => {
  const text = words(html);
  return text.slice(text.indexOf('Landing page'));
};

describe('DocumentRow', () => {
  const row = (state: Parameters<typeof DocumentRow>[0]['state']) => renderToStaticMarkup(<DocumentRow label="Collections" state={state} />);
  const checked = (problems: number, errors: number, notes: number) => ({ counts: { problems, errors, notes }, checked: true });
  const unchecked = (problems: number, errors: number, notes: number) => ({ counts: { problems, errors, notes }, checked: false });

  it('says whether it’s being checked, or wasn’t, with no colour', () => {
    expect(words(row('checking'))).toBe('Collections checking…');
    expect(words(row(unchecked(0, 0, 0)))).toBe('Collections not checked');
    expect(row(unchecked(0, 0, 0))).not.toContain('CheckCircle');
    expect(row(unchecked(0, 0, 0))).not.toContain(ORANGE);
  });

  // A request of its own that failed is a cause the badge counts, and the document wasn't checked all the same
  it('counts the errors and issues of one not checked beside saying so, and never its notes', () => {
    const html = row(unchecked(1, 0, 2));
    expect(words(html)).toBe('Collections 1 issue · not checked');
    expect(html).toContain(ORANGE);
    expect(html).not.toContain('CheckCircle');
    expect(words(row(unchecked(1, 1, 0)))).toBe('Collections 1 error · not checked');
    expect(words(row(unchecked(0, 0, 1)))).toBe('Collections not checked');
  });

  it('counts its causes, each kind in its colour, red where one is an error', () => {
    const html = row(checked(3, 2, 5));
    expect(words(html)).toBe('Collections 2 errors · 1 issue · 5 notes');
    expect(html).toContain(RED);
    expect(words(row(checked(2, 0, 0)))).toBe('Collections 2 issues');
    expect(row(checked(2, 0, 0))).not.toContain(RED);
  });

  it('says no faults were found, with any notes', () => {
    expect(words(row(checked(0, 0, 0)))).toBe('Collections no faults found');
    expect(words(row(checked(0, 0, 2)))).toBe('Collections no faults found · 2 notes');
    expect(row(checked(0, 0, 0))).toContain('CheckCircle');
  });
});

describe('CauseRow', () => {
  const fmi = causesOf(harvestedResult('fmi').errors);

  it('gives a cause its kind, title, places, generalised place and rule', () => {
    const values = fmi.find(cause => cause.where === '/extent/custom/*/values/*')!;
    const html = renderToStaticMarkup(<CauseRow cause={values} />);
    expect(html).toContain('aria-label="Error"');
    expect(words(html)).toMatch(/^A number, not a string or null 131 places in 22 collections \/extent\/custom\/\*\/values\/\* \S+/);
    expect(html).toContain('href="https://');
  });

  it('gives the pointer of one place, and names its document instead of repeating it', () => {
    const href = causesOf(harvestedResult('geomet').errors)[0];
    expect(words(renderToStaticMarkup(<CauseRow cause={href} />))).toMatch(/^An object, not a string \/links\/0\/href Landing page/);
  });

  it('says where several schemas found it, and where alternatives were folded into it', () => {
    const geomet = causesOf(harvestedResult('geomet').errors);
    const said = (where: string) => words(renderToStaticMarkup(<CauseRow cause={geomet.find(cause => cause.where === where)!} />));
    expect(said('/links/*/href')).toContain('· found by 3 schemas');
    expect(said('/extent/temporal/interval/*/*')).toContain('· found by 2 schemas');
    expect(said('/paths/*/get/parameters/*/schema/type')).toContain('· 2 folded in');
    expect(said('/paths/*/post/responses/*/content/*/schema/oneOf/*')).toContain('· 3 folded in');
    const values = words(renderToStaticMarkup(<CauseRow cause={fmi.find(cause => cause.where === '/extent/custom/*/values/*')!} />));
    expect(values).not.toContain('found by');
    expect(values).not.toContain('folded in');
  });

  it('opens in place: FMI’s values say what was found, 8 of their collections, 5 places, and how to see all 131', () => {
    const values = fmi.find(cause => cause.where === '/extent/custom/*/values/*')!;
    const closed = renderToStaticMarkup(<CauseRow cause={values} />);
    expect(closed).toContain('aria-expanded="false"');
    expect(words(closed)).not.toContain('Found');
    const html = renderToStaticMarkup(<CauseRow cause={values} defaultOpen onOpen={() => {}} />);
    expect(html).toContain('aria-expanded="true"');
    const text = words(html);
    expect(text).toContain('Found 180, 360, 720, 1440, 60 and 10 more (numbers) Expected a string or null');
    expect(html.split('aria-pressed=').length - 1).toBe(8);
    expect(text).toContain('+14 more');
    expect(html.split('title="Open in Raw at this place"').length - 1).toBe(5);
    expect(text).toContain('Show all 131 places Open in Raw');
  });

  // The CSS emotion wrote for the element that opens with the tag given
  const cssOf = (html: string, tag: RegExp) => {
    const element = html.match(tag)?.[0] ?? '';
    const names = [...element.matchAll(/\b(css-[A-Za-z0-9-]+)/g)].map(match => match[1]);
    return names.map(name => html.match(new RegExp(`\\.${name}\\{[^<]*`))?.[0] ?? '').join('');
  };
  const TITLE_AND_PLACES = /<span[^>]*data-title-and-places[^>]*>/;

  it('puts the places beside the title where both fit on its line, and under it where they don’t, at any width', () => {
    const queries = fmi.find(cause => cause.where === '/data_queries/*/link/variables' && cause.member === 'default_output_format')!;
    for (const here of [undefined, 'ecmwf']) {
      const html = renderToStaticMarkup(<CauseRow cause={queries} here={here} />);
      // The title and its places share one line that wraps: no column of the row's own for the places
      const line = html.slice(html.search(TITLE_AND_PLACES), html.indexOf('</span></span>', html.search(TITLE_AND_PLACES)));
      expect(words(line)).toBe(here ? 'No default_output_format in variables 7 places here · 329 in 47 collections' : 'No default_output_format in variables 329 places: 7 query types in 47 collections');
      expect(cssOf(html, TITLE_AND_PLACES)).toMatch(/display:flex;[^}]*flex-wrap:wrap/);
      expect(html).not.toContain('fit-content');
      // Neither by the window's width nor by the pane's: it wraps where it must
      expect(html).not.toMatch(/@media[^{]*width|@container/);
      // The title takes what the line leaves, and breaks inside a word only where the word is wider than the row
      const title = cssOf(html, /<button[^>]*aria-controls[^>]*>/);
      expect(title).toMatch(/flex:1 1 auto/);
      expect(title).toContain('overflow-wrap:break-word');
      expect(title).not.toMatch(/overflow-wrap:anywhere|word-break/);
    }
  });

  // A row's text as it copies, and with each place it may break shown as |
  const copied = (html: string) => words(html);
  const breaksOf = (html: string) => words(html.replace(/<wbr\/>/g, '|'));

  it('breaks a pointer only after a /, whether it’s the generalised place or the one place, and copies it as it is', () => {
    const queries = fmi.find(cause => cause.where === '/data_queries/*/link/variables' && cause.member === 'default_output_format')!;
    const response = causesOf(queries.findings, 'response')[0];
    for (const [cause, here] of [[queries, undefined], [queries, 'ecmwf'], [response, undefined]] as const) {
      const html = renderToStaticMarkup(<CauseRow cause={cause} here={here} />);
      const pointer = cause.where;
      expect(breaksOf(html)).toContain(pointer.replace(/\//g, '/|').replace(/\|$/, ''));
      expect(copied(html)).toContain(` ${pointer} `);
    }
    expect(breaksOf(renderToStaticMarkup(<CauseRow cause={response} />))).toContain('/|collections/|*/|data_queries/|*/|link/|variables');
    // The one place, said whole as its pointer, likewise
    const href = causesOf(harvestedResult('geomet').errors)[0];
    const html = renderToStaticMarkup(<CauseRow cause={href} />);
    expect(breaksOf(html)).toMatch(/^An object, not a string \/\|links\/\|0\/\|href Landing page/);
    expect(copied(html)).toMatch(/^An object, not a string \/links\/0\/href Landing page/);
    // Inside a segment only where it's wider than the row: the box still lets it
    expect(cssOf(html, /<span[^>]*class="[^"]*MuiTypography-caption[^"]*"[^>]*>(?=\/)/)).toContain('overflow-wrap:anywhere');
  });

  it('the app’s own never open', () => {
    const [cause] = causesOf([notChecked('The landing page', new Error('boom'), { section: 'landing page' })]);
    const html = renderToStaticMarkup(<CauseRow cause={cause} defaultOpen />);
    expect(html).not.toContain('aria-expanded');
    expect(words(html)).not.toContain('Open in Raw');
  });

  describe('cites only the standards the API declares', () => {
    const definition = causesOf(harvestedResult('geomet').errors).find(cause => cause.where === '/info/termsOfService')!;
    const cited = () => words(renderToStaticMarkup(<CauseRow cause={definition} />));
    afterEach(() => { state.conformsTo = null; });

    it('GeoMet’s API definition: Common 1 and Features 1, which it declares, and not EDR, which it doesn’t', () => {
      state.conformsTo = [
        'http://www.opengis.net/spec/ogcapi-common-1/1.0/conf/oas30',
        'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/oas30',
      ];
      expect(cited()).toBe('An object, not a string /info/termsOfService API definition Common 1 /req/oas30/oas-definition-2 A Features 1 /req/oas30/oas-definition-2 A');
    });

    it('every standard it was held to, said to be assumed, where the API declares none of them', () => {
      state.conformsTo = ['http://www.opengis.net/spec/ogcapi-coverages-1/1.0/conf/core'];
      expect(cited()).toContain('EDR 1.1 /req/oas30/oas-definition-2 A, test B.38 Common 1 /req/oas30/oas-definition-2 A Features 1 /req/oas30/oas-definition-2 A (not declared: assumed)');
    });

    it('every one where what the API declares isn’t known', () => {
      expect(cited()).toContain('API definition EDR 1.1 /req/oas30/oas-definition-2 A, test B.38 Common 1');
      expect(cited()).not.toContain('assumed');
    });
  });

  it('marks the app’s own with the wrench, in grey', () => {
    const [cause] = causesOf([notChecked('The landing page', new Error('boom'), { section: 'landing page' })]);
    const html = renderToStaticMarkup(<CauseRow cause={cause} />);
    expect(html).toContain('aria-label="The app’s"');
    expect(words(html)).toBe('The landing page couldn\'t be checked: boom Landing page');
  });
});

describe('ValidationPopover', () => {
  beforeEach(() => {
    state.title = null;
    state.apiUrl = '';
    state.conformsTo = null;
    state.openApi = { status: 'none' };
    state.collections = [];
    state.filter = { severity: null, document: null };
    state.phone = false;
  });

  describe('FMI, by cause', () => {
    beforeEach(() => {
      // As the top bar names it, from the app's list of services, and not by its landing page's title
      state.apiUrl = 'https://opendata.fmi.fi/edr';
      state.title = 'SmartMet EDR Server';
      state.openApi = { status: 'ready' };
      state.collections = Array.from({ length: 47 }, (_, i) => ({ id: `c${i}` }));
    });

    it('has the badge count 7 causes, red, where 1,962 findings were found', () => {
      const [classes, number] = badgeOf(render(harvestedResult('fmi')));
      expect(number).toBe('7');
      expect(classes).toContain('MuiBadge-colorError');
    });

    it('says the count on the shield', () => {
      expect(render(harvestedResult('fmi'))).toContain('aria-label="Checks of this API: 2 errors · 5 issues"');
    });

    it('heads the popover with the API’s title, the tally and how many causes from how many findings', () => {
      const text = words(render(harvestedResult('fmi')));
      expect(text).toMatch(/^7 Checks of FMI Open Data 2 errors 5 issues 5 notes 12 causes from 1,962 findings Landing page/);
    });

    it('counts each document as the strip does', () => {
      expect(documentsOf(render(harvestedResult('fmi'))))
        .toMatch(/^Landing page no faults found Conformance no faults found API definition 2 issues Collections 2 errors · 3 issues · 5 notes The API declares/);
    });

    it('lists one row per cause, errors first, then issues, the notes folded under their count', () => {
      const html = render(harvestedResult('fmi'));
      expect(rowsOf(html)).toEqual(['error', 'error', 'warning', 'warning', 'warning', 'warning', 'warning', 'info', 'info', 'info', 'info', 'info']);
      const text = words(html);
      expect(text).toContain('A number, not a string or null 44 places in 22 collections');
      // Its entries' field checks, a cause each across the collections
      expect(text).toContain('No description 20 collections');
      expect(text).toContain('No keywords 20 collections');
      expect(text).toContain('No default_output_format in variables 329 places: 7 query types in 47 collections');
      // The variables' description apart from the entries', by where it's missing
      expect(text).toContain('No description in variables 329 places: 7 query types in 47 collections');
      expect(text).toContain('The API definition marks corridor-height optional; EDR requires it 47 collections');
      expect(html).toMatch(/aria-expanded="false"[^>]*>(?:(?!<\/button>).)*>Notes<\/span>(?:(?!<\/button>).)*5 notes/);
      expect(text.indexOf('Notes 5 notes No title in variables')).toBeGreaterThan(text.indexOf('height-units'));
    });
  });

  // The API definition as OpenApiContext reports it once checked, with what it found
  const checkedDefinition = (result: ValidationResult, version: string): ValidationResult => ({
    ...result,
    openApiValidation: { ...result.openApiValidation!, schemaResults: [{ schema: `OpenAPI ${version} schema`, isValid: true }, { schema: 'EDR consistency', isValid: false }] },
  });

  describe('says under the causes what the API was checked against', () => {
    beforeEach(() => {
      state.openApi = { status: 'ready' };
      state.collections = [{ id: 'a' }];
    });

    it('FMI: the EDR versions it declares, Common 1 and 2, OpenAPI 3.1 and the definition against the collections', async () => {
      const html = render(checkedDefinition({ ...harvestedResult('fmi'), ...await checkedSections(DECLARED.fmi) }, '3.1'));
      expect(words(html)).toMatch(/ Checked against EDR 1\.2 and EDR 1\.0 \(1\.0\.1 corrigendum\), Common 1 and Common 2 \(not yet published\); OpenAPI 3\.1; the API definition against the collections\.$/);
      expect(html.split('Checked against').length - 1).toBe(1);
    });

    it('KNMI: EDR 1.0 and Common 2, as its Common 1 class is misspelt', async () => {
      const html = render(checkedDefinition({ ...harvestedResult('knmi'), ...await checkedSections(DECLARED.knmi) }, '3.1'));
      expect(words(html)).toMatch(/ Checked against EDR 1\.0 \(1\.0\.1 corrigendum\) and Common 2 \(not yet published\); OpenAPI 3\.1; the API definition against the collections\.$/);
    });

    it('on a phone too, at the end of the sheet', async () => {
      state.phone = true;
      const html = render(checkedDefinition({ ...harvestedResult('knmi'), ...await checkedSections(DECLARED.knmi) }, '3.1'));
      expect(html).toContain('data-sheet');
      expect(html.split('Checked against').length - 1).toBe(1);
      expect(words(html)).toMatch(/ Checked against EDR 1\.0 \(1\.0\.1 corrigendum\) and Common 2 \(not yet published\); OpenAPI 3\.1; the API definition against the collections\.$/);
    });
  });

  describe('the filter', () => {
    beforeEach(() => {
      state.apiUrl = 'https://opendata.fmi.fi/edr';
      state.openApi = { status: 'ready' };
      state.collections = Array.from({ length: 47 }, (_, i) => ({ id: `c${i}` }));
    });
    const count = (html: string, text: string) => html.split(text).length - 1;
    const filtered = (filter: CauseFilter) => {
      state.filter = filter;
      return render(harvestedResult('fmi'));
    };

    it('is pressed from the kinds’ chips and the rows of the documents with causes, none pressed at first', () => {
      const html = render(harvestedResult('fmi'));
      // 3 kinds and 2 documents: the landing page and conformance, with no causes, filter nothing
      expect(count(html, 'aria-pressed="false"')).toBe(5);
      expect(count(html, 'aria-pressed="true"')).toBe(0);
      expect(words(html)).not.toContain('Show all');
    });

    it('lists the causes of one kind, its chip pressed, and says so', () => {
      const html = filtered({ severity: 'error', document: null });
      expect(rowsOf(html)).toEqual(['error', 'error']);
      expect(count(html, 'aria-pressed="true"')).toBe(1);
      expect(words(html)).toContain('2 of 12 causes: errors Show all');
    });

    it('lists the notes open where they’re the kind chosen', () => {
      const html = filtered({ severity: 'info', document: null });
      expect(rowsOf(html)).toEqual(['info', 'info', 'info', 'info', 'info']);
      // One per cause, and no folded heading
      expect(count(html, 'aria-expanded=')).toBe(5);
    });

    it('lists a document’s causes, its row pressed', () => {
      const html = filtered({ severity: null, document: 'openApi' });
      expect(rowsOf(html)).toEqual(['warning', 'warning']);
      expect(words(html)).toContain('2 of 12 causes: in API definition Show all');
      expect(count(html, 'aria-pressed="true"')).toBe(1);
    });

    it('lists what both let through, and says where nothing is', () => {
      expect(rowsOf(filtered({ severity: 'warning', document: 'collections' }))).toEqual(['warning', 'warning', 'warning']);
      const none = filtered({ severity: 'error', document: 'openApi' });
      expect(rowsOf(none)).toEqual([]);
      expect(words(none)).toContain('No errors in API definition Show all');
      expect(count(none, 'aria-pressed="true"')).toBe(2);
    });
  });

  it('GeoMet: no note on EDR’s version, as it declares no EDR and no cause cites it', () => {
    state.apiUrl = 'https://api.weather.gc.ca';
    const result = harvestedResult('geomet');
    expect(words(render(result))).toContain('The API declares no EDR version');
    state.conformsTo = ['http://www.opengis.net/spec/ogcapi-common-1/1.0/conf/core', 'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core'];
    expect(words(render(result))).not.toContain('EDR version');
  });

  describe('the states', () => {
    it('checking: says so while the API definition is checked, its causes last', () => {
      state.openApi = { status: 'ready' };
      state.collections = [{ id: 'a' }];
      const html = render({ isValid: true, errors: null, schemaCount: 1, ...SECTIONS });
      expect(words(html)).toContain('Checks of this API Checking…');
      expect(documentsOf(html)).toContain('API definition checking…');
      state.openApi = { status: 'loading' };
      expect(words(render({ isValid: false, errors: [{ message: 'e', section: 'Collections' }], ...SECTIONS }))).toContain('1 cause from 1 finding · checking…');
    });

    it('MeteoCore: its one cause, 14 collections without keywords, an issue in orange', () => {
      state.openApi = { status: 'ready' };
      state.collections = Array.from({ length: 68 }, (_, i) => ({ id: `c${i}` }));
      const html = render({ ...harvestedResult('meteocore'), openApiValidation: section(true, 'OpenAPI 3.0 schema') });
      expect(badgeOf(html)).toEqual([expect.stringContaining('MuiBadge-colorWarning'), '1']);
      expect(rowsOf(html)).toEqual(['warning']);
      expect(words(html)).toContain('No keywords 14 collections');
    });

    it('none found: no badge, the verified shield, and what was checked', () => {
      state.openApi = { status: 'ready' };
      state.collections = Array.from({ length: 68 }, (_, i) => ({ id: `c${i}` }));
      const html = render({ isValid: true, errors: null, schemaCount: 1, ...SECTIONS, openApiValidation: section(true, 'OpenAPI 3.0 schema') });
      expect(badgeOf(html)[0]).toContain('MuiBadge-invisible');
      expect(html).toContain('VerifiedUser');
      expect(html).toContain('aria-label="Checks of this API"');
      expect(words(html)).toContain('No faults found in what was checked: the landing page, conformance, the API definition and 68 collections');
      expect(rowsOf(html)).toEqual([]);
    });

    it('only notes: no badge, and the notes said apart', () => {
      const html = render({ isValid: true, errors: [{ message: 'n', section: 'Collections', severity: 'info' }, { message: 'm', section: 'Conformance', severity: 'info' }], ...SECTIONS });
      expect(badgeOf(html)[0]).toContain('MuiBadge-invisible');
      expect(words(html)).toContain('Checks of this API 2 notes No errors or issues · 2 notes');
      expect(documentsOf(html)).toContain('Conformance no faults found · 1 note');
    });

    it('not checked: a check that threw leaves its document unchecked, its reason under the app’s, never counted', () => {
      const threw = notChecked('The landing page', new Error('schema blew up'), { section: 'landing page', type: 'unknown' });
      const html = render({ isValid: true, errors: [threw], ...SECTIONS });
      expect(documentsOf(html)).toContain('Landing page not checked Conformance no faults found');
      expect(badgeOf(html)[0]).toContain('MuiBadge-invisible');
      expect(words(html)).toContain('The app’s: a fault in this app, not counted against the server The landing page couldn\'t be checked: schema blew up');
      expect(rowsOf(html)).toEqual(['app']);
    });

    it('no schema: each of the load’s documents unchecked, and how to try again', () => {
      const none = appFault('No schemas loaded. Validation skipped.', { check: 'app.no-schema' });
      const unchecked = { isValid: true, errors: [none] };
      const html = render({ isValid: true, errors: [none, none, none], schemaCount: 0, landingPageValidation: unchecked, collectionsValidation: unchecked, conformanceValidation: unchecked });
      expect(documentsOf(html)).toBe('Landing page not checked Conformance not checked Collections not checked '
        + 'The app’s: a fault in this app, not counted against the server Not checked: the app couldn\'t load its schemas. Reload to try again.');
      expect(rowsOf(html)).toEqual(['app']);
      // Nor that it was checked against anything
      expect(html).not.toContain('Checked against');
    });

    it('assumed: says under the causes which schema it was checked against, and why, and counts the causes as issues', () => {
      const assumed = section(false, `OGC API EDR Part 1 v1.1${UNDECLARED}`);
      const html = render({ isValid: false, errors: [{ message: 'x', section: 'Collections', severity: 'warning' }], landingPageValidation: assumed, collectionsValidation: assumed, conformanceValidation: assumed });
      expect(words(html)).toMatch(/ X Collections Checked against EDR 1\.1, assumed: the API declares no class the app knows\.$/);
      expect(badgeOf(html)).toEqual([expect.stringContaining('MuiBadge-colorWarning'), '1']);
    });

    it('thousands: separates them, and lists 50 causes before the rest on request', () => {
      const many: ValidationError[] = Array.from({ length: 1234 }, (_, i) => ({ message: `cause ${i % 87}`, section: 'Collections', severity: 'warning' }));
      const html = render({ isValid: false, errors: many, ...SECTIONS });
      expect(words(html)).toContain('87 causes from 1,234 findings');
      expect(badgeOf(html)[1]).toBe('87');
      expect(rowsOf(html)).toHaveLength(50);
      expect(words(html)).toContain('Show 37 more causes');
    });

    it('a load that failed: its cause, as rated, and every document unchecked, the landing page too', () => {
      const notFound: ValidationError = { title: 'Not found', check: 'reach.not-found', message: `landing page returned 404. URL: ${API}`, type: 'network', section: 'landing page' };
      const html = render({ isValid: false, errors: [notFound], schemaCount: 0 }, { landingPage: API });
      expect(badgeOf(html)).toEqual([expect.stringContaining('MuiBadge-colorError'), '1']);
      expect(words(html)).toContain('1 cause from 1 finding · the landing page, conformance and the list of collections not checked');
      expect(documentsOf(html)).toBe(`Landing page 1 error · not checked Conformance not checked Collections not checked Not found Landing page · Landing page returned 404. URL: ${API}`);
    });

    it('a landing page with no answer, a note: nothing counted, nothing checked, and no verified shield', () => {
      const unreachable: ValidationError = { title: 'Connection failed', check: 'reach.unreachable', message: 'Unable to connect to landing page.', type: 'network', section: 'landing page', severity: 'info' };
      const html = render({ isValid: false, errors: [unreachable], schemaCount: 0 }, { landingPage: API });
      expect(badgeOf(html)[0]).toContain('MuiBadge-invisible');
      expect(words(html)).toContain('1 note The landing page, conformance and the list of collections not checked Landing page not checked');
      expect(words(html)).not.toMatch(/no faults found/i);
      expect(html).not.toContain('VerifiedUser');
    });

    // DMI's forecast EDR: its API definition answers, but with no Access-Control-Allow-Origin, so the browser may not
    // read it, though the landing page and the collections have one
    describe('an API definition the browser may not read', () => {
      const blocked = unavailable(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }));
      const dmi = (finding: ValidationError): ValidationResult => ({
        isValid: false, errors: [finding], schemaCount: 1, ...SECTIONS, openApiValidation: { isValid: false, errors: [finding], schemaResults: [] },
      });
      beforeEach(() => {
        state.openApi = { status: 'error' };
        state.collections = [{ id: 'a' }, { id: 'b' }];
      });

      it('counts it on the badge, an issue in orange, with no verified shield', () => {
        const html = render(dmi(blocked));
        expect(badgeOf(html)).toEqual([expect.stringContaining('MuiBadge-colorWarning'), '1']);
        expect(html).toContain('aria-label="Checks of this API: 1 issue"');
        expect(html).not.toContain('VerifiedUser');
      });

      it('says what was checked, and that the API definition was not', () => {
        const html = render(dmi(blocked));
        expect(words(html)).toMatch(/^1 Checks of this API 1 issue 1 cause from 1 finding · the API definition not checked Landing page/);
        expect(documentsOf(html)).toMatch(/^Landing page no faults found Conformance no faults found API definition 1 issue · not checked Collections no faults found /);
      });

      it('lists its cause in its own words, citing cross-origin requests', () => {
        const html = render(dmi(blocked));
        expect(rowsOf(html)).toEqual(['warning']);
        expect(words(html)).toContain('The browser got no answer it may read from the API definition\'s URL. The landing page did answer, so that URL most likely sends no CORS headers (Access-Control-Allow-Origin). API definition');
        expect(html).toContain('Recommendation 3');
        expect(html).toContain('cross-origin');
      });

      // Credentials are the user's to give: a note, which still leaves the document unchecked
      it('never says no faults were found where it asked for credentials, nor shows the verified shield', () => {
        const html = render({ ...dmi(unavailable(Object.assign(new Error('401'), { isAxiosError: true, response: { status: 401 } }))), isValid: true });
        expect(badgeOf(html)[0]).toContain('MuiBadge-invisible');
        expect(words(html)).toContain('No errors or issues in what was checked: the landing page, conformance and 2 collections · the API definition not checked');
        expect(words(html)).not.toMatch(/no faults found in/i);
        expect(documentsOf(html)).toContain('API definition not checked');
        expect(html).toContain('GppMaybe');
        expect(html).not.toContain('VerifiedUser');
      });
    });

    // Vedur links a web page first as its API definition, and the document second: the document is read and checked,
    // and the link to the page is the landing page's to fix
    it('a second API definition link read where the first is a web page: the landing page’s issue, the definition checked', () => {
      state.openApi = { status: 'ready' };
      state.collections = [{ id: 'a' }];
      const page = { rel: 'service-desc', type: 'application/vnd.oai.openapi+json;version=3.1.0', href: 'https://api.vedur.is/weather/rodeo/docs' };
      const document = { rel: 'service-desc', type: 'application/json', href: 'https://api.vedur.is/weather/openapi.json' };
      const passed = passedOverFinding({ link: page, error: new WebPageError('a web page') }, document, 2)!;
      const html = render({ isValid: false, errors: [passed], schemaCount: 1, ...SECTIONS, openApiValidation: section(true, 'OpenAPI 3.1 schema') });
      expect(badgeOf(html)).toEqual([expect.stringContaining('MuiBadge-colorWarning'), '1']);
      expect(words(html)).toContain('1 cause from 1 finding Landing page');
      expect(words(html)).not.toContain('not checked');
      expect(documentsOf(html)).toMatch(/^Landing page 1 issue Conformance no faults found API definition no faults found Collections no faults found /);
      expect(words(html)).toContain('The landing page links 2 API definitions (service-desc). /weather/rodeo/docs, typed application/vnd.oai.openapi+json;version=3.1.0, answers with a web page, so the definition was read from /weather/openapi.json.');
    });

    it('counts a collection’s locations, once open, on a row of their own and in the badge', () => {
      const html = render({ isValid: false, errors: [{ message: 'no id', section: 'Locations', severity: 'warning' }], ...SECTIONS, locationsValidation: section(false) });
      expect(documentsOf(html)).toContain('Collections no faults found Locations 1 issue');
      expect(badgeOf(html)[1]).toBe('1');
    });

    it('counts a link the landing page lacks on the landing page, as the strip does, and leaves a document not asked for unchecked', () => {
      const html = render({ isValid: false, errors: [{ message: 'No data link', title: 'Collections link missing', section: 'data link', check: 'landing.data-link' }], ...SECTIONS }, { landingPage: URLS.landingPage, collections: URLS.collections });
      expect(documentsOf(html)).toBe('Landing page 1 error Conformance not checked Collections no faults found Collections link missing Landing page · No data link');
      expect(html).toContain(RED);
      expect(html).not.toContain(ORANGE);
    });
  });
});
