import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CollectionsList from './CollectionsList';
import type { Collection, ValidationError, ValidationResult } from './types/api';
import { EDR, FEATURES1 } from './standards';
import { words } from './coverage/cellsTestData';
import { causesOf } from './validation/causes';
import { harvestedResult } from './validation/__fixtures__/findings';
import { CauseRow } from './ValidationPopover';

const state = vi.hoisted(() => ({
  api: {} as Record<string, unknown>,
  collections: [] as unknown[],
  selected: null as unknown,
  validation: {} as unknown,
}));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => state.api }));
vi.mock('./contexts/CollectionContext', () => ({
  useCollection: () => ({ collections: state.collections, selectedCollection: state.selected }),
}));
vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => ({ validationResult: state.validation }) }));
vi.mock('./contexts/OpenCollectionContext', () => ({ useOpenCollection: () => ({ openCollection: () => {}, closeCollection: () => {} }) }));
vi.mock('./contexts/PanesContext', () => ({ usePanes: () => ({ showPane: () => {} }) }));

const collection = { id: 'one', title: 'First collection', links: [] } as unknown as Collection;

function render(validation: ValidationResult = { isValid: true, errors: null }) {
  state.validation = validation;
  return renderToStaticMarkup(<CollectionsList />);
}

describe('CollectionsList', () => {
  beforeEach(() => {
    state.api = { apiUrl: 'https://a.example', status: 'done', license: null };
    state.collections = [];
    state.selected = null;
  });

  it('says so while loading, and nothing else', () => {
    state.api.status = 'loading';
    const html = render({ isValid: false, errors: [{ message: 'From before' }] });
    expect(html).toContain('Loading collections...');
    expect(html).not.toContain('From before');
    expect(html).not.toContain('No collections found');
  });

  it('counts the collections and lists them', () => {
    state.collections = [collection];
    const html = render();
    expect(html).toContain('Found 1 collection<');
    expect(html).toContain('First collection');
  });

  it('says collections for more than one', () => {
    state.collections = [collection, { ...collection, id: 'two', title: 'Second collection' }];
    expect(render()).toContain('Found 2 collections<');
  });

  // The list checked against a schema, as a load reports it
  const LIST = { isValid: true, errors: null, schemaResults: [{ schema: 'EDR 1.2', isValid: true }] };

  it('counts a collection’s errors and issues on its row, and its notes as no issue', () => {
    state.collections = [collection];
    const note = { message: 'a note', severity: 'info' as const };
    const noted = render({ isValid: true, errors: null, collectionsValidation: LIST, collectionErrors: { one: [note] } });
    expect(words(noted)).toContain('No faults found · 1 note');
    const issued = render({ isValid: true, errors: null, collectionsValidation: LIST, collectionErrors: { one: [{ message: 'an issue', severity: 'warning' }, note] } });
    expect(words(issued)).toContain('1 issue First collection');
    const erred = render({ isValid: true, errors: null, collectionsValidation: LIST, collectionErrors: { one: [{ message: 'an error' }, note] } });
    expect(words(erred)).toContain('1 error First collection');
    // The row's edge: green with notes only, orange with an issue, red with an error, as the validation badge has them
    expect(noted).toContain('border-left:3px solid;border-color:#2e7d32');
    expect(issued).toContain('border-left:3px solid;border-color:#ed6c02');
    expect(erred).toContain('border-left:3px solid;border-color:#d32f2f');
    // The line's own colour, in the style just before it, the same
    const styleOf = (html: string, text: string) => html.slice(html.lastIndexOf('<style', html.indexOf(text)), html.indexOf(text));
    expect(styleOf(noted, 'No faults found · 1 note')).toContain(';color:#2e7d32;');
    expect(styleOf(issued, '1 issue<')).toContain(';color:#ed6c02;');
    expect(styleOf(erred, '1 error<')).toContain(';color:#d32f2f;');
  });

  it('says no faults were found where an API has none at all, and nothing before its list is checked', () => {
    state.collections = [collection];
    expect(words(render({ isValid: true, errors: null, collectionsValidation: LIST }))).toContain('No faults found First collection');
    const unchecked = render({ isValid: true, errors: null });
    expect(words(unchecked)).not.toMatch(/fault|error|issue/);
    expect(unchecked).toContain('border-color:transparent');
  });

  it('says the row wasn’t checked where the list’s check threw, with no colour', () => {
    state.collections = [collection];
    const threw = { isValid: true, errors: [{ message: 'The list of collections couldn\u2019t be checked: boom', check: 'app.not-checked' as const, source: 'app' as const, severity: 'info' as const }] };
    const html = render({ isValid: true, errors: null, collectionsValidation: threw });
    expect(words(html)).toContain('not checked First collection');
    expect(html).toContain('border-color:transparent');
  });

  it('counts FMI’s ecmwf by cause: 2 errors and 3 issues from its many findings', () => {
    const fmi = harvestedResult('fmi');
    state.collections = [{ ...collection, id: 'ecmwf', title: 'ECMWF' }, { ...collection, id: 'opendata', title: 'Opendata' }];
    const text = words(render(fmi));
    expect(text).toContain('2 errors · 3 issues ECMWF');
    expect(text).toContain('1 issue Opendata');
  });

  it('keeps long descriptions short on the row', () => {
    state.collections = [{ ...collection, description: 'What it holds' }];
    expect(render()).toContain('-webkit-line-clamp:6');
  });

  // An empty list breaks no rule
  it('notes when an API has none', () => {
    const html = render();
    expect(html).toContain('No collections found from this endpoint.');
    expect(html).toContain('MuiAlert-colorInfo');
    expect(html).not.toContain('MuiAlert-colorWarning');
  });

  // A load that failed, as getCollections words it
  const API = 'https://a.example/edr';
  const failedAt = (check: ValidationError['check'], title: string, message: string, more: Partial<ValidationError> = {}): ValidationError =>
    ({ title, check, message: `${message} URL: ${API}`, type: 'network', section: 'landing page', ...more });
  const notFound = failedAt('reach.not-found', 'Not found', 'landing page returned 404.', { rule: [EDR.rootSuccessA, FEATURES1.rootSuccessA] });

  // CORS is a SHOULD, which getCollections rates an issue, and an unreachable landing page may be the user's network: shown as rated
  it('shows a failed load as it’s rated', () => {
    expect(render({ isValid: false, errors: [failedAt('reach.cors', 'CORS error', 'landing page does not allow cross-origin requests from web browsers.', { type: 'cors', severity: 'warning' })] }))
      .toContain('MuiAlert-colorWarning');
    expect(render({ isValid: false, errors: [failedAt('reach.unreachable', 'Connection failed', 'Unable to connect to landing page.', { severity: 'info' })] })).toContain('MuiAlert-colorInfo');
    expect(render({ isValid: false, errors: [notFound] })).toContain('MuiAlert-colorError');
  });

  it('says a 404’s cause where the list would be, in the words the checks use, and no more', () => {
    const html = render({ isValid: false, errors: [notFound] });
    expect(words(html)).toBe(`Not found Landing page returned 404. URL: ${API} EDR 1.1 /req/core/root-success A, test B.3 Features 1 /req/core/root-success A`);
    expect(html).not.toContain('No collections found');
    // Only the rules of the standards the API declares, as the checks cite them
    state.api.conformsTo = ['https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core'];
    const cited = render({ isValid: false, errors: [notFound] });
    expect(cited).toContain('>EDR 1.2 /req/core/root-success A, test B.3</a>');
    expect(cited).not.toContain('Features 1');
    // The checks' row of the same cause: the same title and the same sentence
    const row = words(renderToStaticMarkup(<CauseRow cause={causesOf([notFound])[0]} />));
    expect(row).toContain('Not found');
    expect(row).toContain(`Landing page returned 404. URL: ${API}`);
  });

  it('says why the list’s own request failed, and a list with no collections array, once', () => {
    const failed = failedAt('reach.failed', 'Collections error', 'Failed to fetch collections endpoint: boom.', { section: 'collections endpoint' });
    expect(words(render({ isValid: false, errors: [failed] }))).toBe(`Collections error Failed to fetch collections endpoint: boom. URL: ${API}`);
    const noList = { title: 'No collections list', check: 'collections.list' as const, message: `${API}/other answered without a "collections" array, so no collections can be listed.`, section: 'data link', rule: EDR.collectionsSuccessB };
    const html = render({ isValid: false, errors: [noList] });
    expect(words(html).split('No collections list')).toHaveLength(2);
    expect(html).not.toContain('No collections found');
    // A list sent as a bare array has no collections array, and its collections are listed all the same
    state.collections = [collection];
    const listed = render({ isValid: false, errors: [noList] });
    expect(words(listed)).toMatch(/^Found 1 collection /);
    expect(listed).not.toContain('No collections list');
  });

  it('never takes a finding for a failed load where the load didn’t fail: a schema’s, the landing page read elsewhere', () => {
    const errors: ValidationError[] = [
      { message: '/links/0/href: must be string', section: 'Landing Page', keyword: 'type', path: '/links/0/href', schema: 'EDR 1.2' },
      { title: 'Landing page not at {root}/', check: 'landing.root', message: 'read from elsewhere', section: 'landing page', severity: 'error' },
    ];
    const html = render({ isValid: false, errors });
    expect(html).toContain('No collections found');
    expect(html).not.toContain('must be string');
    expect(html).not.toContain('read from elsewhere');
  });

  // Each has its home in the checks: above the list, only a load that failed
  it('says nothing of KNMI’s conformance issue, nor of a link the load worked around, where the load didn’t fail', () => {
    const knmi = harvestedResult('knmi');
    expect(knmi.errors!.some(finding => finding.section === 'conformance' && finding.severity === 'warning')).toBe(true);
    state.collections = [collection];
    expect(words(render(knmi))).toMatch(/^Found 1 collection /);
    const links: ValidationError[] = [
      { title: 'Collections link missing', check: 'landing.data-link', message: 'No data link', section: 'data link' },
      { title: 'Conformance link missing', check: 'landing.conformance-link', message: 'No conformance', section: 'conformance' },
    ];
    const html = render({ isValid: false, errors: links });
    expect(html).not.toContain('No data link');
    expect(html).not.toContain('No conformance');
    expect(html).not.toContain('MuiAlert-colorError');
  });

  it('says only the failed load’s cause beside a conformance problem', () => {
    const html = render({
      isValid: false,
      errors: [
        failedAt('reach.failed', 'Collections error', 'A 500', { section: 'collections endpoint' }),
        { title: 'Conformance not found', check: 'reach.not-found', message: 'No conformance', section: 'conformance' },
      ],
    });
    expect(html).toContain('A 500');
    expect(html).not.toContain('No conformance');
  });

  it('offers Close only on the open one, and marks it as open', () => {
    const other = { id: 'two', title: 'Second collection', links: [] } as unknown as Collection;
    state.collections = [collection, other];

    // In a class: the styles mention it for every row
    const selectedRows = (html: string) => [...html.matchAll(/class="[^"]*Mui-selected[^"]*"/g)];

    expect(render()).not.toContain('>Close<');
    expect(selectedRows(render())).toHaveLength(0);

    state.selected = other;
    const html = render();
    expect(html.split('>Close<').length - 1).toBe(1);
    expect(html.indexOf('>Close<')).toBeGreaterThan(html.indexOf('Second collection'));
    const selected = selectedRows(html);
    expect(selected).toHaveLength(1);
    expect(selected[0].index).toBeGreaterThan(html.indexOf('First collection'));
  });

  it('shows the same row whether or not it is open, with no form in it', () => {
    state.collections = [collection];
    state.selected = collection;
    const html = render();
    expect(html).toContain('First collection');
    expect(html).not.toContain('Show validation');
    expect(html).not.toContain('Data Query');
  });

  it('cites the rule a failed load rests on, in the EDR version the API declares', () => {
    const blocked: ValidationError = { title: 'Collections CORS error', check: 'reach.cors', message: 'blocked', type: 'cors', section: 'collections endpoint', rule: EDR.crossOrigin };
    expect(render({ isValid: false, errors: [blocked] })).toContain('>EDR 1.1 Recommendation 3</a>');
    state.api.conformsTo = ['https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core'];
    const html = render({ isValid: false, errors: [blocked] });
    expect(html).toContain('>EDR 1.2 Recommendation 3</a>');
    expect(html.split('target="_blank"').length - 1).toBe(1);
  });

  it("falls back on the API's licence for a collection without one", () => {
    state.collections = [collection];
    expect(render()).not.toContain('CC BY 4.0');
    state.api.license = { label: 'CC BY 4.0', href: 'https://creativecommons.org/licenses/by/4.0/' };
    expect(render()).toContain('CC BY 4.0');
  });
});
