import React, { useState, useEffect, useId, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import Badge from '@mui/material/Badge';
import Popover from '@mui/material/Popover';
import Dialog from '@mui/material/Dialog';
import Tooltip from '@mui/material/Tooltip';
import ButtonBase from '@mui/material/ButtonBase';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import useMediaQuery from '@mui/material/useMediaQuery';
import { alpha, useTheme, type Theme } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import GppBadIcon from '@mui/icons-material/GppBad';
import GppMaybeIcon from '@mui/icons-material/GppMaybe';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import BuildOutlinedIcon from '@mui/icons-material/BuildOutlined';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { useApi } from './contexts/ApiContext';
import { useCollection } from './contexts/CollectionContext';
import { useValidation } from './contexts/ValidationContext';
import { useOpenApi } from './contexts/OpenApiContext';
import { useApiName } from './hooks/useApiName';
import type { ValidationResult } from './DataRetrievalAPI';
import type { Place } from './types/api';
import { useCauseOpener, type CauseOpener } from './hooks/useCauseOpener';
import { counted, tallyCauses, tallyText, toneOf, type Tally } from './validation/severity';
import { causesOf, type Cause, type CauseSeverity } from './validation/causes';
import { causeMessage, causePlaces, causeTitle, placesHere } from './validation/causeText';
import { filterCauses, filterWords, isFiltered, NO_FILTER, toggled, type CauseFilter } from './validation/causeFilter';
import { checkedAgainst } from './validation/checkedAgainst';
import CauseDetails, { type DetailsView } from './validation/CauseDetails';
import PointerText from './validation/PointerText';
import RuleLinks, { EdrVersionNote } from './RuleLinks';
import { documentChecks, type FindingDocument } from './overview/apiResources';
import type { CitedEdr } from './standards';

const MONOSPACE = { fontFamily: 'monospace', fontSize: '0.72rem' } as const;
// A cause's title takes what its line leaves, and breaks inside a word only where the word is wider than the row
const TITLE = { flex: '1 1 auto', minWidth: 0, fontWeight: 500, overflowWrap: 'break-word' } as const;

// The documents the checks are of, in the strip's order, and the section that says whether each was checked
// and what it's called in a sentence
const DOCUMENTS: ReadonlyArray<{ key: FindingDocument; label: string; section: keyof ValidationResult; said: string }> = [
  { key: 'landingPage', label: 'Landing page', section: 'landingPageValidation', said: 'the landing page' },
  { key: 'conformance', label: 'Conformance', section: 'conformanceValidation', said: 'conformance' },
  { key: 'openApi', label: 'API definition', section: 'openApiValidation', said: 'the API definition' },
  { key: 'collections', label: 'Collections', section: 'collectionsValidation', said: 'the list of collections' },
  { key: 'locations', label: 'Locations', section: 'locationsValidation', said: 'the locations' },
];
// How a cause's document is called where its place says nothing of it
const DOCUMENT_NAMES: Partial<Record<Cause['document'], string>> = {
  landingPage: 'Landing page', conformance: 'Conformance', openApi: 'API definition', collections: 'Collections', collectionEntry: 'Collections', locations: 'Locations',
};

// As many causes as are listed at first in each group: more, on request
const FIRST_SHOWN = 50;

const SEVERITY_ICON: Record<CauseSeverity, ReactNode> = {
  error: <ErrorOutlineIcon fontSize="inherit" color="error" aria-label="Error" />,
  warning: <WarningAmberIcon fontSize="inherit" color="warning" aria-label="Issue" />,
  info: <InfoOutlinedIcon fontSize="inherit" color="info" aria-label="Note" />,
  pass: <CheckCircleIcon fontSize="inherit" color="success" aria-label="Passed" />,
  app: <BuildOutlinedIcon fontSize="inherit" color="action" aria-label="The app’s" />,
};

// A count in its own colour, tinted as the Checks tab's chips are. Given a press, it filters the causes to its kind, and
// says whether it does
export function CountChip({ count, word, colour, pressed = false, onClick }: {
  count: number;
  word: string;
  colour: 'error' | 'warning' | 'info';
  pressed?: boolean;
  onClick?: () => void;
}) {
  const look = (theme: Theme) => ({
    display: 'inline-flex', alignItems: 'center', borderRadius: '10px', px: 1, fontSize: '0.75rem', fontWeight: 500, lineHeight: '18px', whiteSpace: 'nowrap',
    bgcolor: alpha(theme.palette[colour].main, pressed ? 0.4 : 0.16),
    color: theme.palette[colour][theme.palette.mode === 'dark' ? 'light' : 'dark'],
    boxShadow: pressed ? `inset 0 0 0 1px ${theme.palette[colour].main}` : 'none',
  });
  if (!onClick) return <Box component="span" sx={look}>{counted(count, word)}</Box>;
  return (
    <ButtonBase aria-pressed={pressed} onClick={onClick} sx={[look, { '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' } }]}>
      {counted(count, word)}
    </ButtonBase>
  );
}

// The words of a count, each kind in its colour: errors and issues, then the notes listed beside them
function CountWords({ counts }: { counts: Tally }) {
  const parts: ReactNode[] = [];
  if (counts.problems > 0) parts.push(<Box component="span" key="problems" sx={{ color: `${toneOf(counts)}.main` }}>{tallyText(counts)}</Box>);
  else parts.push(<Box component="span" key="none" sx={{ color: 'success.main' }}>no faults found</Box>);
  if (counts.notes > 0) parts.push(<Box component="span" key="notes" sx={{ color: 'info.main' }}>{counted(counts.notes, 'note')}</Box>);
  return <>{parts.flatMap((part, index) => (index > 0 ? [' · ', part] : [part]))}</>;
}

// How a document stands in the popover: still being checked, or its causes counted and whether it was checked. One
// not checked counts only its errors and issues: a request of its own that failed
export type DocumentState = 'checking' | { counts: Tally; checked: boolean };

// A document's row. Given a press, it filters the causes to the document's, and says whether it does
export function DocumentRow({ label, state, pressed = false, onClick }: { label: string; state: DocumentState; pressed?: boolean; onClick?: () => void }) {
  const counts = state === 'checking' ? null : state.counts;
  const icon = counts && counts.problems > 0 ? <ErrorIcon sx={{ fontSize: 18, color: `${toneOf(counts)}.main` }} />
    : state === 'checking' || !state.checked ? <RemoveCircleOutlineIcon sx={{ fontSize: 18, color: 'text.disabled' }} />
      : <CheckCircleIcon sx={{ fontSize: 18, color: 'success.main' }} />;
  const said = (
    <>
      {icon}
      <Typography variant="body2" component="span" sx={{ flex: 1 }}>{label}</Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary', textAlign: 'right' }}>
        {state === 'checking' ? 'checking…'
          : state.checked ? <CountWords counts={state.counts} />
            : state.counts.problems > 0 ? <><Box component="span" sx={{ color: `${toneOf(state.counts)}.main` }}>{tallyText(state.counts)}</Box> · not checked</>
              : 'not checked'}
      </Typography>
    </>
  );
  const layout = { display: 'flex', alignItems: 'center', gap: 1, width: '100%' } as const;
  if (!onClick) return <Box sx={layout}>{said}</Box>;
  return (
    <ButtonBase aria-pressed={pressed} onClick={onClick} sx={{
      ...layout, justifyContent: 'flex-start', textAlign: 'left', borderRadius: 1, px: 0.75, mx: -0.75, py: 0.125,
      bgcolor: pressed ? 'action.selected' : 'transparent',
      '&:hover': { bgcolor: pressed ? 'action.selected' : 'action.hover' },
      '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' },
    }}>
      {said}
    </ButtonBase>
  );
}

// One cause: its kind, its title, where its places are, the rules it rests on, and whether several schemas found it or
// alternatives were folded into it. Opened, its places. The app's own have none, and don't open. Shown for one
// collection (here), its places there are said out of all, and listed first
export function CauseRow({ cause, onOpen, defaultOpen = false, view, here, edr }: {
  cause: Cause;
  // Opens its document in Raw, its places marked; none where the document can't be opened
  onOpen?: (at?: Place) => void;
  defaultOpen?: boolean;
  view?: DetailsView;
  here?: string;
  // The EDR version its rules are cited in, where it isn't the loaded API's: a response from another API
  edr?: CitedEdr;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const app = cause.severity === 'app';
  // The app's own say what they're about in their words, and where the app couldn't check, it has no places
  const places = app ? '' : here !== undefined ? placesHere(cause, here) : causePlaces(cause);
  // A pointer said whole, as one place outside the collections is, says where already: else the generalised one
  const pointer = here === undefined && cause.collections.size === 0 && cause.placeCount === 1;
  const where = !pointer && !app && cause.where ? cause.where : null;
  const message = causeMessage(cause);
  // Its document, where its place doesn't say it. Not for a notice about the whole load, which names none, nor for a
  // collection's entry shown as the collection's, whose checks are of it
  const own = here !== undefined && cause.document === 'collectionEntry';
  const document = !where && !own && (!app || cause.findings.some(finding => finding.section)) ? DOCUMENT_NAMES[cause.document] : undefined;
  const parts: ReactNode[] = [
    ...(where ? [<Box component="span" key="where" sx={MONOSPACE}><PointerText path={where} /></Box>] : []),
    ...(document ? [document] : []),
    ...(message ? [message] : []),
  ];
  // After the rules: that it stands for more than one schema's findings, or for alternatives' too
  const also = [
    ...(cause.schemas.length > 1 ? [`found by ${cause.schemas.length} schemas`] : []),
    ...(cause.folded > 0 ? [`${cause.folded.toLocaleString('en')} folded in`] : []),
  ];
  const toggle = app ? undefined : () => setOpen(!open);
  return (
    <Box component="li" data-severity={cause.severity} sx={{ borderBottom: 1, borderColor: 'divider' }}>
      {/* The whole row opens it, and its title is the button that says so, for the keyboard */}
      <Box onClick={toggle} sx={{
        display: 'grid',
        gridTemplateColumns: '16px 18px minmax(0, 1fr)',
        columnGap: 0.75, rowGap: 0.25, alignItems: 'baseline', pl: 1, pr: 2, py: 0.75,
        ...(toggle && { cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }),
      }}>
        <Box component="span" sx={{ display: 'inline-flex', alignSelf: 'start', pt: '2px', color: 'text.secondary' }}>
          {!app && <ChevronRightIcon sx={{ fontSize: 16, transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.1s' }} />}
        </Box>
        <Box component="span" sx={{ fontSize: '1rem', display: 'inline-flex', alignSelf: 'start', pt: '1px' }}>{SEVERITY_ICON[cause.severity]}</Box>
        {/* The places beside the title where both fit on its line, and under it where they don't, however wide the row
            is: so the title is never squeezed into breaking inside a word, only where a word is wider than the row */}
        <Box component="span" data-title-and-places sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 1.5, rowGap: 0.25, minWidth: 0 }}>
          {app ? (
            <Typography variant="body2" component="span" sx={{ ...TITLE, color: 'text.secondary' }}>
              {causeTitle(cause)}
            </Typography>
          ) : (
            <ButtonBase disableRipple aria-expanded={open} aria-controls={bodyId} onClick={event => { event.stopPropagation(); toggle?.(); }} sx={{
              ...TITLE, typography: 'body2', fontWeight: 500, display: 'block', textAlign: 'left',
              '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
            }}>
              {causeTitle(cause)}
            </ButtonBase>
          )}
          {/* A pointer breaks after a /, and inside a segment only where one is wider than the row; the words after their
              colon first, each part whole where it fits */}
          {places && (
            <Typography variant="caption" component="span" sx={{ color: 'text.secondary', flex: '0 1 auto', minWidth: 0, overflowWrap: 'anywhere', ...(pointer && MONOSPACE) }}>
              {pointer ? <PointerText path={places} /> : places.split(/(?<=:) /).map((part, index) => (
                <React.Fragment key={part}>{index > 0 && ' '}<Box component="span" sx={{ display: 'inline-block' }}>{part}</Box></React.Fragment>
              ))}
            </Typography>
          )}
        </Box>
        <Typography variant="caption" component="span" sx={{ gridColumn: '3', color: 'text.secondary', minWidth: 0, overflowWrap: 'anywhere' }}>
          {parts.flatMap((part, index) => (index > 0 ? [' · ', part] : [part]))}
          <RuleLinks rule={cause.rules} declared edr={edr} />
          {also.map((word, index) => <React.Fragment key={word}>{parts.length > 0 || index > 0 ? ' · ' : ''}{word}</React.Fragment>)}
        </Typography>
      </Box>
      {!app && (
        <Collapse in={open} unmountOnExit>
          <CauseDetails id={bodyId} cause={cause} onOpen={onOpen} initial={view} here={here} />
        </Collapse>
      )}
    </Box>
  );
}

// Causes as rows, the first so many of them, and the rest on request
export function CauseList({ causes, openerOf, edr }: { causes: readonly Cause[]; openerOf: CauseOpener; edr?: CitedEdr }) {
  const [all, setAll] = useState(false);
  const shown = all ? causes : causes.slice(0, FIRST_SHOWN);
  return (
    <>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {shown.map(cause => <CauseRow key={cause.key} cause={cause} onOpen={openerOf(cause)} edr={edr} />)}
      </Box>
      {shown.length < causes.length && (
        <Button size="small" onClick={() => setAll(true)} sx={{ mx: 1.5, my: 0.5 }}>
          Show {(causes.length - shown.length).toLocaleString('en')} more causes
        </Button>
      )}
    </>
  );
}

// The notes' heading, which a folded group of them goes under
export function NotesHeading({ count }: { count: number }) {
  return (
    <>
      <Typography variant="body2" component="span">Notes</Typography>
      <CountChip count={count} word="note" colour="info" />
    </>
  );
}

// A group under a heading of its own, closed at first: the notes
export function Folded({ heading, children }: { heading: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ButtonBase
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        sx={{ display: 'flex', alignItems: 'center', width: '100%', justifyContent: 'flex-start', gap: 0.75, px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider', '&:hover': { bgcolor: 'action.hover' } }}
      >
        <ChevronRightIcon sx={{ fontSize: 18, color: 'text.secondary', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.1s' }} />
        {heading}
      </ButtonBase>
      <Collapse in={open}>{children}</Collapse>
    </>
  );
}

const listed = (names: readonly string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

// The sentence under the title: how many causes from how many findings, or what was found where there's none to count,
// and what wasn't checked. Never that no faults were found while a document wasn't checked
function summaryOf(server: readonly Cause[], counts: Tally, checking: boolean, checked: readonly string[], unchecked: readonly string[]): string {
  const findings = server.reduce((sum, cause) => sum + cause.findings.length, 0);
  const said = counts.problems > 0 ? `${counted(server.length, 'cause')} from ${counted(findings, 'finding')}`
    : unchecked.length > 0 ? (checking || checked.length === 0 ? '' : `No errors or issues in what was checked: ${listed(checked)}`)
      : counts.notes > 0 ? `No errors or issues · ${counted(counts.notes, 'note')}`
        : checking || checked.length === 0 ? ''
          : `No faults found in what was checked: ${listed(checked)}`;
  const parts = [said, unchecked.length > 0 ? `${listed(unchecked)} not checked` : '', checking ? 'checking…' : ''].filter(Boolean).join(' · ');
  return parts.charAt(0).toUpperCase() + parts.slice(1);
}

const errorsFirst = (causes: readonly Cause[]) => causes.filter(cause => cause.severity === 'error').concat(causes.filter(cause => cause.severity === 'warning'));

const ValidationPopover: React.FC = () => {
  const { validationResult, endpointUrls } = useValidation();
  const { apiUrl } = useApi();
  const name = useApiName();
  const { collections } = useCollection();
  const openApi = useOpenApi();
  const theme = useTheme();
  // On a phone, a sheet that fills the screen
  const phone = useMediaQuery(theme.breakpoints.down('sm'), { noSsr: true });
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);
  // The causes listed: of a kind, in a document, or both. Another API's are listed whole
  const [filter, setFilter] = useState<CauseFilter>(NO_FILTER);
  useEffect(() => setFilter(NO_FILTER), [apiUrl]);

  // Close when layers popover opens; listen for keyboard toggle
  useEffect(() => {
    const handleClose = () => setAnchorEl(null);
    const handleToggle = () => {
      const btn = document.getElementById('validation-button') as HTMLButtonElement | null;
      if (btn) setAnchorEl(prev => prev ? null : btn);
    };
    document.addEventListener('close-validation-popover', handleClose);
    document.addEventListener('toggle-validation-popover', handleToggle);
    return () => {
      document.removeEventListener('close-validation-popover', handleClose);
      document.removeEventListener('toggle-validation-popover', handleToggle);
    };
  }, []);

  const open = Boolean(anchorEl);
  const close = () => setAnchorEl(null);
  // A cause opens its document in Raw, its places marked, where the document came
  const openerOf = useCauseOpener(close);
  const hasService = validationResult.schemaCount !== undefined || validationResult.errors !== null;
  // Counted once per cause: errors and issues, and the notes listed beside them. The app's own are never counted
  const causes = causesOf(validationResult.errors);
  const counts = tallyCauses(causes);
  const said = counts.problems > 0 ? `Checks of this API: ${tallyText(counts)}` : 'Checks of this API';

  // The API definition is checked last, against the collections, and with none it never is
  const openApiShown = !!validationResult.openApiValidation || openApi.status === 'loading' || openApi.status === 'ready';
  const checking = openApi.status === 'loading' || (openApi.status === 'ready' && collections.length > 0 && !validationResult.openApiValidation);
  const stateOf = (key: FindingDocument, section: keyof ValidationResult, about: ReturnType<typeof documentChecks>): DocumentState => {
    if (key === 'openApi' && checking && about.counts.problems === 0) return 'checking';
    // A document the load didn't ask for, or didn't come to, wasn't checked, whatever its section says, unless something
    // was found in it. One whose own request failed wasn't, whatever was found
    const asked = key === 'openApi' || key === 'locations' || endpointUrls?.[key] !== undefined;
    return { counts: about.counts, checked: about.checked && (about.counts.problems > 0 || (!!validationResult[section] && asked)) };
  };
  const rows = DOCUMENTS
    .filter(({ key, section }) => (key === 'openApi' ? openApiShown : key === 'locations' ? !!validationResult[section] : true))
    .map(({ key, label, section, said }) => {
      const about = documentChecks(causes, key);
      return { key, label, state: stateOf(key, section, about), said, any: about.causes.length > 0 };
    });
  // What was checked, and what wasn't, for the sentence under the title
  const checked = rows.filter(row => row.state !== 'checking' && row.state.checked)
    .map(row => (row.key === 'collections' ? counted(collections.length, 'collection') : row.said));
  const unchecked = rows.filter(row => row.state !== 'checking' && !row.state.checked).map(row => row.said);
  // The verified look only where nothing was found against the server and every document was checked
  const shield = counts.problems > 0 || !validationResult.isValid ? <GppBadIcon /> : unchecked.length > 0 ? <GppMaybeIcon /> : <VerifiedUserIcon />;

  const server = [...errorsFirst(causes), ...causes.filter(cause => cause.severity === 'info')];
  // What the filter lets through, in the same order. A kind leaves the app's own out
  const shown = filterCauses(causes, filter);
  const problems = errorsFirst(shown);
  const notes = shown.filter(cause => cause.severity === 'info');
  const apps = shown.filter(cause => cause.severity === 'app');
  const filteredLabel = filter.document === null ? null : DOCUMENTS.find(({ key }) => key === filter.document)?.label ?? null;
  // What it was checked against, and whether that was assumed, said under the causes
  const against = checkedAgainst(validationResult);

  if (!hasService) return null;

  const filterBy = (change: Partial<CauseFilter>) => () => setFilter(toggled(filter, change));
  const summary = summaryOf(server, counts, checking, checked, unchecked);
  const title = <>Checks of {name || 'this API'}</>;
  const header = (
    <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
        {!phone && <Typography variant="subtitle2" component="h2" sx={{ mr: 'auto', minWidth: 0, overflowWrap: 'break-word' }}>{title}</Typography>}
        {counts.errors > 0 && <CountChip count={counts.errors} word="error" colour="error" pressed={filter.severity === 'error'} onClick={filterBy({ severity: 'error' })} />}
        {counts.problems - counts.errors > 0 && (
          <CountChip count={counts.problems - counts.errors} word="issue" colour="warning" pressed={filter.severity === 'warning'} onClick={filterBy({ severity: 'warning' })} />
        )}
        {counts.notes > 0 && <CountChip count={counts.notes} word="note" colour="info" pressed={filter.severity === 'info'} onClick={filterBy({ severity: 'info' })} />}
      </Box>
      {summary && <Typography variant="caption" component="p" sx={{ color: 'text.secondary', m: 0, mt: 0.25 }}>{summary}</Typography>}
    </Box>
  );
  // Each document, counted as the strip counts it. One with causes filters the list to them
  const documents = (
    <Box role="group" aria-label="The documents checked" sx={{ px: 2, py: 1, display: 'flex', flexDirection: 'column', gap: 0.5, borderBottom: 1, borderColor: 'divider' }}>
      {rows.map(row => (
        <DocumentRow key={row.key} label={row.label} state={row.state} pressed={filter.document === row.key} onClick={row.any ? filterBy({ document: row.key }) : undefined} />
      ))}
    </Box>
  );
  const list = (
    <>
      {isFiltered(filter) && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 0.5, borderBottom: 1, borderColor: 'divider' }}>
          <Typography variant="caption" sx={{ flex: 1, color: 'text.secondary' }}>
            {filterWords(filter, filteredLabel, problems.length + notes.length, server.length)}
          </Typography>
          <Button size="small" onClick={() => setFilter(NO_FILTER)} sx={{ py: 0 }}>Show all</Button>
        </Box>
      )}
      <EdrVersionNote rules={causes.map(cause => cause.rules)} declared sx={{ px: 2, pt: 1, mb: 0 }} />
      {problems.length > 0 && <CauseList causes={problems} openerOf={openerOf} />}
      {notes.length > 0 && (filter.severity === 'info' ? <CauseList causes={notes} openerOf={openerOf} /> : (
        <Folded heading={<NotesHeading count={notes.length} />}>
          <CauseList causes={notes} openerOf={openerOf} />
        </Folded>
      ))}
      {apps.length > 0 && (
        <>
          <Typography variant="caption" component="h3" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color: 'text.secondary', fontWeight: 500, px: 2, pt: 1.25, pb: 0.5, m: 0 }}>
            <BuildOutlinedIcon sx={{ fontSize: 16 }} />
            The app&rsquo;s: a fault in this app, not counted against the server
          </Typography>
          <CauseList causes={apps} openerOf={openerOf} />
        </>
      )}
    </>
  );
  // Its line over the last row's, so the two make one where the list ends above it
  const footer = against && (
    <Typography variant="caption" component="p" sx={{ flexShrink: 0, color: 'text.secondary', m: 0, mt: '-1px', px: 2, py: 1, borderTop: 1, borderColor: 'divider' }}>
      {against}
    </Typography>
  );

  return (
    <>
      <Tooltip title={said}>
        <IconButton
          id="validation-button"
          size="small"
          color="inherit"
          aria-label={said}
          onClick={(e) => {
            // Read before the state update: React clears currentTarget once the handler returns
            const button = e.currentTarget;
            if (anchorEl) {
              setAnchorEl(null);
              return;
            }
            document.dispatchEvent(new Event('close-layers-popover'));
            document.dispatchEvent(new Event('close-search-popover'));
            setAnchorEl(button);
          }}
        >
          {/* The API's number of causes, as the popover and the strip count them */}
          <Badge
            badgeContent={counts.problems}
            max={999}
            color={toneOf(counts)}
            invisible={counts.problems === 0}
          >
            {shield}
          </Badge>
        </IconButton>
      </Tooltip>
      {phone ? (
        // A sheet over the whole screen, its title bar kept in view and under the status bar, the rest scrolling
        <Dialog fullScreen open={open} onClose={close} aria-labelledby="checks-of-this-api" slotProps={{ paper: { sx: { backgroundImage: 'none' } } }}>
          <Box sx={{
            display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, minHeight: 52, bgcolor: 'background.paper',
            pt: 'var(--safe-top)', pl: 'calc(var(--safe-left) + 16px)', pr: 'calc(var(--safe-right) + 4px)', borderBottom: 1, borderColor: 'divider',
          }}>
            <Typography id="checks-of-this-api" variant="subtitle1" component="h2" sx={{ flex: 1, minWidth: 0, fontWeight: 500, overflowWrap: 'break-word' }}>{title}</Typography>
            <IconButton aria-label="Close" onClick={close}><CloseIcon /></IconButton>
          </Box>
          <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', pl: 'var(--safe-left)', pr: 'var(--safe-right)', pb: 'var(--safe-bottom)' }}>
            {header}
            {documents}
            {list}
            {footer}
          </Box>
        </Dialog>
      ) : (
        <Popover
          open={open}
          anchorEl={anchorEl}
          onClose={close}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          slotProps={{
            paper: {
              // Never wider than the window, whose margins the popover keeps
              sx: { width: 520, maxWidth: 'calc(100vw - 32px)', maxHeight: 'min(640px, calc(100vh - 96px))', display: 'flex', flexDirection: 'column' },
            },
          }}
        >
          {header}
          {documents}
          <Box sx={{ overflow: 'auto', flex: 1 }}>{list}</Box>
          {footer}
        </Popover>
      )}
    </>
  );
};

export default ValidationPopover;
