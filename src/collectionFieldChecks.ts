import { hasMapsSupport } from './api/maps';
import { declaredClasses } from './query/declared';
import { MAPS_CONF } from './query/mapOffer';
import { citedEdrOf, collectionInfoLetter, EDR, FEATURES1, MAPS1, RECORDS1, type CitedEdr } from './standards';
import { OGC_REL, type CheckedFinding, type Citation, type ValidationError } from './types/api';
import { readTemporalExtent, type ExtentFault } from './utils/extents/temporal';
import { readVerticalExtent } from './utils/extents/vertical';
import { IN_ENTRY } from './validation/causes';
import { FIELD_CHECKS, type CheckId, type FieldName } from './validation/checks';
import { collectionStandard, type CollectionStandard } from './validation/collectionStandard';
import { isProblem } from './validation/severity';
import type { Collection } from './DataRetrievalAPI';

type Cited = Citation | readonly Citation[];

// What's checked of a collection, by the standard it's served under (collectionStandard), each field against what that
// standard says of it. EDR's are each against its statement of /req/edr/rc-collection-info, and placed in the order of
// its letter in the EDR version cited, which its rule's link gives. A field with no statement there in that version
// (data_queries in 1.1, which its collections.yaml requires) comes last. The statements with no check here: 1.1 H and I,
// 1.2 I and J, a radius query's distance units. Other standards' checks keep their order. Each is named as the JSON
// spells it: description, extent.spatial, a link by its relation, links[rel=items]

// What a check found, as Checks lists it: the field given, or what its standard says of it missing or wrong. A part of
// the field (its extent's spatial part) is named by where it is, extent.spatial, and checked as its own (check). Its
// rule is the check's (undefined), another's, or none (null), as a note on what nothing asks for cites nothing
interface Found {
  severity: 'pass' | 'info' | 'warning' | 'error';
  says: string;
  part?: boolean;
  check?: CheckId;
  rule?: Cited | null;
  // What's wrong, in a few words, where it isn't the field missing ("No description")
  brief?: string;
  // Where in the collection what it's about is, where that isn't the field's member: a part of the extent, a link. And
  // whether that's given, where it isn't by its pointer: a link the field asks for, missing among the links given
  at?: string;
  given?: boolean;
}

interface FieldCheck {
  name: FieldName;
  // How it's named, where that isn't its member: a link, by its relation
  label?: string;
  // What it's checked against; nothing where no standard of the collection's asks for it
  rule?: Cited;
  // The member of the collection it's about, where it isn't the name's: links, for a link the standard asks for
  member?: string;
  found: Found[];
}

const GIVEN = 'Given.';

// What a missing field is: an error where the standard requires it, an issue where it recommends it, and a note, under
// a title citing nothing, where it doesn't ask for it
interface Missing {
  severity: 'error' | 'warning' | 'info';
  says: string;
  brief?: string;
}
const required = (says: string): Missing => ({ severity: 'error', says });
const recommended = (says: string): Missing => ({ severity: 'warning', says });
const notAsked = (says: string): Missing => ({ severity: 'info', says });
const missingFound = ({ severity, says, brief }: Missing): Found => ({ severity, says, ...(brief ? { brief } : {}), ...(severity === 'info' ? { rule: null } : {}) });

// A field: given, or what its standard says of it where it isn't
function field(name: FieldName, rule: Cited | undefined, given: boolean, missing: Missing, member?: string): FieldCheck {
  return { name, rule, member, found: [given ? { severity: 'pass', says: GIVEN } : missingFound(missing)] };
}

// A link a field asks for, named by its relation, which isn't given where it's missing, whatever other links are
const absentLink = (check: FieldCheck, rel: string): FieldCheck => ({
  ...check, label: `links[rel=${rel}]`, found: check.found.map(each => (each.severity === 'pass' ? each : { ...each, given: false })),
});

// CRSs, as a list
const listed = (values: unknown) => (Array.isArray(values) ? values.join(', ') : String(values));

// What a standard asks of a collection's extent: what a missing one is, whether a spatial extent with its boxes and CRS
// must be given, and the rule a box's shape rests on, with the standard it's named by, where there's one
interface ExtentRules {
  missing: Missing;
  spatialRequired: boolean;
  bbox: { rule: Cited; standard: string } | null;
}
// EDR's collections.yaml has an array of boxes: "The content of that response SHALL be based upon the schema
// collections.yaml"
const EDR_EXTENT: ExtentRules = {
  missing: required('Every collection within a collections array SHALL have an extent parameter.'),
  spatialRequired: true,
  bbox: { rule: EDR.collectionsSuccessB, standard: 'the EDR standard' },
};
// Features 1 has an extent "if provided", its spatial member "only … if features in the feature collection have spatial
// properties", and collection.yaml's bbox an array of boxes
const FEATURES_EXTENT: ExtentRules = {
  missing: notAsked("Not given; Features 1 doesn't ask for it."),
  spatialRequired: false,
  bbox: { rule: FEATURES1.collectionsSuccessB, standard: 'the OGC API Features Part 1' },
};
// A catalog's schema extends Features 1's collection.yaml, as its extent does
const RECORDS_EXTENT: ExtentRules = {
  missing: notAsked("Not given; Records 1 doesn't ask for it."),
  spatialRequired: false,
  bbox: { rule: RECORDS1.catalogsResponseB, standard: 'the OGC API Records Part 1' },
};
const OTHER_EXTENT: ExtentRules = { missing: notAsked('Not given.'), spatialRequired: false, bbox: null };
// Maps 1 says nothing of a collection's extent, and has no schema of its own for a collection
const MAPS_EXTENT: ExtentRules = { missing: notAsked("Not given; Maps 1 doesn't ask for it."), spatialRequired: false, bbox: null };

// EDR's. Where the API's conformance isn't known, a collection with map links may be a Maps one, so the fields Maps
// doesn't ask for are noted, not held against it. Where it's known, the collection is EDR's by what the API declares
// (collectionStandard), map links or not
function edrChecks(collection: Collection, conformsTo: readonly string[] | null): FieldCheck[] {
  const maps = !Array.isArray(conformsTo) && hasMapsSupport(collection);
  return [
    field('ID', EDR.collectionId, typeof collection.id != 'undefined',
      required('Every Collection within a collections array SHALL have a unique (within the array) id parameter.')),
    field('TITLE', EDR.collectionTitle, typeof collection.title != 'undefined',
      recommended('Every Collection within a collections array SHOULD have a title parameter.')),
    field('DESCRIPTION', EDR.collectionDescription, typeof collection.description != 'undefined',
      recommended('Every Collection within a collections array SHOULD have a description parameter.')),
    field('KEYWORDS', EDR.collectionKeywords, typeof collection.keywords != 'undefined',
      recommended('Every Collection within a collections array SHOULD have a keywords parameter.')),
    field('LINKS', EDR.collectionLinks, typeof collection.links != 'undefined',
      required('Every Collection within a collections array SHALL have a links parameter.')),
    extentField(collection, EDR.collectionExtent, EDR_EXTENT),
    field('DATA_QUERIES', EDR.collectionDataQueries, typeof collection.data_queries != 'undefined',
      maps
        ? notAsked('Not applicable — this collection is served via OGC API Maps, which uses link relations instead of data_queries.')
        : required('Every collection within a collections array SHALL have a data_queries parameter.')),
    field('CRS', EDR.collectionCrs, typeof collection.crs != 'undefined',
      required('Every collection within a collections array SHALL have a crs parameter.')),
    field('OUTPUT_FORMATS', EDR.collectionOutputFormats, Array.isArray(collection.output_formats),
      maps
        ? notAsked('Not applicable — OGC API Maps collections advertise image formats via conformance classes rather than output_formats.')
        : { ...required('Every collection within a collections array SHALL have an output_formats parameter.'), ...(collection.output_formats !== undefined ? { brief: 'output_formats, not an array' } : {}) }),
    field('PARAMETER_NAMES', EDR.collectionParameterNames, typeof collection.parameter_names != 'undefined',
      maps
        ? notAsked('Not applicable — OGC API Maps collections do not declare parameter_names.')
        : required('Every collection within a collections array SHALL have a parameter_names parameter.')),
  ];
}

// Features 1's: the id and links its collection.yaml requires, the items link and the extent where it's given. It doesn't
// ask for a title, description, keywords or crs (which it reserves "for future use"), so those are noted where missing, and
// nothing of EDR's is asked. A Records catalog has Records 1's mandatory properties and recommendations, its items
// link, and its extent as Features 1's, whose core a Records API implements
function featuresChecks(collection: Collection, records: boolean): FieldCheck[] {
  const mandatory = records ? RECORDS1.catalogProperties : FEATURES1.collectionsSuccessB;
  const requires = (property: string) => required(records
    ? `A catalog SHALL include all the mandatory properties listed in Table 11, ${property} among them.`
    : `collection.yaml, the schema the collections response SHALL be based upon, requires ${property}.`);
  const notAskedHere = notAsked(`Not given; ${records ? 'Records 1' : 'Features 1'} doesn't ask for it.`);
  const items = (Array.isArray(collection.links) ? collection.links : []).filter(link => link?.rel === 'items');
  const type = (collection as { type?: unknown }).type;
  return [
    field('ID', mandatory, typeof collection.id != 'undefined', requires('an id')),
    ...(records ? [field('TYPE', RECORDS1.catalogProperties, type === 'Collection', type === undefined
      ? required('A catalog SHALL include all the mandatory properties listed in Table 11, a type with the fixed value of “Collection” among them.')
      : { ...required(`Its type is ${JSON.stringify(type)}, where Table 11 has the fixed value of “Collection”.`), brief: 'type, not “Collection”' })] : []),
    field('TITLE', records ? RECORDS1.catalogTitle : undefined, typeof collection.title != 'undefined',
      records ? recommended('A catalog SHOULD include the title property.') : notAskedHere),
    field('DESCRIPTION', records ? RECORDS1.catalogDescription : undefined, typeof collection.description != 'undefined',
      records ? recommended('A catalog SHOULD include the description property.') : notAskedHere),
    field('KEYWORDS', records ? RECORDS1.catalogKeywords : undefined, typeof collection.keywords != 'undefined',
      records ? recommended('Implementations SHOULD use the keywords property to provide free-form terms or tags associated with this catalog.') : notAskedHere),
    field('LINKS', mandatory, typeof collection.links != 'undefined', requires('links')),
    absentLink(field('ITEMS', records ? RECORDS1.catalogItemsLink : FEATURES1.collectionItemsLinks, items.length > 0, { ...required(records
      ? 'A link (relation: items) SHALL be included in the links section of the catalog pointing to an endpoint for accessing the records of this catalog via an API.'
      : 'For each feature collection included in the response, the links property of the collection SHALL include an item for each supported encoding with a link to the features resource (relation: items).'), brief: 'No items link' }, 'links'), 'items'),
    extentField(collection, FEATURES1.collectionExtent, records ? RECORDS_EXTENT : FEATURES_EXTENT),
    field('CRS', undefined, typeof collection.crs != 'undefined', notAskedHere),
  ];
}

// A link a standard asks for by its relation: given where one is named as the standard names it, by a URI (http or
// https) or a safe CURIE, and wrong where its rule is cited and the link has only the bare name some servers use
function relationField(name: FieldName, rel: string, rule: Cited | undefined, links: Collection['links'], rels: readonly string[], named: string): FieldCheck {
  const all = Array.isArray(links) ? links : [];
  const found = all.filter(link => typeof link?.rel === 'string' && rels.includes(link.rel));
  if (rule && found.length > 0 && !found.some(link => link.rel?.includes(':'))) {
    const says = `Its relation is “${found[0].rel}”, where the rule names ${named}.`;
    return { name, label: `links[rel=${rel}]`, rule, member: 'links', found: [{ severity: 'error', says, brief: `A ${rel} link with the bare relation “${found[0].rel}”`, at: `/links/${all.indexOf(found[0])}` }] };
  }
  return absentLink(field(name, rule, found.length > 0, { ...notAsked('Not given.'), brief: `No ${rel} link` }, 'links'), rel);
}

// A URI, which has a scheme ("http:", "urn:"), or a safe CURIE ("[EPSG:4326]")
const uriOrSafeCurie = (value: unknown) => typeof value === 'string' && (/^[A-Za-z][A-Za-z0-9+.-]*:\S+$/.test(value) || /^\[\S+\]$/.test(value));

// Maps 1's: what it says of a collection's description, the link to its map and its crs in the Collection Map class
// and the link to its map tilesets in the Map Tilesets class, each cited where the API declares the class. A collection
// with map tilesets and no map link isn't held to the map link, which is for a collection "available as a map". Maps 1
// asks nothing else of a collection, so the rest is shown under plain titles, and nothing of EDR's is asked
function mapsChecks(collection: Collection, conformsTo: readonly string[] | null): FieldCheck[] {
  const classes = declaredClasses(conformsTo, MAPS_CONF);
  const collectionMap = classes.has('collection-map');
  const notAskedHere = notAsked("Not given; Maps 1 doesn't ask for it.");
  const crs = collection.crs as unknown;
  const notUris = typeof crs === 'undefined' ? [] : (Array.isArray(crs) ? crs : [crs]).filter(value => !uriOrSafeCurie(value));
  const notUrisSays = `Not a URI or safe CURIE: ${listed(notUris)}.`;
  return [
    field('ID', undefined, typeof collection.id != 'undefined', notAskedHere),
    field('TITLE', undefined, typeof collection.title != 'undefined', notAskedHere),
    field('DESCRIPTION', undefined, typeof collection.description != 'undefined', notAskedHere),
    field('KEYWORDS', undefined, typeof collection.keywords != 'undefined', notAskedHere),
    field('LINKS', undefined, typeof collection.links != 'undefined', notAsked('Not given.')),
    relationField('MAP', 'map', collectionMap ? MAPS1.collectionMapLink : undefined, collection.links, OGC_REL.map,
      'https://www.opengis.net/def/rel/ogc/1.0/map or [ogc-rel:map]'),
    relationField('MAP TILESETS', 'tilesets-map', classes.has('tilesets') ? MAPS1.collectionTilesetsLink : undefined, collection.links, OGC_REL.tilesetsMap,
      'https://www.opengis.net/def/rel/ogc/1.0/tilesets-map'),
    extentField(collection, undefined, MAPS_EXTENT),
    // Where there's no list, "only https://www.opengis.net/def/crs/OGC/1.3/CRS84 SHALL be supported"
    // (/req/crs/crs-definition B)
    collectionMap && notUris.length > 0
      ? { name: 'CRS', rule: MAPS1.collectionCrs, found: [{ severity: 'error', says: notUrisSays, brief: 'crs, not URIs or safe CURIEs' }] }
      : field('CRS', collectionMap ? MAPS1.collectionCrs : undefined, typeof crs != 'undefined',
        notAsked('Not given, so only CRS84 is supported.')),
  ];
}

// A collection of none of the standards checked: what it gives is shown, and what it doesn't noted. Common Part 2, which
// has a collection's fields, isn't published yet, and checks cite only published standards, so nothing is cited
function otherChecks(collection: Collection): FieldCheck[] {
  const missing = notAsked('Not given.');
  return [
    field('ID', undefined, typeof collection.id != 'undefined', missing),
    field('TITLE', undefined, typeof collection.title != 'undefined', missing),
    field('DESCRIPTION', undefined, typeof collection.description != 'undefined', missing),
    field('KEYWORDS', undefined, typeof collection.keywords != 'undefined', missing),
    field('LINKS', undefined, typeof collection.links != 'undefined', missing),
    extentField(collection, undefined, OTHER_EXTENT),
    field('CRS', undefined, typeof collection.crs != 'undefined', missing),
  ];
}

const CHECKS: Record<CollectionStandard, (collection: Collection, conformsTo: readonly string[] | null) => FieldCheck[]> = {
  edr: edrChecks,
  maps: mapsChecks,
  features: collection => featuresChecks(collection, false),
  records: collection => featuresChecks(collection, true),
  other: otherChecks,
};

// What's said of a collection served under none of them
export const NOT_CHECKED = 'This collection is served under none of the standards checked here (EDR, Features, Records, Maps), so its fields are shown, not checked.';
// And in a few words
const NOT_CHECKED_BRIEF = 'Served under none of the standards checked';

const SPATIAL_REQUIRED = 'Missing or invalid spatial extent. Spatial extent with bounding box and CRS is required.';
const NO_SPATIAL = 'No spatial extent with a bounding box given.';

// What's wrong with the temporal or vertical extent, in a few words, by how its reading rates it: not given (a note),
// not readable (an error), or with nothing in it (an issue)
const PART_BRIEFS: Record<'temporal' | 'vertical', Record<ExtentFault['severity'], string>> = {
  temporal: { info: 'No extent.temporal', error: 'extent.temporal can’t be read', warning: 'extent.temporal has no times' },
  vertical: { info: 'No extent.vertical', error: 'extent.vertical can’t be read', warning: 'extent.vertical has no levels' },
};

// A part of the extent that nothing asks for: given, or what's wrong with it
const partFound = (fault: ExtentFault | null, check: CheckId, of: 'temporal' | 'vertical'): Found => ({
  severity: fault?.severity ?? 'pass', says: fault?.says ?? GIVEN, part: true, check, rule: null, at: `/extent/${of}`,
  ...(fault ? { brief: PART_BRIEFS[of][fault.severity] } : {}),
});

// What's missing of a spatial extent, in a few words
function spatialBrief(spatial: unknown, bbox: unknown): string {
  if (!spatial || typeof spatial !== 'object') return 'No extent.spatial';
  return bbox ? 'No extent.spatial.crs' : 'No extent.spatial.bbox';
}

// The extent, and its spatial, temporal and vertical parts: what's found of each
function extentField(collection: Collection, rule: Cited | undefined, rules: ExtentRules): FieldCheck {
  const extent = collection.extent;
  if (typeof extent === 'undefined') {
    return { name: 'EXTENT', rule, found: [missingFound(rules.missing)] };
  }
  const spatial = extent.spatial;
  const bbox = spatial && typeof spatial === 'object' && Array.isArray(spatial.bbox) && spatial.bbox.length > 0 ? spatial.bbox : null;
  const spatialGiven = Boolean(spatial && bbox && (spatial.crs || !rules.spatialRequired));
  const temporal = readTemporalExtent(extent.temporal).fault;
  const vertical = extent.vertical ? readVerticalExtent(extent.vertical).fault : null;
  const spatialPart = { part: true, check: 'fields.extent-spatial' as const, rule: null, at: '/extent/spatial' };
  const found: Found[] = [
    { severity: 'pass', says: GIVEN },
    spatialGiven ? { severity: 'pass', says: GIVEN, ...spatialPart }
      : { severity: rules.spatialRequired ? 'error' : 'info', says: rules.spatialRequired ? SPATIAL_REQUIRED : NO_SPATIAL, brief: spatialBrief(spatial, bbox), ...spatialPart },
    ...(spatialGiven && rules.bbox && !Array.isArray(bbox![0])
      ? [{ severity: 'error' as const, says: `This collection uses a flat array format instead of ${rules.bbox.standard} array-of-bbox-arrays format.`, brief: 'extent.spatial.bbox, a flat array, not an array of boxes', part: true, check: 'fields.extent-bbox' as const, rule: rules.bbox.rule, at: '/extent/spatial/bbox' }]
      : []),
    partFound(temporal, 'fields.extent-temporal', 'temporal'),
    ...(extent.vertical ? [partFound(vertical, 'fields.extent-vertical', 'vertical')] : []),
  ];
  return { name: 'EXTENT', rule, found };
}

// A collection's checks, by the standard it's served under, in the order of the letters of their statements in the EDR
// version cited, and those without one last, in the order above
function fieldChecksOf(collection: Collection, conformsTo: readonly string[] | null, version: CitedEdr['version']) {
  const standard = collectionStandard(collection, conformsTo);
  const checks = CHECKS[standard](collection, conformsTo)
    .map(check => ({ check, letter: collectionInfoLetter(check.rule, version) }))
    .sort((a, b) => (a.letter === b.letter ? 0 : a.letter === null ? 1 : b.letter === null ? -1 : a.letter < b.letter ? -1 : 1))
    .map(({ check }) => check);
  return { standard, checks };
}

// What one check found of a field, or of a part of it: its title, the field as the JSON spells it, what it found, the
// rule it rests on, and where the field is, if it's there. Where something's wrong, what in a few words. And where in
// the collection what it checked is, and whether that's given
export interface FieldFound {
  title: string;
  severity: Found['severity'];
  says: string;
  check: CheckId;
  rule?: Cited;
  path?: string;
  brief?: string;
  at: string;
  given: boolean;
}

// The deepest part of a pointer a collection gives: the pointer itself where it's given. A member set to undefined, as
// JSON can't have one, isn't
function nearest(collection: object, pointer: string): string {
  let value: unknown = collection;
  let reached = '';
  for (const segment of pointer.split('/').slice(1)) {
    const next = value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, segment) ? (value as Record<string, unknown>)[segment] : undefined;
    if (next === undefined) break;
    value = next;
    reached += `/${segment}`;
  }
  return reached;
}

// What the field checks found of a collection, in order, and the standard it was checked under. What each checked is
// its field's, or its part's
export function fieldsFound(collection: Collection, conformsTo: readonly string[] | null, version: CitedEdr['version']): { standard: CollectionStandard; found: FieldFound[] } {
  const { standard, checks } = fieldChecksOf(collection, conformsTo, version);
  const has = (member: string) => Object.prototype.hasOwnProperty.call(collection, member);
  return {
    standard,
    found: checks.flatMap(check => check.found.map((found): FieldFound => {
      const member = check.member ?? check.name.toLowerCase();
      const rule = found.rule === null ? undefined : found.rule ?? check.rule;
      const at = found.at ?? `/${member}`;
      return {
        title: found.part ? at.slice(1).split('/').join('.') : check.label ?? check.name.toLowerCase(),
        severity: found.severity,
        says: found.says,
        check: found.check ?? FIELD_CHECKS[check.name],
        ...(rule ? { rule } : {}),
        ...(has(member) ? { path: `/${member}` } : {}),
        ...(found.severity !== 'pass' ? { brief: found.brief ?? `No ${member}` } : {}),
        at,
        given: found.given ?? nearest(collection, at) === at,
      };
    })),
  };
}

// What the checks found of a collection's own document, as Checks lists them: each field and part as the JSON spells
// it, what's said of it, with the rule it rests on and where it is in the document, if it's there. What's wrong is
// titled as an entry's is, in a few words. A collection served under none of the standards checked says so first
export function collectionFieldFindings(collection: Collection, conformsTo: readonly string[] | null, version: CitedEdr['version']): CheckedFinding[] {
  const { standard, found } = fieldsFound(collection, conformsTo, version);
  return [
    ...(standard === 'other' ? [{ title: NOT_CHECKED_BRIEF, message: NOT_CHECKED, severity: 'info' as const, source: 'fields' as const, check: 'fields.standard' as const }] : []),
    ...found.map((line): CheckedFinding => ({
      ...(line.brief ? { title: line.brief } : {}),
      message: line.says,
      field: line.title,
      source: 'fields',
      severity: line.severity,
      check: line.check,
      ...(line.rule ? { rule: line.rule } : {}),
      ...(line.path ? { path: line.path } : {}),
    })),
  ];
}

// What a collection's own document's causes count of what its field checks found: all but what one of the document's
// schema findings reports already, whose cause counts it, as the load counts an entry's
export function countedFieldFindings(collection: Collection, conformsTo: readonly string[] | null, version: CitedEdr['version'], schemaFindings: readonly ValidationError[]): CheckedFinding[] {
  const line = (check: string | undefined, title: string | undefined) => `${check ?? ''}\u0000${title ?? ''}`;
  const reported = new Set(fieldsFound(collection, conformsTo, version).found.filter(found => reportedBy(found, schemaFindings).length > 0).map(found => line(found.check, found.title)));
  return collectionFieldFindings(collection, conformsTo, version).filter(finding => finding.field === undefined || !reported.has(line(finding.check, finding.field)));
}

// The schema findings that report what a field check found wrong, of the same collection: what it's about missing, where
// it isn't given, or wrong at it or within it, where it is. Only a problem reports it, as a note says nothing's wrong.
// Their pointers are within the collection, or within its entry in the list. The collection's own root, which its own
// document's findings call root, is the empty pointer
const REPORTS_MISSING: ReadonlySet<string> = new Set(['schema.required', 'schema.dependentRequired', 'schema.dependencies']);
export function reportedBy(found: FieldFound, findings: readonly ValidationError[]): ValidationError[] {
  if (found.severity === 'pass') return [];
  const cut = found.at.lastIndexOf('/');
  const parent = found.at.slice(0, cut);
  const last = found.at.slice(cut + 1);
  return findings.filter(finding => {
    if (!isProblem(finding) || finding.check?.startsWith('fields.')) return false;
    const path = (finding.path === 'root' ? '' : finding.path ?? '').replace(IN_ENTRY, '');
    if (path === parent && finding.member === last && finding.check !== undefined && REPORTS_MISSING.has(finding.check)) return true;
    return path === found.at || (found.given && path.startsWith(`${found.at}/`));
  });
}

// An entry's place in the list
const ENTRY_INDEX = /^\/collections\/(\d+)(?=\/|$)/;

// The field checks of every entry in a list of collections, as the load runs them on the list it has, with no request
// of their own: what they find, rated as they rate it, at its place in the entry, where the schemas haven't reported it
// already. The schemas' findings are the list's. A collection served under none of the standards checked has its
// fields shown, not checked, and only that is said of it
export function entryFieldFindings(list: readonly unknown[], conformsTo: readonly string[] | null | undefined, schemaFindings: readonly ValidationError[] | null | undefined): CheckedFinding[] {
  const { version } = citedEdrOf(conformsTo);
  const byEntry = new Map<number, ValidationError[]>();
  for (const finding of schemaFindings ?? []) {
    const index = ENTRY_INDEX.exec(finding.path ?? '')?.[1];
    if (index === undefined || !isProblem(finding)) continue;
    const of = byEntry.get(Number(index));
    if (of) of.push(finding);
    else byEntry.set(Number(index), [finding]);
  }
  const findings: CheckedFinding[] = [];
  list.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
    const collection = entry as Collection;
    const { standard, found } = fieldsFound(collection, conformsTo ?? null, version);
    const reported = byEntry.get(index) ?? [];
    const collectionId = collection.id ? String(collection.id) : undefined;
    const placed = (at: string) => ({ section: 'Collections', path: `/collections/${index}${nearest(collection, at)}`, ...(collectionId !== undefined ? { collectionId } : {}) });
    if (standard === 'other') {
      findings.push({ title: NOT_CHECKED_BRIEF, message: NOT_CHECKED, severity: 'info', check: 'fields.standard', ...placed('') });
      return;
    }
    for (const line of found) {
      if (line.severity === 'pass' || reportedBy(line, reported).length > 0) continue;
      findings.push({
        title: line.brief ?? line.title,
        message: line.says,
        severity: line.severity,
        check: line.check,
        ...placed(line.at),
        ...(line.rule ? { rule: line.rule } : {}),
      });
    }
  });
  return findings;
}
