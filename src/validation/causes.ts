import type { Citation, Place, ValidationError } from '../types/api';
import { schemaCheck, type CheckId } from './checks';

// Findings grouped into causes. A cause is one check failing in one way, at one generalised place, in one kind of
// document, rated one way: its key is (document, where, check, severity). The collections, the array items, the
// schemas that found it and the values found are its places and attributes, not part of the key, and nor is the
// message: the key decides, never the wording

// The kind of document a place is in. A collection's entry in /collections and its own document, /collections/{id},
// are different requests, which servers often implement apart: their causes are never merged
export type CauseDocument =
  | 'landingPage'
  | 'conformance'
  // The API definition
  | 'openApi'
  // The list of collections: its own members, such as its links
  | 'collections'
  // A collection's entry in the list: its metadata as the list gives it
  | 'collectionEntry'
  // A collection's own document, checked when it's sent
  | 'collection'
  // A collection's locations
  | 'locations'
  // One response, in Checks
  | 'response';

// As the finding is rated, and the app's own apart: a fault in the app, never counted against the server
export type CauseSeverity = NonNullable<ValidationError['severity']> | 'app';

export interface Cause {
  key: string;
  document: CauseDocument;
  // The JSON pointer in the document, with array indices and the keys of maps the server names as *. In a collection's
  // entry, from the entry, since the collection is the place. Empty for the document as a whole
  where: string;
  // What was checked, and the member it found at fault. A finding without an id, from a check that doesn't give one
  // yet, has its schema keyword's, or none
  check?: CheckId;
  member?: string;
  severity: CauseSeverity;
  // Every finding of the cause, those folded in included
  findings: ValidationError[];
  // How many of them only said that an alternative failed too, and were folded into this cause
  folded: number;
  // The first MAX_PLACES places, each once however many schemas found it, and how many there are in all
  places: Place[];
  placeCount: number;
  // How many places there are in each collection, of all of them
  collections: ReadonlyMap<string, number>;
  // Up to MAX_FOUND different values found at its places
  found: unknown[];
  // Every rule its findings cite, once, and the schemas that found it
  rules: Citation[];
  schemas: string[];
}

export const MAX_PLACES = 1000;
export const MAX_FOUND = 5;

// Maps whose keys the server chose, by the member that holds them: query types and parameter ids in a collection, and
// paths, status codes, media types and component names in an API definition. Their keys generalise like array indices
const COLLECTION_MAPS: ReadonlySet<string> = new Set(['data_queries', 'parameter_names']);
const MAPS: Partial<Record<CauseDocument, ReadonlySet<string>>> = {
  collectionEntry: COLLECTION_MAPS,
  collection: COLLECTION_MAPS,
  openApi: new Set(['paths', 'responses', 'content', 'parameters', 'schemas', 'properties', 'headers', 'examples', 'securitySchemes', 'callbacks']),
};

// A collection's place in the list
export const IN_ENTRY = /^\/collections\/\d+(?=\/|$)/;
const INDEX = /^\d+$/;

// The schema keywords that only say an alternative failed too, as does OpenAPI's Reference alternative, a required $ref
const ALTERNATIVES: ReadonlySet<string> = new Set(['oneOf', 'anyOf', 'if', 'then', 'else', 'not']);
export const isAlternative = (finding: ValidationError) => (finding.keyword !== undefined && ALTERNATIVES.has(finding.keyword))
  || (finding.keyword === 'required' && (finding.member ?? finding.params?.missingProperty) === '$ref');

// The document a finding is about. A link the landing page lacks or gives wrong is the landing page's, where the fix
// goes, whatever section it's listed under
function documentOf(finding: ValidationError): CauseDocument {
  if (finding.check?.startsWith('landing.')) return 'landingPage';
  if (finding.source === 'fields' || finding.source === 'listing') return 'collection';
  if (finding.source === 'collection') return 'response';
  const section = (finding.section ?? '').toLowerCase();
  if (section.startsWith('landing') || section === 'unknown endpoint') return 'landingPage';
  if (section.startsWith('conformance')) return 'conformance';
  if (section === 'openapi') return 'openApi';
  if (section === 'locations') return 'locations';
  if (section === 'collection') return 'collection';
  if (section === 'query result') return 'response';
  return finding.collectionId !== undefined || IN_ENTRY.test(finding.path ?? '') ? 'collectionEntry' : 'collections';
}

// A pointer as the key has it, with the maps of the document it's in (read as): in an entry, from the collection's own
// root, except in a response, whose places are all in the one document sent
function generalised(path: string | undefined, document: CauseDocument, readAs: CauseDocument = document): string {
  if (!path || path === 'root') return '';
  const maps = MAPS[readAs];
  let named = false; // whether the segment before names a map: then this one is a key, and names none itself
  return (document === 'collectionEntry' ? path.replace(IN_ENTRY, '') : path).split('/').map(segment => {
    const general = named || INDEX.test(segment);
    named = !named && (maps?.has(segment) ?? false);
    return general ? '*' : segment;
  }).join('/');
}

// What was checked and the member at fault. A finding from a check that gives no id yet has its schema keyword's, or
// else is told apart by its keyword, title or message, so that nothing unrelated merges
function checkOf(finding: ValidationError): { check?: CheckId; member?: string; what: string } {
  if (finding.check) return { check: finding.check, member: finding.member, what: finding.check };
  if (finding.keyword) {
    const { check, member } = schemaCheck(finding.keyword, finding.params, finding.data);
    return check === 'schema.other' ? { what: `keyword:${finding.keyword}` } : { check, member, what: check };
  }
  return { what: `said:${finding.title ?? finding.message}` };
}

const severityOf = (finding: ValidationError): CauseSeverity => (finding.source === 'app' ? 'app' : finding.severity ?? 'error');

// A place, without what it doesn't have
const placeAt = (path: string | undefined, collectionId: string | undefined): Place =>
  ({ ...(path !== undefined ? { path } : {}), ...(collectionId !== undefined ? { collectionId } : {}) });

// The places a finding stands for: those it lists, in its collection where they don't name one, or its own
const placesOf = (finding: ValidationError): readonly Place[] => {
  if (!finding.places || finding.places.length === 0) return [placeAt(finding.path, finding.collectionId)];
  return finding.collectionId === undefined ? finding.places
    : finding.places.map(place => (place.collectionId === undefined ? placeAt(place.path, finding.collectionId) : place));
};

// A pointer as places and folding compare them: the document's root, which some checks call root, is the empty pointer
const pointerOf = (path: string) => (path === 'root' ? '' : path);

const flatRules = (rule: ValidationError['rule']): readonly Citation[] => (rule === undefined ? [] : Array.isArray(rule) ? rule : [rule as Citation]);

const valueKey = (value: unknown): string => {
  if (value === null || typeof value !== 'object') return `${typeof value}:${String(value)}`;
  try {
    return `json:${JSON.stringify(value)}`;
  } catch {
    return `object:${String(value)}`;
  }
};

class Building {
  readonly findings: ValidationError[] = [];
  folded = 0;
  readonly places: Place[] = [];
  private readonly placeKeys = new Set<string>();
  readonly collections = new Map<string, number>();
  readonly found: unknown[] = [];
  private readonly foundKeys = new Set<string>();
  readonly rules: Citation[] = [];
  private readonly citedObjects = new Set<Citation>();
  private readonly citedKeys = new Set<string>();
  readonly schemas = new Set<string>();

  constructor(
    readonly key: string,
    readonly first: number,
    readonly document: CauseDocument,
    readonly where: string,
    readonly what: { check?: CheckId; member?: string },
    readonly severity: CauseSeverity,
  ) {}

  // A finding's attributes, once however many of its places are here
  join(finding: ValidationError, withValue: boolean) {
    if (this.findings[this.findings.length - 1] === finding) return;
    this.findings.push(finding);
    if (typeof finding.schema === 'string') this.schemas.add(finding.schema);
    for (const rule of flatRules(finding.rule)) this.cite(rule);
    if (withValue && finding.data !== undefined && this.found.length < MAX_FOUND) {
      const key = valueKey(finding.data);
      if (!this.foundKeys.has(key)) {
        this.foundKeys.add(key);
        this.found.push(finding.data);
      }
    }
  }

  // A place, once: by its pointer and collection, or the finding's own where it has no pointer
  place(place: Place, unique: string) {
    const key = place.path === undefined ? unique : `${place.collectionId ?? ''}\u0000${pointerOf(place.path)}`;
    if (this.placeKeys.has(key)) return;
    this.placeKeys.add(key);
    if (this.places.length < MAX_PLACES) this.places.push(place);
    if (place.collectionId !== undefined) this.collections.set(place.collectionId, (this.collections.get(place.collectionId) ?? 0) + 1);
  }

  private cite(rule: Citation) {
    if (this.citedObjects.has(rule)) return;
    this.citedObjects.add(rule);
    const key = JSON.stringify(rule);
    if (this.citedKeys.has(key)) return;
    this.citedKeys.add(key);
    this.rules.push(rule);
  }

  build(): Cause {
    return {
      key: this.key,
      document: this.document,
      where: this.where,
      ...(this.what.check ? { check: this.what.check } : {}),
      ...(this.what.member !== undefined ? { member: this.what.member } : {}),
      severity: this.severity,
      findings: this.findings,
      folded: this.folded,
      places: this.places,
      placeCount: this.placeKeys.size,
      collections: this.collections,
      found: this.found,
      rules: this.rules,
      schemas: [...this.schemas],
    };
  }
}

// The pointers of the findings that are causes, in one schema's check of one document, sorted: where an alternative's
// place finds the cause it folds into
class Targets {
  private readonly byPointer = new Map<string, Building>();
  private sorted: string[] | null = null;

  add(path: string | undefined, cause: Building) {
    if (path === undefined) return;
    const pointer = pointerOf(path);
    if (!this.byPointer.has(pointer)) {
      this.byPointer.set(pointer, cause);
      this.sorted = null;
    }
  }

  // The cause at the pointer, or else at the first deeper one
  at(path: string | undefined): Building | undefined {
    if (path === undefined) return undefined;
    const pointer = pointerOf(path);
    const here = this.byPointer.get(pointer);
    if (here) return here;
    const sorted = this.sorted ??= [...this.byPointer.keys()].sort();
    const prefix = `${pointer}/`;
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (sorted[middle] < prefix) low = middle + 1;
      else high = middle;
    }
    const deeper = sorted[low];
    return deeper?.startsWith(prefix) ? this.byPointer.get(deeper) : undefined;
  }
}

// Whether the findings are of one response, sent from the request line or opened from the load: then every place is in
// it, the one document, and its pointers are said whole
export type Within = 'response' | undefined;

function group(findings: readonly ValidationError[], within: Within): Cause[] {
  const causes = new Map<string, Building>();
  // Only where something can fold: alternatives are few, and their causes are found by pointer, not by every pair
  const folding = findings.some(isAlternative);
  const targets = new Map<string, Targets>();
  const targetsOf = (finding: ValidationError, document: CauseDocument) => {
    const key = `${typeof finding.schema === 'string' ? finding.schema : ''}\u0000${document}`;
    let found = targets.get(key);
    if (!found) {
      found = new Targets();
      targets.set(key, found);
    }
    return found;
  };

  // A finding's places, each in the cause its key gives. In a response, a pointer generalises as it would in the
  // document the response is (read as): a /collections sent folds its entries' query types and parameter ids as the
  // load folds its entries', and an API definition its paths and components
  const place = (finding: ValidationError, index: number, document: CauseDocument, readAs: CauseDocument, places: readonly Place[], at?: Targets) => {
    const what = checkOf(finding);
    const severity = severityOf(finding);
    for (const each of places) {
      const where = generalised(each.path, document, readAs);
      const key = [document, where, what.what, what.member ?? '', severity].join('\u0000');
      let cause = causes.get(key);
      if (!cause) {
        cause = new Building(key, index, document, where, what, severity);
        causes.set(key, cause);
      }
      cause.join(finding, true);
      cause.place(each, `\u0001${index}`);
      at?.add(each.path, cause);
    }
  };

  const alternatives: number[] = [];
  findings.forEach((finding, index) => {
    if (folding && isAlternative(finding)) {
      alternatives.push(index);
      return;
    }
    const readAs = documentOf(finding);
    const document = within ?? readAs;
    place(finding, index, document, readAs, placesOf(finding), folding ? targetsOf(finding, document) : undefined);
  });

  // An alternative joins the cause of a finding at the same place or deeper, by the same schema in the same document,
  // and isn't one of its own. A place where none is stays its own
  for (const index of alternatives) {
    const finding = findings[index];
    const readAs = documentOf(finding);
    const document = within ?? readAs;
    const at = targetsOf(finding, document);
    const joined = new Set<Building>();
    const alone: Place[] = [];
    for (const each of placesOf(finding)) {
      const cause = at.at(each.path);
      if (cause) joined.add(cause);
      else alone.push(each);
    }
    for (const cause of joined) {
      cause.join(finding, false);
      cause.folded++;
    }
    place(finding, index, document, readAs, alone);
  }

  return [...causes.values()].sort((a, b) => a.first - b.first).map(cause => cause.build());
}

const memo = new WeakMap<readonly ValidationError[], readonly Cause[]>();
const responseMemo = new WeakMap<readonly ValidationError[], readonly Cause[]>();
const NONE: readonly Cause[] = [];

// The causes of a list of findings, in the order their first findings come, once per list. Within a response, each is
// the response's, apart from the API's own: what one response was found to have, not added to the load's
export function causesOf(findings: readonly ValidationError[] | null | undefined, within?: Within): readonly Cause[] {
  if (!findings || findings.length === 0) return NONE;
  const known = within === 'response' ? responseMemo : memo;
  let causes = known.get(findings);
  if (!causes) {
    causes = group(findings, within);
    known.set(findings, causes);
  }
  return causes;
}
