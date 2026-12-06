import { api } from './client';

/**
 * Pesanan online di kasir (6 Des 2026). Backend membatasi ke cabang aktif dan
 * menerapkan aturan role: kasir/staf tidak bisa membatalkan, dan konfirmasi
 * lunas oleh kasir/staf wajib ada bukti transfer.
 */

export type StatusOnline =
  | 'pending_payment' | 'paid' | 'processing' | 'ready_pickup'
  | 'shipped' | 'delivered' | 'completed' | 'cancelled' | 'expired';

/** Tab di kasir: status tunggal atau kelompok. */
export type KelompokOnline = 'perlu_konfirmasi' | 'dikemas' | 'ready_pickup' | 'dikirim' | 'completed' | 'all';

export interface PesananOnlineRingkas {
  id: string;
  total: number;
  shipping_cost: number;
  ecom_status: StatusOnline;
  item_count: number;
  recipient: string;
  courier?: string;
  awb?: string;
  created_at: string;
  fulfillment: 'delivery' | 'pickup';
  has_proof: boolean;
  customer?: string;
}

export interface DaftarPesananOnline {
  items: PesananOnlineRingkas[];
  next_cursor?: string;
  counts_by_status: Record<string, number>;
}

export interface RingkasanOnline {
  perlu_konfirmasi: number;
  dikemas: number;
  ready_pickup: number;
  perlu_tindakan: number;
}

export interface PesananOnlineDetail {
  id: string;
  location: string;
  subtotal: number;
  shipping_cost: number;
  total: number;
  ecom_status: StatusOnline;
  created_at: string;
  payment_proof?: string;
  payment_confirmed_by?: string;
  /** Label resmi Biteship tersedia (saklar BITESHIP_LABEL_API + kurir lewat Biteship). */
  label_biteship?: boolean;
  fulfillment: 'delivery' | 'pickup';
  customer: string;
  pickup?: {
    store_name: string;
    address?: string;
    opening_hours?: string;
    ready_at?: string;
    customer_name?: string;
    customer_phone?: string;
  };
  rekening_tujuan: { bank_name: string; account_number: string; account_holder: string }[];
  items: { product_id: string; name: string; quantity: number; unit_price: number; subtotal: number; image?: string }[];
  shipping: {
    courier: string;
    service_name: string;
    etd: string;
    awb?: string;
    tracking_url?: string;
    biteship_order_id?: string;
    address: {
      recipient_name: string;
      recipient_phone: string;
      street_address: string;
      subdistrict: string;
      district: string;
      city: string;
      province: string;
      zipcode: string;
      notes?: string;
    };
  };
  payment: { mode: 'pg' | 'manual'; channel?: string; paid_at?: string };
  pengirim: { nama: string; alamat: string; telepon: string };
}

export const pesananOnlineApi = {
  list: (status: KelompokOnline, search: string, cursor?: string) => {
    const q = new URLSearchParams();
    if (search.trim()) q.set('search', search.trim());
    else if (status !== 'all') q.set('status', status);
    if (cursor) q.set('cursor', cursor);
    q.set('limit', '50');
    return api.get<DaftarPesananOnline>(`/pesanan-online/?${q.toString()}`);
  },
  ringkasan: () => api.get<RingkasanOnline>('/pesanan-online/ringkasan'),
  get: (id: string) => api.get<PesananOnlineDetail>(`/pesanan-online/${id}`),
  ubahStatus: (id: string, status: StatusOnline) =>
    api.patch<PesananOnlineDetail>(`/pesanan-online/${id}/status`, { status }),
  /** URL PDF label resmi Biteship (hanya pesanan yang kurirnya dipesan lewat Biteship). */
  labelBiteship: (id: string) =>
    api.get<{ file_url: string }>(`/pesanan-online/${id}/label-biteship`),
  simpanResi: (id: string, awb: string) =>
    api.post<PesananOnlineDetail>(`/pesanan-online/${id}/resi`, { awb }),
};
