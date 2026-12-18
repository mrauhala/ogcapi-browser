import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { cancelledMessage, useElapsed, waitingLabel } from './useElapsed';

// Its state and its timer, kept from one render to the next
const store = vi.hoisted(() => ({ slots: [] as unknown[], next: 0 }));
vi.mock('react', async importOriginal => (await import('./storedHooks')).storedHooks(await importOriginal(), store));

const SENT = Date.parse('2026-12-18T10:00:00Z');

function Probe({ since }: { since: number | null }) {
  return <>{useElapsed(since)}</>;
}
const render = (since: number | null) => {
  store.next = 0;
  return Number(renderToStaticMarkup(<Probe since={since} />));
};

describe('useElapsed', () => {
  beforeEach(() => {
    store.slots = [];
    vi.useFakeTimers();
    vi.setSystemTime(SENT);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts whole seconds since the moment, once a second', () => {
    expect(render(SENT)).toBe(0);
    vi.advanceTimersByTime(999);
    expect(render(SENT)).toBe(0);
    vi.advanceTimersByTime(1);
    expect(render(SENT)).toBe(1);
    vi.advanceTimersByTime(11_500);
    expect(render(SENT)).toBe(12);
  });

  it('stops at once without a moment, and starts from 0 for the next', () => {
    render(SENT);
    vi.advanceTimersByTime(5000);
    expect(render(SENT)).toBe(5);
    expect(render(null)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(3000);
    // The last count isn't carried over
    expect(render(Date.now())).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(2000);
    expect(render(SENT + 8000)).toBe(2);
  });

  it('counts from the moment, not from when it was first shown', () => {
    vi.setSystemTime(SENT + 7300);
    expect(render(SENT)).toBe(7);
    vi.advanceTimersByTime(699);
    expect(render(SENT)).toBe(7);
    vi.advanceTimersByTime(1);
    expect(render(SENT)).toBe(8);
    vi.advanceTimersByTime(1000);
    expect(render(SENT)).toBe(9);
  });

  it("ticks on the moment's own whole seconds, and counts only whole ones", () => {
    const since = SENT + 400;
    vi.setSystemTime(since + 2600);
    expect(render(since)).toBe(2);
    vi.advanceTimersByTime(399);
    expect(render(since)).toBe(2);
    vi.advanceTimersByTime(1);
    expect(render(since)).toBe(3);
  });

  it('has no timer without a moment', () => {
    expect(render(null)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('what a waiting request says', () => {
  it('says how long it has waited once that is a second', () => {
    expect(waitingLabel(0)).toBe('Waiting…');
    expect(waitingLabel(1)).toBe('Waiting… 1 s');
    expect(waitingLabel(12)).toBe('Waiting… 12 s');
  });

  it('says a cancelled one was cancelled, and after how long', () => {
    expect(cancelledMessage(12_400)).toBe('Cancelled after 12 s, before a response came.');
    expect(cancelledMessage(300)).toBe('Cancelled before a response came.');
    expect(cancelledMessage(999)).toBe('Cancelled before a response came.');
    expect(cancelledMessage(1000)).toBe('Cancelled after 1 s, before a response came.');
  });
});
