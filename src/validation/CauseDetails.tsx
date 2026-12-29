import { useMemo, useState, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import type { Place } from '../types/api';
import type { Cause } from './causes';
import { andList, causeExpected, causeFound, placeKey, placePointer, placesPage, PLACES_PAGE, valuesAt, valueWords } from './causeText';
import PointerText from './PointerText';
import { counted } from './severity';

const MONOSPACE = { fontFamily: 'monospace', fontSize: '0.72rem' } as const;

// As many collections and places as an open cause shows at first: fewer on a phone, where each takes a line
const FIRST = { collections: 8, places: 5 };
const FIRST_ON_PHONE = { collections: 3, places: 3 };
// A value found, beside its place, cut shorter than where it's said whole
const SHORTEST_VALUE = 24;

// How an open cause is shown at first: tests start it further on, as pressing its buttons would leave it
export interface DetailsView {
  all?: boolean;
  collection?: string | null;
  page?: number;
  everyCollection?: boolean;
}

function Item({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <Box component="dt" sx={{ m: 0, mt: { xs: 0.5, sm: 0 }, color: 'text.secondary', fontSize: '0.75rem' }}>{term}</Box>
      <Box component="dd" sx={{ m: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{children}</Box>
    </>
  );
}

// A collection the cause has places in, and how many: pressed, it lists only that collection's places
function CollectionChip({ id, count, pressed, onClick }: { id: string; count: number; pressed: boolean; onClick: () => void }) {
  return (
    <ButtonBase
      aria-pressed={pressed}
      onClick={onClick}
      sx={{
        ...MONOSPACE, display: 'inline-block', maxWidth: '100%', textAlign: 'left', overflowWrap: 'anywhere', lineHeight: '19px', px: 0.875,
        border: 1, borderRadius: '12px', borderColor: pressed ? 'text.secondary' : 'divider', bgcolor: pressed ? 'action.selected' : 'transparent',
        '&:hover': { bgcolor: 'action.hover' },
        '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' },
      }}
    >
      {id}<Box component="span" sx={{ color: 'text.secondary', ml: 0.5 }}>{count.toLocaleString('en')}</Box>
    </ButtonBase>
  );
}

// An open cause: what was found and what was expected, the schemas that found it, its collections and its places, each of
// which opens in Raw, and all of them on request, a page at a time. Shown for one collection (here), that one comes first
// among the collections, and its places are listed until all are asked for
export default function CauseDetails({ cause, id, onOpen, initial = {}, here }: {
  cause: Cause;
  id?: string;
  // Opens the cause's document in Raw at a place, or at its first; none where the document can't be opened
  onOpen?: (at?: Place) => void;
  initial?: DetailsView;
  here?: string;
}) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'), { noSsr: true });
  const first = phone ? FIRST_ON_PHONE : FIRST;
  const [all, setAll] = useState(initial.all ?? false);
  const [collection, setCollection] = useState<string | null>(initial.collection ?? null);
  const [page, setPage] = useState(initial.page ?? 0);
  const [everyCollection, setEveryCollection] = useState(initial.everyCollection ?? false);
  const found = useMemo(() => causeFound(cause), [cause]);
  const expected = useMemo(() => causeExpected(cause), [cause]);
  const values = useMemo(() => valuesAt(cause), [cause]);

  const collections = here === undefined ? [...cause.collections] : [...cause.collections].sort(([a], [b]) => Number(b === here) - Number(a === here));
  const chips = everyCollection ? collections : collections.slice(0, first.collections);
  const listed = all ? placesPage(cause.places, collection, page) : null;
  const ofHere = useMemo(() => (here === undefined ? null : cause.places.filter(place => place.collectionId === here)), [cause, here]);
  const places = listed ? listed.places : (ofHere ?? cause.places).slice(0, first.places);
  const inCollections = collections.length > 0;
  const choose = (chosen: string) => {
    setCollection(collection === chosen ? null : chosen);
    setAll(true);
    setPage(0);
  };
  // The findings that only said an alternative failed too aren't findings of the cause's own
  const own = cause.findings.length - cause.folded;

  return (
    <Box id={id} sx={{ pl: { xs: 3.5, sm: 4.25 }, pr: 2, pt: 0.25, pb: 1.5, display: 'flex', flexDirection: 'column', gap: 1, fontSize: '0.8rem' }}>
      <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: '92px minmax(0, 1fr)' }, columnGap: 1.25, rowGap: { xs: 0.25, sm: 0.75 }, alignItems: 'baseline' }}>
        {found && <Item term="Found">{found}</Item>}
        {expected && <Item term="Expected">{expected}</Item>}
        {cause.schemas.length > 1 && (
          <Item term="Found by">
            {andList(cause.schemas)} · {counted(own, 'finding')} at {counted(cause.placeCount, 'place')}
          </Item>
        )}
        {cause.folded > 0 && (
          <Item term="Folded in">{counted(cause.folded, 'finding')} that only said another form the schema allows failed too</Item>
        )}
        {inCollections && (
          <Item term="Collections">
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
              {chips.map(([each, count]) => <CollectionChip key={each} id={each} count={count} pressed={collection === each} onClick={() => choose(each)} />)}
              {chips.length < collections.length && (
                <Button size="small" onClick={() => setEveryCollection(true)} sx={{ minWidth: 0, py: 0, px: 0.75, fontSize: '0.75rem' }}>
                  +{(collections.length - chips.length).toLocaleString('en')} more
                </Button>
              )}
            </Box>
          </Item>
        )}
      </Box>
      {/* The places take the body's whole width: a pointer is long, and so are some collections' names */}
      {places.length > 0 && (
        <Box component="section" aria-label="Places" sx={{ minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 0.75, rowGap: 0.25, mb: 0.5, color: 'text.secondary', fontSize: '0.75rem', minHeight: 24 }}>
            <span>Places</span>
            {!listed && ofHere && (
              <span>{places.length < ofHere.length ? `${places.length.toLocaleString('en')} of ${ofHere.length.toLocaleString('en')} in ${here}` : `in ${here}`}</span>
            )}
            {listed && (
              <>
                <span>
                  {(listed.from + 1).toLocaleString('en')}–{(listed.from + listed.places.length).toLocaleString('en')} of {listed.total.toLocaleString('en')}
                  {collection !== null && ` in ${collection}`}
                </span>
                {listed.pages > 1 && (
                  <>
                    <IconButton size="small" aria-label={`Previous ${PLACES_PAGE} places`} disabled={listed.page === 0} onClick={() => setPage(listed.page - 1)} sx={{ p: 0.25 }}>
                      <ChevronLeftIcon fontSize="small" />
                    </IconButton>
                    <IconButton size="small" aria-label={`Next ${PLACES_PAGE} places`} disabled={listed.page >= listed.pages - 1} onClick={() => setPage(listed.page + 1)} sx={{ p: 0.25 }}>
                      <ChevronRightIcon fontSize="small" />
                    </IconButton>
                  </>
                )}
                {collection !== null && (
                  <Button size="small" onClick={() => choose(collection)} sx={{ minWidth: 0, py: 0, px: 0.75, fontSize: '0.75rem' }}>All collections</Button>
                )}
              </>
            )}
          </Box>
          {listed && cause.placeCount > cause.places.length && (
            <Box sx={{ color: 'text.secondary', fontSize: '0.75rem', mb: 0.5 }}>
              The first {cause.places.length.toLocaleString('en')} of {counted(cause.placeCount, 'place')} are listed
            </Box>
          )}
          <Box sx={{
            ...MONOSPACE, display: 'grid', columnGap: 1.25, rowGap: 0.25, alignItems: 'baseline',
            gridTemplateColumns: inCollections ? { xs: 'minmax(0, 1fr) auto', sm: 'fit-content(50%) minmax(0, 1fr) auto' } : 'minmax(0, 1fr) auto',
          }}>
            {places.map((place, index) => {
              const value = values.get(placeKey(place));
              const pointer = placePointer(cause, place);
              const said = value === undefined ? '' : valueWords(value);
              return (
                <Box key={`${placeKey(place)}\u0000${index}`} sx={{ display: 'contents' }}>
                  {inCollections && (
                    <Box component="span" sx={{ color: 'text.secondary', overflowWrap: 'anywhere', gridColumn: { xs: '1 / -1', sm: 'auto' }, mt: { xs: index > 0 ? 0.5 : 0, sm: 0 } }}>
                      {place.collectionId ?? ''}
                    </Box>
                  )}
                  <ButtonBase
                    disabled={!onOpen}
                    onClick={() => onOpen?.(place)}
                    title="Open in Raw at this place"
                    sx={{
                      font: 'inherit', display: 'block', textAlign: 'left', overflowWrap: 'anywhere', minWidth: 0,
                      color: onOpen ? 'primary.main' : 'text.primary',
                      '&:hover': { textDecoration: 'underline' },
                      '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' },
                    }}
                  >
                    {pointer ? <PointerText path={pointer} /> : <Box component="span" sx={{ fontFamily: 'inherit', fontStyle: 'italic' }}>{cause.document === 'collectionEntry' ? 'its entry' : 'the document'}</Box>}
                  </ButtonBase>
                  <Box component="span" sx={{ color: 'text.secondary', textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {said.length > SHORTEST_VALUE ? `${said.slice(0, SHORTEST_VALUE - 1)}…` : said}
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Box>
      )}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        {!all && cause.placeCount > places.length && (
          <Button size="small" variant="outlined" onClick={() => setAll(true)}>
            Show all {counted(cause.placeCount, 'place')}
          </Button>
        )}
        <Button size="small" variant="outlined" disabled={!onOpen} onClick={() => onOpen?.()}>Open in Raw</Button>
      </Box>
    </Box>
  );
}
