// Which standard a collection is served under, so that its checks hold it to that standard and cite it. Pure. An API
// may serve collections of several standards, as pygeoapi's declare EDR and Features both, so it's decided for each
// collection by what it has, and by what the API declares.
import { hasMapsSupport } from '../api/maps';
import type { Collection } from '../types/api';

export type CollectionStandard = 'edr' | 'features' | 'records' | 'maps' | 'other';

// Whether the API declares any conformance class of a standard, by its path, http or https: /spec/ogcapi-edr-1/…
const declares = (conformsTo: readonly unknown[], standard: string) =>
  conformsTo.some(uri => typeof uri === 'string' && uri.includes(`/spec/${standard}/`));

// - data_queries, EDR's own field: EDR.
// - itemType "record", on an API declaring Records: a Records catalog. Records: "only collections where the itemType
//   property … is a string with the value record SHALL be considered to be catalogs" (/req/records-api/catalogs-response A).
// - an items link, or itemType "feature", on an API declaring Features: Features. Its items link is Features' way to its
//   data (/req/core/fc-md-items-links), and itemType "feature" its kind (collection.yaml).
// - a map or tileset link: Maps, checked as before: as EDR, less what Maps doesn't ask for.
// - anything else on an API declaring EDR: EDR, which asks every collection of its collections for data_queries, so
//   one with neither is a fault.
// - anything else: none of these, as a coverage of a Features API or a collection of an API declaring only Common.
// Where the API's conformance isn't known, the collection's own shape decides, and EDR is assumed as before.
export function collectionStandard(collection: Collection, conformsTo: readonly unknown[] | null | undefined): CollectionStandard {
  if (collection.data_queries && typeof collection.data_queries === 'object') return 'edr';
  const known = Array.isArray(conformsTo);
  const declared = (standard: string) => !known || declares(conformsTo, standard);
  if (collection.itemType === 'record' && declared('ogcapi-records-1')) return 'records';
  const items = Array.isArray(collection.links) && collection.links.some(link => link?.rel === 'items');
  if ((items || collection.itemType === 'feature') && declared('ogcapi-features-1')) return 'features';
  if (hasMapsSupport(collection)) return 'maps';
  return declared('ogcapi-edr-1') ? 'edr' : 'other';
}
