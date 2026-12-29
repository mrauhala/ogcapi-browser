import type { CheckedFinding, Citation, Collection, ValidationError } from '../../types/api';
import type { LintKeyword } from '../checks';
import { normalizeHref } from '../../utils/href';
import { EDR_QUERY_RULES } from '../../query/edrRules';
import { effectiveOutputFormats, parameterIdsOf, queryTypeOf, queryVariables, unitsFor } from '../../query/queryTypes';
import { findBrokenLocalRefs } from './refs';
import { matchOperation, type OperationEntry, type OperationIndex, type ResolvedParam } from './operationIndex';
import { COMMON1, EDR, OAS } from '../../standards';

const SCHEMA = 'EDR consistency';
const UNIT_PARAMS = new Set(['within-units', 'width-units', 'height-units']);
const MAX_LISTED = 3;

type Severity = NonNullable<ValidationError['severity']>;
type Cited = ValidationError['rule'];

// Where EDR says each query type's operation "SHALL include" (1.1: some "MUST include") a parameter
const REQUIRED_BY: Readonly<Record<string, Readonly<Record<string, Citation>>>> = {
  position: { coords: EDR.positionCoords },
  radius: { coords: EDR.radiusCoords, within: EDR.radiusWithin, 'within-units': EDR.radiusWithinUnits },
  area: { coords: EDR.areaCoords },
  cube: { bbox: EDR.cubeBbox },
  trajectory: { coords: EDR.trajectoryCoords },
  corridor: {
    coords: EDR.corridorCoords, 'corridor-width': EDR.corridorWidth, 'width-units': EDR.corridorWidthUnits,
    'corridor-height': EDR.corridorHeight, 'height-units': EDR.corridorHeightUnits,
  },
};
const requiredBy = (type: string, name: string): Citation[] => {
  const rule = REQUIRED_BY[type]?.[name];
  return rule ? [rule] : [];
};

// Each unit parameter's definition: "type: string"
const UNIT_DEFINITION: Readonly<Record<string, Citation>> = {
  'within-units': EDR.withinUnitsDefinition,
  'width-units': EDR.widthUnitsDefinition,
  'height-units': EDR.heightUnitsDefinition,
};

// Findings keyed by rule and subject, so a problem shared by many collections (generic paths,
// or the same flaw repeated on hundreds of per-collection paths) is reported once. What was checked is its keyword's,
// and the member at fault the parameter it's about, where it's about one. Its places are the collections, each at the
// path it was first found at for that collection
class Findings {
  private findings = new Map<string, { error: CheckedFinding; collections: Map<string, string> }>();

  add(key: string, severity: Severity, keyword: LintKeyword, member: string | undefined, path: string, message: string, collectionId?: string, rule?: Cited) {
    let finding = this.findings.get(key);
    if (!finding) {
      const check = `openapi.${keyword}` as const;
      finding = { error: { message, path, keyword, check, ...(member ? { member } : {}), severity, section: 'OpenAPI', schema: SCHEMA, type: 'schema', ...(rule ? { rule } : {}) }, collections: new Map() };
      this.findings.set(key, finding);
    }
    if (collectionId && !finding.collections.has(collectionId)) finding.collections.set(collectionId, path);
  }

  list(): CheckedFinding[] {
    return [...this.findings.values()].map(({ error, collections }) => {
      if (collections.size === 0) return error;
      const ids = [...collections.keys()];
      const listed = ids.slice(0, MAX_LISTED).join(', ') + (ids.length > MAX_LISTED ? ` +${ids.length - MAX_LISTED} more` : '');
      return {
        ...error,
        message: `${error.message} (${ids.length === 1 ? 'collection' : `${ids.length} collections`}: ${listed})`,
        params: { collections: ids },
        places: [...collections].map(([collectionId, path]) => ({ path, collectionId })),
      };
    });
  }
}

const sameValue = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// Values the collection offers that the parameter's enum doesn't allow
function notInEnum(param: ResolvedParam, offered: string[]) {
  const allowed = param.enumValues ?? [];
  return {
    missing: offered.filter(value => !allowed.some(option => sameValue(option, value))),
    caseOnly: offered.filter(value => !allowed.includes(value) && allowed.some(option => sameValue(option, value))),
  };
}

function lintParameterSchemas(index: OperationIndex, findings: Findings) {
  for (const entry of index.entries) {
    for (const param of entry.params) {
      const schema = param.schema;
      if (!schema) continue;
      if (schema.items !== undefined && schema.type === undefined) {
        findings.add(`items-without-array:${param.name}`, 'warning', 'schema-items-without-array', param.name, param.pointer,
          `Parameter ${param.name}: the schema has "items" but no "type": "array"`);
      }
      const type = schema.type;
      const types = Array.isArray(type) ? type : type === undefined ? [] : [type];
      if (UNIT_PARAMS.has(param.name) && types.length > 0 && !types.includes('string')) {
        findings.add(`unit-type:${param.name}`, 'warning', 'unit-not-string', param.name, param.pointer,
          `Parameter ${param.name} is typed ${types.join(' | ')}, but units are strings (e.g. km)`, undefined, UNIT_DEFINITION[param.name]);
      }
    }
  }
}

// The operation that returns a data query's data, which its output formats and parameters describe.
// A locations query's href is the location list (GeoJSON; EDR gives it no f or parameter-name): its
// data comes from /locations/{locationId}. Instances are metadata, and EDR's instances data query
// declares no output formats (instancesDataQuery.yaml), so there is nothing to compare.
function dataOperation(index: OperationIndex, type: string, href: string, listEntry: OperationEntry): OperationEntry | null {
  if (type === 'instances') return null;
  if (type !== 'locations') return listEntry;
  const url = new URL(href);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/location-id`;
  const byId = matchOperation(index, url.toString())?.entry;
  return byId && /^\{[^}]+\}$/.test(byId.segments[byId.segments.length - 1] ?? '') ? byId : null;
}

function lintDataQueries(index: OperationIndex, collections: Collection[], findings: Findings) {
  for (const collection of collections) {
    for (const queryKey of Object.keys(collection.data_queries ?? {})) {
      const href = normalizeHref(collection.data_queries[queryKey]?.link?.href);
      if (!href) continue;
      const type = queryTypeOf(collection, queryKey);
      const match = matchOperation(index, href);
      if (!match) {
        findings.add(`no-operation:${type}`, 'warning', 'missing-operation', undefined, '/paths',
          `The API definition describes no GET operation for ${type} queries`, collection.id);
        continue;
      }
      if (match.via === 'suffix') {
        // OpenAPI 3.0.3 §4.7.8: "The path is appended to the URL from the Server Object in order to construct the full URL."
        findings.add('servers-prefix', 'info', 'servers-mismatch', undefined, '/servers',
          "Operations match only when the servers URL is ignored: check the document's servers", collection.id, OAS.paths);
      }

      // Keyed by query type, not path: per-collection documents repeat the same flaw on every path
      const { entry } = match;
      const queryParam = (name: string) => entry.params.find(param => param.in === 'query' && param.name === name);
      const rule = EDR_QUERY_RULES[type];
      if (rule) {
        for (const name of rule.required) {
          const param = queryParam(name);
          if (!param) {
            // EDR's operation SHALL include it, and Common Part 1 needn't have the docs list every parameter
            findings.add(`undeclared:${type}:${name}`, 'warning', 'edr-required-undeclared', name, entry.pointer,
              `${type} queries: the API definition doesn't declare ${name}, which EDR requires`, collection.id, [...requiredBy(type, name), COMMON1.notEverything]);
          } else if (!param.required) {
            // The docs tell clients they may leave out what EDR's operation SHALL include: the server's to fix in its
            // docs, an issue. Not an error: the SHALL is on the operation, which the app hasn't tried. Where EDR differs
            // from itself, a note citing both: a radius operation SHALL include within-units, and its definition's
            // fragment has "required: false"
            findings.add(`optional:${type}:${name}`, name === 'within-units' ? 'info' : 'warning', 'edr-required-optional', name, param.pointer,
              `${type} queries: the API definition marks ${name} optional; EDR requires it`, collection.id,
              [...requiredBy(type, name), ...(name === 'within-units' ? [EDR.withinUnitsDefinition] : [])]);
          }
        }
        for (const param of entry.params) {
          if (param.in === 'query' && param.required && !rule.required.includes(param.name)) {
            findings.add(`over-required:${type}:${param.name}`, 'warning', 'required-beyond-edr', param.name, param.pointer,
              `${type} queries: the API definition requires ${param.name}, which EDR doesn't`, collection.id);
          }
        }
      }

      const dataEntry = dataOperation(index, type, href, entry);
      const dataParam = (name: string) => dataEntry?.params.find(param => param.in === 'query' && param.name === name);
      const formats = effectiveOutputFormats(collection, queryKey);
      const f = dataParam('f');
      if (dataEntry && !f && formats.length > 1) {
        // A data query without f can't pick its format; for list requests it's only a gap in the docs
        const listsOnly = !rule || rule.geometry === 'none';
        // 1.1: each operation "SHALL support a parameter f"; 1.2: a data query "SHOULD include an f query parameter"
        findings.add(`no-f:${type}`, listsOnly ? 'info' : 'warning', 'f-undeclared', 'f', dataEntry.pointer,
          `${type} queries: the API definition doesn't declare f, though the collection offers several output formats`, collection.id, [EDR.queryF, COMMON1.notEverything]);
      }
      if (f?.enumValues) {
        const { missing, caseOnly } = notInEnum(f, formats);
        // f's values are "based on an enumerated list of available options provided in the collections metadata", and
        // Common Part 1: "Parameter names and values SHALL be case sensitive." So a value in another case is another
        // value, which the docs don't allow, as for one missing: an issue
        missing.forEach(format => findings.add(`f-enum:${type}:${format}`, 'warning', 'enum-vs-metadata', 'f', f.pointer,
          `${type} queries: f doesn't allow ${format}, which the collection offers`, collection.id, [EDR.fResponseB, COMMON1.notEverything]));
        caseOnly.forEach(format => findings.add(`f-case:${type}:${format}`, 'warning', 'enum-case', 'f', f.pointer,
          `${type} queries: f allows ${format} only in different letter case, and values are case sensitive`, collection.id, COMMON1.caseSensitive));
      }

      const withinUnits = queryParam('within-units');
      if (type === 'radius' && withinUnits?.enumValues) {
        notInEnum(withinUnits, unitsFor(queryVariables(collection, queryKey), 'within')).missing.forEach(unit =>
          findings.add(`within-units-enum:${unit}`, 'warning', 'enum-vs-metadata', 'within-units', withinUnits.pointer,
            `radius queries: within-units doesn't allow ${unit}, which the collection lists in within_units`, collection.id, [EDR.withinUnitsDefinition, COMMON1.notEverything]));
      }

      const parameterName = dataParam('parameter-name');
      if (parameterName?.enumValues) {
        const { missing } = notInEnum(parameterName, parameterIdsOf(collection));
        if (missing.length > 0) {
          findings.add(`parameter-name-enum:${type}`, 'warning', 'enum-vs-metadata', 'parameter-name', parameterName.pointer,
            `${type} queries: parameter-name doesn't allow all of the collection's parameter_names (e.g. ${missing.slice(0, MAX_LISTED).join(', ')})`,
            collection.id, [EDR.parameterNameResponseB, COMMON1.notEverything]);
        }
      }

      for (const param of entry.params) {
        const value = match.pathParams[param.name];
        if (param.in === 'path' && param.enumValues && value !== undefined && !param.enumValues.includes(value)) {
          findings.add(`path-enum:${type}:${param.name}`, 'warning', 'enum-vs-metadata', param.name, param.pointer,
            `${type} queries: path parameter ${param.name} doesn't allow the collection's id`, collection.id);
        }
      }
    }
  }
}

// Check an API definition against EDR and the collections it should describe
export function lintOpenApiForEdr(index: OperationIndex, doc: unknown, collections: Collection[]): CheckedFinding[] {
  const findings = new Findings();
  findBrokenLocalRefs(doc).forEach(({ at, ref }) =>
    findings.add(`broken-ref:${at}`, 'error', 'broken-ref', undefined, at, `$ref ${ref} doesn't resolve`));
  lintParameterSchemas(index, findings);
  lintDataQueries(index, collections, findings);
  return findings.list();
}
