import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CollectionPane from './CollectionPane';
import type { Collection, ValidationResult } from './types/api';
import { harvestedResult } from './validation/__fixtures__/findings';
import { words } from './coverage/cellsTestData';

const state = vi.hoisted(() => ({
  selected: null as unknown,
  locations: null as unknown,
  // How the list of locations stands, and asking for it again
  load: { status: 'idle', error: null } as { status: string; error: string | null },
  retry: vi.fn(),
  validation: {} as unknown,
  license: null as unknown,
  collections: [] as unknown[],
  isMobile: false,
  open: vi.fn(),
  clicks: {} as Record<string, () => void>,
}));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => ({ apiUrl: 'https://a.example', license: state.license }) }));
vi.mock('./contexts/CollectionContext', () => ({ useCollection: () => ({ collections: state.collections, selectedCollection: state.selected, locationFeatures: state.locations, setSelectedFeature: () => {} }) }));
vi.mock('./contexts/GeoJsonLayerContext', () => ({ useGeoJsonLayers: () => ({ geoJsonLayers: [], setGeoJsonLayers: () => {} }) }));
vi.mock('./contexts/OpenCollectionContext', () => ({ useOpenCollection: () => ({ openSerial: 1, openCollection: state.open, locations: state.load, retryLocations: state.retry }) }));
vi.mock('./contexts/PanesContext', () => ({ usePanes: () => ({ isMobile: state.isMobile, showMap: () => {}, showPane: () => {} }) }));
vi.mock('./contexts/QueryBuilderContext', () => ({ useQueryBuilder: () => ({}) }));
// As it is, but keeping what a button does when pressed, by its label or its text, which the server renderer leaves out
vi.mock('@mui/material/Button', async importOriginal => {
  const { default: Button } = await importOriginal<typeof import('@mui/material/Button')>();
  return {
    default: (props: { 'aria-label'?: string; onClick?: () => void; children?: ReactNode }) => {
      const label = props['aria-label'] ?? (typeof props.children === 'string' ? props.children : undefined);
      if (label && props.onClick) state.clicks[label] = props.onClick;
      return <Button {...props} />;
    },
  };
});
vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => ({ validationResult: state.validation }) }));
// Each has its own tests, or needs a server: here it's only whether they're there
// The builder says which queries it was given
vi.mock('./CollectionQueryBuilder', () => ({
  default: ({ collection }: { collection: Collection }) => <i>the query builder ({Object.keys(collection.data_queries ?? {}).join(' ')})</i>,
}));
vi.mock('./MapsPanel', () => ({ default: () => <i>the maps panel</i> }));
vi.mock('./LocationFeatureList', () => ({ default: ({ features }: { features: unknown[] }) => <i>{features.length} locations</i> }));

const position = { position: { link: { href: 'https://a.example/collections/one/position', rel: 'data' } } };
const edr = { id: 'one', title: 'First collection', description: 'What it holds', links: [], data_queries: position } as unknown as Collection;
const render = (collection: unknown, validation: ValidationResult = { isValid: true, errors: null }) => {
  state.selected = collection;
  state.validation = validation;
  return renderToStaticMarkup(<CollectionPane />);
};

describe('CollectionPane', () => {
  beforeEach(() => {
    state.locations = null;
    state.load = { status: 'idle', error: null };
    state.retry.mockClear();
    state.license = null;
    state.collections = [];
    state.isMobile = false;
    state.open.mockClear();
    state.clicks = {};
  });

  it('says when nothing is open, with a way back', () => {
    const html = render(null);
    expect(html).toContain('No collection is open.');
    expect(html).toContain("Choose one from the API&#x27;s list");
    expect(html).not.toContain('All collections');
    expect(html).not.toContain('Next collection');
  });

  describe('going through the collections', () => {
    const before = { ...edr, id: 'before', title: 'Before' };
    const after = { ...edr, id: 'after', title: 'After' };
    const button = (html: string, label: string) => new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(html)?.[0] ?? '';

    it('goes to the one before and the one after, in the order of the list', () => {
      state.collections = [before, edr, after];
      render(edr);
      state.clicks['Previous collection']();
      expect(state.open).toHaveBeenLastCalledWith(before);
      state.clicks['Next collection']();
      expect(state.open).toHaveBeenLastCalledWith(after);
      expect(state.open).toHaveBeenCalledTimes(2);
    });

    it('stops at either end', () => {
      state.collections = [edr, after];
      const first = render(edr);
      expect(button(first, 'Previous collection')).toContain('disabled');
      expect(button(first, 'Next collection')).not.toContain('disabled');
      state.clicks['Previous collection']();
      expect(state.open).not.toHaveBeenCalled();

      state.collections = [before, edr];
      const last = render(edr);
      expect(button(last, 'Previous collection')).not.toContain('disabled');
      expect(button(last, 'Next collection')).toContain('disabled');
    });

    it('has nowhere to go with only one', () => {
      state.collections = [edr];
      const html = render(edr);
      expect(button(html, 'Previous collection')).toContain('disabled');
      expect(button(html, 'Next collection')).toContain('disabled');
    });

    it('shows the keys, in the order of the buttons', () => {
      state.collections = [before, edr, after];
      const html = render(edr);
      expect(button(html, 'Previous collection')).toContain('aria-keyshortcuts="PageUp"');
      expect(button(html, 'Next collection')).toContain('aria-keyshortcuts="PageDown"');
      expect(html).toContain('aria-label="Previous collection (PageUp)"');
      expect(html).toContain('aria-label="Next collection (PageDown)"');
      expect(html).toMatch(/<kbd[^>]*>PgUp<\/kbd>/);
      expect(html).toMatch(/<kbd[^>]*>PgDn<\/kbd>/);
      expect(html.indexOf('PgUp')).toBeLessThan(html.indexOf('PgDn'));
    });

    it('hides the keys when the pane itself is too narrow for them', () => {
      state.collections = [before, edr, after];
      const html = render(edr);
      expect(html).toContain('container-type:inline-size');
      expect(html).toMatch(/@container \(max-width: ?319px\)\s*\{[^}]*display:none/);
    });

    it('leaves the keys out on a phone, with a target big enough for a finger', () => {
      state.collections = [before, edr, after];
      expect(render(edr)).not.toContain('min-width:44px');
      state.isMobile = true;
      const html = render(edr);
      expect(html).not.toContain('<kbd');
      expect(html).not.toContain('(PageDown)');
      expect(html).toContain('aria-label="Next collection"');
      expect(html).toContain('min-width:44px');
      expect(html).toContain('min-height:40px');
    });

    it('stays at the top of the pane, above the form going under it, on a phone too', () => {
      state.collections = [before, edr, after];
      for (const isMobile of [false, true]) {
        state.isMobile = isMobile;
        // The row's own styles, since the page has others like them
        const row = [...render(edr).matchAll(/<style[^>]*>(.*?)<\/style>/g)].map(match => match[1]).find(css => css.includes('position:sticky')) ?? '';
        expect(row).toContain('top:0');
        expect(row).toContain('z-index:1');
        expect(row).toContain('background-color:inherit');
        expect(row).toContain('background-image:inherit');
        expect(row).toContain('border-bottom:1px solid');
      }
    });

    it('keeps the form in a stacking context of its own, so that nothing in it can draw over the row', () => {
      state.collections = [before, edr, after];
      const html = render(edr);
      const isolated = html.indexOf('isolation:isolate');
      expect(isolated).toBeGreaterThan(html.indexOf('Next collection'));
      expect(isolated).toBeLessThan(html.indexOf('First collection'));
    });

    it('comes before the name, whose length would move it', () => {
      state.collections = [before, edr, after];
      const html = render(edr);
      expect(html.indexOf('Next collection')).toBeLessThan(html.indexOf('First collection'));
    });
  });

  // The list checked against a schema, as a load reports it
  const LIST = { isValid: true, errors: null, schemaResults: [{ schema: 'EDR 1.2', isValid: true }] };

  it('counts a collection’s errors and issues on its chip, and its notes as no issue', () => {
    const line = (findings: ValidationResult['collectionErrors']) => words(render(edr, { isValid: true, errors: null, collectionsValidation: LIST, collectionErrors: findings }));
    expect(line({ one: [{ message: 'a note', severity: 'info' }] })).toContain('No faults found · 1 note');
    expect(line({ one: [{ message: 'an issue', severity: 'warning' }, { message: 'a note', severity: 'info' }] })).toContain('1 issue First collection');
    expect(line({ one: [{ message: 'an error' }, { message: 'a note', severity: 'info' }] })).toContain('1 error First collection');
    expect(line({ other: [{ message: 'an error' }] })).toContain('No faults found First collection');
    expect(line({ other: [{ message: 'an error' }] })).not.toContain('note');
    // The chip's own colour, in the style just before it, tinted as the popover's chips are: green with notes only,
    // orange with an issue, red with an error
    const styleOf = (findings: ValidationResult['collectionErrors'], text: string) => {
      const html = render(edr, { isValid: true, errors: null, collectionsValidation: LIST, collectionErrors: findings });
      return html.slice(html.lastIndexOf('<style', html.indexOf(text)), html.indexOf(text));
    };
    expect(styleOf({ one: [{ message: 'a note', severity: 'info' }] }, 'No faults found · 1 note')).toMatch(/background-color:rgba\(46, 125, 50, 0\.16\);color:#1b5e20;/);
    expect(styleOf({ one: [{ message: 'an issue', severity: 'warning' }] }, '1 issue<')).toMatch(/background-color:rgba\(237, 108, 2, 0\.16\);color:#e65100;/);
    expect(styleOf({ one: [{ message: 'an error' }] }, '1 error<')).toMatch(/background-color:rgba\(211, 47, 47, 0\.16\);color:#c62828;/);
  });

  it('says on its chip, with no colour, where its list couldn’t be checked', () => {
    const failed = { isValid: true, errors: null, collectionsValidation: { isValid: true, errors: [{ message: 'x', check: 'app.not-checked' as const, severity: 'info' as const, source: 'app' as const }], schemaResults: [] } };
    const html = render(edr, failed);
    expect(words(html)).toContain('not checked First collection');
    const style = html.slice(html.lastIndexOf('<style', html.indexOf('not checked<')), html.indexOf('not checked<'));
    expect(style).toContain('color:rgba(0, 0, 0, 0.6)');
    expect(style).not.toMatch(/#2e7d32|#1b5e20/);
  });

  it('counts FMI’s ecmwf by cause, as its row does', () => {
    expect(words(render({ ...edr, id: 'ecmwf', title: 'ECMWF' }, harvestedResult('fmi')))).toContain('2 errors · 3 issues ECMWF');
  });

  it('heads it with name, ID and description, and a way back', () => {
    const html = render(edr);
    expect(html).toContain('All collections');
    expect(html).toContain('First collection');
    expect(html).toContain('>one<');
    expect(html).toContain('What it holds');
    expect(html.indexOf('All collections')).toBeLessThan(html.indexOf('First collection'));
    expect(html.indexOf('First collection')).toBeLessThan(html.indexOf('>one<'));
  });

  it('has a name for it whatever an API left out', () => {
    expect(render({ ...edr, title: undefined })).toContain('>one<');
    expect(render({ ...edr, title: undefined, id: undefined })).toContain('Untitled collection');
    expect(render({ ...edr, title: undefined, id: 42 })).toContain('>42<');
    expect(render({ ...edr, id: undefined })).toContain('First collection');
    expect(render({ ...edr, links: undefined })).toContain('First collection');
  });

  // The line under the name, which is set in monospace
  const idLine = (html: string) => html.includes('font-family:monospace');

  it('names it by its ID only once, with no title', () => {
    const html = render({ ...edr, title: undefined });
    expect(html.split('>one<').length - 1).toBe(1);
    expect(idLine(html)).toBe(false);
  });

  it('has no ID line without an ID', () => {
    expect(idLine(render(edr))).toBe(true);
    expect(idLine(render({ ...edr, id: undefined }))).toBe(false);
  });

  it('shows an ID of 0 as an ID', () => {
    const html = render({ ...edr, id: 0 });
    expect(html).toContain('>0<');
    expect(idLine(html)).toBe(true);
  });

  it('marks the issues the validation found', () => {
    expect(words(render(edr))).not.toMatch(/fault|issue|error/);
    expect(render(edr, { isValid: true, errors: null, collectionsValidation: LIST, collectionErrors: {} })).toContain('No faults found');
    const one = { isValid: false, errors: null, collectionsValidation: LIST, collectionErrors: { one: [{ message: 'x', severity: 'warning' as const }] } };
    expect(render(edr, one)).toContain('>1 issue<');
    expect(render(edr, { ...one, collectionErrors: { one: [{ message: 'x', severity: 'warning' }, { message: 'y', severity: 'warning' }] } })).toContain('>2 issues<');
    expect(render(edr, { ...one, collectionErrors: { one: [{ message: 'x' }, { message: 'y', severity: 'warning' }] } })).toContain('>1 error · 1 issue<');
  });

  it('sums up what About holds, closed at first', () => {
    const html = render({ ...edr, keywords: ['a', 'b', 'c'], extent: { spatial: { crs: 'CRS84' } } });
    expect(html).toContain('About: CRS, 3 keywords');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('>CRS84<');
  });

  it("counts the API's licence, for a collection with none of its own", () => {
    state.license = { label: 'CC BY 4.0', href: 'https://creativecommons.org/licenses/by/4.0/' };
    expect(render(edr)).toContain('About: license');
  });

  it('has no About with nothing to say', () => {
    expect(render(edr)).not.toContain('About');
  });

  it('shows the query builder for a collection with queries', () => {
    const html = render(edr);
    expect(html).toContain('the query builder (position)');
    expect(html).not.toContain('the maps panel');
  });

  it('shows no query row for a collection without queries', () => {
    expect(render({ ...edr, data_queries: undefined })).not.toContain('the query builder');
    expect(render({ ...edr, data_queries: {} })).not.toContain('the query builder');
  });

  it('makes a Features, Records or STAC collection’s items link its items query, and fetches nothing itself', () => {
    const items = { ...edr, data_queries: undefined, links: [
      { href: 'https://a.example/collections/one/items', rel: 'items', type: 'application/geo+json', title: 'Its items' },
      { href: 'https://a.example/collections/one/items?f=html', rel: 'items', type: 'text/html' },
    ] };
    const html = render(items);
    expect(html).toContain('the query builder (items)');
    expect(html.split('the query builder').length - 1).toBe(1);
    // Beside the queries it has
    expect(render({ ...items, data_queries: position })).toContain('the query builder (position items)');
  });

  it('makes no query of other GeoJSON links, which are map layers, or of an items link with no address', () => {
    const layer = { ...edr, data_queries: undefined, links: [{ href: 'https://a.example/collections/one/layer', rel: 'alternate', type: 'application/geo+json' }] };
    expect(render(layer)).not.toContain('the query builder');
    const nowhere = { ...edr, data_queries: undefined, links: [{ rel: 'items', type: 'application/geo+json', href: '' }] };
    expect(render(nowhere)).not.toContain('the query builder');
  });

  it('makes a Maps collection\'s map link its map query, and keeps the maps panel for its layers', () => {
    const maps = { ...edr, data_queries: undefined, links: [{ href: 'https://a.example/collections/one/map', rel: 'http://www.opengis.net/def/rel/ogc/1.0/map', type: 'image/png' }] };
    const html = render(maps);
    expect(html).toContain('the query builder (map)');
    expect(html).toContain('the maps panel');
  });

  it('gives a collection with items and a map both queries, beside any EDR names', () => {
    const both = {
      ...edr,
      links: [
        { href: 'https://a.example/collections/one/items', rel: 'items', type: 'application/geo+json' },
        { href: 'https://a.example/collections/one/map', rel: '[ogc-rel:map]', type: 'image/png' },
      ],
    };
    expect(render(both)).toContain('the query builder (position items map)');
  });

  describe('the locations', () => {
    const locations = { position: { link: { href: 'https://a.example/p', rel: 'data' } }, locations: { link: { href: 'https://a.example/collections/one/locations', rel: 'data' } } };
    const collection = { ...edr, data_queries: locations };

    it('lists the locations once they are in', () => {
      state.load = { status: 'loading', error: null };
      expect(render(collection)).not.toContain('locations<');
      state.locations = [{}, {}, {}];
      state.load = { status: 'ready', error: null };
      expect(render(collection)).toContain('3 locations');
      expect(render(edr)).not.toContain('3 locations');
    });

    it('says they are on their way', () => {
      state.load = { status: 'loading', error: null };
      expect(words(render(collection))).toContain('Loading locations…');
      expect(words(render(edr))).not.toContain('Loading locations');
    });

    it('says why they couldn’t be loaded, and asks for them again on Try again', () => {
      state.load = { status: 'error', error: '500 Internal Server Error' };
      const html = render(collection);
      expect(words(html)).toContain("Couldn't load the locations: 500 Internal Server Error Try again");
      expect(html).toContain('MuiAlert-colorError');
      expect(html).not.toContain('Loading locations');
      state.clicks['Try again']();
      expect(state.retry).toHaveBeenCalledTimes(1);
      state.load = { status: 'error', error: 'no response' };
      expect(words(render(collection))).toContain("Couldn't load the locations: no response");
    });
  });

  it('opens the checks of its entry from its chip, closed at first, and from nothing else', () => {
    const html = render(edr, { isValid: true, errors: null, collectionsValidation: LIST, collectionErrors: {} });
    const chip = /<button[^>]*aria-expanded="false"[^>]*title="Checks of its entry in \/collections"[^>]*>(?:(?!<\/button>).)*No faults found/.exec(html)?.[0] ?? '';
    expect(chip).toMatch(/aria-controls="[^"]+"/);
    expect(html).not.toContain('role="region"');
    expect(html).not.toContain('>id</code>');
    expect(words(html)).not.toMatch(/validation/i);
    // Before the name, as the row's line is
    expect(html.indexOf('No faults found')).toBeLessThan(html.indexOf('First collection'));
    // None where nothing was checked
    expect(render(edr)).not.toContain('aria-controls');
  });
});
