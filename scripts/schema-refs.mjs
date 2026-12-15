// How scripts/download-schemas.js reads a schema and follows its $refs. json-schema-ref-parser on its own follows a
// $ref wherever it points, a file on this machine included, and the documents it reads are other people's. Here it
// reads only from the OGC schema sources below, and a $ref to anywhere else (a path or file: URL on this machine,
// another host) fails that schema with a message naming the $ref, so nothing of it is written.
import $RefParser, { ResolverError } from '@apidevtools/json-schema-ref-parser';

// Every document the script parses, bundles or dereferences is under one of these
export const SCHEMA_SOURCES = [
  'https://schemas.opengis.net/',
  'https://raw.githubusercontent.com/opengeospatial/',
];

// Compared as the URL is fetched: new URL() lowercases the scheme and host and takes out ../ (written plainly or as
// %2e%2e), so a URL can't start with a source and then climb out of it
export function isSchemaSource(url) {
  let href;
  try {
    href = new URL(url).href;
  } catch {
    return false; // not an absolute URL, so a path on this machine
  }
  return SCHEMA_SOURCES.some(source => href.startsWith(source));
}

// The options each of the calls below is given
export function refParserOptions() {
  return {
    resolve: {
      // Nothing is read from this machine
      file: false,
      http: { canRead: file => isSchemaSource(file.url) },
      // Takes each $ref the http resolver won't, so the error names it rather than a generic "Unable to resolve"
      elsewhere: {
        canRead: file => !isSchemaSource(file.url),
        read: file => {
          throw new ResolverError(
            new Error(`Refused to read ${file.url}: schemas and their $refs are read only from ${SCHEMA_SOURCES.join(' and ')}`),
            file.url,
          );
        },
      },
    },
  };
}

// The document at url, as parsed, with its $refs left as they are
export const parseSchema = url => $RefParser.parse(url, refParserOptions());

// The document at url as one document, its external $refs brought inside it
export const bundleSchema = url => $RefParser.bundle(url, refParserOptions());

// The document at url, or `document` read as if it were there, with every $ref replaced by what it points to. Given a
// document, its relative $refs are resolved against url and not against the folder the script runs in.
export const dereferenceSchema = (url, document) => $RefParser.dereference(url, document, refParserOptions());
