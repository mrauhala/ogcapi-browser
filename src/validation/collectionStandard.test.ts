import { describe, expect, it } from 'vitest';
import { collectionStandard } from './collectionStandard';
import type { Collection } from '../types/api';

// What APIs declare, as the servers do: http and https, several standards at once
const COMMON = ['http://www.opengis.net/spec/ogcapi-common-1/1.0/conf/core', 'http://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections'];
const FEATURES = [...COMMON, 'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core', 'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/geojson'];
const EDR = [...COMMON, 'https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core', 'https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/collections'];
const EDR_AND_FEATURES = [...FEATURES, 'http://www.opengis.net/spec/ogcapi-edr-1/1.0/conf/core'];
const RECORDS = [...COMMON, 'http://www.opengis.net/spec/ogcapi-records-1/1.0/conf/core', 'http://www.opengis.net/spec/ogcapi-records-1/1.0/conf/json'];
const MAPS_AND_FEATURES = [...FEATURES, 'http://www.opengis.net/spec/ogcapi-maps-1/1.0/conf/core'];
const STAC = ['https://api.stacspec.org/v1.0.0/core', 'https://api.stacspec.org/v1.0.0/collections', 'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core'];

const ITEMS = { href: 'https://a.example/collections/one/items', rel: 'items', type: 'application/geo+json' };
const MAP = { href: 'https://a.example/collections/one/map', rel: 'http://www.opengis.net/def/rel/ogc/1.0/map', type: 'image/png' };
const COVERAGE = { href: 'https://a.example/collections/one/coverage', rel: 'http://www.opengis.net/def/rel/ogc/1.0/coverage' };
const QUERIES = { position: { link: { href: 'https://a.example/collections/one/position', rel: 'data' } } };

const of = (collection: object) => ({ id: 'one', links: [], ...collection }) as unknown as Collection;

describe('collectionStandard', () => {
  it('takes a collection with data_queries as EDR’s, whatever else it has or the API declares', () => {
    for (const conformsTo of [EDR, FEATURES, EDR_AND_FEATURES, RECORDS, COMMON, [], null]) {
      expect(collectionStandard(of({ data_queries: QUERIES, links: [ITEMS, MAP], itemType: 'feature' }), conformsTo)).toBe('edr');
    }
  });

  it('takes one with an items link, or itemType "feature", as Features’ on an API declaring Features', () => {
    expect(collectionStandard(of({ links: [ITEMS] }), FEATURES)).toBe('features');
    expect(collectionStandard(of({ itemType: 'feature' }), FEATURES)).toBe('features');
    // pygeoapi's: EDR and Features both
    expect(collectionStandard(of({ links: [ITEMS] }), EDR_AND_FEATURES)).toBe('features');
    // Its map link doesn't make it Maps'
    expect(collectionStandard(of({ links: [MAP, ITEMS], itemType: 'feature' }), MAPS_AND_FEATURES)).toBe('features');
    // A STAC API declares Features' core
    expect(collectionStandard(of({ links: [ITEMS], type: 'Collection' }), STAC)).toBe('features');
  });

  it('takes one with itemType "record" as a Records catalog on an API declaring Records', () => {
    expect(collectionStandard(of({ links: [ITEMS], itemType: 'record' }), RECORDS)).toBe('records');
    expect(collectionStandard(of({ itemType: 'record' }), [...RECORDS, ...FEATURES])).toBe('records');
    // Only itemType "record" makes a catalog, and only where Records is declared
    expect(collectionStandard(of({ links: [ITEMS] }), [...RECORDS, ...FEATURES])).toBe('features');
    expect(collectionStandard(of({ links: [ITEMS], itemType: 'record' }), FEATURES)).toBe('features');
    expect(collectionStandard(of({ links: [ITEMS] }), RECORDS)).toBe('other');
  });

  it('holds a collection of an API declaring EDR to EDR when it isn’t another’s, as one with neither queries nor items', () => {
    expect(collectionStandard(of({}), EDR)).toBe('edr');
    expect(collectionStandard(of({}), EDR_AND_FEATURES)).toBe('edr');
    // An items link without Features declared is no Features collection
    expect(collectionStandard(of({ links: [ITEMS] }), EDR)).toBe('edr');
  });

  it('keeps a Maps collection Maps’', () => {
    expect(collectionStandard(of({ links: [MAP] }), MAPS_AND_FEATURES)).toBe('maps');
    expect(collectionStandard(of({ links: [MAP] }), EDR)).toBe('maps');
    expect(collectionStandard(of({ links: [MAP] }), null)).toBe('maps');
  });

  it('takes anything else as none of these: a Features API’s coverage, a Common API’s, a STAC API’s without items', () => {
    expect(collectionStandard(of({ links: [COVERAGE] }), FEATURES)).toBe('other');
    expect(collectionStandard(of({}), COMMON)).toBe('other');
    expect(collectionStandard(of({}), [])).toBe('other');
    expect(collectionStandard(of({}), STAC)).toBe('other');
  });

  it('goes by the collection alone where the API’s conformance isn’t known, assuming EDR as before', () => {
    expect(collectionStandard(of({ links: [ITEMS] }), null)).toBe('features');
    expect(collectionStandard(of({ itemType: 'record' }), undefined)).toBe('records');
    expect(collectionStandard(of({}), null)).toBe('edr');
  });

  it('reads a collection without links', () => {
    expect(collectionStandard({ id: 'one' } as unknown as Collection, FEATURES)).toBe('other');
    expect(collectionStandard({ id: 'one', links: null } as unknown as Collection, EDR)).toBe('edr');
  });
});
