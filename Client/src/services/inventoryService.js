import axiosClient from '../api/axiosClient';

export const inventoryService = {
  async getStockRegisterOverview() {
    const { data } = await axiosClient.get("/inventory/register");
    return data.stock;
  },
  async getReelStock() {
    const { data } = await axiosClient.get('/inventory/reels');
    return data.stock;
  },
  // Add this:
  async getPhysicalReels() {
    const { data } = await axiosClient.get('/inventory/reels/physical');
    return data.reels;
  },
  async correctReelOriginalWeight(reelId, payload) {
    const { data } = await axiosClient.patch('/controls/reels/' + reelId + '/weight', payload);
    return data;
  }
};