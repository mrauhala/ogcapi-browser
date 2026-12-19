// A collection's own document, /collections/{collectionId}, against its entry in the list of collections, /collections.
// Pure. Servers often build the two apart, though they describe the same collection. Where the standard the collection
// is served under says the two must agree, a difference breaks it: EDR's /req/collections/src-md-success C on id,
// title, description and extent, and Features 1's /req/core/sfc-md-success B on those, itemType and the list's links,
// which a Records API keeps as it implements Features 1's core. Anything else that differs is a note: OGC API Common
// Part 2 asks every field the list gives to be the same, but isn't published yet
import { COMMON2_UNPUBLISHED, EDR, FEATURES1, RECORDS1 } from '../standards';
import type { CheckedFinding, Citation } from '../types/api';
import type { CollectionStandard } from './collectionStandard';

type Json = Record<string, unknown>;
type Cited = Citation | readonly Citation[];

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const has = (object: Json, key: string) => Object.prototype.hasOwnProperty.call(object, key);

// A collection's entry in the list of collections as it came, by its id: undefined where there's no list to read, and
// null where the list has no collection with the id
export function listingEntryOf(listingText: string | null | undefined, id: string): Json | null | undefined {
  if (!listingText) return undefined;
  let listing: unknown;
  try {
    listing = JSON.parse(listingText);
  } catch {
    return undefined;
  }
  const collections = isObject(listing) ? listing.collections : listing;
  if (!Array.isArray(collections)) return undefined;
  return collections.find((entry): entry is Json => isObject(entry) && entry.id === id) ?? null;
}

// What a standard asks to be the same in the two, and the rule it rests on
interface Agreement {
  fields: readonly string[];
  // Whether the document's links must include the list's
  links: boolean;
  rule: Cited;
}
const AGREEMENT: Partial<Record<CollectionStandard, Agreement>> = {
  edr: { fields: ['id', 'title', 'description', 'extent'], links: false, rule: EDR.collectionSuccessC },
  features: { fields: ['id', 'title', 'description', 'extent', 'itemType'], links: true, rule: FEATURES1.collectionSuccessB },
  records: { fields: ['id', 'title', 'description', 'extent', 'itemType'], links: true, rule: [RECORDS1.featuresApi, FEATURES1.collectionSuccessB] },
};

// A JSON pointer's segment
const segment = (key: string | number) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

// Where two values first differ, and what each has there: undefined where one has nothing
interface Difference {
  at: string;
  listed: unknown;
  here: unknown;
}
function firstDifference(listed: unknown, here: unknown, at = ''): Difference | null {
  if (Object.is(listed, here)) return null;
  if (Array.isArray(listed) && Array.isArray(here) && listed.length === here.length) {
    for (let i = 0; i < listed.length; i++) {
      const difference = firstDifference(listed[i], here[i], `${at}/${i}`);
      if (difference) return difference;
    }
    return null;
  }
  if (isObject(listed) && isObject(here)) {
    for (const key of new Set([...Object.keys(listed), ...Object.keys(here)])) {
      const difference = firstDifference(has(listed, key) ? listed[key] : undefined, has(here, key) ? here[key] : undefined, `${at}/${segment(key)}`);
      if (difference) return difference;
    }
    return null;
  }
  return { at, listed, here };
}

// A value, briefly
const LONGEST = 80;
function brief(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text;
}

// Whether a pointer leads to something in the document, for the finding's line in Raw
function resolves(document: unknown, pointer: string): boolean {
  let value = document;
  for (const part of pointer.split('/').slice(1).map(each => each.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    if (Array.isArray(value)) value = value[Number(part)];
    else if (isObject(value) && has(value, part)) value = value[part];
    else return false;
  }
  return value !== undefined;
}

// Where a link leads, resolved against the document it's in
function hrefOf(link: Json, base: string): string | null {
  if (typeof link.href !== 'string') return null;
  try {
    return new URL(link.href, base).href;
  } catch {
    return link.href;
  }
}
const linksOf = (json: Json) => (Array.isArray(json.links) ? json.links.filter(isObject) : []);

interface Context {
  // The collection's id, as the document was asked for by it
  id: string;
  // The standard the collection is served under, as collectionStandard has it for the document
  standard: CollectionStandard;
  // Where each came from, for their relative links
  documentUrl: string;
  listingUrl: string;
}

// The document against its entry in the list: each field that differs, named with what each has (the field its member),
// and what agrees. With no entry in the list, nothing to compare
export function agreementFindings(document: unknown, entry: Json | null, { id, standard, documentUrl, listingUrl }: Context): CheckedFinding[] {
  if (!isObject(document)) return [];
  if (!entry) return [{ message: `The list of collections has no collection ${JSON.stringify(id)}, so there's nothing to compare this with.`, severity: 'info', source: 'listing', check: 'listing.entry' }];
  const agreement = AGREEMENT[standard];
  const mustAgree = new Set(agreement?.fields ?? []);
  const findings: CheckedFinding[] = [];
  const found = (finding: Omit<CheckedFinding, 'source'>) => findings.push({ ...finding, source: 'listing' });

  const differing: string[] = [];
  const onlyHere: string[] = [];
  for (const key of new Set([...Object.keys(entry), ...Object.keys(document)])) {
    if (key === 'links') continue;
    const inList = has(entry, key);
    const here = has(document, key);
    const required = mustAgree.has(key);
    // A field the list doesn't give is the document's to add, unless the standard asks the two to agree on it
    if (!inList && !required) {
      onlyHere.push(key);
      continue;
    }
    const difference = firstDifference(inList ? entry[key] : undefined, here ? document[key] : undefined);
    if (!difference) continue;
    differing.push(key);
    const where = difference.at ? ` at ${difference.at}` : '';
    const listed = difference.listed === undefined ? 'nothing' : brief(difference.listed);
    const inThis = difference.here === undefined ? 'nothing' : brief(difference.here);
    const pointer = `/${segment(key)}${difference.at}`;
    const path = resolves(document, pointer) ? pointer : here ? `/${segment(key)}` : undefined;
    // The list is from when the API was loaded, and the data may have moved on since
    const later = key === 'extent' ? ' If the data changed after the API was loaded, reload it and send this again.' : '';
    found({
      check: 'listing.field',
      member: key,
      message: `${key}${where}: the list has ${listed}, this has ${inThis}.${later}`,
      severity: required ? 'error' : 'info',
      ...(path ? { path } : {}),
      rule: required ? agreement!.rule : COMMON2_UNPUBLISHED.descriptionSuccessC,
    });
  }

  // Links: the document may have more, but every one the list gives should be here too, with its relation and where it
  // leads, wherever each is written from
  const own = linksOf(document).map(link => ({ rel: link.rel, href: hrefOf(link, documentUrl) }));
  const missing = linksOf(entry).filter(link => {
    const href = hrefOf(link, listingUrl);
    return href !== null && !own.some(each => each.rel === link.rel && each.href === href);
  });
  for (const link of missing) {
    const sameHref = own.find(each => each.href === hrefOf(link, listingUrl));
    const asHere = sameHref ? ` (this has it as ${String(sameHref.rel)})` : '';
    found({
      check: 'listing.links',
      message: `links: the list's ${String(link.rel)} link to ${brief(link.href)} isn't here${asHere}.`,
      severity: agreement?.links ? 'error' : 'info',
      ...(has(document, 'links') ? { path: '/links' } : {}),
      rule: agreement?.links ? agreement.rule : COMMON2_UNPUBLISHED.descriptionSuccessC,
    });
  }
  if (missing.length > 0) differing.push('links');

  // What agrees: what the standard asks, under its rule, and the rest the list gives
  const agreed = [...mustAgree, ...(agreement?.links ? ['links'] : [])].filter(key => !differing.includes(key));
  if (agreement && agreed.length > 0) {
    found({ check: 'listing.field', message: `${agreed.join(', ')}: the same as in the list.`, severity: 'pass', rule: agreement.rule });
  }
  const othersAgreed = Object.keys(entry).filter(key => !agreed.includes(key) && !differing.includes(key));
  if (othersAgreed.length > 0) {
    found({ check: 'listing.field', message: `${othersAgreed.join(', ')}: the same as in the list${agreement ? ' too' : ''}.`, severity: 'pass' });
  }
  if (onlyHere.length > 0) {
    found({ check: 'listing.extra', message: `Only here, not in the list: ${onlyHere.join(', ')}. A collection's own document may give more than its entry in the list.`, severity: 'info' });
  }
  return findings;
}
