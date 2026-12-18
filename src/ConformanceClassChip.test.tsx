import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ConformanceClassChip from './ConformanceClassChip';

const render = (url: string) => renderToStaticMarkup(<ConformanceClassChip url={url} label="EDR Core" />);

describe('ConformanceClassChip', () => {
  it('links an http(s) class to its page, in a new tab', () => {
    const html = render('http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core');
    expect(html).toContain('<a ');
    expect(html).toContain('href="http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('OpenInNew');
    expect(html).toContain('EDR Core');
  });

  it('is named by its readable name, with the URI as its description rather than its name', () => {
    const html = render('http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core');
    expect(html).not.toContain('aria-label=');
    expect(html).toContain('title="http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core"');
  });

  it('links a class whose URI is written in capitals or with spaces around it, trimmed', () => {
    expect(render('HTTPS://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core')).toContain('<a ');
    const html = render('  http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core ');
    expect(html).toContain('<a ');
    expect(html).toContain('href="http://www.opengis.net/spec/ogcapi-edr-1/1.1/conf/core"');
  });

  it.each(['urn:ogc:def:conf:core', 'javascript:alert(1)', 'ftp://example.com/x', 'javascript:fetch("http://example.com")'])('leaves %s as plain text', (url) => {
    const html = render(url);
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('href');
    expect(html).not.toContain('OpenInNew');
    expect(html).toContain('EDR Core');
  });
});
