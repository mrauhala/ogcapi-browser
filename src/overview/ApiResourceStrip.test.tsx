import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ApiResourceStrip from './ApiResourceStrip';
import type { CapturedResponse } from '../api/capture';
import { words } from '../coverage/cellsTestData';
import { harvestedResult } from '../validation/__fixtures__/findings';

const API = 'https://a.example/edr';
const answer = (path: string, status = 200): CapturedResponse => ({
  url: `${API}${path}?f=json`,
  response: { status, statusText: '', timeMs: 76, sizeBytes: 1126, headers: [], contentType: 'application/json', requestUrlBytes: 10, timing: null },
  text: '{"real":"text"}',
  failure: null,
});

const state = vi.hoisted(() => ({
  status: 'done',
  captured: {} as Record<string, unknown>,
  validation: { isValid: true, errors: null } as Record<string, unknown>,
  clicks: {} as Record<string, () => void>,
  openApi: { status: 'none', url: null, description: null, captured: null } as Record<string, unknown>,
}));
vi.mock('../contexts/ApiContext', () => ({ useApi: () => ({ apiUrl: 'https://a.example/edr', status: state.status, captured: state.captured, conformsTo: ['a', 'b'] }) }));
vi.mock('../contexts/CollectionContext', () => ({ useCollection: () => ({ collections: [{}, {}, {}] }) }));
vi.mock('../contexts/OpenApiContext', () => ({ useOpenApi: () => state.openApi }));
vi.mock('../contexts/ValidationContext', () => ({ useValidation: () => ({ validationResult: state.validation }) }));
// As it is, but keeping what pressing it does, which the server renderer leaves out
vi.mock('@mui/material/ButtonBase', async importOriginal => {
  const { default: ButtonBase } = await importOriginal<typeof import('@mui/material/ButtonBase')>();
  return {
    default: (props: { onClick: () => void; children: unknown }) => {
      const flat = JSON.stringify(props.children, (key, value) => (key === '_owner' ? undefined : value)) ?? '';
      const name = ['Landing page', 'Conformance', 'API definition', 'Collections'].find(candidate => flat.includes(candidate));
      if (name) state.clicks[name] = props.onClick;
      return <ButtonBase {...(props as object)} />;
    },
  };
});

describe('ApiResourceStrip', () => {
  const sent: CustomEvent[] = [];
  beforeEach(() => {
    state.status = 'done';
    state.captured = { landingPage: answer(''), conformance: answer('/conformance'), collections: answer('/collections') };
    state.validation = { isValid: true, errors: null };
    state.clicks = {};
    state.openApi = { status: 'none', url: null, description: null, captured: null };
    sent.length = 0;
    vi.stubGlobal('document', { dispatchEvent: (event: CustomEvent) => { sent.push(event); return true; } });
    vi.stubGlobal('CustomEvent', class { type: string; detail: unknown; constructor(type: string, init: { detail: unknown }) { this.type = type; this.detail = init.detail; } });
  });
  afterEach(() => vi.unstubAllGlobals());

  const render = () => renderToStaticMarkup(<ApiResourceStrip />);

  it('is named for screen readers', () => {
    expect(render()).toContain('aria-label="The API&#x27;s resources"');
  });

  it('shows each resource with its path and figures', () => {
    const html = render();
    expect(html).toContain('Landing page');
    expect(html).toContain('>/<');
    expect(html).toContain('>/conformance<');
    expect(html).toContain('>/collections<');
    expect(html).toContain('>200<');
    // The text between the tags, leaving out the styles that come with it
    const flat = [...html.matchAll(/>([^<>]+)</g)].map(match => match[1]).filter(text => !text.includes('{')).join('');
    expect(flat).toContain('200 · 76 ms · 1.1 KB');
    expect(flat).toContain('200 · 76 ms · 2 classes');
    expect(flat).toContain('200 · 76 ms · 3');
    expect(flat).not.toContain('issue');
  });

  it('keeps each figure whole when the line wraps', () => {
    // A rule of its own: the path has this as well, along with its ellipsis
    expect(render()).toContain('{white-space:nowrap;}');
  });

  it('colours a status by whether it succeeded', () => {
    state.captured = { landingPage: answer('', 500) };
    expect(render()).toContain('>500<');
  });

  // The colour of the count, by its class's rule
  const colourOf = (html: string, text: string) => {
    const name = html.match(new RegExp(`class="MuiBox-root (css-[a-z0-9]+)">${text}<`))?.[1];
    return name ? html.match(new RegExp(`\\.${name}\\{(?:[^}]*;)?color:(#[0-9a-f]+)`))?.[1] ?? null : null;
  };

  it('says a document’s causes only where it has some, the list’s too', () => {
    expect(words(render())).not.toMatch(/issue|error|note|fault/);
    state.validation = { isValid: false, errors: [{ message: 'x', section: 'Landing Page', severity: 'warning' }, { message: 'y', section: 'Conformance', severity: 'warning' }, { message: 'z', section: 'Conformance', severity: 'warning' }] };
    const html = render();
    expect(html).toContain('1 issue<');
    expect(html).toContain('2 issues<');
    expect(html).not.toContain('0 issues');
  });

  it('counts a cause once, however many findings it has', () => {
    const at = (index: number) => ({ message: `/collections/${index}/extent: must be string`, path: `/collections/${index}/extent`, collectionId: `c${index}`, section: 'Collections', keyword: 'type', check: 'schema.type', member: 'number' });
    state.validation = { isValid: false, errors: [at(0), at(1), at(2)] };
    expect(render()).toContain('>1 error<');
  });

  it('counts FMI by cause, its cells adding up to the badge’s 2 errors and 5 issues', () => {
    state.validation = { ...harvestedResult('fmi') };
    state.openApi = { status: 'ready', url: `${API}/api`, description: { doc: { paths: {} } }, captured: answer('/api') };
    const flat = [...render().matchAll(/>([^<>]+)</g)].map(match => match[1]).filter(text => !text.includes('{')).join('');
    expect(flat).toContain('API definition/api200 · 76 ms · 1.1 KB · 0 paths · 2 issues');
    expect(flat).toContain('Collections/collections200 · 76 ms · 3 · 2 errors · 3 issues');
    expect(flat.match(/error|issue/g)).toHaveLength(3);
  });

  it('says the notes, in blue, where a document has nothing else', () => {
    state.validation = { isValid: true, errors: [{ message: 'n', section: 'Collections', severity: 'info' }, { message: 'm', section: 'Conformance', severity: 'info' }, { message: 'w', section: 'Conformance', severity: 'warning' }] };
    const html = render();
    expect(colourOf(html, '1 note')).toBe('#0288d1');
    expect(html.match(/1 note</g)).toHaveLength(1);
    expect(colourOf(html, '1 issue')).toBe('#ed6c02');
  });

  it('counts in the badge’s words and colours: red where one is an error, orange for issues alone', () => {
    state.validation = { isValid: false, errors: [
      { message: 'x', section: 'Landing Page' },
      { message: 'y', section: 'Conformance', severity: 'warning' },
      { message: 'z', section: 'Collections' },
      { message: 'w', section: 'Collections', severity: 'warning' },
    ] };
    const html = render();
    expect(colourOf(html, '1 error')).toBe('#d32f2f');
    expect(colourOf(html, '1 issue')).toBe('#ed6c02');
    expect(colourOf(html, '1 error · 1 issue')).toBe('#d32f2f');
    // Whole, as the figures before it are, when the line wraps
    const name = html.match(/class="MuiBox-root (css-[a-z0-9]+)">1 error · 1 issue</)![1];
    expect(html).toMatch(new RegExp(`\\.${name}\\{[^}]*white-space:nowrap`));
  });

  it('says nothing of issues where no response came and nothing was found, not even for the list', () => {
    const none = (path: string) => ({ url: `${API}${path}`, response: null, text: null, failure: 'Network error.' });
    state.captured = { landingPage: answer(''), collections: none('/collections') };
    const html = render();
    expect(html).toContain('no response');
    expect(html).not.toContain('issue');
  });

  it('counts what went wrong where no response came, or nothing was asked for, as the badge counts it, and says it was not checked', () => {
    const none = (path: string) => ({ url: `${API}${path}`, response: null, text: null, failure: 'Network error.' });
    state.captured = { landingPage: answer(''), collections: none('/collections') };
    state.validation = { isValid: false, errors: [
      { message: 'unreachable', section: 'collections endpoint', type: 'network', severity: 'warning', check: 'reach.unreachable' },
      { message: 'Conformance link missing', section: 'conformance' },
    ] };
    const flat = [...render().matchAll(/>([^<>]+)</g)].map(match => match[1]).filter(text => !text.includes('{')).join('');
    expect(flat).toContain('Conformance1 error · not checked');
    expect(flat).toContain('Collections/collections1 issue · not checked');
  });

  // DMI's forecast EDR: its API definition answers, but sends no CORS headers, so the browser may not read it
  it('counts an API definition the browser may not read as an issue, in orange, and says it was not checked', () => {
    const blocked = { message: 'The browser got no answer it may read from the API definition\'s URL.', section: 'OpenAPI', check: 'reach.unreachable', type: 'network', severity: 'warning' };
    state.validation = { isValid: false, errors: [blocked], openApiValidation: { isValid: false, errors: [blocked], schemaResults: [] } };
    state.openApi = { status: 'error', url: `${API}/api`, description: null, captured: { url: `${API}/api`, response: null, text: null, failure: 'Network error.' } };
    const html = render();
    expect(words(html)).toContain('API definition /api 1 issue · not checked');
    expect(colourOf(html, '1 issue')).toBe('#ed6c02');
    expect(words(html)).not.toMatch(/no response|note/);
  });

  // Vedur links a web page first as its API definition, and the document second
  it('shows the API definition read from a later link, checked, and counts the link passed over on the landing page', () => {
    const passed = { message: 'The landing page links 2 API definitions (service-desc).', section: 'landing page', check: 'landing.service-desc', type: 'unknown', severity: 'warning' };
    state.validation = { isValid: false, errors: [passed], openApiValidation: { isValid: true, errors: null, schemaResults: [{ schema: 'OpenAPI 3.1', isValid: true }] } };
    state.openApi = { status: 'ready', url: `${API}/openapi.json`, description: { doc: { paths: { '/a': {} } } }, captured: answer('/openapi.json') };
    const text = words(render());
    expect(text).toContain('Landing page / 200 · 76 ms · 1.1 KB · 1 issue');
    expect(text).toContain('API definition /openapi.json 200 · 76 ms · 1.1 KB · 1 path Collections');
    expect(text).not.toContain('not checked');
  });

  it('has nothing to press while loading', () => {
    state.status = 'loading';
    state.captured = {};
    const html = render();
    expect(html.match(/disabled=""/g)).toHaveLength(4);
    expect(html).toContain('loading');
  });

  it('has nothing to press for what was not asked for, and says it was not checked', () => {
    state.captured = { landingPage: answer('', 404) };
    const html = render();
    expect(html.match(/not checked/g)).toHaveLength(3);
    expect(html.match(/disabled=""/g)).toHaveLength(3);
  });

  it('opens what really came back, with what was found in it', () => {
    state.validation = { isValid: false, errors: [{ message: 'x', section: 'Collections' }], collectionsValidation: { isValid: false, errors: null, schemaResults: [{ schema: 'EDR', isValid: false }] } };
    render();
    state.clicks.Collections();
    expect(sent).toHaveLength(1);
    expect(sent[0].type).toBe('open-validation-response');
    expect(sent[0].detail).toEqual({
      url: `${API}/collections?f=json`,
      data: '{"real":"text"}',
      response: (state.captured.collections as CapturedResponse).response,
      failure: null,
      errors: [{ message: 'x', section: 'Collections' }],
      schemaName: 'EDR',
    });
  });

  it('opens what went wrong when no response came', () => {
    state.captured = { landingPage: { url: `${API}?f=json`, response: null, text: null, failure: 'Network error.' } };
    render();
    state.clicks['Landing page']();
    expect(sent[0].detail).toMatchObject({ url: `${API}?f=json`, data: null, response: null, failure: 'Network error.' });
  });

  it('opens nothing where there is nothing', () => {
    state.captured = { landingPage: answer('') };
    render();
    state.clicks['API definition']();
    expect(sent).toHaveLength(0);
  });
});
