import React, { useState, useEffect, useRef } from "react";
import { StatusBar } from "expo-status-bar";
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  Image,
  ActivityIndicator,
  BackHandler,
  PanResponder,
  AppState,
} from "react-native";
import { setOnSessionExpired, restoreSession } from "./lib/axios";
import {
  notificationApi,
  registerForPush,
  onNotificationOpened,
  onNotificationReceived,
} from "./lib/notifications";

// --- SCREENS ---
import { LoginScreen } from './pages/Login';
import { ProfileScreen } from './pages/Profile';
import Feed from './pages/Feed';
import Map from './pages/Map'
import Post from './pages/Post';
import CreateCommunity from './pages/CommunityUpload';
import { Search } from './pages/Search';
import CommunityDetail from './pages/CommunityDetail';
import TreasureDetail from './pages/TreasureDetail';
import PostDetail from './pages/PostDetail';
import PostPager from './pages/PostPager';
import Notifications from './pages/Notifications';
import Button from './components/button';
import { SafeAreaView } from "react-native-safe-area-context";

const tabs = [
  { key: "feed", label: "Feed" },
  { key: "search", label: "Search" },
  { key: "post", label: "Post" },
  { key: "profile", label: "Profile" },
];

// Pages guests can't use; they see the sign-in screen instead
const SIGNED_IN_PAGES = ["post", "profile", "createCommunity", "notifications"];

// A route is { page, item }: `item` is whatever that page displays
// (a post, a store, map locations...). Keeping it on the route means
// going back always shows the right thing.
const HOME_ROUTE: { page: string; item: any } = { page: "feed", item: null };

export default function App() {
  // Auth State
  const [session, setSession] = useState(null);
  const [userId, setUserId] = useState(null);
  const [restoring, setRestoring] = useState(true); // loading the saved sign-in

  // Navigation State
  const [route, setRoute] = useState<{ page: string; item: any }>(HOME_ROUTE);
  const [history, setHistory] = useState<{ page: string; item: any }[]>([]);
  // Bumped when Feed is tapped while already showing, to scroll it to the top
  const [feedScrollSignal, setFeedScrollSignal] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);

  const navigate = (page: string, item: any = null) => {
    setHistory((prev) => [...prev, route]);
    setRoute({ page, item });
  };

  const goBack = () => {
    setRoute(history[history.length - 1] ?? HOME_ROUTE);
    setHistory((prev) => prev.slice(0, -1));
  };

  const openTab = (page) => {
    if (page === "feed" && route.page === "feed") {
      setFeedScrollSignal((n) => n + 1);
    }
    setHistory([]);
    setRoute({ page, item: null });
  };

  // After posting, show the new post; going back lands on the profile
  const handlePosted = (post) => {
    setHistory([{ page: "profile", item: null }]);
    setRoute({ page: "postDetail", item: post });
  };

  // Gestures and the hardware back button are set up once, so they read
  // the latest navigation state through this ref
  const canGoBack = history.length > 0 || route.page !== "feed";
  const hasHistory = history.length > 0; // the ← button is showing
  const backRef = useRef({ canGoBack, hasHistory, goBack });
  backRef.current = { canGoBack, hasHistory, goBack };

  // Android back button: go back a page instead of closing the app
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!backRef.current.canGoBack) return false; // on the feed: let Android close the app
      backRef.current.goBack();
      return true;
    });
    return () => sub.remove();
  }, []);

  // Swipe right from the left edge to go back, like iOS apps.
  // Only claims the touch once it's clearly a horizontal drag from the edge,
  // so taps and normal scrolling are unaffected.
  const swipeBack = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        backRef.current.hasHistory && g.x0 < 30 && g.dx > 12 && Math.abs(g.dy) < g.dx / 2,
      onPanResponderRelease: (_, g) => {
        if (g.dx > 70 || g.vx > 0.5) backRef.current.goBack();
      },
      onPanResponderTerminationRequest: () => false,
    })
  ).current;

  const handleLogout = () => {
    setSession(null);
    setUserId(null);
    openTab("feed");
  };

  // Stay signed in across launches
  useEffect(() => {
    restoreSession()
      .then((user) => {
        if (user) {
          setSession(user);
          setUserId(user.id);
        }
      })
      .finally(() => setRestoring(false));
  }, []);

  // Send the user back to the feed as a guest if their session can't be refreshed
  useEffect(() => {
    setOnSessionExpired(handleLogout);
    return () => setOnSessionExpired(null);
  }, []);

  // --- NOTIFICATIONS ---
  const refreshUnread = () => {
    if (!session) return;
    notificationApi.unreadCount().then(setUnreadCount).catch(() => {});
  };
  const refreshUnreadRef = useRef(refreshUnread);
  refreshUnreadRef.current = refreshUnread;

  // Signed in: keep this phone's push token up to date (without asking for
  // permission - that happens when they first turn on an alert or follow a post)
  useEffect(() => {
    if (!session) {
      setUnreadCount(0);
      return;
    }
    registerForPush();
    refreshUnread();
  }, [session]);

  // Recount unread when the app comes back to the front or a notification arrives
  useEffect(() => {
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshUnreadRef.current();
    });
    const stopReceiving = onNotificationReceived(() => refreshUnreadRef.current());
    return () => {
      appState.remove();
      stopReceiving();
    };
  }, []);

  // Tapping a notification (even one that launched the app) opens its post
  const openFromNotificationRef = useRef((data: any) => {});
  openFromNotificationRef.current = (data) => {
    refreshUnread();
    if (data?.postId) navigate("postDetail", { id: data.postId });
    else navigate("notifications");
  };
  useEffect(() => onNotificationOpened((data) => openFromNotificationRef.current(data)), []);

  const handleLoginSuccess = (user) => {
    setSession(user);
    setUserId(user?.id);
    // Return to whatever prompted the sign-in
    if (route.page === "login") goBack();
  };

  const requireSignIn = () => navigate("login");

  const page = route.page;
  const showsLogin = page === "login" || (!session && SIGNED_IN_PAGES.includes(page));
  const showBackButton = history.length > 0;

  // The feed stays mounted (just hidden) while you're in something opened from it,
  // so coming back keeps your scroll position and the posts already loaded
  const feedInStack = page === "feed" || history.some((r) => r.page === "feed");
  const showsFeed = page === "feed" && !showsLogin;

  const renderContent = () => {
    if (showsLogin) {
      return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
    }

    switch (page) {
      case "feed":
        return null; // rendered separately below so it survives navigation
      case "map":
        return (
          <Map
            locations={route.item || []}
            onPostSelect={(post) => navigate("postDetail", post)}
            onTreasureSelect={(treasure) => navigate("treasureDetail", treasure)}
          />
        );
      case "post":
        return <Post userId={userId} onPosted={handlePosted} />;
      case "search":
        return (
          <Search
            onStoreSelect={(store) =>
              navigate("map", [
                {
                  id: store.id,
                  storeId: store.id,
                  title: store.name,
                  address: store.address,
                  lat: store.lat,
                  lng: store.lng,
                },
              ])
            }
            onCommunitySelect={(community) => navigate("communityDetail", community)}
            onTreasureSelect={(treasure) => navigate("treasureDetail", treasure)}
          />
        );
      case 'profile':
        return (
          <ProfileScreen
            userId={userId}
            onLogout={handleLogout}
            onCommunitySelect={(community) => navigate("communityDetail", community)}
            onPostSelect={(post) => navigate("postDetail", post)}
            onCreateCommunity={() => navigate("createCommunity")}
          />
        );
      case "createCommunity":
        return <CreateCommunity userId={userId} onGoBack={goBack} />;
      case "communityDetail":
        return (
          <CommunityDetail
            community={route.item}
            userId={userId}
            onBack={goBack}
            onTreasureSelect={(treasure) => navigate("treasureDetail", treasure)}
            onPostSelect={(post, posts) =>
              navigate("postPager", { posts, index: Math.max(posts.indexOf(post), 0) })
            }
            onRequireSignIn={requireSignIn}
          />
        );
      case "treasureDetail":
        return (
          <TreasureDetail
            treasure={route.item}
            userId={userId}
            onBack={goBack}
            onPostSelect={(post) => navigate("postDetail", post)}
            onFindLocations={(locations) => navigate("map", locations)}
            onRequireSignIn={requireSignIn}
          />
        );
      case "postDetail":
        return (
          <PostDetail
            post={route.item}
            userId={userId}
            onBack={goBack}
            onOpenStore={(location) => navigate("map", [location])}
            onRequireSignIn={requireSignIn}
          />
        );
      case "postPager":
        return (
          <PostPager
            posts={route.item.posts}
            initialIndex={route.item.index}
            userId={userId}
            onBack={goBack}
            onOpenStore={(location) => navigate("map", [location])}
            onRequireSignIn={requireSignIn}
          />
        );
      case "notifications":
        return (
          <Notifications
            onPostSelect={(post) => navigate("postDetail", post)}
            onTreasureSelect={(treasure) => navigate("treasureDetail", treasure)}
            onRead={() => setUnreadCount(0)}
          />
        );
      default:
        return null;
    }
  };

  // The active tab stays highlighted while browsing pages opened from it
  const activeTab = [route, ...history.slice().reverse()]
    .map((r) => r.page)
    .find((p) => tabs.some((tab) => tab.key === p));

  if (restoring) {
    return (
      <View style={[styles.container, styles.centered]}>
        <StatusBar style="light" />
        <ActivityIndicator size="large" color="#71A5D3" />
      </View>
    );
  }

  return (
    <SafeAreaView edges={["bottom"]} style={styles.container}>
      <StatusBar style="light" />
      <View style={styles.header}>
        {showBackButton && (
          <View style={styles.backButtonWrapper}>
            <Button widthSize="icon" heightSize="icon" onClick={goBack}>
              ←
            </Button>
          </View>
        )}

        {session && !showsLogin && page !== "notifications" && (
          <Pressable
            style={styles.bellButton}
            onPress={() => navigate("notifications")}
            hitSlop={10}
            accessibilityLabel={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
          >
            <Text style={styles.bellIcon}>🔔</Text>
            {unreadCount > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{unreadCount > 9 ? "9+" : unreadCount}</Text>
              </View>
            )}
          </Pressable>
        )}

        {/* Login has its own large logo */}
        {!showsLogin && (
          <Image
            source={{ uri: "https://hhygpdtwzluzgvagrbqm.supabase.co/storage/v1/object/public/CommunityPictures/sketch1775967349277.png" }}
            style={{ width: 120, height: 120, alignSelf: 'center', paddingBottom: 0, marginTop: 0, marginBottom: -30 }}
            resizeMode="contain"
          />
        )}
      </View>

      <View style={styles.mainContent} {...swipeBack.panHandlers}>
        {feedInStack && (
          <View style={[styles.feedLayer, !showsFeed && styles.hidden]}>
            <Feed
              userId={userId}
              scrollToTopSignal={feedScrollSignal}
              onPostSelect={(post) => navigate("postDetail", post)}
              onRequireSignIn={requireSignIn}
            />
          </View>
        )}
        {!showsFeed && renderContent()}
      </View>

      <View style={styles.footer}>
        {tabs.map((tab) => (
          <Pressable
            key={tab.key}
            style={[styles.navButton, activeTab === tab.key && styles.activeButton]}
            onPress={() => openTab(tab.key)}
          >
            <Text style={[styles.navButtonText, activeTab === tab.key && styles.activeButtonText]}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#211A19" },
  centered: { justifyContent: "center", alignItems: "center" },
  header: {
    paddingTop: 0,
    paddingBottom: 0,
    marginTop: 0,
    marginBottom: 0,
    alignItems: "center",
    justifyContent: "center",

    borderBottomColor: "#211A19",
    position: "relative",
  },

  backButtonWrapper: {
    position: "absolute",
    left: 12,
    top: 40,
    zIndex: 1,

  },


  bellButton: {
    position: "absolute",
    right: 16,
    top: 44,
    zIndex: 1,
    padding: 4,
  },
  bellIcon: { fontSize: 26 },
  badge: {
    position: "absolute",
    top: -2,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: "#E4572E",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: "#FFF", fontSize: 11, fontWeight: "700" },

  mainContent: {
    flex: 1,
  },
  feedLayer: {
    flex: 1,
  },
  hidden: {
    display: "none",
  },
  footer: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingVertical: 14,
    paddingBottom: 14,
    backgroundColor: "#211A19",
    borderTopWidth: 1,
    borderTopColor: "#332a29",
  },
  navButton: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10 },
  activeButton: { backgroundColor: "#71A5D3" },
  navButtonText: { fontWeight: "600", color: "#FFE6C9", fontSize: 12 },
  activeButtonText: { color: "#FFF8F0" },
});
