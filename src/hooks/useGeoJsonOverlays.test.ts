import { describe, expect, it } from 'vitest';
import { geoJsonViewUrl } from './useGeoJsonOverlays';

describe('geoJsonViewUrl', () => {
  const BBOX = '19,59,32,70';

  it("asks for the view's box, after any query the link has", () => {
    expect(geoJsonViewUrl({ url: 'https://api.test/a/items' }, BBOX)).toBe(`https://api.test/a/items?bbox=${BBOX}&limit=2000`);
    expect(geoJsonViewUrl({ url: 'https://api.test/a/items?f=json' }, BBOX)).toBe(`https://api.test/a/items?f=json&bbox=${BBOX}&limit=2000`);
  });

  it('puts the API key in encoded, under its parameter', () => {
    const url = new URL(geoJsonViewUrl({ url: 'https://api.test/a/items', apiKey: 'k&y=1 #2', apiKeyParam: 'token' }, BBOX));
    expect(url.searchParams.get('token')).toBe('k&y=1 #2');
    expect(url.searchParams.get('bbox')).toBe(BBOX);
    expect(url.searchParams.get('limit')).toBe('2000');
    expect(url.searchParams.get('y')).toBeNull();
    expect(url.hash).toBe('');
  });

  it('as api-key where no parameter is named', () => {
    expect(new URL(geoJsonViewUrl({ url: 'https://api.test/a/items', apiKey: 'DUMMYKEY1234' }, BBOX)).searchParams.get('api-key')).toBe('DUMMYKEY1234');
  });
});
