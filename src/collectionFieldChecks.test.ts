import { describe, expect, it } from 'vitest';
import { collectionFieldFindings, countedFieldFindings, entryFieldFindings, fieldsFound, NOT_CHECKED, reportedBy, type FieldFound } from './collectionFieldChecks';
import { citedEdrOf, citedRules, EDR, FEATURES1 } from './standards';
import type { Collection, ValidationError } from './types/api';
import { causesOf } from './validation/causes';
import { harvestedFindings, recordedCollections } from './validation/__fixtures__/findings';
import root from './validation/__fixtures__/meteocore-root-collections.json';
import polytope from './validation/__fixtures__/polytope-edr-maps.json';
import vedur from './validation/__fixtures__/vedur-collection-10min.json';

const OGC = 'http://www.opengis.net/spec';
const EDR_1_1 = [`${OGC}/ogcapi-edr-1/1.1/conf/core`];
const EDR_1_2 = ['https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core'];
const COMMON = [`${OGC}/ogcapi-common-1/1.0/conf/core`, `${OGC}/ogcapi-common-2/1.0/conf/collections`];
const FEATURES = [...COMMON, `${OGC}/ogcapi-features-1/1.0/conf/core`, `${OGC}/ogcapi-features-1/1.0/conf/geojson`];
// pygeoapi's, with EDR 1.0, which is cited against 1.1
const EDR_AND_FEATURES = [...FEATURES, `${OGC}/ogcapi-edr-1/1.0/conf/core`];
const RECORDS = [...COMMON, `${OGC}/ogcapi-records-1/1.0/conf/core`, `${OGC}/ogcapi-records-1/1.0/conf/json`];
const ITEMS = { href: 'https://a.example/collections/one/items?f=json', rel: 'items', type: 'application/geo+json', title: 'Items as GeoJSON' };
const MAP_LINK = { href: 'https://a.example/collections/one/map', rel: 'http://www.opengis.net/def/rel/ogc/1.0/map', type: 'image/png' };

// The checks of a collection, as the API's conformance has it checked and cited
const checked = (collection: object, conformsTo: readonly string[] | null = null) => {
  const { version } = citedEdrOf(conformsTo);
  const { standard, found } = fieldsFound(collection as Collection, conformsTo, version);
  // The labels of the rules a line cites, in the version cited
  const cited = (title: string) => citedRules(found.find(line => line.title === title)?.rule, version).map(rule => rule.label);
  return { standard, found, cited, version };
};
const titlesOf = (found: readonly FieldFound[]) => found.map(line => line.title);
const severities = (found: readonly FieldFound[]) => Object.fromEntries(found.map(line => [line.title, line.severity]));
// The fields' own lines, not their parts'
const fieldTitles = (found: readonly FieldFound[]) => titlesOf(found).filter(title => !title.startsWith('extent.'));
// Whether anything said of it, or cited, names EDR
const namesEdr = ({ found, cited }: ReturnType<typeof checked>) => found.some(line => /EDR/.test(line.says) || cited(line.title).some(label => /EDR|\/req\/edr\//.test(label)));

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

// Each field's title, as the JSON spells it, in the order of the letters of its statements of
// /req/edr/rc-collection-info: in EDR 1.1, which an API declaring none is cited against, and in 1.2. 1.1 has no
// statement for data_queries, so it comes last there
const V11 = {
  id: 'id', title: 'title', description: 'description', keywords: 'keywords', links: 'links', extent: 'extent',
  crs: 'crs', outputFormats: 'output_formats', parameterNames: 'parameter_names', dataQueries: 'data_queries',
};
const V12 = {
  id: 'id', title: 'title', description: 'description', keywords: 'keywords', links: 'links', extent: 'extent',
  dataQueries: 'data_queries', crs: 'crs', outputFormats: 'output_formats', parameterNames: 'parameter_names',
};
// The letters of those statements, which only their rules' links give
const LETTERS: Record<'1.1' | '1.2', Record<string, string | null>> = {
  '1.1': { id: 'A', title: 'B', description: 'C', keywords: 'D', links: 'E', extent: 'F', crs: 'G', output_formats: 'J', parameter_names: 'K', data_queries: null },
  '1.2': { id: 'A', title: 'B', description: 'C', keywords: 'D', links: 'E', extent: 'F', data_queries: 'G', crs: 'H', output_formats: 'K', parameter_names: 'L' },
};
const EDR_ONLY = ['data_queries', 'output_formats', 'parameter_names'];

describe('fieldsFound', () => {
  it('passes a complete collection on every field', () => {
    const { found } = checked(full);
    for (const title of [...Object.values(V11), 'extent.spatial']) expect(severities(found)[title], title).toBe('pass');
    expect(found.find(line => line.title === V11.id)?.says).toBe('Given.');
  });

  it('holds a missing required field against it as an error', () => {
    const { found } = checked({ title: 'x' });
    for (const title of [V11.id, V11.links, V11.dataQueries, V11.extent, V11.crs, V11.outputFormats, V11.parameterNames]) {
      expect(severities(found)[title], title).toBe('error');
    }
  });

  it('warns of a missing optional field', () => {
    const { found } = checked({ id: 'one' });
    for (const title of [V11.title, V11.description, V11.keywords]) expect(severities(found)[title], title).toBe('warning');
  });

  it("doesn't hold fields against a Maps collection that it isn't asked for", () => {
    const { found } = checked({ id: 'one', links: [MAP_LINK] });
    for (const title of [V11.dataQueries, V11.outputFormats, V11.parameterNames]) {
      expect(severities(found)[title], title).toBe('info');
      expect(found.find(line => line.title === title)?.says).toMatch(/^Not applicable/);
    }
  });

  // The collections "SHALL be based upon the schema collections.yaml", which has an array of boxes
  it('makes an error of a flat bounding box', () => {
    expect(severities(checked({ ...full, extent: { spatial: { bbox: [20, 55, 30, 65], crs: 'CRS84' } } }).found)['extent.spatial.bbox']).toBe('error');
    expect(titlesOf(checked(full).found)).not.toContain('extent.spatial.bbox');
  });

  // A temporal extent is optional, and the data may have no time
  it('notes a collection without a temporal extent', () => {
    const temporal = checked(full).found.find(line => line.title === 'extent.temporal');
    expect(temporal).toMatchObject({ severity: 'info', says: expect.stringContaining('No temporal extent information available') });
  });

  it('calls a spatial extent without a CRS missing', () => {
    expect(severities(checked({ ...full, extent: { spatial: { bbox: [[1, 2, 3, 4]] } } }).found)['extent.spatial']).toBe('error');
  });

  it('accepts parameter names as a list', () => {
    expect(severities(checked({ ...full, parameter_names: [{ id: 't', label: 'Temperature', type: 'Parameter' }, { id: 'p' }] }).found)[V11.parameterNames]).toBe('pass');
  });

  describe('the names and the order', () => {
    const withLevels = { ...full, extent: { ...full.extent, temporal: { interval: [['2026-11-01T00:00:00Z', null]], trs: 'Gregorian' }, vertical: { interval: [['1000', '10']], vrs: 'pressure' } } };

    it('are in the order of EDR 1.1’s statements where it is cited, with data_queries last', () => {
      const titles = titlesOf(checked(withLevels, EDR_1_1).found);
      expect(titles.filter(title => !title.startsWith('extent.'))).toEqual(Object.values(V11));
      // The extent's parts, after it, by where they are in it
      expect(titles.slice(titles.indexOf('extent'), titles.indexOf('extent') + 4)).toEqual(['extent', 'extent.spatial', 'extent.temporal', 'extent.vertical']);
      // As for an API that declares none
      expect(titlesOf(checked(withLevels).found)).toEqual(titles);
    });

    it('are in the order of EDR 1.2’s statements where it is declared', () => {
      const titles = titlesOf(checked(withLevels, EDR_1_2).found);
      expect(titles.filter(title => !title.startsWith('extent.'))).toEqual(Object.values(V12));
      expect(titles.filter(title => title.startsWith('extent.'))).toHaveLength(3);
    });

    // The letter is the rule's, in its link, not the field's name
    it('have no letters and say nothing of how much they matter, and each cites its statement by its letter, in either version', () => {
      for (const conformsTo of [EDR_1_1, EDR_1_2]) {
        const { found, cited, version } = checked({ title: 'x', links: [], extent: { spatial: { bbox: [1, 2, 3, 4], crs: 'CRS84' } } }, conformsTo);
        expect(titlesOf(found).filter(title => !/^[a-z_]+(\.[a-z_]+)*$/.test(title))).toEqual([]);
        const titles = fieldTitles(found);
        expect(titles.length).toBe(10);
        for (const title of titles) {
          const letter = LETTERS[version][title];
          const statements = cited(title).filter(label => label.includes('/req/edr/rc-collection-info'));
          if (letter) expect(statements, `${conformsTo[0]} ${title}`).toEqual([expect.stringContaining(`/req/edr/rc-collection-info ${letter}, test B.14`)]);
          else expect(statements, `${conformsTo[0]} ${title}`).toEqual([]);
        }
      }
    });
  });

  describe('the rules', () => {
    it('cites each field’s statement of /req/edr/rc-collection-info, in the version the API declares', () => {
      const { found, cited } = checked(full, EDR_1_2);
      for (const title of Object.values(V12)) expect(cited(title), title).toContain(`EDR 1.2 /req/edr/rc-collection-info ${LETTERS['1.2'][title]}, test B.14`);
      expect(citedRules(found.find(line => line.title === V12.id)?.rule, '1.2')[0].url).toBe('https://docs.ogc.org/is/19-086r9/19-086r9.html#_1fdd19b3-2587-d511-f40e-f46bab33516b');
    });

    it('cites 1.1’s statements where they differ, and its schema for data_queries, which its text doesn’t name', () => {
      const { found, cited } = checked({ title: 'x' }, EDR_1_1);
      expect(cited(V11.dataQueries)).toEqual(['EDR 1.1 /req/collections/rc-md-success B, test B.10']);
      expect(cited(V11.crs)).toEqual(['EDR 1.1 /req/edr/rc-collection-info G, test B.14']);
      expect(cited(V11.outputFormats)).toEqual(['EDR 1.1 /req/edr/rc-collection-info J, test B.14']);
      expect(cited(V11.parameterNames)).toEqual(['EDR 1.1 /req/edr/rc-collection-info K, test B.14']);
      expect(found.flatMap(line => cited(line.title)).some(label => label.includes('EDR 1.2'))).toBe(false);
    });

    it('quotes the rule a missing id breaks as it is written', () => {
      expect(checked({ title: 'x' }).found.find(line => line.title === V11.id)?.says).toBe('Every Collection within a collections array SHALL have a unique (within the array) id parameter.');
    });

    // EDR's collections.yaml has the box as an array of boxes. Features' has too, but this collection is EDR's
    it('cites EDR’s schema alone for a flat bounding box of an EDR collection, naming EDR', () => {
      const { found, cited } = checked({ ...full, extent: { spatial: { bbox: [20, 55, 30, 65], crs: 'CRS84' } } });
      expect(cited('extent.spatial.bbox')).toEqual(['EDR 1.1 /req/collections/rc-md-success B, test B.10']);
      expect(found.find(line => line.title === 'extent.spatial.bbox')?.says).toContain('instead of the EDR standard array-of-bbox-arrays format');
    });

    it('cites nothing for what Maps isn’t asked for', () => {
      expect(checked({ id: 'one', links: [MAP_LINK] }).cited(V11.dataQueries)).toEqual([]);
    });
  });

  // Each collection is checked, and its checks cited, by the standard it's served under
  describe('by the standard it is served under', () => {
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
        const features = checked(feature, FEATURES);
        expect(titlesOf(features.found)).toEqual(['id', 'title', 'description', 'keywords', 'links', 'links[rel=items]', 'extent', 'extent.spatial', 'extent.temporal', 'crs']);
        expect(new Set(Object.values(severities(features.found)))).toEqual(new Set(['pass']));
        expect(namesEdr(features)).toBe(false);
      });

      it('cites what Features 1 says of a collection: collection.yaml’s id and links, its items link and its extent', () => {
        const { found, cited } = checked(feature, FEATURES);
        for (const title of ['id', 'links']) expect(cited(title), title).toEqual(['Features 1 /req/core/fc-md-success B']);
        expect(cited('links[rel=items]')).toEqual(['Features 1 /req/core/fc-md-items-links A']);
        expect(citedRules(found.find(line => line.title === 'links[rel=items]')?.rule, '1.1')[0].url).toBe('https://docs.ogc.org/is/17-069r4/17-069r4.html#req_core_fc-md-items-links');
        expect(cited('extent')).toEqual(['Features 1 /req/core/fc-md-extent A']);
        // It doesn't ask for a title, description, keywords or crs, so nothing is cited for them
        for (const title of ['title', 'description', 'keywords', 'crs']) expect(cited(title), title).toEqual([]);
      });

      it('holds what collection.yaml requires and the items link against it, and only notes what Features 1 doesn’t ask for', () => {
        const bare = checked({ itemType: 'feature' }, FEATURES);
        expect(severities(bare.found)).toEqual({
          id: 'error', title: 'info', description: 'info', keywords: 'info', links: 'error', 'links[rel=items]': 'error', extent: 'info', crs: 'info',
        });
        const says = Object.fromEntries(bare.found.map(line => [line.title, line.says]));
        expect(says.id).toBe('collection.yaml, the schema the collections response SHALL be based upon, requires an id.');
        expect(says.links).toBe('collection.yaml, the schema the collections response SHALL be based upon, requires links.');
        expect(says['links[rel=items]']).toContain('the links property of the collection SHALL include an item for each supported encoding with a link to the features resource (relation: items).');
        expect(Object.values(says).some(said => said.includes('SHOULD'))).toBe(false);
        expect(says.title).toBe("Not given; Features 1 doesn't ask for it.");
        // The notes cite nothing
        for (const title of ['title', 'description', 'keywords', 'extent', 'crs']) expect(bare.cited(title), title).toEqual([]);
        expect(namesEdr(bare)).toBe(false);
      });

      // Its spatial member "only needs to be provided … if features in the feature collection have spatial properties", and
      // its CRS defaults to CRS84
      it('takes an extent without a spatial part, or a box without its CRS, as given', () => {
        const timeOnly = checked({ ...feature, extent: { temporal: feature.extent.temporal } }, FEATURES).found;
        expect(severities(timeOnly)['extent.spatial']).toBe('info');
        expect(timeOnly.some(line => line.severity === 'error')).toBe(false);
        expect(severities(checked({ ...feature, extent: { spatial: { bbox: [[1, 2, 3, 4]] } } }, FEATURES).found)['extent.spatial']).toBe('pass');
      });

      it('cites Features 1’s schema alone for a flat bounding box, naming Features', () => {
        const flat = checked({ ...feature, extent: { spatial: { bbox: [20, 55, 30, 65] } } }, FEATURES);
        expect(severities(flat.found)['extent.spatial.bbox']).toBe('error');
        expect(flat.cited('extent.spatial.bbox')).toEqual(['Features 1 /req/core/fc-md-success B']);
        expect(flat.found.find(line => line.title === 'extent.spatial.bbox')?.says).toContain('instead of the OGC API Features Part 1 array-of-bbox-arrays format');
        expect(namesEdr(flat)).toBe(false);
      });
    });

    describe('on an API declaring EDR and Features', () => {
      it('checks a collection with an items link and no data_queries as Features’', () => {
        const features = checked(feature, EDR_AND_FEATURES);
        expect(features.cited('links[rel=items]')).toEqual(['Features 1 /req/core/fc-md-items-links A']);
        expect(namesEdr(features)).toBe(false);
        for (const title of EDR_ONLY) expect(titlesOf(features.found)).not.toContain(title);
      });

      it('checks one with data_queries as EDR’s, cited against 1.1', () => {
        const { found, version } = checked(full, EDR_AND_FEATURES);
        expect(version).toBe('1.1');
        expect(fieldTitles(found)).toEqual(Object.values(V11));
        expect(titlesOf(found)).not.toContain('links[rel=items]');
      });

      it('holds one with neither data_queries nor an items link to EDR, the fields it lacks as errors', () => {
        const { found } = checked({ id: 'one', links: [] }, EDR_AND_FEATURES);
        for (const title of [V11.dataQueries, V11.outputFormats, V11.parameterNames]) expect(severities(found)[title], title).toBe('error');
      });
    });

    describe('on an API declaring EDR and not Features', () => {
      // EDR has an items query of its own, as MeteoCore's fmi-obs lists among its data_queries
      it('checks a collection whose only query is items as EDR’s, with nothing not applicable', () => {
        const items = checked({ ...full, data_queries: { items: { link: { href: 'https://a.example/collections/one/items', rel: 'data', title: 'Its items query', variables: { query_type: 'items' } } } } }, EDR_1_2);
        expect(fieldTitles(items.found)).toEqual(Object.values(V12));
        for (const title of Object.values(V12)) expect(severities(items.found)[title], title).toBe('pass');
        expect(items.cited(V12.dataQueries)).toEqual(['EDR 1.2 /req/edr/rc-collection-info G, test B.14']);
        expect(items.found.flatMap(line => items.cited(line.title)).some(label => label.includes('Features 1'))).toBe(false);
      });

      it('holds a collection with an items link and no data_queries to EDR, its missing fields errors', () => {
        const { found } = checked({ ...feature, links: [ITEMS] }, EDR_1_2);
        for (const title of [V12.dataQueries, V12.outputFormats, V12.parameterNames]) expect(severities(found)[title], title).toBe('error');
        expect(titlesOf(found)).not.toContain('links[rel=items]');
      });

      it('holds one with neither data_queries nor an items link to EDR, in the version declared', () => {
        const { found, cited } = checked({ id: 'one', links: [] }, EDR_1_2);
        for (const title of [V12.dataQueries, V12.outputFormats, V12.parameterNames, V12.crs, V12.extent]) expect(severities(found)[title], title).toBe('error');
        expect(cited(V12.dataQueries)).toEqual(['EDR 1.2 /req/edr/rc-collection-info G, test B.14']);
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
        const records = checked({ ...catalog, type: 'Collection' }, RECORDS);
        expect(titlesOf(records.found)).toEqual(['id', 'type', 'title', 'description', 'keywords', 'links', 'links[rel=items]', 'extent', 'extent.spatial', 'extent.temporal', 'crs']);
        expect(severities(records.found)).toMatchObject({ id: 'pass', type: 'pass', title: 'pass', links: 'pass', 'links[rel=items]': 'pass', extent: 'pass', crs: 'info' });
        for (const title of ['id', 'type', 'links']) expect(records.cited(title), title).toEqual(['Records 1 /req/record-collection/mandatory-properties-collection A']);
        expect(records.cited('links[rel=items]')).toEqual(['Records 1 /req/record-collection/links-records A']);
        expect(records.cited('title')).toEqual(['Records 1 /rec/record-core/catalog-title A']);
        expect(records.cited('description')).toEqual(['Records 1 /rec/record-core/catalog-description A']);
        expect(records.cited('keywords')).toEqual(['Records 1 /rec/record-collection/keywords-themes A']);
        // Its extent is Features 1's, whose core a Records API implements
        expect(records.cited('extent')).toEqual(['Features 1 /req/core/fc-md-extent A']);
        expect(namesEdr(records)).toBe(false);
      });

      it('holds a missing or wrong type, id, links and items link against it, and warns of what it recommends', () => {
        const untyped = checked(catalog, RECORDS).found.find(line => line.title === 'type');
        expect(untyped).toMatchObject({ severity: 'error', says: 'A catalog SHALL include all the mandatory properties listed in Table 11, a type with the fixed value of “Collection” among them.' });
        expect(checked({ ...catalog, type: 'FeatureCollection' }, RECORDS).found.find(line => line.title === 'type'))
          .toMatchObject({ severity: 'error', says: 'Its type is "FeatureCollection", where Table 11 has the fixed value of “Collection”.' });
        const bare = checked({ itemType: 'record' }, RECORDS).found;
        expect(severities(bare)).toMatchObject({ id: 'error', type: 'error', title: 'warning', description: 'warning', keywords: 'warning', links: 'error', 'links[rel=items]': 'error', extent: 'info' });
        const says = Object.fromEntries(bare.map(line => [line.title, line.says]));
        expect(says.id).toBe('A catalog SHALL include all the mandatory properties listed in Table 11, an id among them.');
        expect(says.title).toBe('A catalog SHOULD include the title property.');
        expect(says['links[rel=items]']).toContain('A link (relation: items) SHALL be included in the links section of the catalog');
      });

      it('cites the catalog schema for a flat bounding box', () => {
        const flat = checked({ ...catalog, extent: { spatial: { bbox: [-180, -90, 180, 90] } } }, RECORDS);
        expect(flat.cited('extent.spatial.bbox')).toEqual(['Records 1 /req/records-api/catalogs-response B']);
        expect(flat.found.find(line => line.title === 'extent.spatial.bbox')?.says).toContain('instead of the OGC API Records Part 1 array-of-bbox-arrays format');
      });
    });

    describe('a Maps collection', () => {
      // MeteoCore's root API, as it declares Features 1, Maps 1 and Tiles, not EDR, and three of its collections: a map
      // with map tilesets, map tilesets alone, and items with a map
      const MAPS = root.conformsTo;
      const [chmi, opera, cap] = root.collections;
      const TILESETS = { href: 'https://a.example/collections/one/map/tiles', rel: 'http://www.opengis.net/def/rel/ogc/1.0/tilesets-map', title: 'Map tilesets' };

      describe('on an API declaring Maps and not EDR', () => {
        it('is checked against Maps 1 alone, with nothing of EDR’s', () => {
          const maps = checked(chmi, MAPS);
          expect(titlesOf(maps.found)).toEqual(['id', 'title', 'description', 'keywords', 'links', 'links[rel=map]', 'links[rel=tilesets-map]', 'extent', 'extent.spatial', 'extent.temporal', 'crs']);
          expect(new Set(Object.values(severities(maps.found)))).toEqual(new Set(['pass']));
          expect(namesEdr(maps)).toBe(false);
          expect(maps.found.some(line => line.says.startsWith('Not applicable'))).toBe(false);
        });

        it('cites what Maps 1 says of a collection: its map link and crs, and its map tilesets link, at the links', () => {
          const { found, cited } = checked(chmi, MAPS);
          expect(citedRules(found.find(line => line.title === 'links[rel=map]')?.rule, '1.1')[0].url).toBe('https://docs.ogc.org/is/20-058/20-058.html#_480325b6-1236-7239-a3f4-b116c55b28bd');
          expect(cited('links[rel=map]')).toEqual(['Maps 1 /req/collection-map/desc-links A']);
          expect(cited('links[rel=tilesets-map]')).toEqual(['Maps 1 /req/tilesets/desc-links A']);
          expect(cited('crs')).toEqual(['Maps 1 /req/collection-map/desc-crs A']);
          // It asks nothing else of a collection, so nothing else is cited
          for (const title of ['id', 'title', 'description', 'keywords', 'links', 'extent']) expect(cited(title), title).toEqual([]);
          expect(found.find(line => line.title === 'links[rel=map]')?.path).toBe('/links');
        });

        it('only notes what Maps 1 doesn’t ask for, and warns of nothing', () => {
          const maps = checked({ links: [MAP_LINK] }, MAPS);
          expect(severities(maps.found)).toEqual({
            id: 'info', title: 'info', description: 'info', keywords: 'info', links: 'pass', 'links[rel=map]': 'pass', 'links[rel=tilesets-map]': 'info', extent: 'info', crs: 'info',
          });
          const says = Object.fromEntries(maps.found.map(line => [line.title, line.says]));
          expect(says.id).toBe("Not given; Maps 1 doesn't ask for it.");
          expect(says.crs).toBe('Not given, so only CRS84 is supported.');
          for (const title of ['id', 'title', 'description', 'keywords', 'links[rel=tilesets-map]', 'extent', 'crs']) expect(maps.cited(title), title).toEqual([]);
          expect(namesEdr(maps)).toBe(false);
        });

        // As opera-precipitation: the map link is for a collection "available as a map"
        it('doesn’t hold the map link against one offered as map tilesets alone', () => {
          const tilesetsOnly = checked(opera, MAPS);
          expect(severities(tilesetsOnly.found)).toMatchObject({ 'links[rel=map]': 'info', 'links[rel=tilesets-map]': 'pass', crs: 'pass' });
          expect(tilesetsOnly.cited('links[rel=map]')).toEqual([]);
          expect(tilesetsOnly.found.some(line => line.severity === 'error')).toBe(false);
        });

        it('holds a crs that isn’t URIs or safe CURIEs, and a map link with a bare relation, against it', () => {
          const crs = checked({ ...chmi, crs: ['http://www.opengis.net/def/crs/OGC/1.3/CRS84', '[EPSG:3067]', 'CRS84', 3857] }, MAPS);
          expect(crs.found.find(line => line.title === 'crs')).toMatchObject({ severity: 'error', says: 'Not a URI or safe CURIE: CRS84, 3857.' });
          expect(crs.cited('crs')).toEqual(['Maps 1 /req/collection-map/desc-crs A']);
          expect(severities(checked({ ...chmi, crs: 'CRS84' }, MAPS).found).crs).toBe('error');
          const bare = checked({ ...chmi, links: [{ ...MAP_LINK, rel: 'map' }, TILESETS] }, MAPS);
          expect(bare.found.find(line => line.title === 'links[rel=map]')).toMatchObject({
            severity: 'error', says: 'Its relation is “map”, where the rule names https://www.opengis.net/def/rel/ogc/1.0/map or [ogc-rel:map].',
          });
          expect(bare.cited('links[rel=map]')).toEqual(['Maps 1 /req/collection-map/desc-links A']);
          // The safe CURIE is named as Maps 1 names it
          expect(severities(checked({ ...chmi, links: [{ ...MAP_LINK, rel: '[ogc-rel:map]' }] }, MAPS).found)['links[rel=map]']).toBe('pass');
        });

        it('cites only the classes the API declares', () => {
          const MAPS_CORE = [...FEATURES, `${OGC}/ogcapi-maps-1/1.0/conf/core`];
          const core = checked({ ...chmi, crs: ['CRS84'], links: [{ ...MAP_LINK, rel: 'map' }, TILESETS] }, MAPS_CORE);
          expect(new Set(Object.values(severities(core.found)))).toEqual(new Set(['pass']));
          expect(core.found.every(line => line.rule === undefined)).toBe(true);
          // Collection Map without Map Tilesets, and the other way round
          const collectionMap = checked(chmi, [...MAPS_CORE, 'https://www.opengis.net/spec/ogcapi-maps-1/1.0/conf/collection-map']);
          expect(collectionMap.cited('links[rel=map]')).toEqual(['Maps 1 /req/collection-map/desc-links A']);
          expect(collectionMap.cited('crs')).toEqual(['Maps 1 /req/collection-map/desc-crs A']);
          expect(collectionMap.cited('links[rel=tilesets-map]')).toEqual([]);
          const tilesets = checked(chmi, [...MAPS_CORE, `${OGC}/ogcapi-maps-1/1.0/conf/tilesets`]);
          expect(tilesets.cited('links[rel=tilesets-map]')).toEqual(['Maps 1 /req/tilesets/desc-links A']);
          for (const title of ['links[rel=map]', 'crs']) expect(tilesets.cited(title), title).toEqual([]);
        });

        it('has no rule to hold a flat bounding box to', () => {
          expect(titlesOf(checked({ ...chmi, extent: { spatial: { bbox: [1, 2, 3, 4] } } }, MAPS).found)).not.toContain('extent.spatial.bbox');
        });
      });

      describe('on an API declaring EDR and Maps', () => {
        // DestinE Polytope's operational_map_server: a map link and no data_queries, on an API declaring EDR 1.2 and
        // Maps core, no class of which speaks of a collection
        it('is checked against Maps 1, with nothing of EDR’s', () => {
          const maps = checked(polytope.collections[0], polytope.conformsTo);
          expect(titlesOf(maps.found)).toEqual(['id', 'title', 'description', 'keywords', 'links', 'links[rel=map]', 'links[rel=tilesets-map]', 'extent', 'extent.spatial', 'extent.temporal', 'crs']);
          expect(severities(maps.found)).toMatchObject({ 'links[rel=map]': 'pass', 'links[rel=tilesets-map]': 'info', crs: 'info' });
          expect(namesEdr(maps)).toBe(false);
          expect(maps.found.every(line => line.rule === undefined)).toBe(true);
          // Where the API declares the Collection Map class, its rules are cited
          const declared = checked(chmi, [...EDR_1_2, ...MAPS]);
          expect(declared.cited('links[rel=map]')).toEqual(['Maps 1 /req/collection-map/desc-links A']);
          expect(namesEdr(declared)).toBe(false);
        });

        it('checks one with data_queries as EDR’s, as on an API declaring EDR alone, its missing fields errors', () => {
          const withMap = { ...full, links: [...full.links, MAP_LINK] };
          const edrOnly = checked(withMap, EDR_1_2).found;
          expect(fieldTitles(edrOnly)).toEqual(Object.values(V12));
          for (const title of Object.values(V12)) expect(severities(edrOnly)[title], title).toBe('pass');
          expect(checked(withMap, [...EDR_1_2, ...MAPS]).found).toEqual(edrOnly);
          const lacking = checked({ ...withMap, output_formats: undefined, parameter_names: undefined }, [...EDR_1_2, ...MAPS]);
          for (const title of [V12.outputFormats, V12.parameterNames]) expect(severities(lacking.found)[title], title).toBe('error');
          expect(lacking.found.some(line => line.says.startsWith('Not applicable'))).toBe(false);
          expect(lacking.found.flatMap(line => lacking.cited(line.title)).some(label => label.includes('Maps 1'))).toBe(false);
        });
      });

      describe('on an API declaring EDR and not Maps', () => {
        it('is EDR’s, the fields it lacks errors: its map links don’t excuse them', () => {
          const { found, cited } = checked({ id: 'one', links: [MAP_LINK] }, EDR_1_2);
          expect(fieldTitles(found)).toEqual(Object.values(V12));
          for (const title of [V12.dataQueries, V12.outputFormats, V12.parameterNames]) expect(severities(found)[title], title).toBe('error');
          expect(cited(V12.dataQueries)).toEqual(['EDR 1.2 /req/edr/rc-collection-info G, test B.14']);
          expect(found.find(line => line.title === V12.dataQueries)?.says).toBe('Every collection within a collections array SHALL have a data_queries parameter.');
          expect(found.some(line => line.says.startsWith('Not applicable'))).toBe(false);
        });
      });

      describe('where the API’s conformance isn’t known', () => {
        it('is checked as before: as EDR’s, less what Maps isn’t asked for', () => {
          const { found } = checked({ id: 'one', links: [MAP_LINK] });
          expect(fieldTitles(found)).toEqual(Object.values(V11));
          for (const title of [V11.dataQueries, V11.outputFormats, V11.parameterNames]) expect(severities(found)[title], title).toBe('info');
        });
      });

      // As cap-meteoalarm-wis2 of MeteoCore's root API: items and a map
      it('with items, on an API declaring Features, is Features’', () => {
        const items = checked(cap, MAPS);
        expect(items.standard).toBe('features');
        expect(severities(items.found)['links[rel=items]']).toBe('pass');
        expect(titlesOf(items.found).some(title => /map\]$/.test(title))).toBe(false);
        expect(namesEdr(items)).toBe(false);
      });

      it('on an API declaring no Maps, is none of these', () => {
        const none = checked({ ...chmi, links: [TILESETS] }, [...COMMON, `${OGC}/ogcapi-tiles-1/1.0/conf/core`]);
        expect(none.standard).toBe('other');
        expect(none.found.every(line => line.rule === undefined)).toBe(true);
      });
    });

    describe('a collection of none of these', () => {
      it('passes what it gives, notes what it doesn’t, and cites nothing', () => {
        const none = checked({ ...feature, links: [{ href: 'https://a.example/collections/one/coverage', rel: 'http://www.opengis.net/def/rel/ogc/1.0/coverage' }], itemType: undefined }, COMMON);
        expect(none.standard).toBe('other');
        expect(titlesOf(none.found)).toEqual(['id', 'title', 'description', 'keywords', 'links', 'extent', 'extent.spatial', 'extent.temporal', 'crs']);
        expect(new Set(Object.values(severities(none.found)))).toEqual(new Set(['pass']));
        expect(none.found.every(line => line.rule === undefined)).toBe(true);
        const bare = checked({}, COMMON).found;
        expect(new Set(Object.values(severities(bare)))).toEqual(new Set(['info']));
        expect(bare.every(line => line.rule === undefined)).toBe(true);
        // A flat box has no rule to hold it to
        expect(titlesOf(checked({ id: 'one', extent: { spatial: { bbox: [1, 2, 3, 4] } } }, COMMON).found)).not.toContain('extent.spatial.bbox');
      });
    });
  });
});

describe('collectionFieldFindings', () => {
  const findings = (collection: object, conformsTo: string[]) =>
    collectionFieldFindings(collection as Collection, conformsTo, conformsTo === EDR_1_2 ? '1.2' : '1.1');

  // The same checks, so the Checks tab says of a collection's own document what the Request pane says of its entry
  const CASES: [string, object, string[]][] = [
    ['Vedur’s EDR 1.1 collection, without keywords', vedur, EDR_1_1],
    ['it under EDR 1.2', vedur, EDR_1_2],
    ['an EDR collection with a flat bbox and no temporal extent', { ...vedur, extent: { spatial: { bbox: [1, 2, 3, 4], crs: 'CRS84' } } }, EDR_1_1],
    ['Polytope’s map collection', polytope.collections[0], polytope.conformsTo],
    ['a Features collection', { id: 'obs', title: 'Obs', links: [ITEMS], itemType: 'feature', extent: { spatial: { bbox: [[1, 2, 3, 4]] } } }, FEATURES],
  ];
  for (const [name, collection, conformsTo] of CASES) {
    it(`finds what the field checks find, one finding each: ${name}`, () => {
      const { found } = fieldsFound(collection as Collection, conformsTo, conformsTo === EDR_1_2 ? '1.2' : '1.1');
      expect(found.length).toBeGreaterThan(0);
      expect(findings(collection, conformsTo)).toEqual(found.map(({ title, says, severity, check, rule, path, brief }) => ({
        ...(brief ? { title: brief } : {}), message: says, field: title, source: 'fields', severity, check, ...(rule ? { rule } : {}), ...(path ? { path } : {}),
      })));
    });
  }

  it('says what it found of each field, named as the JSON spells it, at the field, under its rule', () => {
    const found = findings(vedur, EDR_1_1);
    const of = (field: string) => found.find(finding => finding.field === field);
    expect(of('id')).toEqual({ message: 'Given.', field: 'id', severity: 'pass', source: 'fields', check: 'fields.id', path: '/id', rule: EDR.collectionId });
    // What's wrong, titled as an entry's cause is
    expect(of('keywords')).toMatchObject({ title: 'No keywords', message: 'Every Collection within a collections array SHOULD have a keywords parameter.', severity: 'warning', rule: EDR.collectionKeywords });
    expect(of('keywords')).not.toHaveProperty('path');
    // A part of the extent, at the extent
    expect(of('extent.temporal')).toMatchObject({ severity: 'pass', path: '/extent' });
    // Cited as the version the API declares has it
    expect(findings(vedur, EDR_1_2).find(finding => finding.field === 'crs')).toMatchObject({ severity: 'pass', path: '/crs', rule: EDR.collectionCrs });
  });

  it('cites nothing for a note on what isn’t asked', () => {
    const found = findings({ ...vedur, extent: { spatial: vedur.extent.spatial } }, EDR_1_1);
    const temporal = found.find(finding => finding.field === 'extent.temporal');
    expect(temporal).toMatchObject({ title: 'No extent.temporal', message: expect.stringContaining('No temporal extent information available'), severity: 'info' });
    expect(temporal).not.toHaveProperty('rule');
  });

  it('cites nothing for a link a declared class asks for where it isn’t given, and places it at the links', () => {
    const maps = ['core', 'collection-map', 'tilesets'].map(name => `${OGC}/ogcapi-maps-1/1.0/conf/${name}`);
    const found = findings(polytope.collections[0], maps);
    expect(found.find(finding => finding.field === 'links[rel=tilesets-map]')).toEqual({
      title: 'No tilesets-map link', message: 'Not given.', field: 'links[rel=tilesets-map]', severity: 'info', source: 'fields', check: 'fields.map-tilesets', path: '/links',
    });
    expect(found.find(finding => finding.field === 'links[rel=map]')).toMatchObject({ severity: 'pass', path: '/links' });
  });

  it('says it doesn’t check the fields of a collection served under none of the standards it checks', () => {
    const coverage = { id: 'c', links: [{ href: 'https://a.example/collections/c/coverage', rel: 'http://www.opengis.net/def/rel/ogc/1.0/coverage' }] };
    const found = findings(coverage, FEATURES);
    expect(found[0]).toEqual({ title: 'Served under none of the standards checked', message: NOT_CHECKED, severity: 'info', source: 'fields', check: 'fields.standard' });
    expect(found.slice(1).every(finding => finding.severity === 'pass' || finding.severity === 'info')).toBe(true);
  });
});

describe('countedFieldFindings: a collection’s own document, as its causes count its fields', () => {
  // A schema's finding in the document, as validateCollection gives one: at its root, or within it
  const schema = (path: string, keyword: string, extra: Partial<ValidationError> = {}): ValidationError => ({
    message: `${path === 'root' ? '' : path}: ${keyword}`, keyword, check: `schema.${keyword}` as ValidationError['check'], path, section: 'Collection', schema: 'EDR 1.2', ...extra,
  });
  const missing = (member: string) => schema('root', 'required', { member, params: { missingProperty: member } });
  const bare = { id: 'one', title: 't', description: 'd', keywords: [], output_formats: 'CoverageJSON', extent: { spatial: { bbox: [1, 2, 3, 4], crs: 'CRS84' } } } as unknown as Collection;
  const faults = (found: readonly ValidationError[]) => found.filter(finding => finding.severity !== 'pass').map(finding => finding.field);

  it('counts each field’s fault where no schema finding reports it, and lists every field still', () => {
    const all = collectionFieldFindings(bare, EDR_1_2, '1.2');
    expect(faults(all)).toEqual(['links', 'extent.spatial.bbox', 'extent.temporal', 'data_queries', 'crs', 'output_formats', 'parameter_names']);
    expect(countedFieldFindings(bare, EDR_1_2, '1.2', [])).toEqual(all);
  });

  it('leaves out what a schema finding reports: a member missing at the document’s root, or wrong at it or within it', () => {
    const reported = [
      missing('links'), missing('data_queries'), missing('crs'), missing('parameter_names'),
      schema('/output_formats', 'type', { member: 'string' }), schema('/extent/spatial/bbox/0', 'type', { member: 'number' }),
    ];
    const counted = countedFieldFindings(bare, EDR_1_2, '1.2', reported);
    expect(faults(counted)).toEqual(['extent.temporal']);
    // Every pass is kept, and the fields not reported
    expect(counted.filter(finding => finding.severity === 'pass')).toEqual(collectionFieldFindings(bare, EDR_1_2, '1.2').filter(finding => finding.severity === 'pass'));
    // A note reports nothing, nor a finding elsewhere
    expect(faults(countedFieldFindings(bare, EDR_1_2, '1.2', reported.map(finding => ({ ...finding, severity: 'info' }))))).toHaveLength(7);
    expect(faults(countedFieldFindings(bare, EDR_1_2, '1.2', [schema('/links/0/href', 'type')]))).toHaveLength(7);
  });

  it('reads the root as the document’s, as validateCollection names it', () => {
    const line = fieldsFound(bare, EDR_1_2, '1.2').found.find(found => found.check === 'fields.crs')!;
    expect(reportedBy(line, [missing('crs')])).toHaveLength(1);
    expect(reportedBy(line, [{ ...missing('crs'), path: '' }])).toHaveLength(1);
    expect(reportedBy(line, [missing('links')])).toEqual([]);
  });
});

describe('entryFieldFindings: the field checks of every entry, as the load runs them', () => {
  // A schema's finding in an entry of the list
  const schema = (path: string, keyword: string, extra: Partial<ValidationError> = {}): ValidationError => ({
    message: `${path}: ${keyword}`, keyword, check: `schema.${keyword}` as ValidationError['check'], path, section: 'Collections', schema: 'EDR 1.2', ...extra,
  });
  const missing = (index: number, member: string, parent = '') => schema(`/collections/${index}${parent}`, 'required', { member, params: { missingProperty: member } });
  const checksOf = (found: readonly ValidationError[]) => found.map(finding => `${finding.check} ${finding.path}`);
  // Every field given, its temporal extent too
  const given = { ...full, extent: { ...full.extent, temporal: { interval: [['2020-01-01T00:00:00Z', '2021-01-01T00:00:00Z']] } } };

  it('finds a fault where its entry has it, in the list, rated and cited as its check has it', () => {
    const found = entryFieldFindings([given, { ...given, id: 'two', description: undefined }], EDR_1_2, null);
    expect(found).toEqual([{
      title: 'No description', message: 'Every Collection within a collections array SHOULD have a description parameter.', severity: 'warning',
      check: 'fields.description', section: 'Collections', path: '/collections/1', collectionId: 'two', rule: EDR.collectionDescription,
    }]);
    // Nothing of what's given, or asked of nothing
    expect(entryFieldFindings([given], EDR_1_2, null)).toEqual([]);
  });

  it('makes one cause of a field missing in many collections, in their entries', () => {
    const list = ['a', 'b', 'c'].map(id => ({ ...given, id, keywords: undefined }));
    const causes = causesOf(entryFieldFindings(list, EDR_1_2, null));
    expect(causes).toHaveLength(1);
    expect(causes[0]).toMatchObject({ document: 'collectionEntry', where: '', check: 'fields.keywords', severity: 'warning', placeCount: 3 });
    expect([...causes[0].collections.keys()]).toEqual(['a', 'b', 'c']);
  });

  it('adds no second cause for what a schema found: a member missing, or wrong at it or within it', () => {
    const bare = { id: 'one', title: 't', description: 'd', keywords: [], output_formats: 'CoverageJSON', extent: { ...given.extent, spatial: { bbox: [1, 2, 3, 4], crs: 'CRS84' } } };
    const alone = entryFieldFindings([bare], EDR_1_2, null);
    expect(checksOf(alone)).toEqual([
      'fields.links /collections/0', 'fields.extent-bbox /collections/0/extent/spatial/bbox', 'fields.data_queries /collections/0',
      'fields.crs /collections/0', 'fields.output_formats /collections/0/output_formats', 'fields.parameter_names /collections/0',
    ]);
    const reported = [
      missing(0, 'links'), missing(0, 'data_queries'), missing(0, 'crs'), missing(0, 'parameter_names'),
      schema('/collections/0/output_formats', 'type', { member: 'string' }),
      schema('/collections/0/extent/spatial/bbox/0', 'type', { member: 'number' }),
    ];
    expect(entryFieldFindings([bare], EDR_1_2, reported)).toEqual([]);
    // Another entry's, or a note, reports nothing of this one
    expect(entryFieldFindings([bare], EDR_1_2, reported.map(finding => ({ ...finding, path: finding.path!.replace('/0', '/1') })))).toEqual(alone);
    expect(entryFieldFindings([bare], EDR_1_2, reported.map(finding => ({ ...finding, severity: 'info' })))).toEqual(alone);
  });

  it('keeps a link asked for that isn’t given, whatever’s wrong with the other links', () => {
    const line = (collection: object) => fieldsFound(collection as Collection, FEATURES, '1.1').found.find(found => found.check === 'fields.items')!;
    const noItems = line({ id: 'f', links: [{ href: 'x', rel: 'self' }], itemType: 'feature' });
    // Not where it's a Features collection by its itemType: no items link
    expect(noItems).toMatchObject({ severity: 'error', at: '/links', given: false, brief: 'No items link' });
    expect(reportedBy(noItems, [schema('/collections/0/links/0/href', 'type')])).toEqual([]);
    expect(reportedBy(noItems, [missing(0, 'links')])).toHaveLength(1);
    // A note says nothing's wrong, so reports nothing, as the Request pane rates a field by what reports it
    expect(reportedBy(noItems, [{ ...missing(0, 'links'), severity: 'info' }])).toEqual([]);
    expect(reportedBy(noItems, [{ ...missing(0, 'links'), severity: 'warning' }])).toHaveLength(1);
  });

  it('holds a Features collection to Features’ fields, not EDR’s, on an API declaring both', () => {
    const feature = { id: 'obs', links: [ITEMS], itemType: 'feature', extent: { spatial: { bbox: [[1, 2, 3, 4]] } } };
    const found = entryFieldFindings([feature], EDR_AND_FEATURES, null);
    expect(found.some(finding => /data_queries|output_formats|parameter_names/.test(finding.check))).toBe(false);
    // What Features 1 doesn't ask for is a note, citing nothing
    expect(found.filter(finding => finding.severity !== 'info')).toEqual([]);
    expect(found.find(finding => finding.check === 'fields.keywords')).toEqual(expect.objectContaining({ title: 'No keywords', severity: 'info' }));
    expect(found.some(finding => finding.rule !== undefined)).toBe(false);
    // Its items link where it has none, under Features' rule
    const noItems = entryFieldFindings([{ ...feature, links: [] }], EDR_AND_FEATURES, null).find(finding => finding.check === 'fields.items');
    expect(noItems).toMatchObject({ title: 'No items link', severity: 'error', path: '/collections/0/links', rule: FEATURES1.collectionItemsLinks });
  });

  it('says only that it doesn’t check the fields of a collection served under none of the standards checked', () => {
    const coverage = { id: 'c', links: [{ href: 'x', rel: 'http://www.opengis.net/def/rel/ogc/1.0/coverage' }] };
    expect(entryFieldFindings([coverage], FEATURES, null)).toEqual([{
      title: 'Served under none of the standards checked', message: NOT_CHECKED, severity: 'info', check: 'fields.standard', section: 'Collections', path: '/collections/0', collectionId: 'c',
    }]);
  });

  it('skips what isn’t a collection', () => {
    expect(entryFieldFindings([null, 'x', [], { ...given, keywords: undefined }], EDR_1_2, null).map(finding => finding.path)).toEqual(['/collections/3']);
  });

  // The fixtures' own: recorded lists that give the very schema findings harvested
  it('on the real APIs: FMI’s 20 collections without a description or keywords, a cause each; GeoMet held to no EDR field', () => {
    const fmi = causesOf(harvestedFindings('fmi')).filter(cause => cause.check?.startsWith('fields.'));
    expect(fmi.map(cause => [cause.check, cause.severity, cause.collections.size])).toEqual([['fields.description', 'warning', 20], ['fields.keywords', 'warning', 20]]);
    const geomet = causesOf(harvestedFindings('geomet')).filter(cause => cause.check?.startsWith('fields.'));
    expect(geomet.map(cause => [cause.check, cause.severity, cause.collections.size])).toEqual([['fields.extent-temporal', 'info', 7], ['fields.standard', 'info', 60]]);
    expect(recordedCollections('geomet').collections).toHaveLength(104);
    // Polytope's 9 collections without output_formats are the schema's cause, and only its
    const polytope = causesOf(harvestedFindings('polytope'));
    expect(polytope.filter(cause => cause.member === 'output_formats' || cause.check === 'fields.output_formats').map(cause => [cause.check, cause.collections.size])).toEqual([['schema.required', 9]]);
  });
});
