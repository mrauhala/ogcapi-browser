import { createContext, useContext, useEffect, useState, type ReactNode, type SetStateAction } from 'react';
import type { CapturedResponse } from '../api/capture';
import { useService } from './ServiceContext';
import { useCollection } from './CollectionContext';
import { useValidation } from './ValidationContext';
import { capturedOfFailure, loadFirstServiceDescription, passedOverFinding, unavailable, withPassedOver, type ServiceDescription } from '../validation/openapi/loadServiceDescription';
import { buildOperationIndex, type OperationIndex } from '../validation/openapi/operationIndex';
import { uncheckedDefinition, validateOpenApiStructure, withOpenApiValidation } from '../validation/openapi/validateStructure';
import { lintOpenApiForEdr } from '../validation/openapi/lintEdr';
import { isProblem } from '../validation/severity';
import type { ValidationResult } from '../types/api';

// The service's API definition (service-desc): loaded and indexed for checking requests, then
// validated (OpenAPI schema + EDR consistency) into the "API definition" validation section. Of the landing page's
// links, the first that loads
export interface OpenApiState {
  status: 'none' | 'loading' | 'ready' | 'error';
  // The link read from, or tried first while loading and where none loaded
  url: string | null;
  description: ServiceDescription | null;
  index: OperationIndex | null;
  error: string | null;
  // What its request got back, also when that wasn't a document
  captured: CapturedResponse | null;
}

const NONE: OpenApiState = { status: 'none', url: null, description: null, index: null, error: null, captured: null };

const OpenApiContext = createContext<OpenApiState>(NONE);

type OpenApiSection = NonNullable<ValidationResult['openApiValidation']>;

function mergeSection(setValidationResult: (update: SetStateAction<ValidationResult>) => void, section: OpenApiSection) {
  setValidationResult(prev => withOpenApiValidation(prev, section));
}

const whenIdle = (callback: () => void): (() => void) => {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(callback, { timeout: 2000 });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(callback, 0);
  return () => window.clearTimeout(handle);
};

export function OpenApiProvider({ children }: { children: ReactNode }) {
  const { serviceDescLinks, getAuthCredentials } = useService();
  const { collections } = useCollection();
  const { setValidationResult, setEndpointUrls, setRawResponses } = useValidation();
  const [state, setState] = useState<OpenApiState>(NONE);

  // Load and index the description whenever the service's service-desc links change: the first that loads, and each
  // passed over before it said as the landing page's. Where none loads, the first one's failure
  useEffect(() => {
    if (serviceDescLinks.length === 0) {
      setState(NONE);
      return;
    }
    let cancelled = false;
    const first = serviceDescLinks[0].href;
    setState({ ...NONE, status: 'loading', url: first });
    loadFirstServiceDescription(serviceDescLinks, getAuthCredentials)
      .then(({ link, description, passedOver }) => {
        if (cancelled) return;
        setState({ status: 'ready', url: link.href, description, index: buildOperationIndex(description), error: null, captured: description.captured });
        const passed = passedOver.flatMap(skipped => passedOverFinding(skipped, link, serviceDescLinks.length) ?? []);
        setValidationResult(prev => withPassedOver(prev, passed));
      })
      .catch(error => {
        if (cancelled) return;
        setState({ ...NONE, status: 'error', url: first, error: error instanceof Error ? error.message : String(error), captured: capturedOfFailure(error) });
        const problem = unavailable(error);
        mergeSection(setValidationResult, { isValid: !isProblem(problem), errors: [problem], schemaResults: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [serviceDescLinks, getAuthCredentials, setValidationResult]);

  // Validate it once the collections it should describe are loaded, without blocking the UI
  useEffect(() => {
    const { description, index } = state;
    if (state.status !== 'ready' || !description || !index || collections.length === 0) return;
    let cancelled = false;
    const cancelIdle = whenIdle(() => {
      validateOpenApiStructure(description.doc)
        .then(structure => {
          if (cancelled) return;
          const lint = lintOpenApiForEdr(index, description.doc, collections);
          const errors = [...structure.errors, ...lint];
          mergeSection(setValidationResult, {
            isValid: !errors.some(isProblem),
            errors: errors.length > 0 ? errors : null,
            schemaResults: [
              { schema: structure.schemaName, isValid: !structure.errors.some(isProblem) },
              { schema: 'EDR consistency', isValid: !lint.some(isProblem) },
            ],
          });
          setEndpointUrls(prev => ({ ...prev, openApi: description.url }));
          setRawResponses(prev => ({ ...prev, openApi: description.doc }));
        })
        .catch(error => {
          console.error('API definition validation failed:', error);
          if (cancelled) return;
          // A check that couldn't run says so, rather than looking as if it's still running. It's the app's own fault
          mergeSection(setValidationResult, {
            isValid: true,
            errors: [uncheckedDefinition(error)],
            schemaResults: [],
          });
        });
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [state, collections, setValidationResult, setEndpointUrls, setRawResponses]);

  return <OpenApiContext.Provider value={state}>{children}</OpenApiContext.Provider>;
}

export function useOpenApi(): OpenApiState {
  return useContext(OpenApiContext);
}
