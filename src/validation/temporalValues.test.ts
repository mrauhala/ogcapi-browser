import { describe, expect, it } from 'vitest';
import { temporalValueForm } from './temporalValues';

describe('temporalValueForm: the forms EDR 1.0.1’s and 1.1’s schemas give temporal values in', () => {
  it('reads a repeating interval with a step or an end, as the description and examples give it', () => {
    expect(temporalValueForm('R80/2026-12-10T18:00:00Z/PT1H')).toBe('a repeating interval');
    expect(temporalValueForm('R4/2017-11-14T21:00Z/PT3H')).toBe('a repeating interval');
    expect(temporalValueForm('R12/2022-01-14T09:00Z/2022-01-15T09:00Z')).toBe('a repeating interval');
    expect(temporalValueForm('R254209/1991-01-01T00:00:00Z/P1Y')).toBe('a repeating interval');
    expect(temporalValueForm('R20/2026-12-10T18:00:00.5+02:00/P1DT12H')).toBe('a repeating interval');
    expect(temporalValueForm('R2/2026-12-10T18:00Z/P2W')).toBe('a repeating interval');
  });

  it('reads a start/end interval', () => {
    expect(temporalValueForm('2017-11-14T09:00Z/2017-11-14T21:00Z')).toBe('a start/end interval');
    expect(temporalValueForm('2017-11-14T09:00:00Z/2017-11-14T21:00:00Z')).toBe('a start/end interval');
  });

  it('reads a time to the minute, as the examples write them', () => {
    expect(temporalValueForm('2020-11-12T12:15Z')).toBe('a time without seconds');
    expect(temporalValueForm('2020-11-12T12:15+02:00')).toBe('a time without seconds');
  });

  it('reads nothing else as one of them', () => {
    for (const value of [
      'yesterday', '', '2026-12-10', '2026-12-10 18:00Z', '2026-12-10T18:00', '2026-02-30T18:00Z', '2026-13-01T18:00Z',
      '2026-12-10T24:00Z', '2026-12-10T18:00:00Z', // with seconds, a date-time already: its fault is something else
      'R/2026-12-10T18:00Z/PT1H', 'Rx/2026-12-10T18:00Z/PT1H', 'R5/2026-12-10T18:00Z/1H', 'R5/2026-12-10T18:00Z/P',
      'R5/2026-12-10T18:00Z/PT', 'R5/2026-12-10T18:00Z/P1DT', 'R5/PT1H/2026-12-10T18:00Z', '2026-12-10T18:00Z/PT1H',
      '2026-12-10T18:00Z/..', '2026-12-10T18:00Z,2026-12-10T19:00Z', 'R5/2026-12-10T18:00Z/PT1H/x',
    ]) {
      expect(temporalValueForm(value), value).toBeNull();
    }
    expect(temporalValueForm(null)).toBeNull();
    expect(temporalValueForm(42)).toBeNull();
  });
});
