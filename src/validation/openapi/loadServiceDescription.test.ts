import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import {
  capturedOfFailure, forgetServiceDescription, loadFirstServiceDescription, loadServiceDescription, NotADocumentError, openApiLinks, parseServiceDescription,
  passedOverFinding, unavailable, WebPageError, withPassedOver,
} from './loadServiceDescription';
import { causesOf } from '../causes';
import { documentChecks } from '../../overview/apiResources';
import { EDR, FEATURES1 } from '../../standards';
import { fixtureText } from './__fixtures__/servers';

vi.mock('axios', () => ({ default: { get: vi.fn(), isAxiosError: (error: unknown) => typeof error === 'object' && error !== null && 'isAxiosError' in error } }));
const get = vi.mocked(axios.get);

describe('openApiLinks', () => {
  const desc = (type?: string) => ({ rel: 'service-desc', href: `https://x.org/${type ?? 'untyped'}`, type });
  // The first, the one read unless it doesn't load
  const pickOpenApiLink = (links: Parameters<typeof openApiLinks>[0]) => openApiLinks(links)[0] ?? null;

  it('gives every candidate, best first, and of two alike the one listed first', () => {
    const links = [desc(), desc('application/json'), desc('application/vnd.aai.asyncapi+yaml;version=2.0.0'), desc('application/openapi+yaml'), { ...desc('application/json'), href: 'https://x.org/second.json' }];
    expect(openApiLinks(links).map(link => link.href))
      .toEqual(['https://x.org/application/openapi+yaml', 'https://x.org/application/json', 'https://x.org/second.json', 'https://x.org/untyped']);
    // Vedur's: a web page typed as OpenAPI JSON, then the document, typed as plain JSON
    const vedur = [
      { rel: 'service-desc', type: 'application/vnd.oai.openapi+json;version=3.1.0', href: 'https://api.vedur.is/weather/rodeo/docs', title: 'API description in HTML' },
      { rel: 'service-desc', type: 'application/json', href: 'https://api.vedur.is/weather/openapi.json', title: 'API description in JSON' },
    ];
    expect(openApiLinks(vedur).map(link => link.href)).toEqual(['https://api.vedur.is/weather/rodeo/docs', 'https://api.vedur.is/weather/openapi.json']);
  });

  it('skips AsyncAPI and prefers OpenAPI JSON (Met Office lists both)', () => {
    const links = [desc('application/vnd.aai.asyncapi+yaml;version=2.0.0'), desc('application/vnd.oai.openapi+json;version=3.0')];
    expect(pickOpenApiLink(links)?.type).toBe('application/vnd.oai.openapi+json;version=3.0');
  });

  it('ranks OpenAPI JSON over YAML over plain JSON over untyped', () => {
    expect(pickOpenApiLink([desc(), desc('application/json'), desc('application/openapi+yaml')])?.type).toBe('application/openapi+yaml');
    expect(pickOpenApiLink([desc(), desc('application/json')])?.type).toBe('application/json');
    expect(pickOpenApiLink([desc()])?.href).toBe('https://x.org/untyped');
  });

  it('picks the document over a web page among untyped links (Meteogate)', () => {
    const mg = 'https://api.meteogate.eu/eu-eumetnet-climate-observations/v1';
    const untyped = (href: string) => ({ rel: 'service-desc', href });
    expect(pickOpenApiLink([untyped(`${mg}/docs`), untyped(`${mg}/openapi.json`)])?.href).toBe(`${mg}/openapi.json`);
    expect(pickOpenApiLink([untyped('https://x.org/api.html'), untyped('https://x.org/api')])?.href).toBe('https://x.org/api');
    expect(pickOpenApiLink([untyped('https://x.org/swagger-ui/'), untyped('https://x.org/spec.yaml?f=yaml')])?.href).toBe('https://x.org/spec.yaml?f=yaml');
    // A typed link still wins, and a web page is used when it is all there is
    expect(pickOpenApiLink([untyped('https://x.org/openapi.json'), desc('application/json')])?.type).toBe('application/json');
    expect(pickOpenApiLink([untyped(`${mg}/docs`)])?.href).toBe(`${mg}/docs`);
  });

  it('accepts the OGC rel URI and ignores other links', () => {
    expect(pickOpenApiLink([{ rel: 'http://www.opengis.net/def/rel/ogc/1.0/service-desc', href: 'a', type: 'application/json' }])?.href).toBe('a');
    expect(pickOpenApiLink([{ rel: 'service-doc', href: 'b', type: 'text/html' }])).toBeNull();
    expect(pickOpenApiLink(undefined)).toBeNull();
  });
});

describe('parseServiceDescription', () => {
  it('parses JSON', async () => {
    expect(await parseServiceDescription('{"openapi":"3.1.0"}')).toEqual({ doc: { openapi: '3.1.0' }, format: 'json' });
  });

  it('parses the YAML-only MET Norway document, keeping dates as strings', async () => {
    const { doc, format } = await parseServiceDescription(fixtureText('metno-openapi.yaml'), 'application/openapi+yaml');
    expect(format).toBe('yaml');
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths as object).length).toBeGreaterThan(0);
    const { doc: dated } = await parseServiceDescription('openapi: 3.0.0\nx-date: 2026-10-05\n', 'yaml');
    expect(dated['x-date']).toBe('2026-10-05');
  });

  it('rejects text that is neither', async () => {
    await expect(parseServiceDescription('just text')).rejects.toThrow(NotADocumentError);
    // Also JSON cut short, which YAML can't read either
    await expect(parseServiceDescription('{"openapi": "3.1.0", "paths": {')).rejects.toThrow(NotADocumentError);
  });
});

describe('unavailable', () => {
  const answered = (status: number) => Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status } });
  // What axios throws where the browser gets no answer it may read: a missing CORS header, or no server at all
  const noAnswer = () => Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' });

  // The server SHALL support GET on its service-desc link, with a 200: a 404 is an error
  it('makes an error of a 404, citing the 200 EDR’s /req/core/api-definition-success asks for, and Features’ GET', () => {
    expect(unavailable(answered(404))).toMatchObject({
      severity: 'error', check: 'reach.not-found', message: 'The API definition could not be loaded (HTTP 404)', rule: [EDR.apiDefinitionSuccessA, FEATURES1.apiDefinitionOp],
    });
  });

  // Any other status than a 200 breaks success A as well
  it('makes an error of any other failure, a 400 or a 500, citing the 200 it should have been', () => {
    for (const status of [400, 500, 503]) {
      expect(unavailable(answered(status))).toMatchObject({ severity: 'error', check: 'reach.failed', message: `The API definition could not be loaded (HTTP ${status})`, rule: EDR.apiDefinitionSuccessA });
    }
  });

  // Credentials are the user's to give
  it('notes a 401 or a 403, citing nothing', () => {
    for (const status of [401, 403]) {
      expect(unavailable(answered(status))).toMatchObject({ severity: 'info', check: 'reach.auth' });
      expect(unavailable(answered(status)).rule).toBeUndefined();
    }
  });

  // EDR leaves the API definition's language to the server, so its B isn't shown broken: the server's to fix, an issue
  it('makes an issue of a web page or text that is no document, citing its content being "an API Definition document"', () => {
    expect(unavailable(new WebPageError('https://x.org/api is a web page, not an OpenAPI document'))).toMatchObject({ severity: 'warning', check: 'openapi.document', type: 'unknown', rule: EDR.apiDefinitionSuccessB });
    expect(unavailable(new NotADocumentError('The API definition is neither JSON nor YAML'))).toMatchObject({ severity: 'warning', check: 'openapi.document', type: 'unknown', rule: EDR.apiDefinitionSuccessB });
  });

  // The landing page that links it has answered: as for the load's other links, the server's to fix. DMI's forecast EDR
  // sends its API definition with no Access-Control-Allow-Origin, though its landing page and collections have one
  it('makes an issue of a request the browser got no answer to that it may read, citing cross-origin requests', () => {
    const finding = unavailable(noAnswer());
    expect(finding).toMatchObject({ severity: 'warning', check: 'reach.unreachable', type: 'network', section: 'OpenAPI', rule: [EDR.crossOrigin, FEATURES1.crossOrigin] });
    expect(finding.message).toBe('The browser got no answer it may read from the API definition\'s URL. '
      + 'The landing page did answer, so that URL most likely sends no CORS headers (Access-Control-Allow-Origin).');
  });

  it('keeps anything else that failed, which isn’t the server’s, as the app’s own', () => {
    expect(unavailable(new Error('Failed to fetch dynamically imported module'))).toMatchObject({ check: 'app.not-checked', source: 'app', severity: 'info', section: 'OpenAPI' });
  });
});

describe('loadServiceDescription', () => {
  beforeEach(() => get.mockReset());

  it('fetches once per URL, shares concurrent requests, and reports format and size', async () => {
    get.mockResolvedValue({ data: '{"openapi":"3.0.3","paths":{}}', headers: { 'content-type': 'application/json' } });
    const [a, b] = await Promise.all([loadServiceDescription('https://a.org/api'), loadServiceDescription('https://a.org/api')]);
    expect(a).toBe(b);
    expect(a).toMatchObject({ url: 'https://a.org/api', format: 'json', version: '3.0.3', bytes: 30 });
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][1]).toMatchObject({ responseType: 'text', headers: { Accept: expect.stringContaining('openapi+json') } });
  });

  it('does not cache failures', async () => {
    get.mockRejectedValueOnce(new Error('offline'));
    await expect(loadServiceDescription('https://b.org/api')).rejects.toThrow('offline');
    get.mockResolvedValueOnce({ data: '{"openapi":"3.1.0"}', headers: {} });
    await expect(loadServiceDescription('https://b.org/api')).resolves.toMatchObject({ version: '3.1.0' });
  });

  it('rejects a web page with a message saying so, not parser output (Meteogate /docs)', async () => {
    get.mockResolvedValueOnce({ data: '<!DOCTYPE html>\n<html><head><title>Swagger UI</title></head></html>', headers: { 'content-type': 'text/html; charset=utf-8' } });
    const loading = loadServiceDescription('https://d.org/docs');
    await expect(loading).rejects.toThrow(new WebPageError('https://d.org/docs is a web page, not an OpenAPI document'));
    await expect(loading).rejects.toBeInstanceOf(WebPageError);
    // Also without a content type
    get.mockResolvedValueOnce({ data: '  <html><body>docs</body></html>', headers: {} });
    await expect(loadServiceDescription('https://d.org/docs2')).rejects.toBeInstanceOf(WebPageError);
  });

  it('adds auth: API key in the URL, bearer token as a header', async () => {
    get.mockResolvedValue({ data: '{}', headers: {} });
    await loadServiceDescription('https://c.org/api', { apiKey: 'k', apiKeyParam: 'key', bearerToken: 't' });
    expect(get.mock.calls[0][0]).toBe('https://c.org/api?key=k');
    expect(get.mock.calls[0][1]).toMatchObject({ headers: { Authorization: 'Bearer t' } });
  });
});

// Vedur's landing page links its Swagger UI page first, typed as OpenAPI JSON, and its document second
const VEDUR = 'https://api.vedur.is/weather';
const PAGE = { rel: 'service-desc', type: 'application/vnd.oai.openapi+json;version=3.1.0', href: `${VEDUR}/rodeo/docs`, title: 'API description in HTML' };
const DOCUMENT = { rel: 'service-desc', type: 'application/json', href: `${VEDUR}/openapi.json`, title: 'API description in JSON' };
const answered = (status: number) => Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status } });
const noAnswer = () => Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' });
const html = { data: '<!DOCTYPE html><html><head><title>Swagger UI</title></head></html>', headers: { 'content-type': 'text/html' } };
const openapi = { data: '{"openapi":"3.1.0","paths":{}}', headers: { 'content-type': 'application/json' } };
const noCredentials = () => undefined;

describe('loadFirstServiceDescription', () => {
  beforeEach(() => {
    get.mockReset();
    [PAGE, DOCUMENT].forEach(link => forgetServiceDescription(link.href));
  });
  const answers = (...results: unknown[]) => results.forEach(result => (result instanceof Error ? get.mockRejectedValueOnce(result) : get.mockResolvedValueOnce(result)));

  it('reads the next link where the first answers with a web page, and says which it passed over and why', async () => {
    answers(html, openapi);
    const { link, description, passedOver } = await loadFirstServiceDescription([PAGE, DOCUMENT], noCredentials);
    expect(link).toBe(DOCUMENT);
    expect(description).toMatchObject({ url: DOCUMENT.href, version: '3.1.0' });
    expect(passedOver).toHaveLength(1);
    expect(passedOver[0].link).toBe(PAGE);
    expect(passedOver[0].error).toBeInstanceOf(WebPageError);
  });

  it('reads the next link after a 404, and after no answer', async () => {
    answers(answered(404), openapi);
    expect((await loadFirstServiceDescription([PAGE, DOCUMENT], noCredentials)).link).toBe(DOCUMENT);
    forgetServiceDescription(DOCUMENT.href);
    answers(noAnswer(), openapi);
    const { link, passedOver } = await loadFirstServiceDescription([PAGE, DOCUMENT], noCredentials);
    expect(link).toBe(DOCUMENT);
    expect(unavailable(passedOver[0].error).check).toBe('reach.unreachable');
  });

  it('asks only for the first where it loads: two that work are allowed', async () => {
    answers(openapi);
    const { link, passedOver } = await loadFirstServiceDescription([DOCUMENT, PAGE], noCredentials);
    expect(link).toBe(DOCUMENT);
    expect(passedOver).toEqual([]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('fails as the first link failed where none loads', async () => {
    answers(html, answered(404));
    const failure = await loadFirstServiceDescription([PAGE, DOCUMENT], noCredentials).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WebPageError);
    expect(unavailable(failure)).toMatchObject({ check: 'openapi.document', severity: 'warning' });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('asks each link with its own credentials', async () => {
    answers(html, openapi);
    await loadFirstServiceDescription([PAGE, DOCUMENT], url => (url === DOCUMENT.href ? { bearerToken: 't' } : undefined));
    expect(get.mock.calls[0][1]?.headers).not.toHaveProperty('Authorization');
    expect(get.mock.calls[1][1]).toMatchObject({ headers: { Authorization: 'Bearer t' } });
  });
});

describe('passedOverFinding', () => {
  it('says the landing page links a web page as its API definition, and where it was read from instead (Vedur)', () => {
    expect(passedOverFinding({ link: PAGE, error: new WebPageError(`${PAGE.href} is a web page, not an OpenAPI document`) }, DOCUMENT, 2)).toEqual({
      message: 'The landing page links 2 API definitions (service-desc). /weather/rodeo/docs, typed application/vnd.oai.openapi+json;version=3.1.0, answers with a web page, '
        + 'so the definition was read from /weather/openapi.json. A page for people is linked as service-doc, typed text/html.',
      section: 'landing page',
      check: 'landing.service-desc',
      severity: 'warning',
      type: 'unknown',
      rule: EDR.apiDefinitionSuccessB,
    });
  });

  it('rates each failure as it would be on its own: a 404 or a 500 an error, no answer an issue, credentials a note', () => {
    const of = (error: unknown) => passedOverFinding({ link: PAGE, error }, DOCUMENT, 2)!;
    expect(of(answered(404))).toMatchObject({ severity: 'error', check: 'landing.service-desc', rule: [EDR.apiDefinitionSuccessA, FEATURES1.apiDefinitionOp] });
    expect(of(answered(404)).message).toContain('/weather/rodeo/docs, typed application/vnd.oai.openapi+json;version=3.1.0, answers with HTTP 404, so the definition was read from /weather/openapi.json.');
    expect(of(answered(500))).toMatchObject({ severity: 'error', rule: EDR.apiDefinitionSuccessA });
    expect(of(noAnswer())).toMatchObject({ severity: 'warning', rule: [EDR.crossOrigin, FEATURES1.crossOrigin] });
    expect(of(noAnswer()).message).toContain('gives the browser no answer it may read, most likely for want of CORS headers (Access-Control-Allow-Origin)');
    expect(of(answered(401))).toMatchObject({ severity: 'info', message: expect.stringContaining('asks for credentials (HTTP 401)') });
    expect(of(new NotADocumentError('The API definition is neither JSON nor YAML')).message).toContain('answers with neither JSON nor YAML');
    // Anything else is the app's own, and says nothing of the link
    expect(of(new Error('boom'))).toBeNull();
  });

  it('names a link on another host whole, and leaves out a type it lacks', () => {
    const elsewhere = { rel: 'service-desc', href: 'https://docs.example/openapi.yaml' };
    expect(passedOverFinding({ link: { rel: 'service-desc', href: `${VEDUR}/api` }, error: answered(404) }, elsewhere, 3)!.message)
      .toBe(`The landing page links 3 API definitions (service-desc). ${VEDUR}/api answers with HTTP 404, so the definition was read from https://docs.example/openapi.yaml.`);
  });

  // Where the fix goes: the landing page, which links it. The API definition read is checked as any other
  it('counts on the landing page, and leaves the API definition checked', () => {
    const finding = passedOverFinding({ link: PAGE, error: new WebPageError('a web page') }, DOCUMENT, 2)!;
    const causes = causesOf([finding]);
    expect(causes.map(cause => cause.document)).toEqual(['landingPage']);
    expect(documentChecks(causes, 'landingPage')).toMatchObject({ counts: { problems: 1, errors: 0 }, checked: true });
    expect(documentChecks(causes, 'openApi')).toMatchObject({ counts: { problems: 0 }, checked: true });
  });
});

describe('withPassedOver', () => {
  const finding = passedOverFinding({ link: PAGE, error: new WebPageError('a web page') }, DOCUMENT, 2)!;

  it('adds the findings, in place of any before, and says the service is no longer valid', () => {
    const result = { isValid: true, errors: [{ message: 'fyi', severity: 'info' as const }] };
    const once = withPassedOver(result, [finding]);
    expect(once).toMatchObject({ isValid: false, errors: [{ message: 'fyi' }, finding] });
    expect(withPassedOver(once, [finding]).errors).toHaveLength(2);
    expect(withPassedOver(once, [])).toMatchObject({ isValid: true, errors: [{ message: 'fyi' }] });
  });

  it('leaves the result as it was where there are none, before or now', () => {
    const result = { isValid: false, errors: null };
    expect(withPassedOver(result, [])).toBe(result);
  });
});

describe('what a service description keeps of its request', () => {
  beforeEach(() => get.mockReset());

  it('keeps the text as it came, with its status and size', async () => {
    const text = '{ "openapi":   "3.0.3", "paths": {} }';
    get.mockResolvedValueOnce({ data: text, status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' }, request: { responseText: text } });
    const { captured } = await loadServiceDescription('https://capture.example/api');
    expect(captured.text).toBe(text);
    expect(captured.url).toBe('https://capture.example/api');
    expect(captured.response?.status).toBe(200);
    expect(captured.response?.sizeBytes).toBe(text.length);
    expect(captured.response?.contentType).toBe('application/json');
  });

  it('keeps what came back when it was an error', async () => {
    const answer = { data: 'Nope', status: 500, statusText: 'Oops', headers: {}, request: { responseText: 'Nope' } };
    get.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 500'), { response: answer }));
    const failure = await loadServiceDescription('https://capture.example/broken').catch((error: unknown) => error);
    expect(capturedOfFailure(failure)?.response?.status).toBe(500);
    expect(capturedOfFailure(failure)?.text).toBe('Nope');
  });

  it('keeps what came back when it was a web page, and it stays out of logs', async () => {
    const page = '<!doctype html><html></html>';
    get.mockResolvedValueOnce({ data: page, status: 200, statusText: 'OK', headers: { 'content-type': 'text/html' }, request: { responseText: page } });
    const failure = await loadServiceDescription('https://capture.example/page').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WebPageError);
    expect(capturedOfFailure(failure)?.text).toBe(page);
    expect(Object.keys(failure as object)).not.toContain('captured');
  });

  it('says when no response came', async () => {
    get.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }));
    const failure = await loadServiceDescription('https://capture.example/gone').catch((error: unknown) => error);
    expect(capturedOfFailure(failure)?.response).toBeNull();
    expect(capturedOfFailure(failure)?.failure).toMatch(/^Network error/);
  });

  it('has nothing for an error that is not from it', () => {
    expect(capturedOfFailure(new Error('x'))).toBeNull();
    expect(capturedOfFailure(null)).toBeNull();
  });

  it('asks again once it is forgotten, and not before', async () => {
    const text = '{"openapi":"3.0.3","paths":{}}';
    get.mockResolvedValue({ data: text, status: 200, statusText: 'OK', headers: {}, request: { responseText: text } });
    const url = 'https://capture.example/again';
    await loadServiceDescription(url);
    await loadServiceDescription(url);
    expect(get).toHaveBeenCalledTimes(1);
    forgetServiceDescription(url);
    await loadServiceDescription(url);
    expect(get).toHaveBeenCalledTimes(2);
  });
});

