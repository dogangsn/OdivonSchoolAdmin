/** schools/{schoolId}: an okul lisansı. The school admin applies; the platform admin activates it. */
export type SchoolStatus = 'pending' | 'active' | 'expired' | 'rejected';

export interface SchoolBilling {
  title: string; // fatura unvanı
  taxOffice: string;
  taxNo: string; // VKN / TCKN
  address: string;
  email: string;
}

export interface School {
  id: string;
  name: string;
  city: string;
  district: string;
  studentCount: number; // estimated, from the application
  contactName: string;
  contactPhone: string;
  billing: SchoolBilling;
  adminUids: string[];
  status: SchoolStatus;
  /** Set by the platform admin. */
  seats: number;
  expiresAt: number;
  unitPrice: number; // TL per student per year
  createdAt: number;
  updatedAt: number;
}

/** schools/{id}/staff/{uid}: a teacher who joined the school with its code. */
export interface SchoolStaff {
  uid: string;
  name: string;
  email: string;
  role: 'teacher';
  code: string;
  joinedAt: number;
}

/** schoolSeats/{studentUid}: one licensed student. Readable by the student (gives Pro). */
export interface SchoolSeat {
  schoolId: string;
  schoolName: string;
  classId: string;
  expiresAt: number;
  grantedBy: string;
  createdAt: number;
}

/** schools/{id}/invoices/{id}: written by the platform admin (kurum faturası). */
export interface SchoolInvoice {
  id: string;
  number: string;
  issuedAt: number;
  periodStart: number;
  periodEnd: number;
  seats: number;
  unitPrice: number;
  vatRate: number; // e.g. 20
  total: number; // KDV dahil
  status: 'draft' | 'issued' | 'paid';
  pdfUrl?: string;
  note?: string;
}

export const SCHOOL_STATUS_LABEL: Record<SchoolStatus, string> = {
  pending: 'Başvuru inceleniyor',
  active: 'Aktif',
  expired: 'Süresi doldu',
  rejected: 'Reddedildi',
};

export function schoolActive(s: Pick<School, 'status' | 'expiresAt'> | null | undefined, now = Date.now()): boolean {
  return !!s && s.status === 'active' && s.expiresAt > now;
}

export function seatValid(seat: Pick<SchoolSeat, 'expiresAt'> | null | undefined, now = Date.now()): boolean {
  return !!seat && seat.expiresAt > now;
}

/** Proforma amounts: KDV hariç, KDV, toplam. */
export function proformaTotals(seats: number, unitPrice: number, vatRate = 20) {
  const net = Math.max(0, seats) * Math.max(0, unitPrice);
  const vat = Math.round(net * vatRate) / 100;
  return { net, vat, total: Math.round((net + vat) * 100) / 100 };
}
