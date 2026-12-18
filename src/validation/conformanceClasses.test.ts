import { describe, expect, it } from 'vitest';
import { conformanceClassFindings, standardName, type CheckedStandard } from './conformanceClasses';

const EDR = (checked: CheckedStandard['checked'] = 'declared', assumedVersion?: string): CheckedStandard =>
  ({ id: 'ogcapi-edr-1', versions: ['1.2', '1.1', '1.0'], checked, ...(assumedVersion ? { assumedVersion } : {}) });
const COMMON1 = (checked: CheckedStandard['checked'] = 'declared'): CheckedStandard => ({ id: 'ogcapi-common-1', versions: ['1.0'], checked });

const OGC = 'http://www.opengis.net/spec';
const messages = (conformsTo: unknown[], standards: CheckedStandard[]) =>
  conformanceClassFindings(conformsTo, standards).map(finding => `${finding.severity}${finding.source ? `/${finding.source}` : ''}: ${finding.message}`);

describe('standardName', () => {
  it('names a standard by its segment', () => {
    expect(standardName('ogcapi-edr-1')).toBe('OGC API EDR Part 1');
    expect(standardName('ogcapi-common-2')).toBe('OGC API Common Part 2');
    expect(standardName('ogcapi-features-1')).toBe('OGC API Features Part 1');
    expect(standardName('something-else')).toBe('something-else');
  });
});

describe('conformanceClassFindings', () => {
  it('finds nothing in classes it can read, of known versions, by http or https', () => {
    const conformsTo = [`${OGC}/ogcapi-edr-1/1.0/conf/core`, 'https://www.opengis.net/spec/ogcapi-edr-1/1.2/conf/collections', `${OGC}/ogcapi-common-1/1.0/conf/landing-page`];
    expect(conformanceClassFindings(conformsTo, [EDR(), COMMON1()])).toEqual([]);
  });

  it('leaves alone what isn’t under a standard the app checks', () => {
    const conformsTo = [`${OGC}/ogcapi-tiles-1/1.0.1/conf/core`, `${OGC}/ogcapi-edr-2/1.0/req/pubsub`, 'http://example.com/my/own/class', 'http://www.opengis.net/doc/IS/ogcapi-edr-1/1.0.1'];
    expect(conformanceClassFindings(conformsTo, [EDR(), COMMON1()])).toEqual([]);
  });

  it('makes an issue of a class in the wrong form, as KNMI’s Common Part 1 core, and says its schemas didn’t check the API', () => {
    const uri = `${OGC}/ogcapi-common-1/1.0.conf/core`;
    expect(conformanceClassFindings([uri, `${OGC}/ogcapi-edr-1/1.0/conf/core`], [EDR(), COMMON1('none')])).toEqual([{
      title: 'Unknown Conformance Class',
      check: 'conformance.class-uri',
      message: `"${uri}" isn't a conformance class: OGC API Common Part 1's are …/ogcapi-common-1/{version}/conf/{class}. So no OGC API Common Part 1 schema checked this API.`,
      type: 'unknown',
      section: 'conformance',
      severity: 'warning',
    }]);
  });

  it('reads a trailing slash, a missing class or another word for conf as the wrong form', () => {
    expect(messages([`${OGC}/ogcapi-edr-1/1.2/conf/core/`, `${OGC}/ogcapi-edr-1/1.2/conf/`, `${OGC}/ogcapi-edr-1/1.2`, `${OGC}/ogcapi-edr-1/1.2/conformance/core`, `${OGC}/ogcapi-edr-1`], [EDR()])).toEqual([
      `warning: "${OGC}/ogcapi-edr-1/1.2/conf/core/" isn't a conformance class: OGC API EDR Part 1's are …/ogcapi-edr-1/{version}/conf/{class}.`,
      `warning: "${OGC}/ogcapi-edr-1/1.2/conf/" isn't a conformance class: OGC API EDR Part 1's are …/ogcapi-edr-1/{version}/conf/{class}.`,
      `warning: "${OGC}/ogcapi-edr-1/1.2" isn't a conformance class: OGC API EDR Part 1's are …/ogcapi-edr-1/{version}/conf/{class}.`,
      `warning: "${OGC}/ogcapi-edr-1/1.2/conformance/core" isn't a conformance class: OGC API EDR Part 1's are …/ogcapi-edr-1/{version}/conf/{class}.`,
      `warning: "${OGC}/ogcapi-edr-1" isn't a conformance class: OGC API EDR Part 1's are …/ogcapi-edr-1/{version}/conf/{class}.`,
    ]);
  });

  it('makes an issue of a corrigendum’s version, naming the class it keeps', () => {
    expect(messages([`${OGC}/ogcapi-edr-1/1.0.1/conf/core`], [EDR('none')])).toEqual([
      `warning: "${OGC}/ogcapi-edr-1/1.0.1/conf/core" names version 1.0.1, but conformance classes carry only the major and minor version (a corrigendum keeps its version's classes), so v1.0.1's core is …/ogcapi-edr-1/1.0/conf/core. So no OGC API EDR Part 1 schema checked this API.`,
    ]);
  });

  it('says what was assumed where nothing the app reads was declared', () => {
    expect(messages([`${OGC}/ogcapi-edr-1/1.0.1/conf/core`], [EDR('assumed', '1.1')])).toEqual([
      `warning: "${OGC}/ogcapi-edr-1/1.0.1/conf/core" names version 1.0.1, but conformance classes carry only the major and minor version (a corrigendum keeps its version's classes), so v1.0.1's core is …/ogcapi-edr-1/1.0/conf/core. So this API was checked against OGC API EDR Part 1 v1.1, assumed.`,
    ]);
  });

  it('makes an issue of a requirements class, as Polytope’s /req/oas31, without more where the standard was checked', () => {
    const uri = 'https://www.opengis.net/spec/ogcapi-edr-1/1.2/req/oas31';
    expect(messages([uri], [EDR()])).toEqual([
      `warning: "${uri}" is a requirements class (/req/), not a conformance class (/conf/), which is what conformsTo lists.`,
    ]);
  });

  it('gives a version the app doesn’t know as its own notice, not counted against the server', () => {
    expect(messages([`${OGC}/ogcapi-edr-1/1.3/conf/core`], [EDR('none')])).toEqual([
      `info/app: "${OGC}/ogcapi-edr-1/1.3/conf/core" names OGC API EDR Part 1 v1.3, which the app doesn't know: it checks v1.0, v1.1 and v1.2. So no OGC API EDR Part 1 schema checked this API.`,
    ]);
    expect(messages([`${OGC}/ogcapi-common-1/2.0/conf/core`], [COMMON1()])).toEqual([
      `info/app: "${OGC}/ogcapi-common-1/2.0/conf/core" names OGC API Common Part 1 v2.0, which the app doesn't know: it checks v1.0.`,
    ]);
  });

  it('says each class once, however often it’s declared, and skips what isn’t a string', () => {
    const uri = `${OGC}/ogcapi-common-1/1.0.conf/core`;
    expect(conformanceClassFindings([uri, uri, 42, null], [COMMON1()])).toHaveLength(1);
    expect(conformanceClassFindings('not a list' as unknown as unknown[], [COMMON1()])).toEqual([]);
  });
});
