import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Firestore,
  collection,
  doc,
  getCountFromServer,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from '@angular/fire/firestore';
import { ToastService } from '../../core/toast.service';
import { Icon } from '../../shared/icon';
import { Badge, Empty, Kpi, PageHeader } from '../../shared/ui';
import { SCHOOL_STATUS_LABEL, School, SchoolInvoice, SchoolStatus, proformaTotals, schoolActive } from '../../models/school';

const DAY = 864e5;

interface Row extends School {
  used: number | null;
}

/** Okul lisansları: başvuruları onayla, koltuk/süre/fiyat tanımla, kurum faturası kaydet. */
@Component({
  selector: 'app-licenses',
  imports: [FormsModule, DatePipe, DecimalPipe, Icon, Badge, Empty, Kpi, PageHeader],
  templateUrl: './licenses.html',
})
export class Licenses {
  private fs = inject(Firestore);
  private toast = inject(ToastService);
  readonly statusLabel = SCHOOL_STATUS_LABEL;

  rows = signal<Row[]>([]);
  loading = signal(false);
  filter = signal<'all' | SchoolStatus>('all');
  selectedId = signal<string | null>(null);
  invoices = signal<SchoolInvoice[]>([]);
  busy = signal(false);

  // edit form
  status: SchoolStatus = 'pending';
  seats = 0;
  expires = '';
  unitPrice = 0;
  // invoice form
  inv = { number: '', issued: '', seats: 0, unitPrice: 0, vatRate: 20, status: 'issued' as SchoolInvoice['status'], pdfUrl: '', note: '' };

  shown = computed(() => this.rows().filter((r) => this.filter() === 'all' || r.status === this.filter()));
  selected = computed(() => this.rows().find((r) => r.id === this.selectedId()) ?? null);
  pending = computed(() => this.rows().filter((r) => r.status === 'pending').length);
  activeCount = computed(() => this.rows().filter((r) => schoolActive(r)).length);
  seatsSold = computed(() => this.rows().filter((r) => schoolActive(r)).reduce((a, r) => a + r.seats, 0));
  arr = computed(() => this.rows().filter((r) => schoolActive(r)).reduce((a, r) => a + r.seats * r.unitPrice, 0));
  invTotal = computed(() => proformaTotals(this.inv.seats, this.inv.unitPrice, this.inv.vatRate));

  constructor() {
    this.load();
  }

  isActive(r: School) {
    return schoolActive(r);
  }
  tone(r: School): 'emerald' | 'amber' | 'rose' | 'slate' {
    if (schoolActive(r)) return 'emerald';
    if (r.status === 'pending') return 'amber';
    if (r.status === 'rejected') return 'slate';
    return 'rose';
  }
  label(r: School) {
    return schoolActive(r) ? 'Aktif' : r.status === 'active' ? 'Süresi doldu' : this.statusLabel[r.status];
  }

  async load() {
    this.loading.set(true);
    try {
      const snap = await getDocs(query(collection(this.fs, 'schools'), orderBy('createdAt', 'desc')));
      const list: Row[] = snap.docs.map((d) => ({ ...(d.data() as School), id: d.id, used: null }));
      this.rows.set(list);
      await Promise.all(
        list.map(async (r) => {
          const c = await getCountFromServer(query(collection(this.fs, 'schoolSeats'), where('schoolId', '==', r.id))).catch(() => null);
          this.rows.update((rs) => rs.map((x) => (x.id === r.id ? { ...x, used: c?.data().count ?? null } : x)));
        })
      );
    } catch (e: any) {
      this.toast.error('Okullar yüklenemedi: ' + (e?.message ?? ''));
    } finally {
      this.loading.set(false);
    }
  }

  async open(r: Row) {
    this.selectedId.set(r.id);
    this.status = r.status;
    this.seats = r.seats || r.studentCount;
    this.expires = new Date(r.expiresAt || Date.now() + 365 * DAY).toISOString().slice(0, 10);
    this.unitPrice = r.unitPrice;
    this.inv = {
      number: '',
      issued: new Date().toISOString().slice(0, 10),
      seats: r.seats || r.studentCount,
      unitPrice: r.unitPrice,
      vatRate: 20,
      status: 'issued',
      pdfUrl: '',
      note: '',
    };
    try {
      const s = await getDocs(query(collection(this.fs, `schools/${r.id}/invoices`), orderBy('issuedAt', 'desc')));
      this.invoices.set(s.docs.map((d) => ({ ...(d.data() as SchoolInvoice), id: d.id })));
    } catch {
      this.invoices.set([]);
    }
  }

  async saveLicense() {
    const r = this.selected();
    if (!r) return;
    const expiresAt = new Date(this.expires + 'T23:59:59').getTime();
    if (this.status === 'active' && (!this.seats || !(expiresAt > Date.now()))) {
      this.toast.error('Aktif lisans için koltuk sayısı ve gelecekte bir bitiş tarihi gerekli.');
      return;
    }
    this.busy.set(true);
    try {
      const patch = { status: this.status, seats: Math.max(0, Math.round(this.seats)), expiresAt, unitPrice: Math.max(0, this.unitPrice), updatedAt: Date.now() };
      await updateDoc(doc(this.fs, `schools/${r.id}`), patch);
      this.rows.update((rs) => rs.map((x) => (x.id === r.id ? { ...x, ...patch } : x)));
      this.toast.success('Lisans kaydedildi. Not: süre uzatıldıysa öğretmenler sınıflarına lisansı yeniden tanımlamalı.');
    } catch (e: any) {
      this.toast.error('Kaydedilemedi: ' + (e?.message ?? ''));
    } finally {
      this.busy.set(false);
    }
  }

  extend(days: number) {
    const base = Math.max(Date.now(), new Date(this.expires).getTime() || 0);
    this.expires = new Date(base + days * DAY).toISOString().slice(0, 10);
  }

  async addInvoice() {
    const r = this.selected();
    if (!r || !this.inv.number.trim()) {
      this.toast.error('Fatura numarası gerekli.');
      return;
    }
    const issuedAt = new Date(this.inv.issued + 'T12:00:00').getTime();
    const t = this.invTotal();
    const ref = doc(collection(this.fs, `schools/${r.id}/invoices`));
    const invoice: Omit<SchoolInvoice, 'id'> = {
      number: this.inv.number.trim(),
      issuedAt,
      periodStart: issuedAt,
      periodEnd: r.expiresAt || issuedAt + 365 * DAY,
      seats: this.inv.seats,
      unitPrice: this.inv.unitPrice,
      vatRate: this.inv.vatRate,
      total: t.total,
      status: this.inv.status,
      ...(this.inv.pdfUrl.trim() ? { pdfUrl: this.inv.pdfUrl.trim() } : {}),
      ...(this.inv.note.trim() ? { note: this.inv.note.trim() } : {}),
    };
    this.busy.set(true);
    try {
      await setDoc(ref, invoice);
      this.invoices.update((l) => [{ ...invoice, id: ref.id }, ...l]);
      this.inv.number = '';
      this.toast.success('Fatura kaydedildi; okul yöneticisi panelinde görünür.');
    } catch (e: any) {
      this.toast.error('Fatura kaydedilemedi: ' + (e?.message ?? ''));
    } finally {
      this.busy.set(false);
    }
  }

  async setInvoiceStatus(i: SchoolInvoice, status: SchoolInvoice['status']) {
    const r = this.selected();
    if (!r) return;
    try {
      await updateDoc(doc(this.fs, `schools/${r.id}/invoices/${i.id}`), { status });
      this.invoices.update((l) => l.map((x) => (x.id === i.id ? { ...x, status } : x)));
    } catch (e: any) {
      this.toast.error('Güncellenemedi: ' + (e?.message ?? ''));
    }
  }
}
