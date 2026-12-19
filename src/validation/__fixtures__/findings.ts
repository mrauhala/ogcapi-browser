import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
import type { ValidationError } from '../../types/api';

// What the app found loading five real APIs on 2026-12-19, as the badge counts it: getCollections, then the API
// definition's structure and its lint, merged as OpenApiContext merges them. Trimmed to the fields grouping by cause
// reads, the values found cut at 300 characters, and gzipped to keep the repo small
export const HARVESTS = {
  fmi: 'https://opendata.fmi.fi/edr',
  geomet: 'https://api.weather.gc.ca',
  meteocore: 'https://meteocore.app.meteo.fi/edr/',
  knmi: 'https://geoservices.knmi.nl/edr/',
  polytope: 'https://polytope-edr.lumi.apps.dte.destination-earth.eu/',
} as const;

export type HarvestName = keyof typeof HARVESTS;

export function harvestedFindings(name: HarvestName): ValidationError[] {
  return JSON.parse(gunzipSync(readFileSync(new URL(`./${name}-findings.json.gz`, import.meta.url))).toString('utf8')).findings;
}
