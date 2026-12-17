import { describe, expect, it } from 'vitest';
import { collectionStandard } from './collectionStandard';
import type { Collection } from '../types/api';
import root from './__fixtures__/meteocore-root-collections.json';
import polytope from './__fixtures__/polytope-edr-maps.json';

// What APIs declare, as the servers do: http and https, several standards at once
const COMMON = ['http://www.opengis.net/spec/ogcapi-common-1/1.0/conf/core', 'http://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections'];
const FEATURES = [...COMMON, 'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core', 'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/geojson'];
// MeteoCore's /edr: EDR 1.2 and 1.1, not Features
const EDR = [...COMMON, 'https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core', 'http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core'];
// pygeoapi's
const EDR_AND_FEATURES = [...FEATURES, 'http://www.opengis.net/spec/ogcapi-edr-1/1.0/conf/core'];
const RECORDS = [...COMMON, 'http://www.opengis.net/spec/ogcapi-records-1/1.0/conf/core', 'http://www.opengis.net/spec/ogcapi-records-1/1.0/conf/json'];
// MeteoCore's root API, as it declares Features, Maps and Tiles, not EDR
const MAPS_AND_FEATURES = root.conformsTo;
const [CHMI, OPERA, CAP] = root.collections;
const STAC = ['https://api.stacspec.org/v1.0.0/core', 'https://api.stacspec.org/v1.0.0/collections', 'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core'];

const ITEMS = { href: 'https://a.example/collections/one/items', rel: 'items', type: 'application/geo+json' };
const MAP = { href: 'https://a.example/collections/one/map', rel: 'http://www.opengis.net/def/rel/ogc/1.0/map', type: 'image/png' };
const TILESETS = { href: 'https://a.example/collections/one/map/tiles', rel: 'http://www.opengis.net/def/rel/ogc/1.0/tilesets-map' };
const COVERAGE = { href: 'https://a.example/collections/one/coverage', rel: 'http://www.opengis.net/def/rel/ogc/1.0/coverage' };
const query = (type: string) => ({ link: { href: `https://a.example/collections/one/${type}`, rel: 'data', variables: { query_type: type } } });
const QUERIES = { position: query('position') };
// EDR's own items query, as MeteoCore's fmi-obs lists it
const ITEMS_QUERY = { items: query('items') };

const of = (collection: object) => ({ id: 'one', links: [], ...collection }) as unknown as Collection;

describe('collectionStandard', () => {
  describe('on an API declaring EDR and not Features or Records', () => {
    it('takes every collection as EDR’s, its items query included', () => {
      expect(collectionStandard(of({ data_queries: QUERIES }), EDR)).toBe('edr');
      expect(collectionStandard(of({ data_queries: ITEMS_QUERY }), EDR)).toBe('edr');
      expect(collectionStandard(of({ data_queries: { ...QUERIES, ...ITEMS_QUERY } }), EDR)).toBe('edr');
    });

    it('holds one with an items link, or with neither queries nor items, to EDR', () => {
      expect(collectionStandard(of({ links: [ITEMS] }), EDR)).toBe('edr');
      expect(collectionStandard(of({ links: [ITEMS], itemType: 'feature' }), EDR)).toBe('edr');
      expect(collectionStandard(of({}), EDR)).toBe('edr');
      expect(collectionStandard(of({ links: [MAP] }), EDR)).toBe('edr');
    });

    it('holds a collection with map links and no data_queries to EDR, as the API declares no Maps', () => {
      expect(collectionStandard(CHMI as unknown as Collection, EDR)).toBe('edr');
      expect(collectionStandard(OPERA as unknown as Collection, EDR)).toBe('edr');
    });
  });

  describe('on an API declaring EDR and Maps', () => {
    it('takes one with a map or map tilesets and no data_queries as Maps’', () => {
      // DestinE Polytope's: EDR 1.2 and Maps core, and its map collection
      expect(collectionStandard(polytope.collections[0] as unknown as Collection, polytope.conformsTo)).toBe('maps');
      expect(collectionStandard(of({ links: [MAP] }), polytope.conformsTo)).toBe('maps');
      expect(collectionStandard(of({ links: [TILESETS], data_queries: {} }), polytope.conformsTo)).toBe('maps');
      expect(collectionStandard(CHMI as unknown as Collection, [...EDR, ...MAPS_AND_FEATURES])).toBe('maps');
      expect(collectionStandard(OPERA as unknown as Collection, [...EDR, ...MAPS_AND_FEATURES])).toBe('maps');
    });

    it('takes one with data_queries as EDR’s, map links or not', () => {
      expect(collectionStandard(of({ links: [MAP], data_queries: QUERIES }), polytope.conformsTo)).toBe('edr');
      expect(collectionStandard(of({ links: [MAP, TILESETS], data_queries: ITEMS_QUERY }), [...EDR, ...MAPS_AND_FEATURES])).toBe('edr');
      expect(collectionStandard(of({}), polytope.conformsTo)).toBe('edr');
    });

    it('takes one with items and a map as Features’, where Features is declared too', () => {
      expect(collectionStandard(CAP as unknown as Collection, [...EDR, ...MAPS_AND_FEATURES])).toBe('features');
    });
  });

  describe('on an API declaring Features or Records and not EDR', () => {
    it('takes one with an items link, or itemType "feature", as Features’', () => {
      expect(collectionStandard(of({ links: [ITEMS] }), FEATURES)).toBe('features');
      expect(collectionStandard(of({ itemType: 'feature' }), FEATURES)).toBe('features');
      // MeteoCore's root API: its map link doesn't make it Maps'
      expect(collectionStandard(of({ links: [MAP, ITEMS], itemType: 'feature' }), MAPS_AND_FEATURES)).toBe('features');
      // A STAC API declares Features' core
      expect(collectionStandard(of({ links: [ITEMS], type: 'Collection' }), STAC)).toBe('features');
      // Its data_queries are no EDR's where the API doesn't declare EDR
      expect(collectionStandard(of({ links: [ITEMS], data_queries: QUERIES }), FEATURES)).toBe('features');
    });

    it('takes one with itemType "record" as a Records catalog, and any with items on an API declaring Records alone', () => {
      expect(collectionStandard(of({ links: [ITEMS], itemType: 'record' }), RECORDS)).toBe('records');
      expect(collectionStandard(of({ itemType: 'record' }), [...RECORDS, ...FEATURES])).toBe('records');
      expect(collectionStandard(of({ links: [ITEMS] }), RECORDS)).toBe('records');
      // Only itemType "record" makes a catalog where Features is declared too, and only where Records is
      expect(collectionStandard(of({ links: [ITEMS] }), [...RECORDS, ...FEATURES])).toBe('features');
      expect(collectionStandard(of({ links: [ITEMS], itemType: 'record' }), FEATURES)).toBe('features');
    });

    it('takes one with a map or map tilesets and no items as Maps’, and one with data_queries alone as EDR’s', () => {
      expect(collectionStandard(of({ links: [MAP] }), MAPS_AND_FEATURES)).toBe('maps');
      expect(collectionStandard(of({ links: [TILESETS] }), MAPS_AND_FEATURES)).toBe('maps');
      // MeteoCore's root API's own: a map and map tilesets, map tilesets alone, and items and a map
      expect(collectionStandard(CHMI as unknown as Collection, MAPS_AND_FEATURES)).toBe('maps');
      expect(collectionStandard(OPERA as unknown as Collection, MAPS_AND_FEATURES)).toBe('maps');
      expect(collectionStandard(CAP as unknown as Collection, MAPS_AND_FEATURES)).toBe('features');
      expect(collectionStandard(of({ data_queries: QUERIES }), FEATURES)).toBe('edr');
      // Its data_queries are no EDR's where the API doesn't declare EDR, as with Features
      expect(collectionStandard(of({ links: [MAP], data_queries: QUERIES }), MAPS_AND_FEATURES)).toBe('maps');
      expect(collectionStandard(of({ links: [MAP], data_queries: QUERIES }), FEATURES)).toBe('edr');
    });

    it('takes one with map links as none of these where the API declares no Maps', () => {
      expect(collectionStandard(of({ links: [MAP] }), FEATURES)).toBe('other');
      // A Tiles API's map tilesets
      expect(collectionStandard(of({ links: [TILESETS] }), [...FEATURES, 'http://www.opengis.net/spec/ogcapi-tiles-1/1.0/conf/core'])).toBe('other');
    });

    it('takes anything else as none of these: a coverage, or one without links', () => {
      expect(collectionStandard(of({ links: [COVERAGE] }), FEATURES)).toBe('other');
      expect(collectionStandard({ id: 'one' } as unknown as Collection, FEATURES)).toBe('other');
    });
  });

  describe('on an API declaring EDR and Features', () => {
    it('takes one with data_queries as EDR’s, whatever its queries are and whatever links it has', () => {
      expect(collectionStandard(of({ data_queries: QUERIES }), EDR_AND_FEATURES)).toBe('edr');
      expect(collectionStandard(of({ data_queries: ITEMS_QUERY, links: [ITEMS], itemType: 'feature' }), EDR_AND_FEATURES)).toBe('edr');
    });

    it('takes one with no data_queries and an items link as Features’', () => {
      expect(collectionStandard(of({ links: [ITEMS] }), EDR_AND_FEATURES)).toBe('features');
      // Empty data_queries are none
      expect(collectionStandard(of({ links: [ITEMS], data_queries: {} }), EDR_AND_FEATURES)).toBe('features');
    });

    it('holds one with neither to EDR', () => {
      expect(collectionStandard(of({}), EDR_AND_FEATURES)).toBe('edr');
      expect(collectionStandard(of({ links: [COVERAGE] }), EDR_AND_FEATURES)).toBe('edr');
      expect(collectionStandard({ id: 'one', links: null } as unknown as Collection, EDR_AND_FEATURES)).toBe('edr');
    });
  });

  it('takes a collection of an API declaring none of these as none of these, but one with data_queries', () => {
    expect(collectionStandard(of({ links: [ITEMS] }), COMMON)).toBe('other');
    expect(collectionStandard(of({}), [])).toBe('other');
    expect(collectionStandard(of({}), STAC)).toBe('other');
    expect(collectionStandard(of({ data_queries: QUERIES, links: [ITEMS] }), COMMON)).toBe('edr');
    expect(collectionStandard(of({ links: [MAP] }), COMMON)).toBe('other');
  });

  it('checks every collection as EDR’s, as before, where the API’s conformance isn’t known', () => {
    for (const collection of [{}, { links: [ITEMS], itemType: 'feature' }, { itemType: 'record' }, { links: [MAP] }, { data_queries: QUERIES }]) {
      expect(collectionStandard(of(collection), null)).toBe('edr');
      expect(collectionStandard(of(collection), undefined)).toBe('edr');
    }
  });
});
