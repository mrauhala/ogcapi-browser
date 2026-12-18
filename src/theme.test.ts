import { describe, expect, it } from 'vitest';
import { appTheme } from './theme';

describe('appTheme', () => {
  it.each(['light', 'dark'] as const)('writes buttons in sentence case, in %s mode', (mode) => {
    const theme = appTheme(mode);
    expect(theme.palette.mode).toBe(mode);
    expect(theme.components?.MuiButton?.styleOverrides?.root).toEqual({ textTransform: 'none' });
  });

  it('leaves tabs and toggle buttons as they are', () => {
    const theme = appTheme('dark');
    expect(theme.components?.MuiTab).toBeUndefined();
    expect(theme.components?.MuiToggleButton).toBeUndefined();
  });
});
