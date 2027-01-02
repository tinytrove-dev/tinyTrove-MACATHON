import { TAG_SELECT, withCommunity } from "./contentController.js";
import { notifyNewPost } from "../lib/notify.js";

export const createPost = async (req, res) => {
  try {
    // 1. Extract the incoming data
    const { image, description, location, tags } = req.body;
    // Optional. Anything that isn't a sensible amount is saved as no price.
    const price = Number(req.body.price);
    const validPrice =
      req.body.price != null && req.body.price !== "" && Number.isFinite(price) && price >= 0 && price < 100000
        ? Math.round(price * 100) / 100
        : null;
    const userId = req.user.id;
    const normalizedTags = Array.isArray(tags)
      ? tags.filter((tag) => tag?.id)
      : [];

    if (normalizedTags.length === 0) {
      return res.status(400).json({ error: "At least one tag is required" });
    }

    if (!location) {
      return res.status(400).json({ error: "Location is required" });
    }

    // 2. Link the post to its store (location is the store's name), so checks can
    // tell whether someone is actually there
    const { data: store, error: storeError } = await req.supabase
      .from("stores")
      .select("id")
      .ilike("name", String(location))
      .limit(1)
      .maybeSingle();

    if (storeError) console.error("Store lookup failed:", storeError);

    // 3. Insert into the database
    const { data: postData, error: postError } = await req.supabase
      .from("posts")
      .insert([
        {
          user_id: userId,
          photo_url: image,
          caption: description,
          location: location,
          store_id: store?.id ?? null,
          price: validPrice,
          // The current schema still expects a single treasure_tag FK on posts.
          treasure_tag: normalizedTags[0].id,
        },
      ])
      .select();

    // 4. Check for database errors specific to THIS query
    if (postError) {
      console.error("Database Error:", postError);
      return res.status(400).json({ error: postError.message });
    }

    const tagRows = normalizedTags.map((tag) => ({
      post_id: postData[0].id,
      tag_id: tag.id,
    }));

    const { error: tagError } = await req.supabase
      .from("post_tags")
      .insert(tagRows);

    if (tagError) throw tagError;

    // You hear about sell-outs and comments on your own finds
    const { error: followError } = await req.supabase
      .from("post_follows")
      .insert([{ user_id: userId, post_id: postData[0].id }]);
    if (followError) console.error("Auto-follow failed:", followError.message);

    // 5. Send the newly created post data back to the app
    res.status(201).json(postData);

    // 6. Tell people with alerts for these tags (after responding, so it can't slow posting)
    notifyNewPost(postData[0], tagRows.map((row) => row.tag_id));

  } catch (err) {
    console.error("Server Error:", err);
    res.status(500).json({ error: err.message });
  }
};
export const createCommunity = async (req, res) => {
  try {
    // 1. Extract the incoming data
    const {
      name,
      description,
      photo_url,
      banner_url,
      tags,
      theme_color
    } = req.body;
    const userId = req.user.id;

    // 2. Safety check: need a Name
    if (!name) {
      return res.status(400).json({ error: "Community Name is required" });
    }

    // 3. STEP ONE: Create the Community (with safe null fallbacks)
    const { data: communityData, error: communityError } = await req.supabase
      .from("communities")
      .insert([
        {
          creator_id: userId,
          name: name,
          description: description || null,
          photo_url: photo_url || null,
          banner_url: banner_url || null,
          tags: tags && tags.length > 0 ? tags : null,
          theme_color: theme_color || null,
          number_of_members: 1 // Start at 1 because the creator is about to join!
        },
      ])
      .select();

    // Check if community creation failed
    if (communityError) {
      console.error("Database Error (Community):", communityError);
      return res.status(400).json({ error: communityError.message });
    }

    const newCommunity = communityData[0];

    // 4. STEP TWO: Auto-Join the Creator
    // We use the ID of the community we just created above!
    const { error: memberError } = await req.supabase
      .from("community_members")
      .insert([
        {
          community_id: newCommunity.id,
          user_id: userId,
          // 'joined_at' will be set automatically by Supabase defaults
        }
      ]);

    if (memberError) {
      // We log this, but we don't crash the server because the community WAS created successfully.
      console.error("Failed to auto-join creator to community:", memberError);
    } else {
      console.log(`Successfully created '${name}' and added creator!`);
    }

    // 5. Send the new community back to the mobile app
    res.status(201).json(newCommunity);

  } catch (err) {
    console.error("Server Error:", err);
    res.status(500).json({ error: err.message });
  }
};

const MAX_TAG_LENGTH = 40;
const MAX_TAGS_PER_REQUEST = 20;

// Trims, collapses spaces and drops blanks and case-insensitive repeats
const cleanTagNames = (names) => {
  const seen = new Set();
  const cleaned = [];
  for (const raw of Array.isArray(names) ? names : []) {
    const name = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TAG_LENGTH);
    const key = name.toLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      cleaned.push(name);
    }
  }
  return cleaned;
};

// Finds or creates tags by name, so a post can use tags that don't exist yet.
// Body: { names: string[] }. Returns the tags in the order given, each with
// `created: true` when it was new.
export const findOrCreateTags = async (req, res) => {
  try {
    const names = cleanTagNames(req.body.names);

    if (names.length === 0) {
      return res.status(400).json({ error: "Enter at least one tag name" });
    }
    if (names.length > MAX_TAGS_PER_REQUEST) {
      return res.status(400).json({ error: `You can add up to ${MAX_TAGS_PER_REQUEST} tags at once` });
    }

    // The tag list is small, so match names here rather than building a
    // case-insensitive filter out of user input
    const { data: existing, error: fetchError } = await req.supabase
      .from("treasure_tag")
      .select(TAG_SELECT);

    if (fetchError) return res.status(400).json({ error: fetchError.message });

    const byName = new Map(
      (existing || []).map((tag) => [tag.name.trim().toLowerCase(), withCommunity(tag)])
    );
    const missing = names.filter((name) => !byName.has(name.toLowerCase()));

    if (missing.length > 0) {
      const { data: inserted, error: insertError } = await req.supabase
        .from("treasure_tag")
        .insert(missing.map((name) => ({ name })))
        .select("id,name,photo");

      if (insertError) return res.status(400).json({ error: insertError.message });

      for (const tag of inserted) {
        byName.set(tag.name.toLowerCase(), { ...tag, community: null, created: true });
      }
    }

    res.status(missing.length > 0 ? 201 : 200).json(names.map((name) => byName.get(name.toLowerCase())));
  } catch (err) {
    console.error("Tag creation failed:", err);
    res.status(500).json({ error: err.message });
  }
};

// --- COMMUNITY TAGS ---
// Tags live in one shared pool. A community's creator picks which of them
// belong to the community; its page then shows every post with those tags.

const communityIdFrom = (req) => String(req.params.communityId).replace(/^community-/, "");

// Sends a 403/404 and returns null unless the signed-in user created the community.
// The database enforces the same rule (see backend/sql/community_tags_policies.sql).
const requireCommunityCreator = async (req, res) => {
  const communityId = communityIdFrom(req);
  const { data: community, error } = await req.supabase
    .from("communities")
    .select("id, creator_id")
    .eq("id", communityId)
    .maybeSingle();

  if (error) {
    res.status(400).json({ error: error.message });
    return null;
  }
  if (!community) {
    res.status(404).json({ error: "Community not found" });
    return null;
  }
  if (community.creator_id !== req.user.id) {
    res.status(403).json({ error: "Only the community's creator can change its tags" });
    return null;
  }
  return community;
};

// Body: { add: tagId[], remove: tagId[] }. Returns the community's tags afterwards.
export const updateCommunityTags = async (req, res) => {
  try {
    const community = await requireCommunityCreator(req, res);
    if (!community) return;

    const ids = (list) => [...new Set((Array.isArray(list) ? list : []).map(String).filter(Boolean))];
    const add = ids(req.body.add);
    const remove = ids(req.body.remove).filter((id) => !add.includes(id));

    if (add.length + remove.length > 100) {
      return res.status(400).json({ error: "Too many changes at once" });
    }

    const { data: current, error: currentError } = await req.supabase
      .from("community_treasures")
      .select("treasure_id")
      .eq("community_id", community.id);

    if (currentError) return res.status(400).json({ error: currentError.message });

    const linked = new Set((current || []).map((row) => String(row.treasure_id)));
    const toInsert = add.filter((id) => !linked.has(id));

    if (toInsert.length > 0) {
      const { error } = await req.supabase
        .from("community_treasures")
        .insert(toInsert.map((treasure_id) => ({ community_id: community.id, treasure_id })));
      if (error) return res.status(400).json({ error: error.message });
    }

    if (remove.length > 0) {
      const { error } = await req.supabase
        .from("community_treasures")
        .delete()
        .eq("community_id", community.id)
        .in("treasure_id", remove);
      if (error) return res.status(400).json({ error: error.message });
    }

    const { data: links, error: linksError } = await req.supabase
      .from("community_treasures")
      .select("treasure_tag ( id, name, descriptor, photo )")
      .eq("community_id", community.id);

    if (linksError) return res.status(400).json({ error: linksError.message });

    res.json((links || []).map((row) => row.treasure_tag).filter(Boolean));
  } catch (err) {
    console.error("Updating community tags failed:", err);
    res.status(500).json({ error: err.message });
  }
};

// Tags that keep appearing on this community's posts but aren't in the
// community yet, most-used first: [{ id, name, photo, post_count }]
export const getSuggestedCommunityTags = async (req, res) => {
  try {
    const community = await requireCommunityCreator(req, res);
    if (!community) return;

    const { data: links, error: linksError } = await req.supabase
      .from("community_treasures")
      .select("treasure_id")
      .eq("community_id", community.id);

    if (linksError) return res.status(400).json({ error: linksError.message });

    const communityTagIds = (links || []).map((row) => String(row.treasure_id));
    if (communityTagIds.length === 0) return res.json([]);

    // Posts already in the community...
    const { data: communityPosts, error: postsError } = await req.supabase
      .from("post_tags")
      .select("post_id")
      .in("tag_id", communityTagIds);

    if (postsError) return res.status(400).json({ error: postsError.message });

    const postIds = [...new Set((communityPosts || []).map((row) => row.post_id))];
    if (postIds.length === 0) return res.json([]);

    // ...and the other tags those posts carry
    const { data: otherTags, error: otherError } = await req.supabase
      .from("post_tags")
      .select("tag_id, treasure_tag ( id, name, photo )")
      .in("post_id", postIds);

    if (otherError) return res.status(400).json({ error: otherError.message });

    const inCommunity = new Set(communityTagIds);
    const counts = new Map();
    for (const row of otherTags || []) {
      const tag = row.treasure_tag;
      if (!tag || inCommunity.has(String(tag.id))) continue;
      const entry = counts.get(tag.id) ?? { ...tag, post_count: 0 };
      entry.post_count += 1;
      counts.set(tag.id, entry);
    }

    res.json(
      [...counts.values()]
        .sort((a, b) => b.post_count - a.post_count || a.name.localeCompare(b.name))
        .slice(0, 10)
    );
  } catch (err) {
    console.error("Suggesting community tags failed:", err);
    res.status(500).json({ error: err.message });
  }
};

