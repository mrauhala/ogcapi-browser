import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { COMMON1, EDR11, EDR12, FEATURES1, FEATURES2, MAPS1, RECORDS1 } from './standards';
import type { Collection, ValidationError } from './types/api';
import { publicUrl } from './utils/publicUrl';
import { collectionStandard, type CollectionStandard } from './validation/collectionStandard';
import { conformanceClassFindings as findingsOfClasses, type CheckedStandard } from './validation/conformanceClasses';
import { appFault, isProblem } from './validation/severity';
import { temporalValueForm } from './validation/temporalValues';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

// Schema type definitions
type SchemaType = 'edr-p1-v1.0' | 'edr-p1-v1.1' | 'edr-p1-v1.2' | 'features-p1-v1.0' | 'features-p2-v1.0' | 'common-p1-v1.0' | 'common-p2-v1.0' | 'records-p1-v1.0' | 'maps-p1-v1.0';

interface SchemaConfig {
  type: SchemaType;
  conformancePattern: string;
  displayName: string;
  schemas: {
    landingPage?: string;
    collections?: string;
    conformance?: string;
  };
  // The requirement each schema checks, where its standard's text has been read: "The content of that response SHALL
  // be based upon the [OpenAPI 3.0] schema landingPage.yaml" (confClasses.yaml, collections.yaml). A collection's own
  // document is checked against its collections schema's part for one collection, collection.yaml
  rules?: {
    landingPage?: ValidationError['rule'];
    collections?: ValidationError['rule'];
    conformance?: ValidationError['rule'];
    collection?: ValidationError['rule'];
  };
  // A rule for some of a collections schema's findings, by where they are within a collection, in place of the schema's own
  pathRules?: { path: RegExp; rule: ValidationError['rule'] }[];
  // The collections its collections schema checks the content of, by the standard each is served under (as
  // collectionStandard has it): a collection served under another standard isn't held to this one's schema. Every
  // collection where not given, as for Common Part 2, the base each standard's collection builds on
  collectionsOf?: readonly CollectionStandard[];
}

// Where in a collection a dimension's extent is, other than space and time: /extent/elevation/…
const ADDITIONAL_DIMENSION = /^\/extent\/(?!spatial(?:\/|$)|temporal(?:\/|$))[^/]+/;

// Configuration for all supported schemas - using individual schema files
const SCHEMA_CONFIGS: SchemaConfig[] = [
  {
    type: 'features-p1-v1.0',
    conformancePattern: '/spec/ogcapi-features-1/1.0/conf/core',
    displayName: 'OGC API Features Part 1 v1.0',
    schemas: {
      landingPage: '/schemas/individual/features-p1-v1.0/landingPage.json',
      collections: '/schemas/individual/features-p1-v1.0/collections.json',
      conformance: '/schemas/individual/features-p1-v1.0/confClasses.json'
    },
    rules: { landingPage: FEATURES1.rootSuccessB, collections: FEATURES1.collectionsSuccessB, conformance: FEATURES1.conformanceSuccessB, collection: FEATURES1.collectionSuccessB },
    // A Records catalog is a Features collection, with itemType record
    collectionsOf: ['features', 'records'],
  },
  {
    type: 'features-p2-v1.0',
    conformancePattern: '/spec/ogcapi-features-2/1.0/conf/crs',
    displayName: 'OGC API Features Part 2 v1.0 (CRS)',
    schemas: {
      // Features Part 2 only defines CRS extensions for collections, no landing page or conformance
      collections: '/schemas/individual/features-p2-v1.0/collections.json'
    },
    // The schema checks the crs list's entries are URIs
    rules: { collections: FEATURES2.crsUri },
    collectionsOf: ['features', 'records'],
  },
  {
    type: 'edr-p1-v1.2',
    conformancePattern: '/spec/ogcapi-edr-1/1.2/conf/core',
    displayName: 'OGC API EDR Part 1 v1.2',
    schemas: {
      landingPage: '/schemas/individual/edr-p1-v1.2/landingPage.json',
      collections: '/schemas/individual/edr-p1-v1.2/collections.json',
      conformance: '/schemas/individual/edr-p1-v1.2/confClasses.json'
    },
    rules: { landingPage: EDR12.rootSuccessB, collections: EDR12.collectionsSuccessB, conformance: EDR12.conformanceSuccessB, collection: EDR12.collectionSuccessB },
    collectionsOf: ['edr'],
  },
  {
    type: 'edr-p1-v1.1',
    conformancePattern: '/spec/ogcapi-edr-1/1.1/conf/core',
    displayName: 'OGC API EDR Part 1 v1.1',
    schemas: {
      landingPage: '/schemas/individual/edr-p1-v1.1/landingPage.json',
      collections: '/schemas/individual/edr-p1-v1.1/collections.json',
      conformance: '/schemas/individual/edr-p1-v1.1/confClasses.json'
    },
    rules: { landingPage: EDR11.rootSuccessB, collections: EDR11.collectionsSuccessB, conformance: EDR11.conformanceSuccessB, collection: EDR11.collectionSuccessB },
    collectionsOf: ['edr'],
  },
  {
    type: 'edr-p1-v1.0',
    conformancePattern: '/spec/ogcapi-edr-1/1.0/conf/core',
    // schemas.opengis.net's edr/1.0 holds the 1.0.1 corrigendum's (OGC 19-086r5), whose classes are still 1.0's
    displayName: 'OGC API EDR Part 1 v1.0 (1.0.1 corrigendum schemas)',
    schemas: {
      landingPage: '/schemas/individual/edr-p1-v1.0/landingPage.json',
      collections: '/schemas/individual/edr-p1-v1.0/collections.json',
      conformance: '/schemas/individual/edr-p1-v1.0/confClasses.json'
    },
    // EDR 1.0's text isn't cited: its requirements are cited as 1.1 words them
    rules: { landingPage: EDR11.rootSuccessB, collections: EDR11.collectionsSuccessB, conformance: EDR11.conformanceSuccessB, collection: EDR11.collectionSuccessB },
    collectionsOf: ['edr'],
  },
  {
    type: 'common-p1-v1.0',
    conformancePattern: '/spec/ogcapi-common-1/1.0/conf/core',
    displayName: 'OGC API Common Part 1: Core (v1.0)',
    schemas: {
      landingPage: '/schemas/individual/common-p1-v1.0/landingPage.json',
      conformance: '/schemas/individual/common-p1-v1.0/confClasses.json'
      // Note: Common doesn't define collections
    },
    rules: { landingPage: COMMON1.rootSuccessB, conformance: COMMON1.conformanceSuccessB },
  },
  {
    type: 'common-p2-v1.0',
    conformancePattern: '/spec/ogcapi-common-2/1.0/conf/collections',
    displayName: 'OGC API Common Part 2: Collections (v1.0)',
    schemas: {
      landingPage: '/schemas/individual/common-p2-v1.0/landingPage.json',
      conformance: '/schemas/individual/common-p2-v1.0/confClasses.json',
      collections: '/schemas/individual/common-p2-v1.0/collections.json'
    }
  },
  {
    type: 'records-p1-v1.0',
    conformancePattern: '/spec/ogcapi-records-1/1.0/conf/core',
    displayName: 'OGC API Records Part 1: Core (v1.0)',
    schemas: {
      landingPage: '/schemas/individual/records-p1-v1.0/landingPage.json',
      collections: '/schemas/individual/records-p1-v1.0/catalogs.json'
      // Note: Records doesn't have a conformance schema
    },
    // The landing page is Features Part 1's, which the records-api class requires; each catalog has Table 11's
    // properties, in the schema of /req/records-api/catalog-response
    rules: {
      landingPage: [RECORDS1.featuresApi, FEATURES1.rootSuccessB],
      collections: [RECORDS1.catalogsResponseB, RECORDS1.catalogProperties],
      collection: RECORDS1.catalogResponseA,
    },
    collectionsOf: ['records'],
  },
  {
    type: 'maps-p1-v1.0',
    conformancePattern: '/spec/ogcapi-maps-1/1.0/conf/core',
    displayName: 'OGC API Maps Part 1: Core (v1.0)',
    schemas: {
      landingPage: '/schemas/individual/maps-p1-v1.0/landingPage.json',
      collections: '/schemas/individual/maps-p1-v1.0/collections.json',
      conformance: '/schemas/individual/maps-p1-v1.0/confClasses.json'
    },
    // Maps names no schema of its own for these: the landing page and conformance shapes are Common Part 1's. Its
    // collections shape is Common Part 2's, not yet published, uncited here, but for the extent of a dimension beyond space and
    // time, which is Maps' own, extent-uad.yaml
    rules: { landingPage: COMMON1.rootSuccessB, conformance: COMMON1.conformanceSuccessB },
    pathRules: [{ path: ADDITIONAL_DIMENSION, rule: MAPS1.additionalDimensions }],
    collectionsOf: ['maps'],
  }
];

interface ValidatorSet {
  collections?: any;
  landingPage?: any;
  conformance?: any;
  // Its collections schema's part for one collection, compiled the first time a collection's own document is checked:
  // null where the schema has none
  collection?: ValidateFunction | null;
}

// EDR 1.2's text against OGC's schema for a data query's variables, which requires all of these. The text,
// /req/edr/rc-common-variables: B "A variables property MAY include a title property of type string", C "… MAY include
// an output_formats property which SHALL be a string array", D "… SHOULD include a default_output_format property of
// type string", F "… MAY include a crs_details property which SHALL be an array of objects", and nothing of a
// description. The text is followed over the schema: a MAY left out is a note, a SHOULD left out an issue
const VARIABLES_PATH = /^\/data_queries\/[^/]+\/link\/variables$/;
const VARIABLES_TEXT: Record<string, { severity: 'info' | 'warning'; says: string; rule?: ValidationError['rule'] }> = {
  title: { severity: 'info', says: 'EDR 1.2 says a variables property MAY include one, where its schema requires it', rule: EDR12.variablesTitle },
  output_formats: { severity: 'info', says: 'EDR 1.2 says a variables property MAY include one, where its schema requires it', rule: EDR12.variablesOutputFormats },
  default_output_format: { severity: 'warning', says: 'EDR 1.2 says a variables property SHOULD include one', rule: EDR12.variablesDefaultOutputFormat },
  crs_details: { severity: 'info', says: 'EDR 1.2 says a variables property MAY include one, where its schema requires it', rule: EDR12.variablesCrsDetails },
  description: { severity: 'info', says: "EDR 1.2's text doesn't ask for one, where its schema requires it" },
};

// EDR 1.0.1's and 1.1's schemas give a temporal extent's values format date-time, which their own description and
// examples don't keep to: a repeating interval, start/end, a time to the minute (see temporalValues.ts). The schema
// contradicts itself, which isn't the server's fault, so a value in one of those forms is a note. EDR 1.2 dropped the format
const TEMPORAL_VALUE_PATH = /^\/extent\/temporal\/values\/\d+$/;
const DATE_TIME_FAULT: Partial<Record<SchemaType, string>> = {
  'edr-p1-v1.0': "EDR 1.0.1's schema (the 1.0 corrigendum)",
  'edr-p1-v1.1': "EDR 1.1's schema",
};

// A schema's finding, with the schema it's of
type Found = ValidationError & { schemaType?: SchemaType };

// A schema error as the text rates it: where EDR 1.2's collections schema asks more than its text, and where EDR 1.0.1's
// and 1.1's contradict their own description of temporal values. By where it is within its collection (within), as a
// list's and a collection's own document's are rated alike
function asTheTextSays(error: Found, schemaType: SchemaType, within: string | null): Found {
  const fault = DATE_TIME_FAULT[schemaType];
  if (fault && error.keyword === 'format' && error.params?.format === 'date-time' && TEMPORAL_VALUE_PATH.test(within ?? '')) {
    const form = temporalValueForm(error.data);
    if (!form) return error;
    return {
      ...error,
      severity: 'info',
      message: `${error.path}: "${error.data}" is ${form}, as the schema's own description and examples give these values, though its format says date-time. That's a fault of ${fault}, not of the server: EDR 1.2 dropped the format.`,
    };
  }
  if (schemaType !== 'edr-p1-v1.2' || error.keyword !== 'required' || !VARIABLES_PATH.test(within ?? '')) return error;
  const missing = error.params?.missingProperty;
  const text = typeof missing === 'string' && Object.prototype.hasOwnProperty.call(VARIABLES_TEXT, missing) ? VARIABLES_TEXT[missing] : null;
  if (!text) return error;
  return { ...error, severity: text.severity, message: `${error.path}: no ${missing}. ${text.says}`, ...(text.rule ? { rule: text.rule } : {}) };
}

// A schema the API doesn't declare, used because it declares none the app has: its findings rest on a standard the
// server doesn't claim, so none is an error. Each is an issue, for the server to declare its classes or fix, and the
// schema's name says so
const UNDECLARED = ' (not declared: assumed)';
const asUndeclared = (error: Found): Found => (isProblem(error) ? { ...error, severity: 'warning' } : error);

// Where in a collections list one collection's own content is: /collections/0/…, by its place in the list
const IN_COLLECTION = /^\/collections\/(\d+)/;
// Where a finding in a list is within its collection: /extent/… for /collections/0/extent/…, and null for the list's own
const withinListed = (path: string): string | null => (IN_COLLECTION.test(path) ? path.replace(IN_COLLECTION, '') : null);

// Whether a collection is held to a schema: only where it's served under the schema's standard (a Maps collection isn't
// held to EDR's schema, on an API declaring both). A collection the app can't place under any standard ('other', as a
// coverage on a Features API), and any where the standards aren't known (null), are held to every schema, as before
function holds(config: SchemaConfig | undefined, standard: CollectionStandard | null): boolean {
  return !standard || standard === 'other' || !config?.collectionsOf || config.collectionsOf.includes(standard);
}

// Whether a schema's finding in a list counts: one in a collection's own content only where the collection is held to
// the schema. The document's own fields and links are held to every schema
function heldTo(path: string, config: SchemaConfig | undefined, standards: readonly (CollectionStandard | null)[]): boolean {
  const match = IN_COLLECTION.exec(path);
  return holds(config, match ? standards[Number(match[1])] ?? null : null);
}

// The part of a collections schema each collection in the list is held to, its collections' items, as the schema for a
// collection's own document: collection.yaml, which collections.yaml lists. Through an allOf, as Records' catalogs
// schema extends Features'. Null where the schema has none, as Features Part 2's, which adds the list's own crs
export function entrySchemaOf(schema: unknown): Json | null {
  if (!isObject(schema)) return null;
  const collections = isObject(schema.properties) ? schema.properties.collections : undefined;
  if (isObject(collections) && isObject(collections.items)) return collections.items;
  if (!Array.isArray(schema.allOf)) return null;
  const parts = schema.allOf.map(entrySchemaOf).filter((part): part is Json => part !== null);
  return parts.length > 0 ? { allOf: parts } : null;
}

// What the app says when it couldn't check at all: its own fault, not counted against the server
const NOTHING_LOADED = () => ({ valid: true, errors: [appFault('No schemas loaded. Validation skipped.')] });

interface SchemaSet {
  collections?: any;
  landingPage?: any;
  conformance?: any;
}

// This class handles validation against multiple OGC API individual schemas
export class SchemaValidator {
  private static instance: SchemaValidator;
  private loadedSchemas: Map<SchemaType, SchemaSet> = new Map();
  private validators: Map<SchemaType, ValidatorSet> = new Map();
  private schemaLoadError: string | null = null;
  // Whether the schemas loaded are a default, the API declaring none the app has
  private assumed = false;
  // What the API declares, which the schemas loaded are for
  private conformsTo: readonly string[] = [];
  private ajv: Ajv;

  private constructor() {
    this.ajv = new Ajv({
      allErrors: true,
      verbose: true,
      strict: false,
      validateFormats: true
    });
    addFormats(this.ajv);
  }

  public static getInstance(): SchemaValidator {
    if (!SchemaValidator.instance) {
      SchemaValidator.instance = new SchemaValidator();
    }
    return SchemaValidator.instance;
  }

  // The name a schema's results go under, which says when the API doesn't declare it
  private nameOf(displayName: string): string {
    return this.assumed ? `${displayName}${UNDECLARED}` : displayName;
  }

  // A schema's finding, which is no error where the API doesn't declare the schema
  private rated(error: Found): Found {
    return this.assumed ? asUndeclared(error) : error;
  }

  // A validator that threw: the app's own fault, which leaves the schema unchecked
  private couldNotCheck(displayName: string, error: unknown, extra: Pick<Found, 'schemaType'> = {}): Found {
    return { ...extra, ...appFault(`${displayName} could not be checked: ${error instanceof Error ? error.message : 'unknown error'}`, { schema: displayName }) };
  }

  /**
   * Detect and load all schemas that match the conformance classes
   * Clears previously loaded schemas to ensure only matching schemas are used
   */
  public async loadSchemaBasedOnConformance(conformsTo?: string[]): Promise<boolean> {
    this.conformsTo = conformsTo ?? [];
    if (!conformsTo || conformsTo.length === 0) {
      console.log('🎯 No conformance classes provided, defaulting to EDR Part 1 v1.1 schema');
      // Clear existing schemas before loading default
      this.loadedSchemas.clear();
      this.validators.clear();
      this.assumed = true;
      return this.loadSingleSchema('edr-p1-v1.1');
    }

    console.log(`🎯 Analyzing ${conformsTo.length} conformance classes...`);
    
    // Find all matching schemas
    const matchingSchemas: SchemaConfig[] = [];
    for (const config of SCHEMA_CONFIGS) {
      if (conformsTo.some(url => url.endsWith(config.conformancePattern))) {
        matchingSchemas.push(config);
        console.log(`   ✓ Found: ${config.displayName}`);
      }
    }

    if (matchingSchemas.length === 0) {
      console.log('🎯 No matching conformance classes found, defaulting to EDR Part 1 v1.1 schema');
      // Clear existing schemas before loading default
      this.loadedSchemas.clear();
      this.validators.clear();
      this.assumed = true;
      return this.loadSingleSchema('edr-p1-v1.1');
    }

    // Clear existing schemas to ensure only matching schemas are loaded
    console.log(`🧹 Clearing previously loaded schemas...`);
    this.loadedSchemas.clear();
    this.validators.clear();
    this.assumed = false;

    // Load all matching schemas
    console.log(`📥 Loading ${matchingSchemas.length} schema(s)...`);
    let allSuccess = true;
    
    for (const config of matchingSchemas) {
      const success = await this.loadSingleSchema(config.type);
      if (!success) {
        console.warn(`   ⚠️  Failed to load ${config.displayName}`);
        allSuccess = false;
      }
    }

    console.log(`✅ Schema loading complete. ${this.loadedSchemas.size} schema(s) ready for validation.`);
    return allSuccess;
  }

  /**
   * Load individual schema files for a specific schema type
   */
  private async loadSingleSchema(schemaType: SchemaType): Promise<boolean> {
    const config = SCHEMA_CONFIGS.find(c => c.type === schemaType);
    if (!config) {
      console.error(`❌ Unknown schema type: ${schemaType}`);
      return false;
    }

    try {
      console.log(`   📥 Loading ${config.displayName} individual schemas...`);
      
      const schemaSet: SchemaSet = {};
      const validatorSet: ValidatorSet = {};
      let loadedCount = 0;

      // Load landing page schema if available
      if (config.schemas.landingPage) {
        try {
          const response = await fetch(publicUrl(config.schemas.landingPage));
          if (response.ok) {
            schemaSet.landingPage = await response.json();
            validatorSet.landingPage = this.ajv.compile(schemaSet.landingPage);
            console.log(`      ✓ Landing page schema loaded`);
            loadedCount++;
          }
        } catch (error) {
          console.warn(`      ⚠️  Failed to load landing page schema:`, error);
        }
      }

      // Load collections schema if available
      if (config.schemas.collections) {
        try {
          const response = await fetch(publicUrl(config.schemas.collections));
          if (response.ok) {
            schemaSet.collections = await response.json();
            validatorSet.collections = this.ajv.compile(schemaSet.collections);
            console.log(`      ✓ Collections schema loaded`);
            loadedCount++;
          }
        } catch (error) {
          console.warn(`      ⚠️  Failed to load collections schema:`, error);
        }
      }

      // Load conformance schema if available
      if (config.schemas.conformance) {
        try {
          const response = await fetch(publicUrl(config.schemas.conformance));
          if (response.ok) {
            schemaSet.conformance = await response.json();
            validatorSet.conformance = this.ajv.compile(schemaSet.conformance);
            console.log(`      ✓ Conformance schema loaded`);
            loadedCount++;
          }
        } catch (error) {
          console.warn(`      ⚠️  Failed to load conformance schema:`, error);
        }
      }

      if (loadedCount === 0) {
        throw new Error('No schemas could be loaded');
      }

      // Store the schemas and validators
      this.loadedSchemas.set(schemaType, schemaSet);
      this.validators.set(schemaType, validatorSet);

      console.log(`   ✅ ${config.displayName}: ${loadedCount} schema(s) loaded`);
      return true;

    } catch (error) {
      console.error(`   ❌ Error loading ${config.displayName}:`, error);
      this.schemaLoadError = error instanceof Error ? error.message : 'Unknown error';
      return false;
    }
  }

  /**
   * Validate collections data against all loaded schemas
   */
  public async validateCollections(data: any): Promise<{ 
    valid: boolean; 
    errors: any[] | null; 
    collectionErrors?: { [collectionId: string]: any[] };
    schemaResults?: Array<{ schema: string; isValid: boolean }>;
  }> {
    if (this.validators.size === 0) return NOTHING_LOADED();

    console.log(`\n🔍 Validating collections against ${this.validators.size} schema(s)...`);
    const schemaNames = Array.from(this.validators.keys()).map(type => {
      const config = SCHEMA_CONFIGS.find(c => c.type === type);
      return config?.displayName || type;
    }).join(', ');
    console.log(`   Schemas: ${schemaNames}\n`);
    
    let overallValid = true;
    const allErrors: any[] = [];
    const collectionErrors: { [collectionId: string]: any[] } = {};
    const schemaResults: Array<{ schema: string; isValid: boolean }> = [];

    // Extract collection IDs from the data for mapping errors
    const collections = data?.collections || [];
    const collectionIndexMap: { [index: number]: string } = {};
    collections.forEach((col: any, index: number) => {
      if (col.id) {
        collectionIndexMap[index] = col.id;
      }
    });
    // The standard each collection is served under, by its place in the list, as its checks have it. Where the schemas
    // are assumed, the API's standards aren't known, and every collection is held to them
    const standards: (CollectionStandard | null)[] = this.assumed ? [] : collections.map((collection: unknown) =>
      (collection && typeof collection === 'object' ? collectionStandard(collection as Collection, this.conformsTo) : null));

    // Validate against each loaded schema
    this.validators.forEach((validatorSet, schemaType) => {
      if (!validatorSet.collections) {
        return;
      }

      const config = SCHEMA_CONFIGS.find(c => c.type === schemaType);
      const displayName = this.nameOf(config?.displayName || schemaType);

      try {
        const passed = validatorSet.collections(data);
        // As its standard's text rates each, and none an error where the API doesn't declare the schema
        const errors = passed || !validatorSet.collections.errors ? [] : validatorSet.collections.errors.map((error: any) => {
          const path = error.instancePath || error.dataPath || 'root';
          const within = withinListed(path);
          const rule = (within !== null ? config?.pathRules?.find(each => each.path.test(within))?.rule : undefined) ?? config?.rules?.collections;
          return this.rated(asTheTextSays({
            schema: displayName,
            schemaType: schemaType,
            section: 'Collections',
            path,
            message: `${error.instancePath || error.dataPath || ''}: ${error.message}`,
            keyword: error.keyword,
            params: error.params,
            data: error.data,
            ...(rule ? { rule } : {}),
          }, schemaType, within));
        }).filter((error: Found) => heldTo(error.path!, config, standards));
        // Valid where nothing found counts against the server: a MAY the schema requires doesn't
        const isValid = !errors.some(isProblem);

        // Record this schema's result
        schemaResults.push({
          schema: displayName,
          isValid: isValid
        });

        if (errors.length === 0) {
          console.log(`   ✅ ${displayName}: Valid`);
        } else {
          console.warn(`   ❌ ${displayName}: Validation FAILED`);
          if (!isValid) overallValid = false;

          // Group errors by collection and tag each error with collectionId
          errors.forEach((err: any) => {
            // Parse path to extract collection index: /collections/0/... or /collections/1/...
            const pathMatch = err.path.match(IN_COLLECTION);
            if (pathMatch) {
              const collectionIndex = parseInt(pathMatch[1], 10);
              const collectionId = collectionIndexMap[collectionIndex];
              if (collectionId) {
                err.collectionId = collectionId;
                if (!collectionErrors[collectionId]) {
                  collectionErrors[collectionId] = [];
                }
                collectionErrors[collectionId].push(err);
              }
            }
          });

          // Log first few errors for this schema
          console.warn(`      Errors from ${displayName}:`);
          errors.slice(0, 3).forEach((err: any) => {
            console.warn(`        • ${err.message}`);
          });
          if (errors.length > 3) {
            console.warn(`        ... and ${errors.length - 3} more errors`);
          }

          allErrors.push(...errors);
        }
      } catch (error) {
        // The app's own fault: the schema wasn't checked, and that says nothing of the server
        console.error(`   ❌ ${displayName}: Validation error:`, error);
        allErrors.push(this.couldNotCheck(displayName, error, { schemaType }));
      }
    });

    if (overallValid) {
      console.log(`\n✅ All validations passed!\n`);
    } else {
      console.warn(`\n⚠️  Validation completed with ${allErrors.length} error(s) across ${this.validators.size} schema(s)\n`);
    }

    return {
      valid: overallValid,
      errors: allErrors.length > 0 ? allErrors : null,
      collectionErrors: Object.keys(collectionErrors).length > 0 ? collectionErrors : undefined,
      schemaResults: schemaResults.length > 0 ? schemaResults : undefined
    };
  }

  // A collection's own document, /collections/{collectionId}, against what its entry in the list is held to: each loaded
  // collections schema's part for one collection, where the collection is served under that schema's standard (as
  // collectionStandard has it), its findings rated as the list's are
  public async validateCollection(data: unknown): Promise<{
    valid: boolean;
    errors: Found[] | null;
    schemaResults?: Array<{ schema: string; isValid: boolean }>;
  }> {
    if (this.validators.size === 0) return NOTHING_LOADED();
    const standard = this.assumed || !isObject(data) ? null : collectionStandard(data as unknown as Collection, this.conformsTo);

    let overallValid = true;
    const allErrors: Found[] = [];
    const schemaResults: Array<{ schema: string; isValid: boolean }> = [];
    this.validators.forEach((validatorSet, schemaType) => {
      const config = SCHEMA_CONFIGS.find(c => c.type === schemaType);
      if (!holds(config, standard)) return;
      const displayName = this.nameOf(config?.displayName || schemaType);
      try {
        const validate = this.collectionValidator(schemaType, validatorSet);
        if (!validate) return;
        const passed = validate(data);
        const errors: Found[] = passed || !validate.errors ? [] : validate.errors.map((error: ErrorObject) => {
          const within = error.instancePath;
          const path = within || 'root';
          const rule = config?.pathRules?.find(each => each.path.test(within))?.rule ?? config?.rules?.collection;
          return this.rated(asTheTextSays({
            schema: displayName,
            schemaType,
            section: 'Collection',
            path,
            message: `${within}: ${error.message}`,
            keyword: error.keyword,
            params: error.params,
            data: error.data,
            ...(rule ? { rule } : {}),
          }, schemaType, within));
        });
        const isValid = !errors.some(isProblem);
        schemaResults.push({ schema: displayName, isValid });
        if (!isValid) overallValid = false;
        allErrors.push(...errors);
      } catch (error) {
        // The app's own fault: the schema wasn't checked, and that says nothing of the server
        console.error(`   ❌ ${displayName}: Validation error:`, error);
        allErrors.push(this.couldNotCheck(displayName, error, { schemaType }));
      }
    });
    return {
      valid: overallValid,
      errors: allErrors.length > 0 ? allErrors : null,
      schemaResults: schemaResults.length > 0 ? schemaResults : undefined,
    };
  }

  // A collections schema's part for one collection, compiled the first time it's asked for
  private collectionValidator(schemaType: SchemaType, validatorSet: ValidatorSet) {
    if (validatorSet.collection === undefined) {
      const entry = entrySchemaOf(this.loadedSchemas.get(schemaType)?.collections);
      validatorSet.collection = entry ? this.ajv.compile(entry) : null;
    }
    return validatorSet.collection;
  }

  // The rule a schema's results for a document rest on, by the name they're given under, where its standard's text has
  // been read
  public ruleOf(schemaName: string, document: keyof NonNullable<SchemaConfig['rules']>): ValidationError['rule'] {
    return SCHEMA_CONFIGS.find(config => this.nameOf(config.displayName) === schemaName)?.rules?.[document];
  }

  /**
   * Validate landing page data against all loaded schemas
   */
  public async validateLandingPage(data: any): Promise<{ 
    valid: boolean; 
    errors: any[] | null;
    schemaResults?: Array<{ schema: string; isValid: boolean }>;
  }> {
    if (this.validators.size === 0) return NOTHING_LOADED();

    console.log(`🔍 Validating landing page against ${this.validators.size} schema(s)...`);

    let overallValid = true;
    const allErrors: any[] = [];
    const schemaResults: Array<{ schema: string; isValid: boolean }> = [];

    this.validators.forEach((validatorSet, schemaType) => {
      if (!validatorSet.landingPage) {
        return;
      }

      const config = SCHEMA_CONFIGS.find(c => c.type === schemaType);
      const displayName = this.nameOf(config?.displayName || schemaType);

      try {
        const isValid = validatorSet.landingPage(data);
        
        // Record this schema's result
        schemaResults.push({
          schema: displayName,
          isValid: isValid
        });
        
        if (isValid) {
          console.log(`   ✅ ${displayName}: Valid`);
        } else {
          console.warn(`   ⚠️  ${displayName}: Validation issues found`);
          overallValid = false;
          
          if (validatorSet.landingPage.errors) {
            const errors = validatorSet.landingPage.errors.map((error: any) => this.rated({
              schema: displayName,
              section: 'Landing Page',
              path: error.instancePath || error.dataPath || 'root',
              message: `${error.instancePath || error.dataPath || ''}: ${error.message}`,
              keyword: error.keyword,
              params: error.params,
              data: error.data,
              ...(config?.rules?.landingPage ? { rule: config.rules.landingPage } : {}),
            }));
            allErrors.push(...errors);
          }
        }
      } catch (error) {
        // The app's own fault: the schema wasn't checked, and that says nothing of the server
        console.error(`   ❌ ${displayName}: Validation error:`, error);
        allErrors.push(this.couldNotCheck(displayName, error));
      }
    });

    return {
      valid: overallValid,
      errors: allErrors.length > 0 ? allErrors : null,
      schemaResults: schemaResults.length > 0 ? schemaResults : undefined
    };
  }

  /**
   * Validate conformance data against all loaded schemas
   */
  public async validateConformance(data: any): Promise<{ 
    valid: boolean; 
    errors: any[] | null;
    schemaResults?: Array<{ schema: string; isValid: boolean }>;
  }> {
    if (this.validators.size === 0) return NOTHING_LOADED();

    console.log(`🔍 Validating conformance against ${this.validators.size} schema(s)...`);

    let overallValid = true;
    const allErrors: any[] = [];
    const schemaResults: Array<{ schema: string; isValid: boolean }> = [];

    this.validators.forEach((validatorSet, schemaType) => {
      if (!validatorSet.conformance) {
        return;
      }

      const config = SCHEMA_CONFIGS.find(c => c.type === schemaType);
      const displayName = this.nameOf(config?.displayName || schemaType);

      try {
        const isValid = validatorSet.conformance(data);
        
        // Record this schema's result
        schemaResults.push({
          schema: displayName,
          isValid: isValid
        });
        
        if (isValid) {
          console.log(`   ✅ ${displayName}: Valid`);
        } else {
          console.warn(`   ⚠️  ${displayName}: Validation issues found`);
          overallValid = false;
          
          if (validatorSet.conformance.errors) {
            const errors = validatorSet.conformance.errors.map((error: any) => this.rated({
              schema: displayName,
              section: 'Conformance',
              path: error.instancePath || error.dataPath || 'root',
              message: `${error.instancePath || error.dataPath || ''}: ${error.message}`,
              keyword: error.keyword,
              params: error.params,
              data: error.data,
              ...(config?.rules?.conformance ? { rule: config.rules.conformance } : {}),
            }));
            allErrors.push(...errors);
          }
        }
      } catch (error) {
        // The app's own fault: the schema wasn't checked, and that says nothing of the server
        console.error(`   ❌ ${displayName}: Validation error:`, error);
        allErrors.push(this.couldNotCheck(displayName, error));
      }
    });

    return {
      valid: overallValid,
      errors: allErrors.length > 0 ? allErrors : null,
      schemaResults: schemaResults.length > 0 ? schemaResults : undefined
    };
  }

  // Findings for the conformance classes declared under a standard the app checks that aren't one of its classes, with
  // what that left unchecked. Call it after loadSchemaBasedOnConformance, whose schemas it says were used
  public conformanceClassFindings(conformsTo: readonly unknown[]): ValidationError[] {
    const standards = new Map<string, CheckedStandard>();
    for (const config of SCHEMA_CONFIGS) {
      // /spec/ogcapi-edr-1/1.2/conf/core
      const [, , id, version] = config.conformancePattern.split('/');
      const standard = standards.get(id) ?? { id, versions: [], checked: 'none' };
      if (!standard.versions.includes(version)) standard.versions.push(version);
      if (this.loadedSchemas.has(config.type)) {
        standard.checked = this.assumed ? 'assumed' : 'declared';
        if (this.assumed) standard.assumedVersion = version;
      }
      standards.set(id, standard);
    }
    return findingsOfClasses(conformsTo, [...standards.values()]);
  }

  public isLoaded(): boolean {
    return this.loadedSchemas.size > 0;
  }

  public getLoadError(): string | null {
    return this.schemaLoadError;
  }

  public getLoadedSchemaCount(): number {
    return this.loadedSchemas.size;
  }

  public getLoadedSchemaUrls(): string[] {
    const urls: string[] = [];
    this.loadedSchemas.forEach((_schemaSet, schemaType) => {
      const config = SCHEMA_CONFIGS.find(c => c.type === schemaType);
      if (config) {
        if (config.schemas.landingPage) urls.push(config.schemas.landingPage);
        if (config.schemas.collections) urls.push(config.schemas.collections);
        if (config.schemas.conformance) urls.push(config.schemas.conformance);
      }
    });
    return urls;
  }
}

export default SchemaValidator;
