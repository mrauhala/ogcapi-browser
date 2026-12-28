import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { SxProps, Theme } from '@mui/material/styles';
import { useApi } from './contexts/ApiContext';
import { useCitedEdr } from './hooks/useCitedEdr';
import { citedRules, citesEdr, declaredRules, edrVersionNote, type CitedEdr } from './standards';
import type { Rule, ValidationError } from './types/api';

type Cited = ValidationError['rule'];

// The rules shown for a finding: EDR's in the version the API declares. For what was found against the API, only those
// of the standards it declares, or else those it was held to, assumed. A hint cites where its rule is written, as EDR's
// items query is in Features 1, and a response from another API, whose conformance isn't known, every rule
function useShownRules(edr: CitedEdr | undefined, declared: boolean) {
  const loaded = useCitedEdr();
  const { conformsTo } = useApi();
  const cited = edr ?? loaded;
  return { cited, shown: (rule: Cited) => declaredRules(citedRules(rule, cited.version), declared && !cited.elsewhere ? conformsTo : null) };
}

function RuleLink({ rule }: { rule: Rule }) {
  return (
    <>
      {' '}
      {/* Inside a finding that opens where it is, the link opens only the standard */}
      {/* Whole on a line where it fits, else broken where it must: Records' and Maps' ids are longer than a phone is
          wide */}
      <Link href={rule.url} target="_blank" rel="noopener noreferrer" underline="hover" onClick={event => event.stopPropagation()}
        sx={{ ml: 0.75, fontSize: '0.75rem', color: 'text.secondary', display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere' }}>
        {rule.label}
      </Link>
    </>
  );
}

// The rules a finding rests on, each a link to the statement itself: EDR's in the version the API declares, and two
// where standards differ. A response's checks give the version they're cited against, which depends on its URL. Declared:
// only those of the standards the API declares, as for a cause
export default function RuleLinks({ rule, edr, declared = false }: { rule: Cited; edr?: CitedEdr; declared?: boolean }) {
  const { rules, assumed } = useShownRules(edr, declared).shown(rule);
  return (
    <>
      {rules.map(cited => <RuleLink key={cited.url} rule={cited} />)}
      {assumed.map(cited => <RuleLink key={cited.url} rule={cited} />)}
      {assumed.length > 0 && <Box component="span" sx={{ fontSize: '0.75rem', color: 'text.secondary' }}> (not declared: assumed)</Box>}
    </>
  );
}

// Said once, above findings that cite EDR, when the version they're cited against isn't one the API declares
export function EdrVersionNote({ rules, edr, declared = false, sx }: { rules: readonly Cited[]; edr?: CitedEdr; declared?: boolean; sx?: SxProps<Theme> }) {
  const { cited, shown } = useShownRules(edr, declared);
  const note = edrVersionNote(cited);
  if (!note || !rules.some(rule => {
    const { rules: declared, assumed } = shown(rule);
    return citesEdr(declared) || citesEdr(assumed);
  })) return null;
  return (
    <Typography variant="caption" component="p" sx={[{ display: 'block', color: 'text.secondary', m: 0, mb: 1 }, ...(Array.isArray(sx) ? sx : [sx])]}>
      {note}
    </Typography>
  );
}
