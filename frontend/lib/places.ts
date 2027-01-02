import { useMemo, useState } from "react";
import { Alert } from "react-native";
import type { MapLocation } from "../components/LocationsMap";
import { getCheckLocation } from "./location";
import { Coordinates, MapFilterValues, NO_FILTERS, hasActiveFilters, matchesFilters } from "./mapFilters";

// A treasure's posts as map pins: one per store (or typed location), even when
// several posts were found at the same one, summarising those posts for the filters
export const placesFromPosts = (posts: any[]): MapLocation[] => {
  const byStore = new Map<string, MapLocation & { details: any }>();
  posts.forEach((post) => {
    const store = post.stores;
    if (!store && !post.location) return;
    const key = store?.id || post.location;
    const place = byStore.get(key) ?? {
      id: key,
      storeId: store?.id,
      title: store?.name || post.location,
      address: store?.address || post.location,
      lat: post.lat,
      lng: post.lng,
      details: { price: null, lastSeenAt: null, stockStatus: null, allSoldOut: true },
    };
    const details = place.details;

    if (post.price != null && (details.price == null || post.price < details.price)) {
      details.price = post.price;
    }
    // Last seen: the newer of when it was posted and when someone last confirmed it
    for (const date of [post.created_at, post.stock_status === "validated" ? post.stock_updated_at : null]) {
      if (date && (!details.lastSeenAt || date > details.lastSeenAt)) details.lastSeenAt = date;
    }
    // In stock if any post here is confirmed; sold out only if every post here is
    if (post.stock_status === "validated") details.stockStatus = "validated";
    if (post.stock_status !== "sold_out") details.allSoldOut = false;

    byStore.set(key, place);
  });

  return [...byStore.values()].map(({ details: { allSoldOut, ...details }, ...place }) => ({
    ...place,
    details: {
      ...details,
      stockStatus: details.stockStatus ?? (allSoldOut ? "sold_out" : null),
    },
  }));
};

// Filter state for a set of map pins. highlightedIds is null when no filter is on.
export const useMapFilters = (locations: MapLocation[]) => {
  const [filters, setFilters] = useState<MapFilterValues>(NO_FILTERS);
  const [userLocation, setUserLocation] = useState<Coordinates | null>(null);
  const [locating, setLocating] = useState(false);

  const highlightedIds = useMemo(() => {
    if (!hasActiveFilters(filters)) return null;
    return new Set(
      locations
        .filter((location) => matchesFilters(location, filters, userLocation))
        .map((location) => location.id)
    );
  }, [locations, filters, userLocation]);

  const changeFilters = async (next: MapFilterValues) => {
    setFilters(next);
    // Distance needs to know where the user is, so only ask once it's chosen
    if (next.distanceKm == null || userLocation) return;
    setLocating(true);
    const position = await getCheckLocation();
    setLocating(false);
    if (position) {
      setUserLocation({ lat: position.lat, lng: position.lng });
    } else {
      setFilters((current) => ({ ...current, distanceKm: null }));
      Alert.alert("Location needed", "Turn on location for this app to filter by distance.");
    }
  };

  return {
    filters,
    changeFilters,
    resetFilters: () => setFilters(NO_FILTERS),
    highlightedIds,
    locating,
  };
};
