import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { axiosInstance } from "./axios";

// Push notifications: getting permission, telling the backend where to send them,
// and opening the right post when one is tapped. Push isn't set up on web, so
// everything here quietly does nothing there (the in-app list still works).

const supported = Platform.OS !== "web";
let currentToken = null;

// Show notifications as banners even while the app is open
if (supported) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

// Registers this phone for the signed-in user.
// ask: show the permission prompt if they haven't answered it yet. Without it,
// this only refreshes the token when permission was already given, so the app
// can call it on every launch without nagging.
// Returns true if notifications are on.
export const registerForPush = async ({ ask = false } = {}) => {
  if (!supported) return false;
  try {
    let { status, canAskAgain } = await Notifications.getPermissionsAsync();
    if (status !== "granted" && ask && canAskAgain) {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== "granted") return false;

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "Finds and updates",
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    currentToken = token;
    await axiosInstance.post("/notifications/push-token", { token, platform: Platform.OS });
    return true;
  } catch (err) {
    // Simulators and Expo Go can't always get a token; the in-app list still works
    console.log("Push registration failed:", err?.message || err);
    return false;
  }
};

// "granted" | "denied" | "undetermined", or "unsupported" on web
export const getPushStatus = async () => {
  if (!supported) return "unsupported";
  try {
    return (await Notifications.getPermissionsAsync()).status;
  } catch {
    return "unsupported";
  }
};

// Call before signing out, so this phone stops getting that account's notifications
export const unregisterPush = async () => {
  if (!currentToken) return;
  try {
    await axiosInstance.delete("/notifications/push-token", { data: { token: currentToken } });
  } catch (err) {
    console.log("Push unregister failed:", err?.message || err);
  }
  currentToken = null;
};

// Calls onOpen(data) when a notification is tapped, including the one that
// launched the app. data is { postId, type }. Returns a function that stops listening.
export const onNotificationOpened = (onOpen) => {
  if (!supported) return () => {};

  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (response) {
        onOpen(response.notification.request.content.data || {});
        Notifications.clearLastNotificationResponseAsync?.();
      }
    })
    .catch(() => {});

  const sub = Notifications.addNotificationResponseReceivedListener((response) =>
    onOpen(response.notification.request.content.data || {})
  );
  return () => sub.remove();
};

// Calls onReceive() when a notification arrives while the app is open
export const onNotificationReceived = (onReceive) => {
  if (!supported) return () => {};
  const sub = Notifications.addNotificationReceivedListener(() => onReceive());
  return () => sub.remove();
};

export const notificationApi = {
  // Returns { items, unread_count }
  list: async () => (await axiosInstance.get("/notifications")).data,
  unreadCount: async () => (await axiosInstance.get("/notifications/unread-count")).data.unread_count,
  markAllRead: async () => (await axiosInstance.post("/notifications/read")).data,

  getTagAlerts: async () => (await axiosInstance.get("/notifications/tag-alerts")).data,
  // Your alert for this tag, or null
  getTagAlert: async (tagId) => (await axiosInstance.get(`/notifications/tag-alerts/${tagId}`)).data,
  /** @param {string} tagId @param {{ radius_km: number | null, lat?: number | null, lng?: number | null, max_price?: number | null }} alert */
  saveTagAlert: async (tagId, alert) =>
    (await axiosInstance.put(`/notifications/tag-alerts/${tagId}`, alert)).data,
  deleteTagAlert: async (tagId) => (await axiosInstance.delete(`/notifications/tag-alerts/${tagId}`)).data,

  followPost: async (postId) => (await axiosInstance.put(`/notifications/posts/${postId}/follow`)).data,
  unfollowPost: async (postId) => (await axiosInstance.delete(`/notifications/posts/${postId}/follow`)).data,
};
