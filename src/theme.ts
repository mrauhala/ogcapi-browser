import { createTheme } from '@mui/material/styles';

// The app's theme, light or dark
export const appTheme = (mode: 'light' | 'dark') =>
  createTheme({
    palette: {
      mode,
    },
    components: {
      // Buttons read in sentence case, as written, instead of MUI's default capitals. Tabs and toggle buttons are left
      // as they are
      MuiButton: {
        styleOverrides: {
          root: { textTransform: 'none' },
        },
      },
      // Drawers and full-screen dialogs touch the screen's edges: keep their content clear of
      // notches, the home indicator and gesture bars (the --safe-* variables in index.css)
      MuiDrawer: {
        styleOverrides: {
          paper: ({ ownerState }) => ({
            paddingTop: ownerState.anchor === 'bottom' ? undefined : 'var(--safe-top)',
            paddingRight: ownerState.anchor === 'left' ? undefined : 'var(--safe-right)',
            paddingBottom: ownerState.anchor === 'top' ? undefined : 'var(--safe-bottom)',
            paddingLeft: ownerState.anchor === 'right' ? undefined : 'var(--safe-left)',
          }),
        },
      },
      MuiDialog: {
        styleOverrides: {
          paperFullScreen: {
            padding: 'var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left)',
          },
        },
      },
    },
  });
