import { describe, expect, it } from 'vitest';
import { COMMON2_UNPUBLISHED, EDR, FEATURES1, RECORDS1 } from '../standards';
import type { ValidationError } from '../types/api';
import { agreementFindings, listingEntryOf } from './collectionAgreement';
// Vedur's (IMO's) EDR 1.1 API, https://api.vedur.is/weather/rodeo, fetched 2026-12-18 with a generic User-Agent:
// /collections/10min and /collections with its 10min entry only, each with parameter_names cut to two and the custom
// extents' values to three. The two differ in one thing, the rel of the link to the collection
import document from './__fixtures__/vedur-collection-10min.json';
import listing from './__fixtures__/vedur-collections-10min.json';

const API = 'https://api.vedur.is/weather/rodeo';
const CONTEXT = { id: '10min', standard: 'edr' as const, documentUrl: `${API}/collections/10min`, listingUrl: `${API}/collections` };
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const copy = <T,>(value: T): T => structuredClone(value);
const entry = (): Json => copy(listing.collections[0]);
const said = (findings: ValidationError[]) => findings.map(finding => [finding.severity, finding.message]);

describe('listingEntryOf', () => {
  const text = JSON.stringify(listing);
  it('finds a collection’s entry by its id', () => {
    expect(listingEntryOf(text, '10min')).toEqual(listing.collections[0]);
  });

  it('says the list has no such collection, apart from there being no list to read', () => {
    expect(listingEntryOf(text, 'hour')).toBeNull();
    for (const nothing of [undefined, null, '', 'not json', '{"links":[]}']) expect(listingEntryOf(nothing, '10min')).toBeUndefined();
  });
});

describe('agreementFindings', () => {
  it('notes Vedur’s link to the collection, data in the list and self here, under Common Part 2, and passes the rest', () => {
    const findings = agreementFindings(document, entry(), CONTEXT);
    expect(said(findings)).toEqual([
      ['info', 'links: the list\'s data link to "https://api.vedur.is/weather/rodeo/collections/10min" isn\'t here (this has it as self).'],
      ['pass', 'id, title, description, extent: the same as in the list.'],
      ['pass', 'data_queries, crs, output_formats, parameter_names: the same as in the list too.'],
    ]);
    expect(findings.map(finding => finding.rule)).toEqual([COMMON2_UNPUBLISHED.descriptionSuccessC, EDR.collectionSuccessC, undefined]);
    expect(findings[0].path).toBe('/links');
    expect(findings.every(finding => finding.source === 'listing')).toBe(true);
  });

  it('makes an error of what EDR asks to be the same, naming where it differs and what each has', () => {
    const here = copy(document) as Json;
    here.title = 'Ten minutes';
    here.extent.temporal.interval[0][1] = '2026-12-18T08:00:00Z';
    const findings = agreementFindings(here, entry(), CONTEXT);
    const errors = findings.filter(finding => finding.severity === 'error');
    expect(said(errors)).toEqual([
      ['error', 'title: the list has "IMO EDR 10 minute observations", this has "Ten minutes".'],
      ['error', 'extent at /temporal/interval/0/1: the list has "2026-12-18T07:00:00Z", this has "2026-12-18T08:00:00Z". If the data changed after the API was loaded, reload it and send this again.'],
    ]);
    expect(errors.map(error => [error.path, error.rule])).toEqual([['/title', EDR.collectionSuccessC], ['/extent/temporal/interval/0/1', EDR.collectionSuccessC]]);
    expect(said(findings.filter(finding => finding.severity === 'pass'))[0]).toEqual(['pass', 'id, description: the same as in the list.']);
  });

  it('makes an error of what EDR asks to be the same where only this gives it, however deep within', () => {
    const listed = entry();
    delete listed.description;
    const here = copy(document) as Json;
    here.description = 'Ten-minute observations';
    here.extent.vertical = { interval: [['0', '10']], vrs: 'height' };
    const errors = agreementFindings(here, listed, CONTEXT).filter(finding => finding.severity === 'error');
    expect(errors.map(error => [error.path, error.message])).toEqual([
      ['/extent/vertical', 'extent at /vertical: the list has nothing, this has {"interval":[["0","10"]],"vrs":"height"}. If the data changed after the API was loaded, reload it and send this again.'],
      ['/description', 'description: the list has nothing, this has "Ten-minute observations".'],
    ]);
  });

  it('notes anything else that differs, under Common Part 2, as EDR doesn’t ask it', () => {
    const here = copy(document) as Json;
    here.output_formats = ['CoverageJSON', 'GeoJSON'];
    const findings = agreementFindings(here, entry(), CONTEXT);
    expect(findings.find(finding => finding.message.startsWith('output_formats'))).toEqual({
      message: 'output_formats: the list has ["CoverageJSON"], this has ["CoverageJSON","GeoJSON"].',
      severity: 'info', path: '/output_formats', rule: COMMON2_UNPUBLISHED.descriptionSuccessC, source: 'listing', check: 'listing.field', member: 'output_formats',
    });
  });

  it('says what the list leaves out and this gives, as more for a document to give, and what it leaves out that the list gives', () => {
    const here = copy(document) as Json;
    here.keywords = ['weather'];
    delete here.crs;
    const findings = agreementFindings(here, entry(), CONTEXT);
    expect(said(findings).filter(([severity]) => severity === 'info')).toEqual([
      ['info', 'crs: the list has ["WGS84"], this has nothing.'],
      ['info', expect.stringContaining('links:')],
      ['info', 'Only here, not in the list: keywords. A collection\'s own document may give more than its entry in the list.'],
    ]);
    // Where this has nothing, the finding has no line
    expect(findings.find(finding => finding.message.startsWith('crs'))?.path).toBeUndefined();
  });

  it('holds a Features collection to id, title, description, extent, itemType and the list’s links, under Features 1', () => {
    const listed = { id: 'obs', title: 'Obs', itemType: 'feature', links: [{ href: 'collections/obs/items', rel: 'items' }] };
    const asSaid = (here: Json) => agreementFindings(here, listed, { ...CONTEXT, id: 'obs', standard: 'features', listingUrl: 'https://a.example/collections', documentUrl: 'https://a.example/collections/obs' });
    // The same link, written from where each is
    const same = asSaid({ ...listed, links: [{ href: 'obs/items', rel: 'items' }, { href: '', rel: 'self' }] });
    expect(said(same)).toEqual([['pass', 'id, title, description, extent, itemType, links: the same as in the list.']]);
    expect(same[0].rule).toBe(FEATURES1.collectionSuccessB);
    const differing = asSaid({ id: 'obs', title: 'Obs', links: [] });
    expect(said(differing)).toEqual([
      ['error', 'itemType: the list has "feature", this has nothing.'],
      ['error', 'links: the list\'s items link to "collections/obs/items" isn\'t here.'],
      ['pass', 'id, title, description, extent: the same as in the list.'],
    ]);
    expect(differing.map(finding => finding.rule)).toEqual([FEATURES1.collectionSuccessB, FEATURES1.collectionSuccessB, FEATURES1.collectionSuccessB]);
  });

  it('cites Records through Features 1 for a catalog', () => {
    const findings = agreementFindings({ id: 'c', title: 'B' }, { id: 'c', title: 'A' }, { ...CONTEXT, id: 'c', standard: 'records' });
    expect(findings[0]).toMatchObject({ severity: 'error', rule: [RECORDS1.featuresApi, FEATURES1.collectionSuccessB] });
  });

  it('holds nothing to a published rule where the standard asks none, as Maps', () => {
    const findings = agreementFindings({ id: 'm', title: 'B' }, { id: 'm', title: 'A' }, { ...CONTEXT, id: 'm', standard: 'maps' });
    expect(said(findings)).toEqual([['info', 'title: the list has "A", this has "B".'], ['pass', 'id: the same as in the list.']]);
    expect(findings.map(finding => finding.rule)).toEqual([COMMON2_UNPUBLISHED.descriptionSuccessC, undefined]);
  });

  it('says there’s nothing to compare with where the list has no such collection, and nothing of a document that isn’t one', () => {
    expect(said(agreementFindings(document, null, CONTEXT))).toEqual([['info', 'The list of collections has no collection "10min", so there\'s nothing to compare this with.']]);
    expect(agreementFindings([document], entry(), CONTEXT)).toEqual([]);
  });
});
