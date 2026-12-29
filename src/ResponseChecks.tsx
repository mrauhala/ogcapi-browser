import { useMemo, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import { alpha, darken, lighten, type SxProps, type Theme } from '@mui/material/styles';
import CheckIcon from '@mui/icons-material/Check';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import BuildOutlinedIcon from '@mui/icons-material/BuildOutlined';
import { checksCount } from './responseTabs';
import { counted, isAppFault, tallyCauses, tallyText, toneOf, type Tally } from './validation/severity';
import { causesOf, type Cause } from './validation/causes';
import RuleLinks, { EdrVersionNote } from './RuleLinks';
import { CauseList, CountChip, Folded } from './ValidationPopover';
import { useCitedEdr } from './hooks/useCitedEdr';
import type { MapFindings } from './query/mapFindings';
import type { Citation, Place, ValidationError } from './types/api';

const SEVERITY_ICON = {
  error: <ErrorOutlineIcon fontSize="inherit" color="error" aria-label="Error" />,
  warning: <WarningAmberIcon fontSize="inherit" color="warning" aria-label="Issue" />,
  info: <InfoOutlinedIcon fontSize="inherit" color="info" aria-label="Note" />,
  pass: <CheckIcon fontSize="inherit" color="success" aria-label="Passed" />,
};
// The app's own notice, such as a schema it couldn't load: not a finding about the server
const APP_ICON = <BuildOutlinedIcon fontSize="inherit" color="action" aria-label="The app’s" />;
const WORST_FIRST = ['error', 'warning', 'info', 'pass'] as const;
// A finding about the data, and its line in Raw if it's about something there
type DataNote = { message: string; field?: string; line?: number; severity?: ValidationError['severity']; source?: ValidationError['source']; rule?: ValidationError['rule'] };
const worstFirst = (notes: DataNote[]) => WORST_FIRST.flatMap(severity => notes.filter(note => (note.severity ?? 'info') === severity));
// The notes with a section of their own, not the data's: about the collection, or a collection's own document
const OWN_SECTIONS: readonly DataNote['source'][] = ['collection', 'fields', 'listing'];

const Item = ({ icon, children, line, onClick }: { icon: ReactNode; children: ReactNode; line?: number; onClick?: () => void }) => (
  <Box component="li" sx={{ display: 'flex', gap: 1, alignItems: 'baseline', py: 0.25, fontSize: '0.8125rem', lineHeight: '18px' }}>
    <Box component="span" sx={{ flexShrink: 0, fontSize: '0.9rem', alignSelf: 'center', display: 'inline-flex' }}>{icon}</Box>
    <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{children}</Box>
    {line !== undefined && (
      <Link component="button" type="button" onClick={onClick} sx={{ flexShrink: 0, fontFamily: 'monospace', fontSize: '0.75rem' }}>
        line {line}
      </Link>
    )}
  </Box>
);

const Heading = ({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }) => (
  <Typography component="h3" variant="caption" sx={[{ display: 'block', color: 'text.secondary', fontWeight: 500, mb: 0.5 }, ...(Array.isArray(sx) ? sx : [sx])]}>{children}</Typography>
);

// The tab's name, with its causes counted: the errors and issues, or else the notes
export function ChecksTabLabel({ findings }: { findings: readonly ValidationError[] }) {
  const count = checksCount(findings);
  return (
    // One element, since a tab stacks what's in it
    <span>
      Checks
      {count && (
        <Box
          component="span"
          sx={theme => {
            const colour = theme.palette[count.color].main;
            return {
              ml: 0.75,
              px: 0.75,
              borderRadius: 2,
              fontSize: '0.72rem',
              whiteSpace: 'nowrap',
              backgroundColor: alpha(colour, 0.16),
              color: theme.palette.mode === 'dark' ? lighten(colour, 0.4) : darken(colour, 0.4),
            };
          }}
        >
          {count.label}
        </Box>
      )}
    </span>
  );
}

interface ResponseChecksProps {
  // The schema the response was checked against, if one applies, and the rule its findings rest on
  schemaName: string | null;
  schemaRule?: ValidationError['rule'];
  // The domainType its coverages were checked as, if they inherit the collection's
  checkedAs?: string | null;
  // What its format was found to have: what its schemas found, or the load found of the document. Listed by cause
  findings: ValidationError[];
  // Opens Raw with a cause's places marked and stepped through, at the place asked for or else its first. None where
  // the response has no text for them
  onOpenCause?: (cause: Cause, at?: Place) => void;
  // What's worth knowing about the format beyond its schema, such as its media type, each where it is in Raw
  formatNotes?: DataNote[];
  // What's worth knowing about the data itself, each where it is in Raw: what's wrong with it, and what's right
  dataNotes?: DataNote[];
  onGoToNote?: (line: number) => void;
  // The collection the response was checked against, if it was
  collectionId?: string | null;
  // Where the response came from: the loaded API's EDR version is cited only for a response of that API
  url?: string | null;
  // A map's checks, and whether it was a success, whose map they're about, or a refusal
  map?: { findings: MapFindings; success: boolean } | null;
}

// A tally in words, as a collection's line says one: its errors and issues, or no faults found, and its notes
function tallyWords(counts: Tally): string {
  const notes = counts.notes > 0 ? ` · ${counted(counts.notes, 'note')}` : '';
  return counts.problems > 0 ? `${tallyText(counts)}${notes}` : `No faults found${notes}`;
}

const citationKey = (rule: Citation) => JSON.stringify(rule);
const flat = (rule: ValidationError['rule']): readonly Citation[] => (rule === undefined ? [] : Array.isArray(rule) ? rule : [rule as Citation]);

// Its causes as listed: errors, then issues, and the notes apart. Each without the rules its schema's line cites already
function listed(causes: readonly Cause[], schemaRule: ValidationError['rule']) {
  const cited = new Set(flat(schemaRule).map(citationKey));
  const own = (cause: Cause) => (cited.size === 0 || !cause.rules.some(rule => cited.has(citationKey(rule))) ? cause
    : { ...cause, rules: cause.rules.filter(rule => !cited.has(citationKey(rule))) });
  const of = (severity: Cause['severity']) => causes.filter(cause => cause.severity === severity).map(own);
  return { problems: [...of('error'), ...of('warning')], notes: of('info') };
}

// What was checked about this response, and what that found
export default function ResponseChecks({ schemaName, schemaRule, checkedAs, findings, onOpenCause, formatNotes = [], dataNotes = [], onGoToNote, collectionId, url, map }: ResponseChecksProps) {
  const edr = useCitedEdr(url);
  // Its format's findings by cause, as the API's checks list theirs: each fault once, with its places in this response
  const causes = causesOf(findings, 'response');
  const { problems, notes } = useMemo(() => listed(causes, schemaRule), [causes, schemaRule]);
  // A map's, each under its heading: the response against Maps 1.0, what's about the request and counts for nothing, and
  // what the browser could read
  const mapSections = map ? [
    { heading: map.success ? 'The map, against OGC API – Maps 1.0' : 'The answer, against OGC API – Maps 1.0 and the API', notes: worstFirst(map.findings.map) },
    { heading: 'About the request, not the server', notes: worstFirst(map.findings.request) },
    { heading: 'What the browser could read', notes: worstFirst(map.findings.browser) },
  ].filter(section => section.notes.length > 0) : [];
  if (!schemaName && findings.length === 0 && formatNotes.length === 0 && dataNotes.length === 0 && mapSections.length === 0) {
    return (
      <Typography variant="body2" sx={{ color: 'text.secondary', p: 2 }}>
        No schema applies to this response, so there was nothing to check it against.
      </Typography>
    );
  }

  // A fault in the app, such as a schema it couldn't load, is said apart and counts for nothing against the server
  const appNotices = findings.filter(isAppFault);
  const counts = tallyCauses(causes);
  const hasFormat = Boolean(schemaName) || findings.length > 0 || formatNotes.length > 0;
  const openerOf = (cause: Cause) => (onOpenCause ? (at?: Place) => onOpenCause(cause, at) : undefined);
  // A field's note leads with the field, as the JSON spells it
  const noteItem = (note: DataNote) => (
    <Item key={`${note.field ?? ''}\u0000${note.message}`} icon={SEVERITY_ICON[note.severity ?? 'info']} line={note.line} onClick={() => note.line !== undefined && onGoToNote?.(note.line)}>
      {note.field && <Box component="code" sx={{ fontFamily: 'monospace', fontSize: '0.8rem', mr: 0.75 }}>{note.field}</Box>}
      {note.message}
      <RuleLinks rule={note.rule} edr={edr} />
    </Item>
  );
  return (
    <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: 2 }}>
      <EdrVersionNote edr={edr} rules={[schemaRule, ...causes.map(cause => cause.rules), ...formatNotes.map(note => note.rule), ...dataNotes.map(note => note.rule)]} />
      {mapSections.map((section, index) => (
        <Box key={section.heading}>
          <Heading sx={{ mt: index > 0 ? 2 : 0 }}>{section.heading}</Heading>
          <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {section.notes.map(noteItem)}
          </Box>
        </Box>
      ))}
      {hasFormat && <Heading sx={{ mt: mapSections.length ? 2 : 0 }}>The format</Heading>}
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {schemaName && (
          <Item icon={appNotices.length > 0 ? APP_ICON : counts.problems > 0 ? SEVERITY_ICON[toneOf(counts) as 'error' | 'warning'] : counts.notes > 0 ? SEVERITY_ICON.info : SEVERITY_ICON.pass}>
            {schemaName} schema: {appNotices.length > 0 ? 'not checked' : tallyWords(counts)}
            <RuleLinks rule={schemaRule} edr={edr} />
            {checkedAs && (
              <Box component="span" sx={{ display: 'block', color: 'text.secondary', fontSize: '0.75rem' }}>
                Each coverage checked as a {checkedAs}, the collection's domainType, which it inherits
              </Box>
            )}
          </Item>
        )}
        {appNotices.map(notice => (
          <Item key={notice.message} icon={APP_ICON}>
            {notice.message}
            <Box component="span" sx={{ display: 'block', color: 'text.secondary', fontSize: '0.75rem' }}>
              A fault in the app, not in the response: not counted against the server
            </Box>
          </Item>
        ))}
        {worstFirst(formatNotes).map(noteItem)}
      </Box>
      {/* One row per cause, as the API's checks list them, its places in this response; its notes folded. The box's
          bottom is its last row's */}
      {(problems.length > 0 || notes.length > 0) && (
        <Box role="region" aria-label="Causes in this response" sx={{ mt: 1, border: 1, borderBottom: 0, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
          {problems.length > 0 && <CauseList causes={problems} openerOf={openerOf} edr={edr} />}
          {notes.length > 0 && (
            <Folded heading={<CountChip count={notes.length} word="note" colour="info" />}>
              <CauseList causes={notes} openerOf={openerOf} edr={edr} />
            </Folded>
          )}
        </Box>
      )}
      {[
        // A collection's own document: its fields, and against its entry in the list of collections
        { heading: "The collection's fields", notes: worstFirst(dataNotes.filter(note => note.source === 'fields')) },
        { heading: 'Against its entry in the list of collections', notes: worstFirst(dataNotes.filter(note => note.source === 'listing')) },
        { heading: 'The data', notes: worstFirst(dataNotes.filter(note => !note.source || !OWN_SECTIONS.includes(note.source))) },
        { heading: `Against the collection${collectionId ? `: ${collectionId}` : ''}`, notes: worstFirst(dataNotes.filter(note => note.source === 'collection')) },
      ].filter(section => section.notes.length > 0).map((section, index) => (
        <Box key={section.heading}>
          <Heading sx={{ mt: index > 0 || hasFormat || mapSections.length ? 2 : 0 }}>{section.heading}</Heading>
          <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {section.notes.map(noteItem)}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
