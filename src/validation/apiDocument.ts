import SchemaValidator from '../SchemaValidator';
import type { QueryResultValidation } from '../QueryResultValidator';
import { entryFieldFindings } from '../collectionFieldChecks';
import { belongsToApi } from '../hooks/useCitedEdr';
import { resourcePath } from '../overview/apiResources';
import type { Citation, ValidationError } from '../types/api';
import { isProblem } from './severity';

// One of the loaded API's own documents: its landing page, its conformance declaration, its list of collections, or a
// collection's own document, /collections/{collectionId}. Known by its path under the API, as what was asked for is
// what's checked, not by a link's rel
export type ApiDocument =
  | { kind: 'landingPage' }
  | { kind: 'conformance' }
  | { kind: 'collections' }
  | { kind: 'collection'; id: string };

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

// Which of the loaded API's documents a URL asks for, if any. Null for a URL of another API, and for anything else of
// this one: a collection's items, its queries, an instance
export function apiDocumentOf(url: string, apiUrl: string | null | undefined): ApiDocument | null {
  if (!apiUrl || !belongsToApi(url, apiUrl)) return null;
  const segments = resourcePath(url, apiUrl).split('/').filter(Boolean).map(decoded);
  if (segments.length === 0) return { kind: 'landingPage' };
  if (segments.length === 1 && segments[0] === 'conformance') return { kind: 'conformance' };
  if (segments[0] !== 'collections') return null;
  if (segments.length === 1) return { kind: 'collections' };
  return segments.length === 2 ? { kind: 'collection', id: segments[1] } : null;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// Each kind's check, by the schemas the API's load loaded for the standards it declares, and the rule of each
const CHECKS = {
  landingPage: { validate: (validator: SchemaValidator, json: unknown) => validator.validateLandingPage(json), rules: 'landingPage' },
  conformance: { validate: (validator: SchemaValidator, json: unknown) => validator.validateConformance(json), rules: 'conformance' },
  collections: { validate: (validator: SchemaValidator, json: unknown) => validator.validateCollections(json), rules: 'collections' },
  collection: { validate: (validator: SchemaValidator, json: unknown) => validator.validateCollection(json), rules: 'collection' },
} as const;

// The entries of a list of collections, as the load reads them: its collections array, or a list that's an array itself
const entriesOf = (json: unknown): readonly unknown[] | null => (Array.isArray(json) ? json
  : json && typeof json === 'object' && Array.isArray((json as { collections?: unknown }).collections) ? (json as { collections: unknown[] }).collections : null);

// One of the API's documents, as sent from the request line, against the schemas its load checks it with: those of the
// standards the API declares, its findings rated as the load rates them. The entries of /collections have their fields
// checked as the load checks them, as their standards declared (conformsTo) ask, where the schemas haven't found the
// fault already. A collection's own document is held to what its entry in the list is. A body that isn't JSON has no
// schema to check
export async function validateApiDocument(document: ApiDocument, text: string, conformsTo?: readonly string[] | null): Promise<QueryResultValidation> {
  const json = parsed(text);
  if (json === undefined) return { matched: false };
  const validator = SchemaValidator.getInstance();
  const check = CHECKS[document.kind];
  const { valid: schemasValid, errors: found, schemaResults } = await check.validate(validator, json);
  const entries = document.kind === 'collections' ? entriesOf(json) : null;
  const fields = entries ? entryFieldFindings(entries, conformsTo, found) : [];
  const errors: ValidationError[] | null = fields.length > 0 ? [...(found ?? []), ...fields] : found;
  const valid = schemasValid && !fields.some(isProblem);
  const schemas = (schemaResults ?? []).map(result => result.schema);
  if (schemas.length === 0 && !errors?.length) return { matched: false };
  // What the schemas rest on: the one rule where they rest on the same, as their findings do, else every one of them
  const rules = [...new Set(schemas.map(schema => validator.ruleOf(schema, check.rules)).filter(rule => rule !== undefined))];
  const schemaRule: Citation | readonly Citation[] | undefined = rules.length === 1 ? rules[0] : rules.length > 1 ? rules.flat() : undefined;
  return {
    matched: true,
    ...(schemas.length > 0 ? { schemaName: schemas.join(', ') } : {}),
    valid,
    errors: errors ?? [],
    ...(schemaRule ? { schemaRule } : {}),
  };
}
