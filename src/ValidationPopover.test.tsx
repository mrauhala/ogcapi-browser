import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ValidationPopover, { FindingChip, SectionStatus } from './ValidationPopover';
import { words } from './coverage/cellsTestData';
import type { ValidationError } from './types/api';
import { appFault } from './validation/severity';

const state = vi.hoisted(() => ({
  validation: {} as Record<string, unknown>,
  clicks: new Map<string, { onClick: () => void; disabled: boolean }>(),
}));
vi.mock('./contexts/ApiContext', () => ({ useApi: () => ({ conformsTo: null }) }));
vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => state.validation }));
vi.mock('./contexts/OpenApiContext', () => ({ useOpenApi: () => ({}) }));
// Open, which the server renderer can't make it
vi.mock('@mui/material/Popover', () => ({ default: ({ children }: { children: unknown }) => <div>{children as never}</div> }));
// As it is, but keeping what pressing a finding does, which the server renderer leaves out
vi.mock('@mui/material/ButtonBase', async importOriginal => {
  const { default: ButtonBase } = await importOriginal<typeof import('@mui/material/ButtonBase')>();
  return {
    default: (props: { onClick: () => void; disabled?: boolean; children: unknown }) => {
      const flat = JSON.stringify(props.children, (key, value) => (key === '_owner' ? undefined : value)) ?? '';
      const message = flat.match(/"message":"([^"]+)"/)?.[1];
      if (message) state.clicks.set(message, { onClick: props.onClick, disabled: !!props.disabled });
      return <ButtonBase {...(props as object)} />;
    },
  };
});

const status = (errors: ValidationError[], isValid = true, countSectionErrors = true) =>
  renderToStaticMarkup(<SectionStatus label="Locations" validation={{ isValid, errors }} countSectionErrors={countSectionErrors} />);

describe('SectionStatus', () => {
  const LOAD = appFault('Failed to load schema: EDR 1.2 Locations', { section: 'Locations' });

  it('says a section the app couldn’t check wasn’t checked, rather than passing it', () => {
    const html = status([LOAD]);
    expect(words(html)).toBe('Locations not checked');
    expect(html).not.toContain('CheckCircle');
  });

  it('counts only the server’s problems beside one', () => {
    const problem: ValidationError = { message: '/features/0: must have id', section: 'Locations' };
    expect(words(status([LOAD, problem], false))).toBe('Locations 1 issue');
    expect(words(status([LOAD, { ...problem, severity: 'info' }]))).toBe('Locations not checked');
    // A section counted by what has no section of its own: "No schemas loaded" was the only thing it counted
    expect(words(status([appFault('No schemas loaded. Validation skipped.')], true, false))).toBe('Locations not checked');
  });

  it('passes a section with nothing found', () => {
    expect(words(status([]))).toBe('Locations');
    expect(status([])).toContain('CheckCircle');
  });
});

describe('FindingChip', () => {
  const chip = (error: Partial<ValidationError>) => words(renderToStaticMarkup(<FindingChip error={{ message: 'x', ...error }} />));

  it('names the server’s classes as Checks does, an error by its place alone', () => {
    expect(chip({})).toBe('');
    expect(chip({ severity: 'error' })).toBe('');
    expect(chip({ severity: 'warning' })).toBe('issue');
    expect(chip({ severity: 'info' })).toBe('note');
    expect(chip({ severity: 'pass' })).toBe('pass');
  });

  it('marks the app’s own notice as the app’s, whatever its severity', () => {
    expect(chip(appFault('+5 more errors not shown'))).toBe('the app\'s');
  });
});

describe('ValidationPopover', () => {
  const API = 'https://a.example/edr';
  const urls = { landingPage: `${API}/`, conformance: `${API}/conformance`, collections: `${API}/collections`, locations: `${API}/collections/c/locations`, openApi: `${API}/api` };
  const responses = { landingPage: { title: 'landing' }, conformance: { conformsTo: [] }, collections: { collections: [] }, locations: { features: [] }, openApi: { openapi: '3.0.3' } };
  const findings: ValidationError[] = [
    { message: 'schema conformance', section: 'Conformance' },
    { message: 'not a conformance class', section: 'conformance', severity: 'warning' },
    { message: 'schema landing', section: 'Landing Page' },
    { message: 'landing not at root', section: 'landing page' },
    { message: 'schema collections', section: 'Collections' },
    { message: 'collections link missing', section: 'data link' },
    { message: 'schema locations', section: 'Locations' },
    { message: 'schema openapi', section: 'OpenAPI' },
  ];
  const sent: CustomEvent[] = [];

  beforeEach(() => {
    state.clicks.clear();
    sent.length = 0;
    state.validation = { validationResult: { isValid: false, errors: findings }, endpointUrls: urls, rawResponses: responses };
  });
  afterEach(() => vi.unstubAllGlobals());

  // Renders it, then presses the finding with the message and says what it asked to open
  const press = (message: string) => {
    renderToStaticMarkup(<ValidationPopover />);
    const finding = state.clicks.get(message);
    expect(finding, message).toBeDefined();
    vi.stubGlobal('document', { dispatchEvent: (event: CustomEvent) => { sent.push(event); return true; } });
    vi.stubGlobal('CustomEvent', class { type: string; detail: unknown; constructor(type: string, init: { detail: unknown }) { this.type = type; this.detail = init.detail; } });
    finding!.onClick();
    return sent.at(-1)?.detail as { url: string; data: string; errors: ValidationError[] } | undefined;
  };

  it('opens the document a finding is about, whatever case its section is written in', () => {
    expect(press('not a conformance class')?.url).toBe(urls.conformance);
    expect(press('schema conformance')?.url).toBe(urls.conformance);
    expect(press('landing not at root')?.url).toBe(urls.landingPage);
    expect(press('schema landing')?.url).toBe(urls.landingPage);
    expect(press('schema collections')?.url).toBe(urls.collections);
    expect(press('collections link missing')?.url).toBe(urls.collections);
    expect(press('schema locations')?.url).toBe(urls.locations);
    expect(press('schema openapi')?.url).toBe(urls.openApi);
  });

  it('shows that document, with all the findings on it', () => {
    const opened = press('not a conformance class')!;
    expect(JSON.parse(opened.data)).toEqual(responses.conformance);
    expect(opened.errors.map(error => error.message)).toEqual(['schema conformance', 'not a conformance class']);
  });

  it('opens nothing for a finding whose document did not come, rather than another one', () => {
    state.validation = { ...state.validation, rawResponses: { ...responses, conformance: undefined } };
    expect(press('not a conformance class')).toBeUndefined();
    expect(state.clicks.get('not a conformance class')!.disabled).toBe(true);
    expect(state.clicks.get('schema collections')!.disabled).toBe(false);
  });
});
