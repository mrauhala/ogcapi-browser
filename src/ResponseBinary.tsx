import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import DownloadIcon from '@mui/icons-material/Download';
import { HeaderList } from './ResponseHeaders';
import type { ResponseDetails } from './api/sendRequest';
import type { BinaryResponse } from './query/binaryResponse';
import { formatBytes } from './utils/formatResponse';

interface Props {
  binary: BinaryResponse;
  response: Pick<ResponseDetails, 'contentType' | 'sizeBytes' | 'headers'>;
}

// A file in Data, with the name the browser will suggest when saving it
export default function ResponseBinary({ binary, response }: Props) {
  const { contentType, sizeBytes, headers } = response;
  const details = [
    { name: 'Content-Type', value: contentType || 'None' },
    { name: 'Size', value: sizeBytes < 1000 ? `${sizeBytes} B` : `${formatBytes(sizeBytes)} (${sizeBytes} B)` },
    { name: 'Filename', value: binary.filename },
  ];
  if (binary.format) details.unshift({ name: 'Format', value: binary.format });

  return (
    <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: 2, containerType: 'inline-size' }}>
      <Typography component="h2" variant="subtitle2" sx={{ mb: 1 }}>Binary response</Typography>
      <Button
        component="a"
        href={binary.url}
        download={binary.filename}
        variant="contained"
        size="small"
        startIcon={<DownloadIcon />}
        sx={{ textTransform: 'none', mb: 2 }}
      >
        Download
      </Button>
      <HeaderList headers={details} />
      {headers.length > 0 && (
        <>
          <Typography component="h3" variant="caption" sx={{ color: 'text.secondary', fontWeight: 500, mt: 2, mb: 0.5 }}>Headers</Typography>
          <HeaderList headers={headers} />
        </>
      )}
    </Box>
  );
}
