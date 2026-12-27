import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ValidationPopover, { CauseRow, DocumentRow } from './ValidationPopover';
import { words } from './coverage/cellsTestData';
import type { ValidationError, ValidationResult } from './types/api';
import { UNDECLARED } from './SchemaValidator';
import { causesOf } from './validation/causes';
import { appFault, notChecked } from './validation/severity';
import { harvestedResult } from './validation/__fixtures__/findings';

const state = vi.hoisted(() => ({
  validation: {} as Record<string, unknown>,
  title: null as string | null,
  apiUrl: '',
  openApi: { status: 'none' } as Record<string, unknown>,
  collections: [] as unknown[],
}));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => ({ conformsTo: null, apiUrl: state.apiUrl, title: state.title }) }));
vi.mock('./contexts/ServiceContext', () => ({ useService: () => ({ customServices: [] }) }));
vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => state.validation }));
vi.mock('./contexts/OpenApiContext', () => ({ useOpenApi: () => state.openApi }));
vi.mock('./contexts/CollectionContext', () => ({ useCollection: () => ({ collections: state.collections }) }));
// Open, which the server renderer can't make it
vi.mock('@mui/material/Popover', () => ({ default: ({ children }: { children: unknown }) => <div>{children as never}</div> }));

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

  it('says whether it’s being checked, or wasn’t, with no colour', () => {
    expect(words(row('checking'))).toBe('Collections checking…');
    expect(words(row('not checked'))).toBe('Collections not checked');
    expect(row('not checked')).not.toContain('CheckCircle');
  });

  it('counts its causes, each kind in its colour, red where one is an error', () => {
    const html = row({ problems: 3, errors: 2, notes: 5 });
    expect(words(html)).toBe('Collections 2 errors · 1 issue · 5 notes');
    expect(html).toContain(RED);
    expect(words(row({ problems: 2, errors: 0, notes: 0 }))).toBe('Collections 2 issues');
    expect(row({ problems: 2, errors: 0, notes: 0 })).not.toContain(RED);
  });

  it('says no faults were found, with any notes', () => {
    expect(words(row({ problems: 0, errors: 0, notes: 0 }))).toBe('Collections no faults found');
    expect(words(row({ problems: 0, errors: 0, notes: 2 }))).toBe('Collections no faults found · 2 notes');
    expect(row({ problems: 0, errors: 0, notes: 0 })).toContain('CheckCircle');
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
    state.openApi = { status: 'none' };
    state.collections = [];
  });

  describe('FMI, by cause', () => {
    beforeEach(() => {
      // As the top bar names it, from the app's list of services, and not by its landing page's title
      state.apiUrl = 'https://opendata.fmi.fi/edr';
      state.title = 'SmartMet EDR Server';
      state.openApi = { status: 'ready' };
      state.collections = Array.from({ length: 47 }, (_, i) => ({ id: `c${i}` }));
    });

    it('has the badge count 5 causes, red, where 1,922 findings were found', () => {
      const [classes, number] = badgeOf(render(harvestedResult('fmi')));
      expect(number).toBe('5');
      expect(classes).toContain('MuiBadge-colorError');
    });

    it('says the count on the shield', () => {
      expect(render(harvestedResult('fmi'))).toContain('aria-label="Checks of this API: 2 errors · 3 issues"');
    });

    it('heads the popover with the API’s title, the tally and how many causes from how many findings', () => {
      const text = words(render(harvestedResult('fmi')));
      expect(text).toMatch(/^5 Checks of FMI Open Data 2 errors 3 issues 5 notes 10 causes from 1,922 findings Landing page/);
    });

    it('counts each document as the strip does', () => {
      expect(documentsOf(render(harvestedResult('fmi'))))
        .toMatch(/^Landing page no faults found Conformance no faults found API definition 2 issues Collections 2 errors · 1 issue · 5 notes The API declares/);
    });

    it('lists one row per cause, errors first, then issues, the notes folded under their count', () => {
      const html = render(harvestedResult('fmi'));
      expect(rowsOf(html)).toEqual(['error', 'error', 'warning', 'warning', 'warning', 'info', 'info', 'info', 'info', 'info']);
      const text = words(html);
      expect(text).toContain('A number, not a string or null 44 places in 22 collections');
      expect(text).toContain('No default_output_format 329 places: 7 query types in 47 collections');
      expect(text).toContain('The API docs mark corridor-height optional; EDR requires it 47 collections');
      expect(html).toMatch(/aria-expanded="false"[^>]*>.*?5 notes/);
      expect(text.indexOf('5 notes No title')).toBeGreaterThan(text.indexOf('height-units'));
    });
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

    it('none found: no badge, the verified shield, and what was checked', () => {
      state.openApi = { status: 'ready' };
      state.collections = Array.from({ length: 68 }, (_, i) => ({ id: `c${i}` }));
      const html = render({ ...harvestedResult('meteocore'), openApiValidation: section(true, 'OpenAPI 3.0 schema') });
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
    });

    it('assumed: says which schema it was checked against, and why', () => {
      const assumed = section(false, `OGC API EDR Part 1 v1.1${UNDECLARED}`);
      const html = render({ isValid: false, errors: [{ message: 'x', section: 'Collections', severity: 'warning' }], landingPageValidation: assumed, collectionsValidation: assumed, conformanceValidation: assumed });
      expect(words(html)).toContain('Checked against OGC API EDR Part 1 v1.1, assumed: the API declares no class the app knows.');
    });

    it('thousands: separates them, and lists 50 causes before the rest on request', () => {
      const many: ValidationError[] = Array.from({ length: 1234 }, (_, i) => ({ message: `cause ${i % 87}`, section: 'Collections', severity: 'warning' }));
      const html = render({ isValid: false, errors: many, ...SECTIONS });
      expect(words(html)).toContain('87 causes from 1,234 findings');
      expect(badgeOf(html)[1]).toBe('87');
      expect(rowsOf(html)).toHaveLength(50);
      expect(words(html)).toContain('Show 37 more causes');
    });

    it('a load that failed: its cause, as rated, and every other document unchecked', () => {
      const notFound: ValidationError = { title: 'Not Found', check: 'reach.not-found', message: `landing page returned 404. URL: ${API}`, type: 'network', section: 'landing page' };
      const html = render({ isValid: false, errors: [notFound], schemaCount: 0 }, { landingPage: API });
      expect(badgeOf(html)).toEqual([expect.stringContaining('MuiBadge-colorError'), '1']);
      expect(documentsOf(html)).toBe(`Landing page 1 error Conformance not checked Collections not checked Not Found Landing page · Landing page returned 404. URL: ${API}`);
    });

    it('counts a collection’s locations, once open, on a row of their own and in the badge', () => {
      const html = render({ isValid: false, errors: [{ message: 'no id', section: 'Locations', severity: 'warning' }], ...SECTIONS, locationsValidation: section(false) });
      expect(documentsOf(html)).toContain('Collections no faults found Locations 1 issue');
      expect(badgeOf(html)[1]).toBe('1');
    });

    it('counts a link the landing page lacks on the landing page, as the strip does, and leaves a document not asked for unchecked', () => {
      const html = render({ isValid: false, errors: [{ message: 'No data link', title: 'Collections Link Missing', section: 'data link', check: 'landing.data-link' }], ...SECTIONS }, { landingPage: URLS.landingPage, collections: URLS.collections });
      expect(documentsOf(html)).toBe('Landing page 1 error Conformance not checked Collections no faults found Collections Link Missing Landing page · No data link');
      expect(html).toContain(RED);
      expect(html).not.toContain(ORANGE);
    });
  });
});
