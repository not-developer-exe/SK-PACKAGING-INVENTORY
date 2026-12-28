import axiosClient from '../api/axiosClient';

export const printingService = {
  async getCutSheetOptions() {
    const { data } = await axiosClient.get('/printing/cut-sheets');
    return data.batches || [];
  },
  async getDuplexOptions() { const { data } = await axiosClient.get('/printing/duplex'); return data.batches || []; },
  async getPrintedBatches() {
    const { data } = await axiosClient.get('/printing/batches');
    return data.batches || [];
  },
  async getRuns(params = {}) {
    const { data } = await axiosClient.get('/printing/runs', { params });
    return data.batches || [];
  },
  async recordRun(payload) {
    const { data } = await axiosClient.post('/printing/runs', payload);
    return data;
  }
};
