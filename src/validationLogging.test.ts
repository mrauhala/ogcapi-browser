import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SchemaValidator from './SchemaValidator';

describe('checking an API', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('logs nothing to the console while it checks, as findings are shown in the app', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(join('public', url), 'utf8')));
    const validator = SchemaValidator.getInstance();
    await validator.loadSchemaBasedOnConformance(['http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core']);
    const result = await validator.validateLandingPage({ links: 'not an array' });
    await validator.validateCollections({ collections: [{ id: 1 }, 'x'] });
    await validator.validateConformance({ conformsTo: 5 });
    expect(result).toBeDefined();
    expect(log).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
