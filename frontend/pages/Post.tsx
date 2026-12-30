import React, { useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  Alert,
  ScrollView,
  ActivityIndicator,
  Keyboard,
} from "react-native";
import LocationPicker from "../components/LocationPicker";
import TagPicker, { TagProps } from "../components/TagPicker";
import { postApi } from "../lib/postApi";
import ImageUploader from "../components/ImageUpload";
import { useKeyboardScroll } from "../lib/useKeyboardScroll";

type FieldKey = "photo" | "location" | "price" | "tags";
type FieldErrors = Partial<Record<FieldKey, string>>;

// onPosted receives the new post so the app can open it
export default function Post({ userId, onPosted }) {
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [location, setLocation] = useState<string | null>(null);
  const [tags, setTags] = useState<TagProps[]>([]);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(false);

  const descriptionRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const priceRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const { scrollRef, onScroll, keyboardPadding, scrollToInput } = useKeyboardScroll();

  const clearError = (key: FieldKey) =>
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));

  // Optional, but if given it has to be a real amount. Returns NaN when invalid.
  const parsePrice = () => {
    const priceText = price.trim().replace(/^\$/, "");
    if (!priceText) return null;
    const value = Number(priceText);
    return Number.isFinite(value) && value >= 0 ? value : NaN;
  };

  // Every problem at once, so the user can fix them all in one go
  function validate(): FieldErrors {
    const found: FieldErrors = {};
    if (!uploadedImageUrl) found.photo = "Add a photo of your find";
    if (!location) found.location = "Choose where you found it";
    if (Number.isNaN(parsePrice())) found.price = "Price should be a number, like 24.95";
    if (tags.length === 0) found.tags = "Add at least one tag";
    return found;
  }

  async function submitPost() {
    if (!userId) {
      Alert.alert("Not signed in", "Please sign in to post.");
      return;
    }

    const found = validate();
    setErrors(found);
    if (Object.values(found).some(Boolean)) {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    setLoading(true);
    try {
      const created = await postApi.createPost(
        uploadedImageUrl,
        description,
        location,
        tags,
        parsePrice()
      );
      // The backend returns the inserted row(s); open the new post
      const newPost = Array.isArray(created) ? created[0] : created;
      onPosted?.(newPost);
    } catch (error) {
      // Axios errors hide the message in error.response.data
      const errorMsg = error.response?.data?.error || error.message;
      Alert.alert("Couldn't post", errorMsg);
      setLoading(false);
    }
  }

  const submitDisabled = loading || imageUploading;

  return (
    <Pressable style={{ flex: 1 }} onPress={Keyboard.dismiss}>
    <ScrollView
      ref={scrollRef}
      style={styles.container}
      onScroll={onScroll}
      scrollEventThrottle={16}
      contentContainerStyle={{ paddingBottom: keyboardPadding }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.content}>
        <Text style={styles.title}>New Post</Text>

        <ImageUploader
          bucketName="Posts"
          onUploadComplete={(url) => {
            setUploadedImageUrl(url);
            clearError("photo");
          }}
          onUploadingChange={(uploading) => {
            setImageUploading(uploading);
            // A new photo replaces the old one, so the old link no longer counts
            if (uploading) setUploadedImageUrl(null);
          }}
        />
        {errors.photo ? <Text style={styles.errorText}>{errors.photo}</Text> : null}

        <Text style={styles.label}>Description</Text>
        <TextInput
          ref={descriptionRef}
          onFocus={() => scrollToInput(descriptionRef)}
          style={[styles.input, styles.textArea]}
          placeholder="What's your collection?"
          placeholderTextColor="#555"
          value={description}
          onChangeText={setDescription}
          multiline
          numberOfLines={4}
          editable={!loading}
        />

        <LocationPicker
          chooseLocation={(value) => {
            setLocation(value);
            clearError("location");
          }}
        />
        {errors.location ? <Text style={styles.errorText}>{errors.location}</Text> : null}

        <Text style={styles.label}>Price (optional)</Text>
        <TextInput
          ref={priceRef}
          onFocus={() => scrollToInput(priceRef)}
          style={[styles.input, errors.price && styles.inputError]}
          placeholder="$ e.g. 24.95"
          placeholderTextColor="#555"
          value={price}
          onChangeText={(value) => {
            setPrice(value);
            clearError("price");
          }}
          keyboardType="decimal-pad"
          editable={!loading}
        />
        {errors.price ? <Text style={styles.errorText}>{errors.price}</Text> : null}

        <TagPicker
          addTag={(newItem) => {
            setTags((prev) => [...prev, newItem]);
            clearError("tags");
          }}
          removeTag={(itemToRemove) =>
            setTags((prev) => prev.filter((t) => t !== itemToRemove))
          }
        />
        {errors.tags ? <Text style={styles.errorText}>{errors.tags}</Text> : null}

        <Pressable
          style={[styles.button, submitDisabled && styles.buttonDisabled]}
          onPress={submitPost}
          disabled={submitDisabled}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>
              {imageUploading ? "Waiting for photo…" : "Submit Post"}
            </Text>
          )}
        </Pressable>
      </View>
    </ScrollView>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFD09A",
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 24,
    paddingBottom: 100, // Extra padding for ScrollView
  },
  title: {
    fontSize: 30,
    marginBottom: 20,
    textAlign: "center",
    fontWeight: "bold",
  },
  label: {
    fontSize: 16,
    fontWeight: "600",
    marginTop: 15,
    marginBottom: 5,
    color: "#333",
  },
  input: {
    width: "100%",
    backgroundColor: "#FFF8F0",
    padding: 12,
    borderRadius: 10,
    fontSize: 16,
    color: "#333", // Darker text color for input
  },
  textArea: {
    minHeight: 100,
    textAlignVertical: "top", // Required for Android multiline
  },
  button: {
    backgroundColor: "#7EA8D9",
    paddingVertical: 15,
    paddingHorizontal: 16,
    borderRadius: 8,
    marginTop: 30,
    alignItems: "center", // Better than alignSelf for full width
  },
  buttonDisabled: {
    backgroundColor: "#A0C1FF",
  },
  buttonText: {
    color: "#fff",
    fontSize: 16,
  },
  inputError: {
    borderWidth: 1,
    borderColor: "#D86D55",
  },
  errorText: {
    color: "#B5452F",
    fontSize: 14,
    marginTop: 6,
    textAlign: "center",
  },
});
