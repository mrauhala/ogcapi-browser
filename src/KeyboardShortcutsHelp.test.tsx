import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import KeyboardShortcutsHelp from './KeyboardShortcutsHelp';
import { words } from './coverage/cellsTestData';

// Open in place, which the server renderer can't make a dialog
vi.mock('@mui/material/Dialog', () => ({ default: ({ children }: { children: unknown }) => <div>{children as never}</div> }));

describe('KeyboardShortcutsHelp', () => {
  it('calls the popover of V the API’s checks', () => {
    expect(words(renderToStaticMarkup(<KeyboardShortcutsHelp open onClose={() => {}} />))).toContain('V Open or close the API\'s checks');
  });
});
