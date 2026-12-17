import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CollectionChecks from './CollectionChecks';
import type { Collection, ValidationResult } from './types/api';
import root from './validation/__fixtures__/meteocore-root-collections.json';
import polytope from './validation/__fixtures__/polytope-edr-maps.json';

// The loaded API's conformance, which says which EDR version is cited
const api = vi.hoisted(() => ({ conformsTo: null as string[] | null }));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => api }));
afterEach(() => { api.conformsTo = null; });

vi.mock('./CollectionValidationErrors', () => ({ default: ({ errors }: { errors: unknown[] }) => <i>{errors.length} schema errors</i> }));

const VALID: ValidationResult = { isValid: true, errors: null };
const MAP_LINK = { href: 'https://a.example/collections/one/map', rel: 'http://www.opengis.net/def/rel/ogc/1.0/map', type: 'image/png' };

const render = (collection: object, validation = VALID) => renderToStaticMarkup(
  <CollectionChecks collection={collection as unknown as Collection} validationResult={validation} />
);
const full = {
  id: 'one',
  title: 'First collection',
  description: 'What it holds',
  keywords: ['weather', 'forecast'],
  links: [{ href: 'https://a.example/collections/one', rel: 'self', title: 'This one' }, { href: 'https://a.example/x', rel: 'data' }],
  data_queries: { position: { link: { href: 'https://a.example/position', rel: 'data', title: 'Its position query' } } },
  extent: { spatial: { bbox: [[20, 55, 30, 65]], crs: 'CRS84' } },
  crs: 'CRS84',
  output_formats: ['CoverageJSON', 'GeoJSON'],
  parameter_names: { t: { type: 'Parameter', description: 'Temperature' } },
};
const severityOf = (html: string, title: string) => {
  const upTo = html.slice(0, html.indexOf(title));
  return [...upTo.matchAll(/MuiAlert-color(Success|Warning|Error|Info)/g)].at(-1)?.[1];
};

const EDR_1_1 = ['http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core'];
const EDR_1_2 = ['https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core'];

// Each check's title, lettered by its statement of /req/edr/rc-collection-info: in EDR 1.1, which an API declaring none
// is cited against, and in 1.2. 1.1 has no statement for data_queries, so it has no letter there, and comes last
const V11 = {
  id: 'A: ID', title: 'B: TITLE', description: 'C: DESCRIPTION', keywords: 'D: KEYWORDS', links: 'E: LINKS', extent: 'F: EXTENT',
  crs: 'G: CRS', outputFormats: 'J: OUTPUT_FORMATS', parameterNames: 'K: PARAMETER_NAMES', dataQueries: 'DATA_QUERIES',
};
const V12 = {
  id: 'A: ID', title: 'B: TITLE', description: 'C: DESCRIPTION', keywords: 'D: KEYWORDS', links: 'E: LINKS', extent: 'F: EXTENT',
  dataQueries: 'G: DATA_QUERIES', crs: 'H: CRS', outputFormats: 'K: OUTPUT_FORMATS', parameterNames: 'L: PARAMETER_NAMES',
};
// The alerts' titles, in the order shown
const titlesOf = (html: string) => [...html.matchAll(/class="[^"]*MuiAlertTitle-root[^"]*">([^<]*)/g)].map(match => match[1].trim());

describe('CollectionChecks', () => {
  it('passes a complete collection on every field, naming what it found', () => {
    const html = render(full);
    for (const title of [...Object.values(V11), 'F.1: Spatial Extent']) {
      expect(html).toContain(title);
      expect(severityOf(html, title), title).toBe('Success');
    }
    expect(html).toContain('weather, forecast');
    expect(html).toContain('This one');
    expect(html).toContain('Its position query');
    expect(html).toContain('CoverageJSON, GeoJSON');
    expect(html).toContain('Temperature');
  });

  it('holds a missing required field against it as an error', () => {
    const html = render({ title: 'x' });
    for (const title of [V11.id, V11.links, V11.dataQueries, V11.extent, V11.crs, V11.outputFormats, V11.parameterNames]) {
      expect(severityOf(html, title), title).toBe('Error');
    }
  });

  it('warns of a missing optional field', () => {
    const html = render({ id: 'one' });
    for (const title of [V11.title, V11.description, V11.keywords]) {
      expect(severityOf(html, title)).toBe('Warning');
    }
  });

  it("doesn't hold fields against a Maps collection that it isn't asked for", () => {
    const html = render({ id: 'one', links: [MAP_LINK] });
    for (const title of [V11.dataQueries, V11.outputFormats, V11.parameterNames]) {
      expect(severityOf(html, title)).toBe('Info');
    }
    expect(html).toContain('Not applicable');
  });

  it('shows the schema errors found for it, and not those of others', () => {
    const errors = { one: [{ message: 'x' }, { message: 'y' }], two: [{ message: 'z' }] };
    expect(render(full, { ...VALID, collectionErrors: errors })).toContain('2 schema errors');
    expect(render(full)).not.toContain('schema errors');
    expect(render({ ...full, id: 'three' }, { ...VALID, collectionErrors: errors })).not.toContain('schema errors');
  });

  // The collections "SHALL be based upon the schema collections.yaml", which has an array of boxes
  it('makes an error of a flat bounding box', () => {
    const html = render({ ...full, extent: { spatial: { bbox: [20, 55, 30, 65], crs: 'CRS84' } } });
    expect(html).toContain('Legacy bbox format');
    expect(severityOf(html, 'Legacy bbox format')).toBe('Error');
    expect(html).toContain('[20, 55, 30, 65]');
    expect(render(full)).not.toContain('Legacy bbox format');
  });

  // A temporal extent is optional, and the data may have no time
  it('notes a collection without a temporal extent', () => {
    const html = render(full);
    expect(html).toContain('No temporal extent information available');
    expect(severityOf(html, 'No temporal extent information available')).toBe('Info');
  });

  it('lists several bounding boxes', () => {
    const html = render({ ...full, extent: { spatial: { bbox: [[1, 2, 3, 4], [5, 6, 7, 8]], crs: 'CRS84' } } });
    expect(html).toContain('Bounding Boxes');
    expect(html).toContain('Bbox 2: [5, 6, 7, 8]');
  });

  it('calls a spatial extent without a CRS missing', () => {
    expect(severityOf(render({ ...full, extent: { spatial: { bbox: [[1, 2, 3, 4]] } } }), 'F.1: Spatial Extent')).toBe('Error');
  });

  describe('the letters', () => {
    const withLevels = { ...full, extent: { ...full.extent, temporal: { interval: [['2026-11-01T00:00:00Z', null]], trs: 'Gregorian' }, vertical: { interval: [['1000', '10']], vrs: 'pressure' } } };

    it('are EDR 1.1’s statements’ where it is cited, with data_queries unlettered and last', () => {
      api.conformsTo = EDR_1_1;
      const titles = titlesOf(render(withLevels));
      expect(titles.filter(title => !title.includes('.'))).toEqual(Object.values(V11));
      // The extent's parts are numbered under its letter
      expect(titles.filter(title => title.includes('.'))).toEqual(['F.1: Spatial Extent (Mandatory)', 'F.2: Temporal Extent (Optional)', 'F.3: Vertical Extent (Optional)']);
      // As for an API that declares none
      api.conformsTo = null;
      expect(titlesOf(render(withLevels))).toEqual(titles);
    });

    it('are EDR 1.2’s statements’ where it is declared, in their order', () => {
      api.conformsTo = EDR_1_2;
      const titles = titlesOf(render(withLevels));
      expect(titles.filter(title => !title.includes('.'))).toEqual(Object.values(V12));
      expect(titles.filter(title => title.startsWith('F.'))).toHaveLength(3);
    });

    it('agree with the statement each check cites, in either version', () => {
      for (const conformsTo of [EDR_1_1, EDR_1_2]) {
        api.conformsTo = conformsTo;
        const html = render({ title: 'x', links: [] });
        const titles = titlesOf(html).filter(title => !title.includes('.') && title !== 'Legacy bbox format');
        expect(titles.length).toBe(10);
        for (const title of titles) {
          // What the title's alert cites: the links up to the end of the title
          const at = html.indexOf(`>${title}`);
          const cited = html.slice(at, html.indexOf('</div>', at));
          const letter = title.includes(': ') ? title.split(': ')[0] : null;
          if (letter) expect(cited.split(`/req/edr/rc-collection-info ${letter}, test B.14</a>`).length - 1, `${conformsTo[0]} ${title}`).toBe(1);
          else expect(cited.split('/req/edr/rc-collection-info').length - 1, `${conformsTo[0]} ${title}`).toBe(0);
        }
      }
    });
  });

  describe('the rules', () => {
    // What follows a title, up to the alert's message
    const titled = (html: string, title: string) => html.slice(html.indexOf(`>${title}`), html.indexOf('</div>', html.indexOf(`>${title}`)));

    it('cites each field’s statement of /req/edr/rc-collection-info in its title, in the version the API declares', () => {
      api.conformsTo = EDR_1_2;
      const html = render(full);
      for (const title of Object.values(V12)) {
        expect(titled(html, title), title).toContain(`>EDR 1.2 /req/edr/rc-collection-info ${title[0]}, test B.14</a>`);
      }
      expect(html).toContain('href="https://docs.ogc.org/is/19-086r9/19-086r9.html#_1fdd19b3-2587-d511-f40e-f46bab33516b"');
      expect(html).not.toContain('The API declares');
    });

    it('cites 1.1’s statements where they differ, and its schema for data_queries, which its text doesn’t name', () => {
      api.conformsTo = EDR_1_1;
      const html = render({ title: 'x' });
      expect(titled(html, V11.dataQueries)).toContain('>EDR 1.1 /req/collections/rc-md-success B, test B.10</a>');
      expect(titled(html, V11.crs)).toContain('>EDR 1.1 /req/edr/rc-collection-info G, test B.14</a>');
      expect(titled(html, V11.outputFormats)).toContain('>EDR 1.1 /req/edr/rc-collection-info J, test B.14</a>');
      expect(titled(html, V11.parameterNames)).toContain('>EDR 1.1 /req/edr/rc-collection-info K, test B.14</a>');
      expect(html).not.toContain('EDR 1.2');
    });

    it('says once that an API declaring no EDR version is cited against 1.1', () => {
      const html = render(full);
      expect(html.split('The API declares no EDR version; cited against EDR 1.1').length - 1).toBe(1);
      expect(html.indexOf('The API declares')).toBeLessThan(html.indexOf('A: ID'));
      expect(html).toContain('>EDR 1.1 /req/edr/rc-collection-info A, test B.14</a>');
    });

    it('quotes the rule a missing id breaks as it is written', () => {
      const html = render({ title: 'x' });
      expect(html).toContain('Every Collection within a collections array SHALL have a unique (within the array) id parameter.');
      expect(html).not.toContain('"Every Collection');
      expect(html).not.toContain('MUST have');
    });

    // EDR's collections.yaml has the box as an array of boxes. Features' has too, but this collection is EDR's
    it('cites EDR’s schema alone for a flat bounding box of an EDR collection, naming EDR', () => {
      const html = render({ ...full, extent: { spatial: { bbox: [20, 55, 30, 65], crs: 'CRS84' } } });
      expect(titled(html, 'Legacy bbox format')).toContain('>EDR 1.1 /req/collections/rc-md-success B, test B.10</a>');
      expect(titled(html, 'Legacy bbox format')).not.toContain('Features 1');
      expect(html).toContain('instead of the EDR standard array-of-bbox-arrays format');
    });

    it('cites nothing for what Maps isn’t asked for', () => {
      const html = render({ id: 'one', links: [MAP_LINK] });
      expect(titled(html, V11.dataQueries)).not.toContain('<a ');
    });
  });

  // Each collection is checked, and its checks cited, by the standard it's served under
  describe('by the standard it is served under', () => {
    const COMMON = ['http://www.opengis.net/spec/ogcapi-common-1/1.0/conf/core', 'http://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections'];
    const FEATURES = [...COMMON, 'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core', 'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/geojson'];
    // pygeoapi's, with EDR 1.0, which is cited against 1.1 with a note
    const EDR_AND_FEATURES = [...FEATURES, 'http://www.opengis.net/spec/ogcapi-edr-1/1.0/conf/core'];
    const RECORDS = [...COMMON, 'http://www.opengis.net/spec/ogcapi-records-1/1.0/conf/core', 'http://www.opengis.net/spec/ogcapi-records-1/1.0/conf/json'];
    const ITEMS = { href: 'https://a.example/collections/one/items?f=json', rel: 'items', type: 'application/geo+json', title: 'Items as GeoJSON' };

    // Each alert's severity and title, in the order shown
    const alertsOf = (html: string) => [...html.matchAll(/class="[^"]*MuiAlert-color(Success|Warning|Error|Info)[\s\S]*?class="[^"]*MuiAlertTitle-root[^"]*">([^<]*)/g)]
      .map(match => ({ severity: match[1], title: match[2].trim() }));
    const severities = (html: string) => Object.fromEntries(alertsOf(html).map(({ severity, title }) => [title, severity]));
    // What follows a title, up to the alert's message: its rule links
    const titled = (html: string, title: string) => {
      const at = html.search(new RegExp(`>${title}[ <]`));
      return at < 0 ? '' : html.slice(at, html.indexOf('</div>', at));
    };
    const EDR_ONLY = ['DATA_QUERIES', 'OUTPUT_FORMATS', 'PARAMETER_NAMES'];

    // As MSC GeoMet's hydrometric-daily-mean
    const feature = {
      id: 'hydrometric-daily-mean',
      title: 'Daily Mean of Water Level or Flow',
      description: 'The daily mean is the average of all unit values for a given day.',
      keywords: ['Daily', 'Hydrometric'],
      links: [{ href: 'https://a.example/collections/one', rel: 'self', type: 'application/json' }, ITEMS],
      extent: { spatial: { bbox: [[-142, 42, -52, 84]], crs: 'http://www.opengis.net/def/crs/OGC/1.3/CRS84' }, temporal: { interval: [['1850-01-01T00:00:00Z', null]] } },
      itemType: 'feature',
      crs: ['http://www.opengis.net/def/crs/OGC/1.3/CRS84'],
    };

    describe('a Features collection on an API declaring Features', () => {
      it('is checked against Features 1 alone, with nothing of EDR’s', () => {
        api.conformsTo = FEATURES;
        const html = render(feature);
        expect(alertsOf(html).map(({ title }) => title)).toEqual(['ID', 'TITLE', 'DESCRIPTION', 'KEYWORDS', 'LINKS', 'ITEMS', 'EXTENT', 'Spatial Extent (Optional)', 'Temporal Extent (Optional)', 'CRS']);
        expect(new Set(Object.values(severities(html)))).toEqual(new Set(['Success']));
        // No EDR rule, statement, letter or version note
        expect(html).not.toContain('EDR');
        expect(html).not.toContain('/req/edr/');
        expect(html).not.toContain('The API declares');
        for (const title of EDR_ONLY) expect(html).not.toContain(title);
        expect(html).toContain('Items as GeoJSON');
        // Its CRSs, as a list
        expect(render({ ...feature, crs: ['http://www.opengis.net/def/crs/OGC/1.3/CRS84', 'http://www.opengis.net/def/crs/EPSG/0/3978'] }))
          .toContain('http://www.opengis.net/def/crs/OGC/1.3/CRS84, http://www.opengis.net/def/crs/EPSG/0/3978');
      });

      it('cites what Features 1 says of a collection: collection.yaml’s id and links, its items link and its extent', () => {
        api.conformsTo = FEATURES;
        const html = render(feature);
        for (const title of ['ID', 'LINKS']) expect(titled(html, title), title).toContain('>Features 1 /req/core/fc-md-success B</a>');
        expect(titled(html, 'ITEMS')).toContain('href="https://docs.ogc.org/is/17-069r4/17-069r4.html#req_core_fc-md-items-links"');
        expect(titled(html, 'ITEMS')).toContain('>Features 1 /req/core/fc-md-items-links A</a>');
        expect(titled(html, 'EXTENT')).toContain('>Features 1 /req/core/fc-md-extent A</a>');
        // It doesn't ask for a title, description, keywords or crs, so nothing is cited for them
        for (const title of ['TITLE', 'DESCRIPTION', 'KEYWORDS', 'CRS']) expect(titled(html, title), title).not.toContain('<a ');
      });

      it('holds what collection.yaml requires and the items link against it, and only notes what Features 1 doesn’t ask for', () => {
        api.conformsTo = FEATURES;
        const html = render({ itemType: 'feature' });
        expect(severities(html)).toEqual({
          ID: 'Error', TITLE: 'Info', DESCRIPTION: 'Info', KEYWORDS: 'Info', LINKS: 'Error', ITEMS: 'Error', EXTENT: 'Info', CRS: 'Info',
        });
        expect(html).toContain('collection.yaml, the schema the collections response SHALL be based upon, requires an id.');
        expect(html).toContain('collection.yaml, the schema the collections response SHALL be based upon, requires links.');
        expect(html).toContain('the links property of the collection SHALL include an item for each supported encoding with a link to the features resource (relation: items).');
        expect(html).not.toContain('SHOULD');
        expect(html).toContain('Not given; Features 1 doesn&#x27;t ask for it.');
        // The notes cite nothing
        for (const title of ['TITLE', 'DESCRIPTION', 'KEYWORDS', 'EXTENT', 'CRS']) expect(titled(html, title), title).not.toContain('<a ');
        expect(html).not.toContain('EDR');
      });

      // Its spatial member "only needs to be provided … if features in the feature collection have spatial properties", and
      // its CRS defaults to CRS84
      it('takes an extent without a spatial part, or a box without its CRS, as given', () => {
        api.conformsTo = FEATURES;
        const timeOnly = render({ ...feature, extent: { temporal: feature.extent.temporal } });
        expect(severities(timeOnly)['Spatial Extent (Optional)']).toBe('Info');
        expect(timeOnly).not.toContain('MuiAlert-colorError');
        const noCrs = render({ ...feature, extent: { spatial: { bbox: [[1, 2, 3, 4]] } } });
        expect(severities(noCrs)['Spatial Extent (Optional)']).toBe('Success');
        expect(noCrs).toContain('Bbox 1: [1, 2, 3, 4]');
        expect(noCrs).not.toContain('CRS:</strong>');
      });

      it('cites Features 1’s schema alone for a flat bounding box, naming Features', () => {
        api.conformsTo = FEATURES;
        const html = render({ ...feature, extent: { spatial: { bbox: [20, 55, 30, 65] } } });
        expect(severities(html)['Legacy bbox format']).toBe('Error');
        expect(titled(html, 'Legacy bbox format')).toContain('>Features 1 /req/core/fc-md-success B</a>');
        expect(html).toContain('instead of the OGC API Features Part 1 array-of-bbox-arrays format');
        expect(html).not.toContain('EDR');
      });
    });

    describe('on an API declaring EDR and Features', () => {
      it('checks a collection with an items link and no data_queries as Features’, without the EDR version note', () => {
        api.conformsTo = EDR_AND_FEATURES;
        const html = render(feature);
        expect(titled(html, 'ITEMS')).toContain('>Features 1 /req/core/fc-md-items-links A</a>');
        expect(html).not.toContain('EDR');
        for (const title of EDR_ONLY) expect(html).not.toContain(title);
      });

      it('checks one with data_queries as EDR’s, noting the version it’s cited against', () => {
        api.conformsTo = EDR_AND_FEATURES;
        const html = render(full);
        expect(html).toContain('The API declares EDR 1.0; cited against EDR 1.1');
        expect(titlesOf(html).filter(title => !title.includes('.'))).toEqual(Object.values(V11));
        expect(html).not.toContain('>ITEMS<');
      });

      it('holds one with neither data_queries nor an items link to EDR, the fields it lacks as errors', () => {
        api.conformsTo = EDR_AND_FEATURES;
        const html = render({ id: 'one', links: [] });
        for (const title of [V11.dataQueries, V11.outputFormats, V11.parameterNames]) expect(severityOf(html, title), title).toBe('Error');
      });
    });

    describe('on an API declaring EDR and not Features', () => {
      // EDR has an items query of its own, as MeteoCore's fmi-obs lists among its data_queries
      it('checks a collection whose only query is items as EDR’s, with nothing not applicable', () => {
        api.conformsTo = EDR_1_2;
        const html = render({ ...full, data_queries: { items: { link: { href: 'https://a.example/collections/one/items', rel: 'data', title: 'Its items query', variables: { query_type: 'items' } } } } });
        expect(titlesOf(html).filter(title => !title.includes('.'))).toEqual(Object.values(V12));
        for (const title of Object.values(V12)) expect(severityOf(html, title), title).toBe('Success');
        expect(html).toContain('Its items query');
        expect(html).not.toContain('Not applicable');
        expect(html).not.toContain('Features 1');
        expect(titled(html, V12.dataQueries)).toContain('>EDR 1.2 /req/edr/rc-collection-info G, test B.14</a>');
      });

      it('holds a collection with an items link and no data_queries to EDR, its missing fields errors', () => {
        api.conformsTo = EDR_1_2;
        const html = render({ ...feature, links: [ITEMS] });
        for (const title of [V12.dataQueries, V12.outputFormats, V12.parameterNames]) expect(severityOf(html, title), title).toBe('Error');
        expect(html).not.toContain('>ITEMS<');
        expect(html).not.toContain('Features 1');
      });

      it('holds one with neither data_queries nor an items link to EDR, in the version declared', () => {
        api.conformsTo = EDR_1_2;
        const html = render({ id: 'one', links: [] });
        for (const title of [V12.dataQueries, V12.outputFormats, V12.parameterNames, V12.crs, V12.extent]) {
          expect(severityOf(html, title), title).toBe('Error');
        }
        expect(titled(html, V12.dataQueries)).toContain('>EDR 1.2 /req/edr/rc-collection-info G, test B.14</a>');
      });
    });

    describe('a Records catalog', () => {
      // As WMO GDC Canada's wis2-discovery-metadata, which has no type
      const catalog = {
        id: 'wis2-discovery-metadata',
        title: 'WMO WIS2 discovery metadata',
        description: 'Discovery metadata of the WIS2 Global Discovery Catalogue',
        keywords: ['wmo', 'wis2'],
        links: [ITEMS],
        extent: { spatial: { bbox: [[-180, -90, 180, 90]], crs: 'http://www.opengis.net/def/crs/OGC/1.3/CRS84' } },
        itemType: 'record',
      };

      it('is checked against Records 1: Table 11’s mandatory properties, its items link and its recommendations', () => {
        api.conformsTo = RECORDS;
        const html = render({ ...catalog, type: 'Collection' });
        expect(alertsOf(html).map(({ title }) => title)).toEqual(['ID', 'TYPE', 'TITLE', 'DESCRIPTION', 'KEYWORDS', 'LINKS', 'ITEMS', 'EXTENT', 'Spatial Extent (Optional)', 'Temporal Extent (Optional)', 'CRS']);
        expect(severities(html)).toMatchObject({ ID: 'Success', TYPE: 'Success', TITLE: 'Success', LINKS: 'Success', ITEMS: 'Success', EXTENT: 'Success', CRS: 'Info' });
        for (const title of ['ID', 'TYPE', 'LINKS']) {
          expect(titled(html, title), title).toContain('>Records 1 /req/record-collection/mandatory-properties-collection A</a>');
        }
        expect(titled(html, 'ITEMS')).toContain('>Records 1 /req/record-collection/links-records A</a>');
        expect(titled(html, 'TITLE')).toContain('>Records 1 /rec/record-core/catalog-title A</a>');
        expect(titled(html, 'DESCRIPTION')).toContain('>Records 1 /rec/record-core/catalog-description A</a>');
        expect(titled(html, 'KEYWORDS')).toContain('>Records 1 /rec/record-collection/keywords-themes A</a>');
        // Its extent is Features 1's, whose core a Records API implements
        expect(titled(html, 'EXTENT')).toContain('>Features 1 /req/core/fc-md-extent A</a>');
        expect(html).not.toContain('EDR');
        for (const title of EDR_ONLY) expect(html).not.toContain(title);
      });

      it('holds a missing or wrong type, id, links and items link against it, and warns of what it recommends', () => {
        api.conformsTo = RECORDS;
        expect(severities(render(catalog)).TYPE).toBe('Error');
        expect(render(catalog)).toContain('A catalog SHALL include all the mandatory properties listed in Table 11, a type with the fixed value of “Collection” among them.');
        const wrong = render({ ...catalog, type: 'FeatureCollection' });
        expect(severities(wrong).TYPE).toBe('Error');
        expect(wrong).toContain('Its type is &quot;FeatureCollection&quot;, where Table 11 has the fixed value of “Collection”.');
        const bare = render({ itemType: 'record' });
        expect(severities(bare)).toMatchObject({ ID: 'Error', TYPE: 'Error', TITLE: 'Warning', DESCRIPTION: 'Warning', KEYWORDS: 'Warning', LINKS: 'Error', ITEMS: 'Error', EXTENT: 'Info' });
        expect(bare).toContain('A catalog SHALL include all the mandatory properties listed in Table 11, an id among them.');
        expect(bare).toContain('A catalog SHOULD include the title property.');
        expect(bare).toContain('A link (relation: items) SHALL be included in the links section of the catalog');
      });

      it('cites the catalog schema for a flat bounding box', () => {
        api.conformsTo = RECORDS;
        const html = render({ ...catalog, extent: { spatial: { bbox: [-180, -90, 180, 90] } } });
        expect(titled(html, 'Legacy bbox format')).toContain('>Records 1 /req/records-api/catalogs-response B</a>');
        expect(html).toContain('instead of the OGC API Records Part 1 array-of-bbox-arrays format');
      });
    });

    describe('a Maps collection', () => {
      // MeteoCore's root API, as it declares Features 1, Maps 1 and Tiles, not EDR, and three of its collections: a map
      // with map tilesets, map tilesets alone, and items with a map
      const MAPS = root.conformsTo;
      const [chmi, opera, cap] = root.collections;
      const TILESETS = { href: 'https://a.example/collections/one/map/tiles', rel: 'http://www.opengis.net/def/rel/ogc/1.0/tilesets-map', title: 'Map tilesets' };
      // A row: its title, rule links and message, up to the next alert
      const rowOf = (html: string, title: string) => {
        const at = html.search(new RegExp(`>${title}[ <]`));
        const next = html.indexOf('MuiAlert-color', at);
        return at < 0 ? '' : html.slice(at, next < 0 ? undefined : next);
      };

      describe('on an API declaring Maps and not EDR', () => {
        it('is checked against Maps 1 alone, with nothing of EDR’s', () => {
          api.conformsTo = MAPS;
          const html = render(chmi);
          expect(alertsOf(html).map(({ title }) => title)).toEqual(['ID', 'TITLE', 'DESCRIPTION', 'KEYWORDS', 'LINKS', 'MAP', 'MAP TILESETS', 'EXTENT', 'Spatial Extent (Optional)', 'Temporal Extent (Optional)', 'CRS']);
          expect(new Set(Object.values(severities(html)))).toEqual(new Set(['Success']));
          // No EDR rule, statement, letter, version note or field not applicable
          expect(html).not.toContain('EDR');
          expect(html).not.toContain('/req/edr/');
          expect(html).not.toContain('The API declares');
          expect(html).not.toContain('Not applicable');
          for (const title of EDR_ONLY) expect(html).not.toContain(title);
        });

        it('cites what Maps 1 says of a collection: its map link and crs, and its map tilesets link', () => {
          api.conformsTo = MAPS;
          const html = render(chmi);
          expect(titled(html, 'MAP')).toContain('href="https://docs.ogc.org/is/20-058/20-058.html#_480325b6-1236-7239-a3f4-b116c55b28bd"');
          expect(titled(html, 'MAP')).toContain('>Maps 1 /req/collection-map/desc-links A</a>');
          expect(titled(html, 'MAP TILESETS')).toContain('>Maps 1 /req/tilesets/desc-links A</a>');
          expect(titled(html, 'CRS')).toContain('>Maps 1 /req/collection-map/desc-crs A</a>');
          // It asks nothing else of a collection, so nothing else is cited
          for (const title of ['ID', 'TITLE', 'DESCRIPTION', 'KEYWORDS', 'LINKS', 'EXTENT']) expect(titled(html, title), title).not.toContain('<a ');
          // Each link under its own row
          expect(rowOf(html, 'MAP')).toContain('(http://www.opengis.net/def/rel/ogc/1.0/map)');
          expect(rowOf(html, 'MAP')).not.toContain('(self)');
          expect(rowOf(html, 'MAP TILESETS')).toContain('(http://www.opengis.net/def/rel/ogc/1.0/tilesets-map)');
          expect(rowOf(html, 'MAP TILESETS')).not.toContain('(http://www.opengis.net/def/rel/ogc/1.0/map)');
        });

        it('only notes what Maps 1 doesn’t ask for, and warns of nothing', () => {
          api.conformsTo = MAPS;
          const html = render({ links: [MAP_LINK] });
          expect(severities(html)).toEqual({
            ID: 'Info', TITLE: 'Info', DESCRIPTION: 'Info', KEYWORDS: 'Info', LINKS: 'Success', MAP: 'Success', 'MAP TILESETS': 'Info', EXTENT: 'Info', CRS: 'Info',
          });
          expect(html).toContain('Not given; Maps 1 doesn&#x27;t ask for it.');
          expect(html).toContain('Not given, so only CRS84 is supported.');
          for (const title of ['ID', 'TITLE', 'DESCRIPTION', 'KEYWORDS', 'MAP TILESETS', 'EXTENT', 'CRS']) expect(titled(html, title), title).not.toContain('<a ');
          expect(html).not.toContain('EDR');
        });

        // As opera-precipitation: the map link is for a collection "available as a map"
        it('doesn’t hold the map link against one offered as map tilesets alone', () => {
          api.conformsTo = MAPS;
          const html = render(opera);
          expect(severities(html)).toMatchObject({ MAP: 'Info', 'MAP TILESETS': 'Success', CRS: 'Success' });
          expect(titled(html, 'MAP')).not.toContain('<a ');
          expect(html).not.toContain('MuiAlert-colorError');
        });

        it('holds a crs that isn’t URIs or safe CURIEs, and a map link with a bare relation, against it', () => {
          api.conformsTo = MAPS;
          const html = render({ ...chmi, crs: ['http://www.opengis.net/def/crs/OGC/1.3/CRS84', '[EPSG:3067]', 'CRS84', 3857] });
          expect(severities(html).CRS).toBe('Error');
          expect(titled(html, 'CRS')).toContain('>Maps 1 /req/collection-map/desc-crs A</a>');
          expect(html).toContain('Not a URI or safe CURIE: CRS84, 3857.');
          expect(severities(render({ ...chmi, crs: 'CRS84' })).CRS).toBe('Error');
          const bare = render({ ...chmi, links: [{ ...MAP_LINK, rel: 'map' }, TILESETS] });
          expect(severities(bare).MAP).toBe('Error');
          expect(titled(bare, 'MAP')).toContain('>Maps 1 /req/collection-map/desc-links A</a>');
          expect(bare).toContain('Its relation is “map”, where the rule names https://www.opengis.net/def/rel/ogc/1.0/map or [ogc-rel:map].');
          // The safe CURIE is named as Maps 1 names it
          expect(severities(render({ ...chmi, links: [{ ...MAP_LINK, rel: '[ogc-rel:map]' }] })).MAP).toBe('Success');
        });

        it('cites only the classes the API declares', () => {
          const MAPS_CORE = [...FEATURES, 'http://www.opengis.net/spec/ogcapi-maps-1/1.0/conf/core'];
          api.conformsTo = MAPS_CORE;
          const html = render({ ...chmi, crs: ['CRS84'], links: [{ ...MAP_LINK, rel: 'map' }, TILESETS] });
          expect(new Set(Object.values(severities(html)))).toEqual(new Set(['Success']));
          expect(html).not.toContain('docs.ogc.org');
          // Collection Map without Map Tilesets, and the other way round
          api.conformsTo = [...MAPS_CORE, 'https://www.opengis.net/spec/ogcapi-maps-1/1.0/conf/collection-map'];
          const collectionMap = render(chmi);
          expect(titled(collectionMap, 'MAP')).toContain('>Maps 1 /req/collection-map/desc-links A</a>');
          expect(titled(collectionMap, 'CRS')).toContain('>Maps 1 /req/collection-map/desc-crs A</a>');
          expect(titled(collectionMap, 'MAP TILESETS')).not.toContain('<a ');
          api.conformsTo = [...MAPS_CORE, 'http://www.opengis.net/spec/ogcapi-maps-1/1.0/conf/tilesets'];
          const tilesets = render(chmi);
          expect(titled(tilesets, 'MAP TILESETS')).toContain('>Maps 1 /req/tilesets/desc-links A</a>');
          for (const title of ['MAP', 'CRS']) expect(titled(tilesets, title), title).not.toContain('<a ');
        });

        it('shows a flat bounding box, with no rule to hold it to', () => {
          api.conformsTo = MAPS;
          const html = render({ ...chmi, extent: { spatial: { bbox: [1, 2, 3, 4] } } });
          expect(html).toContain('[1, 2, 3, 4]');
          expect(html).not.toContain('Legacy bbox format');
        });
      });

      describe('on an API declaring EDR and Maps', () => {
        // DestinE Polytope's operational_map_server: a map link and no data_queries, on an API declaring EDR 1.2 and
        // Maps core, no class of which speaks of a collection
        it('is checked against Maps 1, with nothing of EDR’s', () => {
          api.conformsTo = polytope.conformsTo;
          const html = render(polytope.collections[0]);
          expect(alertsOf(html).map(({ title }) => title)).toEqual(['ID', 'TITLE', 'DESCRIPTION', 'KEYWORDS', 'LINKS', 'MAP', 'MAP TILESETS', 'EXTENT', 'Spatial Extent (Optional)', 'Temporal Extent (Optional)', 'CRS']);
          expect(severities(html)).toMatchObject({ MAP: 'Success', 'MAP TILESETS': 'Info', CRS: 'Info' });
          expect(html).not.toContain('EDR');
          expect(html).not.toContain('/req/edr/');
          expect(html).not.toContain('Not applicable');
          for (const title of EDR_ONLY) expect(html).not.toContain(title);
          expect(html).not.toContain('docs.ogc.org');
          // Where the API declares the Collection Map class, its rules are cited
          api.conformsTo = [...EDR_1_2, ...MAPS];
          expect(titled(render(chmi), 'MAP')).toContain('>Maps 1 /req/collection-map/desc-links A</a>');
          expect(render(chmi)).not.toContain('EDR');
        });

        it('checks one with data_queries as EDR’s, as on an API declaring EDR alone, its missing fields errors', () => {
          const withMap = { ...full, links: [...full.links, MAP_LINK] };
          api.conformsTo = EDR_1_2;
          const edrOnly = render(withMap);
          expect(titlesOf(edrOnly).filter(title => !title.includes('.'))).toEqual(Object.values(V12));
          for (const title of Object.values(V12)) expect(severityOf(edrOnly, title), title).toBe('Success');
          api.conformsTo = [...EDR_1_2, ...MAPS];
          expect(render(withMap)).toBe(edrOnly);
          const lacking = render({ ...withMap, output_formats: undefined, parameter_names: undefined });
          for (const title of [V12.outputFormats, V12.parameterNames]) expect(severityOf(lacking, title), title).toBe('Error');
          expect(lacking).not.toContain('Not applicable');
          expect(lacking).not.toContain('Maps 1');
        });
      });

      describe('on an API declaring EDR and not Maps', () => {
        it('is EDR’s, the fields it lacks errors: its map links don’t excuse them', () => {
          api.conformsTo = EDR_1_2;
          const html = render({ id: 'one', links: [MAP_LINK] });
          expect(titlesOf(html).filter(title => !title.includes('.'))).toEqual(Object.values(V12));
          for (const title of [V12.dataQueries, V12.outputFormats, V12.parameterNames]) expect(severityOf(html, title), title).toBe('Error');
          expect(titled(html, V12.dataQueries)).toContain('>EDR 1.2 /req/edr/rc-collection-info G, test B.14</a>');
          expect(html).toContain('Every collection within a collections array SHALL have a data_queries parameter.');
          expect(html).not.toContain('Not applicable');
          expect(html).not.toContain('Maps 1');
        });
      });

      describe('where the API’s conformance isn’t known', () => {
        it('is checked as before: as EDR’s, less what Maps isn’t asked for', () => {
          api.conformsTo = null;
          const html = render({ id: 'one', links: [MAP_LINK] });
          expect(titlesOf(html).filter(title => !title.includes('.'))).toEqual(Object.values(V11));
          for (const title of [V11.dataQueries, V11.outputFormats, V11.parameterNames]) expect(severityOf(html, title), title).toBe('Info');
          expect(html).toContain('Not applicable');
          expect(html).not.toContain('Maps 1');
        });
      });

      // As cap-meteoalarm-wis2 of MeteoCore's root API: items and a map
      it('with items, on an API declaring Features, is Features’', () => {
        api.conformsTo = MAPS;
        const html = render(cap);
        expect(severities(html).ITEMS).toBe('Success');
        expect(html).not.toContain('>MAP');
        expect(html).not.toContain('Maps 1');
        expect(html).not.toContain('EDR');
        expect(html).not.toContain('Not applicable');
      });

      it('on an API declaring no Maps, is none of these', () => {
        api.conformsTo = [...COMMON, 'http://www.opengis.net/spec/ogcapi-tiles-1/1.0/conf/core'];
        const html = render({ ...chmi, links: [TILESETS] });
        expect(html).toContain('served under none of the standards checked here');
        expect(html).not.toContain('docs.ogc.org');
        expect(html).not.toContain('The API declares');
      });
    });

    describe('a collection of none of these', () => {
      it('shows what it gives under plain titles, notes what it doesn’t, and cites nothing', () => {
        api.conformsTo = COMMON;
        const html = render({ ...feature, links: [{ href: 'https://a.example/collections/one/coverage', rel: 'http://www.opengis.net/def/rel/ogc/1.0/coverage' }], itemType: undefined });
        expect(html).toContain('served under none of the standards checked here');
        expect(alertsOf(html).map(({ title }) => title)).toEqual(['ID', 'TITLE', 'DESCRIPTION', 'KEYWORDS', 'LINKS', 'EXTENT', 'Spatial Extent (Optional)', 'Temporal Extent (Optional)', 'CRS']);
        expect(new Set(Object.values(severities(html)))).toEqual(new Set(['Success']));
        expect(html).not.toContain('docs.ogc.org');
        expect(html).not.toContain('The API declares');
        const bare = render({});
        expect(new Set(Object.values(severities(bare)))).toEqual(new Set(['Info']));
        expect(bare).not.toContain('docs.ogc.org');
        // A flat box is shown, with no rule to hold it to
        const flat = render({ id: 'one', extent: { spatial: { bbox: [1, 2, 3, 4] } } });
        expect(flat).toContain('[1, 2, 3, 4]');
        expect(flat).not.toContain('Legacy bbox format');
      });
    });
  });

  it('accepts parameter names as a list', () => {
    const html = render({ ...full, parameter_names: [{ id: 't', label: 'Temperature', type: 'Parameter' }, { id: 'p' }] });
    expect(html).toContain('Temperature (Parameter)');
    expect(html).toContain('p (unknown)');
  });
});
