import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CheckIcon from '@mui/icons-material/Check';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import Tooltip from '@mui/material/Tooltip';
import CircularProgress from '@mui/material/CircularProgress';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import { useTheme } from '@mui/material/styles';
import VirtualizedCodeView from './VirtualizedCodeView';
import CoverageData, { type CoverageView } from './CoverageData';
import FeaturesData, { FeatureData } from './FeaturesData';
import { summarizeCoverage } from './coverage/coverageSummary';
import { inheritedDomainType } from './coverage/inheritedDomainType';
import FetchErrorAlert from './FetchErrorAlert';
import ResponseChecks, { ChecksTabLabel } from './ResponseChecks';
import { findingMessage, findingPath } from './findingText';
import ResponseHeaders from './ResponseHeaders';
import ResponseSizes from './ResponseSizes';
import ResponseStatusLine from './ResponseStatusLine';
import ResponseImage from './ResponseImage';
import ResponseBinary from './ResponseBinary';
import ResponseWaiting, { ResponseCancelled } from './ResponseWaiting';
import { usePublishMapImage, type MapImage } from './contexts/mapImage';
import type { BinaryResponse } from './query/binaryResponse';
import { isMapRequest, notAnImage, readMapResponse, type ImageBytes } from './query/mapResponse';
import { mapFindings } from './query/mapFindings';
import { apiDocsParams } from './query/declared';
import { useOpenApi } from './contexts/OpenApiContext';
import { belongsToApi, useCitedEdr } from './hooks/useCitedEdr';
import { checkQueryUrlAgainstOpenApi } from './validation/openapi/checkQueryUrl';
import { useRequestUrl } from './contexts/RequestUrlContext';
import { useCollection } from './contexts/CollectionContext';
import { usePublishResponseCells, useResponseCells } from './contexts/responseCells';
import { cellFindings } from './coverage/coverageCells';
import { mediaTypeFindings } from './coverage/mediaType';
import { useApi } from './contexts/ApiContext';
import { itemsOf } from './items/itemsList';
import { locationsListOf, locationsSchemaOf } from './locations/locationsList';
import { locationIdFindings } from './locations/locationIds';
import { geojsonMediaTypeFindings } from './locations/mediaType';
import { dataQueryOf } from './requestFit/dataQuery';
import { askedFormatFindings } from './requestFit/formatFit';
import { askedParameterFindings } from './requestFit/parameterFit';
import { isEdrGeojsonSchema } from './validation/locationsValidator';
import { schemaRuleOf } from './QueryResultValidator';
import { collectionFieldFindings, countedFieldFindings } from './collectionFieldChecks';
import { apiDocumentOf } from './validation/apiDocument';
import { agreementFindings, listingEntryOf } from './validation/collectionAgreement';
import { collectionStandard } from './validation/collectionStandard';
import { shortUrl } from './query/requestUrl';
import { collectionIdOf } from './query/requestLink';
import { checksCount, responseTabs, shownTab, type ResponseTab } from './responseTabs';
import type { ResponseDetails } from './api/sendRequest';
import type { Collection, ValidationError } from './DataRetrievalAPI';
import type { Place } from './types/api';
import type { Cause } from './validation/causes';
import { openedCause, rawFlags, type OpenedCause } from './validation/openCause';
import { useContentTypeDetection } from './hooks/useContentTypeDetection';
import { useXSLTTransform } from './hooks/useXSLTTransform';
import type { GeoJsonFeature } from './featureRows';
import { useValidationErrorNavigation } from './hooks/useValidationErrorNavigation';
import { findLineForJsonPointer } from './utils/jsonPointerToLine';

interface ResponsePaneProps {
  // Whether the pane is showing: its keyboard shortcuts are only for then
  open: boolean;
  onClose: () => void;
  data: string | null;
  // For image previews: a blob: or data: URL the pane renders via <img>. data stays null in that case.
  imageUrl?: string | null;
  // What the image's bytes say: its format, size and what it starts with
  image?: ImageBytes | null;
  // A file to download in Data, in place of a preview
  binary?: BinaryResponse | null;
  contentType: string | null;
  // Null without a response (a network failure) and for a stored response, which wasn't sent just now
  response?: ResponseDetails | null;
  isLoading: boolean;
  // When the request on its way was sent, and a way to stop it
  sentAt?: number | null;
  onCancel?: () => void;
  // How long the request had waited when it was cancelled; null unless it was
  cancelledAfterMs?: number | null;
  error: string | null;
  // Sends the failed or cancelled request again; only given when that may help
  onRetry?: () => void;
  url: string;
  validationErrors?: ValidationError[];
  validationSchemaName?: string | null;
  // What the schema's findings rest on, where its name doesn't say
  validationSchemaRule?: ValidationError['rule'] | null;
  scrollToPath?: string;
  // A tab what's opened asks for, as Raw for a cause's places: a new one each time
  requestedTab?: { tab: ResponseTab } | null;
}

function jsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const NO_FINDINGS: ValidationError[] = [];

const TAB_NAMES: Record<Exclude<ResponseTab, 'checks'>, string> = {
  data: 'Data',
  raw: 'Raw',
  headers: 'Headers',
  sizes: 'Sizes',
};

const ResponsePane: React.FC<ResponsePaneProps> = ({
  open,
  onClose,
  data,
  imageUrl = null,
  image = null,
  binary = null,
  contentType,
  response = null,
  isLoading,
  sentAt = null,
  onCancel,
  cancelledAfterMs = null,
  error,
  onRetry,
  url,
  validationErrors = NO_FINDINGS,
  validationSchemaName = null,
  validationSchemaRule = null,
  scrollToPath,
  requestedTab = null,
}) => {
  const theme = useTheme();
  // The request line above says what was sent, until it moves on or this isn't what it holds
  const { requestUrl } = useRequestUrl();
  const notTheRequestLine = url !== '' && url !== requestUrl;
  const isStored = response === null && data !== null;

  // Kept across sends, for the next response that has the tab
  const [preferredTab, setPreferredTab] = useState<ResponseTab | null>(null);
  // A tab asked for with what's opened is as if chosen, and stays chosen like one: on the pane's first render too
  const [request, setRequest] = useState<{ tab: ResponseTab } | null>(null);
  if (requestedTab !== request) {
    setRequest(requestedTab);
    if (requestedTab) setPreferredTab(requestedTab.tab);
  }
  const showRaw = useCallback(() => setPreferredTab('raw'), []);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedData, setCopiedData] = useState(false);
  const copyUrlTimer = useRef<ReturnType<typeof setTimeout>>();
  const copyDataTimer = useRef<ReturnType<typeof setTimeout>>();

  const {
    parsedJson, isIWXXM, language, shouldUseCodeView, formattedData,
  } = useContentTypeDetection(data, contentType);

  // The open collection's levels say which should be there, if the request is for that collection: a URL can be edited
  const { selectedCollection } = useCollection();
  const checkedAgainst = selectedCollection && url && collectionIdOf(url) === String(selectedCollection.id) ? selectedCollection : null;
  const vertical = checkedAgainst?.extent?.vertical;
  const temporal = checkedAgainst?.extent?.temporal;
  // A reader that throws is a fault in the app: the pane says so, and shows the response as data, rather than crash
  const { coverage, coverageFault } = useMemo(() => {
    try {
      return { coverage: summarizeCoverage(parsedJson, { url, vertical, temporal }), coverageFault: null };
    } catch (error) {
      console.error('summarizeCoverage failed on this response:', error);
      return { coverage: null, coverageFault: error instanceof Error ? error.message : String(error) };
    }
  }, [parsedJson, url, vertical, temporal]);
  const [coverageView, setCoverageView] = useState<CoverageView | null>(null);
  // A collection's locations, whatever the Content-Type says they are
  const locations = useMemo(() => locationsListOf(url, data, parsedJson)?.features ?? null, [url, data, parsedJson]);
  // A collection's items, or one of them: records in a Records collection. Never a locations list, whose path isn't one
  const items = useMemo(() => itemsOf(url, data, parsedJson), [url, data, parsedJson]);
  const itemNoun = checkedAgainst?.itemType === 'record' ? 'record' : 'item';

  // A data query's answer, against what it asked for: a success with a body. An error's body isn't data, and a stored
  // response has no status to say it's one. Its body is read as JSON whatever its Content-Type says, as the format is
  // judged by the body too
  const { apiUrl, conformsTo, captured } = useApi();
  const answered = response !== null && response.status >= 200 && response.status < 300 && (Boolean(data) || imageUrl !== null || binary !== null);
  const bodyJson = useMemo(() => parsedJson ?? (answered && data && /^\s*\{/.test(data) ? jsonOrNull(data) : null), [parsedJson, answered, data]);

  // A collection's own document of the loaded API, a success: its fields as the standard it's served under asks, as
  // Show Validation checks its entry in the list, and against that entry, as the list came when the API was loaded
  const { version: citedVersion } = useCitedEdr(url);
  const apiDocument = useMemo(() => apiDocumentOf(url, apiUrl), [url, apiUrl]);
  const listing = captured.collections;
  // Every field is listed, and its causes count what a schema finding of the document doesn't report already, as the
  // load counts an entry's
  const documentFindings = useMemo((): { shown: ValidationError[]; counted: ValidationError[] } => {
    if (!answered || apiDocument?.kind !== 'collection' || typeof bodyJson !== 'object' || bodyJson === null || Array.isArray(bodyJson)) return { shown: [], counted: [] };
    const collection = bodyJson as Collection;
    const entry = listingEntryOf(listing?.text, apiDocument.id);
    const agreement = entry === undefined || !listing ? [] : agreementFindings(collection, entry, {
      id: apiDocument.id, standard: collectionStandard(collection, conformsTo), documentUrl: url, listingUrl: listing.url,
    });
    return {
      shown: [...collectionFieldFindings(collection, conformsTo, citedVersion), ...agreement],
      counted: [...countedFieldFindings(collection, conformsTo, citedVersion, validationErrors), ...agreement],
    };
  }, [answered, apiDocument, bodyJson, listing, conformsTo, citedVersion, url, validationErrors]);
  const asked = useMemo((): { format: ValidationError[]; data: ValidationError[] } => {
    if (!answered) return { format: [], data: [] };
    const context = { url, collection: checkedAgainst };
    // A data query's features, of the GeoJSON class the API declares, as a locations list is checked
    const features = dataQueryOf(url) !== null && (bodyJson as { type?: unknown } | null)?.type === 'FeatureCollection';
    const edrGeojson = features && locationsSchemaOf(url, apiUrl, conformsTo).kind === 'edr-geojson';
    return {
      format: [...(features ? geojsonMediaTypeFindings(contentType ?? '', edrGeojson, false) : []), ...askedFormatFindings(bodyJson, contentType ?? '', context)],
      data: askedParameterFindings(bodyJson, context),
    };
  }, [answered, url, checkedAgainst, bodyJson, contentType, apiUrl, conformsTo]);

  // A map's image, read against what was asked of it. Only a success's: an error's body isn't the map asked for
  const mapReading = useMemo(
    () => (imageUrl && image && response && answered && isMapRequest(url)
      ? readMapResponse({ url, headers: response.headers, contentType: contentType ?? '', image, collection: checkedAgainst, accept: response.accept })
      : null),
    [imageUrl, image, response, answered, url, contentType, checkedAgainst],
  );
  // A map's checks: what came back against what was asked, the API's conformance and its API docs, for a response of the
  // loaded API. A success's image, and an error's message, which its body has
  const { index: docsIndex } = useOpenApi();
  const mapChecks = useMemo(() => {
    if (!response || !isMapRequest(url)) return null;
    const own = belongsToApi(url, apiUrl);
    const docs = own && docsIndex ? checkQueryUrlAgainstOpenApi(url, docsIndex) : null;
    return {
      success: response.status >= 200 && response.status < 300,
      findings: mapFindings({
        url, status: response.status, headers: response.headers, contentType: contentType ?? response.contentType,
        image: imageUrl ? image : null, body: data, accept: response.accept, collection: checkedAgainst, conformsTo: own ? conformsTo : null,
        apiDocs: docs?.operation ? apiDocsParams(docs.operation.entry.params) : null, apiDocsIssues: docs?.issues ?? [], limits: own ? docsIndex?.mapLimits ?? null : null,
      }),
    };
  }, [response, url, apiUrl, docsIndex, contentType, imageUrl, image, data, checkedAgainst, conformsTo]);
  // The map draws what this pane holds, and clears the moment a new request is sent, which takes the response away
  const mapImage = useMemo((): MapImage | null => (imageUrl && mapReading ? { imageUrl, reading: mapReading } : null), [imageUrl, mapReading]);
  usePublishMapImage(mapImage);
  // Bytes that aren't the image their Content-Type says are text for Raw
  const bodyNotImage = imageUrl !== null && notAnImage(contentType ?? '', image);

  const tabs = responseTabs({
    hasResponse: response !== null && !isLoading,
    // A response the app failed to read opens there too, on the line that says so
    hasDataView: coverage !== null || coverageFault !== null || isIWXXM() || imageUrl !== null || binary !== null || locations !== null || items !== null,
    hasImage: imageUrl !== null && !bodyNotImage,
    hasBinary: binary !== null,
  });
  const tab = shownTab(preferredTab, tabs);

  const { transformedHtml, transformError, isTransforming } = useXSLTTransform(data, tab === 'data', isIWXXM, showRaw);

  // A line a note in Checks sent the reader to. Not a flagged line: a note isn't a fault in the response
  const [noteLine, setNoteLine] = useState<number | null>(null);
  // A cause opened from Checks: Raw flags its places, and steps through them, in place of every finding's. Only for the
  // response it was opened in
  const [opened, setOpened] = useState<OpenedCause | null>(null);
  const flags = rawFlags(opened, data, validationErrors, scrollToPath);
  const openCause = useCallback((cause: Cause, at?: Place) => {
    setOpened(openedCause(cause, data, validationErrors, at));
    setNoteLine(null);
    setPreferredTab('raw');
  }, [data, validationErrors, setOpened, setNoteLine, setPreferredTab]);

  // The map draws what this pane holds, and clears the moment a new request is sent
  const openInRaw = useCallback((pointer: string) => {
    setNoteLine(findLineForJsonPointer(formattedData, pointer));
    setPreferredTab('raw');
  }, [formattedData, setNoteLine, setPreferredTab]);
  usePublishResponseCells(isLoading ? null : parsedJson, url, openInRaw);

  // Closing and reopening the pane leaves it as it was
  useEffect(() => {
    setCopiedUrl(false);
    setCopiedData(false);
    setNoteLine(null);
  }, [data]);

  const {
    errorLineList, errorLines, gutterRanges,
    currentErrorIdx, currentError, scrollLine, handlePrevError, handleNextError,
  } = useValidationErrorNavigation(flags.findings, formattedData, contentType, flags.at, open && tab === 'raw');

  // Stepping through the flagged lines leaves the note's behind
  useEffect(() => setNoteLine(null), [currentErrorIdx]);

  const flaggedColor = useMemo(() => checksCount(errorLineList.flatMap(entry => entry.errors))?.color ?? 'info', [errorLineList]);

  // What the picture found joins what the summary did. It leaves out what the summary says already: nulls and ranges
  const { reading } = useResponseCells();
  // And whether a locations list names its locations, and the data the parameters asked for
  const dataFindings = useMemo(
    () => [...(coverage?.notes ?? []), ...cellFindings(reading), ...(locations ? locationIdFindings(locations) : []), ...asked.data],
    [coverage, reading, locations, asked],
  );
  const coverageNotes = useMemo(() => [...dataFindings, ...documentFindings.shown], [dataFindings, documentFindings]);
  // The media type of what's checked as CoverageJSON, or of a locations list, and the format asked for. Checks is only
  // there with the response's details, and so its Content-Type
  const formatFindings = useMemo(
    () => [
      ...(locations ? geojsonMediaTypeFindings(contentType ?? '', isEdrGeojsonSchema(validationSchemaName))
        : validationSchemaName?.startsWith('CoverageJSON') ? mediaTypeFindings(contentType ?? '', parsedJson) : []),
      ...asked.format,
    ],
    [locations, validationSchemaName, contentType, parsedJson, asked],
  );
  // What the tab counts, by cause: a map's findings about the request count for nothing
  const allFindings = useMemo(
    () => [...validationErrors, ...formatFindings, ...dataFindings, ...documentFindings.counted, ...(mapChecks ? [...mapChecks.findings.map, ...mapChecks.findings.browser] : [])],
    [validationErrors, formatFindings, dataFindings, documentFindings, mapChecks],
  );
  // Only when they're asked for: each is a walk through the whole of the text
  const showingChecks = tab === 'checks';
  const asNotes = useCallback((found: ValidationError[]) => found.map(note => ({
    message: note.message, field: note.field, severity: note.severity, source: note.source, rule: note.rule, line: note.path ? findLineForJsonPointer(formattedData, note.path) : undefined,
  })), [formattedData]);
  const dataNotes = useMemo(() => (showingChecks ? asNotes(coverageNotes) : []), [showingChecks, coverageNotes, asNotes]);
  const formatNotes = useMemo(() => (showingChecks ? asNotes(formatFindings) : []), [showingChecks, formatFindings, asNotes]);
  const markedLines = useMemo(() => (noteLine === null ? errorLines : new Set(errorLines).add(noteLine)), [errorLines, noteLine]);
  const modifier = navigator.platform?.includes('Mac') ? '⌘' : 'Ctrl';

  const handleCopyData = useCallback(() => {
    if (!data) return;
    navigator.clipboard.writeText(data).then(() => {
      setCopiedData(true);
      clearTimeout(copyDataTimer.current);
      copyDataTimer.current = setTimeout(() => setCopiedData(false), 1500);
    }).catch(() => {
      // Clipboard write failed silently — no feedback shown
    });
  }, [data]);

  const handleCopyUrl = useCallback(() => {
    if (!url) return;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedUrl(true);
      clearTimeout(copyUrlTimer.current);
      copyUrlTimer.current = setTimeout(() => setCopiedUrl(false), 1500);
    }).catch(() => {
      // Clipboard write failed silently — no feedback shown
    });
  }, [url]);

  const copyBody = (
    <Tooltip title={copiedData ? "Copied!" : "Copy to clipboard"}>
      <IconButton size="small" aria-label="Copy the response" onClick={handleCopyData} color={copiedData ? "success" : "default"} sx={{ flexShrink: 0, mx: 0.5 }}>
        {copiedData ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
      </IconButton>
    </Tooltip>
  );

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0, minHeight: 40, px: 1.5, py: 0.25, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {response ? (
            <ResponseStatusLine response={response} />
          ) : contentType ? (
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
              Content-Type: {contentType}
            </Typography>
          ) : !notTheRequestLine && (
            <Typography variant="subtitle2" component="div">Response</Typography>
          )}
          {notTheRequestLine && (
            <Typography variant="caption" noWrap title={url} sx={{ color: 'text.secondary', display: 'block' }}>
              {isStored ? '' : 'Sent: '}{shortUrl(url)}
            </Typography>
          )}
        </Box>
        {notTheRequestLine && (
          <Tooltip title={copiedUrl ? "Copied!" : "Copy URL"}>
            <IconButton
              size="small"
              aria-label="Copy URL"
              onClick={handleCopyUrl}
              color={copiedUrl ? "success" : "default"}
              sx={{ flexShrink: 0 }}
            >
              {copiedUrl ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title="Close (R)">
          <IconButton size="small" aria-label="Close the response pane" onClick={onClose} sx={{ flexShrink: 0 }}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>

      <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {!url && !isLoading && (
          <Typography variant="body2" sx={{ color: 'text.secondary', p: 2 }}>
            Nothing sent yet. Choose a query and press Send, and its response shows here.
          </Typography>
        )}

        {isLoading && <ResponseWaiting sentAt={sentAt} onCancel={onCancel} />}

        {cancelledAfterMs !== null && <ResponseCancelled afterMs={cancelledAfterMs} onRetry={onRetry} />}

        {error && <FetchErrorAlert message={error} onRetry={onRetry} />}

        {tabs.length > 0 && (
          <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, borderBottom: '1px solid', borderColor: 'divider' }}>
            <Tabs
              value={tab}
              onChange={(_event, value: ResponseTab) => setPreferredTab(value)}
              variant="scrollable"
              scrollButtons="auto"
              aria-label="Ways to read this response"
              sx={{ flex: 1, minWidth: 0, minHeight: 36 }}
            >
              {tabs.map(name => (
                <Tab
                  key={name}
                  value={name}
                  label={name === 'checks' ? <ChecksTabLabel findings={allFindings} /> : TAB_NAMES[name]}
                  sx={{ minHeight: 36, minWidth: 0, px: 1.5, py: 0, textTransform: 'none' }}
                />
              ))}
            </Tabs>
            {tab === 'raw' && data && copyBody}
          </Box>
        )}

        {!isLoading && response && tab === 'headers' && <ResponseHeaders headers={response.headers} accept={response.accept} />}

        {!isLoading && response && tab === 'sizes' && <ResponseSizes response={response} />}

        {!isLoading && response && tab === 'checks' && (
          <ResponseChecks
            schemaName={validationSchemaName}
            schemaRule={validationSchemaRule ?? schemaRuleOf(validationSchemaName)}
            checkedAs={validationSchemaName ? inheritedDomainType(parsedJson) : null}
            findings={validationErrors}
            onOpenCause={data ? openCause : undefined}
            formatNotes={formatNotes}
            dataNotes={dataNotes}
            collectionId={checkedAgainst ? String(checkedAgainst.id) : null}
            url={url}
            map={mapChecks}
            onGoToNote={line => {
              setNoteLine(line);
              setPreferredTab('raw');
            }}
          />
        )}

        {!isLoading && tab === 'data' && imageUrl && (
          <ResponseImage imageUrl={imageUrl} image={image} contentType={contentType ?? ''} reading={mapReading} />
        )}

        {!isLoading && tab === 'data' && binary && response && (
          <ResponseBinary binary={binary} response={response} />
        )}

        {!isLoading && tab === 'data' && coverage && (
          <CoverageData summary={coverage} view={coverageView} onViewChange={setCoverageView} />
        )}

        {!isLoading && tab === 'data' && locations && <FeaturesData features={locations} />}

        {!isLoading && tab === 'data' && items && (items.one
          ? <FeatureData feature={items.features[0] as GeoJsonFeature} noun={itemNoun} />
          : <FeaturesData features={items.features} noun={itemNoun} numberMatched={items.numberMatched} numberReturned={items.numberReturned} />)}

        {!isLoading && tab === 'data' && coverageFault && (
          <Alert severity="error" sx={{ borderRadius: 0 }} action={<Button color="inherit" size="small" onClick={showRaw}>Show raw</Button>}>
            The app failed to read this response as coverage data ({coverageFault}). That's a fault in the app, not a finding about the response. Raw has it as it came.
          </Alert>
        )}

        {!isLoading && tab === 'data' && data && !imageUrl && !binary && !coverage && !coverageFault && !locations && !items && (
          <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', backgroundColor: 'background.paper' }}>
            {transformedHtml && !isTransforming ? (
              <iframe
                srcDoc={transformedHtml}
                // The stylesheet's output from the API's XML: no scripts, and not the app's origin
                sandbox=""
                style={{
                  width: '100%',
                  height: '100%',
                  border: 'none',
                  display: 'block'
                }}
                title="IWXXM Preview"
              />
            ) : (
              <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
                <CircularProgress size={32} />
                <Typography variant="body2" sx={{ color: 'text.secondary', ml: 1.5 }}>
                  Transforming XSLT...
                </Typography>
              </Box>
            )}
          </Box>
        )}

        {!isLoading && tab === 'raw' && response && !data && (
          <Typography variant="body2" sx={{ color: 'text.secondary', p: 2 }}>
            The response has no body.
          </Typography>
        )}

        {!isLoading && tab === 'raw' && data && (
          <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {(errorLineList.length > 0 || tabs.length === 0 || flags.cause !== null) && (
              <Box role="toolbar" aria-label="The response's text" sx={{
                px: 1,
                py: 0.25,
                backgroundColor: 'background.default',
                borderBottom: '1px solid',
                borderColor: 'divider',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 0.5,
              }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, minWidth: 0 }}>
                  {errorLineList.length > 0 && (
                    <>
                      <Chip
                        icon={<ErrorOutlineIcon />}
                        label={`${errorLineList.length} line${errorLineList.length === 1 ? '' : 's'} flagged`}
                        color={flaggedColor}
                        size="small"
                        variant="outlined"
                      />
                      <Tooltip title={`Previous flagged line (${modifier}+↑)`}>
                        <span>
                          <IconButton
                            size="small"
                            onClick={handlePrevError}
                            disabled={currentErrorIdx <= 0}
                            aria-label="Previous flagged line"
                          >
                            <KeyboardArrowUpIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                      <Typography variant="caption" sx={{ minWidth: 32, textAlign: 'center', userSelect: 'none' }}>
                        {currentErrorIdx + 1}/{errorLineList.length}
                      </Typography>
                      <Tooltip title={`Next flagged line (${modifier}+↓)`}>
                        <span>
                          <IconButton
                            size="small"
                            onClick={handleNextError}
                            disabled={currentErrorIdx >= errorLineList.length - 1}
                            aria-label="Next flagged line"
                          >
                            <KeyboardArrowDownIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </>
                  )}
                  {/* The cause whose places are flagged, and the way back to every finding's */}
                  {flags.cause !== null && (
                    <>
                      <Typography variant="caption" noWrap title={flags.cause} sx={{ color: 'text.secondary', minWidth: 0, ml: 0.5 }}>
                        {flags.cause}
                      </Typography>
                      <Button size="small" onClick={() => setOpened(null)} sx={{ py: 0, minWidth: 0, flexShrink: 0, textTransform: 'none' }}>
                        All findings
                      </Button>
                    </>
                  )}
                </Box>
                {tabs.length === 0 && copyBody}
              </Box>
            )}

            {transformError && (
              <Alert severity="warning" sx={{ m: 1 }}>
                {transformError}
              </Alert>
            )}

            {currentError && (
              <Box sx={{
                px: 1.5,
                py: 0.75,
                backgroundColor: 'background.default',
                borderBottom: '1px solid',
                borderLeft: `3px solid ${theme.palette[flaggedColor].main}`,
                borderColor: 'divider',
                display: 'flex',
                alignItems: 'baseline',
                gap: 1,
                flexWrap: 'wrap',
                minHeight: 32,
              }}>
                <Typography variant="caption" sx={{ fontFamily: 'monospace', fontSize: '0.7rem', color: 'text.secondary', flexShrink: 0 }}>
                  L{currentError.line}
                </Typography>
                {currentError.errors.map((err, i) => (
                  <Box key={i} sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5 }}>
                    {err.path && (
                      <Typography variant="caption" sx={{ fontFamily: 'monospace', fontSize: '0.7rem', color: 'text.secondary' }}>
                        {findingPath(err)}
                      </Typography>
                    )}
                    {err.keyword && (
                      <Chip label={err.keyword} size="small" variant="outlined" sx={{ fontSize: '0.6rem', height: 16 }} />
                    )}
                    <Typography variant="caption" sx={{ color: 'text.primary' }}>{findingMessage(err)}</Typography>
                  </Box>
                ))}
              </Box>
            )}

            <Box
              sx={{
                flex: 1,
                overflow: 'auto',
                p: 0,
                backgroundColor: 'background.paper',
              }}
            >
              {shouldUseCodeView ? (
                <VirtualizedCodeView
                  code={formattedData}
                  language={language}
                  isDark={theme.palette.mode === 'dark'}
                  errorLines={markedLines}
                  gutterRanges={gutterRanges}
                  errorColor={theme.palette[flaggedColor].main}
                  scrollToLine={noteLine ?? scrollLine}
                />
              ) : (
                <pre style={{
                  margin: 0,
                  padding: '16px',
                  fontFamily: 'monospace',
                  fontSize: '0.875rem',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word'
                }}>
                  {formattedData}
                </pre>
              )}
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  );
};

export default ResponsePane;
