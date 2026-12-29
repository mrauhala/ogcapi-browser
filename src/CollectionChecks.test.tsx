import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CollectionChecks from './CollectionChecks';
import { words } from './coverage/cellsTestData';
import { openerHere } from './hooks/useCauseOpener';
import { entryFieldFindings, NOT_CHECKED } from './collectionFieldChecks';
import type { Collection, Place, ValidationError, ValidationResult } from './types/api';
import { causesOf, type Cause } from './validation/causes';
import { entryChecks, entrySummary, notChecked, tally } from './validation/severity';
import { harvestedResult, HARVESTS, recordedCollections, type HarvestName } from './validation/__fixtures__/findings';

// The loaded API's conformance, which says which EDR version is cited, and how its API definition stands
const api = vi.hoisted(() => ({ conformsTo: null as readonly string[] | null, openApi: 'none' }));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => ({ conformsTo: api.conformsTo, apiUrl: 'https://a.example', captured: {} }) }));
vi.mock('./contexts/OpenApiContext', () => ({ useOpenApi: () => ({ status: api.openApi, captured: null }) }));
vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => ({ validationResult: { isValid: true, errors: null }, endpointUrls: {}, rawResponses: {} }) }));
afterEach(() => {
  api.conformsTo = null;
  api.openApi = 'none';
});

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
// A collection of a harvested API, as its list has it, checked as its load had it
const harvested = (name: HarvestName, id: string) => {
  const { conformsTo, collections } = recordedCollections(name);
  api.conformsTo = conformsTo;
  return render(collections.find(collection => String(collection.id) === id)!, harvestedResult(name));
};
// A collection checked as a load checks it, alone in its list: what its schema found, and what its field checks add
const loaded = (collection: object, schema: ValidationError[] = []): ValidationResult => {
  const fields = entryFieldFindings([collection], api.conformsTo, schema);
  const errors = [...schema, ...fields];
  const id = String((collection as { id: unknown }).id);
  return { isValid: false, errors: errors.length > 0 ? errors : null, collectionsValidation: { ...LIST, errors }, collectionErrors: errors.length > 0 ? { [id]: errors } : {} };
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

    it('lists the 5 causes of its entry, errors first, each with its places here out of all, its fields’ among them', () => {
      const entry = entryOf(html());
      expect(rowsOf(entry)).toEqual(['error', 'error', 'warning', 'warning', 'warning']);
      const rows = rowTexts(entry);
      expect(rows[0]).toMatch(/^A number, not a string or null 2 places here · 44 in 22 collections/);
      expect(rows[1]).toMatch(/^A number, not a string or null 4 places here · 131 in 22 collections/);
      expect(rows[2]).toMatch(/^No default_output_format in variables 7 places here · 329 in 47 collections/);
      expect(rows[1]).toContain('/extent/custom/*/values/*');
      // What its field checks found, said with the rule it rests on
      expect(rows[3]).toBe('No description 1 place here · 20 collections Every Collection within a collections array SHOULD have a description parameter. EDR 1.2 /req/edr/rc-collection-info C, test B.14');
      expect(rows[4]).toMatch(/^No keywords 1 place here · 20 collections /);
    });

    it('heads them with its tally, as its row has it, and says its own document is checked only when sent', () => {
      const text = textOf(html());
      expect(text).toMatch(/^Checks of its entry in \/collections Its own document, \/collections\/ecmwf, is a separate request, not checked until it’s sent\. 2 errors 3 issues /);
      expect(entrySummary(entryChecks(harvestedResult('fmi'), 'ecmwf'))?.text).toBe('2 errors · 3 issues');
    });

    it('says the API definition’s 2 issues about its queries apart, folded, and doesn’t count them', () => {
      const queries = foldOf(html(), QUERIES)!;
      expect(queries.closed).toBe(true);
      expect(queries.heading).toBe(`${QUERIES} 2 issues`);
      expect(queries.rows).toEqual(['warning', 'warning']);
      expect(rowTexts(queries.body).every(row => row.includes('1 place here · 47 collections'))).toBe(true);
      expect(words(html())).not.toContain('5 issues');
    });

    it('folds its 5 notes', () => {
      // Under a heading that says what they are, as its queries' fold says what they are
      const notes = foldOf(html(), 'Notes 5 notes')!;
      expect(notes.closed).toBe(true);
      expect(notes.body.slice(0, notes.body.indexOf('</button>'))).toMatch(/>Notes<\/span>.*>5 notes</);
      expect(notes.rows).toEqual(['info', 'info', 'info', 'info', 'info']);
      expect(rowTexts(notes.body)[0]).toMatch(/^No title in variables 7 places here · 329 in 47 collections/);
      // Apart from its own description, missing at the entry
      expect(rowTexts(notes.body)[1]).toMatch(/^No description in variables 7 places here/);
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
      expect.stringMatching(/^No height_units in variables 2 places here · 14 in 8 collections/),
      expect.stringMatching(/^No width_units in variables 1 place here · 6 collections/),
    ]);
    expect(foldOf(html, QUERIES)?.heading).toBe(`${QUERIES} 8 issues`);
    expect(foldOf(html, 'Notes 2 notes')?.rows).toEqual(['info', 'info']);
    expect(entrySummary(entryChecks(harvestedResult('polytope'), 'extremes-dt'))?.text).toBe('3 errors');
    // Its field check of output_formats, which the schema found missing, is that cause, rated as it is, and no other
    const fields = foldOf(html, FIELDS)!;
    expect(fields.heading).toBe(`${FIELDS} 1 error · 11 passed`);
    expect(rowTexts(fields.body)[rowsOf(fields.body).indexOf('error')]).toBe('output_formats');
    expect(words(entry).split('output_formats').length - 1).toBe(1);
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

  it('KNMI’s EV24_oper: 3 issues of its fields, a note, and a note on its queries', () => {
    const html = harvested('knmi', 'EV24_oper');
    expect(words(html)).toContain('not checked until it’s sent. 3 issues ');
    expect(rowTexts(entryOf(html)).map(row => row.slice(0, row.indexOf(' 1 place')))).toEqual(['No title', 'No description', 'No keywords']);
    expect(foldOf(html, QUERIES)?.heading).toBe(`${QUERIES} 1 note`);
    expect(foldOf(html, 'Notes 1 note')?.rows).toEqual(['info']);
  });

  it('MeteoCore: no faults found, and nothing to list but its fields', () => {
    const html = harvested('meteocore', 'fmi-obs');
    expect(words(html)).toContain('not checked until it’s sent. No faults found ');
    expect(rowsOf(entryOf(html))).toEqual([]);
    expect(html).not.toContain(QUERIES);
    expect(foldsOf(html)).toHaveLength(1);
    expect(html).toContain(FIELDS);
  });

  // The row, the map panel and the chip count the same, and the fields say no more than they do
  it('lists as many errors and issues as its row counts, for every collection of every API, its fields none it doesn’t', () => {
    for (const name of Object.keys(HARVESTS) as HarvestName[]) {
      const result = harvestedResult(name);
      for (const id of Object.keys(result.collectionErrors ?? {})) {
        const html = harvested(name, id);
        const entry = entryOf(html);
        const counts = tally(result.collectionErrors![id]);
        expect(rowsOf(entry).length, `${name} ${id}`).toBe(counts.problems);
        expect(rowsOf(entry).filter(kind => kind === 'error').length, `${name} ${id}`).toBe(counts.errors);
        const fields = rowsOf(foldOf(html, FIELDS)!.body);
        expect(fields.filter(kind => kind === 'error').length, `${name} ${id}`).toBeLessThanOrEqual(counts.errors);
        expect(fields.filter(kind => kind === 'warning').length, `${name} ${id}`).toBeLessThanOrEqual(counts.problems - counts.errors);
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
      // Each named as the JSON spells it, in a code font, with no letter and nothing of how much it matters
      expect(rowTexts(body).slice(0, 3)).toEqual(['id', 'title', 'description']);
      expect(rowTexts(body)).toContain('extent.spatial');
      expect(body).toContain('<code');
      expect(body).toContain('>extent.temporal</code>');
      expect(words(body)).not.toMatch(/\b[A-Z](\.\d)?: |Mandatory|Optional/);
      // A tick says what it is
      expect(body).toContain('aria-label="Passed"');
    });

    it('marks one that fails with its icon only, its cause above saying what’s wrong and citing the rule', () => {
      api.conformsTo = EDR_1_2;
      const html = render({ ...full, keywords: undefined }, loaded({ ...full, keywords: undefined }));
      const { heading, body } = foldOf(html, FIELDS)!;
      expect(heading).toMatch(new RegExp(`^${FIELDS} 1 issue · `));
      expect(rowTexts(body).find(row => row.startsWith('keywords'))).toBe('keywords');
      // Its icon says how much it matters, as a tick says the others passed
      const icons = [...body.matchAll(/<li[^>]*data-severity="([a-z]+)"[^>]*>(?:(?!<\/li>).)*?aria-label="([A-Za-z]+)"(?:(?!<\/li>).)*?<code[^>]*>([^<]+)<\/code>/g)]
        .map(([, severity, label, field]) => `${field} ${severity} ${label}`);
      expect(icons).toContain('keywords warning Issue');
      expect(icons).toContain('id pass Passed');
      expect(icons.filter(icon => !icon.endsWith(' Passed'))).toEqual(['keywords warning Issue', 'extent.temporal info Note']);
      expect(body).not.toContain('/req/edr/rc-collection-info');
      // The letter is in the rule's link above
      expect(rowTexts(entryOf(html))).toEqual(['No keywords 1 place here Every Collection within a collections array SHOULD have a keywords parameter. EDR 1.2 /req/edr/rc-collection-info D, test B.14']);
      expect(words(html)).toContain('not checked until it’s sent. 1 issue ');
    });

    it('rates one as the cause that counts it: the schema’s, where it found the fault, and no second cause for it', () => {
      api.conformsTo = EDR_1_2;
      const missing = (member: string): ValidationError => ({ message: `: must have required property '${member}'`, keyword: 'required', check: 'schema.required', member, params: { missingProperty: member }, path: '/collections/0', section: 'Collections', collectionId: 'one', schema: 'EDR 1.2' });
      const collection = { ...full, links: undefined, crs: undefined };
      const html = render(collection, loaded(collection, [missing('links'), missing('crs')]));
      expect(foldOf(html, FIELDS)?.heading).toMatch(new RegExp(`^${FIELDS} 2 errors · `));
      expect(rowTexts(entryOf(html)).map(row => row.split(' ').slice(0, 2).join(' '))).toEqual(['No links', 'No crs']);
      expect(words(html)).toContain('not checked until it’s sent. 2 errors ');
      // An assumed schema's issue rates it as an issue
      const assumed = { ...missing('crs'), severity: 'warning' as const };
      expect(foldOf(render({ ...full, crs: undefined }, loaded({ ...full, crs: undefined }, [assumed])), FIELDS)?.heading).toMatch(new RegExp(`^${FIELDS} 1 issue · `));
    });

    it('says once that an API declaring no EDR version is cited against 1.1', () => {
      const html = render({ ...full, keywords: undefined }, loaded({ ...full, keywords: undefined }));
      expect(html.split('The API declares no EDR version; cited against EDR 1.1').length - 1).toBe(1);
      expect(html.split('EDR 1.1 /req/edr/rc-collection-info D, test B.14').length - 1).toBe(1);
      api.conformsTo = EDR_1_2;
      expect(render(full, VALID)).not.toContain('The API declares');
    });

    it('says it doesn’t check the fields of a collection served under none of the standards it checks, and shows them', () => {
      api.conformsTo = ['http://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections'];
      const collection = { id: 'c', links: [{ href: 'https://a.example/collections/c/coverage', rel: 'http://www.opengis.net/def/rel/ogc/1.0/coverage' }] };
      const html = render(collection, loaded(collection));
      const { body } = foldOf(html, FIELDS)!;
      expect(words(body)).toContain('served under none of the standards checked here');
      expect(rowTexts(body)).toContain('title Not given.');
      // Said once among its notes, and nothing of each field
      expect(foldOf(html, 'Notes 1 note')?.rows).toEqual(['info']);
      expect(words(foldOf(html, 'Notes 1 note')!.body)).toContain(`Served under none of the standards checked 1 place here ${NOT_CHECKED}`);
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
