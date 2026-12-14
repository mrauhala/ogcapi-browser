import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ServiceProvider, useService } from './ServiceContext';
import type { CustomService } from '../types/CustomService';
import type { AuthCredentials } from '../types/api';

type Seen = (AuthCredentials | undefined)[];
function Probe({ urls, onSeen }: { urls: string[]; onSeen: (seen: Seen) => void }) {
  const { getAuthCredentials } = useService();
  onSeen(urls.map(getAuthCredentials));
  return null;
}

// What the provider gives for each URL, with these services saved
function credentialsFor(customServices: CustomService[], urls: string[]): Seen {
  let seen: Seen = [];
  renderToStaticMarkup(
    <ServiceProvider customServices={customServices}>
      <Probe urls={urls} onSeen={value => { seen = value; }} />
    </ServiceProvider>
  );
  return seen;
}

const saved = (url: string, credentials: Partial<CustomService> = { bearerToken: 'DUMMY-TOKEN' }): CustomService =>
  ({ id: url, name: 'A', url, ...credentials });
const TOKEN = { bearerToken: 'DUMMY-TOKEN' };

describe('getAuthCredentials', () => {
  it("gives a saved service's credentials to its own API", () => {
    expect(credentialsFor([saved('https://api.a.test/edr')], [
      'https://api.a.test/edr',
      'https://api.a.test/edr/collections/c/locations?f=json',
    ])).toEqual([TOKEN, TOKEN]);
  });

  it('gives them to no other scheme, sibling path, host or text that only contains the URL', () => {
    expect(credentialsFor([saved('https://api.a.test/edr')], [
      'http://api.a.test/edr/collections',
      'https://api.a.test/edr-staging/collections',
      'https://api.a.test/edrx/collections',
      'https://other.b.test/edr/collections',
      'https://evil.test/p/https://api.a.test/edr',
      '',
    ])).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
  });

  it('gives those of a service saved without a scheme to nothing', () => {
    expect(credentialsFor([saved('api.a.test/edr')], [
      'https://evil.test/p/api.a.test/edr',
      'https://api.a.test/edr',
      'api.a.test/edr',
    ])).toEqual([undefined, undefined, undefined]);
  });

  it('sends one kind of credential: a custom header, then a token, a key, a user name', () => {
    const all = { customAuthHeader: 'Custom x', bearerToken: 'T', apiKey: 'K', apiKeyParam: 'key', username: 'u', password: 'p' };
    const url = 'https://api.a.test/edr';
    const kinds = [
      all,
      { ...all, customAuthHeader: undefined },
      { ...all, customAuthHeader: undefined, bearerToken: undefined },
      { username: 'u', password: 'p' },
      { username: 'u' },
    ].map(credentials => credentialsFor([saved(url, credentials)], [url])[0]);
    expect(kinds).toEqual([
      { customAuthHeader: 'Custom x' },
      { bearerToken: 'T' },
      { apiKey: 'K', apiKeyParam: 'key' },
      { username: 'u', password: 'p' },
      { username: 'u', password: '' },
    ]);
  });

  it('gives nothing for a service saved without credentials', () => {
    expect(credentialsFor([saved('https://api.a.test/edr', {})], ['https://api.a.test/edr'])).toEqual([undefined]);
  });

  it('gives each API the credentials of the service it is in', () => {
    const services = [saved('https://api.a.test/edr', { apiKey: 'A' }), saved('https://api.a.test/maps', { apiKey: 'M' })];
    expect(credentialsFor(services, ['https://api.a.test/maps/collections', 'https://api.a.test/edr/collections']))
      .toEqual([{ apiKey: 'M', apiKeyParam: undefined }, { apiKey: 'A', apiKeyParam: undefined }]);
  });
});
