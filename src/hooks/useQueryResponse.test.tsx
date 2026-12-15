import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ApiResponse } from '../api/sendRequest';
import { useQueryResponse } from './useQueryResponse';

const around = vi.hoisted(() => ({ respond: null as null | (() => unknown) }));
vi.mock('../api/sendRequest', () => ({ sendRequest: async () => around.respond!() }));
vi.mock('../contexts/ApiContext', () => ({ useApi: () => ({ apiUrl: '', conformsTo: null }) }));
vi.mock('../contexts/GeoJsonLayerContext', () => ({ useGeoJsonLayers: () => ({ setGeoJsonLayers: () => {} }) }));
vi.mock('../contexts/MapInteractionContext', () => ({ useMapInteraction: () => ({ showResponseLocation: () => {} }) }));
vi.mock('../contexts/ServiceContext', () => ({ useService: () => ({ getAuthCredentials: () => undefined }) }));

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20"/></svg>';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const answer = (contentType: string, body: Uint8Array): ApiResponse => ({
  status: 200, statusText: 'OK', timeMs: 1, sizeBytes: body.byteLength, headers: [{ name: 'content-type', value: contentType }],
  contentType, requestUrlBytes: 0, timing: null, body: body.slice().buffer,
});

type FetchQuery = (url: string) => Promise<void>;
// Hands over the hook's fetchQuery, from a render on the server: its state stays as rendered, but what it makes and
// releases shows
function Probe({ take }: { take: (fetchQuery: FetchQuery) => void }) {
  take(useQueryResponse(() => {}).fetchQuery);
  return null;
}
let fetchQuery: FetchQuery;

let created: ReturnType<typeof vi.spyOn>;
let revoked: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  renderToStaticMarkup(<Probe take={given => { fetchQuery = given; }} />);
  created = vi.spyOn(URL, 'createObjectURL');
  revoked = vi.spyOn(URL, 'revokeObjectURL');
});
afterEach(() => {
  vi.restoreAllMocks();
});

const send = async (contentType: string, body: Uint8Array) => {
  around.respond = () => answer(contentType, body);
  await fetchQuery('https://example.test/collections/c/map');
};

describe('useQueryResponse: the URL an image is shown from', () => {
  it('makes a blob: URL of the listed type for a raster, and none for an SVG', async () => {
    await send('image/png', PNG);
    expect(created).toHaveBeenCalledTimes(1);
    expect((created.mock.calls[0][0] as Blob).type).toBe('image/png');
    await send('image/svg+xml', new TextEncoder().encode(SVG));
    expect(created).toHaveBeenCalledTimes(1);
  });

  it('releases the previous blob: URL on the next request, and leaves a data: URL alone', async () => {
    await send('image/png', PNG);
    const blob = created.mock.results[0].value as string;
    expect(revoked).not.toHaveBeenCalled();
    await send('image/svg+xml', new TextEncoder().encode(SVG));
    expect(revoked.mock.calls).toEqual([[blob]]);
    await send('image/png', PNG);
    expect(revoked.mock.calls).toEqual([[blob]]);
    await send('application/json', new TextEncoder().encode('{}'));
    expect(revoked.mock.calls).toEqual([[blob], [created.mock.results[1].value]]);
  });
});
