import { axiosInstance } from "./axios";

// The signed-in user is taken from the session token, so no userId is sent.
export const postApi = {
  /** @param {number | null} [price] */
  createPost: async (image, description, location, tags, price = null) => {
    try {
      const response = await axiosInstance.post("/post/create-post", {
        image,
        description,
        location,
        tags,
        price,
      });
      return response.data;
    } catch (err) {
      console.log("Create Post Error: ", err);
      // Re-throw so the Post page knows it failed
      throw err;
    }
  },
  createCommunity: async (
    name,
    description,
    photoUrl,
    bannerUrl,
    tags,
    themeColor
  ) => {
    try {
      const response = await axiosInstance.post("/post/create-community", {
        name: name,
        description: description,
        photo_url: photoUrl,
        banner_url: bannerUrl,
        tags: tags,
        theme_color: themeColor
      });

      return response.data;

    } catch (err) {
      console.log("Create Community Error: ", err);
      throw err;
    }
  },
  // Finds or creates tags by name. Returns [{ id, name, photo, created? }] in the same order.
  findOrCreateTags: async (names) => {
    const response = await axiosInstance.post("/post/tags", { names });
    return response.data;
  },
  // Community creator only. Returns the community's tags after the change.
  /** @param {string} communityId @param {{ add?: string[], remove?: string[] }} changes */
  updateCommunityTags: async (communityId, changes) => {
    const { add = [], remove = [] } = changes;
    const response = await axiosInstance.put(`/post/communities/${communityId}/tags`, { add, remove });
    return response.data;
  },
  // Community creator only. Tags often used on the community's posts: [{ id, name, photo, post_count }]
  getSuggestedCommunityTags: async (communityId) => {
    const response = await axiosInstance.get(`/post/communities/${communityId}/suggested-tags`);
    return response.data;
  },
  // status: "validated" | "sold_out" | "not_real", or null to clear your check.
  // location: { lat, lng, accuracy } - needed when the post's store location is known.
  // Returns { validation_count, sold_out_count, not_real_count, stock_status, stock_updated_at, my_status }
  setCheck: async (postId, status, location) => {
    const response = status
      ? await axiosInstance.put(`/post/${postId}/check`, { status, ...location })
      : await axiosInstance.delete(`/post/${postId}/check`);
    return response.data;
  },
  addComment: async (postId, body) => {
    const response = await axiosInstance.post(`/post/${postId}/comments`, { body });
    return response.data;
  },
  // bucket: "Posts" | "ProfilePictures". base64 is the image's base64 data.
  // The backend uploads it as the signed-in user and returns the image's public URL.
  uploadImage: async (bucket, base64) => {
    const response = await axiosInstance.post("/post/upload-image", { bucket, base64 });
    return response.data.url;
  },
};
