import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ServiceDialog from './ServiceDialog';
import type { CustomService } from './types/CustomService';

// The dialog in place rather than in a portal, which the server doesn't render, and its buttons' handlers to press
const buttons = vi.hoisted(() => new Map<string, { onClick?: () => void; disabled?: boolean }>());
vi.mock('@mui/material/Dialog', () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div role="dialog">{children}</div> : null),
}));
vi.mock('@mui/material/Button', () => ({
  default: ({ children, onClick, disabled }: { children: ReactNode; onClick?: () => void; disabled?: boolean }) => {
    buttons.set(String(children), { onClick, disabled });
    return <button disabled={disabled}>{children}</button>;
  },
}));

const REFUSAL = 'A service URL starts with http:// or https://';

function render(service: CustomService | null, open = true) {
  const onSave = vi.fn();
  const html = renderToStaticMarkup(<ServiceDialog open={open} service={service} onClose={() => {}} onSave={onSave} />);
  return { html, onSave };
}

const saved = (url: string, more: Partial<CustomService> = {}): CustomService =>
  ({ id: '7', name: 'A', url, bearerToken: 'DUMMY-TOKEN', ...more });

describe('ServiceDialog', () => {
  beforeEach(() => buttons.clear());

  it('starts empty to add a service, with Add off until it has a name and a URL', () => {
    const { html } = render(null);
    expect(html).toContain('Add Custom Service');
    expect(html).not.toContain(REFUSAL);
    expect(buttons.get('Add')?.disabled).toBe(true);
  });

  it('shows nothing while closed', () => {
    expect(render(null, false).html).toBe('');
  });

  it.each(['api.a.test/edr', 'ftp://api.a.test/edr', '/edr', 'https://'])('refuses to save "%s", saying what it takes', url => {
    const { html, onSave } = render(saved(url));
    expect(html).toContain('Edit Custom Service');
    expect(html).toContain(REFUSAL);
    expect(html).toContain('aria-invalid="true"');
    expect(buttons.get('Save')?.disabled).toBe(true);
    buttons.get('Save')?.onClick?.();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves an http(s) URL, trimmed, with the credentials of the method it uses', () => {
    const { html, onSave } = render(saved(' https://api.a.test/edr ', { name: ' A ', apiKey: 'stale' }));
    expect(html).not.toContain(REFUSAL);
    expect(html).not.toContain('aria-invalid="true"');
    expect(buttons.get('Save')?.disabled).toBe(false);
    buttons.get('Save')?.onClick?.();
    expect(onSave).toHaveBeenCalledWith({
      id: '7', name: 'A', url: 'https://api.a.test/edr', type: undefined, bearerToken: 'DUMMY-TOKEN',
      username: undefined, password: undefined, apiKey: undefined, apiKeyParam: undefined, customAuthHeader: undefined,
    });
  });

  it('keeps Save off without a name, and says nothing of a URL left blank', () => {
    render(saved('https://api.a.test/edr', { name: '  ' }));
    expect(buttons.get('Save')?.disabled).toBe(true);
    const { html } = render(saved('   '));
    expect(html).not.toContain(REFUSAL);
    expect(buttons.get('Save')?.disabled).toBe(true);
  });

  it("opens on the method a service's credentials are sent by", () => {
    expect(render(saved('https://api.a.test/edr', { customAuthHeader: 'Custom x' })).html).toContain('Authorization Header Value');
    expect(render(saved('https://api.a.test/edr')).html).toContain('Bearer Token');
    const key = render(saved('https://api.a.test/edr', { bearerToken: undefined, apiKey: 'K', apiKeyParam: 'key' })).html;
    expect(key).toContain('Query Parameter Name');
    expect(key).toContain('value="key"');
    expect(render(saved('https://api.a.test/edr', { bearerToken: undefined, username: 'u' })).html).toContain('Username');
  });
});
