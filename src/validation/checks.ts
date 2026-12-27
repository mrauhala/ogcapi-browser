// What a finding checked, as a stable id, so that findings can be grouped and counted by what was checked rather than by
// their wording. Every id is listed here. A finding's member, where it has one, is what the check found at fault: the
// property a schema's required finds missing, or the parameter the API definition's lint is about

// The keywords AJV reports a failure under: JSON Schema's (draft-07, 2019-09 and 2020-12), and ajv-formats' limits. A
// schema's finding is schema.<keyword>
export const SCHEMA_KEYWORDS = [
  'type', 'required', 'additionalProperties', 'unevaluatedProperties', 'format', 'enum', 'const', 'pattern',
  'multipleOf', 'maximum', 'minimum', 'exclusiveMaximum', 'exclusiveMinimum', 'maxLength', 'minLength',
  'items', 'additionalItems', 'unevaluatedItems', 'maxItems', 'minItems', 'uniqueItems', 'contains', 'minContains', 'maxContains',
  'maxProperties', 'minProperties', 'dependencies', 'dependentRequired', 'propertyNames',
  'if', 'not', 'oneOf', 'anyOf', 'discriminator',
  'formatMaximum', 'formatMinimum', 'formatExclusiveMaximum', 'formatExclusiveMinimum',
] as const;
type SchemaKeyword = typeof SCHEMA_KEYWORDS[number];

// The API definition against EDR and the collections it describes (lintEdr.ts), by its findings' keyword: openapi.<keyword>
export const LINT_KEYWORDS = [
  'broken-ref', 'schema-items-without-array', 'unit-not-string', 'missing-operation', 'servers-mismatch',
  'edr-required-undeclared', 'edr-required-optional', 'required-beyond-edr', 'f-undeclared', 'enum-vs-metadata', 'enum-case',
] as const;
export type LintKeyword = typeof LINT_KEYWORDS[number];

// A collection's fields, as collectionFieldChecks.tsx checks them, by the name each is shown under
export const FIELD_CHECKS = {
  ID: 'fields.id',
  TITLE: 'fields.title',
  DESCRIPTION: 'fields.description',
  KEYWORDS: 'fields.keywords',
  LINKS: 'fields.links',
  EXTENT: 'fields.extent',
  DATA_QUERIES: 'fields.data_queries',
  CRS: 'fields.crs',
  OUTPUT_FORMATS: 'fields.output_formats',
  PARAMETER_NAMES: 'fields.parameter_names',
  TYPE: 'fields.type',
  ITEMS: 'fields.items',
  MAP: 'fields.map',
  'MAP TILESETS': 'fields.map-tilesets',
} as const;
export type FieldName = keyof typeof FIELD_CHECKS;

// The rest, each by what it checks
const OWN_CHECKS = [
  // A schema keyword AJV may add that isn't listed above, and a schema of false, which AJV names "false schema"
  'schema.other', 'schema.false-schema',
  // The landing page: at {root}/, linking its collections as data, one URL as data, its conformance declaration, that
  // as conformance rather than data, and no API definition (service-desc) that doesn't load where another does
  'landing.root', 'landing.data-link', 'landing.data-link-count', 'landing.conformance-link', 'landing.conformance-rel',
  'landing.service-desc',
  // The collections: a "collections" array where the data link leads, and hrefs that don't add their path after the
  // collections request's query
  'collections.list', 'collections.hrefs',
  // A document asked for: answering a browser's cross-origin request, at all, not with a 404, without credentials, or
  // otherwise as asked
  'reach.cors', 'reach.unreachable', 'reach.not-found', 'reach.auth', 'reach.failed',
  // The conformance classes declared under a standard the app checks: only major.minor in a class, a conformance class
  // (/conf/) and not a requirements class (/req/), and a class's form
  'conformance.class-version', 'conformance.class-kind', 'conformance.class-uri',
  // The API definition: an OpenAPI version the app validates, and a document where its link leads, not a web page
  'openapi.version', 'openapi.document',
  // A collection's fields: the parts of its extent, and whether it's served under a standard the app checks
  'fields.extent-spatial', 'fields.extent-bbox', 'fields.extent-temporal', 'fields.extent-vertical', 'fields.standard',
  // A collection's own document against its entry in the list: an entry to compare with, each field the same (the field
  // its member), each of the list's links here, and the fields only here
  'listing.entry', 'listing.field', 'listing.links', 'listing.extra',
  // The app's own: a notice of its own, a check that threw, a schema it couldn't load, a class version it doesn't know,
  // and a list it cut short
  'app.fault', 'app.not-checked', 'app.no-schema', 'app.class-version', 'app.truncated',
] as const;

export type CheckId =
  | `schema.${SchemaKeyword}`
  | `openapi.${LintKeyword}`
  | typeof FIELD_CHECKS[FieldName]
  | typeof OWN_CHECKS[number];

// Every id, for a test to hold the ids in use to
export const CHECK_IDS: ReadonlySet<CheckId> = new Set<CheckId>([
  ...SCHEMA_KEYWORDS.map(keyword => `schema.${keyword}` as const),
  ...LINT_KEYWORDS.map(keyword => `openapi.${keyword}` as const),
  ...Object.values(FIELD_CHECKS),
  ...OWN_CHECKS,
]);

// The JSON type of a value, as a schema's type has it, but for numbers: an integer is a number
export function jsonTypeOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (value === null) return 'null';
  return Array.isArray(value) ? 'array' : typeof value;
}

// The parameter of AJV's error that names the member at fault, by keyword
const MEMBER_PARAM: ReadonlyMap<string, string> = new Map([
  ['required', 'missingProperty'],
  ['dependentRequired', 'missingProperty'],
  ['dependencies', 'missingProperty'],
  ['additionalProperties', 'additionalProperty'],
  ['unevaluatedProperties', 'unevaluatedProperty'],
  ['format', 'format'],
]);

const isSchemaKeyword = (keyword: string): keyword is SchemaKeyword => (SCHEMA_KEYWORDS as readonly string[]).includes(keyword);

// A schema's finding by its keyword, with the member the keyword names: the property missing or extra, the format, and
// for type the JSON type found, as a number where a string belongs isn't an object there. Data is the value at the
// finding's place, where it's known
export function schemaCheck(keyword: string, params: Record<string, unknown> | undefined, data: unknown): { check: CheckId; member?: string } {
  const check: CheckId = keyword === 'false schema' ? 'schema.false-schema' : isSchemaKeyword(keyword) ? `schema.${keyword}` : 'schema.other';
  const param = MEMBER_PARAM.get(keyword);
  const member = keyword === 'type' ? jsonTypeOf(data) : param ? params?.[param] : undefined;
  return typeof member === 'string' ? { check, member } : { check };
}
