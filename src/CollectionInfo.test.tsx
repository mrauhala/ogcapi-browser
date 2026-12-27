import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CollectionInfo, { CollectionAbout, CollectionDescription, aboutCollection, aboutSummary, parseLicense } from './CollectionInfo';
import type { Collection } from './types/api';
import { words } from './coverage/cellsTestData';

const collection = (fields: object = {}) => ({ id: 'one', title: 'First', links: [], ...fields }) as unknown as Collection;
const CC_BY = { label: 'CC BY 4.0', href: 'https://creativecommons.org/licenses/by/4.0/' };
const TEMPORAL = { interval: [['2026-11-01T00:00:00Z', '2026-11-03T00:00:00Z']], trs: 'x' };
const VERTICAL = { interval: [['850', '1000']], vrs: 'x' };

describe('parseLicense', () => {
  it('names Creative Commons licences', () => {
    expect(parseLicense('https://creativecommons.org/licenses/by-nc-nd/4.0/')?.label).toBe('CC BY-NC-ND 4.0');
    expect(parseLicense('https://creativecommons.org/publicdomain/zero/1.0/')?.label).toBe('CC0 1.0');
  });

  it('uses the title for anything else, or says License', () => {
    expect(parseLicense('https://a.example/terms', 'The terms')?.label).toBe('The terms');
    expect(parseLicense('https://a.example/terms')?.label).toBe('License');
    expect(parseLicense('not a url', 'The terms')?.label).toBe('The terms');
  });

  it('takes the first of a map of addresses, and nothing from none', () => {
    expect(parseLicense({ en: 'https://a.example/en', fr: 'https://a.example/fr' })?.href).toBe('https://a.example/en');
    expect(parseLicense('')).toBeNull();
  });
});

describe('aboutCollection', () => {
  it('finds nothing in a collection that says nothing', () => {
    expect(aboutCollection(collection(), null)).toEqual({ crs: null, time: null, levels: null, itemType: null, license: null, keywords: [] });
  });

  it('reads what it says', () => {
    const about = aboutCollection(collection({
      extent: { spatial: { crs: 'CRS84' }, temporal: TEMPORAL, vertical: VERTICAL },
      itemType: 'feature',
      keywords: ['a'],
    }), null);
    expect(about).toMatchObject({ crs: 'CRS84', itemType: 'feature', keywords: ['a'] });
    expect(about.time).toContain('2026');
    expect(about.levels).toContain('850');
  });

  it("prefers the collection's own licence to the API's", () => {
    expect(aboutCollection(collection(), CC_BY).license).toBe(CC_BY);
    const own = collection({ links: [{ href: 'https://a.example/terms', rel: 'license', title: 'Its own' }] });
    expect(aboutCollection(own, CC_BY).license?.label).toBe('Its own');
  });

  it('ignores keywords that are no list, as an API under test may send', () => {
    expect(aboutCollection(collection({ keywords: 'one, two' }), null).keywords).toEqual([]);
  });

  it('copes with links left out', () => {
    expect(aboutCollection(collection({ links: undefined }), CC_BY).license).toBe(CC_BY);
  });
});

describe('aboutSummary', () => {
  const about = aboutCollection(collection(), null);

  it('is empty with nothing to say', () => {
    expect(aboutSummary(about)).toBe('');
  });

  it('lists what there is, in order', () => {
    expect(aboutSummary({ crs: 'CRS84', time: 't', levels: 'l', itemType: 'i', license: CC_BY, keywords: ['a', 'b'] }))
      .toBe('CRS, time, levels, item type, license, 2 keywords');
  });

  it('counts one keyword as one', () => {
    expect(aboutSummary({ ...about, keywords: ['a'] })).toBe('1 keyword');
  });
});

describe('CollectionDescription', () => {
  it('shows the description and any thumbnail', () => {
    const html = renderToStaticMarkup(<CollectionDescription collection={collection({ description: 'What it holds', assets: { thumbnail: { href: 'https://a.example/t.png', title: 'A picture' } } })} />);
    expect(html).toContain('What it holds');
    expect(html).toContain('src="https://a.example/t.png"');
    expect(html).toContain('alt="A picture"');
  });

  it('is nothing without a description', () => {
    expect(renderToStaticMarkup(<CollectionDescription collection={collection()} />)).toBe('');
  });

  it('clamps long ones when asked', () => {
    const description = collection({ description: 'What it holds' });
    expect(renderToStaticMarkup(<CollectionDescription collection={description} clamp />)).toContain('-webkit-line-clamp:6');
    expect(renderToStaticMarkup(<CollectionDescription collection={description} />)).not.toContain('-webkit-line-clamp');
  });
});

describe('CollectionAbout', () => {
  it('shows each thing it knows', () => {
    const html = renderToStaticMarkup(<CollectionAbout about={{ crs: 'CRS84', time: 'A time', levels: 'Some levels', itemType: 'feature', license: CC_BY, keywords: ['weather'] }} />);
    for (const text of ['CRS84', 'A time', 'Some levels', 'feature', 'CC BY 4.0', 'weather', 'Keywords']) {
      expect(html).toContain(text);
    }
    expect(html).toContain(`href="${CC_BY.href}"`);
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('leaves out what it does not', () => {
    expect(renderToStaticMarkup(<CollectionAbout about={aboutCollection(collection(), null)} />)).toBe('');
  });

  it('draws a line above only when asked', () => {
    const about = aboutCollection(collection({ itemType: 'feature' }), null);
    expect(renderToStaticMarkup(<CollectionAbout about={about} divider />)).toContain('MuiDivider');
    expect(renderToStaticMarkup(<CollectionAbout about={about} />)).not.toContain('MuiDivider');
  });
});

describe('CollectionInfo', () => {
  const render = (props: object, fields: object = {}) => renderToStaticMarkup(<CollectionInfo collection={collection(fields)} {...props} />);

  it('shows the title and the ID below it, or the ID alone', () => {
    expect(render({})).toContain('First');
    expect(render({})).toContain('>one<');
    expect(render({}, { title: undefined })).toContain('>one<');
  });

  it('shows its checks’ status line as asked', () => {
    expect(words(render({}))).not.toMatch(/fault|issue|error|checked/);
    expect(words(render({ checks: null }))).not.toMatch(/fault|issue|error|checked/);
    expect(render({ checks: [] })).toContain('No faults found');
    expect(render({ checks: [{ message: 'x', severity: 'warning' }] })).toContain('>1 issue<');
    expect(render({ checks: [{ message: 'x', severity: 'warning' }, { message: 'y', severity: 'warning' }] })).toContain('>2 issues<');
    // A cause is counted once, however many findings it has
    expect(render({ checks: [{ message: 'x', severity: 'warning' }, { message: 'x', severity: 'warning' }] })).toContain('>1 issue<');
    // An error says so, in red, as the validation badge has it
    expect(render({ checks: [{ message: 'x' }] })).toContain('>1 error<');
    const mixed = render({ checks: [{ message: 'x' }, { message: 'y', severity: 'warning' }] });
    const at = mixed.indexOf('1 error · 1 issue');
    expect(mixed.slice(mixed.lastIndexOf('<style', at), at)).toContain(';color:#d32f2f;');
    expect(render({ checks: 'not checked' })).toContain('>not checked<');
  });

  it('badges the extents it has', () => {
    const html = render({}, { extent: { spatial: { bbox: [[1, 2, 3, 4]] }, temporal: TEMPORAL, vertical: VERTICAL, custom: [{ id: 'run' }] } });
    for (const label of ['Spatial', 'Temporal', 'Vertical', 'run']) expect(html).toContain(`>${label}<`);
  });

  it('shows the description, details and queries, except compact', () => {
    const fields = { description: 'What it holds', itemType: 'feature', keywords: ['weather'], data_queries: { position: { link: { href: 'https://a.example/p', rel: 'data' } } } };
    const html = render({}, fields);
    for (const text of ['What it holds', '>feature<', 'weather', '>POSITION<']) expect(html).toContain(text);
    const compact = render({ compact: true }, fields);
    for (const text of ['What it holds', '>feature<', 'weather', '>POSITION<']) expect(compact).not.toContain(text);
  });

  it('calls a collection with only an items link queryable by items, once', () => {
    const html = render({}, { links: [
      { href: 'https://a.example/items?f=json', rel: 'items', type: 'application/geo+json' },
      { href: 'https://a.example/items?f=html', rel: 'items', type: 'text/html' },
    ] });
    expect(html.match(/>ITEMS</g)).toHaveLength(1);
  });

  // As the Request pane offers them: the queries its links make beside those its data_queries name, in order
  const queries = (html: string) => [...html.matchAll(/>([A-Z_]+)<\/span>/g)].map(match => match[1]);

  it('shows MAP for a collection with a map link', () => {
    const html = render({}, { links: [{ href: 'https://a.example/collections/one/map', rel: 'http://www.opengis.net/def/rel/ogc/1.0/map' }] });
    expect(queries(html)).toEqual(['MAP']);
  });

  it("shows ITEMS beside an EDR collection's queries where it has an items link", () => {
    const html = render({}, {
      links: [{ href: 'https://a.example/collections/one/items', rel: 'items' }],
      data_queries: {
        position: { link: { href: 'https://a.example/collections/one/position', rel: 'data' } },
        area: { link: { href: 'https://a.example/collections/one/area', rel: 'data' } },
      },
    });
    expect(queries(html)).toEqual(['AREA', 'ITEMS', 'POSITION']);
  });

  it('shows an items query its data_queries name once, beside a map link', () => {
    const html = render({}, {
      links: [
        { href: 'https://a.example/collections/one/items', rel: 'items' },
        { href: 'https://a.example/collections/one/map', rel: 'map' },
      ],
      data_queries: { items: { link: { href: 'https://a.example/collections/one/items', rel: 'data' } } },
    });
    expect(queries(html)).toEqual(['ITEMS', 'MAP']);
  });

  it("falls back on the API's licence", () => {
    expect(render({ fallbackLicense: CC_BY })).toContain('CC BY 4.0');
  });
});
