import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CollectionsList from './CollectionsList';
import type { Collection, ValidationResult } from './types/api';
import { COMMON1, EDR } from './standards';
import { words } from './coverage/cellsTestData';
import { harvestedResult } from './validation/__fixtures__/findings';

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

  it('counts FMI’s ecmwf by cause: 2 errors and 1 issue from its many findings', () => {
    const fmi = harvestedResult('fmi');
    state.collections = [{ ...collection, id: 'ecmwf', title: 'ECMWF' }, { ...collection, id: 'opendata', title: 'Opendata' }];
    const text = words(render(fmi));
    expect(text).toContain('2 errors · 1 issue ECMWF');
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

  // CORS is a SHOULD, which getCollections rates an issue: shown as rated
  it('shows a failed load as it’s rated', () => {
    expect(render({ isValid: false, errors: [{ message: 'Blocked', type: 'cors', severity: 'warning' }] })).toContain('MuiAlert-colorWarning');
    expect(render({ isValid: false, errors: [{ message: 'Asks for a key', severity: 'info' }] })).toContain('MuiAlert-colorInfo');
    expect(render({ isValid: false, errors: [{ message: 'A 404' }] })).toContain('MuiAlert-colorError');
  });

  it('shows why a load failed instead', () => {
    const html = render({ isValid: false, errors: [{ title: 'Server said no', message: 'A 500', section: 'collections' }] });
    expect(html).toContain('Server said no');
    expect(html).toContain('A 500');
    expect(html).not.toContain('No collections found');
  });

  it('adds what can be done about CORS', () => {
    expect(render({ isValid: false, errors: [{ message: 'Blocked', type: 'cors' }] })).toContain('Possible solutions:');
  });

  it("doesn't take a conformance or data link problem for a failed load, and shows each", () => {
    const html = render({
      isValid: false,
      errors: [
        { message: 'No conformance', section: 'conformance', title: 'Conformance Unavailable' },
        { message: 'Odd link', section: 'data link', title: 'Collections Link Issue' },
      ],
    });
    expect(html).toContain('No collections found');
    expect(html).toContain('No conformance');
    expect(html).toContain('Odd link');
  });

  it('shows a conformance problem once, next to a failed load', () => {
    const html = render({
      isValid: false,
      errors: [
        { message: 'A 500', section: 'collections' },
        { message: 'No conformance', section: 'conformance' },
      ],
    });
    expect(html).toContain('A 500');
    expect(html.split('No conformance').length - 1).toBe(1);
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

  it('cites the rule a load problem rests on, in the EDR version the API declares', () => {
    state.collections = [collection];
    const problems = [
      { title: 'Conformance Link Missing', message: 'No conformance', section: 'conformance', rule: [EDR.rootConformanceLink, COMMON1.rootConformanceLink] },
      { title: 'Collections Link Missing', message: 'No data link', section: 'data link', severity: 'warning' as const },
    ];
    const html = render({ isValid: false, errors: problems });
    expect(html).toContain('No conformance');
    expect(html).toContain('>EDR 1.1 /req/core/root-success B, test B.3</a>');
    expect(html).toContain('>Common 1 /req/landing-page/root-success B</a>');
    // The one without a rule cites none
    expect(html.split('target="_blank"').length - 1).toBe(2);
    state.api.conformsTo = ['https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core'];
    expect(render({ isValid: false, errors: problems })).toContain('>EDR 1.2 /req/core/root-success B, test B.3</a>');
    // A failed load cites its rule too
    state.collections = [];
    expect(render({ isValid: false, errors: [{ title: 'Collections CORS Error', message: 'blocked', type: 'cors', section: 'collections endpoint', rule: EDR.crossOrigin }] }))
      .toContain('>EDR 1.2 Recommendation 3</a>');
  });

  it("falls back on the API's licence for a collection without one", () => {
    state.collections = [collection];
    expect(render()).not.toContain('CC BY 4.0');
    state.api.license = { label: 'CC BY 4.0', href: 'https://creativecommons.org/licenses/by/4.0/' };
    expect(render()).toContain('CC BY 4.0');
  });
});
