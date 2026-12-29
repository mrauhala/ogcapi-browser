import { useId, useLayoutEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Collapse from '@mui/material/Collapse';
import Link from '@mui/material/Link';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { alpha } from '@mui/material/styles';
import ArrowBack from '@mui/icons-material/ArrowBack';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import KeyboardArrowDown from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUp from '@mui/icons-material/KeyboardArrowUp';
import RefreshIcon from '@mui/icons-material/Refresh';
import { adjacentCollection } from './collections/openingCollection';
import CollectionChecks from './CollectionChecks';
import { CollectionAbout, CollectionDescription, aboutCollection, aboutSummary } from './CollectionInfo';
import CollectionQueryBuilder from './CollectionQueryBuilder';
import LocationFeatureList from './LocationFeatureList';
import MapsPanel from './MapsPanel';
import { Collection, hasLocationQuery } from './DataRetrievalAPI';
import { hasMapsSupport } from './api/maps';
import { useApi } from './contexts/ApiContext';
import { useCollection } from './contexts/CollectionContext';
import { useOpenCollection } from './contexts/OpenCollectionContext';
import { usePanes } from './contexts/PanesContext';
import { useQueryBuilder } from './contexts/QueryBuilderContext';
import { useValidation } from './contexts/ValidationContext';
import { withLinkQueries } from './query/mapQuery';
import { entryChecks, entrySummary, type Tone } from './validation/severity';

function StepButton({ label, keyName, hint, Icon, target }: {
  label: string;
  keyName: string;
  hint: string;
  Icon: typeof KeyboardArrowUp;
  target: Collection | null;
}) {
  const { openCollection } = useOpenCollection();
  const { isMobile } = usePanes();
  return (
    <Tooltip title={isMobile ? label : `${label} (${keyName})`}>
      {/* A disabled button takes no pointer events, so the tooltip hangs on this */}
      <span>
        <Button
          size="small"
          color="inherit"
          disabled={!target}
          aria-label={label}
          aria-keyshortcuts={keyName}
          onClick={() => target && openCollection(target)}
          sx={{ gap: 0.5, px: 0.75, minWidth: isMobile ? 44 : 0, minHeight: isMobile ? 40 : 0 }}
        >
          <Icon fontSize="small" />
          {!isMobile && (
            <Box
              component="kbd"
              sx={{
                // The row has room for them unless the pane is at its narrowest. The tooltip still names the key
                '@container (max-width: 319px)': { display: 'none' },
                px: 0.5,
                borderRadius: 0.5,
                border: 1,
                borderColor: 'divider',
                bgcolor: 'action.hover',
                fontFamily: 'inherit',
                fontSize: '0.65rem',
                lineHeight: 1.4,
                textTransform: 'none',
              }}
            >
              {hint}
            </Box>
          )}
        </Button>
      </span>
    </Tooltip>
  );
}

// Back to the list, and on to the collections beside this one. Pinned to the top of the pane, and outside what starts
// afresh for each open, so that the buttons stay where they are, under the pointer and with the focus, for going on to
// the next.
function CollectionNav({ collection }: { collection: Collection }) {
  const { collections } = useCollection();
  const { showPane } = usePanes();
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        px: 2,
        py: 0.5,
        mb: 1.5,
        containerType: 'inline-size',
        // In reach on a long form, which goes under it, with the pane's own surface, which in dark mode has an overlay
        // as well as a colour
        position: 'sticky',
        top: 0,
        zIndex: 1,
        bgcolor: 'inherit',
        backgroundImage: 'inherit',
        borderBottom: 1,
        borderColor: 'divider',
      }}
    >
      <Button size="small" startIcon={<ArrowBack />} onClick={() => showPane('api')} sx={{ ml: -0.5 }}>
        All collections
      </Button>
      <Box sx={{ display: 'flex', gap: 0.5, flexShrink: 0, mr: -0.75 }}>
        <StepButton
          label="Previous collection"
          keyName="PageUp"
          hint="PgUp"
          Icon={KeyboardArrowUp}
          target={adjacentCollection(collections, collection, -1)}
        />
        <StepButton
          label="Next collection"
          keyName="PageDown"
          hint="PgDn"
          Icon={KeyboardArrowDown}
          target={adjacentCollection(collections, collection, 1)}
        />
      </Box>
    </Box>
  );
}

// The collection's locations, under its queries: on their way, failed, with why and a way to ask again, or listed
function CollectionLocations() {
  const { locationFeatures, setSelectedFeature } = useCollection();
  const { locations, retryLocations } = useOpenCollection();
  const { showMap } = usePanes();
  if (locations.status === 'loading') {
    return <Typography variant="body2" sx={{ mt: 1, color: 'text.secondary' }}>Loading locations…</Typography>;
  }
  if (locations.status === 'error') {
    return (
      <Alert severity="error" sx={{ mt: 1 }}
        action={<Button color="inherit" size="small" startIcon={<RefreshIcon />} onClick={retryLocations} sx={{ whiteSpace: 'nowrap' }}>Try again</Button>}>
        Couldn't load the locations: {locations.error}
      </Alert>
    );
  }
  if (!locationFeatures) return null;
  return (
    <Box sx={{ mt: 1 }}>
      <LocationFeatureList
        features={locationFeatures}
        onFeatureSelect={feature => {
          setSelectedFeature(feature);
          showMap();
        }}
      />
    </Box>
  );
}

// The checks of its entry in /collections, summed up as its row sums them up, in their colour: pressed, they open
function ChecksChip({ text, tone, open, controls, onClick }: { text: string; tone: Tone | null; open: boolean; controls: string; onClick: () => void }) {
  const Icon = open ? ExpandLess : ExpandMore;
  return (
    <ButtonBase
      aria-expanded={open}
      aria-controls={controls}
      title="Checks of its entry in /collections"
      onClick={onClick}
      sx={theme => ({
        display: 'inline-flex', alignItems: 'center', gap: 0.25, mb: 0.75, pl: 1, pr: 0.5, borderRadius: '10px',
        fontSize: '0.75rem', fontWeight: 500, lineHeight: '20px', textAlign: 'left',
        bgcolor: tone ? alpha(theme.palette[tone].main, 0.16) : theme.palette.action.selected,
        color: tone ? theme.palette[tone][theme.palette.mode === 'dark' ? 'light' : 'dark'] : theme.palette.text.secondary,
        '&:hover': { bgcolor: tone ? alpha(theme.palette[tone].main, 0.28) : theme.palette.action.focus },
        '&.Mui-focusVisible': { outline: '2px solid', outlineColor: theme.palette.primary.main, outlineOffset: 1 },
      })}
    >
      {text}
      <Icon sx={{ fontSize: 16 }} />
    </ButtonBase>
  );
}

function OpenCollection({ collection }: { collection: Collection }) {
  const { license } = useApi();
  const { validationResult } = useValidation();
  const queryState = useQueryBuilder();
  const [showAbout, setShowAbout] = useState(false);
  const [showChecks, setShowChecks] = useState(false);
  const checksId = useId();

  const about = aboutCollection(collection, license);
  const summary = aboutSummary(about);
  // Its entry's causes in /collections, of which notes aren't issues
  const checks = entrySummary(entryChecks(validationResult, collection.id));
  // A Features or Records collection's items link is its items query, and a Maps collection's map link its map query
  const queried = withLinkQueries(collection);

  return (
    // Its own stacking context, so that nothing in it, like the time slider's label, can draw over the row pinned above
    <Box sx={{ isolation: 'isolate' }}>
      <Box sx={{ px: 2, pb: 2 }}>
        {checks && <ChecksChip text={checks.text} tone={checks.tone} open={showChecks} controls={checksId} onClick={() => setShowChecks(!showChecks)} />}
        <Typography variant="subtitle1" component="h1" sx={{ fontWeight: 600, lineHeight: 1.3, overflowWrap: 'anywhere' }}>
          {collection.title || collection.id || 'Untitled collection'}
        </Typography>
        {collection.title && collection.id !== undefined && (
          <Box sx={{ fontFamily: 'monospace', fontSize: '0.72rem', color: 'text.secondary', mb: 0.75, overflowWrap: 'anywhere' }}>
            {collection.id}
          </Box>
        )}
        <CollectionDescription collection={collection} />

        {summary && (
          <>
            <Link
              component="button"
              type="button"
              variant="body2"
              aria-expanded={showAbout}
              onClick={() => setShowAbout(!showAbout)}
              sx={{ display: 'flex', alignItems: 'center', textAlign: 'left', mb: 0.5 }}
            >
              About: {summary}
              {showAbout ? <ExpandLess fontSize="small" /> : <ExpandMore fontSize="small" />}
            </Link>
            <Collapse in={showAbout} timeout="auto" unmountOnExit>
              <Box sx={{ pt: 0.5, pb: 1 }}>
                <CollectionAbout about={about} />
              </Box>
            </Collapse>
          </>
        )}

        {/* Under the chip that opens them, above the form they'd otherwise be under */}
        {checks && (
          <Collapse in={showChecks} timeout="auto" unmountOnExit>
            <Box sx={{ pt: 1 }}>
              <CollectionChecks id={checksId} collection={collection} validationResult={validationResult} />
            </Box>
          </Collapse>
        )}

        <Box sx={{ mt: 2 }}>
          {/* A collection served some other way, with neither EDR's queries, items nor a map, has no queries to choose from */}
          {Object.keys(queried.data_queries ?? {}).length > 0 && (
            <CollectionQueryBuilder collection={queried} queryState={queryState} />
          )}

          {/* Layers on the map, not a request: the map query is the request */}
          {hasMapsSupport(collection) && (
            <MapsPanel collection={collection} queryState={queryState} />
          )}

          {hasLocationQuery(collection) && <CollectionLocations />}
        </Box>
      </Box>
    </Box>
  );
}

// The request pane: what's open, starting afresh for each open
export default function CollectionPane() {
  const { selectedCollection } = useCollection();
  const { openSerial } = useOpenCollection();
  const { showPane } = usePanes();

  // At its top, wherever the last one was left. Only for an open: going to the list and back keeps the place.
  useLayoutEffect(() => {
    document.getElementById('request-pane')?.scrollTo({ top: 0 });
  }, [openSerial]);

  if (!selectedCollection) {
    return (
      <Box sx={{ p: 2 }}>
        <Typography variant="body2" sx={{ mb: 0.5 }}>No collection is open.</Typography>
        <Link component="button" type="button" variant="body2" onClick={() => showPane('api')}>
          Choose one from the API's list
        </Link>
      </Box>
    );
  }
  return (
    <>
      <CollectionNav collection={selectedCollection} />
      <OpenCollection key={openSerial} collection={selectedCollection} />
    </>
  );
}
