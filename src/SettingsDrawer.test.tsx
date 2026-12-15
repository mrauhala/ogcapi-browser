import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SettingsDrawer from './SettingsDrawer';
import type { CustomService } from './types/CustomService';

// The drawer in place rather than in a portal, which the server doesn't render, and what the dialog is given
const dialog = vi.hoisted(() => ({ props: null as null | { open: boolean; service: CustomService | null; onSave: (service: CustomService) => void } }));
vi.mock('@mui/material/Drawer', () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
}));
vi.mock('./ServiceDialog', () => ({
  default: (props: NonNullable<typeof dialog.props>) => {
    dialog.props = props;
    return null;
  },
}));

const NOTE = 'Not an http(s) URL, so no credentials are sent';

function render(customServices: CustomService[]) {
  const handlers = { onAddService: vi.fn(), onUpdateService: vi.fn(), onServiceSelect: vi.fn() };
  const html = renderToStaticMarkup(
    <SettingsDrawer
      open
      onClose={() => {}}
      themeMode="dark"
      onThemeModeChange={() => {}}
      customServices={customServices}
      onRemoveService={() => {}}
      {...handlers}
    />
  );
  return { html, ...handlers };
}

const service = (id: string, url: string): CustomService => ({ id, name: `Service ${id}`, url, bearerToken: 'DUMMY-TOKEN' });

describe('SettingsDrawer', () => {
  it("says which saved services' URLs can't have credentials sent to them", () => {
    const { html } = render([
      service('1', 'https://api.a.test/edr'),
      service('2', 'api.a.test/edr'),
      service('3', 'http://localhost:8000/edr'),
      service('4', 'ftp://api.a.test/edr'),
    ]);
    for (const url of ['https://api.a.test/edr', 'api.a.test/edr', 'http://localhost:8000/edr', 'ftp://api.a.test/edr']) {
      expect(html).toContain(`>${url}</span>`);
    }
    expect(html.split(NOTE).length - 1).toBe(2);
    expect(html.split('<li').slice(1).map(item => item.includes(NOTE))).toEqual([false, true, false, true]);
  });

  it('starts with the dialog closed, and adds the service it saves and loads it', () => {
    const added = service('9', 'https://api.b.test/edr');
    const { onAddService, onUpdateService, onServiceSelect } = render([]);
    expect(dialog.props).toMatchObject({ open: false, service: null });
    dialog.props!.onSave(added);
    expect(onAddService).toHaveBeenCalledWith(added);
    expect(onServiceSelect).toHaveBeenCalledWith('https://api.b.test/edr');
    expect(onUpdateService).not.toHaveBeenCalled();
  });
});
