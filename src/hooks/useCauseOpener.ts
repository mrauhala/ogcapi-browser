import { useApi } from '../contexts/ApiContext';
import { useOpenApi } from '../contexts/OpenApiContext';
import { useValidation } from '../contexts/ValidationContext';
import { documentOf } from '../overview/apiResources';
import type { Place } from '../types/api';
import type { Cause } from '../validation/causes';
import { canOpen, causeSource, openInRaw, type SourceInputs } from '../validation/openCause';

// What opens a cause's document in Raw, its places marked, at the place asked for or else its first. Undefined where
// the document can't be opened: it didn't come, or no load has it
export type CauseOpener = (cause: Cause) => ((at?: Place) => void) | undefined;

// Each cause's opener, from what the load brought back. Once opened, what was opened from may close (after)
export function useCauseOpener(after?: () => void): CauseOpener {
  const { validationResult, endpointUrls, rawResponses } = useValidation();
  const { captured } = useApi();
  const openApi = useOpenApi();
  // Its text is written out only once it's opened
  const sources: SourceInputs = { captured: captured ?? {}, openApi: openApi.captured ?? null, urls: endpointUrls ?? {}, responses: rawResponses ?? {}, validation: validationResult };
  return cause => {
    const about = documentOf(cause);
    if (!canOpen(about, sources)) return undefined;
    return at => {
      const source = causeSource(about, sources);
      if (!source) return;
      openInRaw(cause, source, at);
      after?.();
    };
  };
}

// What opens a cause shown for one collection: at a place there, or at its first, with that collection's places marked
// (here, the cause as the collection has it); at a place elsewhere, reached by showing all, with all of them (whole)
export function openerHere(openerOf: CauseOpener, whole: Cause, here: Cause, collectionId: string): ((at?: Place) => void) | undefined {
  const all = openerOf(whole);
  const mine = openerOf(here);
  if (!all || !mine) return all;
  return at => (at === undefined || at.collectionId === collectionId ? mine(at) : all(at));
}
