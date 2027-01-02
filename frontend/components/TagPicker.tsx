import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  Pressable,
  Modal,
  TextInput,
  FlatList,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { contentApi } from "../lib/contentApi";
import { postApi } from "../lib/postApi";

type CommunityRef = { id: string; name: string };

export interface TagProps {
  id: string;
  name: string;
  photo: string | null;
  community?: CommunityRef | null;
  communities?: CommunityRef[];
}

const MAX_TAG_LENGTH = 40;

const normalize = (name: string) => name.replace(/\s+/g, " ").trim();
const keyOf = (name: string) => normalize(name).toLowerCase();
const communitiesOf = (tag: TagProps): CommunityRef[] =>
  tag.communities?.length ? tag.communities : tag.community ? [tag.community] : [];

// "kuromi, hello kitty,," -> ["kuromi", "hello kitty"], without repeats
function splitNames(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(",")
    .map((part) => normalize(part).slice(0, MAX_TAG_LENGTH))
    .filter((name) => {
      const key = name.toLowerCase();
      if (!name || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function Chip({ tag, onRemove }: { tag: TagProps; onRemove: () => void }) {
  return (
    <View style={styles.chip}>
      <Text style={styles.chipText}>{tag.name}</Text>
      <Pressable onPress={onRemove} hitSlop={8}>
        <Text style={styles.chipRemove}>×</Text>
      </Pressable>
    </View>
  );
}

// --- Full-screen search over the shared tag pool ---
// Tap tags to select several, or type names (commas for several) to create new ones.
export interface TagSearchModalProps {
  visible: boolean;
  onClose: () => void;
  selected: TagProps[];
  onChange: (tags: TagProps[]) => void;
  doneLabel?: string;
  // Shown above the search results, e.g. suggested tags
  header?: React.ReactNode;
}

export function TagSearchModal({
  visible,
  onClose,
  selected,
  onChange,
  doneLabel = "Done",
  header,
}: TagSearchModalProps) {
  const [allTags, setAllTags] = useState<TagProps[]>([]);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reload each time it opens, so tags made elsewhere show up
  useEffect(() => {
    if (!visible) return;
    contentApi
      .getTreasures()
      .then((tags: TagProps[]) => setAllTags(tags || []))
      .catch((err: any) => console.error("Error fetching tags:", err));
  }, [visible]);

  const selectedIds = useMemo(() => new Set(selected.map((t) => String(t.id))), [selected]);
  const tagsByName = useMemo(
    () => new Map(allTags.map((tag) => [keyOf(tag.name), tag])),
    [allTags]
  );

  // Everything typed, split on commas. The list filters on the part being typed now.
  const typedNames = splitNames(query);
  const currentPart = keyOf(query.split(",").pop() || "");
  const newNames = typedNames.filter((name) => !tagsByName.has(name.toLowerCase()));

  // Matches the tag's name or its communities', so "sanrio" lists every Sanrio tag
  const filtered = allTags
    .filter(
      (tag) =>
        !currentPart ||
        tag.name.toLowerCase().includes(currentPart) ||
        communitiesOf(tag).some((c) => c.name.toLowerCase().includes(currentPart))
    )
    .sort((a, b) => {
      // Exact and prefix name matches first, then community matches, then alphabetical
      const score = (t: TagProps) => {
        const n = t.name.toLowerCase();
        if (!currentPart) return 0;
        return n === currentPart ? 0 : n.startsWith(currentPart) ? 1 : n.includes(currentPart) ? 2 : 3;
      };
      return score(a) - score(b) || a.name.localeCompare(b.name);
    });

  const toggle = (tag: TagProps) => {
    setError(null);
    onChange(
      selectedIds.has(String(tag.id))
        ? selected.filter((t) => String(t.id) !== String(tag.id))
        : [...selected, tag]
    );
  };

  const remove = (tag: TagProps) => onChange(selected.filter((t) => t.id !== tag.id));

  // Selects every typed name: existing tags straight away, new ones after creating them
  async function addTyped() {
    if (typedNames.length === 0 || saving) return;
    setError(null);

    let resolved: TagProps[] = typedNames
      .map((name) => tagsByName.get(name.toLowerCase()))
      .filter(Boolean) as TagProps[];

    if (newNames.length > 0) {
      setSaving(true);
      try {
        const created: TagProps[] = await postApi.findOrCreateTags(newNames);
        setAllTags((prev) => {
          const known = new Set(prev.map((t) => t.id));
          return [...prev, ...created.filter((t) => !known.has(t.id))];
        });
        resolved = [...resolved, ...created];
      } catch (err: any) {
        setError(err.response?.data?.error || "Couldn't create those tags. Try again.");
        setSaving(false);
        return;
      }
      setSaving(false);
    }

    const additions = resolved.filter(
      (tag, i) =>
        !selectedIds.has(String(tag.id)) && resolved.findIndex((t) => t.id === tag.id) === i
    );
    onChange([...selected, ...additions]);
    setQuery("");
  }

  // Label for the action row at the top of the list
  const addLabel = (() => {
    if (typedNames.length === 0) return null;
    if (typedNames.length === 1) {
      const existing = tagsByName.get(typedNames[0].toLowerCase());
      if (existing && selectedIds.has(String(existing.id))) return null; // already picked
      return existing ? `Add "${existing.name}"` : `Create "${typedNames[0]}"`;
    }
    const createCount = newNames.length;
    return `Add ${typedNames.length} tags` + (createCount ? ` (${createCount} new)` : "");
  })();

  const close = () => {
    setQuery("");
    setError(null);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <SafeAreaView style={styles.modal}>
        <View style={styles.header}>
          <TextInput
            style={styles.input}
            placeholder="Search or create tags"
            placeholderTextColor="#A88B78"
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setError(null);
            }}
            onSubmitEditing={addTyped}
            returnKeyType="done"
            blurOnSubmit={false}
            autoCapitalize="words"
            autoCorrect={false}
          />
          <Pressable style={styles.doneButton} onPress={close}>
            <Text style={styles.doneText}>
              {doneLabel}
              {selected.length ? ` (${selected.length})` : ""}
            </Text>
          </Pressable>
        </View>
        <Text style={styles.hint}>Separate names with commas to add several at once.</Text>

        {selected.length > 0 && (
          <View style={[styles.chipRow, styles.selectedBox]}>
            {selected.map((tag) => (
              <Chip key={tag.id} tag={tag} onRemove={() => remove(tag)} />
            ))}
          </View>
        )}

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <FlatList
          data={filtered}
          keyExtractor={(item) => String(item.id)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
          ListHeaderComponent={
            <>
              {!query && header}
              {addLabel ? (
                <Pressable style={styles.createRow} onPress={addTyped} disabled={saving}>
                  {saving ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <>
                      <Text style={styles.createText}>{addLabel}</Text>
                      {typedNames.length > 1 && (
                        <Text style={styles.createSub} numberOfLines={2}>
                          {typedNames.join(", ")}
                        </Text>
                      )}
                    </>
                  )}
                </Pressable>
              ) : null}
            </>
          }
          renderItem={({ item }) => {
            const isSelected = selectedIds.has(String(item.id));
            const communities = communitiesOf(item);
            return (
              <Pressable style={styles.item} onPress={() => toggle(item)}>
                <View style={styles.itemBody}>
                  <Text style={[styles.itemText, isSelected && styles.itemTextSelected]}>
                    {item.name}
                  </Text>
                  {communities.length > 0 ? (
                    <Text style={styles.itemCommunity} numberOfLines={1}>
                      {communities.map((c) => c.name).join(" · ")}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.check}>{isSelected ? "✓" : ""}</Text>
              </Pressable>
            );
          }}
          ListEmptyComponent={
            !addLabel ? (
              <Text style={styles.empty}>No tags yet. Type a name to create one.</Text>
            ) : undefined
          }
        />
      </SafeAreaView>
    </Modal>
  );
}

// --- Post form field: selected tags as chips, plus a button that opens the search ---
export interface TagPickerProps {
  selected: TagProps[];
  onChange: (tags: TagProps[]) => void;
}

export default function TagPicker({ selected, onChange }: TagPickerProps) {
  const [modalVisible, setModalVisible] = useState(false);

  return (
    <View>
      <Text style={styles.label}>Tags</Text>

      <View style={styles.chipRow}>
        {selected.map((tag) => (
          <Chip
            key={tag.id}
            tag={tag}
            onRemove={() => onChange(selected.filter((t) => t.id !== tag.id))}
          />
        ))}
        <Pressable style={styles.addChip} onPress={() => setModalVisible(true)}>
          <Text style={styles.addChipText}>{selected.length ? "+ Add more" : "+ Add tags"}</Text>
        </Pressable>
      </View>

      <TagSearchModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        selected={selected}
        onChange={onChange}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 16,
    fontWeight: "600",
    marginTop: 15,
    marginBottom: 8,
    color: "#333",
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#7EA8D9",
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 6,
    borderRadius: 999,
    gap: 6,
  },
  chipText: { color: "#fff", fontSize: 14, fontWeight: "600" },
  chipRemove: { color: "#fff", fontSize: 16, fontWeight: "bold" },
  addChip: {
    backgroundColor: "#FFF8F0",
    borderWidth: 1,
    borderColor: "#8C5A3C",
    borderStyle: "dashed",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  addChipText: { color: "#8C5A3C", fontSize: 14, fontWeight: "600" },

  modal: { flex: 1, backgroundColor: "#FFF8F0" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 16,
    gap: 10,
  },
  input: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    backgroundColor: "#fff",
    paddingHorizontal: 16,
    fontSize: 16,
    borderWidth: 1,
    borderColor: "#e8d8d0",
    color: "#2e1d14",
  },
  doneButton: {
    backgroundColor: "#71A5D3",
    paddingHorizontal: 14,
    height: 40,
    borderRadius: 999,
    justifyContent: "center",
  },
  doneText: { color: "#fff", fontWeight: "bold", fontSize: 15 },
  hint: { paddingHorizontal: 24, paddingTop: 8, color: "#8C5A3C", fontSize: 13 },
  selectedBox: { paddingHorizontal: 20, paddingTop: 14 },
  error: { color: "#B5452F", paddingHorizontal: 20, paddingTop: 10, fontSize: 14 },
  createRow: {
    backgroundColor: "#71A5D3",
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginTop: 14,
    marginBottom: 6,
    minHeight: 48,
    justifyContent: "center",
  },
  createText: { color: "#fff", fontWeight: "bold", fontSize: 16 },
  createSub: { color: "#EAF2FB", fontSize: 13, marginTop: 2 },
  item: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#F0E2D6",
  },
  itemBody: { flex: 1, marginRight: 10 },
  itemText: { fontSize: 16, color: "#2A211D" },
  itemTextSelected: { fontWeight: "bold", color: "#4F7FB3" },
  itemCommunity: { fontSize: 13, color: "#8C5A3C", marginTop: 2 },
  check: { fontSize: 18, color: "#4F7FB3", fontWeight: "bold" },
  empty: { textAlign: "center", color: "#8C5A3C", marginTop: 30 },
});
