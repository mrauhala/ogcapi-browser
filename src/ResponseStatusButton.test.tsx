import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ResponseStatusButton from './ResponseStatusButton';
import type { ResponseDetails } from './api/sendRequest';

// The seconds a request on its way has waited, which each test can set
const clock = vi.hoisted(() => ({ waited: 0 }));
vi.mock('./hooks/useElapsed', async importOriginal => ({
  ...await importOriginal<typeof import('./hooks/useElapsed')>(),
  useElapsed: (since: number | null) => (since === null ? 0 : clock.waited),
}));

const OK: ResponseDetails = { status: 200, statusText: 'OK', timeMs: 2230, sizeBytes: 7600, headers: [], contentType: 'application/json', requestUrlBytes: 50, timing: null };

const render = (props: Partial<ComponentProps<typeof ResponseStatusButton>>) => renderToStaticMarkup(
  <ResponseStatusButton response={null} isLoading={false} hasError={false} onClick={() => {}} {...props} />,
);

describe('ResponseStatusButton', () => {
  it("isn't there before anything has been sent", () => {
    expect(render({})).toBe('');
  });

  it('shows how a success went', () => {
    const html = render({ response: OK });
    expect(html).toContain('200 · 2.23 s · 7.6 KB');
    expect(html).toContain('MuiButton-colorSuccess');
  });

  it('shows a failure as one', () => {
    const html = render({ response: { ...OK, status: 404 }, hasError: true });
    expect(html).toContain('404 · 2.23 s · 7.6 KB');
    expect(html).toContain('MuiButton-colorError');
  });

  it('says so when no response came', () => {
    const html = render({ hasError: true });
    expect(html).toContain('No response');
    expect(html).toContain('MuiButton-colorError');
  });

  it('shows a request on its way, even over a previous response', () => {
    clock.waited = 0;
    const html = render({ isLoading: true, response: OK, sentAt: 1 });
    expect(html).toContain('>Waiting…</button>');
    expect(html).not.toContain('200 ·');
    expect(html).not.toContain('MuiButton-colorError');
  });

  it('counts the seconds it has waited, with Cancel beside it', () => {
    clock.waited = 12;
    const html = render({ isLoading: true, sentAt: 1, onCancel: () => {} });
    expect(html).toContain('Waiting… 12 s</button>');
    expect(html).toMatch(/<button[^>]*>Cancel<\/button>/);
  });

  it('has no Cancel once the request is done', () => {
    expect(render({ response: OK, onCancel: () => {} })).not.toContain('>Cancel<');
    expect(render({ cancelled: true, onCancel: () => {} })).not.toContain('>Cancel<');
  });

  it('shows a cancelled request as cancelled, not as a failure', () => {
    const html = render({ cancelled: true });
    expect(html).toContain('>Cancelled</button>');
    expect(html).toContain('MuiButton-colorInherit');
    expect(html).not.toContain('MuiButton-colorError');
    expect(html).not.toContain('No response');
  });
});
