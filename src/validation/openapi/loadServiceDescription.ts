import axios from 'axios';
import { capturedGet, type CapturedResponse } from '../../api/capture';
import { crossOrigin, EDR, FEATURES1 } from '../../standards';
import type { AuthCredentials, CheckedFinding, Link } from '../../types/api';
import { appFault } from '../severity';

// The server's API definition (service-desc), parsed
export interface ServiceDescription {
  url: string;
  doc: Record<string, unknown>;
  format: 'json' | 'yaml';
  bytes: number;
  version: string; // the document's `openapi` field, '' if missing
  // What its request got back, as it came
  captured: CapturedResponse;
}

const SERVICE_DESC_RELS = ['service-desc', 'http://www.opengis.net/def/rel/ogc/1.0/service-desc'];

// An untyped link's href hints at what it is. Meteogate's climate observations list two untyped
// service-desc links, the Swagger UI page /docs first and /openapi.json second.
function untypedRank(href: unknown): number {
  const path = (typeof href === 'string' ? href : '').split(/[?#]/)[0].toLowerCase();
  if (/\.(json|ya?ml)$|openapi/.test(path)) return 1;
  if (/\.html?$|\/docs\/?$|swagger-ui|redoc/.test(path)) return 0.5;
  return 0.75;
}

// Rank a service-desc link by media type: OpenAPI JSON first, then YAML, plain JSON, untyped.
// AsyncAPI and other non-OpenAPI descriptions are skipped.
function linkRank(link: Link): number {
  const type = (link.type ?? '').toLowerCase();
  if (type.includes('asyncapi')) return -1;
  if (type.includes('openapi') && type.includes('json')) return 4;
  if (type.includes('openapi')) return 3;
  if (type.includes('json')) return 2;
  if (type.includes('yaml')) return 1;
  return type === '' ? untypedRank(link.href) : 0;
}

// A service-desc link that answers with a web page (a Swagger UI or ReDoc page) instead of a document
export class WebPageError extends Error {}

// A description that parses as neither JSON nor YAML's object
export class NotADocumentError extends Error {}

// Why the API definition couldn't be loaded, and how much that counts against the server. A description that can't be
// loaded isn't a flaw in the document, but its link is the landing page's, which has answered by then: as for the load's
// other links, a request the browser gets no answer to that it may read is the server's to fix, an issue, most likely a
// URL that sends no CORS headers, which EDR's Recommendation 3 and Features Part 1's /rec/core/cross-origin A ask for.
// A 404 breaks EDR's /req/core/api-definition-op A, "The server SHALL support the HTTP GET operation on all links from
// the landing page which have the relation type service-desc", and its success A, a 200: an error, as any other HTTP
// failure breaks success A. Credentials asked for are the user's to give, a note. A web page, or a text that's neither
// JSON nor YAML, is the server's to fix, but no SHALL says so: EDR leaves the API definition's language to the server
// ("Other API definition languages may be used along with, or instead of OpenAPI"), so its B, "The content of that
// response SHALL be an API Definition document", isn't shown broken: an issue. Anything else that failed is the app's
// own. What was checked is a request's, as for the landing page, but for a document that isn't one
export function unavailable(error: unknown): CheckedFinding {
  const about = { section: 'OpenAPI', schema: 'OpenAPI', keyword: 'unavailable' };
  if (error instanceof WebPageError || error instanceof NotADocumentError) {
    return { ...about, message: `The API definition could not be loaded (${error.message})`, check: 'openapi.document', severity: 'warning', type: 'unknown', rule: EDR.apiDefinitionSuccessB };
  }
  if (!axios.isAxiosError(error)) {
    return appFault(`The API definition could not be loaded (${error instanceof Error ? error.message : 'unknown error'})`, { ...about, type: 'unknown', check: 'app.not-checked' });
  }
  const status = error.response?.status;
  if (!status) {
    return {
      ...about,
      message: 'The browser got no answer it may read from the API definition\'s URL. The landing page did answer, so that URL most likely sends no CORS headers (Access-Control-Allow-Origin).',
      check: 'reach.unreachable', severity: 'warning', type: 'network', rule: crossOrigin(),
    };
  }
  const failed = { ...about, message: `The API definition could not be loaded (HTTP ${status})`, type: 'unknown' as const };
  if (status === 404) return { ...failed, check: 'reach.not-found', severity: 'error', rule: [EDR.apiDefinitionSuccessA, FEATURES1.apiDefinitionOp] };
  if (status === 401 || status === 403) return { ...failed, check: 'reach.auth', severity: 'info' };
  return { ...failed, check: 'reach.failed', severity: 'error', rule: EDR.apiDefinitionSuccessA };
}

export function pickOpenApiLink(links: Link[] | undefined): Link | null {
  const candidates = (links ?? []).filter(link => SERVICE_DESC_RELS.includes(link.rel ?? '') && linkRank(link) > 0);
  return candidates.reduce<Link | null>((best, link) => (!best || linkRank(link) > linkRank(best) ? link : best), null);
}

// Parse a fetched description: JSON first, then YAML (CORE_SCHEMA keeps dates as strings)
export async function parseServiceDescription(text: string, hint?: string): Promise<{ doc: Record<string, unknown>; format: 'json' | 'yaml' }> {
  if (!/ya?ml/i.test(hint ?? '')) {
    try {
      return { doc: JSON.parse(text), format: 'json' };
    } catch {
      // not JSON, try YAML below
    }
  }
  const yaml = await import('js-yaml');
  const neither = () => new NotADocumentError('The API definition is neither JSON nor YAML');
  let doc: unknown;
  try {
    doc = yaml.load(text, { schema: yaml.CORE_SCHEMA });
  } catch {
    throw neither();
  }
  if (!doc || typeof doc !== 'object') throw neither();
  return { doc: doc as Record<string, unknown>, format: 'yaml' };
}

const MAX_CACHED = 4;
const cache = new Map<string, Promise<ServiceDescription>>();

async function fetchServiceDescription(url: string, auth?: AuthCredentials): Promise<ServiceDescription> {
  const asked: { capture: CapturedResponse | null } = { capture: null };
  try {
    const response = await capturedGet<string>(url, auth, undefined, capture => { asked.capture = capture; }, {
      responseType: 'text',
      transformResponse: data => data,
      headers: { Accept: 'application/vnd.oai.openapi+json, application/json;q=0.9, application/yaml;q=0.8, */*;q=0.5' },
    });
    const text = String(response.data ?? '');
    const contentType = String(response.headers['content-type'] ?? '');
    if (/text\/html/i.test(contentType) || /^\s*<(!doctype html|html)/i.test(text)) {
      throw new WebPageError(`${url} is a web page, not an OpenAPI document`);
    }
    const { doc, format } = await parseServiceDescription(text, contentType);
    return { url, doc, format, bytes: text.length, version: typeof doc.openapi === 'string' ? doc.openapi : '', captured: asked.capture! };
  } catch (error) {
    // Whatever came back is still worth showing, also when it isn't a document. Not enumerable, so that it stays out of logs
    throw Object.defineProperty(error as object, 'captured', { value: asked.capture });
  }
}

// What came back for a description that couldn't be loaded
export const capturedOfFailure = (error: unknown): CapturedResponse | null => (error as { captured?: CapturedResponse | null } | null)?.captured ?? null;

// Fetch and parse a service description, cached per URL (documents reach 1 MB). Concurrent
// requests for the same URL share one fetch, so it takes no abort signal: a caller that no longer
// needs the result ignores it, and the document stays cached. A failed fetch isn't cached.
export function loadServiceDescription(url: string, auth?: AuthCredentials): Promise<ServiceDescription> {
  const cached = cache.get(url);
  if (cached) return cached;
  const pending = fetchServiceDescription(url, auth);
  cache.set(url, pending);
  pending.catch(() => cache.delete(url));
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
  return pending;
}

// So that the next load asks again: the document may have changed
export function forgetServiceDescription(url: string): void {
  cache.delete(url);
}

