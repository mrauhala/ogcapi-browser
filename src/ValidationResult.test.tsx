import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ValidationResults from './ValidationResult';
import type { ValidationError, ValidationResult } from './types/api';
import { words } from './coverage/cellsTestData';
import { notChecked } from './validation/severity';

const count = (text: string, part: string) => text.split(part).length - 1;

const note: ValidationError = { message: 'R80 is a repeating interval', severity: 'info', section: 'Collections', schema: 'EDR 1.0' };
const error: ValidationError = { message: 'no id', section: 'Collections', schema: 'EDR 1.0' };
const render = (validation: Partial<ValidationResult>, expanded = false) =>
  renderToStaticMarkup(<ValidationResults validation={{ isValid: true, errors: null, schemaCount: 1, ...validation }} expanded={expanded} />);

describe('ValidationResults', () => {
  it('shows each of a section’s findings as it’s rated, and one that isn’t rated as a warning', () => {
    const unrated: ValidationError = { message: 'CORS blocked', type: 'cors', section: 'conformance' };
    const html = render({
      collectionsValidation: { isValid: true, errors: [note], schemaResults: [{ schema: 'EDR 1.0', isValid: true }] },
      conformanceValidation: { isValid: false, errors: [unrated] },
    });
    // The status around them, an API that's valid, and the note
    expect(count(html, 'MuiAlert-colorInfo')).toBe(2);
    expect(words(html)).toContain('R80 is a repeating interval');
    expect(count(html, 'MuiAlert-colorWarning')).toBe(1);
    expect(words(html)).toContain('CORS blocked');
  });

  it('says why a section whose check threw wasn’t checked, without calling it valid', () => {
    const crashed = notChecked('The list of collections', new Error('schema blew up'), { section: 'collections', type: 'unknown' });
    const html = render({ errors: [crashed], collectionsValidation: { isValid: true, errors: [crashed] } });
    expect(words(html)).toContain("Collections The list of collections couldn't be checked: schema blew up");
    expect(words(html)).not.toMatch(/Collections\s*Valid/);
  });

  it('marks the notes among the differences listed, and counts what isn’t shown as more, not as errors', () => {
    const errors = [error, note, ...Array.from({ length: 10 }, (_, i) => ({ ...error, message: `error ${i}` }))];
    const text = words(render({ isValid: false, errors }, true));
    expect(text).toContain('[EDR 1.0] no id');
    expect(text).toContain('[EDR 1.0] Note: R80 is a repeating interval');
    expect(count(text, 'Note:')).toBe(1);
    expect(text).toContain('...and 2 more');
    expect(text).not.toContain('more errors');
  });
});
