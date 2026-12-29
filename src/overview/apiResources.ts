import type { CapturedLoad, CapturedResponse } from '../api/capture';
import type { OpenApiState } from '../contexts/OpenApiContext';
import type { ValidationError, ValidationResult } from '../types/api';
import { formatBytes, formatDuration } from '../utils/formatResponse';
import { causesOf, type Cause, type CauseDocument } from '../validation/causes';
import { tallyCauses, type Tally } from '../validation/severity';

export type ApiResourceKey = 'landingPage' | 'conformance' | 'openApi' | 'collections';
// A document a finding can be about: one of the API's resources, or a collection's locations
export type FindingDocument = ApiResourceKey | 'locations';

// One of the things an API is loaded from, and what came back for it
export interface ApiResource {
  key: ApiResourceKey;
  name: string;
  // Under the API, without the query. Null until it's known
  path: string | null;
  // What the status said, null if no response came or none was asked for
  status: number | null;
  // Time, size and what it holds, as far as they're known
  facts: string[];
  // Its causes, counted. Null until it's been checked
  issues: Tally | null;
  // What's going on instead of, or as well as, the above
  note: string | null;
  // What's opened from it. Null if there's nothing to show yet
  captured: CapturedResponse | null;
  findings: ValidationError[];
  schemaName: string | null;
}

export interface ApiResourceInputs {
  apiUrl: string;
  loading: boolean;
  captured: CapturedLoad;
  conformsTo: string[] | null;
  collectionCount: number;
  openApi: Pick<OpenApiState, 'status' | 'url' | 'description' | 'captured'>;
  validation: ValidationResult;
}

// Where it is under the API. Anywhere else, it says so
export function resourcePath(url: string, apiUrl: string): string {
  try {
    const target = new URL(url);
    const api = new URL(apiUrl);
    if (target.host !== api.host) return `${target.host}${target.pathname}`;
    const base = api.pathname.replace(/\/+$/, '');
    const path = target.pathname.replace(/\/+$/, '');
    if (path === base) return '/';
    return base && path.startsWith(`${base}/`) ? path.slice(base.length) : path;
  } catch {
    return url;
  }
}

// The document a cause counts on: where its fix goes, as causesOf has it, so that a link the landing page lacks counts on
// the landing page. A collection's entry is the list's. Null for a document no load has: a collection's own, a response
const COUNTED_ON: Partial<Record<CauseDocument, FindingDocument>> = {
  landingPage: 'landingPage',
  conformance: 'conformance',
  openApi: 'openApi',
  collections: 'collections',
  collectionEntry: 'collections',
  locations: 'locations',
};
export const documentOf = (cause: Cause): FindingDocument | null => COUNTED_ON[cause.document] ?? null;

// How one document stands, as the strip and the popover say it
export interface DocumentChecks {
  causes: Cause[];
  counts: Tally;
  // Whether something ran: not where its own request failed or got no document back, whatever else is said of it, nor
  // where the only thing said of it is the app's own, such as a check that threw, and nothing was found against the server
  checked: boolean;
}

// A schema the app couldn't load, said once for the load with no document of its own, leaves each of the load's
// documents unchecked
const LOAD_DOCUMENTS: readonly FindingDocument[] = ['landingPage', 'conformance', 'collections'];
const noSchemaForTheLoad = (cause: Cause) => cause.check === 'app.no-schema' && cause.findings.every(finding => !finding.section);
// A request of the document's own that failed, or that got something other than a document back
const requestFailed = (cause: Cause) => !!cause.check && (cause.check.startsWith('reach.') || cause.check === 'openapi.document');

// A load that failed, which leaves no collections to list: the landing page's or the list's own request got no good
// answer, or the list came without a collections array
export const loadFailed = (cause: Cause) => cause.check === 'collections.list'
  || (!!cause.check?.startsWith('reach.') && (cause.document === 'landingPage' || cause.document === 'collections'));

export function documentChecks(causes: readonly Cause[], document: FindingDocument): DocumentChecks {
  const about = causes.filter(cause => documentOf(cause) === document);
  const counts = tallyCauses(about);
  const appOnly = about.some(cause => cause.severity === 'app') || (LOAD_DOCUMENTS.includes(document) && causes.some(noSchemaForTheLoad));
  return { causes: about, counts, checked: !about.some(requestFailed) && (counts.problems > 0 || !appOnly) };
}

// The findings of a document's causes, in the order they were found, for its Checks to list and Raw to mark
const findingsOfCauses = (findings: readonly ValidationError[] | null, causes: readonly Cause[]): ValidationError[] => {
  const of = new Set(causes.flatMap(cause => cause.findings));
  return (findings ?? []).filter(finding => of.has(finding));
};

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export const schemaNames = (results: { schema: string }[] | undefined) => (results && results.length > 0 ? results.map(result => result.schema).join(', ') : null);

function answerFacts(capture: CapturedResponse | null | undefined, withSize: boolean): string[] {
  if (!capture?.response) return [];
  const { timeMs, sizeBytes } = capture.response;
  return withSize ? [formatDuration(timeMs), formatBytes(sizeBytes)] : [formatDuration(timeMs)];
}

const answered = (capture: CapturedResponse | null | undefined) => capture?.response != null && capture.response.status >= 200 && capture.response.status < 300;

// A document the load didn't come to wasn't checked
const noteOf = (capture: CapturedResponse | null | undefined, inputs: ApiResourceInputs): string | null => {
  if (inputs.loading) return 'loading';
  if (!capture) return 'not checked';
  return capture.response ? null : 'no response';
};

export function apiResources(inputs: ApiResourceInputs): ApiResource[] {
  const { apiUrl, captured, conformsTo, collectionCount, openApi, validation } = inputs;
  // Locations are a collection's, not the API's, so they're on none of these
  const causes = causesOf(validation.errors);
  const known = new Map<ApiResourceKey, DocumentChecks>();
  const checksOf = (key: ApiResourceKey) => known.get(key) ?? known.set(key, documentChecks(causes, key)).get(key)!;
  const findingsOf = (key: ApiResourceKey) => findingsOfCauses(validation.errors, checksOf(key).causes);
  // Also where no response came or nothing was asked for: a request that failed, or a link the landing page lacks, is
  // a cause like any other, which the badge counts, also where it leaves its document not checked. A check that
  // couldn't run, the app's own fault, with nothing found against the server: not checked, as the popover says, rather
  // than nothing found
  const issuesOf = (key: ApiResourceKey) => {
    const { checked, counts } = checksOf(key);
    return inputs.loading || (!checked && counts.problems === 0) ? null : counts;
  };
  // Not checked, rather than why, which its cause says: no response, or not a document
  const notedOf = (key: ApiResourceKey, note: string | null) => (note === 'loading' || note === 'checking' || checksOf(key).checked ? note : 'not checked');
  const pathOf = (capture: CapturedResponse | null | undefined) => (capture ? resourcePath(capture.url, apiUrl) : null);

  const landing = captured.landingPage;
  const conformance = captured.conformance;
  const collections = captured.collections;

  const paths = openApi.description?.doc.paths;
  const pathCount = paths && typeof paths === 'object' ? Object.keys(paths).length : 0;
  const openApiCapture = openApi.captured;
  // The check waits for the collections, so with none it never comes. It's over once it has reported
  const checking = openApi.status === 'ready' && collectionCount > 0 && !validation.openApiValidation;
  const openApiNote = inputs.loading || openApi.status === 'loading' ? 'loading'
    // Whether it links one is only known from a landing page
    : openApi.status === 'none' ? (answered(landing) ? 'not linked' : 'not checked')
      : checking ? 'checking'
        : openApiCapture && !openApiCapture.response ? 'no response'
          : openApi.status === 'error' && answered(openApiCapture) ? 'not a document'
            : null;

  return [
    {
      key: 'landingPage',
      name: 'Landing page',
      path: pathOf(landing),
      status: landing?.response?.status ?? null,
      facts: answerFacts(landing, true),
      issues: issuesOf('landingPage'),
      note: notedOf('landingPage', noteOf(landing, inputs)),
      captured: landing ?? null,
      findings: findingsOf('landingPage'),
      schemaName: schemaNames(validation.landingPageValidation?.schemaResults),
    },
    {
      key: 'conformance',
      name: 'Conformance',
      path: pathOf(conformance),
      status: conformance?.response?.status ?? null,
      facts: [...answerFacts(conformance, false), ...(answered(conformance) && conformsTo ? [plural(conformsTo.length, 'class', 'classes')] : [])],
      issues: issuesOf('conformance'),
      note: notedOf('conformance', noteOf(conformance, inputs)),
      captured: conformance ?? null,
      findings: findingsOf('conformance'),
      schemaName: schemaNames(validation.conformanceValidation?.schemaResults),
    },
    {
      key: 'openApi',
      name: 'API definition',
      path: openApi.url ? resourcePath(openApi.url, apiUrl) : null,
      status: openApiCapture?.response?.status ?? null,
      facts: [...answerFacts(openApiCapture, true), ...(openApi.status === 'ready' ? [plural(pathCount, 'path')] : [])],
      issues: checking || openApi.status === 'loading' ? null : issuesOf('openApi'),
      note: notedOf('openApi', openApiNote),
      captured: openApiCapture,
      findings: findingsOf('openApi'),
      schemaName: schemaNames(validation.openApiValidation?.schemaResults),
    },
    {
      key: 'collections',
      name: 'Collections',
      path: pathOf(collections),
      status: collections?.response?.status ?? null,
      facts: [...answerFacts(collections, false), ...(answered(collections) ? [String(collectionCount)] : [])],
      issues: issuesOf('collections'),
      note: notedOf('collections', noteOf(collections, inputs)),
      captured: collections ?? null,
      findings: findingsOf('collections'),
      schemaName: schemaNames(validation.collectionsValidation?.schemaResults),
    },
  ];
}
