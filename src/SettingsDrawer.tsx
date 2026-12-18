import React, { useState } from 'react';
import Drawer from '@mui/material/Drawer';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import LightModeIcon from '@mui/icons-material/LightMode';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import SettingsBrightnessIcon from '@mui/icons-material/SettingsBrightness';
import Divider from '@mui/material/Divider';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Button from '@mui/material/Button';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import KeyboardIcon from '@mui/icons-material/Keyboard';

import ProjectLinks from './ProjectLinks';
import ServiceDialog from './ServiceDialog';
import { CustomService } from './types/CustomService';
import { isSendableUrl } from './query/requestUrl';
export type { CustomService };

export const USER_MANUAL_URL = 'https://github.com/mrauhala/ogcapi-browser/blob/main/docs/user-manual.md';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  themeMode: 'light' | 'dark' | 'system';
  onThemeModeChange: (mode: 'light' | 'dark' | 'system') => void;
  customServices: CustomService[];
  onAddService: (service: CustomService) => void;
  onUpdateService: (service: CustomService) => void;
  onRemoveService: (id: string) => void;
  onServiceSelect: (url: string) => void;
  onShowShortcuts: () => void;
}

const SettingsDrawer: React.FC<SettingsDrawerProps> = ({ 
  open, 
  onClose, 
  themeMode, 
  onThemeModeChange,
  customServices,
  onAddService,
  onUpdateService,
  onRemoveService,
  onServiceSelect,
  onShowShortcuts
}) => {
  // The dialog, with the service it edits (null for a new one). A new key each time it opens, to start from that
  // service, while closing keeps what it shows until it has faded out
  const [dialog, setDialog] = useState<{ open: boolean; service: CustomService | null; key: number }>({ open: false, service: null, key: 0 });

  const handleModeClick = (mode: 'light' | 'dark' | 'system') => {
    onThemeModeChange(mode);
  };

  const openDialog = (service: CustomService | null) => setDialog(({ key }) => ({ open: true, service, key: key + 1 }));
  const closeDialog = () => setDialog(current => ({ ...current, open: false }));

  const saveService = (service: CustomService) => {
    if (dialog.service) {
      onUpdateService(service);
    } else {
      onAddService(service);
      // Auto-select the newly added service
      onServiceSelect(service.url);
    }
    closeDialog();
  };

  // The dialog opens over the page, not over the drawer, so the drawer closes as it opens
  const showShortcuts = () => {
    onClose();
    onShowShortcuts();
  };

  const modes = [
    { value: 'light', label: 'Light', icon: <LightModeIcon /> },
    { value: 'system', label: 'System', icon: <SettingsBrightnessIcon /> },
    { value: 'dark', label: 'Dark', icon: <DarkModeIcon /> },
  ];

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
    >
      <Box
        sx={{
          width: 300,
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
        }}
        role="presentation"
      >
        {/* Header */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            p: 2,
          }}
        >
          <Typography variant="h6">Settings</Typography>
          <IconButton
            edge="end"
            onClick={onClose}
            aria-label="close settings"
          >
            <CloseIcon />
          </IconButton>
        </Box>
        
        <Divider />
        
        {/* Content */}
        <Box sx={{ p: 2 }}>
          <Typography variant="subtitle2" sx={{ mb: 2, fontWeight: 600, letterSpacing: '0.5px' }}>
            MODE
          </Typography>
          <ToggleButtonGroup
            value={themeMode}
            exclusive
            onChange={(_event, newMode) => {
              if (newMode !== null) {
                handleModeClick(newMode as 'light' | 'dark' | 'system');
              }
            }}
            fullWidth
            size="small"
            color="primary"
          >
            {modes.map((mode) => (
              <ToggleButton
                key={mode.value}
                value={mode.value}
                sx={{
                  textTransform: 'none',
                  display: 'flex',
                  gap: 1,
                  alignItems: 'center',
                }}
              >
                {mode.icon}
                <Typography variant="caption">{mode.label}</Typography>
              </ToggleButton>
            ))}
          </ToggleButtonGroup>

          <Divider sx={{ my: 3 }} />

          {/* Services Section */}
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 600, letterSpacing: '0.5px' }}>
              SERVICES
            </Typography>
            <IconButton
              size="small"
              color="primary"
              onClick={() => openDialog(null)}
              aria-label="add service"
            >
              <AddIcon />
            </IconButton>
          </Box>

          {customServices.length > 0 ? (
            <List dense sx={{ bgcolor: 'background.paper', borderRadius: 1 }}>
              {customServices.map((service) => (
                <ListItem
                  key={service.id}
                  secondaryAction={
                    <Box sx={{ display: 'flex', gap: 0.5 }}>
                      <IconButton
                        edge="end"
                        aria-label="edit"
                        size="small"
                        onClick={() => openDialog(service)}
                      >
                        <EditIcon fontSize="small" />
                      </IconButton>
                      <IconButton
                        edge="end"
                        aria-label="delete"
                        size="small"
                        onClick={() => onRemoveService(service.id)}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Box>
                  }
                >
                  <ListItemText
                    primary={service.name}
                    secondary={
                      <>
                        <Box component="span" sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {service.url}
                        </Box>
                        {/* Saved before the dialog asked for one the app can send to */}
                        {!isSendableUrl(service.url) && (
                          <Box component="span" sx={{ display: 'block', color: 'error.main' }}>
                            Not an http(s) URL, so no credentials are sent
                          </Box>
                        )}
                      </>
                    }
                    slotProps={{
                      primary: { variant: 'body2' },
                      secondary: { variant: 'caption' }
                    }} />
                </ListItem>
              ))}
            </List>
          ) : (
            <Typography variant="body2" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
              No custom services added
            </Typography>
          )}
        </Box>

        <Box sx={{ mt: 'auto' }}>
          <Divider />
          <Box sx={{ p: 2 }}>
            <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, letterSpacing: '0.5px' }}>
              HELP
            </Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.5 }}>
              <Button
                href={USER_MANUAL_URL}
                target="_blank"
                rel="noopener noreferrer"
                size="small"
                startIcon={<OpenInNewIcon />}
              >
                User manual
              </Button>
              <Button size="small" startIcon={<KeyboardIcon />} onClick={showShortcuts}>
                Keyboard shortcuts
              </Button>
            </Box>
          </Box>
          <ProjectLinks />
        </Box>
      </Box>

      <ServiceDialog
        key={dialog.key}
        open={dialog.open}
        service={dialog.service}
        onClose={closeDialog}
        onSave={saveService}
      />
    </Drawer>
  );
};

export default SettingsDrawer;
