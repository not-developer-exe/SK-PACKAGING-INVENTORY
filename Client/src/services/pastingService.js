import axiosClient from '../api/axiosClient';
export const pastingService = {
  async getDieCutSpecifications() { const { data } = await axiosClient.get('/pasting/die-cut-specifications'); return data.products || []; },
  async getFacingMaterial() { const { data } = await axiosClient.get('/pasting/facing-material'); return data.batches || []; },
  async getAvailableTwoPlySheets() { const { data } = await axiosClient.get('/pasting/two-ply-sheets'); return data.sheets || []; },
  async receiveFacingMaterial(payload) { const { data } = await axiosClient.post('/pasting/facing-material', payload); return data.batch; },
  async updateFacingMaterial(id, payload) { const { data } = await axiosClient.patch('/pasting/facing-material/' + id, payload); return data.batch; },
  async reverseFacingMaterial(id, reason) { const { data } = await axiosClient.delete('/pasting/facing-material/' + id, { data: { reason } }); return data; },
  async getPastingRuns() { const { data } = await axiosClient.get('/pasting/runs'); return data.runs || []; },
  async recordPasting(payload) { const { data } = await axiosClient.post('/pasting/runs', payload); return data; }
};
