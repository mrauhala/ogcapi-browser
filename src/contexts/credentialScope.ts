import { isSendableUrl } from '../query/requestUrl';

// Whether a saved service's credentials go with a request to this URL. Only to the service URL's own origin
// (scheme, host and port, a default port written or not), and to its path or below it: /edr covers /edr and
// /edr/collections, not /edr-test. A service URL that is a host alone covers the whole host. One the app can't
// send to, because it isn't an http or https URL, covers nothing.
export function inCredentialScope(requestUrl: string, serviceUrl: string): boolean {
  if (!isSendableUrl(requestUrl) || !isSendableUrl(serviceUrl)) return false;
  const request = new URL(requestUrl);
  const service = new URL(serviceUrl);
  const path = service.pathname.replace(/\/+$/, '');
  return request.origin === service.origin && (request.pathname === path || request.pathname.startsWith(`${path}/`));
}
