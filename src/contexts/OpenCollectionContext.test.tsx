import axios, { AxiosError, type AxiosResponse } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AuthCredentials, Collection } from '../types/api';
import type { GeoJsonLayer } from './GeoJsonLayerContext';
import { OpenCollectionProvider, useOpenCollection } from './OpenCollectionContext';

// What the request line gets on opening a collection and on leaving its query. What the provider needs from
// around it is stood in for, with the two calls that matter recorded.
const around = vi.hoisted(() => ({
  selectedCollection: null as unknown,
  setCollectionUrl: vi.fn(),
  selectDataQuery: vi.fn(),
  // The credentials saved, by URL, and the map's GeoJSON layers as set
  credentialsFor: (() => undefined) as (url: string) => AuthCredentials | undefined,
  geoJsonLayers: [] as GeoJsonLayer[],
  // The locations as set
  locationFeatures: undefined as unknown,
}));
// The provider's state, kept from one render to the next, as React keeps it. Its effects follow the open collection,
// which these tests set by opening one
const store = vi.hoisted(() => ({ slots: [] as unknown[], next: 0 }));
vi.mock('react', async importOriginal => (await import('../hooks/storedHooks')).storedHooks(await importOriginal(), store, { effects: false }));
const nothing = () => {};
vi.mock('./CollectionContext', () => ({
  useCollection: () => ({
    selectedCollection: around.selectedCollection, setSelectedCollection: nothing, setSelectedFeature: nothing,
    setCollectionUrl: around.setCollectionUrl, setSelectedCollectionExtents: nothing,
    setLocationFeatures: (features: unknown) => { around.locationFeatures = features; },
  }),
}));
vi.mock('./GeoJsonLayerContext', () => ({
  useGeoJsonLayers: () => ({ geoJsonLayers: [], setGeoJsonLayers: (layers: GeoJsonLayer[]) => { around.geoJsonLayers = layers; } }),
}));
vi.mock('./MapInteractionContext', () => ({ useMapInteraction: () => ({ setClickedCoords: nothing, setDataQuery: nothing }) }));
vi.mock('./ServiceContext', () => ({ useService: () => ({ getAuthCredentials: (url: string) => around.credentialsFor(url) }) }));
// As KNMI is listed, with a slash at the end
vi.mock('./ApiContext', () => ({ useApi: () => ({ apiUrl: 'https://api.test/edr/', conformsTo: [] }) }));
vi.mock('./ValidationContext', () => ({ useValidation: () => ({ setValidationResult: nothing, setEndpointUrls: nothing, setRawResponses: nothing }) }));
vi.mock('./QueryBuilderContext', () => ({
  useQueryBuilder: () => ({
    selectedDatetime: '', datetimeMode: 'individual', startDatetime: '', endDatetime: '',
    resetQueryState: nothing, selectDataQuery: around.selectDataQuery,
  }),
}));

// Its data links are its queries, the first a position query, as MeteoCore's and Polytope's are
const IFS = {
  id: 'ecmwf-ifs-pressure',
  links: [
    { rel: 'data', href: 'https://api.test/edr/collections/ecmwf-ifs-pressure/position' },
    { rel: 'data', href: 'https://api.test/edr/collections/ecmwf-ifs-pressure/area' },
  ],
  extent: {},
  data_queries: { position: { link: { href: 'https://api.test/edr/collections/ecmwf-ifs-pressure/position', rel: 'data' } } },
} as unknown as Collection;
const IFS_URL = 'https://api.test/edr/collections/ecmwf-ifs-pressure';

type Seen = ReturnType<typeof useOpenCollection>;
function Report({ onSeen }: { onSeen: (seen: Seen) => void }) {
  onSeen(useOpenCollection());
  return null;
}

function provided(): Seen {
  let seen: Seen | undefined;
  store.next = 0;
  renderToStaticMarkup(<OpenCollectionProvider><Report onSeen={value => { seen = value; }} /></OpenCollectionProvider>);
  return seen!;
}

beforeEach(() => {
  store.slots = [];
});

describe('OpenCollectionProvider', () => {
  beforeEach(() => {
    around.selectedCollection = null;
    around.setCollectionUrl.mockClear();
    around.selectDataQuery.mockClear();
  });

  it('opens a collection on its own URL, not on the query its first data link names', async () => {
    await provided().openCollection(IFS);
    expect(around.setCollectionUrl).toHaveBeenCalledTimes(1);
    expect(around.setCollectionUrl).toHaveBeenCalledWith(IFS_URL);
  });

  it("leaving the query takes the form back to no query, and the line to the collection's URL", () => {
    around.selectedCollection = IFS;
    provided().leaveQuery();
    expect(around.selectDataQuery).toHaveBeenCalledWith(IFS, '');
    expect(around.setCollectionUrl).toHaveBeenCalledWith(IFS_URL);
  });

  it('has no query to leave with no collection open', () => {
    provided().leaveQuery();
    expect(around.selectDataQuery).not.toHaveBeenCalled();
    expect(around.setCollectionUrl).not.toHaveBeenCalled();
  });
});

// A credential saved for the API goes with what the collection links on the API's own host, and nowhere else
describe('opening a collection with a credential saved for its API', () => {
  const API = 'https://api.test/edr';
  const OTHER = 'https://other.test';
  const KEY: AuthCredentials = { apiKey: 'DUMMYKEY1234', apiKeyParam: 'api-key' };
  const BEARER: AuthCredentials = { bearerToken: 'DUMMY-TOKEN' };
  // As the service is saved: its path and below on its origin
  const savedFor = (auth: AuthCredentials) => (url: string) => (url.startsWith(`${API}/`) ? auth : undefined);
  const withLocationsAt = (base: string) => ({
    id: 'c',
    links: [
      { rel: 'items', type: 'application/geo+json', href: `${API}/collections/c/items`, title: 'Own' },
      { rel: 'alternate', type: 'application/geo+json', href: `${OTHER}/c.geojson`, title: 'Elsewhere' },
    ],
    extent: {},
    data_queries: { locations: { link: { href: `${base}/collections/c/locations`, rel: 'data' } } },
  }) as unknown as Collection;
  // What the locations request carried
  const locationsAsked = () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: { type: 'FeatureCollection', features: [] } });
    return () => get.mock.calls.map(([url, config]) => [String(url), (config?.headers as Record<string, string> | undefined)?.Authorization ?? null]);
  };

  beforeEach(() => {
    around.geoJsonLayers = [];
  });
  afterEach(() => vi.restoreAllMocks());

  it('asks for locations on another host without the API key or the bearer token', async () => {
    around.credentialsFor = savedFor(KEY);
    let asked = locationsAsked();
    await provided().openCollection(withLocationsAt(OTHER));
    expect(asked()).toEqual([[`${OTHER}/collections/c/locations?f=json`, null]]);
    vi.restoreAllMocks();

    around.credentialsFor = savedFor(BEARER);
    asked = locationsAsked();
    await provided().openCollection(withLocationsAt(OTHER));
    expect(asked()).toEqual([[`${OTHER}/collections/c/locations?f=json`, null]]);
  });

  it("asks for the API's own locations with them", async () => {
    around.credentialsFor = savedFor(KEY);
    let asked = locationsAsked();
    await provided().openCollection(withLocationsAt(API));
    expect(asked()).toEqual([[`${API}/collections/c/locations?f=json&api-key=DUMMYKEY1234`, null]]);
    vi.restoreAllMocks();

    around.credentialsFor = savedFor(BEARER);
    asked = locationsAsked();
    await provided().openCollection(withLocationsAt(API));
    expect(asked()).toEqual([[`${API}/collections/c/locations?f=json`, 'Bearer DUMMY-TOKEN']]);
  });

  it("gives the API key to the API's own GeoJSON layer only", async () => {
    around.credentialsFor = savedFor(KEY);
    locationsAsked();
    await provided().openCollection(withLocationsAt(API));
    expect(around.geoJsonLayers.map(layer => [layer.title, layer.apiKey, layer.apiKeyParam])).toEqual([
      ['Own', 'DUMMYKEY1234', 'api-key'],
      ['Elsewhere', undefined, undefined],
    ]);
  });
});

// The Location field and the collection pane say how the list stands: on its way, in, or why it isn't
describe('the open collection’s locations', () => {
  const LOCATIONS = 'https://api.test/edr/collections/c/locations';
  const withLocations = { id: 'c', links: [], extent: {}, data_queries: { locations: { link: { href: LOCATIONS, rel: 'data' } } } } as unknown as Collection;
  const answer = (status: number, statusText: string, data: unknown) => ({ status, statusText, data, headers: {}, config: {} }) as AxiosResponse;
  const failed = (status: number, statusText: string) =>
    new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', undefined, {}, answer(status, statusText, { detail: 'down' }));
  const LISTED = answer(200, 'OK', { type: 'FeatureCollection', features: [{ id: 'a' }, { id: 'b' }] });
  const settled = () => new Promise(resolve => setTimeout(resolve));

  beforeEach(() => {
    around.locationFeatures = undefined;
    around.credentialsFor = () => undefined;
  });
  afterEach(() => vi.restoreAllMocks());

  it('are loading until they come, and then listed', async () => {
    let give!: (response: AxiosResponse) => void;
    vi.spyOn(axios, 'get').mockImplementation(() => new Promise(resolve => { give = resolve; }));
    expect(provided().locations).toEqual({ status: 'idle', error: null });
    const opening = provided().openCollection(withLocations);
    expect(provided().locations).toEqual({ status: 'loading', error: null });
    give(LISTED);
    await opening;
    expect(provided().locations).toEqual({ status: 'ready', error: null });
    expect(around.locationFeatures).toEqual([{ id: 'a' }, { id: 'b' }]);
  });

  it('say the status the server answered a failed list with, with its reason where one came', async () => {
    vi.spyOn(axios, 'get').mockRejectedValue(failed(500, 'Internal Server Error'));
    await provided().openCollection(withLocations);
    expect(provided().locations).toEqual({ status: 'error', error: '500 Internal Server Error' });
    // Not an empty list: none was set
    expect(around.locationFeatures).toBeNull();

    // HTTP/2 has no reason phrase
    store.slots = [];
    vi.spyOn(axios, 'get').mockRejectedValue(failed(503, ''));
    await provided().openCollection({ ...withLocations });
    expect(provided().locations).toEqual({ status: 'error', error: '503' });
  });

  it('say so where no response came, and where the answer isn’t GeoJSON', async () => {
    vi.spyOn(axios, 'get').mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK', undefined, {}));
    await provided().openCollection(withLocations);
    expect(provided().locations).toEqual({ status: 'error', error: 'no response' });

    store.slots = [];
    vi.spyOn(axios, 'get').mockResolvedValue(answer(200, 'OK', '<html>Hello</html>'));
    await provided().openCollection({ ...withLocations });
    expect(provided().locations).toEqual({ status: 'error', error: '200 OK, but not GeoJSON' });

    // Not an error at all, rather than [object Object]
    store.slots = [];
    vi.spyOn(axios, 'get').mockRejectedValue({ code: 1 });
    await provided().openCollection({ ...withLocations });
    expect(provided().locations).toEqual({ status: 'error', error: 'unknown error' });
  });

  it('are asked for again, the same request, on Try again', async () => {
    const get = vi.spyOn(axios, 'get').mockRejectedValueOnce(failed(500, 'Internal Server Error')).mockResolvedValueOnce(LISTED);
    await provided().openCollection(withLocations);
    expect(provided().locations.status).toBe('error');
    provided().retryLocations();
    expect(provided().locations).toEqual({ status: 'loading', error: null });
    await settled();
    expect(provided().locations).toEqual({ status: 'ready', error: null });
    expect(around.locationFeatures).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(get.mock.calls.map(([url]) => url)).toEqual([`${LOCATIONS}?f=json`, `${LOCATIONS}?f=json`]);
  });

  it('of a collection no longer open are left out when they come', async () => {
    let give!: (response: AxiosResponse) => void;
    vi.spyOn(axios, 'get').mockImplementation(() => new Promise(resolve => { give = resolve; }));
    const opening = provided().openCollection(withLocations);
    // One without a locations query
    void provided().openCollection(IFS);
    give(LISTED);
    await opening;
    expect(provided().locations).toEqual({ status: 'idle', error: null });
    expect(around.locationFeatures).toBeNull();
  });

  it('of a collection no longer open say nothing when they fail', async () => {
    let fail!: (error: unknown) => void;
    vi.spyOn(axios, 'get').mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
    const opening = provided().openCollection(withLocations);
    // One without a locations query
    void provided().openCollection(IFS);
    expect(provided().locations).toEqual({ status: 'idle', error: null });
    fail(failed(500, 'Internal Server Error'));
    await opening;
    expect(provided().locations).toEqual({ status: 'idle', error: null });
  });
});
