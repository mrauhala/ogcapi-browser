import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchQueryables, getQueryablesUrl, hasQueryablesLink } from './queryables';
import type { AuthCredentials, Collection } from '../types/api';

const API = 'https://api.test/features';
const KEY: AuthCredentials = { apiKey: 'DUMMYKEY1234', apiKeyParam: 'api-key' };
const BEARER: AuthCredentials = { bearerToken: 'DUMMY-TOKEN' };
// As the API is saved: its own URLs only
const savedFor = (auth: AuthCredentials) => (url: string) => (url.startsWith(`${API}/`) ? auth : undefined);
// Each test its own link, since answers are kept for a while by URL
const linkedAt = (href: string) => ({ id: 'c', links: [{ rel: 'http://www.opengis.net/def/rel/ogc/1.0/queryables', href }] }) as unknown as Collection;
const SCHEMA = { type: 'object', properties: { name: { type: 'string', title: 'Name' }, ref: { $ref: '#/x' }, size: { type: 'integer' } } };

// What each request carried
const answering = () => {
  const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: SCHEMA });
  return () => get.mock.calls.map(([url, config]) => [String(url), (config?.headers as Record<string, string> | undefined)?.Authorization ?? null]);
};

afterEach(() => vi.restoreAllMocks());

describe('getQueryablesUrl', () => {
  it('is the link with a queryables rel, and none without one', () => {
    expect(getQueryablesUrl(linkedAt(`${API}/collections/c/queryables`))).toBe(`${API}/collections/c/queryables`);
    expect(hasQueryablesLink({ id: 'c', links: [{ rel: 'items', href: `${API}/collections/c/items` }] } as unknown as Collection)).toBe(false);
  });
});

describe('fetchQueryables', () => {
  it("asks for the API's own queryables with the credential saved for them", async () => {
    let sent = answering();
    expect(await fetchQueryables(linkedAt(`${API}/collections/one/queryables`), savedFor(KEY))).toEqual({
      properties: [{ name: 'name', type: 'string', title: 'Name' }, { name: 'size', type: 'integer' }],
    });
    expect(sent()).toEqual([[`${API}/collections/one/queryables?api-key=DUMMYKEY1234`, null]]);
    vi.restoreAllMocks();
    sent = answering();
    await fetchQueryables(linkedAt(`${API}/collections/two/queryables`), savedFor(BEARER));
    expect(sent()).toEqual([[`${API}/collections/two/queryables`, 'Bearer DUMMY-TOKEN']]);
  });

  it('asks for queryables on another host without it', async () => {
    let sent = answering();
    await fetchQueryables(linkedAt('https://other.test/one/queryables'), savedFor(KEY));
    expect(sent()).toEqual([['https://other.test/one/queryables', null]]);
    vi.restoreAllMocks();
    sent = answering();
    await fetchQueryables(linkedAt('https://other.test/two/queryables'), savedFor(BEARER));
    expect(sent()).toEqual([['https://other.test/two/queryables', null]]);
  });

  it('asks with no credential where none is given', async () => {
    const sent = answering();
    await fetchQueryables(linkedAt(`${API}/collections/three/queryables`));
    expect(sent()).toEqual([[`${API}/collections/three/queryables`, null]]);
  });
});
