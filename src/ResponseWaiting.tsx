import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import { TryAgainButton } from './FetchErrorAlert';
import { cancelledMessage, useElapsed, waitingLabel } from './hooks/useElapsed';

interface ResponseWaitingProps {
  // When the request was sent
  sentAt: number | null;
  // Stops the request
  onCancel?: () => void;
}

// The response pane while a request is on its way: how long it has waited, and a way to stop it
export default function ResponseWaiting({ sentAt, onCancel }: ResponseWaitingProps) {
  const waited = useElapsed(sentAt);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: 1.5, height: '100%' }}>
      <CircularProgress />
      <Typography variant="body2" sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
        {waitingLabel(waited)}
      </Typography>
      {onCancel && (
        <Button variant="outlined" size="small" color="inherit" onClick={onCancel} sx={{ borderColor: 'divider' }}>
          Cancel
        </Button>
      )}
    </Box>
  );
}

// The response pane after its request was cancelled: not a failure, and it can be sent again
export function ResponseCancelled({ afterMs, onRetry }: { afterMs: number; onRetry?: () => void }) {
  return (
    <Box sx={{ p: 2 }}>
      <Alert severity="info" action={onRetry && <TryAgainButton onRetry={onRetry} />}>
        {cancelledMessage(afterMs)}
      </Alert>
    </Box>
  );
}
