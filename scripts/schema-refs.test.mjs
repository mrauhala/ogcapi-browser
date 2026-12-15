// Offline: fetch is replaced in every test, so nothing here reaches the network. A planted file stands in for one a
// $ref shouldn't be able to reach.
import { mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import $RefParser from '@apidevtools/json-schema-ref-parser';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundleSchema, dereferenceSchema, isSchemaSource, parseSchema, refParserOptions } from './schema-refs.mjs';

const OGC_DIR = 'https://schemas.opengis.net/ogcapi/edr/1.1/openapi/schemas/core/';
const OGC = `${OGC_DIR}landingPage.yaml`;
const GITHUB_DIR = 'https://raw.githubusercontent.com/opengeospatial/ogcapi-environmental-data-retrieval/refs/heads/master/';
const GITHUB = `${GITHUB_DIR}ogcapi-environmental-data-retrieval-1-oas31.bundled.json`;
const LINK = { type: 'object', required: ['href'], properties: { href: { type: 'string' } } };

let folder;
let planted;
let plantedUrl;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'schema-refs-'));
  planted = join(folder, 'planted.txt');
  plantedUrl = pathToFileURL(planted).href;
  writeFileSync(planted, 'KEY=DUMMY-PLANTED-VALUE\n');
});
afterAll(() => {
  rmSync(planted);
  rmdirSync(folder);
});

// Each URL in `documents` answers with its JSON; anything else is a 404
let fetchSpy;
let documents;
beforeEach(() => {
  documents = {};
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async url =>
    String(url) in documents
      ? new Response(JSON.stringify(documents[String(url)]))
      : new Response('Not found', { status: 404 }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
});
const fetched = () => fetchSpy.mock.calls.map(([url]) => String(url));

describe('isSchemaSource', () => {
  it('takes the OGC schema sources, in any letter case', () => {
    expect(isSchemaSource(OGC)).toBe(true);
    expect(isSchemaSource(GITHUB)).toBe(true);
    expect(isSchemaSource('HTTPS://SCHEMAS.OPENGIS.NET/ogcapi/features/part1/1.0/openapi/schemas/link.yaml')).toBe(true);
  });

  it('refuses paths and file: URLs on this machine', () => {
    expect(isSchemaSource(plantedUrl)).toBe(false);
    expect(isSchemaSource(planted)).toBe(false);
    expect(isSchemaSource('.env.local')).toBe(false);
    expect(isSchemaSource('')).toBe(false);
  });

  it('refuses other hosts, ports, schemes and look-alikes', () => {
    expect(isSchemaSource('https://example.com/schema.json')).toBe(false);
    expect(isSchemaSource('http://schemas.opengis.net/ogcapi/edr/1.1/openapi/schemas/core/link.yaml')).toBe(false);
    expect(isSchemaSource('https://schemas.opengis.net:8443/ogcapi/link.yaml')).toBe(false);
    expect(isSchemaSource('https://schemas.opengis.net.example.com/ogcapi/link.yaml')).toBe(false);
    expect(isSchemaSource('https://schemas.opengis.net@example.com/ogcapi/link.yaml')).toBe(false);
    expect(isSchemaSource('https://raw.githubusercontent.com/someone-else/repo/main/link.yaml')).toBe(false);
    expect(isSchemaSource('https://raw.githubusercontent.com/opengeospatial-fork/repo/main/link.yaml')).toBe(false);
    expect(isSchemaSource('https://example.com/https://schemas.opengis.net/ogcapi/link.yaml')).toBe(false);
  });

  it("refuses a URL that starts in a source and climbs out of it", () => {
    expect(isSchemaSource('https://raw.githubusercontent.com/opengeospatial/../someone-else/repo/main/link.yaml')).toBe(false);
    expect(isSchemaSource('https://raw.githubusercontent.com/opengeospatial/%2e%2e/someone-else/repo/main/link.yaml')).toBe(false);
  });
});

describe('dereferenceSchema', () => {
  it('refuses a file: $ref, without reading the file or fetching anything', async () => {
    const document = { type: 'object', properties: { key: { $ref: plantedUrl } } };
    await expect(dereferenceSchema(OGC, document)).rejects.toThrow(`Refused to read ${plantedUrl}: `);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses a $ref to another host, without fetching it', async () => {
    const document = { type: 'object', properties: { key: { $ref: 'https://example.com/schema.json' } } };
    await expect(dereferenceSchema(OGC, document)).rejects.toThrow('Refused to read https://example.com/schema.json: ');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses a relative $ref that climbs out of the opengeospatial organisation', async () => {
    const document = { type: 'object', properties: { key: { $ref: '../../../../../someone-else/repo/x.json' } } };
    await expect(dereferenceSchema(GITHUB, document)).rejects.toThrow(
      'Refused to read https://raw.githubusercontent.com/someone-else/repo/x.json: ',
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses a file: $ref inside a document it fetched, and fetches nothing more', async () => {
    documents[OGC] = { type: 'object', properties: { key: { $ref: plantedUrl } } };
    await expect(dereferenceSchema(OGC)).rejects.toThrow(`Refused to read ${plantedUrl}: `);
    expect(fetched()).toEqual([OGC]);
  });

  it("fetches a $ref on a schema source and puts what it points to in the $ref's place", async () => {
    documents[OGC] = { type: 'object', properties: { links: { type: 'array', items: { $ref: '../common/link.yaml' } } } };
    documents['https://schemas.opengis.net/ogcapi/edr/1.1/openapi/schemas/common/link.yaml'] = LINK;
    const schema = await dereferenceSchema(OGC);
    expect(schema.properties.links.items).toEqual(LINK);
    expect(fetched()).toEqual([OGC, 'https://schemas.opengis.net/ogcapi/edr/1.1/openapi/schemas/common/link.yaml']);
  });

  it("fails on a schema source's missing $ref with the server's answer", async () => {
    documents[OGC] = { type: 'object', properties: { link: { $ref: 'missing.yaml' } } };
    const failure = dereferenceSchema(OGC);
    await expect(failure).rejects.toThrow(`Error downloading ${OGC_DIR}missing.yaml: HTTP ERROR 404`);
    await expect(failure).rejects.not.toThrow('Refused');
  });

  it("looks for a document's relative $ref beside its URL, not in the working folder", async () => {
    documents[`${GITHUB_DIR}link.json`] = LINK;
    const schema = await dereferenceSchema(GITHUB, { type: 'object', properties: { link: { $ref: 'link.json' } } });
    expect(schema.properties.link).toEqual(LINK);
    expect(fetched()).toEqual([`${GITHUB_DIR}link.json`]);
  });

  it("resolves a document's own $refs without fetching", async () => {
    const document = {
      type: 'object',
      properties: { links: { type: 'array', items: { $ref: '#/components/schemas/link' } } },
      components: { schemas: { link: LINK } },
    };
    const schema = await dereferenceSchema(GITHUB, document);
    expect(schema.properties.links.items).toEqual(LINK);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('bundleSchema', () => {
  it('refuses a file: $ref inside a document it fetched', async () => {
    documents[OGC] = { type: 'object', properties: { key: { $ref: plantedUrl } } };
    await expect(bundleSchema(OGC)).rejects.toThrow(`Refused to read ${plantedUrl}: `);
    expect(fetched()).toEqual([OGC]);
  });

  it('brings in a $ref on a schema source once, pointing its other uses at it', async () => {
    documents[OGC] = { type: 'object', properties: { link: { $ref: 'link.yaml' }, next: { $ref: 'link.yaml' } } };
    documents[`${OGC_DIR}link.yaml`] = LINK;
    const schema = await bundleSchema(OGC);
    expect(schema.properties.link).toEqual(LINK);
    expect(schema.properties.next).toEqual({ $ref: '#/properties/link' });
    expect(fetched()).toEqual([OGC, `${OGC_DIR}link.yaml`]);
  });
});

describe('parseSchema', () => {
  it("refuses a URL that isn't a schema source, without fetching it", async () => {
    await expect(parseSchema('https://example.com/bundle.json')).rejects.toThrow('Refused to read https://example.com/bundle.json: ');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reads a schema source, leaving its $refs as they are', async () => {
    const bundle = { components: { schemas: { link: LINK, links: { type: 'array', items: { $ref: '#/components/schemas/link' } } } } };
    documents[GITHUB] = bundle;
    expect(await parseSchema(GITHUB)).toEqual(bundle);
    expect(fetched()).toEqual([GITHUB]);
  });
});

describe('refParserOptions', () => {
  it('refuses a relative $ref with no URL to resolve it against, rather than reading it from the working folder', async () => {
    const document = { type: 'object', properties: { key: { $ref: relative(process.cwd(), planted) } } };
    await expect($RefParser.dereference(document, refParserOptions())).rejects.toThrow(`Refused to read ${planted}: `);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('scripts/download-schemas.js', () => {
  it('reads schemas only through these functions, never with json-schema-ref-parser of its own', () => {
    const script = readFileSync(new URL('./download-schemas.js', import.meta.url), 'utf8');
    expect(script).toContain("require('./schema-refs.mjs')");
    expect(script).not.toContain('json-schema-ref-parser');
  });
});
