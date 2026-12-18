import { describe, expect, it } from 'vitest';
import { createTheme } from '@mui/material/styles';
import { buttonOverrides } from './theme';

describe('buttonOverrides', () => {
  const theme = createTheme({ components: buttonOverrides });

  it('writes buttons in sentence case', () => {
    expect(theme.components?.MuiButton?.styleOverrides?.root).toEqual({ textTransform: 'none' });
  });

  it('leaves tabs and toggle buttons as they are', () => {
    expect(theme.components?.MuiTab).toBeUndefined();
    expect(theme.components?.MuiToggleButton).toBeUndefined();
  });
});
