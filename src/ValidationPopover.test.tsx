import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ValidationPopover, { FindingChip, SectionStatus } from './ValidationPopover';
import { words } from './coverage/cellsTestData';
import type { ValidationError } from './types/api';
import { appFault, notChecked } from './validation/severity';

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

const status = (errors: ValidationError[], isValid = true, findings: ValidationError[] = errors) =>
  renderToStaticMarkup(<SectionStatus label="Locations" validation={{ isValid, errors }} findings={findings} />);

const RED = 'color:#d32f2f';
const ORANGE = 'color:#ed6c02';

describe('SectionStatus', () => {
  const LOAD = appFault('Failed to load schema: EDR 1.2 Locations', { section: 'Locations' });

  it('says a section the app couldn’t check wasn’t checked, rather than passing it', () => {
    const html = status([LOAD]);
    expect(words(html)).toBe('Locations not checked');
    expect(html).not.toContain('CheckCircle');
    // One with no section of its own, as "No schemas loaded" is
    expect(words(status([appFault('No schemas loaded. Validation skipped.')]))).toBe('Locations not checked');
  });

  it('says a section whose check threw wasn’t checked, as a load reports it', () => {
    const crashed = notChecked('The landing page', new Error('schema blew up'), { section: 'landing page', type: 'unknown' });
    const html = renderToStaticMarkup(<SectionStatus label="Landing Page" validation={{ isValid: true, errors: [crashed] }} findings={[crashed]} />);
    expect(words(html)).toBe('Landing Page not checked');
    expect(html).not.toContain('CheckCircle');
  });

  it('counts only the server’s problems beside one', () => {
    const problem: ValidationError = { message: '/features/0: must have id', section: 'Locations', severity: 'warning' };
    expect(words(status([LOAD, problem], false))).toBe('Locations 1 issue');
    expect(words(status([LOAD, { ...problem, severity: 'info' }]))).toBe('Locations not checked');
  });

  it('is red only where one is an error, and says so, orange for issues alone', () => {
    const issue: ValidationError = { message: 'w', section: 'Locations', severity: 'warning' };
    const error: ValidationError = { message: 'e', section: 'Locations' };
    const issues = status([issue, issue], false);
    expect(words(issues)).toBe('Locations 2 issues');
    expect(issues).toContain(ORANGE);
    expect(issues).not.toContain(RED);
    const errors = status([error, issue], false);
    expect(words(errors)).toBe('Locations 1 error · 1 issue');
    expect(errors).toContain(RED);
    expect(errors).not.toContain(ORANGE);
    expect(words(status([error], false))).toBe('Locations 1 error');
  });

  it('says a count, not "not checked", where the app couldn’t check the schema but a problem was found', () => {
    const error: ValidationError = { message: 'e', section: 'Locations' };
    const html = status([LOAD], true, [LOAD, error]);
    expect(words(html)).toBe('Locations 1 error');
    expect(html).toContain(RED);
  });

  it('counts every finding about its document, its links’ too, so no ✓ stands beside a count', () => {
    // The landing page's schema found nothing, but the load read the page from the root as given
    const link: ValidationError = { message: 'not at {root}/', section: 'landing page', severity: 'error' };
    const html = renderToStaticMarkup(<SectionStatus label="Landing Page" validation={{ isValid: true, errors: null }} findings={[link]} />);
    expect(words(html)).toBe('Landing Page 1 error');
    expect(html).not.toContain('CheckCircle');
    expect(html).toContain(RED);
  });

  it('counts what went wrong where the section never came, as a load that failed has none', () => {
    const blocked: ValidationError = { message: 'CORS', section: 'conformance', type: 'cors', severity: 'warning' };
    expect(words(renderToStaticMarkup(<SectionStatus label="Conformance" findings={[blocked]} />))).toBe('Conformance 1 issue');
    expect(words(renderToStaticMarkup(<SectionStatus label="Conformance" findings={[]} />))).toBe('Conformance');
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

  describe('counts', () => {
    const many = (count: number, finding: ValidationError) => Array.from({ length: count }, (_, i) => ({ ...finding, message: `${finding.message} ${i}` }));
    // FMI's: errors and issues in the collections, two issues in the API definition, and notes
    const fmi: ValidationError[] = [
      ...many(175, { message: 'must be string,null', section: 'Collections', severity: 'error' }),
      ...many(329, { message: 'repeating interval', section: 'Collections', severity: 'warning' }),
      ...many(50, { message: 'a note', section: 'Collections', severity: 'info' }),
      ...many(2, { message: 'bbox optional', section: 'OpenAPI', severity: 'warning' }),
    ];
    const section = (isValid: boolean) => ({ isValid, errors: null });
    const sections = { landingPageValidation: section(true), collectionsValidation: section(false), conformanceValidation: section(true), openApiValidation: section(false) };
    const render = (errors: ValidationError[], more: object = {}) => {
      state.validation = { validationResult: { isValid: false, errors, schemaCount: 1, ...sections, ...more }, endpointUrls: urls, rawResponses: responses };
      return renderToStaticMarkup(<ValidationPopover />);
    };
    // The badge's classes and what it says
    const badgeOf = (html: string) => html.match(/class="(MuiBadge-badge[^"]*)"[^>]*>([^<]*)</)!.slice(1);

    it('has the badge say the whole count, red where one is an error', () => {
      const [classes, number] = badgeOf(render(fmi));
      expect(number).toBe('506');
      expect(classes).toContain('MuiBadge-colorError');
      expect(classes).not.toContain('MuiBadge-invisible');
    });

    it('has the badge orange for issues alone, and hidden with none', () => {
      const [classes, number] = badgeOf(render(fmi.filter(finding => finding.severity !== 'error')));
      expect(number).toBe('331');
      expect(classes).toContain('MuiBadge-colorWarning');
      expect(badgeOf(render(fmi.filter(finding => finding.severity === 'info')))[0]).toContain('MuiBadge-invisible');
    });

    it('says the same count at its head, in the same words', () => {
      expect(words(render(fmi))).toContain('Validation Results (175 errors · 331 issues)');
      expect(words(render(fmi.filter(finding => finding.severity !== 'error')))).toContain('Validation Results (331 issues)');
    });

    it('gives every row its count, as the API definition’s has it, which add up to the head’s', () => {
      const text = words(render(fmi));
      expect(text).toContain('Landing Page Collections 175 errors · 329 issues Conformance API definition (OpenAPI) 2 issues');
      // A link's finding counts on the row of the document it's about
      const linked = words(render([...fmi, { message: 'not at {root}/', section: 'landing page', severity: 'error' }, { message: 'linked as data', section: 'conformance', severity: 'warning' }]));
      expect(linked).toContain('Validation Results (176 errors · 332 issues)');
      expect(linked).toContain('Landing Page 1 error Collections 175 errors · 329 issues Conformance 1 issue API definition (OpenAPI) 2 issues');
    });

    it('counts a request that failed on the row of the document it was for, as the strip does', () => {
      const blocked = words(render([{ message: 'conformance blocked by CORS', section: 'conformance', type: 'cors', severity: 'warning' }], { conformanceValidation: undefined }));
      expect(blocked).toContain('Validation Results (1 issue)');
      expect(blocked).toContain('Conformance 1 issue');
    });
  });

  it('opens nothing for a finding whose document did not come, rather than another one', () => {
    state.validation = { ...state.validation, rawResponses: { ...responses, conformance: undefined } };
    expect(press('not a conformance class')).toBeUndefined();
    expect(state.clicks.get('not a conformance class')!.disabled).toBe(true);
    expect(state.clicks.get('schema collections')!.disabled).toBe(false);
  });
});
