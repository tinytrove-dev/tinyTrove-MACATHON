import { supabaseAdmin } from "../UserAuth.js";

const MAX_RADIUS_KM = 500;
const LIST_LIMIT = 50;

// --- PHONES ---
// POST { token, platform }. Called each launch, so a new token replaces the old one.
// Uses the secret key when available: if someone else last signed in on this
// phone, the row is theirs and Row Level Security wouldn't let us move it.
export const savePushToken = async (req, res) => {
  try {
    const token = String(req.body.token || "");
    if (!/^Expo(nent)?PushToken\[.+\]$/.test(token)) {
      return res.status(400).json({ error: "Not an Expo push token" });
    }

    const db = supabaseAdmin || req.supabase;
    const { error } = await db.from("push_tokens").upsert(
      [{ token, user_id: req.user.id, platform: req.body.platform || null, updated_at: new Date().toISOString() }],
      { onConflict: "token" }
    );
    if (error) return res.status(400).json({ error: error.message });

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// DELETE { token } on sign-out, so this phone stops getting your notifications
export const deletePushToken = async (req, res) => {
  try {
    const { error } = await req.supabase
      .from("push_tokens")
      .delete()
      .eq("token", String(req.body?.token || ""))
      .eq("user_id", req.user.id);
    if (error) return res.status(400).json({ error: error.message });

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// --- THE LIST ---
// Returns { items, unread_count }. Each item has its post's photo for a thumbnail.
export const getNotifications = async (req, res) => {
  try {
    const [list, unread] = await Promise.all([
      req.supabase
        .from("notifications")
        .select("id, type, title, body, post_id, tag_id, read_at, created_at, posts ( photo_url )")
        .eq("user_id", req.user.id)
        .order("created_at", { ascending: false })
        .limit(LIST_LIMIT),
      req.supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", req.user.id)
        .is("read_at", null),
    ]);
    if (list.error) return res.status(400).json({ error: list.error.message });

    res.json({
      items: list.data.map(({ posts, ...item }) => ({ ...item, photo_url: posts?.photo_url ?? null })),
      unread_count: unread.count ?? 0,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const getUnreadCount = async (req, res) => {
  try {
    const { count, error } = await req.supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", req.user.id)
      .is("read_at", null);
    if (error) return res.status(400).json({ error: error.message });

    res.json({ unread_count: count ?? 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const markAllRead = async (req, res) => {
  try {
    const { error } = await req.supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", req.user.id)
      .is("read_at", null);
    if (error) return res.status(400).json({ error: error.message });

    res.json({ unread_count: 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// --- TAG ALERTS ---
const ALERT_SELECT = "id, tag_id, lat, lng, radius_km, max_price, created_at, treasure_tag ( id, name, photo )";

// All of yours, for managing them in one place
export const getTagAlerts = async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from("tag_alerts")
      .select(ALERT_SELECT)
      .eq("user_id", req.user.id)
      .order("created_at", { ascending: false });
    if (error) return res.status(400).json({ error: error.message });

    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Your alert for one tag, or null
export const getTagAlert = async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from("tag_alerts")
      .select(ALERT_SELECT)
      .eq("user_id", req.user.id)
      .eq("tag_id", req.params.tagId)
      .maybeSingle();
    if (error) return res.status(400).json({ error: error.message });

    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const optionalNumber = (value) => (value == null || value === "" ? null : Number(value));

// PUT { radius_km, lat, lng, max_price }. radius_km null = anywhere (lat/lng then optional,
// used only to say how far away a find is). max_price null = any price.
export const saveTagAlert = async (req, res) => {
  try {
    const radius = optionalNumber(req.body.radius_km);
    const lat = optionalNumber(req.body.lat);
    const lng = optionalNumber(req.body.lng);
    const maxPrice = optionalNumber(req.body.max_price);

    if (radius != null && !(radius > 0 && radius <= MAX_RADIUS_KM)) {
      return res.status(400).json({ error: `Distance must be between 0 and ${MAX_RADIUS_KM} km` });
    }
    const hasCentre = lat != null && lng != null;
    if (hasCentre && !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) {
      return res.status(400).json({ error: "That location isn't valid" });
    }
    if (radius != null && !hasCentre) {
      return res.status(400).json({ error: "Turn on location to get alerts near you, or choose Anywhere" });
    }
    if (maxPrice != null && !(maxPrice > 0 && maxPrice < 100000)) {
      return res.status(400).json({ error: "Enter a price above $0, or leave it empty" });
    }

    const { data, error } = await req.supabase
      .from("tag_alerts")
      .upsert(
        [{
          user_id: req.user.id,
          tag_id: req.params.tagId,
          radius_km: radius,
          lat: hasCentre ? lat : null,
          lng: hasCentre ? lng : null,
          max_price: maxPrice,
        }],
        { onConflict: "user_id,tag_id" }
      )
      .select(ALERT_SELECT)
      .single();
    if (error) return res.status(400).json({ error: error.message });

    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const deleteTagAlert = async (req, res) => {
  try {
    const { error } = await req.supabase
      .from("tag_alerts")
      .delete()
      .eq("user_id", req.user.id)
      .eq("tag_id", req.params.tagId);
    if (error) return res.status(400).json({ error: error.message });

    res.json(null);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// --- FOLLOWING POSTS ---
export const followPost = async (req, res) => {
  try {
    const { error } = await req.supabase
      .from("post_follows")
      .upsert([{ user_id: req.user.id, post_id: req.params.postId }], { onConflict: "user_id,post_id" });
    if (error) return res.status(400).json({ error: error.message });

    res.json({ following: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const unfollowPost = async (req, res) => {
  try {
    const { error } = await req.supabase
      .from("post_follows")
      .delete()
      .eq("user_id", req.user.id)
      .eq("post_id", req.params.postId);
    if (error) return res.status(400).json({ error: error.message });

    res.json({ following: false });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
