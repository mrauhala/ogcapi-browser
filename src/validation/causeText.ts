import type { Cause } from './causes';
import type { ValidationError } from '../types/api';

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

// A schema's check, by its keyword
function schemaTitle(keyword: string, member: string | undefined, finding: ValidationError): string {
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
      return member ? `No ${member}` : 'A required member missing';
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
  if (cause.check?.startsWith('schema.')) return schemaTitle(cause.check.slice('schema.'.length), cause.member, first);
  // A finding from a check that gives no id yet: by its keyword where it has one
  if (!cause.check && first.keyword) return schemaTitle(first.keyword, cause.member, first);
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
  if (cause.document === 'collectionEntry') {
    for (const [under, name] of NAMED) {
      if (!under.test(cause.where)) continue;
      const keys = new Set(cause.places.map(place => under.exec(place.path ?? '')?.[1]).filter(key => key !== undefined));
      if (keys.size > 1) return `${count.toLocaleString('en')} places: ${keys.size} ${name}s in ${inCollections}`;
    }
  }
  return `${count.toLocaleString('en')} places in ${inCollections}`;
}
