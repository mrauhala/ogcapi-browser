import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import RefreshIcon from '@mui/icons-material/Refresh';

interface FetchErrorAlertProps {
  message: string;
  // Only when the same request may well succeed later (rate limits, server errors, network failures)
  onRetry?: () => void;
}

// Sends the request again, from an alert in the response pane
export function TryAgainButton({ onRetry }: { onRetry: () => void }) {
  const modifier = navigator.platform?.includes('Mac') ? '⌘' : 'Ctrl';
  return (
    <Tooltip title={`Send the request again (${modifier}+Enter)`}>
      <Button color="inherit" size="small" startIcon={<RefreshIcon />} onClick={onRetry}>
        Try again
      </Button>
    </Tooltip>
  );
}

// The response pane's error, with a way to send the request again
export default function FetchErrorAlert({ message, onRetry }: FetchErrorAlertProps) {
  return (
    <Box sx={{ p: 2 }}>
      <Alert severity="error" action={onRetry && <TryAgainButton onRetry={onRetry} />}>
        <Typography variant="subtitle2">Error fetching data:</Typography>
        <Typography variant="body2">{message}</Typography>
      </Alert>
    </Box>
  );
}
