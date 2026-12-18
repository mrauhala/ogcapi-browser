import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';

const SX = { fontSize: '0.7rem', height: '22px' };

// A conformance class: a link to its page, in a new tab, when its URI is http(s); plain text when it is not
// (a urn, say), as there is no page to open
const ConformanceClassChip = ({ url, label }: { url: string; label: string }) => {
  const isLink = /^https?:\/\//i.test(url.trim());
  return (
    // describeChild: the URI describes the class, its readable name names it, for a screen reader too
    <Tooltip title={url} arrow describeChild>
      {isLink ? (
        <Chip
          component="a"
          href={url.trim()}
          target="_blank"
          rel="noopener noreferrer"
          clickable
          label={<>{label}<OpenInNewIcon sx={{ fontSize: 12, ml: 0.5, verticalAlign: '-1px' }} /></>}
          size="small"
          color="success"
          variant="outlined"
          sx={{ ...SX, '&:hover': { backgroundColor: 'rgba(76, 175, 80, 0.2)' } }}
        />
      ) : (
        <Chip label={label} size="small" color="success" variant="outlined" sx={SX} />
      )}
    </Tooltip>
  );
};

export default ConformanceClassChip;
