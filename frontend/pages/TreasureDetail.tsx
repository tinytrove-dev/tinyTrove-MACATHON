import React, { useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, Image, ImageSourcePropType, FlatList, Pressable } from "react-native";
import Button from "../components/button";
import { contentApi } from "../lib/contentApi";
import { notificationApi } from "../lib/notifications";
import TagAlertSheet from "../components/TagAlertSheet";



export default function TreasureDetail({ treasure, userId, onBack, onPostSelect, onFindLocations, onRequireSignIn }) {
  const [posts, setPosts] = useState<any[]>([]);
  const [community, setCommunity] = useState<any>(null);
  const [alert, setAlert] = useState<any>(null); // your alert for this tag
  const [alertSheetOpen, setAlertSheetOpen] = useState(false);

  useEffect(() => {
    setAlert(null);
    if (!userId || !treasure?.id) return;
    notificationApi.getTagAlert(treasure.id).then(setAlert).catch(() => {});
  }, [treasure?.id, userId]);

  const openAlerts = () => (userId ? setAlertSheetOpen(true) : onRequireSignIn?.());

  useEffect(() => {
    if (treasure?.id) {
      fetchPosts();
      fetchCommunity();
      // console.log(treasure)
      // console.log(treasure.id.replace(/^treasure-/, ""))
    }
  }, [treasure]);

  async function fetchPosts() {
    try {
      setPosts(await contentApi.getTreasurePosts(treasure.id));
    } catch (error) {
      console.error('Error fetching posts:', error);
      setPosts([]);
    }
  }

  async function fetchCommunity() {
    try {
      setCommunity(await contentApi.getTreasureCommunity(treasure.id));
    } catch (error) {
      console.error('Error fetching community:', error);
      setCommunity(null);
    }
  }

  if (!treasure) return null;

  const groupImageSource =
    community?.photo_url
      ? { uri: community.photo_url }
      : require("./Image1.png");

  const characterImageSource =
    treasure.characterImageSource ??
    (treasure.photo ? { uri: treasure.photo } : require("./Image1.png"));

  // Tags created while posting don't belong to a community or have a description
  const group = community?.name ?? null;
  const title = treasure.name ?? "Title";
  const descriptor = treasure.descriptor ?? null;

  const images = posts.map(p => ({
    id: p.id,
    source: { uri: p.photo_url || 'https://via.placeholder.com/100' },
    onClick: () => onPostSelect?.(p)
  }));

  // One pin per store, even when several posts were found at the same one,
  // summarising those posts for the map's filters
  const postLocations = useMemo(() => {
    const byStore = new Map();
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
  }, [posts]);

  const headerComponent = (
    <>
      {group && (
        <View style={styles.topBar}>
          <Image source={groupImageSource} style={styles.groupImage} />
          <Text style={styles.title}>{group}</Text>
        </View>
      )}

      <View style={styles.profile}>
        <Image source={characterImageSource} style={styles.image} />

        <View style={styles.textBox}>
          <Text style={styles.name}>{title}</Text>
          {descriptor ? <Text style={styles.descriptor}>{descriptor}</Text> : null}
        </View>

        <Pressable
          style={[styles.alertButton, alert && styles.alertButtonOn]}
          onPress={openAlerts}
          accessibilityLabel={alert ? `Alerts on for ${title}` : `Get alerts for ${title}`}
        >
          <Text style={styles.alertIcon}>{alert ? "🔔" : "🔕"}</Text>
          <Text style={[styles.alertLabel, alert && styles.alertLabelOn]}>
            {alert ? (alert.radius_km != null ? `${Number(alert.radius_km)} km` : "On") : "Alert me"}
          </Text>
        </Pressable>
      </View>

      <View style={styles.middle}>
        <View style={styles.buttons}>
          <Button widthSize="medium" heightSize="small" onClick={() => onFindLocations?.(postLocations)}>
            Find
          </Button>
          <Button widthSize="medium" heightSize="small" onClick={() => {}}>
            Filter
          </Button>
        </View>
      </View>
    </>
  );

  return (
    <>
    <FlatList
      data={images}
      keyExtractor={(item) => item.id}
      numColumns={3}
      renderItem={({ item }) => (
        <Pressable
          style={styles.gridItem}
          onPress={item.onClick}
        >
          <Image 
            source={item.source} 
            style={styles.gridImage} 
          />
        </Pressable>
      )}
      ListHeaderComponent={headerComponent}
      ListEmptyComponent={
        <Text style={styles.emptyText}>No posts yet!</Text>
      }
      contentContainerStyle={styles.gridContainer}
      style={styles.page}
    />
    <TagAlertSheet
      visible={alertSheetOpen}
      tag={{ id: treasure.id, name: title }}
      onClose={() => setAlertSheetOpen(false)}
      onChange={setAlert}
    />
    </>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: "#FFF8F0",
  },
  topBar: {
    width: "100%",
    minHeight: 70,
    flexDirection: "row",
    justifyContent: "flex-start",
    alignItems: "center",
    paddingLeft: 10,
    paddingRight: 10,
    backgroundColor: "#FFF0C9",
  },
  backButtonWrapper: {
    position: "absolute",
    top: 10,
    left: 12,
    zIndex: 100,
  },
  groupImage: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  title: {
    fontSize: 20,
    marginLeft: 10,
  },
  profile: {
    flexDirection: "row",
    alignItems: "flex-start",
    padding: 9,
    backgroundColor: "#FFF8F0",
  },
  image: {
    width: 90,
    height: 90,
    borderRadius: 12,
  },
  textBox: {
    marginLeft: 12,
    flex: 1,
  },
  name: {
    fontSize: 32,
    fontWeight: "600",
  },
  descriptor: {
    fontSize: 16,
    marginTop: 4,
  },
  middle: {
    alignItems: "center",
  },
  buttons: {
    flexDirection: "row",
    marginTop: 9,
    gap: 30,
    backgroundColor: "#FFF8F0",
  },
  gridItem: { flex: 1/3, aspectRatio: 1, padding: 1 },
  gridImage: { width: '100%', height: '100%', borderRadius: 8 },
  gridContainer: { padding: 10 },
  alertButton: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#8C5A3C",
    backgroundColor: "#FFF",
    minWidth: 72,
  },
  alertButtonOn: { backgroundColor: "#71A5D3", borderColor: "#71A5D3" },
  alertIcon: { fontSize: 20 },
  alertLabel: { fontSize: 12, fontWeight: "600", color: "#2A211D", marginTop: 2 },
  alertLabelOn: { color: "#FFF8F0" },
  emptyText: { textAlign: 'center', marginTop: 50, color: '#999' },
});
