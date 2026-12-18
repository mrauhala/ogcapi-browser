import type { Components, Theme } from '@mui/material/styles';

// Buttons read in sentence case, as written, instead of MUI's default capitals. Tabs and toggle buttons are left as they are
export const buttonOverrides: Components<Theme> = {
  MuiButton: {
    styleOverrides: {
      root: { textTransform: 'none' },
    },
  },
};
