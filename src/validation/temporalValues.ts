// The forms EDR 1.0.1's and 1.1's schemas give a temporal extent's values in their own description and examples, where
// their format, date-time, allows only RFC 3339's date-time. The description: "either as a time range specified as start
// time / end time (e.g. 2017-11-14T09:00Z/2017-11-14T21:00Z) or as number of repetitions / start time / interval (e.g.
// R4/2017-11-14T21:00Z/PT3H)"; the examples add R12/2022-01-14T09:00Z/2022-01-15T09:00Z and 2020-11-12T12:15Z. EDR 1.2
// dropped the format.

export type TemporalValueForm = 'a repeating interval' | 'a start/end interval' | 'a time without seconds';

// A time as ISO 8601 writes one in its extended form, to the minute or finer, with Z or an offset
const TIME = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d(:[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
// A duration, PnYnMnWnDTnHnMnS, at least one of them, and one after T if there's a T
const DURATION = /^P(?!$)(?:\d+Y)?(?:\d+M)?(?:\d+W)?(?:\d+D)?(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d+)?S)?)?$/;
const REPETITIONS = /^R\d+$/;

// Whether it's a time, its day one its month has
function isTime(text: string): boolean {
  const match = TIME.exec(text);
  if (!match) return false;
  const [, year, month, day] = match;
  return Number(day) <= new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
}

const toTheMinute = (text: string) => isTime(text) && TIME.exec(text)![4] === undefined;

// The form a value is in, of those the schemas' description and examples give, or null for none
export function temporalValueForm(value: unknown): TemporalValueForm | null {
  if (typeof value !== 'string') return null;
  const parts = value.split('/');
  if (parts.length === 3) {
    const [repetitions, start, step] = parts;
    return REPETITIONS.test(repetitions) && isTime(start) && (DURATION.test(step) || isTime(step)) ? 'a repeating interval' : null;
  }
  if (parts.length === 2) return isTime(parts[0]) && isTime(parts[1]) ? 'a start/end interval' : null;
  return toTheMinute(value) ? 'a time without seconds' : null;
}
