import { describe, expect, it } from 'vitest';
import { findingMessage, findingPath } from './findingText';
import type { ValidationError } from './types/api';

// As Raw's bar says a flagged line's findings
describe('findingPath and findingMessage', () => {
  it('say a finding grouped over an array’s items once, at the path they share', () => {
    const grouped: ValidationError = { path: '/features/0/properties', message: "/features/*/properties: must have required property 'label' (10 of 10 features)", severity: 'error' };
    expect(findingPath(grouped)).toBe('/features/*/properties');
    expect(findingMessage(grouped)).toBe("must have required property 'label' (10 of 10 features)");
  });

  it('leave just the colon out of a finding at the root, and keep a message that doesn’t start with its path whole', () => {
    expect(findingMessage({ path: 'root', message: ': must match' })).toBe('must match');
    expect(findingMessage({ path: '/a', message: 'odd: really' })).toBe('odd: really');
    expect(findingMessage({ path: '/ranges/t', message: '/ranges/t: must be number' })).toBe('must be number');
  });

  it('keep its own path for a finding whose message starts with another', () => {
    const elsewhere: ValidationError = { path: '/features/0/properties', message: '/features/*/geometry: must be object', severity: 'error' };
    expect(findingPath(elsewhere)).toBe('/features/0/properties');
    expect(findingMessage(elsewhere)).toBe('/features/*/geometry: must be object');
    // An item's place has to be an index for a * to stand for it
    expect(findingPath({ path: '/features/a/properties', message: '/features/*/properties: x' })).toBe('/features/a/properties');
    expect(findingPath({ path: '/features/0', message: '/features/*/properties: x' })).toBe('/features/0');
    expect(findingPath({ path: '/features/0/properties', message: '/features/*: x' })).toBe('/features/0/properties');
    expect(findingPath({ path: '/features//properties', message: '/features/*/properties: x' })).toBe('/features//properties');
    expect(findingPath({ path: '/features/0/properties', message: 'no path here' })).toBe('/features/0/properties');
    expect(findingPath({ path: '/ranges/t', message: '/ranges/t: must be number' })).toBe('/ranges/t');
    expect(findingPath({ message: '/features/*/properties: x' })).toBeUndefined();
  });
});
