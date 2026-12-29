import type { CapturedLoad } from '../api/capture';
import type { CheckId } from '../validation/checks';

// OGC API link relation values. A server can use the full URI, the CURIE form, or — in practice
// for OGC API Maps/Tiles/Styles servers like pygeoapi and MeteoCore — the unqualified short name.
// Each as OGC-NA names it (http), as Maps 1.0 writes it (https), and as a safe CURIE: "rel=https://www.opengis.net/def/
// rel/ogc/1.0/map (or [ogc-rel:map])". And the bare name some servers use
const ogcRel = (name: string) => [`http://www.opengis.net/def/rel/ogc/1.0/${name}`, `https://www.opengis.net/def/rel/ogc/1.0/${name}`, `[ogc-rel:${name}]`, name];
export const OGC_REL = {
    map: ogcRel('map'),
    tilesetsMap: ogcRel('tilesets-map'),
    styles: ogcRel('styles'),
} as const;

export interface AuthCredentials {
    username?: string;
    password?: string;
    apiKey?: string;
    apiKeyParam?: string;
    bearerToken?: string;
    customAuthHeader?: string;
}

export interface DataQuery {
    link: Link;
}

export interface DataQueries {
    [key: string]: DataQuery;
}

export interface QueryVariables {
    default_output_format?: string;
    output_formats?: string[];
    [key: string]: any; // Allow other query-specific variables
}

export interface Link {
    title?: string;
    href?: string | { [lang: string]: string }; // Can be string or object with language codes (e.g., {en: "...", fr: "..."})
    rel?: string; // Optional to handle missing rel
    type?: string; // Optional to handle missing type
    variables?: QueryVariables;
}

// A link whose href is resolved to one URL
export type ResolvedLink = Omit<Link, 'href'> & { href: string };

export interface Spatial {
    bbox?: number[][] | number[]; // EDR standard: array of bbox arrays, or legacy flat array - now optional
    crs?: string; // Also optional since some extents might be empty
}

// A dimension's grid, as Common Part 2 (not yet published) and Maps 1.0's additional dimensions describe it: the coordinates of an
// irregular one, or a regular one's first coordinate, its resolution and how many cells it has. A time's resolution is
// an ISO 8601 duration (PT5M)
export interface DimensionGrid {
    coordinates?: (string | number)[];
    firstCoordinate?: string | number;
    resolution?: string | number;
    cellsCount?: number;
}

export interface Temporal {
    interval?: (string | null)[][]; // Array of ISO 8601 date interval arrays, null values indicate open intervals
    values?: string[]; // Array of ISO 8601 datestrings for specific time points/intervals
    trs?: string; // Temporal reference system, defaults to Gregorian
    grid?: DimensionGrid; // The times as a grid: a map collection's, where EDR's have values
}

export interface Vertical {
    interval?: (number | string | null)[][]; // Array of level value arrays, can be strings or numbers for min/max vertical levels
    values?: (number | string)[]; // Array of height values supported by the collection, can be strings or numbers
    vrs?: string; // Vertical reference system, follows Well Known Text standard
    grid?: DimensionGrid; // The levels as a grid, as a map collection may also give them
    unit?: string;
}

export interface CustomDimension {
    id: string; // Dimension name/identifier
    interval?: (number | string | null)[]; // Min/max values for the dimension
    reference?: string; // Reference/unit for the dimension (e.g., "minutes")
    values?: (number | string)[]; // Specific values supported by the dimension
}

export interface Extent {
    spatial?: Spatial; // Made optional to handle empty extent objects
    temporal?: Temporal; // Made optional to handle missing temporal extent
    vertical?: Vertical; // Made optional to handle missing vertical extent
    custom?: CustomDimension[]; // Custom dimensions array
    // Any other member is an additional dimension, as Maps 1.0's General Subsetting and Common Part 2 (not yet published) have
    // them, keyed by its name: a map collection's reference_time
    [dimension: string]: unknown;
}

export interface parameterNames {
    id: string;
    type: string;
    label?: string;
    description?: string;
    observedProperty: any;
}

// Aviation Weather specific parameter structure
export interface ParameterDefinition {
    id?: string;
    type?: string;
    description?: string;
    unit?: any;
    observedProperty?: any;
}

export interface Collection {
  id: string;
  title?: string;
  description?: string;
  keywords?: string[];
  links: Link[];
  data_queries: DataQueries;
  extent?: Extent; // Made optional to handle missing or empty extent
  crs: string[];
  output_formats: string[] | null; // Can be null in non-conforming APIs
  parameter_names?: parameterNames[] | { [key: string]: ParameterDefinition }; // Support both formats
  itemType?: string; // Optional item type field
  assets?: {
    thumbnail?: {
      href: string;
      type?: string;
      roles?: string[];
      title?: string;
    };
    [key: string]: any; // Allow other asset types
  };
}

// Where the rule a finding rests on is written: the standard and its section, and a link to it
export interface Rule {
  label: string;
  url: string;
  // A requirement's id and the letter of its statement, where the rule is one: /req/edr/rc-collection-info and G
  requirement?: string;
  statement?: string;
}

// An EDR rule as each version has it, so that Checks can cite the version the API declares. A version without one
// cites nothing
export interface EdrRule {
  edr: { '1.1'?: Rule; '1.2'?: Rule };
}

export type Citation = Rule | EdrRule;

export interface ValidationError {
  message: string;
  title?: string;
  type?: 'cors' | 'network' | 'schema' | 'unknown';
  path?: string;
  keyword?: string;
  allowedValues?: any;
  schema?: any;
  data?: any;
  params?: Record<string, any>;
  collectionId?: string;
  section?: string;
  // undefined means error. An error breaks a SHALL or MUST of a standard the server claims, an issue ('warning') a SHOULD
  // or something the server should fix that rests on no rule, a note ('info') is an observation, and a pass is
  // something checked and found right, which counts for nothing against the response
  severity?: 'error' | 'warning' | 'info' | 'pass';
  // What a finding about a response rests on: the response, which is undefined, or the collection's metadata it was
  // checked against. One about the collection alone has no path, since there's nothing in the response to show. 'app' is
  // a fault in the app itself, such as a schema it couldn't load: the app's own notice, never counted against the server.
  // A collection's own document has its fields checked as its standard asks ('fields'), and is compared with its entry
  // in the list of collections ('listing')
  source?: 'collection' | 'app' | 'fields' | 'listing';
  // The rule it rests on, or the rules, where two standards differ
  rule?: Citation | readonly Citation[];
  // What was checked, as a stable id (validation/checks.ts), and the member it found at fault where the id alone doesn't
  // tell one fault from another: the property missing, the JSON type found, the parameter. Every finding of the load, the
  // API definition, a collection's locations and a collection's own document has one; a response's don't yet
  check?: CheckId;
  member?: string;
  // The field of a collection's own document a field check found it of, as the JSON spells it: description,
  // extent.spatial
  field?: string;
  // Each place a finding stands for, where it stands for many: the collections the API definition's lint found it for,
  // the pointers a repeated structure finding was found at, the items of a locations list. Its path is the first
  places?: Place[];
}

// One place in a document: a JSON pointer, and the collection it's about where it's about one
export interface Place {
  path?: string;
  collectionId?: string;
}

// A finding with what was checked, as every producer that gives one returns it
export type CheckedFinding = ValidationError & { check: CheckId };

export interface ValidationResult {
  isValid: boolean;
  errors: ValidationError[] | null;
  schemaCount?: number;
  schemaUrls?: string[];
  collectionErrors?: { [collectionId: string]: ValidationError[] };
  landingPageValidation?: {
    isValid: boolean;
    errors: ValidationError[] | null;
    schemaResults?: Array<{ schema: string; isValid: boolean }>;
  };
  collectionsValidation?: {
    isValid: boolean;
    errors: ValidationError[] | null;
    schemaResults?: Array<{ schema: string; isValid: boolean }>;
  };
  conformanceValidation?: {
    isValid: boolean;
    errors: ValidationError[] | null;
    schemaResults?: Array<{ schema: string; isValid: boolean }>;
  };
  locationsValidation?: {
    isValid: boolean;
    errors: ValidationError[] | null;
    schemaResults?: Array<{ schema: string; isValid: boolean }>;
  };
  openApiValidation?: {
    isValid: boolean;
    errors: ValidationError[] | null;
    schemaResults?: Array<{ schema: string; isValid: boolean }>;
  };
}

export interface CollectionsResponse {
  collections: Collection[];
  links?: Link[]; // Top-level links (may include license, self, etc.)
}

export interface LandingPage {
  title?: string;
  description?: string;
  keywords?: string[];
  links: Link[];
}

export interface GetCollectionsResult {
  collections: Collection[];
  validation: ValidationResult;
  landingPageUrl?: string;
  collectionsUrl?: string;
  conformanceUrl?: string;
  landingPageTitle?: string;
  landingPageDescription?: string;
  // The landing page's links to its OpenAPI definition, best first, their hrefs resolved
  serviceDescLinks?: ResolvedLink[];
  conformsTo?: string[]; // OGC API conformance classes
  landingPageLinks?: Link[]; // Links from the landing page
  landingPageKeywords?: string[]; // Keywords from the landing page
  collectionsLinks?: Link[]; // Top-level links from the /collections endpoint response
  // What the load's requests got back, as it came. On a failed load, as far as it got
  captured?: CapturedLoad;
  // Raw API responses for validation error inspection
  rawResponses?: {
    landingPage?: unknown;
    collections?: unknown;
    conformance?: unknown;
  };
}

export interface LocationQueryResult {
  type: string;
  features: any[];
}
