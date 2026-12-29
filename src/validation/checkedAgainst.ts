import type { ValidationResult } from '../types/api';
import { schemaNamed, type NamedSchema } from '../SchemaValidator';
import { andList } from './causeText';

// The schema an API definition's structure was checked against, as OpenApiContext names it ("OpenAPI 3.1 schema"), and
// the name of its check against the collections
const OPENAPI_SCHEMA = /^(OpenAPI \d+\.\d+) schema$/;
const AGAINST_COLLECTIONS = 'EDR consistency';

const ASSUMED = 'assumed: the API declares no class the app knows';

// The load's schemas in words: each standard's together, "EDR 1.2 and EDR 1.0 (1.0.1 corrigendum), Common 1 and
// Common 2", Common's last as the others build on it. One of each standard is a plain list, "EDR 1.0 and Common 2"
function schemaWords(schemas: readonly NamedSchema[]): string {
  const byStandard = new Map<string, NamedSchema[]>();
  const ordered = [...schemas].sort((a, b) => Number(a.standard === 'common') - Number(b.standard === 'common') || a.order - b.order);
  for (const schema of ordered) {
    const same = byStandard.get(schema.standard) ?? [];
    if (!same.some(each => each.short === schema.short)) same.push(schema);
    byStandard.set(schema.standard, same);
  }
  const groups = [...byStandard.values()].map(group => group.map(schema => schema.short));
  return groups.every(group => group.length === 1) ? andList(groups.flat()) : groups.map(group => group.join(' and ')).join(', ');
}

// What the API was checked against, as the checks' footer says it: the schemas of the landing page, conformance and the
// collections, and whether they were assumed; the API definition's OpenAPI schema; and the API definition against the
// collections. Null where nothing was checked against anything, as where no schema could be loaded
export function checkedAgainst(validation: ValidationResult): string | null {
  const load = [validation.landingPageValidation, validation.conformanceValidation, validation.collectionsValidation]
    .flatMap(section => section?.schemaResults ?? [])
    .flatMap(result => schemaNamed(result.schema) ?? []);
  const definition = validation.openApiValidation?.schemaResults ?? [];
  const openApi = [...new Set(definition.flatMap(result => OPENAPI_SCHEMA.exec(result.schema)?.[1] ?? []))];
  const parts = [
    ...(load.length > 0 ? [load.some(schema => schema.assumed) ? `${schemaWords(load)}, ${ASSUMED}` : schemaWords(load)] : []),
    ...openApi,
  ];
  const againstCollections = definition.some(result => result.schema === AGAINST_COLLECTIONS);
  if (parts.length === 0) return againstCollections ? 'Checked the API definition against the collections.' : null;
  return `Checked against ${[...parts, ...(againstCollections ? ['the API definition against the collections'] : [])].join('; ')}.`;
}
