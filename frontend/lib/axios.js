import axios from "axios";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

// Set EXPO_PUBLIC_MY_IP_ADDRESS in frontend/.env to your computer's LAN IP
// so a phone running Expo Go can reach the backend.
const host = process.env.EXPO_PUBLIC_MY_IP_ADDRESS || "localhost";
const baseURL = process.env.EXPO_PUBLIC_API_URL || `http://${host}:3000/api`;

export const axiosInstance = axios.create({ baseURL });

// --- SESSION ---
// Kept in memory for requests and saved to the device so the user stays
// signed in after the app restarts.
let session = null;
let onSessionExpired = null;

const SESSION_KEY = "tinytrove.session";

// SecureStore (iOS Keychain / Android Keystore) isn't available on web
const storage = Platform.OS === "web"
  ? {
      getItemAsync: async (key) => globalThis.localStorage?.getItem(key) ?? null,
      setItemAsync: async (key, value) => globalThis.localStorage?.setItem(key, value),
      deleteItemAsync: async (key) => globalThis.localStorage?.removeItem(key),
    }
  : SecureStore;

export const setSession = (newSession) => {
  session = newSession;
  if (!newSession) return;
  // Only what's needed to resume: SecureStore values should stay under 2KB
  const saved = {
    access_token: newSession.access_token,
    refresh_token: newSession.refresh_token,
    user: { id: newSession.user?.id },
  };
  storage.setItemAsync(SESSION_KEY, JSON.stringify(saved)).catch((err) =>
    console.warn("Couldn't save session", err)
  );
};

export const clearSession = () => {
  session = null;
  storage.deleteItemAsync(SESSION_KEY).catch(() => {});
};

// Loads the session saved by a previous launch. Returns its user ({ id }) or null.
// An expired access token is fine: the first request that gets a 401 refreshes it.
export const restoreSession = async () => {
  try {
    const raw = await storage.getItemAsync(SESSION_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (!saved?.refresh_token || !saved.user?.id) return null;
    session = saved;
    return saved.user;
  } catch (err) {
    console.warn("Couldn't restore session", err);
    return null;
  }
};

// Called when the session can't be refreshed, so the app can show Login
export const setOnSessionExpired = (callback) => {
  onSessionExpired = callback;
};

axiosInstance.interceptors.request.use((config) => {
  if (session?.access_token) {
    config.headers.Authorization = `Bearer ${session.access_token}`;
  }
  return config;
});

// On a 401, try one refresh, then replay the original request
let refreshPromise = null;

axiosInstance.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const isAuthRoute = original?.url?.startsWith("/user-auth/sign-") || original?.url === "/user-auth/refresh";

    if (error.response?.status !== 401 || !session?.refresh_token || original._retried || isAuthRoute) {
      return Promise.reject(error);
    }

    original._retried = true;

    try {
      refreshPromise ??= axios
        .post(`${baseURL}/user-auth/refresh`, { refresh_token: session.refresh_token })
        .finally(() => { refreshPromise = null; });

      const { data } = await refreshPromise;
      setSession(data.session);
      return axiosInstance(original);
    } catch (refreshError) {
      clearSession();
      onSessionExpired?.();
      return Promise.reject(error);
    }
  }
);
