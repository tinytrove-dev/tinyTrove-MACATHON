import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  Pressable,
  Image,
  ScrollView,
  ActivityIndicator,
  Keyboard,
} from "react-native";
import LocationsMap, { MapLocation } from "../components/LocationsMap";
import MapFilters from "../components/MapFilters";
import StoreInfoPanel from "../components/StoreInfoPanel";
import { contentApi } from "../lib/contentApi";
import { placesFromPosts, useMapFilters } from "../lib/places";

// The Search tab as a map: every store is pinned, and searching moves the map.
//  - a treasure shows every place it's been found (with filters)
//  - a store flies to it and opens its details
//  - a community isn't a place, so it opens its page
// While typing, stores matching the search light up on the map.

const SEARCH_DELAY_MS = 250;
const MAX_PER_GROUP = 6;

type Results = { treasures: any[]; stores: any[]; communities: any[] };
const NO_RESULTS: Results = { treasures: [], stores: [], communities: [] };

const storePin = (store: any): MapLocation => ({
  id: store.id,
  storeId: store.id,
  title: store.name,
  address: store.address,
  lat: store.lat,
  lng: store.lng,
});

export default function Explore({ onPostSelect, onTreasureSelect, onCommunitySelect }) {
  const inputRef = useRef<any>(null);
  const [query, setQuery] = useState("");
  const [typing, setTyping] = useState(false); // the search box is focused
  const [results, setResults] = useState<Results>(NO_RESULTS);
  const [searching, setSearching] = useState(false);
  const [stores, setStores] = useState<MapLocation[]>([]);

  // The treasure being shown on the map, with its places once loaded
  const [treasure, setTreasure] = useState<any>(null);
  const [treasurePlaces, setTreasurePlaces] = useState<MapLocation[] | null>(null);

  const [selected, setSelected] = useState<MapLocation | null>(null);
  const [focus, setFocus] = useState<MapLocation | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [panelHeight, setPanelHeight] = useState(0);
  const [overlayHeight, setOverlayHeight] = useState(0);

  // Every store, for the default map
  useEffect(() => {
    contentApi
      .search("")
      .then((data) => setStores((data.stores || []).map(storePin)))
      .catch((err) => console.error("Loading stores failed", err));
  }, []);

  // Search as you type. Only the newest request's answer is used.
  const requestId = useRef(0);
  useEffect(() => {
    const id = ++requestId.current;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const data = await contentApi.search(query.trim());
        if (id !== requestId.current) return;
        setResults({
          treasures: data.treasures || [],
          stores: (data.stores || []).map(storePin),
          communities: data.communities || [],
        });
      } catch (err) {
        if (id === requestId.current) setResults(NO_RESULTS);
      } finally {
        if (id === requestId.current) setSearching(false);
      }
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const showingTreasure = !!treasure && !!treasurePlaces?.length;
  const pins = showingTreasure ? treasurePlaces! : stores;
  const { filters, changeFilters, resetFilters, highlightedIds: filterIds, locating } = useMapFilters(
    showingTreasure ? treasurePlaces! : []
  );

  // While typing a search, the stores it matches stand out
  const highlightedIds = useMemo(() => {
    if (showingTreasure) return filterIds;
    if (!query.trim() || !typing) return null;
    return new Set(results.stores.map((s) => s.id));
  }, [showingTreasure, filterIds, query, typing, results.stores]);

  const closeKeyboard = () => {
    Keyboard.dismiss();
    inputRef.current?.blur();
  };

  const showTreasure = async (item: any) => {
    closeKeyboard();
    setQuery(item.name);
    setTreasure(item);
    setTreasurePlaces(null);
    setSelected(null);
    resetFilters();
    try {
      setTreasurePlaces(placesFromPosts(await contentApi.getTreasurePosts(item.id)));
    } catch (err) {
      console.error("Loading treasure places failed", err);
      setTreasurePlaces([]);
    }
  };

  const showStore = (store: MapLocation) => {
    closeKeyboard();
    setQuery(store.title);
    setTreasure(null);
    setTreasurePlaces(null);
    setSelected(store);
    setFocus(store);
    setCollapsed(false);
  };

  const clearSearch = () => {
    setQuery("");
    setTreasure(null);
    setTreasurePlaces(null);
    setSelected(null);
    resetFilters();
  };

  // Return key: go to the best match
  const submit = () => {
    const first = results.treasures[0] ? ["treasure", results.treasures[0]] : results.stores[0] ? ["store", results.stores[0]] : null;
    if (!first) return closeKeyboard();
    if (first[0] === "treasure") showTreasure(first[1]);
    else showStore(first[1]);
  };

  const selectPin = (location: MapLocation) => {
    closeKeyboard();
    setSelected(location);
    setCollapsed(false);
  };

  const hasResults = results.treasures.length + results.stores.length + results.communities.length > 0;

  const renderRow = (key: string, icon: React.ReactNode, title: string, subtitle: string | null, onPress: () => void) => (
    <Pressable key={key} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} onPress={onPress}>
      <View style={styles.rowIcon}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={styles.rowSubtitle} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
    </Pressable>
  );

  const photoOr = (uri: string | null | undefined, emoji: string) =>
    uri ? <Image source={{ uri }} style={styles.rowPhoto} /> : <Text style={styles.rowEmoji}>{emoji}</Text>;

  return (
    <View style={styles.page}>
      <LocationsMap
        locations={pins}
        onSelect={selectPin}
        onMapPress={() => (typing ? closeKeyboard() : setCollapsed(true))}
        topInset={overlayHeight}
        bottomInset={selected ? panelHeight : 0}
        highlightedIds={highlightedIds}
        focus={focus}
        startAtUser
      />

      <View style={styles.overlay} pointerEvents="box-none" onLayout={(e) => setOverlayHeight(e.nativeEvent.layout.height)}>
        <View style={styles.searchBar}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              if (treasure) {
                setTreasure(null);
                setTreasurePlaces(null);
              }
            }}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            onSubmitEditing={submit}
            placeholder="Find a treasure or store on the map"
            placeholderTextColor="#A8998C"
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
          />
          {query ? (
            <Pressable onPress={clearSearch} hitSlop={10} accessibilityLabel="Clear search">
              <Text style={styles.clear}>✕</Text>
            </Pressable>
          ) : null}
        </View>

        {/* What the map is showing */}
        {!typing && treasure && (
          <View style={styles.showingRow}>
            <Text style={styles.showingText} numberOfLines={1}>
              {treasurePlaces == null
                ? `Finding ${treasure.name}…`
                : treasurePlaces.length
                  ? `${treasure.name} · found at ${treasurePlaces.length} ${treasurePlaces.length === 1 ? "place" : "places"}`
                  : `No places for ${treasure.name} yet`}
            </Text>
            {treasurePlaces == null && <ActivityIndicator size="small" color="#8C5A3C" />}
            <Pressable onPress={() => onTreasureSelect?.(treasure)} hitSlop={8}>
              <Text style={styles.showingLink}>Tag page ›</Text>
            </Pressable>
          </View>
        )}
        {!typing && showingTreasure && (
          <View style={styles.filtersSlot} pointerEvents="box-none">
            <MapFilters
              values={filters}
              onChange={changeFilters}
              matchCount={filterIds?.size ?? treasurePlaces!.length}
              totalCount={treasurePlaces!.length}
              locating={locating}
            />
          </View>
        )}

        {typing && (
          <View style={styles.results}>
            <ScrollView keyboardShouldPersistTaps="handled">
              {results.treasures.length > 0 && <Text style={styles.group}>Treasures · show where they're found</Text>}
              {results.treasures.slice(0, MAX_PER_GROUP).map((t) =>
                renderRow(`t-${t.id}`, photoOr(t.photo, "⭐"), t.name, t.descriptor || null, () => showTreasure(t))
              )}

              {results.stores.length > 0 && <Text style={styles.group}>Stores · go to on the map</Text>}
              {results.stores.slice(0, MAX_PER_GROUP).map((s) =>
                renderRow(`s-${s.id}`, <Text style={styles.rowEmoji}>🏪</Text>, s.title, s.address, () => showStore(s))
              )}

              {results.communities.length > 0 && <Text style={styles.group}>Communities</Text>}
              {results.communities.slice(0, MAX_PER_GROUP).map((c) =>
                renderRow(
                  `c-${c.id}`,
                  photoOr(c.photo_url, "👥"),
                  c.name,
                  `${c.number_of_members || 0} members`,
                  () => {
                    closeKeyboard();
                    onCommunitySelect?.({ ...c, photo: c.photo_url, theme_color: c.theme_color || "#71A5D3" });
                  }
                )
              )}

              {!hasResults && (
                <Text style={styles.empty}>{searching ? "Searching…" : `Nothing matches "${query.trim()}"`}</Text>
              )}
            </ScrollView>
          </View>
        )}
      </View>

      {/* First-time hint: searching drives the map */}
      {!typing && !treasure && !selected && (
        <View style={styles.hint} pointerEvents="none">
          <Text style={styles.hintText}>Tap a pin, or search a treasure to see where it's been found</Text>
        </View>
      )}

      {selected && (
        <StoreInfoPanel
          key={selected.id}
          location={selected}
          collapsed={collapsed}
          onCollapsedChange={setCollapsed}
          onLayout={(event) => setPanelHeight(event.nativeEvent.layout.height)}
          onPostSelect={onPostSelect}
          // Stay on the map: show that treasure's places instead of leaving
          onTreasureSelect={showTreasure}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#FFE6C9", overflow: "hidden" },
  overlay: { position: "absolute", top: 10, left: 12, right: 12, zIndex: 10 },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFF8F0",
    borderRadius: 24,
    paddingHorizontal: 14,
    height: 48,
    borderWidth: 1.5,
    borderColor: "#8C5A3C",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 4,
  },
  searchIcon: { fontSize: 18, marginRight: 8 },
  searchInput: { flex: 1, fontSize: 16, color: "#2A211D", paddingVertical: 0 },
  clear: { fontSize: 16, color: "#8A7A6D", paddingLeft: 8 },
  showingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 8,
    alignSelf: "flex-start",
    maxWidth: "100%",
    backgroundColor: "#FFF8F0",
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 2,
  },
  showingText: { flexShrink: 1, fontSize: 14, fontWeight: "600", color: "#2A211D" },
  showingLink: { fontSize: 14, fontWeight: "700", color: "#71A5D3" },
  // MapFilters positions itself absolutely, so give it a slot below the bar
  filtersSlot: { height: 44, marginTop: 4, marginHorizontal: -12 },
  results: {
    marginTop: 8,
    maxHeight: 420,
    backgroundColor: "#FFF8F0",
    borderRadius: 16,
    paddingVertical: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 6,
  },
  group: {
    fontSize: 12,
    fontWeight: "700",
    color: "#8C5A3C",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
  },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 8 },
  rowPressed: { backgroundColor: "#FFE6C9" },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#FFE6C9",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
    overflow: "hidden",
  },
  rowPhoto: { width: 40, height: 40 },
  rowEmoji: { fontSize: 20 },
  rowTitle: { fontSize: 16, fontWeight: "600", color: "#2A211D" },
  rowSubtitle: { fontSize: 13, color: "#8A7A6D", marginTop: 1 },
  empty: { padding: 16, textAlign: "center", color: "#8A7A6D" },
  hint: {
    position: "absolute",
    bottom: 20,
    alignSelf: "center",
    backgroundColor: "rgba(33,26,25,0.85)",
    borderRadius: 16,
    paddingVertical: 8,
    paddingHorizontal: 14,
    marginHorizontal: 24,
  },
  hintText: { color: "#FFF8F0", fontSize: 14, textAlign: "center" },
});
