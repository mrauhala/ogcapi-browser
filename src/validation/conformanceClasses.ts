import type { CheckedFinding } from '../types/api';
import type { CheckId } from './checks';
import { appFault } from './severity';

// The app picks its schemas by the conformance classes an API declares, …/spec/{standard}/{major.minor}/conf/{class}.
// A class it can't read under a standard it checks would leave that standard unchecked without a word, so each one is a
// finding. Only the form and the version are read, not the class's name.

// A standard the app checks, as SchemaValidator has it
export interface CheckedStandard {
  // Its segment after /spec/: ogcapi-edr-1
  id: string;
  // The versions whose classes the app knows: 1.0
  versions: string[];
  // Whether the app checked the API against it by a class declared, by assuming one as with no standard declared, or not
  checked: 'declared' | 'assumed' | 'none';
  // The version assumed, where one is
  assumedVersion?: string;
}

const TITLE = 'Unknown Conformance Class';
const SPEC = '/spec/';
const MAJOR_MINOR = /^\d+\.\d+$/;
const MAJOR_MINOR_PATCH = /^(\d+\.\d+)\.\d+$/;

// ogcapi-edr-1 as OGC API EDR Part 1, ogcapi-common-2 as OGC API Common Part 2
export function standardName(id: string): string {
  const match = /^ogcapi-(.+)-(\d+)$/.exec(id);
  if (!match) return id;
  const words = match[1].split('-').map(word => (word.length <= 3 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)));
  return `OGC API ${words.join(' ')} Part ${match[2]}`;
}

// v1.0, v1.1 and v1.2
const versionList = (versions: string[]) => {
  const named = [...versions].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(version => `v${version}`);
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}` : named.join('');
};

// What the class not being read left unchecked: nothing where another class of the standard brought its schemas
function leftUnchecked(standard: CheckedStandard, name: string): string {
  if (standard.checked === 'none') return ` So no ${name} schema checked this API.`;
  if (standard.checked === 'assumed') return ` So this API was checked against ${name} v${standard.assumedVersion}, assumed.`;
  return '';
}

const issue = (check: CheckId, message: string): CheckedFinding => ({ title: TITLE, check, message, type: 'unknown', section: 'conformance', severity: 'warning' });

export function conformanceClassFindings(conformsTo: readonly unknown[], standards: CheckedStandard[]): CheckedFinding[] {
  if (!Array.isArray(conformsTo)) return [];
  const byId = new Map(standards.map(standard => [standard.id, standard]));
  const findings: CheckedFinding[] = [];
  for (const uri of new Set(conformsTo)) {
    if (typeof uri !== 'string') continue;
    const at = uri.indexOf(SPEC);
    if (at < 0) continue;
    const [id, version = '', kind, ...rest] = uri.slice(at + SPEC.length).split('/');
    const standard = byId.get(id);
    if (!standard) continue;
    const name = standardName(id);
    // One class name after /conf/ or /req/, nothing after it
    const className = rest.length === 1 && rest[0] ? rest[0] : null;
    const then = leftUnchecked(standard, name);
    if (kind === 'conf' && className && MAJOR_MINOR.test(version)) {
      // A version the app doesn't have may be the app's to catch up with, not the server's fault
      if (!standard.versions.includes(version)) {
        findings.push(appFault(`"${uri}" names ${name} v${version}, which the app doesn't know: it checks ${versionList(standard.versions)}.${then}`, { title: TITLE, type: 'unknown', section: 'conformance', check: 'app.class-version' }));
      }
      continue;
    }
    const patch = MAJOR_MINOR_PATCH.exec(version);
    if (kind === 'conf' && className && patch) {
      findings.push(issue('conformance.class-version', `"${uri}" names version ${version}, but conformance classes carry only the major and minor version (a corrigendum keeps its version's classes), so v${version}'s ${className} is …/${id}/${patch[1]}/conf/${className}.${then}`));
    } else if (kind === 'req' && className && MAJOR_MINOR.test(version)) {
      findings.push(issue('conformance.class-kind', `"${uri}" is a requirements class (/req/), not a conformance class (/conf/), which is what conformsTo lists.${then}`));
    } else {
      findings.push(issue('conformance.class-uri', `"${uri}" isn't a conformance class: ${name}'s are …/${id}/{version}/conf/{class}.${then}`));
    }
  }
  return findings;
}
