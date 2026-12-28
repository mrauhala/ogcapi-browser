import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ApiResponse } from '../api/sendRequest';
import type { QueryResultValidation } from '../QueryResultValidator';
import { useQueryResponse } from './useQueryResponse';

// What was sent, what answers it, the checks of an answer where a test holds them up, and the map layers it made
const around = vi.hoisted(() => ({
  respond: null as null | (() => unknown),
  sent: [] as { url: string; accept: string | null; signal: AbortSignal }[],
  validate: null as null | (() => Promise<unknown>),
  layers: 0,
}));
vi.mock('../api/sendRequest', () => ({
  sendRequest: async (url: string, _auth: unknown, signal: AbortSignal, accept: string | null) => {
    around.sent.push({ url, accept, signal });
    return around.respond!();
  },
}));
vi.mock('../locations/locationsList', async importOriginal => {
  const actual = await importOriginal<typeof import('../locations/locationsList')>();
  return { ...actual, validateQueryResponse: (...args: Parameters<typeof actual.validateQueryResponse>) => around.validate?.() ?? actual.validateQueryResponse(...args) };
});
// The hook's state, kept from one render to the next. Its one effect, a listener on the document, runs only where a test
// gives it a document
const store = vi.hoisted(() => ({ slots: [] as unknown[], next: 0 }));
const hooks = vi.hoisted(() => ({ effects: false }));
vi.mock('react', async importOriginal => (await import('./storedHooks')).storedHooks(await importOriginal(), store, hooks));
vi.mock('../contexts/ApiContext', () => ({ useApi: () => ({ apiUrl: '', conformsTo: null }) }));
vi.mock('../contexts/GeoJsonLayerContext', () => ({ useGeoJsonLayers: () => ({ setGeoJsonLayers: () => { around.layers++; } }) }));
vi.mock('../contexts/MapInteractionContext', () => ({ useMapInteraction: () => ({ showResponseLocation: () => {} }) }));
vi.mock('../contexts/ServiceContext', () => ({ useService: () => ({ getAuthCredentials: () => undefined }) }));

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20"/></svg>';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const POSITION = 'https://example.test/collections/c/position?coords=POINT(1%202)';
const FEATURES = '{"type":"FeatureCollection","features":[]}';

const answer = (contentType: string, body: Uint8Array): ApiResponse => ({
  status: 200, statusText: 'OK', timeMs: 1, sizeBytes: body.byteLength, headers: [{ name: 'content-type', value: contentType }],
  contentType, requestUrlBytes: 0, timing: null, body: body.slice().buffer,
});
const json = (text: string) => answer('application/geo+json', new TextEncoder().encode(text));

// The hook as rendered after whatever has happened, as the app renders it after each update
type Rendered = ReturnType<typeof useQueryResponse>;
function Probe({ take }: { take: (rendered: Rendered) => void }) {
  take(useQueryResponse(() => {}));
  return null;
}
const render = () => {
  let rendered: Rendered | undefined;
  store.next = 0;
  renderToStaticMarkup(<Probe take={given => { rendered = given; }} />);
  return rendered!;
};

// The answer to the next request, given when the test chooses: after a cancel too, as an answer on its way may come
const later = () => {
  let give!: (answered: ApiResponse) => void;
  let fail!: (error: Error) => void;
  around.respond = () => new Promise((resolve, reject) => { give = resolve; fail = reject; });
  return { give: (answered: ApiResponse) => give(answered), fail: (error: Error) => fail(error) };
};

// After all that's under way has gone as far as it can
const settled = () => new Promise(resolve => setTimeout(resolve));

let created: ReturnType<typeof vi.spyOn>;
let revoked: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  store.slots = [];
  around.sent = [];
  around.validate = null;
  around.layers = 0;
  render();
  created = vi.spyOn(URL, 'createObjectURL');
  revoked = vi.spyOn(URL, 'revokeObjectURL');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  hooks.effects = false;
});

const send = async (contentType: string, body: Uint8Array) => {
  around.respond = () => answer(contentType, body);
  await render().fetchQuery('https://example.test/collections/c/map');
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

describe('useQueryResponse: a request on its way, and Cancel', () => {
  const SENT = Date.parse('2026-12-18T10:00:00Z');
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SENT);
  });

  it('says when the request was sent while it waits', async () => {
    const answered = later();
    const sending = render().fetchQuery(POSITION);
    expect(render().pane).toMatchObject({ isLoading: true, sentAt: SENT, cancelledAfterMs: null, url: POSITION });
    answered.give(json(FEATURES));
    await sending;
    expect(render().pane).toMatchObject({ isLoading: false, sentAt: null, cancelledAfterMs: null, data: FEATURES });
  });

  it('stops the request, and says how long it had waited, not as a failure', async () => {
    later();
    void render().fetchQuery(POSITION);
    vi.setSystemTime(SENT + 12_400);
    render().pane.onCancel();
    expect(around.sent[0].signal.aborted).toBe(true);
    const { pane } = render();
    expect(pane).toMatchObject({ isLoading: false, sentAt: null, cancelledAfterMs: 12_400, error: null, data: null, response: null, url: POSITION });
    expect(pane.onRetry).toBeTypeOf('function');
  });

  it('shows nothing of an answer that comes after all, or of the failure an abort makes', async () => {
    const late = later();
    const sending = render().fetchQuery(POSITION);
    render().pane.onCancel();
    late.give(json(FEATURES));
    await sending;
    expect(render().pane).toMatchObject({ isLoading: false, cancelledAfterMs: 0, data: null, response: null, contentType: null, validationSchemaName: null });
    expect(around.layers).toBe(0);

    const failed = later();
    const failing = render().fetchQuery(POSITION);
    render().pane.onCancel();
    failed.fail(new Error('canceled'));
    await failing;
    expect(render().pane).toMatchObject({ isLoading: false, cancelledAfterMs: 0, error: null });
  });

  it('shows nothing of an answer that came while it was being checked', async () => {
    let checked!: (validation: QueryResultValidation) => void;
    around.validate = () => new Promise(resolve => { checked = resolve; });
    around.respond = () => json(FEATURES);
    const sending = render().fetchQuery(POSITION);
    await settled();
    // Still waiting: the answer is in, its checks aren't
    expect(render().pane).toMatchObject({ isLoading: true, data: FEATURES });
    render().pane.onCancel();
    checked({ matched: true, schemaName: 'GeoJSON', errors: [{ path: '', message: 'wrong', severity: 'error' }] } as QueryResultValidation);
    await sending;
    expect(render().pane).toMatchObject({ isLoading: false, cancelledAfterMs: 0, data: null, response: null, contentType: null, validationSchemaName: null, validationErrors: [] });
    expect(around.layers).toBe(0);
  });

  it('sends the same request again on Try again', async () => {
    later();
    void render().fetchQuery(POSITION, 'application/geo+json');
    render().pane.onCancel();
    const again = later();
    render().pane.onRetry!();
    expect(around.sent.map(({ url, accept }) => [url, accept])).toEqual([[POSITION, 'application/geo+json'], [POSITION, 'application/geo+json']]);
    expect(render().pane).toMatchObject({ isLoading: true, cancelledAfterMs: null });
    again.give(json(FEATURES));
    await settled();
    expect(render().pane).toMatchObject({ isLoading: false, cancelledAfterMs: null, data: FEATURES });
    expect(around.layers).toBe(1);
  });

  it("doesn't call a request that a newer one replaced cancelled", async () => {
    const first = later();
    const one = render().fetchQuery(POSITION);
    const second = later();
    const two = render().fetchQuery(`${POSITION}&parameter-name=t`);
    expect(around.sent[0].signal.aborted).toBe(true);
    first.fail(new Error('canceled'));
    await one;
    expect(render().pane).toMatchObject({ isLoading: true, cancelledAfterMs: null, error: null });
    second.give(json(FEATURES));
    await two;
    expect(render().pane).toMatchObject({ isLoading: false, cancelledAfterMs: null, data: FEATURES });
  });

  it('has nothing to cancel once the answer is in', async () => {
    around.respond = () => json(FEATURES);
    await render().fetchQuery(POSITION);
    render().pane.onCancel();
    expect(render().pane).toMatchObject({ cancelledAfterMs: null, data: FEATURES, onRetry: undefined });
  });

  it('ignores a Cancel clicked as the answer came, before the pane showed it', async () => {
    around.respond = () => json(FEATURES);
    const sending = render().fetchQuery(POSITION);
    // The pane as it was while the request waited
    const waiting = render().pane;
    await sending;
    waiting.onCancel();
    expect(render().pane).toMatchObject({ isLoading: false, cancelledAfterMs: null, data: FEATURES, response: { status: 200 } });
  });
});

describe('useQueryResponse: a check that throws', () => {
  it('says the response couldn’t be checked, as the app’s own fault, not that nothing applied', async () => {
    around.validate = () => Promise.reject(new Error("can't compile schema"));
    around.respond = () => json(FEATURES);
    await render().fetchQuery(POSITION);
    const { pane } = render();
    expect(pane.validationErrors).toEqual([{ check: 'app.not-checked', message: "The response couldn't be checked: can't compile schema", severity: 'info', source: 'app' }]);
    expect(pane).toMatchObject({ validationSchemaName: null, error: null, data: FEATURES });
  });
});

describe('useQueryResponse: a stored response opened from a check', () => {
  const STORED = 'https://example.test/collections/c';
  const open = (detail: object) => document.dispatchEvent(new CustomEvent('open-validation-response', { detail }));
  beforeEach(() => {
    vi.stubGlobal('document', new EventTarget());
    hooks.effects = true;
  });

  it("replaces a request on its way, which it doesn't call cancelled", () => {
    later();
    void render().fetchQuery(POSITION);
    render();
    open({ url: STORED, data: FEATURES });
    expect(around.sent[0].signal.aborted).toBe(true);
    expect(render().pane).toMatchObject({ isLoading: false, sentAt: null, cancelledAfterMs: null, data: FEATURES, url: STORED });
  });

  it('asks the pane for the tab a check names, each time, and for none where it names none', () => {
    render();
    open({ url: STORED, data: FEATURES });
    expect(render().pane.requestedTab).toBeNull();
    open({ url: STORED, data: FEATURES, errors: [{ message: 'm', path: '/a' }], scrollToPath: '/a', tab: 'raw' });
    const first = render().pane.requestedTab;
    expect(first).toEqual({ tab: 'raw' });
    expect(render().pane).toMatchObject({ scrollToPath: '/a', validationErrors: [{ message: 'm', path: '/a' }] });
    // The same tab asked again is a new request, as the reader may have left it since
    open({ url: STORED, data: FEATURES, tab: 'raw' });
    expect(render().pane.requestedTab).toEqual({ tab: 'raw' });
    expect(render().pane.requestedTab).not.toBe(first);
  });

  it('says nothing more of a cancelled request', () => {
    later();
    void render().fetchQuery(POSITION);
    render().pane.onCancel();
    expect(render().pane.cancelledAfterMs).not.toBeNull();
    open({ url: STORED, data: FEATURES });
    expect(render().pane).toMatchObject({ isLoading: false, cancelledAfterMs: null, data: FEATURES, url: STORED, onRetry: undefined });
  });
});

describe('useQueryResponse: another API loaded', () => {
  const STORED = 'https://example.test/collections/c';
  const cleared = () => document.dispatchEvent(new Event('api-cleared'));
  beforeEach(() => {
    vi.stubGlobal('document', new EventTarget());
    hooks.effects = true;
    render();
  });
  const NOTHING = {
    url: '', data: null, imageUrl: null, image: null, contentType: null, response: null, isLoading: false, sentAt: null, cancelledAfterMs: null,
    error: null, onRetry: undefined, validationErrors: [], validationSchemaName: null, validationSchemaRule: null, scrollToPath: undefined, requestedTab: null,
  };

  it('forgets a response sent from the request line, and what was found in it', async () => {
    around.validate = async () => ({ matched: true, schemaName: 'GeoJSON', errors: [{ message: 'm', path: '/features' }] });
    around.respond = () => json(FEATURES);
    await render().fetchQuery(POSITION);
    expect(render().pane).toMatchObject({ url: POSITION, data: FEATURES, validationSchemaName: 'GeoJSON' });
    cleared();
    expect(render().pane).toMatchObject(NOTHING);
  });

  it('forgets a cause’s document opened in Raw, its places marked and the tab it asked for', () => {
    document.dispatchEvent(new CustomEvent('open-validation-response', {
      detail: { url: STORED, data: FEATURES, errors: [{ message: 'm', path: '/a' }], scrollToPath: '/a', tab: 'raw' },
    }));
    expect(render().pane).toMatchObject({ url: STORED, scrollToPath: '/a', requestedTab: { tab: 'raw' } });
    cleared();
    expect(render().pane).toMatchObject(NOTHING);
  });

  it('forgets an image, and lets its URL go', async () => {
    await send('image/png', PNG);
    expect(render().pane.imageUrl).not.toBeNull();
    cleared();
    expect(render().pane).toMatchObject(NOTHING);
    expect(revoked).toHaveBeenCalledTimes(1);
  });

  it('stops a request on its way, and shows nothing of its answer when it comes', async () => {
    const answer = later();
    const sent = render().fetchQuery(POSITION);
    render();
    cleared();
    expect(around.sent[0].signal.aborted).toBe(true);
    answer.give(json(FEATURES));
    await sent;
    await settled();
    expect(render().pane).toMatchObject(NOTHING);
  });

  it('keeps a request of the next API, sent after it, as a request of another API sent from the request line is', async () => {
    later();
    cleared();
    void render().fetchQuery(POSITION);
    // Nothing of the clearing comes after
    await settled();
    expect(around.sent[0].signal.aborted).toBe(false);
    expect(render().pane).toMatchObject({ url: POSITION, isLoading: true });
  });
});
