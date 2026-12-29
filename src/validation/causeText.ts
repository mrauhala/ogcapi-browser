import { IN_ENTRY, isAlternative, type Cause } from './causes';
import type { Place, ValidationError } from '../types/api';
import { counted } from './severity';

// A cause in words: its title, said from what was checked and the member at fault, never from AJV's wording, and where
// its places are. Until the score card's fix texts exist

const TYPE_WORDS: Record<string, string> = {
  string: 'a string',
  number: 'a number',
  integer: 'an integer',
  object: 'an object',
  array: 'an array',
  boolean: 'a boolean',
  null: 'null',
};
const typeWords = (type: string) => TYPE_WORDS[type] ?? type;

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// "a, b or c"
const either = (words: readonly string[]) => (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`);

// The JSON types a schema's type finding expected: AJV's params, or else the end of its message, "must be string,null"
function expectedTypes(finding: ValidationError): string[] {
  const type = finding.params?.type;
  if (Array.isArray(type)) return type.filter((each): each is string => typeof each === 'string');
  if (typeof type === 'string') return type.split(',');
  const said = /must be ([a-z]+(?:,[a-z]+)*)$/.exec(finding.message);
  return said ? said[1].split(',') : [];
}

// "a date-time", "an email"
const withArticle = (name: string) => `${/^[aeio]/i.test(name) ? 'an' : 'a'} ${name}`;

const MOST_ALLOWED = 6;
function allowedWords(finding: ValidationError): string | null {
  const allowed = finding.params?.allowedValues;
  if (!Array.isArray(allowed) || allowed.length === 0) return null;
  const shown = allowed.slice(0, MOST_ALLOWED).map(value => (typeof value === 'string' ? value : JSON.stringify(value)));
  return allowed.length > MOST_ALLOWED ? `${shown.join(', ')} or ${allowed.length - MOST_ALLOWED} more` : shown.join(', ');
}

// Where a member is missing, in words, by the last member its generalised place names: " in variables" of
// /data_queries/*/link/variables. Nothing where it's the document or the entry itself, in /collections as a response
// has it too (/collections/*)
function missingIn(where: string): string {
  const named = where.replace(/^\/collections\/\*(?=\/|$)/, '').split('/').filter(segment => segment !== '' && segment !== '*');
  return named.length > 0 ? ` in ${named[named.length - 1].replace(/~1/g, '/').replace(/~0/g, '~')}` : '';
}

// A schema's check, by its keyword, at the generalised place of its cause
function schemaTitle(keyword: string, member: string | undefined, finding: ValidationError, where: string): string {
  switch (keyword) {
    case 'type': {
      const expected = either(expectedTypes(finding).map(typeWords));
      if (member && expected) return `${capital(typeWords(member))}, not ${expected}`;
      if (expected) return `Not ${expected}`;
      return member ? `${capital(typeWords(member))}, of a type not allowed here` : 'Of a type not allowed here';
    }
    case 'required':
    case 'dependentRequired':
    case 'dependencies':
      return member ? `No ${member}${missingIn(where)}` : 'A required member missing';
    case 'format':
      return member ? `Not ${withArticle(member)}` : 'Not in its format';
    case 'additionalProperties':
    case 'unevaluatedProperties':
      return member ? `${member} isn't allowed here` : 'A member not allowed here';
    case 'enum': {
      const allowed = allowedWords(finding);
      return allowed ? `Not one of ${allowed}` : 'Not one of the values allowed';
    }
    case 'const':
      return finding.params?.allowedValue !== undefined ? `Not ${JSON.stringify(finding.params.allowedValue)}` : 'Not the value required';
    case 'pattern':
      return typeof finding.params?.pattern === 'string' ? `Doesn't match ${finding.params.pattern}` : "Doesn't match its pattern";
    case 'minItems': return 'Too few items';
    case 'maxItems': return 'Too many items';
    case 'minLength': return 'Too short';
    case 'maxLength': return 'Too long';
    case 'minimum':
    case 'exclusiveMinimum': return 'Too small';
    case 'maximum':
    case 'exclusiveMaximum': return 'Too large';
    case 'minProperties': return 'Too few members';
    case 'maxProperties': return 'Too many members';
    case 'uniqueItems': return 'An item repeated';
    case 'oneOf': return 'Not exactly one of the forms allowed';
    case 'anyOf': return 'None of the forms allowed';
    case 'not': return 'A form not allowed here';
    case 'if':
    case 'then':
    case 'else': return 'Fails a condition of the schema';
    case 'false-schema': return 'Not allowed here';
    default: return `Fails the schema's ${keyword}`;
  }
}

// A message without what the cause's places say: the pointer it starts with, the query type the API definition's lint
// starts with, and the collections it ends with. A sentence, unless it starts with the parameter it's about
function trimmed(finding: ValidationError): string {
  let message = finding.message;
  if (finding.path && message.startsWith(`${finding.path}: `)) message = message.slice(finding.path.length + 2);
  message = message.replace(/^[\w.-]+ queries: /, '').replace(/ \((?:collection|[\d,]+ collections): [^)]*\)$/, '');
  return finding.member && message.startsWith(`${finding.member} `) ? message : capital(message);
}

const NO_SCHEMA = "Not checked: the app couldn't load its schemas. Reload to try again.";

// What the row of a cause is called
export function causeTitle(cause: Cause): string {
  const first = cause.findings[0];
  if (cause.severity === 'app') return cause.check === 'app.no-schema' ? NO_SCHEMA : trimmed(first);
  if (cause.check?.startsWith('schema.')) return schemaTitle(cause.check.slice('schema.'.length), cause.member, first, cause.where);
  // A finding from a check that gives no id yet: by its keyword where it has one
  if (!cause.check && first.keyword) return schemaTitle(first.keyword, cause.member, first, cause.where);
  return first.title ?? trimmed(first);
}

// What a cause with a title of its own says beside it: its message, as its title alone says little
export function causeMessage(cause: Cause): string | null {
  const first = cause.findings[0];
  return cause.severity !== 'app' && !cause.check?.startsWith('schema.') && first.title ? trimmed(first) : null;
}

// The maps a collection names its own keys in, as what the places under them are
const NAMED: ReadonlyArray<[RegExp, string]> = [
  [/\/data_queries\/([^/]+)/, 'query type'],
  [/\/parameter_names\/([^/]+)/, 'parameter'],
];

// Where a cause's places are, in words: the pointer of one outside the collections, how many collections where it's
// one each, how many places in how many where more, and how many query types they're under where a collection names
// them. Empty where its one place is the document itself
export function causePlaces(cause: Cause): string {
  const count = cause.placeCount;
  const collections = cause.collections.size;
  if (collections === 0) {
    if (count > 1) return `${count.toLocaleString('en')} places`;
    const path = cause.places[0]?.path;
    return path && path !== 'root' ? path : '';
  }
  if (collections === 1) {
    const [id] = cause.collections.keys();
    return count === 1 ? id : `${count.toLocaleString('en')} places in ${id}`;
  }
  const inCollections = `${collections.toLocaleString('en')} collections`;
  if (count === collections) return inCollections;
  // In the entries of /collections, at load or sent
  if (cause.document === 'collectionEntry' || cause.document === 'response') {
    for (const [under, name] of NAMED) {
      if (!under.test(cause.where)) continue;
      const keys = new Set(cause.places.map(place => under.exec(place.path ?? '')?.[1]).filter(key => key !== undefined));
      if (keys.size > 1) return `${count.toLocaleString('en')} places: ${keys.size} ${name}s in ${inCollections}`;
    }
  }
  return `${count.toLocaleString('en')} places in ${inCollections}`;
}

// Where a cause's places are, said for one collection, as its Request pane says them: how many are in it, and where
// others have some, how many there are in the collections, "4 places here · 131 in 22 collections", or with one in each,
// "1 place here · 9 collections"
export function placesHere(cause: Cause, collectionId: string): string {
  const here = `${counted(cause.collections.get(collectionId) ?? 0, 'place')} here`;
  if (cause.collections.size <= 1) return here;
  const inCollections = counted(cause.collections.size, 'collection');
  let inAll = 0;
  for (const count of cause.collections.values()) inAll += count;
  return `${here} · ${inAll === cause.collections.size ? inCollections : `${inAll.toLocaleString('en')} in ${inCollections}`}`;
}

// The findings that say what a cause found and expected: not those that only said an alternative failed too, unless
// they're all it has
function sayers(cause: Cause): readonly ValidationError[] {
  const own = cause.findings.filter(finding => !isAlternative(finding));
  return own.length > 0 ? own : cause.findings;
}

// A JSON type, as a value's is named: null and arrays apart from objects
const jsonType = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
const TYPES_WORDS: Record<string, string> = { number: 'numbers', string: 'strings', boolean: 'booleans', object: 'objects', array: 'arrays', null: 'null' };

// A value found, as said: a string as it is, anything else as JSON, and cut where it's long
const LONGEST_VALUE = 80;
export function valueWords(value: unknown): string {
  let text: string;
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
  } catch {
    text = String(value);
  }
  return text.length > LONGEST_VALUE ? `${text.slice(0, LONGEST_VALUE - 1)}…` : text;
}

const valueKey = (value: unknown) => {
  try {
    return `${jsonType(value)}:${JSON.stringify(value)}`;
  } catch {
    return `${jsonType(value)}:${String(value)}`;
  }
};

// The schema keyword a cause's check is, where it's a schema's
const keywordOf = (cause: Cause): string | undefined => (cause.check?.startsWith('schema.') ? cause.check.slice('schema.'.length)
  : cause.check ? undefined : cause.findings[0]?.keyword);

// Keywords about an object's members, whose finding holds the object rather than a value at fault: a member missing has
// no value, and an extra one is named in the title
const ABOUT_MEMBERS: ReadonlySet<string> = new Set(['required', 'dependentRequired', 'dependencies', 'additionalProperties', 'unevaluatedProperties', 'minProperties', 'maxProperties']);

// What a cause found at its places, in words: the first few different values, how many more different ones there are,
// and what JSON type they are, "180, 360, 720, 1440, 60 and 10 more (numbers)". Null where its findings hold none, or
// hold the object around the place, as for a member that's missing
export function causeFound(cause: Cause): string | null {
  const keyword = keywordOf(cause);
  if (keyword && ABOUT_MEMBERS.has(keyword)) return null;
  const keys = new Set<string>();
  const types = new Set<string>();
  for (const finding of sayers(cause)) {
    if (finding.data === undefined) continue;
    keys.add(valueKey(finding.data));
    types.add(jsonType(finding.data));
  }
  const shown = cause.found;
  if (keys.size === 0 || shown.length === 0) return null;
  const more = keys.size - shown.length;
  const [only] = types;
  const kind = types.size > 1 ? either([...types].map(type => TYPES_WORDS[type] ?? type))
    : keys.size === 1 ? (only === 'null' ? 'null' : withArticle(only))
      : TYPES_WORDS[only] ?? only;
  // null says its type itself
  return `${shown.map(valueWords).join(', ')}${more > 0 ? ` and ${more.toLocaleString('en')} more` : ''}${kind === 'null' ? '' : ` (${kind})`}`;
}

// What a schema's keyword expected, in words, where its finding says
function expectedWords(keyword: string, finding: ValidationError): string | null {
  const params = finding.params ?? {};
  const limit = typeof params.limit === 'number' ? params.limit.toLocaleString('en') : null;
  switch (keyword) {
    case 'type': return either(expectedTypes(finding).map(typeWords)) || null;
    case 'format': {
      const format = typeof params.format === 'string' ? params.format : finding.member;
      return format ? withArticle(format) : null;
    }
    case 'enum': {
      const allowed = allowedWords(finding);
      return allowed ? `one of ${allowed}` : null;
    }
    case 'const': return params.allowedValue !== undefined ? JSON.stringify(params.allowedValue) : null;
    case 'pattern': return typeof params.pattern === 'string' ? `a string matching ${params.pattern}` : null;
    case 'additionalProperties':
    case 'unevaluatedProperties': return 'only the members its schema names';
    case 'minItems': return limit && `at least ${limit} item${params.limit === 1 ? '' : 's'}`;
    case 'maxItems': return limit && `at most ${limit} item${params.limit === 1 ? '' : 's'}`;
    case 'minLength': return limit && `at least ${limit} character${params.limit === 1 ? '' : 's'}`;
    case 'maxLength': return limit && `at most ${limit} character${params.limit === 1 ? '' : 's'}`;
    case 'minProperties': return limit && `at least ${limit} member${params.limit === 1 ? '' : 's'}`;
    case 'maxProperties': return limit && `at most ${limit} member${params.limit === 1 ? '' : 's'}`;
    case 'minimum':
    case 'maximum':
    case 'exclusiveMinimum':
    case 'exclusiveMaximum': return limit && typeof params.comparison === 'string' ? `a number ${params.comparison} ${limit}` : null;
    case 'uniqueItems': return 'no item twice';
    default: return null;
  }
}

// What a schema's check of a cause expected, in words: "a string or null". Where its schemas expected different things,
// each with the schemas that did. Null where it isn't a schema's check, or its findings don't say
export function causeExpected(cause: Cause): string | null {
  const keyword = keywordOf(cause);
  if (!keyword) return null;
  const said = new Map<string, string[]>();
  for (const finding of sayers(cause)) {
    const words = expectedWords(keyword, finding);
    if (!words) continue;
    const schemas = said.get(words) ?? [];
    if (typeof finding.schema === 'string' && !schemas.includes(finding.schema)) schemas.push(finding.schema);
    said.set(words, schemas);
  }
  if (said.size <= 1) return said.keys().next().value ?? null;
  return [...said].map(([words, schemas]) => (schemas.length > 0 ? `${words} (${andList(schemas)})` : words)).join('; ');
}

// "a, b and c"
export const andList = (words: readonly string[]) => (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

// A place's pointer as a cause's list says it: in a collection's entry from the entry, as the collection beside it says
// where that is in the list. Empty for the entry or the document itself
export function placePointer(cause: Cause, place: Place): string {
  const path = place.path === undefined || place.path === 'root' ? '' : place.path;
  return cause.document === 'collectionEntry' ? path.replace(IN_ENTRY, '') : path;
}

// The value found at each of a cause's places, where a finding of one place has one, by its collection and pointer
export const placeKey = (place: Place) => `${place.collectionId ?? ''}\u0000${place.path ?? ''}`;
export function valuesAt(cause: Cause): ReadonlyMap<string, unknown> {
  const values = new Map<string, unknown>();
  for (const finding of sayers(cause)) {
    if (finding.data === undefined || (finding.places && finding.places.length > 1)) continue;
    const key = placeKey({ path: finding.path, collectionId: finding.collectionId });
    if (!values.has(key)) values.set(key, finding.data);
  }
  return values;
}

// The places a cause lists once all are asked for: those in the collection chosen, a page of them
export const PLACES_PAGE = 100;
export function placesPage(places: readonly Place[], collection: string | null, page: number) {
  const of = collection === null ? places : places.filter(place => place.collectionId === collection);
  const pages = Math.max(1, Math.ceil(of.length / PLACES_PAGE));
  const at = Math.min(Math.max(page, 0), pages - 1);
  return { places: of.slice(at * PLACES_PAGE, (at + 1) * PLACES_PAGE), from: at * PLACES_PAGE, total: of.length, page: at, pages };
}
