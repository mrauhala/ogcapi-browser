import React, { useState } from 'react';
import Box from '@mui/material/Box';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import Typography from '@mui/material/Typography';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Chip from '@mui/material/Chip';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ExpandLess from '@mui/icons-material/ExpandLess';
import { Temporal, formatTemporalInterval, getOverallTemporalExtent } from './DataRetrievalAPI';
import { readTemporalExtent } from './utils/extents/temporal';

interface TemporalExtentProps {
  temporal: Temporal | null | undefined;
  collectionId?: string;
  // Its title as a part of the collection's extent, numbered under the extent's letter
  subsection?: string;
}

const TemporalExtent: React.FC<TemporalExtentProps> = ({ temporal, collectionId, subsection }) => {
  const [showDetails, setShowDetails] = useState(false);

  const getAlertTitle = () => {
    return subsection ?? "TEMPORAL EXTENT";
  };

  // None given is a note, as it's optional and the data may have none; one that can't be read an error; an empty one an issue
  const { fault, extent } = readTemporalExtent(temporal);
  if (fault) {
    return (
      <Alert severity={fault.severity}>
        <AlertTitle>{getAlertTitle()}</AlertTitle>
        {fault.says}
      </Alert>
    );
  }

  const { intervals, values, trs } = extent;
  const hasIntervals = intervals.length > 0;
  const hasValues = values.length > 0;

  // Get overall temporal coverage
  const overallExtent = hasIntervals ? getOverallTemporalExtent(intervals) : null;

  return (
    <Box sx={{ mt: 1 }}>
      <Alert severity="success">
        <AlertTitle>{getAlertTitle()}</AlertTitle>
        
        {/* Overall coverage summary */}
        {overallExtent && (
          <Box sx={{ mb: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 'medium' }}>
              Overall Coverage: {formatTemporalInterval(overallExtent[0], overallExtent[1])}
            </Typography>
          </Box>
        )}

        {/* Temporal Reference System */}
        {trs && !trs.includes('Gregorian') && (
          <Box sx={{ mb: 1 }}>
            <Chip 
              label={`TRS: ${trs}`} 
              size="small" 
              variant="outlined" 
              color="info"
            />
          </Box>
        )}

        {/* Summary counts */}
        <Box sx={{ display: 'flex', gap: 1, mb: 1, flexWrap: 'wrap' }}>
          {hasIntervals && (
            <Chip 
              label={`${intervals.length} time interval${intervals.length !== 1 ? 's' : ''}`}
              size="small"
              color="primary"
              variant="outlined"
            />
          )}
          {hasValues && (
            <Chip 
              label={`${values.length} time value${values.length !== 1 ? 's' : ''}`}
              size="small"
              color="secondary"
              variant="outlined"
            />
          )}
        </Box>

        {/* Toggle details button */}
        <Button
          variant="outlined"
          size="small"
          onClick={() => setShowDetails(!showDetails)}
          startIcon={showDetails ? <ExpandLess /> : <ExpandMore />}
        >
          {showDetails ? 'Hide details' : 'Show details'}
        </Button>

        {/* Detailed information */}
        <Collapse in={showDetails}>
          <Box sx={{ mt: 2 }}>
            
            {/* Time Intervals */}
            {hasIntervals && (
              <Box sx={{ mb: 2 }}>
                <Typography variant="subtitle2" gutterBottom>
                  Time Intervals ({intervals.length})
                </Typography>
                <List dense sx={{ maxHeight: 200, overflow: 'auto', backgroundColor: 'action.hover', borderRadius: 1 }}>
                  {intervals.map((interval, index) => (
                    <ListItem key={index} divider={index < intervals.length - 1}>
                      <ListItemText
                        primary={
                          <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                            {formatTemporalInterval(interval[0], interval[1])}
                          </Typography>
                        }
                        secondary={
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            Interval {index + 1}
                            {interval[0] === null && ' (open start)'}
                            {interval[1] === null && ' (open end)'}
                          </Typography>
                        }
                      />
                    </ListItem>
                  ))}
                </List>
              </Box>
            )}

            {/* Time Values */}
            {hasValues && (
              <Box sx={{ mb: 2 }}>
                <Typography variant="subtitle2" gutterBottom>
                  Specific Time Values ({values.length})
                </Typography>
                <List dense sx={{ maxHeight: 200, overflow: 'auto', backgroundColor: 'action.hover', borderRadius: 1 }}>
                  {values.slice(0, 50).map((value, index) => (
                    <ListItem key={index} divider={index < Math.min(values.length, 50) - 1}>
                      <ListItemText
                        primary={
                          <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                            {value}
                          </Typography>
                        }
                        secondary={
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            Value {index + 1}
                          </Typography>
                        }
                      />
                    </ListItem>
                  ))}
                  {values.length > 50 && (
                    <ListItem>
                      <ListItemText
                        secondary={
                          <Typography variant="caption" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
                            ... and {values.length - 50} more values
                          </Typography>
                        }
                      />
                    </ListItem>
                  )}
                </List>
              </Box>
            )}

            {/* Raw temporal object for debugging */}
            <Box sx={{ mt: 2 }}>
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                Raw temporal object available in browser console for collection: {collectionId}
              </Typography>
            </Box>
          </Box>
        </Collapse>
      </Alert>
    </Box>
  );
};

export default TemporalExtent;