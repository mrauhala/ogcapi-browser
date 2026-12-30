import type { CapturedLoad, CapturedResponse } from '../api/capture';
import type { ResponseDetails } from '../api/sendRequest';
import type { EndpointUrls, RawResponses } from '../contexts/ValidationContext';
import { schemaNames, type FindingDocument } from '../overview/apiResources';
import type { Place, ValidationError, ValidationResult } from '../types/api';
import type { Cause } from './causes';
import { causeTitle, placeKey } from './causeText';

// The document a cause's places are in, as the Response pane opens it: what came back for it, with its details, or else
// what the app read from it, and the schemas it was checked against
export interface CauseSource {
  url: string;
  data: string;
  response?: ResponseDetails;
  schemaName?: string;
}

export interface SourceInputs {
  // What the load's own requests brought back, and the API definition's
  captured: CapturedLoad;
  openApi: CapturedResponse | null;
  // Where each document was read from, and what was read, for those that weren't kept as they came: a collection's
  // locations, and an API definition in YAML, whose places Raw finds only in JSON
  urls: EndpointUrls;
  responses: RawResponses;
  validation: ValidationResult;
}

const SECTIONS: Record<FindingDocument, keyof ValidationResult> = {
  landingPage: 'landingPageValidation',
  conformance: 'conformanceValidation',
  openApi: 'openApiValidation',
  collections: 'collectionsValidation',
  locations: 'locationsValidation',
};

// Where a document's text comes from: what came back for it, where it's JSON, or else what was read from it
function origin(document: FindingDocument, inputs: SourceInputs) {
  const captured = document === 'openApi' ? inputs.openApi : document === 'locations' ? null : inputs.captured[document];
  if (captured?.text && captured.response && captured.response.contentType.toLowerCase().includes('json')) {
    return { captured: { url: captured.url, text: captured.text, response: captured.response } };
  }
  const url = inputs.urls[document];
  const read = inputs.responses[document];
  return url && read !== undefined && read !== null ? { url, read, captured: null } : null;
}

// Whether there's something to open: an answer came, and the document is one a load has. Without writing out its text
export const canOpen = (document: FindingDocument | null, inputs: SourceInputs) => document !== null && origin(document, inputs) !== null;

// Null where there's nothing to open
export function causeSource(document: FindingDocument | null, inputs: SourceInputs): CauseSource | null {
  const from = document === null ? null : origin(document, inputs);
  if (document === null || from === null) return null;
  const section = inputs.validation[SECTIONS[document]] as { schemaResults?: { schema: string }[] } | undefined;
  const schemaName = schemaNames(section?.schemaResults) ?? undefined;
  const named = schemaName ? { schemaName } : {};
  if (from.captured) return { url: from.captured.url, data: from.captured.text, response: from.captured.response, ...named };
  return { url: from.url, data: JSON.stringify(from.read, null, 2), ...named };
}

// A finding's places, in its collection where they don't name one, as causesOf counts them
const placesOf = (finding: ValidationError): readonly Place[] => (finding.places && finding.places.length > 0
  ? finding.places.map(place => (place.collectionId === undefined && finding.collectionId !== undefined ? { ...place, collectionId: finding.collectionId } : place))
  : [{ path: finding.path, collectionId: finding.collectionId }]);

// A cause's places as Raw marks them: one finding at each place with a pointer, the cause's own there, or a copy at the
// place of the one that stands for many. Not the document's root, which isn't a line
export function placeFindings(cause: Cause): ValidationError[] {
  const at = new Map<string, ValidationError>();
  for (const finding of cause.findings) {
    for (const place of placesOf(finding)) {
      const key = placeKey(place);
      if (!at.has(key)) at.set(key, finding);
    }
  }
  return cause.places.filter(place => place.path !== undefined && place.path !== '' && place.path !== 'root').map(place => {
    const finding = at.get(placeKey(place)) ?? cause.findings[0];
    if (finding.path === place.path && !finding.places) return finding;
    const { places: _, ...one } = finding;
    return { ...one, path: place.path, ...(place.collectionId !== undefined ? { collectionId: place.collectionId } : {}) };
  });
}

// A cause's places as Raw marks them, and where it opens: at the place asked for, or else at its first
export function rawPlaces(cause: Cause, at?: Place): { errors: ValidationError[]; scrollToPath?: string } {
  const errors = placeFindings(cause);
  const scrollToPath = at?.path ?? errors[0]?.path;
  return { errors, ...(scrollToPath !== undefined ? { scrollToPath } : {}) };
}

// A cause opened from the Response pane's Checks, for the response it was opened in: its places, where Raw opens, and
// its title, which Raw's bar says
export interface OpenedCause {
  data: string | null;
  findings: readonly ValidationError[];
  title: string;
  places: ValidationError[];
  at?: string;
}

export function openedCause(cause: Cause, data: string | null, findings: readonly ValidationError[], at?: Place): OpenedCause {
  const { errors, scrollToPath } = rawPlaces(cause, at);
  return { data, findings, title: causeTitle(cause), places: errors, ...(scrollToPath !== undefined ? { at: scrollToPath } : {}) };
}

// What Raw flags in the Response pane, and where it opens: the opened cause's places, where it was opened in the
// response the pane holds, and else every finding, at the place asked for
export function rawFlags(opened: OpenedCause | null, data: string | null, findings: ValidationError[], scrollToPath?: string): { findings: ValidationError[]; at?: string; cause: string | null } {
  if (opened && opened.data === data && opened.findings === findings) return { findings: opened.places, at: opened.at, cause: opened.title };
  return { findings, at: scrollToPath, cause: null };
}

// What opens a cause's document in Raw, its places marked, at the place asked for or else its first
export function rawDetail(cause: Cause, source: CauseSource, at?: Place) {
  return { ...source, ...rawPlaces(cause, at), tab: 'raw' as const };
}

export function openInRaw(cause: Cause, source: CauseSource, at?: Place) {
  document.dispatchEvent(new CustomEvent('open-validation-response', { detail: rawDetail(cause, source, at) }));
}
