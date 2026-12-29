import axios from 'axios';
import SchemaValidator from '../SchemaValidator';
import { entryFieldFindings } from '../collectionFieldChecks';
import type { CheckedFinding, Collection, CollectionsResponse, GetCollectionsResult, LandingPage, Link, ResolvedLink, ValidationError, ValidationResult } from '../types/api';
import { normalizeHref, resolveCollectionHrefs, resolveHref } from '../utils/href';
import { sanitizeUrl } from '../utils/sanitizeUrl';
import { addApiKeyToUrl, noCredentials, type CredentialsFor } from './auth';
import { capturedGet, type CapturedLoad, type CapturedResponse } from './capture';
import { makeRoomForWireTiming } from './responseSizes';
import { openApiLinks } from '../validation/openapi/loadServiceDescription';
import { classifyDataLinks, dataLinkUrls, hasCollectionsList } from './landingPageLinks';
import { COMMON1, crossOrigin, EDR, FEATURES1 } from '../standards';
import type { CheckId } from '../validation/checks';
import { isProblem, notChecked, serviceValid } from '../validation/severity';

// The list's checks with its entries' field checks after the schemas', each in its collection's too
function withFieldFindings<T extends { valid: boolean; errors: ValidationError[] | null; collectionErrors?: { [collectionId: string]: ValidationError[] } }>(
  validation: T, found: readonly CheckedFinding[],
): T {
  if (found.length === 0) return validation;
  const collectionErrors = { ...validation.collectionErrors };
  const copied = new Set<string>();
  for (const finding of found) {
    const id = finding.collectionId;
    if (id === undefined) continue;
    if (!copied.has(id)) {
      collectionErrors[id] = [...(collectionErrors[id] ?? [])];
      copied.add(id);
    }
    collectionErrors[id].push(finding);
  }
  return {
    ...validation,
    valid: validation.valid && !found.some(isProblem),
    errors: [...(validation.errors ?? []), ...found],
    collectionErrors,
  };
}

// The landing page's URL: at {root}/, as OGC API Common has it, or at the root as given; with f=json unless f is set
export function landingUrlOf(apiUrl: string, atRoot: boolean): string {
  const url = new URL(apiUrl);
  if (atRoot && !url.pathname.endsWith('/')) url.pathname += '/';
  if (!url.searchParams.has('f')) url.searchParams.set('f', 'json');
  return url.toString();
}

// What a request's title says went wrong, whatever request it names: "Collections unreachable" or "Connection failed"
// (no answer at all), "Not found" (a 404), "Authentication error" (a 401 or 403)
const unreached = (title: string) => title.toLowerCase().endsWith('unreachable') || title.toLowerCase() === 'connection failed';
const notFound = (title: string) => title.toLowerCase().endsWith('not found');
const unauthorised = (title: string) => title.toLowerCase().endsWith('authentication error');

// How much a request that got no good answer counts against the server. CORS is EDR's Recommendation 3, "cross-origin
// requests SHOULD be supported": an issue. With no answer at all, a browser can't tell a missing CORS header from a
// server that's down: once the landing page has answered, another of its links that doesn't is the server's to fix, an
// issue, but the landing page itself may be the user's network or address, a note. Credentials asked for are the user's
// to give, a note. A 404 and any other failure stay errors
function unreachedSeverity(type: ValidationError['type'], title: string, afterLanding: boolean): Pick<ValidationError, 'severity'> {
  if (type === 'cors') return { severity: 'warning' };
  if (unreached(title)) return { severity: afterLanding ? 'warning' : 'info' };
  if (unauthorised(title)) return { severity: 'info' };
  return {};
}

// What a request that got no good answer failed, by its title as unreachedSeverity reads it
function unreachedCheck(type: ValidationError['type'], title: string): CheckId {
  if (type === 'cors') return 'reach.cors';
  if (unreached(title)) return 'reach.unreachable';
  if (notFound(title)) return 'reach.not-found';
  if (unauthorised(title)) return 'reach.auth';
  return 'reach.failed';
}

// Each request with the credential for its own URL: the landing page's links may lead to another host
export async function getCollections(apiUrl: string, credentialsFor: CredentialsFor = noCredentials, signal?: AbortSignal): Promise<GetCollectionsResult> {
  // Initialize the schema validator outside the try block so it's accessible in the catch block
  const validator = SchemaValidator.getInstance();
  // Hoisted so these are available in the catch block for partial error returns
  let landingPageData: LandingPage | undefined;
  let serviceDescLinks: ResolvedLink[] = [];
  let conformanceError: CheckedFinding | null = null;
  let conformsTo: string[] | undefined;
  let dataLinkError: CheckedFinding | null = null;
  // Problems with the landing page's links that the client worked around
  const linkWarnings: CheckedFinding[] = [];
  const captured: CapturedLoad = {};

  try {

    // Step 1: Fetch and validate the landing page

    // The landing page is at {root}/: "The server SHALL support the HTTP GET operation on the URI {root}/" (OGC API
    // Common Part 1 /req/landing-page/root-op A). KNMI answers there only, which a link's root, worked out without the
    // slash, missed. A server that answers only without it is read from there, and told
    makeRoomForWireTiming();
    const record = (capture: CapturedResponse) => { captured.landingPage = capture; };
    const atRoot = landingUrlOf(apiUrl, true);
    let landingPageResponse;
    let answeredAt = atRoot;
    try {
      landingPageResponse = await capturedGet<LandingPage>(atRoot, credentialsFor(atRoot), signal, record);
    } catch (error) {
      const asGiven = landingUrlOf(apiUrl, false);
      if (asGiven === atRoot || (error as { response?: { status?: number } }).response?.status !== 404) throw error;
      landingPageResponse = await capturedGet<LandingPage>(asGiven, credentialsFor(asGiven), signal, record);
      answeredAt = asGiven;
      // A SHALL in each standard an API of the app's is checked against: EDR's and Features' /req/core/root-op A, "The
      // server SHALL support the HTTP GET operation at the path /", and Common's, "… on the URI {root}/"
      linkWarnings.push({
        title: 'Landing page not at {root}/',
        check: 'landing.root',
        message: `${atRoot} answered 404, so the landing page was read from ${asGiven}. OGC API puts it at {root}/, with the slash.`,
        type: 'unknown',
        section: 'landing page',
        severity: 'error',
        rule: [EDR.rootOpA, FEATURES1.rootOpA, COMMON1.rootOpA],
      });
    }
    landingPageData = landingPageResponse.data;

    // Step 2: Extract the collections URL and conformance URL from landing page links
    let collectionsUrl: string | null = null;
    let collectionsUrlCandidates: string[] = [];
    let conformanceUrl: string | null = null;
    let conformanceAsData: string | null = null;
    // The URL the collections came from, with f and any API key: some servers append to it
    let collectionsRequestUrl: string | undefined;

    if (landingPageData && landingPageData.links && Array.isArray(landingPageData.links)) {
      // Collect ALL data link URLs to detect missing / ambiguous cases (one URL linked under both
      // the EDR and the Common rel counts once)
      const dataLinks = classifyDataLinks(dataLinkUrls(landingPageData.links, apiUrl));
      conformanceAsData = dataLinks.conformance;

      if (dataLinks.collections.length === 0) {
        dataLinkError = {
          title: 'Collections link missing',
          check: 'landing.data-link',
          message: 'No data/collections link (rel="data") found in landing page. Using fallback URL.',
          type: 'unknown',
          section: 'data link',
          // EDR and Features /req/core/root-success B: the landing page includes "at least links to … /collections
          // (relation type data)"
          rule: [EDR.rootDataLink, FEATURES1.rootSuccessB],
        };
        collectionsUrl = `${apiUrl}/collections`;
        collectionsUrlCandidates = [collectionsUrl];
      } else {
        collectionsUrlCandidates = dataLinks.collections;
        collectionsUrl = collectionsUrlCandidates[0];
      }

      // The OpenAPI service descriptions (service-desc), best first by media type, each to try if the one before doesn't
      // load: servers may also list e.g. an AsyncAPI description, or a web page, under the same rel
      serviceDescLinks = openApiLinks(landingPageData.links).flatMap(link => {
        const href = normalizeHref(link.href, apiUrl);
        return href ? [{ ...link, href }] : [];
      });

      // Look for conformance link
      const conformanceLink = landingPageData.links.find(
        (link: Link) => link.rel === 'conformance' ||
                       link.rel === 'http://www.opengis.net/def/rel/ogc/1.0/conformance'
      );

      if (conformanceLink) {
        const normalizedHref = normalizeHref(conformanceLink.href, apiUrl);
        if (normalizedHref) {
          conformanceUrl = normalizedHref;
        }
      } else if (conformanceAsData) {
        conformanceUrl = conformanceAsData;
        linkWarnings.push({
          title: 'Conformance linked as data',
          check: 'landing.conformance-rel',
          message: `The landing page links its conformance declaration (${conformanceAsData}) as rel="data" and has no rel="conformance" link. It was used as the conformance link.`,
          type: 'unknown',
          section: 'conformance',
          // The landing page SHALL include a link to "/conformance (relation type conformance)", or in Common Part 1 the
          // relation type ‘http://www.opengis.net/def/rel/ogc/1.0/conformance’: it has neither, as with no link at all
          severity: 'error',
          rule: [EDR.rootConformanceLink, COMMON1.rootConformanceLink, FEATURES1.rootSuccessB],
        });
      }
    } else {
      collectionsUrl = `${apiUrl}/collections`;
      collectionsUrlCandidates = [collectionsUrl];
      dataLinkError = {
        title: 'Collections link missing',
        check: 'landing.data-link',
        message: 'Landing page has no links array. No data/collections link could be found.',
        type: 'unknown',
        section: 'data link',
        rule: [EDR.rootSuccessB, FEATURES1.rootSuccessB],
      };
    }

    // Step 3: Fetch conformance and collections in parallel
    // Both are independent after extracting URLs from the landing page.
    // Schema loading + validation happen after both complete.

    // --- Conformance fetch promise ---
    const conformancePromise = (async () => {
      if (!conformanceUrl) return undefined;
      const conformanceUrlWithFormat = new URL(conformanceUrl);
      if (!conformanceUrlWithFormat.searchParams.has('f')) {
        conformanceUrlWithFormat.searchParams.set('f', 'json');
      }
      const target = conformanceUrlWithFormat.toString();
      const conformanceResponse = await capturedGet<{ conformsTo: string[] }>(target, credentialsFor(target), signal, capture => { captured.conformance = capture; });
      return conformanceResponse.data?.conformsTo;
    })();

    // --- Collections fetch promise ---
    if (collectionsUrlCandidates.length === 0) {
      throw new Error('Collections URL could not be determined');
    }

    // The first candidate answering with a collections list wins. If none does, the first answer is
    // used anyway, so its validation shows what came back instead.
    const collectionsPromise = (async () => {
      type Answer = { result: Awaited<ReturnType<typeof axios.get<CollectionsResponse>>>; candidate: string; requestUrl: string; capture: CapturedResponse | undefined };
      let firstAnswer: Answer | null = null;
      let lastErr: unknown = null;
      const accept = ({ result, candidate, requestUrl, capture }: Answer) => {
        collectionsUrl = candidate;
        collectionsRequestUrl = requestUrl;
        captured.collections = capture;
        return result;
      };
      for (const candidate of collectionsUrlCandidates) {
        try {
          const urlWithFormat = new URL(candidate);
          if (!urlWithFormat.searchParams.has('f')) {
            urlWithFormat.searchParams.set('f', 'json');
          }
          let capture: CapturedResponse | undefined;
          const target = urlWithFormat.toString();
          const auth = credentialsFor(target);
          const result = await capturedGet<CollectionsResponse>(target, auth, signal, answer => {
            capture = answer;
            // Until one's accepted, the latest is what there is to show
            captured.collections = answer;
          });
          const answer = { result, candidate, requestUrl: (result.request as XMLHttpRequest | undefined)?.responseURL || addApiKeyToUrl(target, auth), capture };
          if (hasCollectionsList(result.data)) {
            return accept(answer);
          }
          firstAnswer ??= answer;
        } catch (err) {
          lastErr = err;
        }
      }
      if (firstAnswer) return accept(firstAnswer);
      throw lastErr;
    })();

    // --- Await both in parallel ---
    const [conformanceResult, collectionsResult] = await Promise.allSettled([
      conformancePromise,
      collectionsPromise,
    ]);

    // --- Process conformance result ---
    if (conformanceResult.status === 'fulfilled' && conformanceResult.value) {
      conformsTo = conformanceResult.value;
    } else if (conformanceResult.status === 'rejected') {
      const error = conformanceResult.reason;
      let errorTitle = 'Conformance endpoint error';
      let errorMessage = 'Failed to fetch conformance information';
      let errorType: 'cors' | 'network' | 'unknown' = 'unknown';

      if (error instanceof Error) {
        if (error.message.includes('CORS') ||
            error.message.includes('Access-Control-Allow-Origin') ||
            error.message.includes('cross-origin')) {
          errorTitle = 'Conformance CORS error';
          errorType = 'cors';
          errorMessage = `Conformance endpoint (${conformanceUrl}) does not allow cross-origin requests.`;
        } else if (error.message.includes('Network Error') ||
                   error.message.includes('ERR_NETWORK') ||
                   error.message.includes('Failed to fetch')) {
          errorTitle = 'Conformance unreachable';
          errorType = 'network';
          errorMessage = `Unable to connect to conformance endpoint (${conformanceUrl}).`;
        } else if (error.message.includes('404')) {
          errorTitle = 'Conformance not found';
          errorType = 'network';
          errorMessage = `Conformance endpoint (${conformanceUrl}) returned 404.`;
        } else {
          errorMessage = `Failed to fetch conformance endpoint (${conformanceUrl}): ${error.message}`;
        }
      }

      // Fallback for ERR_NETWORK code
      if (error && typeof error === 'object' && 'code' in error) {
        if (error.code === 'ERR_NETWORK' && errorType === 'unknown') {
          errorTitle = 'Conformance unreachable';
          errorType = 'network';
          errorMessage = `Unable to connect to conformance endpoint (${conformanceUrl}). The service may be unreachable or blocking cross-origin requests.`;
        }
      }

      // EDR Recommendation 3: "cross-origin requests SHOULD be supported"; /req/core/conformance-success A: "A
      // successful execution of the operation SHALL be reported as a response with an HTTP status code 200."
      const rule = errorType === 'cors' ? crossOrigin() : errorTitle === 'Conformance not found' ? [EDR.conformanceSuccessA, FEATURES1.conformanceSuccessA] : undefined;
      conformanceError = { title: errorTitle, check: unreachedCheck(errorType, errorTitle), message: errorMessage, type: errorType, section: 'conformance', ...unreachedSeverity(errorType, errorTitle, true), ...(rule ? { rule } : {}) };
    }

    if (!conformanceUrl && !conformanceError) {
      conformanceError = {
        title: 'Conformance link missing',
        check: 'landing.conformance-link',
        message: 'Conformance link (rel="conformance") not found in landing page.',
        type: 'unknown',
        section: 'conformance',
        rule: [EDR.rootConformanceLink, COMMON1.rootConformanceLink, FEATURES1.rootSuccessB],
      };
    }

    // --- Process collections result ---
    if (collectionsResult.status === 'rejected') {
      // All candidates failed — re-throw for the outer catch to handle
      throw collectionsResult.reason;
    }
    const response = collectionsResult.value;
    if (collectionsUrlCandidates.length > 1) {
      linkWarnings.push({
        title: 'Multiple data links',
        check: 'landing.data-link-count',
        message: `The landing page links ${collectionsUrlCandidates.length} different URLs as data (rel="data"): ${collectionsUrlCandidates.join(', ')}. The collections came from ${collectionsUrl}.`,
        type: 'unknown',
        section: 'data link',
        // The landing page includes "at least links to" /collections as data, so more are allowed: what the app did, a note
        severity: 'info',
      });
    }
    if (!hasCollectionsList(response.data)) {
      linkWarnings.push({
        title: 'No collections list',
        check: 'collections.list',
        message: `${collectionsUrl} answered without a "collections" array, so no collections can be listed.`,
        type: 'unknown',
        section: 'data link',
        // "The content of that response SHALL be based upon the schema collections.yaml", which requires collections
        rule: [EDR.collectionsSuccessB, FEATURES1.collectionsSuccessB],
      });
    }

    // --- Schema loading + validation (depends on conformance result) ---
    try {
      await validator.loadSchemaBasedOnConformance(conformsTo);
    } catch {
      // Not logged: the app shows the outcome itself
    }
    // A class declared under a standard the app checks that isn't one of its classes, and what it left unchecked
    const classFindings = Array.isArray(conformsTo) ? validator.conformanceClassFindings(conformsTo) : [];

    let landingPageValidation: {
      valid: boolean;
      errors: any[] | null;
      schemaResults?: Array<{ schema: string; isValid: boolean }>;
    } = { valid: true, errors: null };
    try {
      landingPageValidation = await validator.validateLandingPage(landingPageData);
    } catch (error) {
      // A check that threw is the app's own fault: not checked, which is neither a pass nor anything against the server
      landingPageValidation = { valid: true, errors: [notChecked('The landing page', error, { section: 'landing page', type: 'unknown' })] };
    }

    const data = response.data;

    let collections: Collection[] = [];
    let collectionsLinks: Link[] | undefined;

    // Extract collections from the response safely
    if (data && typeof data === 'object') {
      if (data.collections && Array.isArray(data.collections)) {
        collections = data.collections;
      } else if (Array.isArray(data)) {
        // Some APIs might return collections directly as an array
        collections = data;
      }
      // Capture top-level links from the /collections response (may include license, etc.)
      if (!Array.isArray(data) && Array.isArray(data.links)) {
        collectionsLinks = data.links;
      }
    }

    // Resolve any relative hrefs in collections and their links against the API base URL
    let repairedHrefs = 0;
    for (const collection of collections) {
      repairedHrefs += resolveCollectionHrefs(collection, apiUrl, collectionsRequestUrl);
    }
    const appendedHrefsWarning: CheckedFinding | null = repairedHrefs > 0 ? {
      title: 'Hrefs appended to the request URL',
      check: 'collections.hrefs',
      message: `${repairedHrefs} collection link and data query hrefs add their path after the query string of the collections request (${sanitizeUrl(collectionsRequestUrl ?? '')}/…), so they would request the collections list. They were repaired by moving the path in front of the query.`,
      type: 'unknown',
      section: 'data link',
      severity: 'warning'
    } : null;
    if (collectionsLinks) {
      for (const link of collectionsLinks) {
        if (typeof link.href === 'string') {
          link.href = resolveHref(link.href, apiUrl);
        }
      }
    }
    if (landingPageData?.links && Array.isArray(landingPageData.links)) {
      for (const link of landingPageData.links) {
        if (typeof link.href === 'string') {
          link.href = resolveHref(link.href, apiUrl);
        }
      }
    }

    // Step 7: Validate collections
    let collectionsValidation: {
      valid: boolean;
      errors: any[] | null;
      collectionErrors?: { [collectionId: string]: ValidationError[] };
      schemaResults?: Array<{ schema: string; isValid: boolean }>;
    } = { valid: true, errors: null };
    try {
      collectionsValidation = await validator.validateCollections(data);
    } catch (error) {
      collectionsValidation = { valid: true, errors: [notChecked('The list of collections', error, { section: 'collections', type: 'unknown' })] };
    }
    // Each entry's fields, as its standard asks for them, checked on the list in hand: what the schemas haven't found
    collectionsValidation = withFieldFindings(collectionsValidation, entryFieldFindings(collections, conformsTo, collectionsValidation.errors));

    // Step 8: Validate conformance response if we fetched it
    let conformanceValidation: {
      valid: boolean;
      errors: any[] | null;
      schemaResults?: Array<{ schema: string; isValid: boolean }>;
    } = { valid: true, errors: null };
    if (conformanceUrl && conformsTo) {
      try {
        // Validate conformance response we already fetched
        conformanceValidation = await validator.validateConformance({ conformsTo });
      } catch (error) {
        conformanceValidation = { valid: true, errors: [notChecked('The conformance declaration', error, { section: 'conformance', type: 'unknown' })] };
      }
    } else if (conformanceError) {
      // If we failed to fetch conformance, include that error in validation
      conformanceValidation = { valid: false, errors: [conformanceError] };
    }
    // The classes it couldn't read are the conformance's findings, which its verdict counts
    if (classFindings.length > 0) {
      conformanceValidation = {
        ...conformanceValidation,
        valid: conformanceValidation.valid && !classFindings.some(isProblem),
        errors: [...(conformanceValidation.errors ?? []), ...classFindings],
      };
    }

    // Combine all validation results, with the verdict below
    const combinedValidation: ValidationResult = {
      isValid: false,
      errors: [
        ...(landingPageValidation.errors || []),
        ...(collectionsValidation.errors || []),
        ...(conformanceValidation.errors || []),
        ...(dataLinkError ? [dataLinkError] : []),
        ...linkWarnings,
        ...(appendedHrefsWarning ? [appendedHrefsWarning] : [])
      ],
      schemaCount: validator.getLoadedSchemaCount(),
      schemaUrls: validator.getLoadedSchemaUrls(),
      collectionErrors: collectionsValidation.collectionErrors,
      landingPageValidation: {
        isValid: landingPageValidation.valid,
        errors: landingPageValidation.errors,
        schemaResults: landingPageValidation.schemaResults
      },
      collectionsValidation: {
        isValid: collectionsValidation.valid,
        errors: collectionsValidation.errors,
        schemaResults: collectionsValidation.schemaResults
      },
      conformanceValidation: {
        isValid: conformanceValidation.valid,
        errors: conformanceValidation.errors,
        schemaResults: conformanceValidation.schemaResults
      }
    };

    // Valid as every section is, and as the links are: a link the load worked around is in no section, and counts
    // against the service where it's a problem, as it does in the badge's count
    combinedValidation.isValid = serviceValid(combinedValidation);

    // If no errors, set errors to null
    if (combinedValidation.errors && combinedValidation.errors.length === 0) {
      combinedValidation.errors = null;
    }

    // Even if validation fails, still return any collections we found
    return {
      collections: collections,
      validation: combinedValidation,
      landingPageUrl: answeredAt,
      collectionsUrl: collectionsUrl || undefined,
      conformanceUrl: conformanceUrl || undefined,
      landingPageTitle: landingPageData?.title,
      landingPageDescription: landingPageData?.description,
      serviceDescLinks,
      conformsTo: conformsTo,
      landingPageLinks: landingPageData?.links,
      landingPageKeywords: landingPageData?.keywords,
      collectionsLinks,
      captured,
      rawResponses: {
        landingPage: landingPageData,
        collections: data,
        conformance: conformsTo ? { conformsTo } : undefined,
      },
    };
  } catch (error) {
    console.error('Error fetching collections:', error);

    // Check if this is a CORS error
    let errorMessage = 'Unknown error fetching API data';
    let errorType: 'cors' | 'network' | 'unknown' = 'unknown';
    let errorSection = 'unknown endpoint';
    let failedUrl = apiUrl;

    // Try to get the URL from axios error config
    if (error && typeof error === 'object' && 'config' in error) {
      const axiosError = error as any;
      if (axiosError.config && axiosError.config.url) {
        failedUrl = axiosError.config.url;

        // Determine which endpoint failed.
        // Use whether landingPageData was already fetched as the primary indicator:
        // if the landing page succeeded, the failure must be in the collections fetch.
        // URL-pattern matching alone is unreliable — some services use the same URL
        // path segment (e.g. /conformance) for both their data link and conformance link.
        if (landingPageData !== undefined) {
          errorSection = 'collections endpoint';
        } else {
          errorSection = 'landing page';
        }
      }
    }

    const isCollections = errorSection === 'collections endpoint';
    let errorTitle = isCollections ? 'Collections error' : 'Error';
    if (error instanceof Error) {
      // Common CORS error indicators
      if (error.message.includes('CORS') ||
          error.message.includes('Access-Control-Allow-Origin') ||
          error.message.includes('cross-origin')) {
        errorTitle = isCollections ? 'Collections CORS error' : 'CORS error';
        errorType = 'cors';
        errorMessage = `${errorSection} does not allow cross-origin requests from web browsers. URL: ${failedUrl}`;
      } else if (error.message.includes('Network Error') ||
                 error.message.includes('ERR_NETWORK') ||
                 error.message.includes('Failed to fetch')) {
        errorTitle = isCollections ? 'Collections unreachable' : 'Connection failed';
        errorType = 'network';
        errorMessage = `Unable to connect to ${errorSection}. This may be due to CORS restrictions or the service being unavailable. URL: ${failedUrl}`;
      } else if (error.message.includes('404')) {
        errorTitle = isCollections ? 'Collections not found' : 'Not found';
        errorType = 'network';
        errorMessage = `${errorSection} returned 404. URL: ${failedUrl}`;
      } else if (error.message.includes('401') || error.message.includes('403')) {
        errorTitle = isCollections ? 'Collections authentication error' : 'Authentication error';
        errorType = 'network';
        errorMessage = `${errorSection} requires authentication or returned access denied. URL: ${failedUrl}`;
      } else {
        errorTitle = isCollections ? 'Collections error' : 'Error';
        errorMessage = `Failed to fetch ${errorSection}: ${error.message}. URL: ${failedUrl}`;
      }
    }

    // Fallback for cases where error.message didn't match above (e.g. non-standard axios builds).
    // ERR_NETWORK covers both CORS blocks and real network failures (DNS, unreachable host),
    // so only use it as a fallback when nothing was already classified, and don't assume CORS.
    if (error && typeof error === 'object' && 'code' in error) {
      if (error.code === 'ERR_NETWORK' && errorTitle === (isCollections ? 'Collections error' : 'Error')) {
        errorTitle = isCollections ? 'Collections unreachable' : 'Connection failed';
        errorType = 'network';
        errorMessage = `Unable to connect to ${errorSection}. The service may be unreachable or blocking cross-origin requests. URL: ${failedUrl}`;
      }
    }

    // Cross-origin requests "SHOULD be supported" (EDR Recommendation 3), and the landing page and the collections each
    // "SHALL be reported as a response with an HTTP status code 200" (root-success A, rc-md-success A)
    // A collections list that failed has had the conformance fetched beside it, and so knows whether Maps' cors is declared
    const fatalRule = errorType === 'cors' ? crossOrigin(conformsTo)
      : notFound(errorTitle) ? (isCollections ? [EDR.collectionsSuccessA, FEATURES1.collectionsSuccessA] : [EDR.rootSuccessA, FEATURES1.rootSuccessA])
        : undefined;

    // If there's an error with the request, return empty collections and the error.
    // Include any landing page data that was already fetched before the failure so
    // the UI can still display service info (title, description, links) even when
    // the collections or conformance endpoint failed.
    return {
      collections: [],
      validation: {
        isValid: false,
        errors: [
          { title: errorTitle, check: unreachedCheck(errorType, errorTitle), message: errorMessage, type: errorType, section: errorSection, ...unreachedSeverity(errorType, errorTitle, isCollections), ...(fatalRule ? { rule: fatalRule } : {}) },
          // Include any non-fatal errors already computed before the fatal error
          ...(conformanceError ? [conformanceError] : []),
          ...(dataLinkError ? [dataLinkError] : []),
          ...linkWarnings
        ],
        schemaCount: validator.isLoaded() ? validator.getLoadedSchemaCount() : 0,
        schemaUrls: validator.isLoaded() ? validator.getLoadedSchemaUrls() : []
      },
      landingPageUrl: apiUrl,
      landingPageTitle: landingPageData?.title,
      landingPageDescription: landingPageData?.description,
      landingPageLinks: landingPageData?.links,
      landingPageKeywords: landingPageData?.keywords,
      serviceDescLinks,
      conformsTo,
      captured,
    };
  }
}
