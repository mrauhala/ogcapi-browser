import { useState } from 'react';
import List from '@mui/material/List';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import ListItemText from '@mui/material/ListItemText';
import ListItemButton from '@mui/material/ListItemButton';
import Collapse from '@mui/material/Collapse';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { formatConformanceClass, normalizeHref } from './DataRetrievalAPI';
import ConformanceClassChip from './ConformanceClassChip';
import KeywordChips from './KeywordChips';
import { useApi } from './contexts/ApiContext';

// What the API says of itself. What was found checking it is in its checks, the shield in the top bar
const ServiceInfoPanel = () => {
  const { title: landingPageTitle, description: landingPageDescription, keywords: landingPageKeywords, conformsTo, links: landingPageLinks } = useApi();
  const [showConformanceClasses, setShowConformanceClasses] = useState(false);
  const [showServiceLinks, setShowServiceLinks] = useState(false);

  // Nothing, rather than an empty card, where the API said nothing of itself, as where its load failed
  const saysSomething = !!landingPageTitle || !!landingPageDescription || !!landingPageLinks?.length
    || !!conformsTo?.some(url => formatConformanceClass(url) !== null);
  if (!saysSomething) return null;

  return (
    <Card sx={{ minWidth: 275 }}>
      {/* No room under the last section beyond the card's own */}
      <CardContent sx={{ '& > :last-child': { mb: 0 } }}>
        {/* Service Information from Landing Page */}
        {(landingPageTitle || landingPageDescription) && (
          <Box sx={{ mb: 2, p: 2, backgroundColor: 'rgba(25, 118, 210, 0.08)', borderRadius: 1 }}>
            {landingPageTitle && (
              <Typography variant="h6" gutterBottom sx={{ color: 'primary.main', fontWeight: 600 }}>
                {landingPageTitle}
              </Typography>
            )}
            {landingPageDescription && (
              <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1 }}>
                {landingPageDescription}
              </Typography>
            )}
            {landingPageKeywords && landingPageKeywords.length > 0 && (
              <KeywordChips keywords={landingPageKeywords} />
            )}
          </Box>
        )}

        {/* OGC API Conformance Classes */}
        {conformsTo && conformsTo.length > 0 && (() => {
          const ogcApiConformance = conformsTo
            .map(url => ({
              url,
              formatted: formatConformanceClass(url)
            }))
            .filter(item => item.formatted !== null);

          const uniqueConformance = Array.from(
            new Map(ogcApiConformance.map(item => [item.url, item])).values()
          );

          if (uniqueConformance.length > 0) {
            return (
              <Box sx={{ mb: 2 }}>
                <ListItemButton
                  onClick={() => setShowConformanceClasses(!showConformanceClasses)}
                  sx={{
                    p: 1.5,
                    backgroundColor: 'rgba(76, 175, 80, 0.08)',
                    borderRadius: 1,
                    '&:hover': {
                      backgroundColor: 'rgba(76, 175, 80, 0.15)',
                    }
                  }}
                >
                  <ListItemText
                    primary={
                      <Typography variant="subtitle2" sx={{ color: 'success.main', fontWeight: 600 }}>
                        Conformance Classes ({uniqueConformance.length})
                      </Typography>
                    }
                  />
                  {showConformanceClasses ? <ExpandLess /> : <ExpandMore />}
                </ListItemButton>
                <Collapse in={showConformanceClasses} timeout="auto" unmountOnExit>
                  <Box sx={{ p: 2, display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                    {uniqueConformance.map((item, index) => (
                      <ConformanceClassChip key={index} url={item.url} label={item.formatted ?? item.url} />
                    ))}
                  </Box>
                </Collapse>
              </Box>
            );
          }
          return null;
        })()}

        {/* Service Links Section */}
        {landingPageLinks && landingPageLinks.length > 0 && (
          <Box sx={{ mb: 2 }}>
            <ListItemButton
              onClick={() => setShowServiceLinks(!showServiceLinks)}
              sx={{
                p: 1.5,
                backgroundColor: 'rgba(156, 39, 176, 0.08)',
                borderRadius: 1,
                '&:hover': {
                  backgroundColor: 'rgba(156, 39, 176, 0.15)',
                }
              }}
            >
              <ListItemText
                primary={
                  <Typography variant="subtitle2" sx={{ color: 'secondary.main', fontWeight: 600 }}>
                    Service Links ({landingPageLinks.length})
                  </Typography>
                }
              />
              {showServiceLinks ? <ExpandLess /> : <ExpandMore />}
            </ListItemButton>
            <Collapse in={showServiceLinks} timeout="auto" unmountOnExit>
              <List component="div" disablePadding>
                {landingPageLinks.map((link, index) => {
                  const normalizedHref = normalizeHref(link.href);
                  if (!normalizedHref) {
                    return null;
                  }
                  return (
                    <ListItemButton
                      key={index}
                      sx={{ pl: 3, py: 0.5 }}
                      component="a"
                      href={normalizedHref}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ListItemText
                        primary={
                          <Typography variant="body2" sx={{ fontSize: '0.875rem' }}>
                            {link.title || link.rel || 'Link'}
                          </Typography>
                        }
                        secondary={
                          <>
                            <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: '0.75rem', display: 'block' }}>
                              {link.rel && `rel: ${link.rel}`}
                              {link.type && ` • type: ${link.type}`}
                            </Typography>
                            <Typography
                              variant="caption"
                              sx={{ color: 'text.secondary', fontSize: '0.75rem', display: 'block', wordBreak: 'break-all' }}>
                              {normalizedHref}
                            </Typography>
                          </>
                        }
                      />
                    </ListItemButton>
                  );
                })}
              </List>
            </Collapse>
          </Box>
        )}
      </CardContent>
    </Card>
  );
};

export default ServiceInfoPanel;
