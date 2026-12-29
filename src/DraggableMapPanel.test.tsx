import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import DraggableMapPanel from './DraggableMapPanel';
import { words } from './coverage/cellsTestData';
import type { Collection, ValidationResult } from './types/api';
import { harvestedResult } from './validation/__fixtures__/findings';

const state = vi.hoisted(() => ({ validation: {} as unknown }));
vi.mock('./contexts/ValidationContext', () => ({ useValidation: () => ({ validationResult: state.validation }) }));

const render = (id: string, validation: ValidationResult) => {
  state.validation = validation;
  return words(renderToStaticMarkup(<DraggableMapPanel collection={{ id, title: id.toUpperCase(), links: [] } as unknown as Collection} />));
};

describe('DraggableMapPanel', () => {
  it('has the row’s status line, counted by cause', () => {
    expect(render('ecmwf', harvestedResult('fmi'))).toContain('2 errors · 3 issues ECMWF');
    expect(render('ecmwf', harvestedResult('meteocore'))).toContain('No faults found ECMWF');
  });

  it('has none before the list is checked', () => {
    expect(render('ecmwf', { isValid: true, errors: null })).not.toMatch(/fault|error|issue/);
  });
});
