import { useApi } from '../contexts/ApiContext';
import { useService } from '../contexts/ServiceContext';
import systemServices from '../config/services.json';
import type { ServiceDefinition } from '../types/ServiceType';

const typedSystemServices = systemServices as ServiceDefinition[];

// What the loaded API is called, as the top bar and its checks name it: its name in the app's list of services or the
// user's, else the title its landing page gives
export function useApiName(): string | null {
  const { customServices } = useService();
  const { apiUrl, title } = useApi();
  return typedSystemServices.find(service => service.url === apiUrl)?.label ?? customServices.find(service => service.url === apiUrl)?.name ?? title;
}
