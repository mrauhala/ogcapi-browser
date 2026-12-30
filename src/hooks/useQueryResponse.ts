import { useCallback, useEffect, useRef, useState } from 'react';
import { httpFailure, networkFailureMessage } from '../api/httpErrors';
import { sendRequest } from '../api/sendRequest';
import type { ResponseDetails } from '../api/sendRequest';
import { useApi } from '../contexts/ApiContext';
import { useGeoJsonLayers } from '../contexts/GeoJsonLayerContext';
import { useMapInteraction } from '../contexts/MapInteractionContext';
import { useService } from '../contexts/ServiceContext';
import { locationsSchemaOf, validateQueryResponse } from '../locations/locationsList';
import { buildBinaryResponse, decodeResponseText, isBinaryResponse, isRenderableImageType, type BinaryResponse } from '../query/binaryResponse';
import { imageUrlOf, releaseImageUrl } from '../query/imageUrl';
import { notAnImage, readImageBytes, type ImageBytes } from '../query/mapResponse';
import type { QueryResultValidation } from '../QueryResultValidator';
import type { ResponseTab } from '../responseTabs';
import type { ValidationError } from '../types/api';
import { apiDocumentOf, validateApiDocument } from '../validation/apiDocument';
import { notChecked } from '../validation/severity';

// The latest request and what came back for it, shown in the response pane, which each one opens.
// Closing the pane only hides it: this stays until the next request
export function useQueryResponse(showResponse: () => void) {
  const { setGeoJsonLayers } = useGeoJsonLayers();
  const { getAuthCredentials } = useService();
  const { apiUrl, conformsTo } = useApi();
  // A location picked in the last response's list is that response's
  const { showResponseLocation } = useMapInteraction();

  // Abort controller of the request on its way, if one is
  const fetchControllerRef = useRef<AbortController | null>(null);

  const [data, setData] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  // A response owns at most one URL, for an image or a download.
  const mediaUrlRef = useRef<string | null>(null);
  // What an image's bytes say: its format and size from its header, and what it starts with
  const [image, setImage] = useState<ImageBytes | null>(null);
  const [binary, setBinary] = useState<BinaryResponse | null>(null);
  const [contentType, setContentType] = useState<string | null>(null);
  // Status, time, size and headers of what was fetched; null for a stored copy, which has none of them
  const [response, setResponse] = useState<ResponseDetails | null>(null);
  // When the request waiting for its answer was sent; null while none is
  const [sentAt, setSentAt] = useState<number | null>(null);
  // How long the last request had waited when it was cancelled; null unless it was
  const [cancelledAfterMs, setCancelledAfterMs] = useState<number | null>(null);
  const [error, setError] = useState<{ message: string; retryable: boolean } | null>(null);
  const [url, setUrl] = useState('');
  // The Accept the last request was sent with, for Try again
  const acceptRef = useRef<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);
  const [validationSchemaName, setValidationSchemaName] = useState<string | null>(null);
  // What the schema's findings rest on, where its name doesn't say: one of the API's own documents
  const [validationSchemaRule, setValidationSchemaRule] = useState<ValidationError['rule'] | null>(null);
  const [scrollToPath, setScrollToPath] = useState<string | undefined>();
  // A tab a stored response asked to be shown in, as Raw for a cause's places: a new one each time it's asked
  const [requestedTab, setRequestedTab] = useState<{ tab: ResponseTab } | null>(null);

  const releaseMedia = useCallback(() => {
    if (mediaUrlRef.current) releaseImageUrl(mediaUrlRef.current);
    mediaUrlRef.current = null;
    setImageUrl(null);
    setImage(null);
    setBinary(null);
  }, []);

  // Hiding the pane keeps the response. Unmounting its owner ends the request and releases the URL.
  useEffect(() => () => {
    fetchControllerRef.current?.abort();
    fetchControllerRef.current = null;
    if (mediaUrlRef.current) releaseImageUrl(mediaUrlRef.current);
  }, []);

  // Listen for validation error clicks to open API response viewer with stored data
  useEffect(() => {
    const handleOpenValidationResponse = (e: Event) => {
      const { url: storedUrl, errors, scrollToPath: path, data: storedData, response: details, schemaName, failure, tab } = (e as CustomEvent).detail;
      if (!storedUrl || (!storedData && !details && !failure)) return;

      // Replaces whatever the pane had, so a fetch still on its way mustn't arrive over it
      fetchControllerRef.current?.abort();
      fetchControllerRef.current = null;
      releaseMedia();
      showResponseLocation(null);
      showResponse();
      setSentAt(null);
      setCancelledAfterMs(null);
      // A response of the API's own load comes with its details and is shown like one just sent. If none came, it may next time
      setError(failure ? { message: failure, retryable: true } : details ? httpFailure(details.status, storedData) : null);
      setData(storedData ?? null);
      setContentType(details ? details.contentType : failure ? null : 'application/json');
      setResponse(details ?? null);
      setUrl(storedUrl);
      acceptRef.current = null;
      setValidationErrors(errors || []);
      setValidationSchemaName(schemaName ?? null);
      setValidationSchemaRule(null);
      setScrollToPath(path);
      if (tab) setRequestedTab({ tab });
    };
    // Another API loaded, or this one again: nothing of the last response is shown, as nothing of its request is in the
    // request line, and a request on its way is stopped
    const handleApiCleared = () => {
      fetchControllerRef.current?.abort();
      fetchControllerRef.current = null;
      releaseMedia();
      showResponseLocation(null);
      setSentAt(null);
      setCancelledAfterMs(null);
      setError(null);
      setData(null);
      setContentType(null);
      setResponse(null);
      setUrl('');
      acceptRef.current = null;
      setValidationErrors([]);
      setValidationSchemaName(null);
      setValidationSchemaRule(null);
      setScrollToPath(undefined);
      setRequestedTab(null);
    };
    document.addEventListener('open-validation-response', handleOpenValidationResponse);
    document.addEventListener('api-cleared', handleApiCleared);
    return () => {
      document.removeEventListener('open-validation-response', handleOpenValidationResponse);
      document.removeEventListener('api-cleared', handleApiCleared);
    };
  }, [releaseMedia, showResponse, showResponseLocation]);

  // Fetches a query into the response pane, with the Accept it asks for, if any
  const fetchQuery = useCallback(async (requestUrl: string, accept: string | null = null) => {
    // Cancel any in-flight fetch
    fetchControllerRef.current?.abort();
    const controller = new AbortController();
    fetchControllerRef.current = controller;

    showResponse();
    setUrl(requestUrl);
    acceptRef.current = accept;
    setValidationErrors([]);
    setValidationSchemaName(null);
    setValidationSchemaRule(null);
    setScrollToPath(undefined);
    setSentAt(Date.now());
    setCancelledAfterMs(null);
    setError(null);
    setData(null);
    setContentType(null);
    setResponse(null);
    releaseMedia();
    showResponseLocation(null);

    try {
      const { body, ...details } = await sendRequest(requestUrl, getAuthCredentials(requestUrl), controller.signal, accept);
      // Cancelled, or replaced by another request, as its answer came
      if (controller.signal.aborted) return;
      const { status, contentType: responseType } = details;
      setResponse(details);
      setContentType(responseType);

      // Keep a readable error on Raw, but don't decode a binary error body to look for a message.
      const download = isBinaryResponse(responseType, body, status);
      const previewImage = isRenderableImageType(responseType);
      const responseData = download || previewImage ? null : decodeResponseText(responseType, body);
      const failure = httpFailure(status, download ? null : responseData ?? body);
      if (failure) setError(failure);

      if (download) {
        const file = buildBinaryResponse({ body, contentType: responseType, headers: details.headers, url: requestUrl });
        mediaUrlRef.current = file.url;
        setBinary(file);
        return;
      }

      // An image the pane and map can show: a raster as a blob: URL, anything else as a data: URL (imageUrlOf says why)
      if (previewImage) {
        const shownFrom = imageUrlOf(body, responseType);
        mediaUrlRef.current = shownFrom;
        setImageUrl(shownFrom);
        const bytes = readImageBytes(new Uint8Array(body, 0, Math.min(body.byteLength, 64 * 1024)));
        setImage(bytes);
        // Bytes that aren't the image their type says, such as a server's JSON error sent as image/png: Raw shows them
        if (notAnImage(responseType, bytes)) setData(new TextDecoder('utf-8').decode(body));
        return;
      }

      // Text-ish response: decode the arraybuffer and continue with the existing pipeline.
      const text = responseData ?? '';
      setData(text);

      // An error's body is shown as it came, but isn't data to check or map
      if (failure) return;

      // Validate query result against registered schemas (e.g. CoverageJSON), a locations list against what its API
      // declares, and one of the API's own documents as its load checks it
      let validation: QueryResultValidation | null = null;
      try {
        const document = apiDocumentOf(requestUrl, apiUrl);
        validation = document
          ? await validateApiDocument(document, text, conformsTo)
          : await validateQueryResponse(text, responseType, requestUrl, locationsSchemaOf(requestUrl, apiUrl, conformsTo));
      } catch (e) {
        console.error('Query result validation failed:', e);
        // The app's own fault, which leaves the response unchecked rather than with nothing to check it against
        validation = { matched: true, errors: [notChecked('The response', e)] };
      }
      // Cancelled, or replaced by another request, while it was checked
      if (controller.signal.aborted) return;
      if (validation?.matched) {
        setValidationSchemaName(validation.schemaName || null);
        setValidationSchemaRule(validation.schemaRule ?? null);
        setValidationErrors(validation.errors || []);
      }

      // GeoJSON becomes a map layer, whatever the request's f: a server may serve it as plain
      // application/json (Met Office) or by default without f (items). CoverageJSON parses too,
      // but isn't a Feature(Collection).
      if (responseType.includes('json')) {
        try {
          const geoJsonData = JSON.parse(text);

          if (geoJsonData.type === 'FeatureCollection' || geoJsonData.type === 'Feature') {
            // Generate a title from the URL or use a default
            const urlParts = requestUrl.split('/');
            const collectionName = urlParts.find(part => part.includes('collections'))
              ? urlParts[urlParts.indexOf(urlParts.find(part => part.includes('collections'))!) + 1]
              : 'Fetched Data';

            const newLayer = {
              url: requestUrl,
              title: `${collectionName} (Fetched)`,
              visible: true,
              labelProperty: 'name',
              data: geoJsonData  // Pass the pre-fetched data
            };

            // Add layer if it doesn't already exist
            setGeoJsonLayers(prev => {
              const exists = prev.some(layer => layer.url === requestUrl);
              if (exists) {
                return prev;
              }
              return [...prev, newLayer];
            });
          }
        } catch (e) {
          console.error('Error parsing GeoJSON:', e);
        }
      }
    } catch (error: any) {
      // Ignore aborted requests (cancelled, replaced by a new one or by a stored response)
      if (controller.signal.aborted) return;

      console.error('Error fetching data:', error);

      // Without a response (network failures, timeouts, CORS, which the browser can't tell apart),
      // the same request may well work next time
      setError({ message: networkFailureMessage(error), retryable: true });
    } finally {
      // Not when a newer request took over, or this one was cancelled: that one's state stays
      if (fetchControllerRef.current === controller) {
        fetchControllerRef.current = null;
        setSentAt(null);
      }
    }
  }, [getAuthCredentials, setGeoJsonLayers, showResponse, releaseMedia, showResponseLocation, apiUrl, conformsTo]);

  // The pane's Try again: the request that failed or was cancelled, even if the query builder has moved on
  const retry = useCallback(() => {
    if (url) fetchQuery(url, acceptRef.current);
  }, [url, fetchQuery]);

  // Cancel: stops the request on its way. Nothing of it is shown, not even an answer that came while it was checked
  const cancel = useCallback(() => {
    const controller = fetchControllerRef.current;
    if (!controller || sentAt === null) return;
    controller.abort();
    fetchControllerRef.current = null;
    setSentAt(null);
    setCancelledAfterMs(Date.now() - sentAt);
    // An answer being checked has its body and details set already
    releaseMedia();
    setData(null);
    setContentType(null);
    setResponse(null);
  }, [sentAt, releaseMedia]);

  return {
    fetchQuery,
    pane: {
      url,
      data,
      imageUrl,
      image,
      binary,
      contentType,
      response,
      isLoading: sentAt !== null,
      sentAt,
      onCancel: cancel,
      cancelledAfterMs,
      error: error?.message ?? null,
      onRetry: error?.retryable || cancelledAfterMs !== null ? retry : undefined,
      validationErrors,
      validationSchemaName,
      validationSchemaRule,
      scrollToPath,
      requestedTab,
    },
  };
}
