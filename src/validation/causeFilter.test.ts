import { describe, expect, it } from 'vitest';
import { causesOf } from './causes';
import { filterCauses, filterWords, isFiltered, NO_FILTER, toggled } from './causeFilter';
import { notChecked } from './severity';
import { harvestedFindings } from './__fixtures__/findings';

describe('the popover’s filter', () => {
  const fmi = causesOf(harvestedFindings('fmi'));
  const kinds = (filter: Parameters<typeof filterCauses>[1]) => filterCauses(fmi, filter).map(cause => cause.severity);

  it('lets every cause through unfiltered', () => {
    expect(filterCauses(fmi, NO_FILTER)).toEqual(fmi);
    expect(isFiltered(NO_FILTER)).toBe(false);
  });

  it('keeps the causes of one kind', () => {
    expect(kinds({ severity: 'error', document: null })).toEqual(['error', 'error']);
    expect(kinds({ severity: 'warning', document: null })).toEqual(['warning', 'warning', 'warning', 'warning', 'warning']);
    expect(kinds({ severity: 'info', document: null })).toHaveLength(5);
  });

  it('keeps a document’s causes, a collection’s entry counted in the list’s', () => {
    expect(filterCauses(fmi, { severity: null, document: 'openApi' }).map(cause => cause.document)).toEqual(['openApi', 'openApi']);
    // Its entries' field checks' 2 among them
    expect(filterCauses(fmi, { severity: null, document: 'collections' })).toHaveLength(10);
    expect(filterCauses(fmi, { severity: null, document: 'landingPage' })).toEqual([]);
  });

  it('keeps what both let through', () => {
    expect(kinds({ severity: 'warning', document: 'collections' })).toEqual(['warning', 'warning', 'warning']);
    expect(kinds({ severity: 'error', document: 'openApi' })).toEqual([]);
  });

  it('leaves the app’s own out of a kind, but keeps them in their document', () => {
    const causes = causesOf([notChecked('The landing page', new Error('boom'), { section: 'landing page' }), { message: 'm', section: 'landing page' }]);
    expect(filterCauses(causes, { severity: 'error', document: null }).map(cause => cause.severity)).toEqual(['error']);
    expect(filterCauses(causes, { severity: null, document: 'landingPage' }).map(cause => cause.severity)).toEqual(['app', 'error']);
  });

  it('chooses a part on a press, and clears it on the next, leaving the other part', () => {
    const errors = toggled(NO_FILTER, { severity: 'error' });
    expect(errors).toEqual({ severity: 'error', document: null });
    expect(toggled(errors, { severity: 'warning' })).toEqual({ severity: 'warning', document: null });
    const both = toggled(errors, { document: 'collections' });
    expect(both).toEqual({ severity: 'error', document: 'collections' });
    expect(toggled(both, { severity: 'error' })).toEqual({ severity: null, document: 'collections' });
    expect(toggled(both, { document: 'collections' })).toEqual(errors);
    expect(isFiltered(both)).toBe(true);
  });

  it('says what it shows', () => {
    expect(filterWords({ severity: 'error', document: null }, null, 2, 10)).toBe('2 of 10 causes: errors');
    expect(filterWords({ severity: 'warning', document: 'collections' }, 'Collections', 1, 10)).toBe('1 of 10 causes: issues in Collections');
    expect(filterWords({ severity: null, document: 'openApi' }, 'API definition', 2, 10)).toBe('2 of 10 causes: in API definition');
    expect(filterWords({ severity: 'error', document: 'openApi' }, 'API definition', 0, 10)).toBe('No errors in API definition');
    expect(filterWords({ severity: null, document: 'landingPage' }, 'Landing page', 0, 1)).toBe('Nothing in Landing page');
  });
});
