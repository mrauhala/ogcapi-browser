import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CollectionChecks from './CollectionChecks';
import { words } from './coverage/cellsTestData';
import { openerHere } from './hooks/useCauseOpener';
import type { Collection, Place, ValidationResult } from './types/api';
import { causesOf, type Cause } from './validation/causes';
import { entryChecks, entrySummary, notChecked, tally } from './validation/severity';
import { DECLARED, harvestedResult, HARVESTS, type HarvestName } from './validation/__fixtures__/findings';
import polytope from './validation/__fixtures__/polytope-edr-maps.json';

// The loaded API's conformance, which says which EDR version is cited, and how its API definition stands
const api = vi.hoisted(() => ({ conformsTo: null as readonly string[] | null, openApi: 'none' }));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => ({ conformsTo: api.conformsTo, apiUrl: 'https://a.example', captured: {} }) }));
vi.mock('./contexts/OpenApiContext', () => ({ useOpenApi: () => ({ status: api.openApi, captured: null }) }));
vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => ({ validationResult: { isValid: true, errors: null }, endpointUrls: {}, rawResponses: {} }) }));
afterEach(() => {
  api.conformsTo = null;
  api.openApi = 'none';
});

const CONFORMS: Record<HarvestName, readonly string[] | null> = { fmi: DECLARED.fmi, knmi: DECLARED.knmi, polytope: polytope.conformsTo, geomet: null, meteocore: null };
const EDR_1_2 = ['http://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core'];
// The list checked against a schema, as a load reports it
const LIST = { isValid: true, errors: null, schemaResults: [{ schema: 'EDR 1.2', isValid: true }] };

const full = {
  id: 'one',
  title: 'First collection',
  description: 'What it holds',
  keywords: ['weather', 'forecast'],
  links: [{ href: 'https://a.example/collections/one', rel: 'self' }],
  data_queries: { position: { link: { href: 'https://a.example/position', rel: 'data' } } },
  extent: { spatial: { bbox: [[20, 55, 30, 65]], crs: 'CRS84' } },
  crs: 'CRS84',
  output_formats: ['CoverageJSON'],
  parameter_names: { t: { type: 'Parameter' } },
};

const render = (collection: object, validation: ValidationResult) =>
  renderToStaticMarkup(<CollectionChecks collection={collection as unknown as Collection} validationResult={validation} />);
// A collection of a harvested API, checked as its load had it
const harvested = (name: HarvestName, id: string, collection: object = { ...full, id }) => {
  api.conformsTo = CONFORMS[name];
  return render(collection, harvestedResult(name));
};

// The parts of the checks, from the HTML: the causes of its entry, before anything folded, and each fold, from its
// button to the next fold's: the API definition's causes, the notes and the fields
const QUERIES = 'Its queries in the API definition';
const FIELDS = 'The collection’s fields';
// The folds' buttons, which say whether they're open and, unlike a cause's title, control nothing named
const FOLD = /<button(?![^>]*aria-controls)[^>]*aria-expanded="(?:true|false)"[^>]*>/g;
const foldsOf = (html: string) => [...html.matchAll(FOLD)].map(match => match.index);
const entryOf = (html: string) => html.slice(0, foldsOf(html)[0] ?? html.length);
// The kinds of the rows, in order
const rowsOf = (html: string) => [...html.matchAll(/<li[^>]*data-severity="([a-z]+)"/g)].map(match => match[1]);
// The text of each row, in order
const rowTexts = (html: string) => html.split(/<li[^>]*data-severity="[a-z]+"[^>]*>/).slice(1).map(row => words(row.slice(0, row.indexOf('</li>'))));
// A fold, found by its heading: the heading's text, its rows and the rest of it, and whether it's closed
const foldOf = (html: string, heading: string) => {
  const starts = foldsOf(html);
  for (const [index, start] of starts.entries()) {
    const body = html.slice(start, starts[index + 1] ?? html.length);
    const said = words(body.slice(0, body.indexOf('</button>')));
    if (said === heading || said.startsWith(`${heading} `)) return { heading: said, rows: rowsOf(body), body, closed: /^<button[^>]*aria-expanded="false"/.test(body) };
  }
  return null;
};
// The text, with a pointer's span closed up to the comma after it
const textOf = (html: string) => words(html).replace(/ ,/g, ',');

describe('CollectionChecks', () => {
  describe('FMI’s ecmwf', () => {
    const html = () => harvested('fmi', 'ecmwf');

    it('lists the 3 causes of its entry, errors first, each with its places here out of all', () => {
      const entry = entryOf(html());
      expect(rowsOf(entry)).toEqual(['error', 'error', 'warning']);
      const rows = rowTexts(entry);
      expect(rows[0]).toMatch(/^A number, not a string or null 2 places here · 44 in 22 collections/);
      expect(rows[1]).toMatch(/^A number, not a string or null 4 places here · 131 in 22 collections/);
      expect(rows[2]).toMatch(/^No default_output_format 7 places here · 329 in 47 collections/);
      expect(rows[1]).toContain('/extent/custom/*/values/*');
    });

    it('heads them with its tally, as its row has it, and says its own document is checked only when sent', () => {
      const text = textOf(html());
      expect(text).toMatch(/^Checks of its entry in \/collections Its own document, \/collections\/ecmwf, is a separate request, not checked until it’s sent\. 2 errors 1 issue /);
      expect(entrySummary(entryChecks(harvestedResult('fmi'), 'ecmwf'))?.text).toBe('2 errors · 1 issue');
    });

    it('says the API definition’s 2 issues about its queries apart, folded, and doesn’t count them', () => {
      const queries = foldOf(html(), QUERIES)!;
      expect(queries.closed).toBe(true);
      expect(queries.heading).toBe(`${QUERIES} 2 issues`);
      expect(queries.rows).toEqual(['warning', 'warning']);
      expect(rowTexts(queries.body).every(row => row.includes('1 place here · 47 collections'))).toBe(true);
      expect(words(html())).not.toContain('3 issues');
    });

    it('folds its 5 notes', () => {
      const notes = foldOf(html(), '5 notes')!;
      expect(notes.closed).toBe(true);
      expect(notes.rows).toEqual(['info', 'info', 'info', 'info', 'info']);
      expect(rowTexts(notes.body)[0]).toMatch(/^No title 7 places here · 329 in 47 collections/);
    });

    it('comes in that order, the fields last', () => {
      const text = words(html());
      const order = ['2 places here', QUERIES, '5 notes', FIELDS].map(part => text.indexOf(part));
      expect(order.every(at => at >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it('says “cause” nowhere, which only the API’s checks do', () => {
      expect(words(html())).not.toMatch(/\bcauses?\b/i);
    });
  });

  // Rows count only the collection's own metadata: the API definition's causes about its queries, in every collection,
  // are said apart
  it('Polytope’s extremes-dt: 3 errors, its queries’ 8 issues apart', () => {
    const html = harvested('polytope', 'extremes-dt');
    const entry = entryOf(html);
    expect(words(html)).toContain('not checked until it’s sent. 3 errors ');
    expect(rowsOf(entry)).toEqual(['error', 'error', 'error']);
    expect(rowTexts(entry).map(row => row.slice(0, row.indexOf(' /') < 0 ? undefined : row.indexOf(' /')))).toEqual([
      expect.stringMatching(/^No output_formats 1 place here · 9 collections/),
      expect.stringMatching(/^No height_units 2 places here · 14 in 8 collections/),
      expect.stringMatching(/^No width_units 1 place here · 6 collections/),
    ]);
    expect(foldOf(html, QUERIES)?.heading).toBe(`${QUERIES} 8 issues`);
    expect(foldOf(html, '2 notes')?.rows).toEqual(['info', 'info']);
    expect(entrySummary(entryChecks(harvestedResult('polytope'), 'extremes-dt'))?.text).toBe('3 errors');
  });

  it('puts each row’s places under its title, the pane being narrower than the popover', () => {
    const entry = entryOf(harvested('fmi', 'ecmwf'));
    const grids = [...entry.matchAll(/grid-template-columns:([^;]+);/g)].map(match => match[1]);
    expect(grids).toContain('16px 18px minmax(0, 1fr)');
    expect(grids.some(grid => grid.includes('fit-content'))).toBe(false);
  });

  it('names no document for a cause at its entry itself, which the checks are of', () => {
    const entry = entryOf(harvested('polytope', 'extremes-dt'));
    expect(rowTexts(entry)[0]).toBe('No output_formats 1 place here · 9 collections EDR 1.2 /req/collections/rc-md-success B, test B.10');
  });

  it('KNMI’s EV24_oper: no faults found, a note, and a note on its queries', () => {
    const html = harvested('knmi', 'EV24_oper');
    expect(words(html)).toContain('not checked until it’s sent. No faults found ');
    expect(rowsOf(entryOf(html))).toEqual([]);
    expect(foldOf(html, QUERIES)?.heading).toBe(`${QUERIES} 1 note`);
    expect(foldOf(html, '1 note')?.rows).toEqual(['info']);
  });

  it('MeteoCore: no faults found, and nothing to list but its fields', () => {
    const html = harvested('meteocore', 'fmi-obs');
    expect(words(html)).toContain('not checked until it’s sent. No faults found ');
    expect(rowsOf(entryOf(html))).toEqual([]);
    expect(html).not.toContain(QUERIES);
    expect(foldsOf(html)).toHaveLength(1);
    expect(html).toContain(FIELDS);
  });

  // The row, the map panel and the chip count the same
  it('lists as many errors and issues as its row counts, for every collection of every API', () => {
    for (const name of Object.keys(HARVESTS) as HarvestName[]) {
      const result = harvestedResult(name);
      for (const id of Object.keys(result.collectionErrors ?? {})) {
        const entry = entryOf(harvested(name, id));
        const counts = tally(result.collectionErrors![id]);
        expect(rowsOf(entry).length, `${name} ${id}`).toBe(counts.problems);
        expect(rowsOf(entry).filter(kind => kind === 'error').length, `${name} ${id}`).toBe(counts.errors);
      }
    }
  });

  describe('its own document', () => {
    it('names it as its request has it, and never as checked', () => {
      const html = textOf(render({ ...full, id: 'a b' }, { isValid: true, errors: null, collectionsValidation: LIST, collectionErrors: {} }));
      expect(html).toContain('Its own document, /collections/a%20b, is a separate request, not checked until it’s sent.');
      expect(html).not.toMatch(/\/collections\/a%20b[^,]* (was|is) checked/);
    });
  });

  it('says where its list couldn’t be checked, and why', () => {
    const failed = notChecked('The list of collections', new Error('boom'), { section: 'collections' });
    const html = words(render(full, { isValid: true, errors: [failed], collectionsValidation: { isValid: true, errors: [failed], schemaResults: [] } }));
    expect(html).toContain('not checked until it’s sent. not checked The list of collections couldn\'t be checked: boom');
    expect(html).not.toContain('No faults found');
  });

  it('says its queries are being checked while the API definition is', () => {
    api.openApi = 'loading';
    expect(words(render(full, { isValid: true, errors: null, collectionsValidation: LIST }))).toContain(`${QUERIES}: checking…`);
    api.openApi = 'ready';
    expect(words(render(full, { isValid: true, errors: null, collectionsValidation: LIST }))).toContain(`${QUERIES}: checking…`);
    expect(words(render(full, { isValid: true, errors: null, collectionsValidation: LIST, openApiValidation: { isValid: true, errors: null } }))).not.toContain(QUERIES);
  });

  describe('the collection’s fields', () => {
    const VALID: ValidationResult = { isValid: true, errors: null, collectionsValidation: LIST, collectionErrors: {} };
    const fields = (collection: object) => foldOf(render(collection, VALID), FIELDS)!;

    it('lists them folded, one line each, a tick for each given, counted in its heading', () => {
      api.conformsTo = EDR_1_2;
      const { heading, rows, body, closed } = fields(full);
      expect(closed).toBe(true);
      expect(rows.length).toBeGreaterThan(10);
      expect(new Set(rows)).toEqual(new Set(['pass', 'info']));
      expect(heading).toBe(`${FIELDS} ${rows.filter(kind => kind === 'info').length} note · ${rows.filter(kind => kind === 'pass').length} passed`);
      expect(rowTexts(body).slice(0, 3)).toEqual(['A: ID', 'B: TITLE', 'C: DESCRIPTION']);
      // A tick says what it is
      expect(body).toContain('aria-label="Passed"');
    });

    it('says what’s wrong with one, with the rule it rests on, and only there', () => {
      api.conformsTo = EDR_1_2;
      const { heading, body } = fields({ ...full, keywords: undefined });
      expect(heading).toMatch(new RegExp(`^${FIELDS} 1 issue · `));
      const keywords = rowTexts(body).find(row => row.startsWith('D: KEYWORDS'));
      expect(keywords).toBe('D: KEYWORDS Every Collection within a collections array SHOULD have a keywords parameter. EDR 1.2 /req/edr/rc-collection-info D, test B.14');
      expect(rowTexts(body).find(row => row.startsWith('A: ID'))).toBe('A: ID');
      expect(body.split('/req/edr/rc-collection-info').length - 1).toBe(1);
    });

    it('doesn’t count them as its entry’s: what its schema found is what the row counts', () => {
      api.conformsTo = EDR_1_2;
      const html = render({ ...full, links: undefined, crs: undefined }, VALID);
      expect(foldOf(html, FIELDS)?.heading).toMatch(new RegExp(`^${FIELDS} 2 errors · `));
      expect(words(html)).toContain('not checked until it’s sent. No faults found ');
    });

    it('says once that an API declaring no EDR version is cited against 1.1', () => {
      const html = render({ ...full, keywords: undefined }, VALID);
      expect(html.split('The API declares no EDR version; cited against EDR 1.1').length - 1).toBe(1);
      expect(html).toContain('EDR 1.1 /req/edr/rc-collection-info D, test B.14');
      api.conformsTo = EDR_1_2;
      expect(render(full, VALID)).not.toContain('The API declares');
    });

    it('says it doesn’t check the fields of a collection served under none of the standards it checks', () => {
      api.conformsTo = ['http://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections'];
      const { body } = fields({ id: 'c', links: [{ href: 'https://a.example/collections/c/coverage', rel: 'http://www.opengis.net/def/rel/ogc/1.0/coverage' }] });
      expect(words(body)).toContain('served under none of the standards checked here');
    });
  });
});

describe('openerHere', () => {
  const fmi = harvestedResult('fmi');
  const values = (findings: Parameters<typeof causesOf>[0]) => causesOf(findings).find(cause => cause.where === '/extent/custom/*/values/*')!;
  const whole = values(fmi.errors);
  const here = values(fmi.collectionErrors!.ecmwf);
  const opened: [Cause, Place | undefined][] = [];
  const openerOf = (cause: Cause) => (at?: Place) => { opened.push([cause, at]); };

  it('opens a place here, or the first, with this collection’s places marked, and one elsewhere with all of them', () => {
    expect(here.placeCount).toBe(4);
    const open = openerHere(openerOf, whole, here, 'ecmwf')!;
    const elsewhere = { collectionId: 'ecmwf_painepinta', path: '/collections/1/extent/custom/0/values/0' };
    open();
    open(here.places[1]);
    open(elsewhere);
    expect(opened).toEqual([[here, undefined], [here, here.places[1]], [whole, elsewhere]]);
  });

  it('opens nothing where the document can’t be opened', () => {
    expect(openerHere(() => undefined, whole, here, 'ecmwf')).toBeUndefined();
  });
});
