import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CollectionChecks from './CollectionChecks';
import { collectionFieldFindings, NOT_CHECKED } from './collectionFieldChecks';
import { EDR } from './standards';
import type { Collection } from './types/api';
import polytope from './validation/__fixtures__/polytope-edr-maps.json';
import vedur from './validation/__fixtures__/vedur-collection-10min.json';

// Show Validation's checks, as CollectionChecks shows them, with the API's conformance it cites by
const api = vi.hoisted(() => ({ conformsTo: null as string[] | null }));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => api }));
vi.mock('./CollectionValidationErrors', () => ({ default: () => null }));
afterEach(() => { api.conformsTo = null; });

const OGC = 'http://www.opengis.net/spec';
const EDR_1_1 = [`${OGC}/ogcapi-edr-1/1.1/conf/core`];
const EDR_1_2 = [`${OGC}/ogcapi-edr-1/1.2/conf/core`];
const FEATURES = [`${OGC}/ogcapi-features-1/1.0/conf/core`];
const ITEMS = { href: 'https://a.example/collections/obs/items', rel: 'items', type: 'application/geo+json' };

const SEVERITY: Record<string, string> = { Success: 'pass', Error: 'error', Warning: 'warning', Info: 'info' };
// Each check Show Validation shows: its severity and title, in the order shown
const shown = (collection: object, conformsTo: string[]) => {
  api.conformsTo = conformsTo;
  const html = renderToStaticMarkup(<CollectionChecks collection={collection as Collection} validationResult={{ isValid: true, errors: null }} />);
  // By their class attributes, which the styles' rules beside them don't have
  return [...html.matchAll(/class="[^"]*MuiAlert-color(\w+)[^"]*".*?class="[^"]*MuiAlertTitle-root[^"]*"[^>]*>([^<]*)/g)].map(([, color, title]) => [SEVERITY[color], title.trim()]);
};
const findings = (collection: object, conformsTo: string[]) =>
  collectionFieldFindings(collection as Collection, conformsTo, conformsTo === EDR_1_2 ? '1.2' : '1.1');

describe('collectionFieldFindings', () => {
  // The same checks, so the Checks tab says of a collection's own document what Show Validation says of its entry
  const CASES: [string, object, string[]][] = [
    ['Vedur’s EDR 1.1 collection, without keywords', vedur, EDR_1_1],
    ['it under EDR 1.2', vedur, EDR_1_2],
    ['an EDR collection with a flat bbox and no temporal extent', { ...vedur, extent: { spatial: { bbox: [1, 2, 3, 4], crs: 'CRS84' } } }, EDR_1_1],
    ['an EDR collection with a bbox and no CRS', { ...vedur, extent: { ...vedur.extent, spatial: { bbox: vedur.extent.spatial.bbox } } }, EDR_1_1],
    ['an EDR collection with nothing but its id', { id: 'x' }, EDR_1_2],
    ['an EDR collection with an empty temporal extent and a vertical one it can’t read', { ...vedur, extent: { ...vedur.extent, temporal: { interval: [] }, vertical: { interval: 'nope' } } }, EDR_1_2],
    ['Polytope’s map collection', polytope.collections[0], polytope.conformsTo],
    ['a Features collection', { id: 'obs', title: 'Obs', links: [ITEMS], itemType: 'feature', extent: { spatial: { bbox: [[1, 2, 3, 4]] } } }, FEATURES],
    ['a collection on a Features API without items, served under none', { id: 'obs', links: [] }, FEATURES],
  ];
  for (const [name, collection, conformsTo] of CASES) {
    it(`finds what Show Validation shows: ${name}`, () => {
      const alerts = shown(collection, conformsTo);
      // Show Validation says this above its fields, not as one of them
      const found = findings(collection, conformsTo).filter(finding => finding.message !== NOT_CHECKED);
      expect(alerts.length).toBeGreaterThan(0);
      expect(found.map(finding => [finding.severity, finding.message]), JSON.stringify(alerts)).toHaveLength(alerts.length);
      for (const [severity, title] of alerts) {
        expect(found.some(finding => finding.severity === severity && finding.message.startsWith(`${title}: `)), `${severity} ${title}`).toBe(true);
      }
      expect(found.every(finding => finding.source === 'fields')).toBe(true);
    });
  }

  it('says what it found of each field, at the field, under its rule', () => {
    const found = findings(vedur, EDR_1_1);
    expect(found.find(finding => finding.message.startsWith('A: ID'))).toEqual({ message: 'A: ID: Given.', severity: 'pass', source: 'fields', check: 'fields.id', path: '/id', rule: EDR.collectionId });
    expect(found.find(finding => finding.message.startsWith('D: KEYWORDS'))).toMatchObject({ severity: 'warning', rule: EDR.collectionKeywords });
    expect(found.find(finding => finding.message.startsWith('D: KEYWORDS'))).not.toHaveProperty('path');
    // A part of the extent, under the extent's letter, at the extent
    expect(found.find(finding => finding.message.startsWith('F.2: Temporal'))).toMatchObject({ severity: 'pass', path: '/extent' });
    // Lettered as the version the API declares has them
    expect(findings(vedur, EDR_1_2).find(finding => finding.message.startsWith('H: CRS'))).toMatchObject({ severity: 'pass', path: '/crs', rule: EDR.collectionCrs });
  });

  it('cites nothing for a note on what isn’t asked', () => {
    const found = findings({ ...vedur, extent: { spatial: vedur.extent.spatial } }, EDR_1_1);
    expect(found.find(finding => /No temporal extent/.test(finding.message))).toMatchObject({ severity: 'info' });
    expect(found.find(finding => /No temporal extent/.test(finding.message))).not.toHaveProperty('rule');
  });

  it('cites nothing for a link a declared class asks for where it isn’t given, and places it at the links', () => {
    const maps = ['core', 'collection-map', 'tilesets'].map(name => `${OGC}/ogcapi-maps-1/1.0/conf/${name}`);
    const found = findings(polytope.collections[0], maps);
    expect(found.find(finding => finding.message.startsWith('MAP TILESETS'))).toEqual({ message: 'MAP TILESETS: Not given.', severity: 'info', source: 'fields', check: 'fields.map-tilesets', path: '/links' });
    expect(found.find(finding => finding.message.startsWith('MAP:'))).toMatchObject({ severity: 'pass', path: '/links' });
  });

  it('says it doesn’t check the fields of a collection served under none of the standards it checks', () => {
    const coverage = { id: 'c', links: [{ href: 'https://a.example/collections/c/coverage', rel: 'http://www.opengis.net/def/rel/ogc/1.0/coverage' }] };
    const found = findings(coverage, FEATURES);
    expect(found[0]).toEqual({ message: NOT_CHECKED, severity: 'info', source: 'fields', check: 'fields.standard' });
    expect(found.slice(1).every(finding => finding.severity === 'pass' || finding.severity === 'info')).toBe(true);
  });
});
