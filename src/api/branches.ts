import { api } from './client';

/** Cabang (Tahap 1 multi-cabang, migration 000084). */
export interface BranchRes {
  id: string;
  slug: string;
  name: string;
  area: string;
  type: 'offline' | 'online' | 'hybrid';
  legacy_location?: string;
  address?: string;
  phone?: string;
  latitude?: number;
  longitude?: number;
  opening_hours?: string;
  photo_url?: string;
  pickup_enabled: boolean;
  is_active: boolean;
  sort_order: number;
}

/** Semua pointer di backend: kolom yang tidak dikirim tidak diubah. */
export interface UpdateBranchBody {
  name?: string;
  area?: string;
  address?: string;
  phone?: string;
  latitude?: number;
  longitude?: number;
  clear_point?: boolean;
  opening_hours?: string;
  photo_url?: string;
  /** Ambil di toko. Ditolak backend untuk cabang `online`. */
  pickup_enabled?: boolean;
  /** Nonaktifkan cabang: kasirnya tertutup, hilang dari landing. Data tetap. */
  is_active?: boolean;
  /** Jenis cabang (26 Des 2026). Ditolak untuk cabang pertama, dan "online"
   *  ditolak selama cabang masih punya karyawan kasir. */
  type?: BranchRes['type'];
}

/** Buka cabang baru (Tahap 4). Jenis bawaan toko fisik. */
export interface CreateBranchBody {
  slug: string;
  type?: BranchRes['type'];
  name: string;
  area: string;
  address?: string;
  phone?: string;
  opening_hours?: string;
}

export const branchApi = {
  list: () => api.get<BranchRes[]>('/branches/'),
  create: (body: CreateBranchBody) => api.post<BranchRes>('/branches/', body),
  /** Tanpa login. Dipakai form staf (semua admin), bukan hanya superadmin. */
  listPublic: () => api.get<{ id: string; slug: string; area: string; name: string; type: BranchRes['type'] }[]>('/branches/public'),
  update: (id: string, body: UpdateBranchBody) => api.put<BranchRes>(`/branches/${id}`, body),
};
