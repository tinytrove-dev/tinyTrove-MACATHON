import { supabase, createAuthClient, supabaseForToken, supabaseAdmin } from "../UserAuth.js";

export const signIn = async (req, res) => {
  try {
    const { email, password } = req.body;

    const { data, error } = await createAuthClient().auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      return res.status(401).json({ error: error.message });
    }

    res.json({ user: data.user, session: data.session });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const signUp = async (req, res) => {
  try {
    const { email, password, username, displayName } = req.body;

    if (!email || !password || !username) {
      return res.status(400).json({ error: "Email, password and username are required" });
    }

    // Create auth user
    const { data: authData, error: authError } = await createAuthClient().auth.signUp({
      email,
      password,
    });

    if (authError) {
      return res.status(400).json({ error: authError.message });
    }

    // Create profile (as the new user when Supabase returned a session,
    // i.e. email confirmation is off)
    if (authData.user) {
      // With email confirmation on there's no session yet, and the security
      // rules only let you create your own profile, so use the secret key
      const db = authData.session
        ? supabaseForToken(authData.session.access_token)
        : supabaseAdmin || supabase;

      const { error: profileError } = await db.from("profiles").insert([
        {
          id: authData.user.id,
          username: username.toLowerCase(),
          display_name: displayName,
          avatar_url: "",
        },
      ]);

      if (profileError) {
        return res.status(400).json({ error: profileError.message });
      }
    }

    res.json({
      user: authData.user,
      session: authData.session,
      message: "Sign up successful",
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const refreshSession = async (req, res) => {
  try {
    const { refresh_token } = req.body;

    if (!refresh_token) {
      return res.status(400).json({ error: "Refresh token is required" });
    }

    const { data, error } = await createAuthClient().auth.refreshSession({ refresh_token });

    if (error || !data.session) {
      return res.status(401).json({ error: error?.message || "Could not refresh session" });
    }

    res.json({ user: data.user, session: data.session });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const signOut = async (req, res) => {
  try {
    // Revokes only this device's session
    const { error } = await supabase.auth.admin.signOut(req.token, "local");

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    res.json({ message: "Signed out successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const getProfile = async (req, res) => {
  try {
    const { userId } = req.params;

    // Fetch Profile Info
    const { data: profileData, error: profileError } = await req.supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .single();

    if (profileError) {
      return res.status(404).json({ error: profileError.message });
    }

    res.json(profileData);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const getUserPosts = async (req, res) => {
  try {
    const { userId } = req.params;

    // Fetch User's Posts with linked Store and Tag data
    const { data: postsData, error: postsError } = await req.supabase
      .from('posts')
      .select(`
        *,
        stores ( name, address ),
        post_tags (
          treasure_tag ( name )
        )
      `)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (postsError) {
      return res.status(404).json({ error: postsError.message });
    }

    res.json(postsData);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const getUserCommunities = async (req, res) => {
  try {
    const { userId } = req.params;

    const { data: membershipData, error: membershipError } = await req.supabase
      .from('community_members')
      .select(`
        communities (*
          , creator:profiles (
              display_name,
              avatar_url
            )
        )
      `)
      .eq('user_id', userId);

    if (membershipError) {
      return res.status(404).json({ error: membershipError.message });
    }

    // CRITICAL: Extract the 'communities' object so the frontend sees '.id'
    // Instead of [{ communities: { id: 1 } }], it becomes [{ id: 1 }]
    const flattenedCommunities = membershipData.map(item => item.communities);

    res.json(flattenedCommunities);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};


export const isMember = async (req, res) => {
  try {
    const { communityId } = req.params;

    const { data, error } = await req.supabase
      .from("community_members")
      .select('role') // Join to get member info
      .eq("user_id", req.user.id)
      .eq("community_id", communityId);

    if (error) {
      return res.status(404).json({ error: error.message });
    }

    res.json({ isMember: data.length > 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};


// --- JOIN COMMUNITY ---
export const joinCommunity = async (req, res) => {
  try {
    const { communityId } = req.body;
    const userId = req.user.id;

    if (!communityId) {
      return res.status(400).json({ error: "Community ID is required" });
    }

    // 1. Insert the membership record
    const { data: joinData, error: joinError } = await req.supabase
      .from("community_members")
      .insert([{ user_id: userId, community_id: communityId }])
      .select()
      .single();

    if (joinError) {
      if (joinError.code === '23505') {
        return res.status(400).json({ error: "You are already a member." });
      }
      return res.status(400).json({ error: joinError.message });
    }

    // 2. Recount the community's members (a recount can't drift like +1 / -1)
    const { error: updateError } = await req.supabase.rpc("refresh_community_member_count", {
      cid: String(communityId),
    });

    if (updateError) {
      console.error("Member joined, but count failed to update:", updateError);
    }

    res.json({ message: "Successfully joined!", data: joinData });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// --- LEAVE COMMUNITY ---
export const leaveCommunity = async (req, res) => {
  try {
    const { communityId } = req.body;

    if (!communityId) {
      return res.status(400).json({ error: "Community ID is required" });
    }

    const { error } = await req.supabase
      .from("community_members")
      .delete()
      .eq("user_id", req.user.id)
      .eq("community_id", communityId);

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    const { error: countError } = await req.supabase.rpc("refresh_community_member_count", {
      cid: String(communityId),
    });
    if (countError) console.error("Member left, but count failed to update:", countError);

    res.json({ message: "Successfully left the community" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
