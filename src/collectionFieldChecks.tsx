import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import type { ReactNode } from 'react';
import RuleLinks from './RuleLinks';
import { hasMapsSupport } from './api/maps';
import { declaredClasses } from './query/declared';
import { MAPS_CONF } from './query/mapOffer';
import { collectionInfoLetter, EDR, FEATURES1, MAPS1, RECORDS1, type CitedEdr } from './standards';
import { OGC_REL, type CheckedFinding, type Citation } from './types/api';
import TemporalExtent from './TemporalExtent';
import VerticalExtent from './VerticalExtent';
import { readTemporalExtent, type ExtentFault } from './utils/extents/temporal';
import { readVerticalExtent } from './utils/extents/vertical';
import { FIELD_CHECKS, type CheckId, type FieldName } from './validation/checks';
import { collectionStandard, type CollectionStandard } from './validation/collectionStandard';
import { Collection, normalizeHref } from './DataRetrievalAPI';

type Cited = Citation | readonly Citation[];

// A field's title, with the statement it's checked against
const titled = (title: ReactNode, rule?: Cited) => <AlertTitle>{title}{rule && <RuleLinks rule={rule} />}</AlertTitle>;

// What's checked of a collection, by the standard it's served under (collectionStandard), each field against what that
// standard says of it. EDR's are each against its statement of /req/edr/rc-collection-info. A check is lettered and
// placed by that statement, in the EDR version cited, so its letter is always its rule's. A field with no statement
// there in that version (data_queries in 1.1, which its collections.yaml requires) has no letter, and comes last. The
// statements with no check here: 1.1 H and I, 1.2 I and J, a radius query's distance units. Other standards' checks
// have no letters, and keep their order
// Its title is given citing its rule, or plain where the check doesn't apply
export interface Titles {
  cited: ReactNode;
  plain: ReactNode;
}

// What a check found, as Checks lists it: the field given, or what its standard says of it missing or wrong. A part of
// the field (its extent's spatial part) is named by its number under the field's letter, and checked as its own (check).
// Its rule is the check's (undefined), another's, or none (null), as a note under a plain title cites nothing
interface Found {
  severity: 'pass' | 'info' | 'warning' | 'error';
  says: string;
  part?: { number?: number; name: string };
  check?: CheckId;
  rule?: Cited | null;
}

export interface FieldCheck {
  name: FieldName;
  // What it's checked against; nothing where no standard of the collection's asks for it
  rule?: Cited;
  // The member of the collection it's about, where it isn't the name's: links, for a link the standard asks for
  member?: string;
  found: Found[];
  render: (title: Titles, letter: string | null) => ReactNode;
}

const GIVEN = 'Given.';

// What a missing field is: an error where the standard requires it, an issue where it recommends it, and a note, under
// a title citing nothing, where it doesn't ask for it
interface Missing {
  severity: 'error' | 'warning' | 'info';
  says: string;
}
const required = (says: string): Missing => ({ severity: 'error', says });
const recommended = (says: string): Missing => ({ severity: 'warning', says });
const notAsked = (says: string): Missing => ({ severity: 'info', says });
const missingFound = ({ severity, says }: Missing): Found => ({ severity, says, ...(severity === 'info' ? { rule: null } : {}) });

// A field: what it holds where it's given, and what its standard says where it isn't
function field(name: FieldName, rule: Cited | undefined, given: boolean, shown: () => ReactNode, missing: Missing, member?: string): FieldCheck {
  return {
    name,
    rule,
    member,
    found: [given ? { severity: 'pass', says: GIVEN } : missingFound(missing)],
    render: title => (given
      ? <Alert severity="success">{title.cited}{shown()}</Alert>
      : <Alert severity={missing.severity}>{missing.severity === 'info' ? title.plain : title.cited}{missing.says}</Alert>),
  };
}

const linksOf = (links: Collection['links']) => (Array.isArray(links) ? links : []).map((link, i) => {
  const normalizedHref = normalizeHref(link?.href);
  return normalizedHref ? (<div key={i}><Link href={normalizedHref}>{link.title ? link.title : link.rel}</Link> ({link.rel})</div>) : null;
});
// Keywords or CRSs, as a list
const listed = (values: unknown) => (Array.isArray(values) ? values.join(', ') : String(values));

// What a standard asks of a collection's extent: what a missing one is, whether a spatial extent with its boxes and CRS
// must be given, and the rule a box's shape rests on, with the standard it's named by, where there's one
export interface ExtentRules {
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
    field('ID', EDR.collectionId, typeof collection.id != 'undefined', () => collection.id,
      required('Every Collection within a collections array SHALL have a unique (within the array) id parameter.')),
    field('TITLE', EDR.collectionTitle, typeof collection.title != 'undefined', () => collection.title,
      recommended('Every Collection within a collections array SHOULD have a title parameter.')),
    field('DESCRIPTION', EDR.collectionDescription, typeof collection.description != 'undefined', () => collection.description,
      recommended('Every Collection within a collections array SHOULD have a description parameter.')),
    field('KEYWORDS', EDR.collectionKeywords, typeof collection.keywords != 'undefined', () => listed(collection.keywords),
      recommended('Every Collection within a collections array SHOULD have a keywords parameter.')),
    field('LINKS', EDR.collectionLinks, typeof collection.links != 'undefined', () => linksOf(collection.links),
      required('Every Collection within a collections array SHALL have a links parameter.')),
    extentField(collection, EDR.collectionExtent, EDR_EXTENT),
    field('DATA_QUERIES', EDR.collectionDataQueries, typeof collection.data_queries != 'undefined', () => dataQueriesOf(collection),
      maps
        ? notAsked('Not applicable — this collection is served via OGC API Maps, which uses link relations instead of data_queries.')
        : required('Every collection within a collections array SHALL have a data_queries parameter.')),
    field('CRS', EDR.collectionCrs, typeof collection.crs != 'undefined', () => listed(collection.crs),
      required('Every collection within a collections array SHALL have a crs parameter.')),
    field('OUTPUT_FORMATS', EDR.collectionOutputFormats, Array.isArray(collection.output_formats), () => collection.output_formats!.join(', '),
      maps
        ? notAsked('Not applicable — OGC API Maps collections advertise image formats via conformance classes rather than output_formats.')
        : required('Every collection within a collections array SHALL have an output_formats parameter.')),
    field('PARAMETER_NAMES', EDR.collectionParameterNames, typeof collection.parameter_names != 'undefined', () => parameterNamesOf(collection),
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
    field('ID', mandatory, typeof collection.id != 'undefined', () => collection.id, requires('an id')),
    ...(records ? [field('TYPE', RECORDS1.catalogProperties, type === 'Collection', () => type as string, required(type === undefined
      ? 'A catalog SHALL include all the mandatory properties listed in Table 11, a type with the fixed value of “Collection” among them.'
      : `Its type is ${JSON.stringify(type)}, where Table 11 has the fixed value of “Collection”.`))] : []),
    field('TITLE', records ? RECORDS1.catalogTitle : undefined, typeof collection.title != 'undefined', () => collection.title,
      records ? recommended('A catalog SHOULD include the title property.') : notAskedHere),
    field('DESCRIPTION', records ? RECORDS1.catalogDescription : undefined, typeof collection.description != 'undefined', () => collection.description,
      records ? recommended('A catalog SHOULD include the description property.') : notAskedHere),
    field('KEYWORDS', records ? RECORDS1.catalogKeywords : undefined, typeof collection.keywords != 'undefined', () => listed(collection.keywords),
      records ? recommended('Implementations SHOULD use the keywords property to provide free-form terms or tags associated with this catalog.') : notAskedHere),
    field('LINKS', mandatory, typeof collection.links != 'undefined', () => linksOf(collection.links), requires('links')),
    field('ITEMS', records ? RECORDS1.catalogItemsLink : FEATURES1.collectionItemsLinks, items.length > 0, () => linksOf(items), required(records
      ? 'A link (relation: items) SHALL be included in the links section of the catalog pointing to an endpoint for accessing the records of this catalog via an API.'
      : 'For each feature collection included in the response, the links property of the collection SHALL include an item for each supported encoding with a link to the features resource (relation: items).'), 'links'),
    extentField(collection, FEATURES1.collectionExtent, records ? RECORDS_EXTENT : FEATURES_EXTENT),
    field('CRS', undefined, typeof collection.crs != 'undefined', () => listed(collection.crs), notAskedHere),
  ];
}

// A link a standard asks for by its relation: given where one is named as the standard names it, by a URI (http or
// https) or a safe CURIE, and wrong where its rule is cited and the link has only the bare name some servers use
function relationField(name: FieldName, rule: Cited | undefined, links: Collection['links'], rels: readonly string[], named: string): FieldCheck {
  const found = (Array.isArray(links) ? links : []).filter(link => typeof link?.rel === 'string' && rels.includes(link.rel));
  if (rule && found.length > 0 && !found.some(link => link.rel?.includes(':'))) {
    const says = `Its relation is “${found[0].rel}”, where the rule names ${named}.`;
    return { name, rule, member: 'links', found: [{ severity: 'error', says }], render: title => <Alert severity="error">{title.cited}{says}</Alert> };
  }
  return field(name, rule, found.length > 0, () => linksOf(found), notAsked('Not given.'), 'links');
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
    field('ID', undefined, typeof collection.id != 'undefined', () => collection.id, notAskedHere),
    field('TITLE', undefined, typeof collection.title != 'undefined', () => collection.title, notAskedHere),
    field('DESCRIPTION', undefined, typeof collection.description != 'undefined', () => collection.description, notAskedHere),
    field('KEYWORDS', undefined, typeof collection.keywords != 'undefined', () => listed(collection.keywords), notAskedHere),
    field('LINKS', undefined, typeof collection.links != 'undefined', () => linksOf(collection.links), notAsked('Not given.')),
    relationField('MAP', collectionMap ? MAPS1.collectionMapLink : undefined, collection.links, OGC_REL.map,
      'https://www.opengis.net/def/rel/ogc/1.0/map or [ogc-rel:map]'),
    relationField('MAP TILESETS', classes.has('tilesets') ? MAPS1.collectionTilesetsLink : undefined, collection.links, OGC_REL.tilesetsMap,
      'https://www.opengis.net/def/rel/ogc/1.0/tilesets-map'),
    extentField(collection, undefined, MAPS_EXTENT),
    // Where there's no list, "only https://www.opengis.net/def/crs/OGC/1.3/CRS84 SHALL be supported"
    // (/req/crs/crs-definition B)
    collectionMap && notUris.length > 0
      ? { name: 'CRS', rule: MAPS1.collectionCrs, found: [{ severity: 'error', says: notUrisSays }], render: title => <Alert severity="error">{title.cited}{notUrisSays}</Alert> }
      : field('CRS', collectionMap ? MAPS1.collectionCrs : undefined, typeof crs != 'undefined', () => listed(crs),
        notAsked('Not given, so only CRS84 is supported.')),
  ];
}

// A collection of none of the standards checked: what it gives is shown, and what it doesn't noted. Common Part 2, which
// has a collection's fields, isn't published yet, and checks cite only published standards, so nothing is cited
function otherChecks(collection: Collection): FieldCheck[] {
  const missing = notAsked('Not given.');
  return [
    field('ID', undefined, typeof collection.id != 'undefined', () => collection.id, missing),
    field('TITLE', undefined, typeof collection.title != 'undefined', () => collection.title, missing),
    field('DESCRIPTION', undefined, typeof collection.description != 'undefined', () => collection.description, missing),
    field('KEYWORDS', undefined, typeof collection.keywords != 'undefined', () => listed(collection.keywords), missing),
    field('LINKS', undefined, typeof collection.links != 'undefined', () => linksOf(collection.links), missing),
    extentField(collection, undefined, OTHER_EXTENT),
    field('CRS', undefined, typeof collection.crs != 'undefined', () => listed(collection.crs), missing),
  ];
}

const CHECKS: Record<CollectionStandard, { checks: (collection: Collection, conformsTo: readonly string[] | null) => FieldCheck[]; extent: ExtentRules }> = {
  edr: { checks: edrChecks, extent: EDR_EXTENT },
  maps: { checks: mapsChecks, extent: MAPS_EXTENT },
  features: { checks: collection => featuresChecks(collection, false), extent: FEATURES_EXTENT },
  records: { checks: collection => featuresChecks(collection, true), extent: RECORDS_EXTENT },
  other: { checks: otherChecks, extent: OTHER_EXTENT },
};

// What's said of a collection served under none of them
export const NOT_CHECKED = 'This collection is served under none of the standards checked here (EDR, Features, Records, Maps), so its fields are shown, not checked.';

function dataQueriesOf(collection: Collection) {
  return Object.keys(collection.data_queries).map((key) => {
    const normalizedHref = normalizeHref(collection.data_queries[key]?.link?.href);
    return normalizedHref ? (
      <div key={key}>
        <Link href={normalizedHref}>
          {collection.data_queries[key].link.title ? collection.data_queries[key].link.title : collection.data_queries[key].link.rel}
        </Link> ({collection.data_queries[key].link.rel})
      </div>
    ) : null;
  });
}

function parameterNamesOf(collection: Collection) {
  return Array.isArray(collection.parameter_names)
    ? collection.parameter_names.map((param) => (
      <div key={param.id}>
        {param.label || param.id} ({param.type || 'unknown'})
      </div>
    ))
    : Object.keys(collection.parameter_names!).map((paramKey) => {
      const params = collection.parameter_names as { [key: string]: any };
      return (
        <div key={paramKey}>
          {params[paramKey]?.description || paramKey} ({params[paramKey]?.type || 'unknown'})
        </div>
      );
    });
}

const SPATIAL_REQUIRED = 'Missing or invalid spatial extent. Spatial extent with bounding box and CRS is required.';
const NO_SPATIAL = 'No spatial extent with a bounding box given.';
const LEGACY_BBOX = 'Legacy bbox format';
const spatialName = (rules: ExtentRules) => (rules.spatialRequired ? 'Spatial Extent (Mandatory)' : 'Spatial Extent (Optional)');

// A part of the extent shown under a plain title: given, or what's wrong with it
const partFound = (fault: ExtentFault | null, part: Found['part'], check: CheckId): Found => ({ severity: fault?.severity ?? 'pass', says: fault?.says ?? GIVEN, part, check, rule: null });

// The extent, and its spatial, temporal and vertical parts numbered under its letter: what's found of each, and how
// they're shown
function extentField(collection: Collection, rule: Cited | undefined, rules: ExtentRules): FieldCheck {
  const extent = collection.extent;
  if (typeof extent === 'undefined') {
    return { name: 'EXTENT', rule, found: [missingFound(rules.missing)], render: (title, number) => extentChecks(collection, title, number, rules) };
  }
  const spatial = extent.spatial;
  const bbox = spatial && typeof spatial === 'object' && Array.isArray(spatial.bbox) && spatial.bbox.length > 0 ? spatial.bbox : null;
  const spatialGiven = Boolean(spatial && bbox && (spatial.crs || !rules.spatialRequired));
  const temporal = readTemporalExtent(extent.temporal).fault;
  const vertical = extent.vertical ? readVerticalExtent(extent.vertical).fault : null;
  const found: Found[] = [
    { severity: 'pass', says: GIVEN },
    spatialGiven ? { severity: 'pass', says: GIVEN, part: { number: 1, name: spatialName(rules) }, check: 'fields.extent-spatial', rule: null }
      : { severity: rules.spatialRequired ? 'error' : 'info', says: rules.spatialRequired ? SPATIAL_REQUIRED : NO_SPATIAL, part: { number: 1, name: spatialName(rules) }, check: 'fields.extent-spatial', rule: null },
    ...(spatialGiven && rules.bbox && !Array.isArray(bbox![0])
      ? [{ severity: 'error' as const, says: `This collection uses a flat array format instead of ${rules.bbox.standard} array-of-bbox-arrays format.`, part: { name: LEGACY_BBOX }, check: 'fields.extent-bbox' as const, rule: rules.bbox.rule }]
      : []),
    partFound(temporal, { number: 2, name: 'Temporal Extent (Optional)' }, 'fields.extent-temporal'),
    ...(extent.vertical ? [partFound(vertical, { number: 3, name: 'Vertical Extent (Optional)' }, 'fields.extent-vertical')] : []),
  ];
  return { name: 'EXTENT', rule, found, render: (title, number) => extentChecks(collection, title, number, rules) };
}

// The extent, and its spatial, temporal and vertical parts numbered under its letter
function extentChecks(collection: Collection, title: Titles, number: string | null, rules: ExtentRules) {
  const part = (n: number, name: string) => (number ? `${number}.${n}: ${name}` : name);
  if (typeof collection.extent === 'undefined') {
    const { severity, says } = rules.missing;
    return (
      <Alert severity={severity}>
        {severity === 'info' ? title.plain : title.cited}
        {says}
      </Alert>
    );
  }
  const spatial = collection.extent.spatial;
  const bbox = spatial && typeof spatial === 'object' && Array.isArray(spatial.bbox) && spatial.bbox.length > 0 ? spatial.bbox : null;
  const spatialTitle = part(1, spatialName(rules));
  return (
    <Box sx={{ padding: 0, minWidth: 120 }}>
      <Alert severity="success">
        {title.cited}
        {rules.spatialRequired
          ? 'Collection extent information with spatial (mandatory), temporal and vertical components (optional).'
          : 'Collection extent information with spatial, temporal and vertical components (optional).'}
      </Alert>

      {spatial && bbox && (spatial.crs || !rules.spatialRequired) ? (
        <Box sx={{ ml: 2, mt: 1 }}>
          <Alert severity="success">
            <AlertTitle>{spatialTitle}</AlertTitle>
            {spatial.crs && <><strong>CRS:</strong> {spatial.crs}<br/></>}
            <strong>Bounding Box{Array.isArray(bbox[0]) && bbox.length > 1 ? 'es' : ''}:</strong><br/>
            {Array.isArray(bbox[0])
              ? (bbox as number[][]).map((bbox, idx) => (
                <div key={idx} style={{ marginLeft: '10px' }}>
                  Bbox {idx + 1}: [{bbox.join(', ')}]
                </div>
              ))
              : <div style={{ marginLeft: '10px' }}>[{(bbox as number[]).join(', ')}]</div>
            }
          </Alert>
          {/* The collections "SHALL be based upon the schema collections.yaml", which has an array of boxes: an error */}
          {rules.bbox && !Array.isArray(bbox[0]) && (
            <Alert severity="error" sx={{ mt: 1 }}>
              {titled(LEGACY_BBOX, rules.bbox.rule)}
              This collection uses a flat array format instead of {rules.bbox.standard} array-of-bbox-arrays format.
            </Alert>
          )}
        </Box>
      ) : rules.spatialRequired ? (
        <Box sx={{ ml: 2, mt: 1 }}>
          <Alert severity="error">
            <AlertTitle>{spatialTitle}</AlertTitle>
            {SPATIAL_REQUIRED}
          </Alert>
        </Box>
      ) : (
        <Box sx={{ ml: 2, mt: 1 }}>
          <Alert severity="info">
            <AlertTitle>{spatialTitle}</AlertTitle>
            {NO_SPATIAL}
          </Alert>
        </Box>
      )}

      <Box sx={{ ml: 2, mt: 1 }}>
        <TemporalExtent temporal={collection.extent.temporal} collectionId={collection.id} subsection={part(2, 'Temporal Extent (Optional)')} />
      </Box>

      {collection.extent?.vertical && (
        <Box sx={{ ml: 2, mt: 1 }}>
          <VerticalExtent vertical={collection.extent.vertical} collectionId={collection.id} subsection={part(3, 'Vertical Extent (Optional)')} />
        </Box>
      )}
    </Box>
  );
}

// A collection's checks, by the standard it's served under, each with the letter of its statement in the EDR version
// cited: by letter, and those without one last, in the order above. And what the standard asks of its extent
export function fieldChecksOf(collection: Collection, conformsTo: readonly string[] | null, version: CitedEdr['version']) {
  const standard = collectionStandard(collection, conformsTo);
  const { checks: checksOf, extent } = CHECKS[standard];
  const checks = checksOf(collection, conformsTo)
    .map(check => ({ check, letter: collectionInfoLetter(check.rule, version) }))
    .sort((a, b) => (a.letter === b.letter ? 0 : a.letter === null ? 1 : b.letter === null ? -1 : a.letter < b.letter ? -1 : 1));
  return { standard, checks, extent };
}

// A field's title, citing its rule, and plain
export const titlesOf = (name: string, rule: Cited | undefined): Titles => ({
  cited: titled(name, rule),
  plain: <AlertTitle>{name}</AlertTitle>,
});

// What the checks found of a collection's own document, as Checks lists them: each field and part under its title, with
// the rule it rests on and where it is in the document, if it's there. A collection served under none of the standards
// checked says so first. What each checked is its field's, or its part's
export function collectionFieldFindings(collection: Collection, conformsTo: readonly string[] | null, version: CitedEdr['version']): CheckedFinding[] {
  const { standard, checks } = fieldChecksOf(collection, conformsTo, version);
  const has = (member: string) => Object.prototype.hasOwnProperty.call(collection, member);
  return [
    ...(standard === 'other' ? [{ message: NOT_CHECKED, severity: 'info' as const, source: 'fields' as const, check: 'fields.standard' as const }] : []),
    ...checks.flatMap(({ check, letter }) => check.found.map((found): CheckedFinding => {
      const name = letter ? `${letter}: ${check.name}` : check.name;
      const title = !found.part ? name : found.part.number && letter ? `${letter}.${found.part.number}: ${found.part.name}` : found.part.name;
      const member = check.member ?? check.name.toLowerCase();
      const rule = found.rule === null ? undefined : found.rule ?? check.rule;
      return {
        message: `${title}: ${found.says}`,
        severity: found.severity,
        source: 'fields',
        check: found.check ?? FIELD_CHECKS[check.name],
        ...(has(member) ? { path: `/${member}` } : {}),
        ...(rule ? { rule } : {}),
      };
    })),
  ];
}
