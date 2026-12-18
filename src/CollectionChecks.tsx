import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import CollectionValidationErrors from './CollectionValidationErrors';
import { EdrVersionNote } from './RuleLinks';
import { useApi } from './contexts/ApiContext';
import { useCitedEdr } from './hooks/useCitedEdr';
import { fieldChecksOf, NOT_CHECKED, titlesOf } from './collectionFieldChecks';
import { Collection, ValidationResult } from './DataRetrievalAPI';

// A collection, checked against what the standard it's served under asks of it, field by field (collectionFieldChecks)
export default function CollectionChecks({ collection, validationResult }: { collection: Collection; validationResult: ValidationResult }) {
  const { conformsTo } = useApi();
  const { version } = useCitedEdr();
  const { standard, checks, extent } = fieldChecksOf(collection, conformsTo, version);
  return (
    <Box sx={{ p: 2 }}>
      <EdrVersionNote rules={[...checks.map(({ check }) => check.rule), extent.bbox?.rule]} />
      {standard === 'other' && (
        <Typography variant="caption" component="p" sx={{ display: 'block', color: 'text.secondary', m: 0, mb: 1 }}>
          {NOT_CHECKED}
        </Typography>
      )}
      {/* Schema validation errors for this collection */}
      {validationResult.collectionErrors && validationResult.collectionErrors[collection.id] && (
        <CollectionValidationErrors
          collectionId={collection.id}
          errors={validationResult.collectionErrors[collection.id]}
          expanded={false}
        />
      )}
      {checks.map(({ check, letter }) => {
        const name = letter ? `${letter}: ${check.name}` : check.name;
        return <Box key={check.name}>{check.render(titlesOf(name, check.rule), letter)}</Box>;
      })}
    </Box>
  );
}
