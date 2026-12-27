import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ServiceSelector from './ServiceSelector';

const state = vi.hoisted(() => ({
  api: {} as Record<string, unknown>,
  service: {} as Record<string, unknown>,
  openApi: {} as Record<string, unknown>,
}));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => state.api }));
vi.mock('./contexts/ServiceContext', () => ({ useService: () => state.service }));
vi.mock('./contexts/OpenApiContext', () => ({ useOpenApi: () => state.openApi }));
// The server renderer skips effects: collect them to run after, so that a load one set off would show
const effects = vi.hoisted(() => [] as (() => void)[]);
vi.mock('react', async importOriginal => ({
  ...(await importOriginal<typeof import('react')>()),
  useEffect: (effect: () => void) => { effects.push(effect); },
}));

const FMI = 'https://opendata.fmi.fi/edr';
const OTHER = 'https://other.example/api';

const render = () => renderToStaticMarkup(<ServiceSelector />);
const urlField = (html: string) => /<input[^>]*id="apiUrl"[^>]*>/.exec(html)?.[0] ?? '';
const validate = (html: string) => /<button[^>]*>(Loading…|Reload)/.exec(html)?.[0] ?? '';

// The elements the selector gives, depth first: its controls' props, to call as the browser would
type Props = Record<string, unknown>;
function elements(node: React.ReactNode): React.ReactElement<Props>[] {
  if (!React.isValidElement<Props>(node)) return Array.isArray(node) ? node.flatMap(elements) : [];
  return [node, ...elements(node.props.children as React.ReactNode)];
}
const withId = (tree: React.ReactNode, id: string) => elements(tree).find(element => element.props.id === id)!;
const change = (tree: React.ReactNode, id: string, value: string) =>
  (withId(tree, id).props.onChange as (event: { target: { value: string } }) => void)({ target: { value } });

// The selector with what's typed in its field, typed as it renders, so that it renders again holding it; then its effects
function selector(typed?: string) {
  let tree: React.ReactNode = null;
  let toType = typed;
  const Typist = () => {
    tree = ServiceSelector();
    if (toType !== undefined) {
      change(tree, 'apiUrl', toType);
      toType = undefined;
    }
    return tree;
  };
  const html = renderToStaticMarkup(<Typist />);
  effects.splice(0).forEach(effect => effect());
  const press = (key: string) => (withId(tree, 'apiUrl').props.onKeyDown as (event: { key: string }) => void)({ key });
  const click = () => (elements(tree).find(element => element.props.children === 'Reload')!.props.onClick as () => void)();
  return { html, tree, press, click };
}

// What was asked to load: [loadApi's calls, reloadApi's calls]
const loads = { loadApi: vi.fn(), reloadApi: vi.fn() };
const loaded = () => [loads.loadApi.mock.calls, loads.reloadApi.mock.calls];

describe('ServiceSelector', () => {
  beforeEach(() => {
    effects.length = 0;
    Object.values(loads).forEach(load => load.mockClear());
    state.api = { apiUrl: FMI, status: 'done', title: null, ...loads };
    state.service = { customServices: [], serviceDescLinks: [] };
    state.openApi = { status: 'none', url: null };
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the API loaded, by name if it is listed', () => {
    const html = render();
    expect(urlField(html)).toContain(`value="${FMI}"`);
    expect(html).toContain('FMI Open Data');
  });

  it('names no service for an API that is not listed', () => {
    state.api.apiUrl = OTHER;
    const html = render();
    expect(urlField(html)).toContain(`value="${OTHER}"`);
    expect(html).not.toContain('FMI Open Data');
  });

  it('knows a saved service by its name', () => {
    state.api.apiUrl = OTHER;
    state.service.customServices = [{ id: '1', name: 'Mine', url: OTHER }];
    const html = render();
    expect(html).toContain('<span>Mine</span>');
  });

  it('holds Reload back while loading', () => {
    const done = validate(render());
    expect(done).toContain('Reload');
    expect(done).not.toContain('disabled');

    state.api.status = 'loading';
    const loading = validate(render());
    expect(loading).toContain('Loading…');
    expect(loading).toContain('disabled');
  });

  // Of the landing page's links, the one the API definition was read from
  it('offers the API docs only if there are any', () => {
    expect(render()).not.toContain('View API docs');
    state.openApi = { status: 'ready', url: `${FMI}/api` };
    expect(render()).toContain('View API docs');
  });

  it('says Enter loads the URL', () => {
    const html = render();
    expect(html).toContain('Press Enter to load');
    expect(html).not.toContain('stop typing');
  });

  it('loads nothing as the URL is typed, however long it waits', () => {
    vi.useFakeTimers();
    const { html } = selector('https://other.exa');
    expect(urlField(html)).toContain('value="https://other.exa"');
    vi.advanceTimersByTime(60_000);
    expect(vi.getTimerCount()).toBe(0);
    expect(loaded()).toEqual([[], []]);
  });

  it('loads the URL typed on Enter, trimmed', () => {
    selector(`  ${OTHER} `).press('Enter');
    expect(loaded()).toEqual([[[OTHER]], []]);
  });

  it('loads the API loaded again on Enter, but not while it loads', () => {
    selector().press('Enter');
    selector(` ${FMI}`).press('Enter');
    expect(loaded()).toEqual([[], [[], []]]);

    state.api.status = 'loading';
    selector().press('Enter');
    expect(loaded()).toEqual([[], [[], []]]);
    // Another URL is loaded in its place
    selector(OTHER).press('Enter');
    expect(loaded()).toEqual([[[OTHER]], [[], []]]);
  });

  it('does nothing on Enter in an empty field', () => {
    selector('').press('Enter');
    selector('  ').press('Enter');
    expect(loaded()).toEqual([[], []]);
  });

  it.each(['a', ' ', 'Tab', 'Escape', 'ArrowDown'])('does nothing on the key "%s"', key => {
    selector(OTHER).press(key);
    selector().press(key);
    expect(loaded()).toEqual([[], []]);
  });

  it('loads with Reload as with Enter', () => {
    selector(` ${OTHER}`).click();
    selector().click();
    selector('').click();
    expect(loaded()).toEqual([[[OTHER]], [[]]]);
  });

  it('loads a service picked from the list at once', () => {
    state.service.customServices = [{ id: '1', name: 'Mine', url: OTHER }];
    change(selector().tree, 'service-select', OTHER);
    expect(loaded()).toEqual([[[OTHER]], []]);
    // Custom, to type one, loads nothing
    change(selector().tree, 'service-select', '');
    expect(loaded()).toEqual([[[OTHER]], []]);
  });
});
