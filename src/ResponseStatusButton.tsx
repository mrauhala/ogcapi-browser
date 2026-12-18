import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Tooltip from '@mui/material/Tooltip';
import type { ResponseDetails } from './api/sendRequest';
import { useElapsed, waitingLabel } from './hooks/useElapsed';
import { formatBytes, formatDuration } from './utils/formatResponse';

interface ResponseStatusButtonProps {
  response: ResponseDetails | null;
  isLoading: boolean;
  hasError: boolean;
  // When the request on its way was sent, for how long it has waited
  sentAt?: number | null;
  // Stops the request on its way
  onCancel?: () => void;
  // The last request was cancelled before its answer came
  cancelled?: boolean;
  onClick: () => void;
}

// In the request line while the response pane is closed: how the last request went, and the way back to its response.
// A request on its way counts its seconds, with Cancel beside it
export default function ResponseStatusButton({ response, isLoading, hasError, sentAt = null, onCancel, cancelled = false, onClick }: ResponseStatusButtonProps) {
  const waited = useElapsed(sentAt);
  if (!isLoading && !response && !hasError && !cancelled) return null;

  const label = isLoading ? waitingLabel(waited)
    : cancelled ? 'Cancelled'
      : response ? `${response.status} · ${formatDuration(response.timeMs)} · ${formatBytes(response.sizeBytes)}`
        : 'No response';

  return (
    <>
      <Tooltip title="Show the response (R)">
        <Button
          size="small"
          color={hasError ? 'error' : isLoading || cancelled ? 'inherit' : 'success'}
          startIcon={isLoading ? <CircularProgress size={14} color="inherit" /> : undefined}
          onClick={onClick}
          sx={{ flexShrink: 0, whiteSpace: 'nowrap', textTransform: 'none', fontVariantNumeric: 'tabular-nums' }}
        >
          {label}
        </Button>
      </Tooltip>
      {isLoading && onCancel && (
        <Tooltip title="Stop the request">
          <Button size="small" variant="outlined" color="inherit" onClick={onCancel} sx={{ flexShrink: 0, whiteSpace: 'nowrap', textTransform: 'none', borderColor: 'divider' }}>
            Cancel
          </Button>
        </Tooltip>
      )}
    </>
  );
}
