import api from "@/lib/axios";

export interface WeightDisputeBatch {
  id: string;
  fileName: string;
  totalRows: number;
  eligibleRows: number;
  status: string;
  createdAt: string;
}

export interface WeightDisputeValidationError {
  row: number;
  column: string;
  message: string;
}

export interface WeightDisputeDuplicate {
  row: number;
  awb: string;
  carrierName: string;
  reason: string;
}

export interface WeightDisputeUploadResult {
  success: boolean;
  batchId: string | null;
  fileName: string;
  totalRows: number;
  processedRows: number;
  eligibleRows: number;
  ineligibleRows: number;
  duplicateCount: number;
  duplicateEntries: WeightDisputeDuplicate[];
  status: string;
  message?: string;
}

export const WeightDisputeService = {
  async upload(file: File): Promise<WeightDisputeUploadResult> {
    const body = new FormData();
    body.append("file", file);
    const response = await api.post("/weight-disputes/upload", body);
    return response.data;
  },

  async history(): Promise<WeightDisputeBatch[]> {
    const response = await api.get("/weight-disputes/history");
    return response.data;
  },

  async report(startDate: string, endDate: string) {
    return api.get("/weight-disputes/report", {
      params: { startDate, endDate },
      responseType: "blob",
    });
  },
};
