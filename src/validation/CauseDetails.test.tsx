import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CauseDetails, { type DetailsView } from './CauseDetails';
import { words } from '../coverage/cellsTestData';
import { causesOf } from './causes';
import { harvestedFindings } from './__fixtures__/findings';

const fmi = causesOf(harvestedFindings('fmi'));
const geomet = causesOf(harvestedFindings('geomet'));
const values = fmi.find(cause => cause.where === '/extent/custom/*/values/*')!;
const open = () => {};

// Opening in Raw, or 'closed' where the document can't be opened
const render = (cause = values, initial: DetailsView = {}, opens: 'closed' | 'opens' = 'opens') =>
  renderToStaticMarkup(<CauseDetails cause={cause} initial={initial} onOpen={opens === 'opens' ? open : undefined} />);
const count = (html: string, text: string) => html.split(text).length - 1;
const POINTER = 'title="Open in Raw at this place"';
// Whether the button whose tag holds an attribute is disabled, each such button's in order
const disabled = (html: string, attribute: string) => html.split(attribute).slice(0, -1).map(before => {
  const tag = before.slice(before.lastIndexOf('<button'));
  return tag.includes('disabled=""');
});
const CHIP = 'aria-pressed=';

describe('an open cause', () => {
  it('FMI’s values: says what was found and expected, its first 8 collections and 5 places, and how to see them all', () => {
    const html = render();
    const text = words(html);
    expect(text).toContain('Found 180, 360, 720, 1440, 60 and 10 more (numbers) Expected a string or null Collections ecmwf 4 ecmwf_painepinta 3');
    expect(count(html, CHIP)).toBe(8);
    expect(count(html, 'aria-pressed="true"')).toBe(0);
    expect(text).toContain('+14 more');
    expect(count(html, POINTER)).toBe(5);
    expect(text).toContain('Show all 131 places');
    expect(text).toContain('Open in Raw');
  });

  it('gives each place its collection, its pointer from the entry, and the value found there', () => {
    const text = words(render());
    expect(text).toContain('Places ecmwf');
    // The pointer may break after each slash
    expect(text.split(' ').join('')).toContain('ecmwf/extent/custom/0/values/0180ecmwf/extent/custom/0/values/1360');
  });

  it('lists every collection on request', () => {
    const html = render(values, { everyCollection: true });
    expect(count(html, CHIP)).toBe(22);
    expect(words(html)).not.toContain('+14 more');
  });

  it('lists all places a page of 100 at a time, with no button to show them all', () => {
    const first = render(values, { all: true });
    expect(count(first, POINTER)).toBe(100);
    expect(words(first)).toContain('Places 1–100 of 131');
    expect(disabled(first, 'aria-label="Previous 100 places"')).toEqual([true]);
    expect(disabled(first, 'aria-label="Next 100 places"')).toEqual([false]);
    expect(words(first)).not.toContain('Show all');
    const second = render(values, { all: true, page: 1 });
    expect(count(second, POINTER)).toBe(31);
    expect(words(second)).toContain('Places 101–131 of 131');
    expect(disabled(second, 'aria-label="Next 100 places"')).toEqual([true]);
    expect(disabled(second, 'aria-label="Previous 100 places"')).toEqual([false]);
  });

  it('lists the places of the collection chosen, its chip pressed, and how to list every collection’s again', () => {
    const html = render(values, { all: true, collection: 'enfuser_helsinki_metropolitan' });
    expect(count(html, POINTER)).toBe(8);
    expect(count(html, 'aria-pressed="true"')).toBe(1);
    expect(words(html)).toContain('Places 1–8 of 8 in enfuser_helsinki_metropolitan All collections');
    expect(html).not.toContain('Next 100 places');
  });

  // As the Request pane shows a cause of a collection's entry
  describe('shown for one collection', () => {
    const here = (collection: string, initial: DetailsView = {}) => renderToStaticMarkup(<CauseDetails cause={values} initial={initial} onOpen={open} here={collection} />);

    it('lists its places first, its collection first among them, and shows all on request', () => {
      const html = here('ecmwf_painepinta');
      const text = words(html);
      expect(text).toContain('Collections ecmwf_painepinta 3 ecmwf 4');
      expect(count(html, CHIP)).toBe(8);
      expect(text).toContain('Places in ecmwf_painepinta ecmwf_painepinta');
      expect(count(html, POINTER)).toBe(3);
      expect(text.match(/Places in ecmwf_painepinta (.*) Show all/)?.[1].split(' ').filter(word => word === 'ecmwf_painepinta')).toHaveLength(3);
      expect(text).toContain('Show all 131 places');
    });

    it('lists the first 5 of more, saying how many there are', () => {
      const html = here('enfuser_helsinki_metropolitan');
      expect(count(html, POINTER)).toBe(5);
      expect(words(html)).toContain('Places 5 of 8 in enfuser_helsinki_metropolitan');
    });

    it('lists every collection’s once all are asked for', () => {
      const html = here('ecmwf_painepinta', { all: true });
      expect(count(html, POINTER)).toBe(100);
      expect(words(html)).toContain('Places 1–100 of 131');
      expect(words(html)).not.toContain('Show all');
    });

    it('needs no button to show all where all its places are here', () => {
      const one = causesOf(harvestedFindings('fmi').filter(finding => finding.collectionId === 'ecmwf')).find(cause => cause.where === '/extent/custom/*/values/*')!;
      const html = renderToStaticMarkup(<CauseDetails cause={one} onOpen={open} here="ecmwf" />);
      expect(count(html, POINTER)).toBe(4);
      expect(words(html)).toContain('Places in ecmwf');
      expect(words(html)).not.toContain('Show all');
    });
  });

  it('says how many places there are past the first 1,000 the cause keeps', () => {
    const many = causesOf(Array.from({ length: 1200 }, (_, i) => ({
      message: 'm', path: `/links/${i}/href`, section: 'Landing Page', schema: 'S', keyword: 'type', check: 'schema.type', member: 'object', data: i,
    })))[0];
    const text = words(render(many, { all: true, page: 9 }));
    expect(text).toContain('Places 901–1,000 of 1,000');
    expect(text).toContain('The first 1,000 of 1,200 places are listed');
  });

  it('GeoMet’s href: names the 3 schemas that found it, and its one place, with no collections', () => {
    const href = geomet[0];
    const html = render(href);
    const text = words(html);
    expect(text).toContain('Expected a string Found by OGC API Features Part 1 v1.0, OGC API Common Part 1: Core (v1.0) and OGC API Common Part 2: Collections (v1.0) · 3 findings at 1 place');
    expect(count(html, CHIP)).toBe(0);
    expect(count(html, POINTER)).toBe(1);
    expect(text).not.toContain('Show all');
  });

  it('GeoMet’s parameter types: says the findings folded in, and what was expected where the finding doesn’t say', () => {
    const types = geomet.find(cause => cause.where === '/paths/*/get/parameters/*/schema/type')!;
    const text = words(render(types));
    expect(text).toContain('Folded in 2 findings that only said another form the schema allows failed too');
    expect(text).not.toContain('Expected');
    expect(text).not.toContain('Found by');
    expect(text).toContain('Show all 100 places');
  });

  it('names the entry where the place is the entry itself, and says nothing found for a member missing', () => {
    const polytope = causesOf(harvestedFindings('polytope'));
    const missing = polytope.find(cause => cause.where === '' && cause.collections.size === 1)!;
    const text = words(render(missing));
    expect(text).not.toContain('Found');
    expect(text).toContain('Places local_grib_tiles its entry');
  });

  it('can’t open in Raw where its document can’t be opened', () => {
    const html = render(values, {}, 'closed');
    expect(disabled(html, '>Open in Raw<')).toEqual([true]);
    expect(disabled(html, POINTER)).toEqual([true, true, true, true, true]);
    expect(disabled(render(), '>Open in Raw<')).toEqual([false]);
    expect(disabled(render(), POINTER).every(off => !off)).toBe(true);
  });
});
