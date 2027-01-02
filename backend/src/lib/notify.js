// Sends notifications: saves each one to the person's in-app list and pushes it to
// their phones through Expo's push service.
//
// Everything here runs after the response has been sent, so a slow push never
// holds up posting or commenting, and a failed one only gets logged.
// It uses the secret-key client, because it reads other people's alerts and
// phones, which Row Level Security rightly hides from the user making the request.
import { supabaseAdmin as admin } from "../UserAuth.js";
import { distanceMetres, getStoreLocation, getPlaceLocation } from "./geocode.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_BATCH_SIZE = 100; // Expo's limit per request
const TAG_PUSH_COOLDOWN_MS = 60 * 60 * 1000; // a tag alert pushes at most once an hour

const background = (label, work) => {
  if (!admin) return;
  Promise.resolve()
    .then(work)
    .catch((err) => console.error(`${label} failed:`, err));
};

const formatDistance = (metres) =>
  metres < 1000 ? `${Math.round(metres / 50) * 50 || 50} m` : `${(metres / 1000).toFixed(metres < 10000 ? 1 : 0)} km`;

const formatPrice = (price) => `$${Number(price) % 1 ? Number(price).toFixed(2) : Number(price)}`;

const truncate = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// items: [{ user_id, type, title, body, post_id, tag_id?, push? }]
// push: false saves it to the list without buzzing their phone
const deliver = async (items) => {
  if (!items.length) return;

  const rows = items.map(({ push, ...row }) => row);
  const { error } = await admin.from("notifications").insert(rows);
  if (error) console.error("Saving notifications failed:", error.message);

  const toPush = items.filter((item) => item.push !== false);
  if (!toPush.length) return;

  const { data: tokens, error: tokenError } = await admin
    .from("push_tokens")
    .select("token, user_id")
    .in("user_id", [...new Set(toPush.map((item) => item.user_id))]);
  if (tokenError) throw tokenError;

  const messages = toPush.flatMap((item) =>
    tokens
      .filter((t) => t.user_id === item.user_id)
      .map((t) => ({
        to: t.token,
        title: item.title,
        body: item.body || undefined,
        sound: "default",
        data: { postId: item.post_id, type: item.type },
      }))
  );

  // Phones that uninstalled the app or turned notifications off
  const deadTokens = [];
  for (let i = 0; i < messages.length; i += EXPO_BATCH_SIZE) {
    const batch = messages.slice(i, i + EXPO_BATCH_SIZE);
    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(batch),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      console.error("Expo push failed:", response.status, result);
      continue;
    }
    result?.data?.forEach((ticket, j) => {
      if (ticket.details?.error === "DeviceNotRegistered") deadTokens.push(batch[j].to);
      else if (ticket.status === "error") console.warn("Push not sent:", ticket.message);
    });
  }

  if (deadTokens.length) {
    await admin.from("push_tokens").delete().in("token", deadTokens);
  }
};

// "Labubu" and "Kmart Chadstone" for a post, for notification text
const describePost = async (postId) => {
  const { data } = await admin
    .from("posts")
    .select("location, stores ( name ), post_tags ( treasure_tag ( name ) )")
    .eq("id", postId)
    .maybeSingle();
  const tag = data?.post_tags?.map((t) => t.treasure_tag?.name).find(Boolean) || "A find";
  const place = data?.stores?.name || data?.location || null;
  return { tag, place };
};

// --- NEW POSTS -> TAG ALERTS ---
// post: the inserted row (id, user_id, location, store_id, price). tagIds: its tags.
export const notifyNewPost = (post, tagIds) =>
  background("New post notifications", async () => {
    const { data: alerts, error } = await admin
      .from("tag_alerts")
      .select("id, user_id, tag_id, lat, lng, radius_km, max_price, last_pushed_at, treasure_tag ( name )")
      .in("tag_id", tagIds)
      .neq("user_id", post.user_id);
    if (error) throw error;
    if (!alerts.length) return;

    // Where the post was found: its store, or else its typed location
    const { data: store } = post.store_id
      ? await admin.from("stores").select("id, name, address, lat, lng, radius_m").eq("id", post.store_id).maybeSingle()
      : { data: null };
    const place = store
      ? await getStoreLocation(store).catch(() => null)
      : await getPlaceLocation(post.location).catch(() => null);

    // Each person hears about a post once, however many of their alerts it matches
    const matches = new Map();
    for (const alert of alerts) {
      const hasCentre = alert.lat != null && alert.lng != null;
      const distance = place && hasCentre ? distanceMetres(place.lat, place.lng, alert.lat, alert.lng) : null;

      if (alert.radius_km != null) {
        if (distance == null) continue; // can't tell whether it's close enough
        if (distance > Number(alert.radius_km) * 1000) continue;
      }
      // No price on the post: let it through, it might well be under
      if (alert.max_price != null && post.price != null && Number(post.price) > Number(alert.max_price)) continue;

      const match = matches.get(alert.user_id) ?? { alerts: [], distance };
      match.alerts.push(alert);
      matches.set(alert.user_id, match);
    }
    if (!matches.size) return;

    const now = Date.now();
    const pushedAlertIds = [];
    const items = [...matches].map(([userId, { alerts: matched, distance }]) => {
      const names = matched.map((a) => a.treasure_tag?.name).filter(Boolean);
      const nearby = matched.some((a) => a.radius_km != null);
      const title =
        names.slice(0, 2).join(" + ") + (names.length > 2 ? ` +${names.length - 2}` : "") +
        (nearby ? " spotted nearby" : " spotted");
      const body = [
        store?.name || post.location,
        distance != null ? `${formatDistance(distance)} away` : null,
        post.price != null ? formatPrice(post.price) : null,
      ].filter(Boolean).join(" · ");

      // Still goes in their list when it's too soon to buzz them again
      const push = matched.some(
        (a) => !a.last_pushed_at || now - new Date(a.last_pushed_at).getTime() > TAG_PUSH_COOLDOWN_MS
      );
      if (push) pushedAlertIds.push(...matched.map((a) => a.id));

      return { user_id: userId, type: "tag_nearby", title, body, post_id: post.id, tag_id: matched[0].tag_id, push };
    });

    if (pushedAlertIds.length) {
      await admin.from("tag_alerts").update({ last_pushed_at: new Date(now).toISOString() }).in("id", pushedAlertIds);
    }
    await deliver(items);
  });

// --- FOLLOWED POSTS ---
const notifyFollowers = (label, postId, actorId, buildMessage) =>
  background(label, async () => {
    const { data: follows, error } = await admin
      .from("post_follows")
      .select("user_id")
      .eq("post_id", postId)
      .neq("user_id", actorId);
    if (error) throw error;
    if (!follows.length) return;

    const message = buildMessage(await describePost(postId));
    await deliver(follows.map((f) => ({ user_id: f.user_id, post_id: postId, ...message })));
  });

// Only when the post's shown status actually flips to sold out or in stock
export const notifyStockChange = (postId, actorId, from, to) => {
  if (from === to || !to) return;
  notifyFollowers("Stock notifications", postId, actorId, ({ tag, place }) => ({
    type: "stock_change",
    title:
      to === "sold_out"
        ? `${tag} reported sold out`
        : from === "sold_out"
          ? `${tag} is back in stock`
          : `${tag} confirmed in stock`,
    body: place ? `at ${place}` : null,
  }));
};

export const notifyComment = (postId, actorId, username, text) =>
  notifyFollowers("Comment notifications", postId, actorId, ({ tag, place }) => ({
    type: "comment",
    title: `New comment on ${tag}${place ? ` at ${place}` : ""}`,
    body: truncate(`${username ? `${username}: ` : ""}${text}`, 140),
  }));
