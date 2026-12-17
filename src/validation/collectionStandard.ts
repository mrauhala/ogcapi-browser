// Which standard a collection is served under, so that its checks hold it to that standard and cite it. Pure. Decided
// mainly by what the API declares, and by the collection where an API declares several, as pygeoapi's declare EDR and
// Features both.
import { hasMapsSupport } from '../api/maps';
import type { Collection } from '../types/api';

export type CollectionStandard = 'edr' | 'features' | 'records' | 'maps' | 'other';

// Whether the API declares any conformance class of a standard, by its path, http or https: /spec/ogcapi-edr-1/…
const declares = (conformsTo: readonly unknown[], standard: string) =>
  conformsTo.some(uri => typeof uri === 'string' && uri.includes(`/spec/${standard}/`));

// - On an API declaring EDR, every collection is EDR's, but one with no data_queries that is a Features, Records or
//   Maps collection where the API declares those too. EDR has an items query of its own, so items in data_queries are
//   EDR's, and an EDR collection with neither keeps EDR's errors. Map links don't excuse it where the API declares no
//   Maps.
// - A Features or Records collection, on an API declaring Features or Records: one with an items link, or itemType
//   "feature" or "record", Features 1's way to its data (/req/core/fc-md-items-links) and kind (collection.yaml). A
//   Records catalog is one with itemType "record" ("only collections where the itemType property … is a string with the
//   value record SHALL be considered to be catalogs", /req/records-api/catalogs-response A), or any on an API declaring
//   Records and not Features.
// - A Maps collection, on an API declaring Maps: one with a map or map tileset link that isn't a Features or Records
//   collection.
// - On an API not declaring EDR, a collection with data_queries that is none of these is still EDR's, with the note that
//   the API declares no EDR version.
// - Anything else is none of these, as a coverage of a Features API, a collection of an API declaring only Common, or
//   one with map links on an API that declares no Maps.
// Where the API's conformance isn't known, every collection is checked as before, as EDR's.
export function collectionStandard(collection: Collection, conformsTo: readonly unknown[] | null | undefined): CollectionStandard {
  if (!Array.isArray(conformsTo)) return 'edr';
  const edr = declares(conformsTo, 'ogcapi-edr-1');
  const features = declares(conformsTo, 'ogcapi-features-1');
  const records = declares(conformsTo, 'ogcapi-records-1');
  const maps = declares(conformsTo, 'ogcapi-maps-1');
  // EDR's own field, with a query in it
  const queries = !!collection.data_queries && typeof collection.data_queries === 'object' && Object.keys(collection.data_queries).length > 0;
  // A Features or Records collection, where the API declares either
  const featuresLike = (features || records) && ((Array.isArray(collection.links) && collection.links.some(link => link?.rel === 'items'))
    || collection.itemType === 'feature' || collection.itemType === 'record');
  // A Maps collection, where the API declares Maps
  const mapsLike = maps && hasMapsSupport(collection);
  if (queries && (edr || !(featuresLike || mapsLike))) return 'edr';
  if (featuresLike) return records && (collection.itemType === 'record' || !features) ? 'records' : 'features';
  if (mapsLike) return 'maps';
  return edr ? 'edr' : 'other';
}
