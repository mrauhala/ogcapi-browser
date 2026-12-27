import React, { useState, useEffect, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import Badge from '@mui/material/Badge';
import Popover from '@mui/material/Popover';
import Tooltip from '@mui/material/Tooltip';
import ButtonBase from '@mui/material/ButtonBase';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import { alpha } from '@mui/material/styles';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import GppBadIcon from '@mui/icons-material/GppBad';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import BuildOutlinedIcon from '@mui/icons-material/BuildOutlined';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { useCollection } from './contexts/CollectionContext';
import { useValidation } from './contexts/ValidationContext';
import { useOpenApi } from './contexts/OpenApiContext';
import { useApiName } from './hooks/useApiName';
import type { ValidationResult } from './DataRetrievalAPI';
import { UNDECLARED } from './SchemaValidator';
import { counted, tallyCauses, tallyText, toneOf, type Tally } from './validation/severity';
import { causesOf, type Cause, type CauseSeverity } from './validation/causes';
import { causeMessage, causePlaces, causeTitle } from './validation/causeText';
import RuleLinks, { EdrVersionNote } from './RuleLinks';
import { documentChecks, type FindingDocument } from './overview/apiResources';

const MONOSPACE = { fontFamily: 'monospace', fontSize: '0.72rem' } as const;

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

// A count in its own colour, tinted as the Checks tab's chips are
function CountChip({ count, word, colour }: { count: number; word: string; colour: 'error' | 'warning' | 'info' }) {
  return (
    <Box component="span" sx={theme => ({
      display: 'inline-flex', alignItems: 'center', borderRadius: '10px', px: 1, fontSize: '0.75rem', fontWeight: 500, lineHeight: '18px', whiteSpace: 'nowrap',
      bgcolor: alpha(theme.palette[colour].main, 0.16),
      color: theme.palette[colour][theme.palette.mode === 'dark' ? 'light' : 'dark'],
    })}>
      {counted(count, word)}
    </Box>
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

// How a document stands in the popover: still being checked, not checked, or its causes counted
export type DocumentState = 'checking' | 'not checked' | Tally;

export function DocumentRow({ label, state }: { label: string; state: DocumentState }) {
  const icon = typeof state === 'string' ? <RemoveCircleOutlineIcon sx={{ fontSize: 18, color: 'text.disabled' }} />
    : state.problems > 0 ? <ErrorIcon sx={{ fontSize: 18, color: `${toneOf(state)}.main` }} />
      : <CheckCircleIcon sx={{ fontSize: 18, color: 'success.main' }} />;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      {icon}
      <Typography variant="body2" sx={{ flex: 1 }}>{label}</Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary', textAlign: 'right' }}>
        {typeof state === 'string' ? (state === 'checking' ? 'checking…' : state) : <CountWords counts={state} />}
      </Typography>
    </Box>
  );
}

// One cause, closed: its kind, its title, where its places are, and the rules it rests on
export function CauseRow({ cause }: { cause: Cause }) {
  const app = cause.severity === 'app';
  // The app's own say what they're about in their words, and where the app couldn't check, it has no places
  const places = app ? '' : causePlaces(cause);
  // A pointer said whole, as one place outside the collections is, says where already: else the generalised one
  const pointer = cause.collections.size === 0 && cause.placeCount === 1;
  const where = !pointer && !app && cause.where ? cause.where : null;
  const message = causeMessage(cause);
  // Its document, where its place doesn't say it. Not for a notice about the whole load, which names none
  const document = !where && (!app || cause.findings.some(finding => finding.section)) ? DOCUMENT_NAMES[cause.document] : undefined;
  const parts: ReactNode[] = [
    ...(where ? [<Box component="span" key="where" sx={MONOSPACE}>{where}</Box>] : []),
    ...(document ? [document] : []),
    ...(message ? [message] : []),
  ];
  return (
    <Box component="li" data-severity={cause.severity} sx={{
      // The places take what they need, up to half the row
      display: 'grid', gridTemplateColumns: '18px minmax(0, 1fr) fit-content(50%)', columnGap: 1, rowGap: 0.25, alignItems: 'baseline',
      px: 2, py: 0.75, borderBottom: 1, borderColor: 'divider',
    }}>
      <Box component="span" sx={{ fontSize: '1rem', display: 'inline-flex', alignSelf: 'start', pt: '1px' }}>{SEVERITY_ICON[cause.severity]}</Box>
      <Typography variant="body2" component="span" sx={{ fontWeight: 500, overflowWrap: 'anywhere', color: cause.severity === 'app' ? 'text.secondary' : undefined }}>
        {causeTitle(cause)}
      </Typography>
      {/* A pointer breaks where it must; the words after their colon first, each part whole where it fits */}
      <Typography variant="caption" component="span" sx={{ color: 'text.secondary', textAlign: 'right', minWidth: 0, overflowWrap: 'anywhere', ...(pointer && MONOSPACE) }}>
        {pointer ? places : places.split(/(?<=:) /).map((part, index) => (
          <React.Fragment key={part}>{index > 0 && ' '}<Box component="span" sx={{ display: 'inline-block' }}>{part}</Box></React.Fragment>
        ))}
      </Typography>
      <Typography variant="caption" component="span" sx={{ gridColumn: '2 / 4', color: 'text.secondary', overflowWrap: 'anywhere' }}>
        {parts.flatMap((part, index) => (index > 0 ? [' · ', part] : [part]))}
        <RuleLinks rule={cause.rules} />
      </Typography>
    </Box>
  );
}

// Causes as rows, the first so many of them, and the rest on request
function CauseList({ causes }: { causes: readonly Cause[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? causes : causes.slice(0, FIRST_SHOWN);
  return (
    <>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {shown.map(cause => <CauseRow key={cause.key} cause={cause} />)}
      </Box>
      {shown.length < causes.length && (
        <Button size="small" onClick={() => setAll(true)} sx={{ mx: 1.5, my: 0.5 }}>
          Show {(causes.length - shown.length).toLocaleString('en')} more causes
        </Button>
      )}
    </>
  );
}

// A group under a heading of its own, closed at first: the notes
function Folded({ heading, children }: { heading: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ButtonBase
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        sx={{ display: 'flex', width: '100%', justifyContent: 'flex-start', gap: 0.75, px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider', '&:hover': { bgcolor: 'action.hover' } }}
      >
        <ChevronRightIcon sx={{ fontSize: 18, color: 'text.secondary', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.1s' }} />
        {heading}
      </ButtonBase>
      <Collapse in={open}>{children}</Collapse>
    </>
  );
}

// The sentence under the title: how many causes from how many findings, or what was found where there's none to count
function summaryOf(server: readonly Cause[], counts: Tally, checking: boolean, checked: readonly string[]): string {
  const findings = server.reduce((sum, cause) => sum + cause.findings.length, 0);
  const said = counts.problems > 0 ? `${counted(server.length, 'cause')} from ${counted(findings, 'finding')}`
    : counts.notes > 0 ? `No errors or issues · ${counted(counts.notes, 'note')}`
      : checking ? ''
        : checked.length > 0 ? `No faults found in what was checked: ${checked.length === 1 ? checked[0] : `${checked.slice(0, -1).join(', ')} and ${checked[checked.length - 1]}`}`
          : '';
  if (!checking) return said;
  return said ? `${said} · checking…` : 'Checking…';
}

const ValidationPopover: React.FC = () => {
  const { validationResult, endpointUrls } = useValidation();
  const name = useApiName();
  const { collections } = useCollection();
  const openApi = useOpenApi();
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);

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
  const hasService = validationResult.schemaCount !== undefined || validationResult.errors !== null;
  // Counted once per cause: errors and issues, and the notes listed beside them. The app's own are never counted
  const causes = causesOf(validationResult.errors);
  const counts = tallyCauses(causes);
  const isValid = validationResult.isValid && counts.problems === 0;
  const said = counts.problems > 0 ? `Checks of this API: ${tallyText(counts)}` : 'Checks of this API';

  // The API definition is checked last, against the collections, and with none it never is
  const openApiShown = !!validationResult.openApiValidation || openApi.status === 'loading' || openApi.status === 'ready';
  const checking = openApi.status === 'loading' || (openApi.status === 'ready' && collections.length > 0 && !validationResult.openApiValidation);
  const stateOf = (key: FindingDocument, section: keyof ValidationResult): DocumentState => {
    const checks = documentChecks(causes, key);
    if (checks.counts.problems > 0) return checks.counts;
    if (key === 'openApi' && checking) return 'checking';
    // A document the load didn't ask for, or didn't come to, wasn't checked, whatever its section says
    const asked = key === 'openApi' || key === 'locations' || endpointUrls?.[key] !== undefined;
    return !validationResult[section] || !asked || !checks.checked ? 'not checked' : checks.counts;
  };
  const rows = DOCUMENTS
    .filter(({ key, section }) => (key === 'openApi' ? openApiShown : key === 'locations' ? !!validationResult[section] : true))
    .map(({ key, label, section, said }) => ({ key, label, state: stateOf(key, section), said: key === 'collections' ? counted(collections.length, 'collection') : said }));
  // What was checked, for a sentence where nothing was found
  const checked = rows.filter(row => typeof row.state !== 'string').map(row => row.said);

  const problems = causes.filter(cause => cause.severity === 'error').concat(causes.filter(cause => cause.severity === 'warning'));
  const notes = causes.filter(cause => cause.severity === 'info');
  const apps = causes.filter(cause => cause.severity === 'app');
  const server = [...problems, ...notes];
  // Schemas the API doesn't declare, used since it declares no class the app knows
  const assumed = [...new Set([validationResult.landingPageValidation, validationResult.collectionsValidation, validationResult.conformanceValidation]
    .flatMap(section => section?.schemaResults ?? [])
    .map(result => result.schema)
    .filter(name => name.endsWith(UNDECLARED))
    .map(name => name.slice(0, -UNDECLARED.length)))];

  if (!hasService) return null;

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
            {isValid ? <VerifiedUserIcon /> : <GppBadIcon />}
          </Badge>
        </IconButton>
      </Tooltip>
      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            // Never wider than the window, whose margins the popover keeps
            sx: { width: 520, maxWidth: 'calc(100vw - 32px)', maxHeight: 'min(640px, calc(100vh - 96px))', display: 'flex', flexDirection: 'column' },
          },
        }}
      >
        <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
            <Typography variant="subtitle2" component="h2" sx={{ mr: 'auto', overflowWrap: 'anywhere' }}>
              Checks of {name || 'this API'}
            </Typography>
            {counts.errors > 0 && <CountChip count={counts.errors} word="error" colour="error" />}
            {counts.problems - counts.errors > 0 && <CountChip count={counts.problems - counts.errors} word="issue" colour="warning" />}
            {counts.notes > 0 && <CountChip count={counts.notes} word="note" colour="info" />}
          </Box>
          {(() => {
            const summary = summaryOf(server, counts, checking, checked);
            return summary && <Typography variant="caption" component="p" sx={{ color: 'text.secondary', m: 0, mt: 0.25 }}>{summary}</Typography>;
          })()}
        </Box>

        {/* Each document, counted as the strip counts it */}
        <Box role="group" aria-label="The documents checked" sx={{ px: 2, py: 1, display: 'flex', flexDirection: 'column', gap: 0.5, borderBottom: 1, borderColor: 'divider' }}>
          {rows.map(row => <DocumentRow key={row.key} label={row.label} state={row.state} />)}
        </Box>

        <Box sx={{ overflow: 'auto', flex: 1 }}>
          {assumed.length > 0 && (
            <Typography variant="caption" component="p" sx={{ color: 'text.secondary', m: 0, px: 2, pt: 1 }}>
              Checked against {assumed.join(' and ')}, assumed: the API declares no class the app knows.
            </Typography>
          )}
          <EdrVersionNote rules={causes.map(cause => cause.rules)} sx={{ px: 2, pt: 1, mb: 0 }} />
          {problems.length > 0 && <CauseList causes={problems} />}
          {notes.length > 0 && (
            <Folded heading={<CountChip count={notes.length} word="note" colour="info" />}>
              <CauseList causes={notes} />
            </Folded>
          )}
          {apps.length > 0 && (
            <>
              <Typography variant="caption" component="h3" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color: 'text.secondary', fontWeight: 500, px: 2, pt: 1.25, pb: 0.5, m: 0 }}>
                <BuildOutlinedIcon sx={{ fontSize: 16 }} />
                The app&rsquo;s: a fault in this app, not counted against the server
              </Typography>
              <CauseList causes={apps} />
            </>
          )}
        </Box>
      </Popover>
    </>
  );
};

export default ValidationPopover;
