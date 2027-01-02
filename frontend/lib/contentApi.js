import { axiosInstance } from "./axios";

export const contentApi = {
  // Returns { mode: "popular" | "personalized", items, has_more }
  getFeed: async (offset = 0, limit = 20) => {
    const response = await axiosInstance.get("/feed", { params: { offset, limit } });
    return response.data;
  },

  getComments: async (postId) => {
    const response = await axiosInstance.get(`/content/posts/${postId}/comments`);
    return response.data;
  },

  // Returns { communities, stores, treasures }
  search: async (query) => {
    const response = await axiosInstance.get("/content/search", { params: { q: query } });
    return response.data;
  },

  getPost: async (postId) => {
    const response = await axiosInstance.get(`/content/posts/${postId}`);
    return response.data;
  },

  getTreasures: async () => {
    const response = await axiosInstance.get("/content/treasures");
    return response.data;
  },

  getTreasurePosts: async (treasureId) => {
    const response = await axiosInstance.get(`/content/treasures/${treasureId}/posts`);
    return response.data;
  },

  getTreasureCommunity: async (treasureId) => {
    const response = await axiosInstance.get(`/content/treasures/${treasureId}/community`);
    return response.data;
  },

  // Returns { treasures, posts, can_manage } (can_manage: the viewer created this community)
  getCommunityContent: async (communityId) => {
    const response = await axiosInstance.get(`/content/communities/${communityId}/content`);
    return response.data;
  },

  getStores: async () => {
    const response = await axiosInstance.get("/content/stores");
    return response.data;
  },

  // Returns { treasures, posts } for a store, or a typed location with no store
  getPlaceContent: async ({ storeId, name }) => {
    const response = await axiosInstance.get("/content/place-content", {
      params: { store_id: storeId || undefined, name: name || undefined },
    });
    return response.data;
  },

  createStore: async (name) => {
    const response = await axiosInstance.post("/content/stores", { name });
    return response.data;
  },
};
