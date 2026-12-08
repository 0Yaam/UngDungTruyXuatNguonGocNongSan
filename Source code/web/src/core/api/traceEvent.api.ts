import axiosClient from './axiosClient';
import type {
  TraceEvent,
  FullTrace,
  Product,
  VerifyResult,
  TraceEventMutationResponse,
} from '../types';

export const traceEventApi = {
  listPublicProducts: (q?: string, limit = 12) =>
    axiosClient.get<{ products: Product[]; count: number }>('/public/products', {
      params: { ...(q ? { q } : {}), limit },
    }),

  getFullTrace: (productId: string) =>
    axiosClient.get<FullTrace>(`/public/trace/${encodeURIComponent(productId)}`),

  getInternalTrace: (productId: string) =>
    axiosClient.get<FullTrace>(`/trace/${productId}`),

  verify: (eventId: string) =>
    axiosClient.get<VerifyResult>(`/trace/verify/${eventId}`),

  getByProduct: (productId: string) =>
    axiosClient.get<{ events: TraceEvent[]; count: number }>(`/trace/events/product/${productId}`),

  create: (data: {
    product: string;
    eventType: string;
    description: string;
    details?: Record<string, unknown>;
    images?: Array<string | { path: string; filename?: string }>;
    videos?: Array<string | { path: string; filename?: string; mimeType?: string }>;
  }) =>
    axiosClient.post<TraceEventMutationResponse>('/trace/events', data),

  retry: (eventId: string) =>
    axiosClient.post<TraceEventMutationResponse>(
      `/trace/events/${eventId}/retry`
    ),
};
