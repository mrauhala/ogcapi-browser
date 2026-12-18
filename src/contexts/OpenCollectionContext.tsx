import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { executeLocationQuery, getLocationQueryUrl, hasLocationQuery, locationsFailure } from '../DataRetrievalAPI';
import { collectionUrlOf, extentsOf, geoJsonLayersOf, withLocationsValidation, withoutLocationsValidation } from '../collections/openingCollection';
import type { Collection, LocationQueryResult } from '../types/api';
import { detectEdrVersion } from '../standards';
import { locationsSchemaFor, validateLocationsResponse } from '../validation/locationsValidator';
import { useApi } from './ApiContext';
import { useCollection } from './CollectionContext';
import { useGeoJsonLayers } from './GeoJsonLayerContext';
import { useMapInteraction } from './MapInteractionContext';
import { useQueryBuilder } from './QueryBuilderContext';
import { useService } from './ServiceContext';
import { useValidation } from './ValidationContext';

// How the open collection's locations list stands: none to load, on its way, in (as locationFeatures), or failed, with
// why: the status the server answered with, or no response
export interface LocationsLoad {
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
}

const NO_LOCATIONS: LocationsLoad = { status: 'idle', error: null };

interface OpenCollectionContextValue {
  // Opening the open one again does nothing. Resolves once its locations are in, which a request being
  // opened waits for. The collection itself, not its ID: an API under test can repeat or leave those out
  openCollection: (collection: Collection) => Promise<void>;
  closeCollection: () => void;
  // Back to the open collection itself, with no query chosen, as its URL asks
  leaveQuery: () => void;
  // A new number per open, so that what's shown for a collection can start afresh
  openSerial: number;
  locations: LocationsLoad;
  // Asks for the open collection's locations again, as after a failure
  retryLocations: () => void;
}

const OpenCollectionContext = createContext<OpenCollectionContextValue | null>(null);

// Opening and closing a collection, for everything that can: the list, a link, the palette, the keyboard, the buttons
export function OpenCollectionProvider({ children }: { children: ReactNode }) {
  const { selectedCollection, setSelectedCollection, setSelectedFeature, setCollectionUrl, setSelectedCollectionExtents, setLocationFeatures } = useCollection();
  const { geoJsonLayers, setGeoJsonLayers } = useGeoJsonLayers();
  const { setClickedCoords, setDataQuery } = useMapInteraction();
  const { getAuthCredentials } = useService();
  const { apiUrl, conformsTo } = useApi();
  const { setValidationResult, setEndpointUrls, setRawResponses } = useValidation();
  const { datetime, resetQueryState, selectDataQuery } = useQueryBuilder();

  const [openSerial, setOpenSerial] = useState(0);
  const [locations, setLocations] = useState<LocationsLoad>(NO_LOCATIONS);

  // What's open by now, for a response that arrives after the app has moved on. Also follows a new API
  // being loaded, which closes it without coming through here.
  const openRef = useRef<Collection | null>(selectedCollection);
  useEffect(() => {
    openRef.current = selectedCollection;
  }, [selectedCollection]);

  // Its locations and what they were found to be are only the open collection's
  const clearLocations = useCallback(() => {
    setLocationFeatures(null);
    setLocations(NO_LOCATIONS);
    setValidationResult(withoutLocationsValidation);
    setEndpointUrls(prev => ({ ...prev, locations: undefined }));
    setRawResponses(prev => ({ ...prev, locations: undefined }));
  }, [setLocationFeatures, setValidationResult, setEndpointUrls, setRawResponses]);

  // A collection's locations, if it has a locations query, and what they're found to be. A list that doesn't come says
  // why, rather than looking empty
  const loadLocations = useCallback(async (collection: Collection) => {
    const locationsUrl = hasLocationQuery(collection) ? getLocationQueryUrl(collection) : null;
    if (!locationsUrl) return;
    setLocations({ status: 'loading', error: null });
    let list: LocationQueryResult;
    try {
      // The server names where its locations are, which needn't be the API's own host
      list = await executeLocationQuery(locationsUrl, getAuthCredentials(locationsUrl));
    } catch (error) {
      console.error('Error executing location query:', error);
      if (openRef.current === collection) setLocations({ status: 'error', error: locationsFailure(error) });
      return;
    }
    if (openRef.current !== collection) return;
    setLocationFeatures(list.features);
    setLocations({ status: 'ready', error: null });

    // Doesn't hold anything up
    const edrVersion = detectEdrVersion(conformsTo);
    if (edrVersion) {
      // EDR's own GeoJSON if the API declares that class, a GeoJSON FeatureCollection if not
      const schema = locationsSchemaFor(conformsTo, edrVersion);
      validateLocationsResponse(list, schema).then(validation => {
        if (openRef.current !== collection) return;
        setValidationResult(prev => withLocationsValidation(prev, validation, schema.name));
        setEndpointUrls(prev => ({ ...prev, locations: locationsUrl }));
        setRawResponses(prev => ({ ...prev, locations: list }));
      });
    }
  }, [conformsTo, getAuthCredentials, setLocationFeatures, setValidationResult, setEndpointUrls, setRawResponses]);

  const openCollection = useCallback(async (collection: Collection) => {
    if (openRef.current === collection) return;
    openRef.current = collection;

    setOpenSerial(serial => serial + 1);
    setSelectedCollection(collection);
    setSelectedFeature(null);
    setGeoJsonLayers(geoJsonLayersOf(collection, datetime, getAuthCredentials));
    setCollectionUrl(collectionUrlOf(collection, apiUrl));
    resetQueryState();
    setClickedCoords([]);
    setDataQuery('');
    setSelectedCollectionExtents(extentsOf(collection));
    clearLocations();

    await loadLocations(collection);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl, datetime, loadLocations]);

  // The same request again, for the collection still open
  const retryLocations = useCallback(() => {
    if (openRef.current) void loadLocations(openRef.current);
  }, [loadLocations]);

  const closeCollection = useCallback(() => {
    openRef.current = null;
    setSelectedCollection(null);
    setSelectedFeature(null);
    setGeoJsonLayers([]);
    setCollectionUrl('');
    resetQueryState();
    setClickedCoords([]);
    // The map's prompts and drawing tools follow this, and with nothing open there's nothing to draw for
    setDataQuery('');
    setSelectedCollectionExtents(null);
    clearLocations();
  }, [setSelectedCollection, setSelectedFeature, setGeoJsonLayers, setCollectionUrl, resetQueryState, setClickedCoords, setDataQuery, setSelectedCollectionExtents, clearLocations]);

  // The form has no URL of its own without a query, so the collection's goes in, as on opening it. The form's
  // values stay for the next query.
  const leaveQuery = useCallback(() => {
    if (!selectedCollection) return;
    selectDataQuery(selectedCollection, '');
    setCollectionUrl(collectionUrlOf(selectedCollection, apiUrl));
  }, [selectedCollection, selectDataQuery, setCollectionUrl, apiUrl]);

  // The layers follow the time chosen
  useEffect(() => {
    if (!selectedCollection || geoJsonLayers.length === 0) return;
    setGeoJsonLayers(geoJsonLayersOf(selectedCollection, datetime, getAuthCredentials, geoJsonLayers));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datetime]);

  const value = useMemo(() => ({ openCollection, closeCollection, leaveQuery, openSerial, locations, retryLocations }), [openCollection, closeCollection, leaveQuery, openSerial, locations, retryLocations]);
  return <OpenCollectionContext.Provider value={value}>{children}</OpenCollectionContext.Provider>;
}

export function useOpenCollection() {
  const context = useContext(OpenCollectionContext);
  if (!context) throw new Error('useOpenCollection must be used within an OpenCollectionProvider');
  return context;
}
