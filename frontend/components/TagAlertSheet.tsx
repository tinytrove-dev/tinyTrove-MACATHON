import React, { useEffect, useState } from "react";
import {
  Modal,
  View,
  Text,
  Pressable,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { notificationApi, registerForPush } from "../lib/notifications";
import { getCheckLocation } from "../lib/location";

// km; null = anywhere
const DISTANCES: (number | null)[] = [2, 5, 10, 25, 50, null];
const DEFAULT_DISTANCE = 10;

type Props = {
  visible: boolean;
  tag: { id: string; name: string };
  onClose: () => void;
  // The saved alert, or null when turned off
  onChange?: (alert: any) => void;
};

// "Tell me about new <tag> posts within X km, under $Y"
export default function TagAlertSheet({ visible, tag, onClose, onChange }: Props) {
  const [existing, setExisting] = useState<any>(null);
  const [radius, setRadius] = useState<number | null>(DEFAULT_DISTANCE);
  const [maxPrice, setMaxPrice] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !tag?.id) return;
    setError(null);
    setLoading(true);
    notificationApi
      .getTagAlert(tag.id)
      .then((alert) => {
        setExisting(alert);
        setRadius(alert ? (alert.radius_km != null ? Number(alert.radius_km) : null) : DEFAULT_DISTANCE);
        setMaxPrice(alert?.max_price != null ? String(alert.max_price) : "");
      })
      .catch(() => setExisting(null))
      .finally(() => setLoading(false));
  }, [visible, tag?.id]);

  const save = async () => {
    const price = maxPrice.trim() ? Number(maxPrice.replace(/^\$/, "")) : null;
    if (price != null && !(price > 0)) {
      setError("Enter a price, or leave it empty for any price");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      // Alerts are centred on where you are now
      const here = radius != null ? await getCheckLocation() : null;
      if (radius != null && !here) {
        setError("Turn on location to get alerts near you, or choose Anywhere");
        return;
      }

      const saved = await notificationApi.saveTagAlert(tag.id, {
        radius_km: radius,
        lat: here?.lat ?? null,
        lng: here?.lng ?? null,
        max_price: price,
      });
      onChange?.(saved);
      onClose();

      const pushOn = await registerForPush({ ask: true });
      if (!pushOn && Platform.OS !== "web") {
        Alert.alert(
          "Notifications are off",
          "Turn them on for tinyTrove in Settings to hear about finds straight away. They'll still appear under 🔔 in the app."
        );
      }
    } catch (err: any) {
      setError(err.response?.data?.error || "Couldn't save your alert");
    } finally {
      setSaving(false);
    }
  };

  const turnOff = async () => {
    setSaving(true);
    try {
      await notificationApi.deleteTagAlert(tag.id);
      onChange?.(null);
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.error || "Couldn't turn off your alert");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
          <Text style={styles.title}>🔔 Alerts for {tag?.name}</Text>
          <Text style={styles.subtitle}>Get notified when someone posts a new find.</Text>

          {loading ? (
            <ActivityIndicator style={{ marginVertical: 30 }} color="#71A5D3" />
          ) : (
            <>
              <Text style={styles.label}>How far from here?</Text>
              <View style={styles.chips}>
                {DISTANCES.map((d) => {
                  const selected = radius === d;
                  return (
                    <Pressable
                      key={String(d)}
                      style={[styles.chip, selected && styles.chipSelected]}
                      onPress={() => setRadius(d)}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                        {d == null ? "Anywhere" : `${d} km`}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {radius != null && (
                <Text style={styles.hint}>Measured from where you are now. Save again from somewhere else to move it.</Text>
              )}

              <Text style={styles.label}>Only if it's under (optional)</Text>
              <View style={styles.priceRow}>
                <Text style={styles.dollar}>$</Text>
                <TextInput
                  style={styles.priceInput}
                  value={maxPrice}
                  onChangeText={setMaxPrice}
                  placeholder="Any price"
                  placeholderTextColor="#A8998C"
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                />
              </View>

              {error && <Text style={styles.error}>{error}</Text>}

              <Pressable style={[styles.saveButton, saving && styles.disabled]} onPress={save} disabled={saving}>
                {saving ? (
                  <ActivityIndicator color="#FFF8F0" />
                ) : (
                  <Text style={styles.saveText}>{existing ? "Save alert" : "Turn on alerts"}</Text>
                )}
              </Pressable>

              {existing && (
                <Pressable style={styles.offButton} onPress={turnOff} disabled={saving}>
                  <Text style={styles.offText}>Turn off alerts</Text>
                </Pressable>
              )}
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    backgroundColor: "#FFF8F0",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 36,
  },
  title: { fontSize: 22, fontWeight: "700", color: "#2A211D" },
  subtitle: { fontSize: 15, color: "#6B5B4E", marginTop: 4, marginBottom: 8 },
  label: { fontSize: 15, fontWeight: "600", color: "#2A211D", marginTop: 16, marginBottom: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: "#8C5A3C",
    backgroundColor: "#FFF",
  },
  chipSelected: { backgroundColor: "#71A5D3", borderColor: "#71A5D3" },
  chipText: { fontSize: 15, color: "#2A211D" },
  chipTextSelected: { color: "#FFF8F0", fontWeight: "600" },
  hint: { fontSize: 13, color: "#8A7A6D", marginTop: 8 },
  priceRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "#D9C9B8",
    borderRadius: 10,
    backgroundColor: "#FFF",
    paddingHorizontal: 12,
  },
  dollar: { fontSize: 17, color: "#2A211D", marginRight: 4 },
  priceInput: { flex: 1, fontSize: 17, paddingVertical: 10, color: "#2A211D" },
  error: { color: "#C0392B", marginTop: 12, fontSize: 14 },
  saveButton: {
    marginTop: 20,
    backgroundColor: "#71A5D3",
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  disabled: { opacity: 0.6 },
  saveText: { color: "#FFF8F0", fontSize: 17, fontWeight: "700" },
  offButton: { marginTop: 12, alignItems: "center", paddingVertical: 8 },
  offText: { color: "#C0392B", fontSize: 15, fontWeight: "600" },
});
