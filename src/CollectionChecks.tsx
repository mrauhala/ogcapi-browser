import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import RuleLinks, { EdrVersionNote } from './RuleLinks';
import { CauseRow, CountChip, Folded } from './ValidationPopover';
import { fieldsFound, NOT_CHECKED, reportedBy, type FieldFound } from './collectionFieldChecks';
import { useApi } from './contexts/ApiContext';
import { useOpenApi } from './contexts/OpenApiContext';
import { openerHere, useCauseOpener } from './hooks/useCauseOpener';
import { useCitedEdr } from './hooks/useCitedEdr';
import type { Collection, ValidationError, ValidationResult } from './types/api';
import { causesOf, type Cause } from './validation/causes';
import { counted, entryChecks, tallyCauses } from './validation/severity';

const MONOSPACE = { fontFamily: 'monospace', fontSize: '0.72rem' } as const;

const FIELD_ICON: Record<FieldFound['severity'], ReactNode> = {
  error: <ErrorOutlineIcon fontSize="inherit" color="error" aria-label="Error" />,
  warning: <WarningAmberIcon fontSize="inherit" color="warning" aria-label="Issue" />,
  info: <InfoOutlinedIcon fontSize="inherit" color="info" aria-label="Note" />,
  pass: <CheckCircleIcon fontSize="inherit" color="success" aria-label="Passed" />,
};

// A cause of the entry, as the API has it, with every place it has in every collection, and as the entry has it, with
// only its places there
interface EntryCause {
  whole: Cause;
  here: Cause;
}

const bySeverity = <T,>(causes: readonly T[], severityOf: (cause: T) => Cause['severity'], ...severities: Cause['severity'][]) =>
  severities.flatMap(severity => causes.filter(cause => severityOf(cause) === severity));

// The errors and issues of a list of causes as chips, and its notes; or that it has none
function CountChips({ causes }: { causes: readonly Cause[] }) {
  const counts = tallyCauses(causes);
  const issues = counts.problems - counts.errors;
  return (
    <Box component="span" sx={{ display: 'inline-flex', flexWrap: 'wrap', gap: 0.5 }}>
      {counts.errors > 0 && <CountChip count={counts.errors} word="error" colour="error" />}
      {issues > 0 && <CountChip count={issues} word="issue" colour="warning" />}
      {counts.notes > 0 && <CountChip count={counts.notes} word="note" colour="info" />}
    </Box>
  );
}

// What the field checks found, in a few words: so many errors, issues and notes, and how many passed
function fieldsTally(found: readonly FieldFound[]): string {
  const of = (severity: FieldFound['severity']) => found.filter(each => each.severity === severity).length;
  const errors = of('error');
  const issues = of('warning');
  const notes = of('info');
  const passed = of('pass');
  return [
    ...(errors > 0 ? [counted(errors, 'error')] : []),
    ...(issues > 0 ? [counted(issues, 'issue')] : []),
    ...(notes > 0 ? [counted(notes, 'note')] : []),
    ...(passed > 0 ? [`${passed.toLocaleString('en')} passed`] : []),
  ].join(' · ');
}

// A field as the entry's causes count it: rated as the schema finding that reports its fault where one does, which the
// load counts in its place, or else as its own
const WORST: readonly FieldFound['severity'][] = ['error', 'warning', 'info'];
function asCounted(line: FieldFound, found: readonly ValidationError[]): FieldFound {
  const reported = reportedBy(line, found);
  if (reported.length === 0) return line;
  const severity = WORST.find(each => reported.some(finding => (finding.severity ?? 'error') === each)) ?? line.severity;
  return { ...line, severity };
}

// The collection's fields, one line each, named as the JSON spells them: a tick for each given as its standard asks, and
// an icon where one isn't, its cause above saying what's wrong. A collection under none of the standards checked has its fields shown, which only
// its lines say
function FieldList({ found, shown }: { found: readonly FieldFound[]; shown: boolean }) {
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, px: 1.5, py: 0.5 }}>
      {found.map(line => (
        <Box component="li" key={`${line.check}\u0000${line.title}`} data-severity={line.severity} sx={{
          display: 'grid', gridTemplateColumns: '18px minmax(0, 1fr)', columnGap: 0.75, alignItems: 'baseline', py: 0.25,
        }}>
          <Box component="span" sx={{ fontSize: '1rem', display: 'inline-flex', alignSelf: 'start', pt: '1px' }}>{FIELD_ICON[line.severity]}</Box>
          <Typography variant="body2" component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Box component="code" sx={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>{line.title}</Box>
            {shown && line.severity !== 'pass' && (
              <Box component="span" sx={{ display: 'block', color: 'text.secondary', fontSize: '0.75rem' }}>
                {line.says}
                {line.rule && <RuleLinks rule={line.rule} />}
              </Box>
            )}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

// The checks of a collection's entry in /collections, as its Request pane shows them: the causes with a place in the
// entry, each with its places here out of all, counted as its row counts them; the causes of its queries in the API
// definition, said apart and not counted; its notes, folded; and its fields, one line each. Its own document,
// /collections/{id}, is another request, which is checked only when it's sent
export default function CollectionChecks({ collection, validationResult, id }: {
  collection: Collection;
  validationResult: ValidationResult;
  id?: string;
}) {
  const { conformsTo } = useApi();
  const { version } = useCitedEdr();
  const openApi = useOpenApi();
  const openerOf = useCauseOpener();
  const collectionId = String(collection.id);

  const checks = entryChecks(validationResult, collection.id);
  // Its causes as the API has them, found by their keys, so that each says its places here out of all of them
  const whole = new Map(causesOf(validationResult.errors).map(cause => [cause.key, cause]));
  const entry: EntryCause[] = causesOf(Array.isArray(checks) ? checks : null).map(here => ({ whole: whole.get(here.key) ?? here, here }));
  const problems = bySeverity(entry, each => each.here.severity, 'error', 'warning');
  const notes = bySeverity(entry, each => each.here.severity, 'info');
  const apps = bySeverity(entry, each => each.here.severity, 'app');
  // The API definition's causes about its queries: those with a place in this collection
  const queries = bySeverity([...whole.values()].filter(cause => cause.document === 'openApi' && cause.collections.has(collectionId)), cause => cause.severity, 'error', 'warning', 'info');
  const queriesChecking = queries.length === 0 && (openApi.status === 'loading' || (openApi.status === 'ready' && !validationResult.openApiValidation));
  const notChecked = checks === 'not checked'
    ? validationResult.collectionsValidation?.errors?.find(finding => finding.check === 'app.not-checked')?.message ?? 'The list of collections couldn’t be checked.'
    : null;
  const fields = fieldsFound(collection, conformsTo, version);
  const fieldLines = fields.found.map(line => asCounted(line, Array.isArray(checks) ? checks : []));

  const counts = tallyCauses(entry.map(each => each.here));

  return (
    <Box id={id} role="region" aria-label="Checks of its entry in /collections" sx={{ border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', flexWrap: 'wrap', gap: 1, px: 1.5, py: 1, borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ flex: '1 1 12rem', minWidth: 0 }}>
          <Typography variant="subtitle2" component="h2" sx={{ fontWeight: 500 }}>Checks of its entry in /collections</Typography>
          <Typography variant="caption" component="p" sx={{ color: 'text.secondary', m: 0, overflowWrap: 'anywhere' }}>
            Its own document, <Box component="span" sx={MONOSPACE}>/collections/{encodeURIComponent(collectionId)}</Box>, is a separate request, not checked until it’s sent.
          </Typography>
        </Box>
        <Box sx={{ display: 'inline-flex', flexWrap: 'wrap', gap: 0.5, pt: 0.25 }}>
          {checks === null ? null
            : checks === 'not checked' ? <Typography variant="caption" sx={{ color: 'text.secondary' }}>not checked</Typography>
            : counts.problems > 0 ? (
              <>
                {counts.errors > 0 && <CountChip count={counts.errors} word="error" colour="error" />}
                {counts.problems > counts.errors && <CountChip count={counts.problems - counts.errors} word="issue" colour="warning" />}
              </>
            ) : <Typography variant="caption" sx={{ color: 'success.main' }}>No faults found</Typography>}
        </Box>
      </Box>
      {notChecked && (
        <Typography variant="caption" component="p" sx={{ color: 'text.secondary', m: 0, px: 1.5, py: 1, borderBottom: 1, borderColor: 'divider' }}>{notChecked}</Typography>
      )}
      <EdrVersionNote rules={[...entry.map(each => each.whole.rules), ...queries.map(cause => cause.rules), ...fields.found.map(line => line.rule)]} declared sx={{ px: 1.5, pt: 1, mb: 0 }} />
      {(problems.length > 0 || apps.length > 0) && (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {[...problems, ...apps].map(each => <CauseRow key={each.here.key} cause={each.whole} here={collectionId} onOpen={openerHere(openerOf, each.whole, each.here, collectionId)} />)}
        </Box>
      )}
      {queries.length > 0 && (
        <Folded heading={<><Typography variant="body2" component="span">Its queries in the API definition</Typography><CountChips causes={queries} /></>}>
          <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {queries.map(cause => <CauseRow key={cause.key} cause={cause} here={collectionId} onOpen={openerOf(cause)} />)}
          </Box>
        </Folded>
      )}
      {queriesChecking && (
        <Typography variant="body2" sx={{ px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider', color: 'text.secondary' }}>
          Its queries in the API definition: checking…
        </Typography>
      )}
      {notes.length > 0 && (
        <Folded heading={<CountChip count={notes.length} word="note" colour="info" />}>
          <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {notes.map(each => <CauseRow key={each.here.key} cause={each.whole} here={collectionId} onOpen={openerHere(openerOf, each.whole, each.here, collectionId)} />)}
          </Box>
        </Folded>
      )}
      <Folded heading={(
        <>
          <Typography variant="body2" component="span">The collection’s fields</Typography>
          <Typography variant="caption" component="span" sx={{ color: 'text.secondary' }}>{fieldsTally(fieldLines)}</Typography>
        </>
      )}>
        {fields.standard === 'other' && (
          <Typography variant="caption" component="p" sx={{ color: 'text.secondary', m: 0, px: 1.5, pt: 1 }}>{NOT_CHECKED}</Typography>
        )}
        <FieldList found={fieldLines} shown={fields.standard === 'other'} />
      </Folded>
    </Box>
  );
}
