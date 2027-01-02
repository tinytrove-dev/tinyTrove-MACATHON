import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  Image,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Linking,
  ScrollView,
} from "react-native";
import { notificationApi, registerForPush, getPushStatus } from "../lib/notifications";
import { timeAgo } from "../lib/timeAgo";

const TYPE_ICON: Record<string, string> = { tag_nearby: "📍", stock_change: "📦", comment: "💬" };

// Your notifications, newest first, plus the tag alerts you've set up.
// Opening the page marks everything read (unread ones stay highlighted until you leave).
export default function Notifications({ onPostSelect, onTreasureSelect, onRead }) {
  const [items, setItems] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState("granted");

  const load = useCallback(async () => {
    setError(null);
    try {
      const [list, tagAlerts, status] = await Promise.all([
        notificationApi.list(),
        notificationApi.getTagAlerts(),
        getPushStatus(),
      ]);
      setItems(list.items);
      setAlerts(tagAlerts);
      setPushStatus(status);
      if (list.unread_count > 0) {
        await notificationApi.markAllRead();
        onRead?.();
      }
    } catch (err: any) {
      setError(err.response?.data?.error || "Couldn't load your notifications");
    }
  }, [onRead]);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const turnOnPush = async () => {
    const on = await registerForPush({ ask: true });
    if (on) setPushStatus("granted");
    else Linking.openSettings();
  };

  const removeAlert = (alert) =>
    Alert.alert(`Stop alerts for ${alert.treasure_tag?.name}?`, undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Stop",
        style: "destructive",
        onPress: async () => {
          setAlerts((prev) => prev.filter((a) => a.id !== alert.id));
          try {
            await notificationApi.deleteTagAlert(alert.tag_id);
          } catch {
            load();
          }
        },
      },
    ]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#71A5D3" />
      </View>
    );
  }

  const header = (
    <View>
      <Text style={styles.heading}>Notifications</Text>

      {pushStatus !== "granted" && pushStatus !== "unsupported" && (
        <Pressable style={styles.pushBanner} onPress={turnOnPush}>
          <Text style={styles.pushBannerText}>
            Notifications are off, so you'll only see these here. Tap to turn them on.
          </Text>
        </Pressable>
      )}

      <Text style={styles.sectionLabel}>Your tag alerts</Text>
      {alerts.length === 0 ? (
        <Text style={styles.hint}>Open a tag and tap 🔕 Alert me to hear about new finds near you.</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.alertRow}>
          {alerts.map((alert) => (
            <View key={alert.id} style={styles.alertChip}>
              <Pressable
                onPress={() => alert.treasure_tag && onTreasureSelect?.(alert.treasure_tag)}
                style={styles.alertChipMain}
              >
                <Text style={styles.alertChipText}>
                  {alert.treasure_tag?.name} ·{" "}
                  {alert.radius_km != null ? `${Number(alert.radius_km)} km` : "anywhere"}
                  {alert.max_price != null ? ` · under $${Number(alert.max_price)}` : ""}
                </Text>
              </Pressable>
              <Pressable onPress={() => removeAlert(alert)} hitSlop={8} accessibilityLabel="Remove alert">
                <Text style={styles.alertChipRemove}>✕</Text>
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}

      <Text style={styles.sectionLabel}>Recent</Text>
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );

  return (
    <FlatList
      style={styles.page}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={header}
      ListEmptyComponent={
        error ? undefined : (
          <Text style={styles.hint}>
            Nothing yet. You'll hear here when your tags turn up nearby, or when a post you follow sells out, comes
            back, or gets a comment.
          </Text>
        )
      }
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#71A5D3" />}
      renderItem={({ item }) => (
        <Pressable
          style={[styles.row, !item.read_at && styles.rowUnread]}
          onPress={() => item.post_id && onPostSelect?.({ id: item.post_id })}
        >
          {item.photo_url ? (
            <Image source={{ uri: item.photo_url }} style={styles.thumb} />
          ) : (
            <View style={[styles.thumb, styles.thumbPlaceholder]}>
              <Text style={{ fontSize: 22 }}>{TYPE_ICON[item.type] || "🔔"}</Text>
            </View>
          )}
          <View style={styles.rowText}>
            <Text style={styles.rowTitle} numberOfLines={2}>
              {TYPE_ICON[item.type] || "🔔"} {item.title}
            </Text>
            {item.body ? (
              <Text style={styles.rowBody} numberOfLines={2}>
                {item.body}
              </Text>
            ) : null}
            <Text style={styles.rowTime}>{timeAgo(item.created_at)}</Text>
          </View>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#FFF8F0" },
  content: { padding: 16, paddingBottom: 40 },
  centered: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#FFF8F0" },
  heading: { fontSize: 28, fontWeight: "700", color: "#2A211D", marginBottom: 8 },
  pushBanner: { backgroundColor: "#FFE6C9", borderRadius: 12, padding: 12, marginBottom: 8 },
  pushBannerText: { color: "#2A211D", fontSize: 14 },
  sectionLabel: { fontSize: 16, fontWeight: "700", color: "#8C5A3C", marginTop: 14, marginBottom: 8 },
  hint: { fontSize: 14, color: "#8A7A6D", lineHeight: 20 },
  error: { color: "#C0392B", marginBottom: 8 },
  alertRow: { gap: 8, paddingRight: 8 },
  alertChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFF",
    borderWidth: 1.5,
    borderColor: "#71A5D3",
    borderRadius: 18,
    paddingLeft: 12,
    paddingRight: 10,
  },
  alertChipMain: { paddingVertical: 8 },
  alertChipText: { fontSize: 14, color: "#2A211D" },
  alertChipRemove: { fontSize: 14, color: "#8A7A6D", marginLeft: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    padding: 10,
    borderRadius: 12,
    marginBottom: 8,
    backgroundColor: "#FFF",
  },
  rowUnread: { backgroundColor: "#E6F0FA" },
  thumb: { width: 52, height: 52, borderRadius: 8, backgroundColor: "#eee" },
  thumbPlaceholder: { alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, marginLeft: 12 },
  rowTitle: { fontSize: 15, fontWeight: "600", color: "#2A211D" },
  rowBody: { fontSize: 14, color: "#6B5B4E", marginTop: 2 },
  rowTime: { fontSize: 12, color: "#A8998C", marginTop: 4 },
});
