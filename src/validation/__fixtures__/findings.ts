import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
import type { ValidationError, ValidationResult } from '../../types/api';
import { isProblem, serviceValid } from '../severity';
import SchemaValidator from '../../SchemaValidator';
import { entryFieldFindings } from '../../collectionFieldChecks';
import type { Collection } from '../../types/api';

// What the app found loading five real APIs on 2026-12-19, as the badge counts it: getCollections, then the API
// definition's structure and its lint, merged as OpenApiContext merges them. Trimmed to the fields grouping by cause
// reads, the values found cut at 300 characters, titles as the app words them now, and gzipped to keep the repo small.
// The field checks of each entry in /collections are computed as the load computes them, from each API's list and
// conformance as recorded on 2026-12-29 (recorded-collections.json.gz): lists that give the very schema findings
// harvested, each collection trimmed to what its field checks read
export const HARVESTS = {
  fmi: 'https://opendata.fmi.fi/edr',
  geomet: 'https://api.weather.gc.ca',
  meteocore: 'https://meteocore.app.meteo.fi/edr/',
  knmi: 'https://geoservices.knmi.nl/edr/',
  polytope: 'https://polytope-edr.lumi.apps.dte.destination-earth.eu/',
} as const;

export type HarvestName = keyof typeof HARVESTS;

// The classes that pick the app's schemas, as FMI and KNMI declared them on 2026-12-29. KNMI misspells Common 1's
// (…/1.0.conf/core), so the app reads none of Common 1
export const DECLARED = {
  fmi: [
    'http://www.opengis.net/spec/ogcapi-common-1/1.0/conf/core',
    'http://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections',
    'http://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/core',
    'http://www.opengis.net/spec/ogcapi-edr-1/1.0/conf/core',
  ],
  knmi: [
    'http://www.opengis.net/spec/ogcapi-edr-1/1.0/conf/core',
    'http://www.opengis.net/spec/ogcapi-common-1/1.0.conf/core',
    'http://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections',
  ],
} as const;

// The schemas a load checks each of the API's documents against, as SchemaValidator picks them by the classes declared
// (none: assumed), each passed. Its schemas are fetched: the caller serves them, as from the app's public directory
export async function checkedSections(conformsTo: readonly string[]): Promise<Pick<ValidationResult, 'landingPageValidation' | 'collectionsValidation' | 'conformanceValidation'>> {
  const validator = SchemaValidator.getInstance();
  await validator.loadSchemaBasedOnConformance([...conformsTo]);
  const passed = (result: { schemaResults?: { schema: string }[] }) => ({
    isValid: true, errors: null, schemaResults: (result.schemaResults ?? []).map(({ schema }) => ({ schema, isValid: true })),
  });
  return {
    landingPageValidation: passed(await validator.validateLandingPage({ links: [] })),
    collectionsValidation: passed(await validator.validateCollections({ links: [], collections: [] })),
    conformanceValidation: passed(await validator.validateConformance({ conformsTo })),
  };
}

// Each API's list of collections and conformance, as recorded
interface Recorded {
  api: string;
  conformsTo: string[];
  collections: Collection[];
}
let recorded: Record<HarvestName, Recorded> | null = null;
export function recordedCollections(name: HarvestName): Recorded {
  recorded ??= JSON.parse(gunzipSync(readFileSync(new URL('./recorded-collections.json.gz', import.meta.url))).toString('utf8')).apis as Record<HarvestName, Recorded>;
  return recorded[name];
}

// The list's own section, and the landing page's before it: the load's field checks come after them, as the list's
const BEFORE_FIELDS = /^(landing|collections$)/i;

export function harvestedFindings(name: HarvestName): ValidationError[] {
  const findings: ValidationError[] = JSON.parse(gunzipSync(readFileSync(new URL(`./${name}-findings.json.gz`, import.meta.url))).toString('utf8')).findings;
  const { collections, conformsTo } = recordedCollections(name);
  const listed = findings.filter(finding => finding.section === 'Collections');
  let after = 0;
  findings.forEach((finding, index) => {
    if (BEFORE_FIELDS.test(finding.section ?? '')) after = index + 1;
  });
  return [...findings.slice(0, after), ...entryFieldFindings(collections, conformsTo, listed), ...findings.slice(after)];
}

const harvestedResults = new Map<HarvestName, ValidationResult>();

// The result a load of the API gave, rebuilt from its findings as getCollections and OpenApiContext build it: every
// finding, each collection's in its entry in /collections, and each document's section, checked against the schemas
// its findings name. Once per API, so that what counts its causes counts the same arrays
export function harvestedResult(name: HarvestName): ValidationResult {
  const known = harvestedResults.get(name);
  if (known) return known;
  const findings = harvestedFindings(name);
  const collectionErrors: Record<string, ValidationError[]> = {};
  for (const finding of findings) {
    if (finding.collectionId !== undefined && finding.section === 'Collections') (collectionErrors[finding.collectionId] ??= []).push(finding);
  }
  const section = (named: string, schema: string) => {
    const errors = findings.filter(finding => (finding.section ?? '').toLowerCase() === named);
    const schemas = [...new Set(errors.map(finding => finding.schema).filter((each): each is string => typeof each === 'string'))];
    return {
      isValid: !errors.some(isProblem),
      errors: errors.length > 0 ? errors : null,
      schemaResults: (schemas.length > 0 ? schemas : [schema]).map(each => ({ schema: each, isValid: !errors.some(finding => finding.schema === each && isProblem(finding)) })),
    };
  };
  const result: ValidationResult = {
    isValid: false,
    errors: findings.length > 0 ? findings : null,
    schemaCount: 1,
    ...(Object.keys(collectionErrors).length > 0 ? { collectionErrors } : {}),
    landingPageValidation: section('landing page', 'Landing page schema'),
    collectionsValidation: section('collections', 'Collections schema'),
    conformanceValidation: section('conformance', 'Conformance schema'),
    openApiValidation: section('openapi', 'OpenAPI schema'),
  };
  result.isValid = serviceValid(result);
  harvestedResults.set(name, result);
  return result;
}
