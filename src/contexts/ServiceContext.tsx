import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { CustomService } from '../types/CustomService';
import { AuthCredentials } from '../DataRetrievalAPI';
import type { ResolvedLink } from '../types/api';
import { inCredentialScope } from './credentialScope';

interface ServiceContextValue {
  customServices: CustomService[];
  getAuthCredentials: (url: string) => AuthCredentials | undefined;
  // The loaded API's links to its OpenAPI document (service-desc), best first: OpenApiProvider reads the first that
  // loads. Here rather than in ApiContext because of the order of the providers: loading resets the query builder,
  // which uses the document through OpenApiProvider.
  serviceDescLinks: readonly ResolvedLink[];
  setServiceDescLinks: (links: readonly ResolvedLink[]) => void;
}

const NO_LINKS: readonly ResolvedLink[] = [];

const ServiceContext = createContext<ServiceContextValue | null>(null);

interface ServiceProviderProps {
  children: ReactNode;
  customServices: CustomService[];
}

export function ServiceProvider({ children, customServices }: ServiceProviderProps) {
  const [serviceDescLinks, setServiceDescLinks] = useState<readonly ResolvedLink[]>(NO_LINKS);
  const getAuthCredentials = useMemo(() => {
    return (url: string): AuthCredentials | undefined => {
      const service = customServices.find(s => inCredentialScope(url, s.url));
      if (service) {
        if (service.customAuthHeader) {
          return { customAuthHeader: service.customAuthHeader };
        } else if (service.bearerToken) {
          return { bearerToken: service.bearerToken };
        } else if (service.apiKey) {
          return { apiKey: service.apiKey, apiKeyParam: service.apiKeyParam };
        } else if (service.username) {
          return { username: service.username, password: service.password || '' };
        }
      }
      return undefined;
    };
  }, [customServices]);

  const value = useMemo(() => ({
    customServices,
    getAuthCredentials,
    serviceDescLinks,
    setServiceDescLinks,
  }), [customServices, getAuthCredentials, serviceDescLinks]);

  return (
    <ServiceContext.Provider value={value}>
      {children}
    </ServiceContext.Provider>
  );
}

export function useService() {
  const context = useContext(ServiceContext);
  if (!context) {
    throw new Error('useService must be used within a ServiceProvider');
  }
  return context;
}
