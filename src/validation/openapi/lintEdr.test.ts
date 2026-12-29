import { describe, expect, it } from 'vitest';
import { COMMON1, EDR, OAS } from '../../standards';
import type { Collection } from '../../types/api';
import { lintOpenApiForEdr } from './lintEdr';
import { buildOperationIndex } from './operationIndex';
import { parseServiceDescription } from './loadServiceDescription';
import { fixtureCollections, fixtureText, SERVERS, type ServerName } from './__fixtures__/servers';

async function lint(server: ServerName) {
  const { doc } = await parseServiceDescription(fixtureText(SERVERS[server].doc));
  return lintOpenApiForEdr(buildOperationIndex({ url: SERVERS[server].docUrl, doc }), doc, fixtureCollections(server));
}

const summary = (findings: Awaited<ReturnType<typeof lint>>) =>
  findings.map(finding => `${finding.severity} ${finding.keyword}: ${finding.message.replace(/ \((\d+ )?collections?: .*\)$/, '')}`).sort();

describe('lintOpenApiForEdr on the real servers', () => {
  // Docs that tell clients they may leave out what EDR requires are the server's to fix: issues
  it('FMI: resolution schemas, cube requiring coords, optional corridor height, f on lists', async () => {
    expect(summary(await lint('fmi'))).toEqual([
      'warning edr-required-optional: corridor queries: the API definition marks corridor-height optional; EDR requires it',
      'warning edr-required-optional: corridor queries: the API definition marks height-units optional; EDR requires it',
      "warning required-beyond-edr: cube queries: the API definition requires coords, which EDR doesn't",
      'warning schema-items-without-array: Parameter resolution-x: the schema has "items" but no "type": "array"',
      'warning schema-items-without-array: Parameter resolution-y: the schema has "items" but no "type": "array"',
      'warning schema-items-without-array: Parameter resolution-z: the schema has "items" but no "type": "array"',
    ]);
  });

  it('DWD: consistent', async () => {
    expect(await lint('dwd')).toEqual([]);
  });

  it('MeteoCore: consistent (its locations and instances formats are checked where EDR puts them)', async () => {
    expect(summary(await lint('meteocore'))).toEqual([]);
  });

  it('Met Office: within-units typed as a number, missing paths for model collections', async () => {
    const findings = summary(await lint('metoffice'));
    expect(findings).toContain('warning unit-not-string: Parameter within-units is typed number, but units are strings (e.g. km)');
    expect(findings.filter(f => f.startsWith('warning missing-operation')).length).toBe(8);
    expect(findings).toHaveLength(9);
  });

  it('MET Norway: consistent; Meteogate: a note', async () => {
    expect(summary(await lint('metno'))).toEqual([]);
    expect(summary(await lint('meteogate'))).toEqual([
      'info edr-required-optional: radius queries: the API definition marks within-units optional; EDR requires it',
    ]);
  });

  it('points findings at the document location and lists affected collections', async () => {
    const cube = (await lint('fmi')).find(finding => finding.keyword === 'required-beyond-edr');
    expect(cube).toMatchObject({ section: 'OpenAPI', schema: 'EDR consistency', path: expect.stringMatching(/^\/paths\/~1collections~1\{collectionId\}~1cube\/get\/parameters\/\d+$/) });
    expect(cube?.params?.collections).toContain('ecmwf_painepinta');
    // Each collection is one of its places, and the message still names them
    expect(cube?.places?.map(place => place.collectionId)).toEqual(cube?.params?.collections);
    expect(cube?.places?.every(place => place.path === cube.path)).toBe(true);
    expect(cube?.message).toMatch(/ \(\d+ collections: (\w+, ){2}\w+ \+\d+ more\)$/);
  });
});

describe('lintOpenApiForEdr rules', () => {
  const collection = {
    id: 'c', links: [], crs: [], output_formats: null,
    parameter_names: { temp: { type: 'Parameter' }, wind: { type: 'Parameter' } },
    data_queries: {
      radius: {
        link: {
          href: 'https://x.org/edr/collections/c/radius',
          variables: { query_type: 'radius', output_formats: ['CoverageJSON', 'GeoJSON'], within_units: ['km', 'mi'] },
        },
      },
    },
  } as unknown as Collection;

  const run = (parameters: unknown[], extra: Record<string, unknown> = {}) => {
    const doc = { openapi: '3.1.0', servers: [{ url: 'https://x.org/edr' }], paths: { '/collections/{id}/radius': { get: { parameters } } }, ...extra };
    return lintOpenApiForEdr(buildOperationIndex({ url: 'https://x.org/edr/api', doc }), doc, [collection]).map(f => `${f.severity} ${f.keyword}`).sort();
  };
  const param = (name: string, schema: object, required = true) => ({ name, in: 'query', required, schema });
  const complete = [
    { name: 'id', in: 'path', required: true, schema: { type: 'string', enum: ['c'] } },
    param('coords', { type: 'string' }), param('within', { type: 'number' }), param('within-units', { type: 'string', enum: ['km', 'mi'] }),
    param('f', { type: 'string', enum: ['CoverageJSON', 'GeoJSON'] }, false),
    param('parameter-name', { type: 'array', items: { enum: ['temp', 'wind'] } }, false),
  ];

  it('places a finding for many collections at the path it was found at for each', () => {
    const radius = (id: string) => ({ ...collection, id, data_queries: { radius: { link: { ...collection.data_queries.radius!.link, href: `https://x.org/edr/collections/${id}/radius` } } } }) as Collection;
    const doc = {
      openapi: '3.1.0', servers: [{ url: 'https://x.org/edr' }], components: { schemas: { a: { $ref: '#/nowhere' } } },
      paths: Object.fromEntries(['c', 'd'].map(id => [`/collections/${id}/radius`, { get: { parameters: [param('coords', { type: 'string' }, false), ...complete.slice(2)] } }])),
    };
    const findings = lintOpenApiForEdr(buildOperationIndex({ url: 'https://x.org/edr/api', doc }), doc, [radius('c'), radius('d')]);
    const optional = findings.find(finding => finding.keyword === 'edr-required-optional');
    expect(optional?.places).toEqual([
      { path: '/paths/~1collections~1c~1radius/get/parameters/0', collectionId: 'c' },
      { path: '/paths/~1collections~1d~1radius/get/parameters/0', collectionId: 'd' },
    ]);
    expect(optional?.path).toBe('/paths/~1collections~1c~1radius/get/parameters/0');
    expect(optional?.message).toBe('radius queries: the API definition marks coords optional; EDR requires it (2 collections: c, d)');
    // One about no collection has no places
    const broken = findings.find(finding => finding.keyword === 'broken-ref');
    expect(broken?.path).toBe('/components/schemas/a');
    expect(broken).not.toHaveProperty('places');
  });

  it('accepts a document consistent with EDR and the metadata', () => {
    expect(run(complete)).toEqual([]);
  });

  it('flags enums that leave out what the collection offers', () => {
    expect(run([
      { name: 'id', in: 'path', required: true, schema: { enum: ['other'] } },
      param('coords', {}), param('within', {}), param('within-units', { enum: ['km'] }),
      param('f', { enum: ['coveragejson'] }, false),
      param('parameter-name', { type: 'array', items: { enum: ['temp'] } }, false),
    ])).toEqual([
      // A value in another case is another value: Common's "Parameter names and values SHALL be case sensitive"
      'warning enum-case', 'warning enum-vs-metadata', 'warning enum-vs-metadata', 'warning enum-vs-metadata', 'warning enum-vs-metadata',
    ]);
  });

  // Where EDR differs from itself, a note citing both; otherwise the docs are the server's to fix
  it('makes an issue of a parameter EDR requires marked optional, and a note of within-units', () => {
    const severities = (parameters: unknown[]) => run(parameters).filter(found => found.endsWith('edr-required-optional'));
    expect(severities([...complete.slice(0, 1), param('coords', { type: 'string' }, false), ...complete.slice(2)])).toEqual(['warning edr-required-optional']);
    expect(severities([...complete.slice(0, 3), param('within-units', { type: 'string', enum: ['km', 'mi'] }, false), ...complete.slice(4)])).toEqual(['info edr-required-optional']);
  });

  // EDR 1.2: the locations list takes no f (paths/queries/locations.yaml); a location's data, and so
  // the query's output_formats, come from /locations/{locationId}. MeteoCore's production docs.
  it("checks a locations query's formats against /locations/{locationId}, not the list", () => {
    const locations = {
      id: 'c', links: [], crs: [], output_formats: null,
      data_queries: { locations: { link: { href: 'https://x.org/edr/collections/c/locations', variables: { query_type: 'locations', output_formats: ['CoverageJSON', 'PNG'] } } } },
    } as unknown as Collection;
    const lint = (byIdFormats: string[] | null) => {
      const paths: Record<string, unknown> = { '/collections/{id}/locations': { get: { parameters: [param('f', { enum: ['GeoJSON', 'HTML'] }, false)] } } };
      if (byIdFormats) paths['/collections/{id}/locations/{locationId}'] = { get: { parameters: [param('f', { enum: byIdFormats }, false)] } };
      const doc = { openapi: '3.1.0', servers: [{ url: 'https://x.org/edr' }], paths };
      return lintOpenApiForEdr(buildOperationIndex({ url: 'https://x.org/edr/api', doc }), doc, [locations]);
    };
    expect(lint(['CoverageJSON', 'PNG', 'HTML'])).toEqual([]);
    expect(lint(['CoverageJSON', 'HTML'])).toMatchObject([{ keyword: 'enum-vs-metadata', path: '/paths/~1collections~1{id}~1locations~1{locationId}/get/parameters/0' }]);
    expect(lint(null)).toEqual([]); // the list alone describes no data formats
  });

  // EDR 1.2: an instances data query declares no output formats (instancesDataQuery.yaml) and
  // /instances takes the core f (json, html), so the collection's formats don't apply
  it("doesn't check instances against the collection's output formats", () => {
    const instances = {
      id: 'c', links: [], crs: [], output_formats: ['CoverageJSON', 'PNG', 'HTML'],
      data_queries: { instances: { link: { href: 'https://x.org/edr/collections/c/instances', variables: { query_type: 'instances' } } } },
    } as unknown as Collection;
    const doc = { openapi: '3.1.0', servers: [{ url: 'https://x.org/edr' }], paths: { '/collections/{id}/instances': { get: { parameters: [param('f', { enum: ['json', 'html'] }, false)] } } } };
    expect(lintOpenApiForEdr(buildOperationIndex({ url: 'https://x.org/edr/api', doc }), doc, [instances])).toEqual([]);
  });

  it('cites what each finding rests on, and where EDR differs from itself on within-units', () => {
    const doc = (parameters: unknown[], servers = 'https://x.org/edr') => ({ openapi: '3.1.0', servers: [{ url: servers }], paths: { '/collections/{id}/radius': { get: { parameters } } } });
    const rules = (parameters: unknown[], servers?: string) => {
      const d = doc(parameters, servers);
      return Object.fromEntries(lintOpenApiForEdr(buildOperationIndex({ url: 'https://x.org/edr/api', doc: d }), d, [collection]).map(f => [`${f.keyword} ${f.message.split(' (collection')[0]}`, f.rule]));
    };
    const found = rules([
      param('coords', {}), param('within-units', { type: 'number', enum: ['km'] }, false),
      param('f', { enum: ['coveragejson'] }, false),
    ]);
    expect(found).toEqual({
      'edr-required-undeclared radius queries: the API definition doesn\'t declare within, which EDR requires': [EDR.radiusWithin, COMMON1.notEverything],
      'edr-required-optional radius queries: the API definition marks within-units optional; EDR requires it': [EDR.radiusWithinUnits, EDR.withinUnitsDefinition],
      'unit-not-string Parameter within-units is typed number, but units are strings (e.g. km)': EDR.withinUnitsDefinition,
      'enum-vs-metadata radius queries: within-units doesn\'t allow mi, which the collection lists in within_units': [EDR.withinUnitsDefinition, COMMON1.notEverything],
      'enum-case radius queries: f allows CoverageJSON only in different letter case, and values are case sensitive': COMMON1.caseSensitive,
      'enum-vs-metadata radius queries: f doesn\'t allow GeoJSON, which the collection offers': [EDR.fResponseB, COMMON1.notEverything],
    });
    expect(rules([param('coords', {}), param('within', {}), param('within-units', {})])['f-undeclared radius queries: the API definition doesn\'t declare f, though the collection offers several output formats'])
      .toEqual([EDR.queryF, COMMON1.notEverything]);
    expect(rules([...complete], 'https://x.org/v2')['servers-mismatch Operations match only when the servers URL is ignored: check the document\'s servers']).toBe(OAS.paths);
    // No rule says a $ref must resolve in so many words, or that a path parameter's enum must hold the id
    const loose = rules([{ $ref: '#/components/parameters/gone' }, ...complete.slice(1)]);
    expect(Object.entries(loose).filter(([key]) => key.startsWith('broken-ref')).map(([, rule]) => rule)).toEqual([undefined]);
  });

  it('flags missing required parameters, a missing f and broken refs', () => {
    expect(run([param('coords', {}), { $ref: '#/components/parameters/gone' }])).toEqual([
      'error broken-ref', 'warning edr-required-undeclared', 'warning edr-required-undeclared', 'warning f-undeclared',
    ]);
  });
});
