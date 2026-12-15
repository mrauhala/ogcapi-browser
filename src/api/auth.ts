import type { AxiosRequestConfig } from 'axios';
import type { AuthCredentials } from '../types/api';

// The credential saved for a URL, if it's in a saved service's scope. Looked up for each URL requested, not once for the
// API: an API's documents can link to any host, and a credential is only for its own service
export type CredentialsFor = (url: string) => AuthCredentials | undefined;
export const noCredentials: CredentialsFor = () => undefined;

// Helper function to create axios config with basic auth if credentials are provided
export function getAxiosConfig(auth?: AuthCredentials, signal?: AbortSignal): AxiosRequestConfig {
  const config: AxiosRequestConfig = {};

  if (signal) {
    config.signal = signal;
  }

  if (auth) {
    // Custom Authorization header (takes precedence over all)
    if (auth.customAuthHeader) {
      config.headers = {
        'Authorization': auth.customAuthHeader
      };
    }
    // Bearer token authentication
    else if (auth.bearerToken) {
      config.headers = {
        'Authorization': `Bearer ${auth.bearerToken}`
      };
    }
    // Basic authentication
    else if (auth.username) {
      config.auth = {
        username: auth.username,
        password: auth.password || ''
      };
    }
  }

  return config;
}

// Helper function to add API key to URL if provided
export function addApiKeyToUrl(url: string, auth?: AuthCredentials): string {
  if (auth && auth.apiKey) {
    const urlObj = new URL(url);
    const paramName = auth.apiKeyParam || 'api-key';
    urlObj.searchParams.set(paramName, auth.apiKey);
    return urlObj.toString();
  }
  return url;
}
