import { describe, expect, it } from 'vitest';
import { inCredentialScope } from './credentialScope';

const EDR = 'https://api.a.test/edr';

describe('inCredentialScope', () => {
  it.each([
    ['the API itself', 'https://api.a.test/edr'],
    ['the API with a slash', 'https://api.a.test/edr/'],
    ['a path below it, with a query', 'https://api.a.test/edr/collections/c/locations?f=json&api-key=x'],
    ['its host in capitals', 'https://API.A.TEST/edr/collections'],
    ['its default port written', 'https://api.a.test:443/edr/collections'],
  ])('covers %s', (_, url) => {
    expect(inCredentialScope(url, EDR)).toBe(true);
  });

  it.each([
    ['another scheme', 'http://api.a.test/edr/collections'],
    ['another port', 'https://api.a.test:8443/edr/collections'],
    ['another host', 'https://other.b.test/edr/collections'],
    ['a subdomain', 'https://x.api.a.test/edr/collections'],
    ['a sibling path', 'https://api.a.test/edr-staging/collections'],
    ['a longer name', 'https://api.a.test/edrx'],
    ['the parent path', 'https://api.a.test/'],
    ['a path that has it further in', 'https://api.a.test/p/edr/collections'],
    ['another host whose path holds the URL', 'https://evil.test/p/https://api.a.test/edr'],
    ['a URL that does not parse', 'api.a.test/edr/collections'],
    ['no URL', ''],
  ])('leaves out %s', (_, url) => {
    expect(inCredentialScope(url, EDR)).toBe(false);
  });

  it('takes a saved URL with or without its slashes the same', () => {
    for (const saved of ['https://api.a.test/edr', 'https://api.a.test/edr/', 'https://api.a.test/edr//']) {
      expect([
        inCredentialScope('https://api.a.test/edr', saved),
        inCredentialScope('https://api.a.test/edr/', saved),
        inCredentialScope('https://api.a.test/edr/collections', saved),
        inCredentialScope('https://api.a.test/edr-x', saved),
      ]).toEqual([true, true, true, false]);
    }
  });

  it('takes a default port, written or not, as the same', () => {
    expect(inCredentialScope('https://api.a.test/edr', 'https://api.a.test:443/edr')).toBe(true);
    expect(inCredentialScope('http://api.a.test:80/edr', 'http://api.a.test/edr')).toBe(true);
    expect(inCredentialScope('http://api.a.test:443/edr', 'https://api.a.test/edr')).toBe(false);
    expect(inCredentialScope('http://localhost:8000/edr', 'http://localhost/edr')).toBe(false);
    expect(inCredentialScope('http://localhost:8000/edr/x', 'http://localhost:8000/edr')).toBe(true);
  });

  it('covers the whole origin for a service saved at its root', () => {
    for (const saved of ['https://api.a.test', 'https://api.a.test/']) {
      expect([
        inCredentialScope('https://api.a.test', saved),
        inCredentialScope('https://api.a.test/any/other/api', saved),
        inCredentialScope('http://api.a.test/any', saved),
        inCredentialScope('https://api.a.test.evil/any', saved),
      ]).toEqual([true, true, false, false]);
    }
  });

  it("goes by a saved URL's path, not its query or fragment", () => {
    expect(inCredentialScope('https://api.a.test/edr/collections', 'https://api.a.test/edr?f=json#top')).toBe(true);
    expect(inCredentialScope('https://api.a.test/other', 'https://api.a.test/edr?f=json')).toBe(false);
  });

  it.each([
    ['without a scheme', 'api.a.test/edr', 'https://evil.test/p/api.a.test/edr'],
    ['without a scheme, for the host it names', 'api.a.test/edr', 'https://api.a.test/edr'],
    ['as a path', '/edr', 'https://api.a.test/edr'],
    ['with another scheme', 'ftp://api.a.test/edr', 'ftp://api.a.test/edr/collections'],
    ['as a file', 'file:///edr', 'file:///edr/collections'],
    ['empty', '', 'https://api.a.test/edr'],
  ])('covers nothing for a service saved %s', (_, saved, url) => {
    expect(inCredentialScope(url, saved)).toBe(false);
  });
});
