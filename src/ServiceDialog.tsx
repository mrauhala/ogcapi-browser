import React, { useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormLabel from '@mui/material/FormLabel';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Select, { SelectChangeEvent } from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import { CustomService } from './types/CustomService';
import { ServiceType } from './types/ServiceType';
import { SERVICE_TYPE_CONFIG, SERVICE_TYPE_ORDER } from './config/serviceTypeConfig';
import { isSendableUrl } from './query/requestUrl';

type AuthMethod = 'none' | 'basic' | 'apikey' | 'bearer' | 'custom';

// How a saved service's credentials are sent, in the order the app picks one if it has several
function authMethodOf(service: CustomService | null): AuthMethod {
  if (service?.customAuthHeader) return 'custom';
  if (service?.bearerToken) return 'bearer';
  if (service?.apiKey) return 'apikey';
  if (service?.username) return 'basic';
  return 'none';
}

interface ServiceDialogProps {
  open: boolean;
  // The service to edit, or null to add one
  service: CustomService | null;
  onClose: () => void;
  onSave: (service: CustomService) => void;
}

// Adds or edits a custom service. Its fields start from the service it's given, so it's mounted afresh each time
// it opens
const ServiceDialog: React.FC<ServiceDialogProps> = ({ open, service, onClose, onSave }) => {
  const [serviceName, setServiceName] = useState(service?.name ?? '');
  const [serviceUrl, setServiceUrl] = useState(service?.url ?? '');
  const [serviceUsername, setServiceUsername] = useState(service?.username ?? '');
  const [servicePassword, setServicePassword] = useState(service?.password ?? '');
  const [serviceApiKey, setServiceApiKey] = useState(service?.apiKey ?? '');
  const [serviceApiKeyParam, setServiceApiKeyParam] = useState(service?.apiKeyParam || 'api-key');
  const [serviceBearerToken, setServiceBearerToken] = useState(service?.bearerToken ?? '');
  const [serviceCustomAuthHeader, setServiceCustomAuthHeader] = useState(service?.customAuthHeader ?? '');
  const [serviceType, setServiceType] = useState<ServiceType | ''>(service?.type || '');
  const [authMethod, setAuthMethod] = useState<AuthMethod>(() => authMethodOf(service));

  // Credentials go only to the service URL's origin and path, so it has to be a URL the app can send to
  const urlRefused = !!serviceUrl.trim() && !isSendableUrl(serviceUrl);
  const canSave = !!serviceName.trim() && isSendableUrl(serviceUrl);

  const handleSaveService = () => {
    if (!canSave) return;
    onSave({
      ...(service ?? { id: Date.now().toString() }),
      name: serviceName.trim(),
      url: serviceUrl.trim(),
      type: serviceType || undefined,
      username: authMethod === 'basic' ? (serviceUsername.trim() || undefined) : undefined,
      password: authMethod === 'basic' ? (servicePassword.trim() || undefined) : undefined,
      apiKey: authMethod === 'apikey' ? (serviceApiKey.trim() || undefined) : undefined,
      apiKeyParam: authMethod === 'apikey' ? (serviceApiKeyParam.trim() || 'api-key') : undefined,
      bearerToken: authMethod === 'bearer' ? (serviceBearerToken.trim() || undefined) : undefined,
      customAuthHeader: authMethod === 'custom' ? (serviceCustomAuthHeader.trim() || undefined) : undefined
    });
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{service ? 'Edit Custom Service' : 'Add Custom Service'}</DialogTitle>
      <DialogContent>
        <TextField
          autoFocus
          margin="dense"
          label="Service Name"
          type="text"
          fullWidth
          variant="outlined"
          value={serviceName}
          onChange={(e) => setServiceName(e.target.value)}
          sx={{ mb: 2 }}
        />
        <TextField
          margin="dense"
          label="Service URL"
          type="url"
          fullWidth
          variant="outlined"
          value={serviceUrl}
          onChange={(e) => setServiceUrl(e.target.value)}
          placeholder="https://example.com/api"
          error={urlRefused}
          helperText={urlRefused ? 'A service URL starts with http:// or https://' : undefined}
          sx={{ mb: 2 }}
        />

        <FormControl fullWidth sx={{ mb: 3 }}>
          <InputLabel id="service-type-label">Service Type (optional)</InputLabel>
          <Select
            labelId="service-type-label"
            value={serviceType}
            label="Service Type (optional)"
            onChange={(e: SelectChangeEvent) => setServiceType(e.target.value as ServiceType | '')}
          >
            <MenuItem value="">
              <em>None</em>
            </MenuItem>
            {SERVICE_TYPE_ORDER.map(type => {
              const config = SERVICE_TYPE_CONFIG[type];
              return (
                <MenuItem key={type} value={type}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Chip
                      label={config.abbreviation}
                      size="small"
                      sx={{
                        bgcolor: config.color,
                        color: '#fff',
                        fontWeight: 600,
                        fontSize: '0.7rem',
                        height: 20,
                        '& .MuiChip-label': { px: 0.75 },
                      }}
                    />
                    {type}
                  </Box>
                </MenuItem>
              );
            })}
          </Select>
        </FormControl>

        <FormControl component="fieldset" sx={{ mb: 2 }}>
          <FormLabel component="legend">Authentication Method</FormLabel>
          <RadioGroup
            value={authMethod}
            onChange={(e) => setAuthMethod(e.target.value as 'none' | 'basic' | 'apikey' | 'bearer' | 'custom')}
          >
            <FormControlLabel value="none" control={<Radio />} label="None" />
            <FormControlLabel value="basic" control={<Radio />} label="HTTP Basic Auth" />
            <FormControlLabel value="bearer" control={<Radio />} label="Bearer Token" />
            <FormControlLabel value="apikey" control={<Radio />} label="API Key (Query Parameter)" />
            <FormControlLabel value="custom" control={<Radio />} label="Custom Authorization Header" />
          </RadioGroup>
        </FormControl>

        {authMethod === 'basic' && (
          <>
            <TextField
              margin="dense"
              label="Username"
              type="text"
              fullWidth
              variant="outlined"
              value={serviceUsername}
              onChange={(e) => setServiceUsername(e.target.value)}
              placeholder="Enter username for HTTP Basic Auth"
              sx={{ mb: 2 }}
            />
            <TextField
              margin="dense"
              label="Password"
              type="password"
              fullWidth
              variant="outlined"
              value={servicePassword}
              onChange={(e) => setServicePassword(e.target.value)}
              placeholder="Enter password for HTTP Basic Auth"
            />
          </>
        )}
        
        {authMethod === 'bearer' && (
          <TextField
            margin="dense"
            label="Bearer Token"
            type="text"
            fullWidth
            variant="outlined"
            value={serviceBearerToken}
            onChange={(e) => setServiceBearerToken(e.target.value)}
            placeholder="Enter your Bearer token"
            helperText="The token will be sent in the Authorization header as 'Bearer <token>'"
          />
        )}
        
        {authMethod === 'apikey' && (
          <>
            <TextField
              margin="dense"
              label="API Key"
              type="text"
              fullWidth
              variant="outlined"
              value={serviceApiKey}
              onChange={(e) => setServiceApiKey(e.target.value)}
              placeholder="Enter your API key"
              sx={{ mb: 2 }}
            />
            <TextField
              margin="dense"
              label="Query Parameter Name"
              type="text"
              fullWidth
              variant="outlined"
              value={serviceApiKeyParam}
              onChange={(e) => setServiceApiKeyParam(e.target.value)}
              placeholder="api-key"
              helperText="The query parameter name (e.g., 'api-key', 'apikey', 'key')"
            />
          </>
        )}
        
        {authMethod === 'custom' && (
          <TextField
            margin="dense"
            label="Authorization Header Value"
            type="text"
            fullWidth
            variant="outlined"
            value={serviceCustomAuthHeader}
            onChange={(e) => setServiceCustomAuthHeader(e.target.value)}
            placeholder="Bearer token123 or any custom value"
            helperText="The complete value for the Authorization header (e.g., 'Bearer xyz', 'Token abc', 'Custom value')"
            multiline
            rows={2}
          />
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button 
          onClick={handleSaveService} 
          variant="contained"
          disabled={!canSave}
        >
          {service ? 'Save' : 'Add'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ServiceDialog;
