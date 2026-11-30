import React, { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  MessageCircle,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { adminApi } from '../../api/client';
import type { Order, ServiceCode } from '../../types';
import { getWorkflowFromServices, SERVICE_CATALOG } from '../../lib/formatters';
import { buildOrderCreatedWAUrl } from '../../lib/whatsappTemplates';

interface ShoeDraft {
  shoe_brand_model: string;
  shoe_size: string;
  initial_color: string;
  services: ServiceCode[];
  special_notes: string;
}

const createEmptyShoe = (): ShoeDraft => ({
  shoe_brand_model: '',
  shoe_size: '',
  initial_color: '',
  services: ['DEEP_CLEAN'],
  special_notes: '',
});

interface CreateOrderModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (order: Order) => void;
}

export function CreateOrderModal({
  open,
  onClose,
  onCreated,
}: CreateOrderModalProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shoes, setShoes] = useState<ShoeDraft[]>([createEmptyShoe()]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);

  if (!open) return null;

  const resetAndClose = () => {
    setCustomerName('');
    setCustomerPhone('');
    setShoes([createEmptyShoe()]);
    setError(null);
    setCreatedOrder(null);
    onClose();
  };

  const toggleService = (index: number, code: ServiceCode) => {
    setShoes((prev) =>
      prev.map((shoe, idx) => {
        if (idx !== index) return shoe;
        const exists = shoe.services.includes(code);
        const nextServices = exists
          ? shoe.services.filter((s) => s !== code)
          : [...shoe.services, code];
        return { ...shoe, services: nextServices };
      })
    );
  };

  const updateShoeField = <K extends keyof ShoeDraft>(
    index: number,
    field: K,
    value: ShoeDraft[K]
  ) => {
    setShoes((prev) =>
      prev.map((shoe, idx) => (idx === index ? { ...shoe, [field]: value } : shoe))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    for (let i = 0; i < shoes.length; i++) {
      if (shoes[i].services.length === 0) {
        setError(`Pilih minimal 1 layanan pada Sepatu #${i + 1}`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await adminApi.createOrder({
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        items: shoes,
      });
      setCreatedOrder(res.order);
      onCreated(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat order');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendCreatedWA = async () => {
    if (!createdOrder) return;
    window.open(buildOrderCreatedWAUrl(createdOrder), '_blank', 'noopener,noreferrer');
    try {
      await adminApi.ackWA('ORDER', createdOrder.id);
      onCreated({ ...createdOrder, pending_order_wa: false });
    } catch {
      // Non-blocking ack
    }
    resetAndClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/82 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={resetAndClose}
    >
      <div
        className="w-full max-w-2xl bg-workshop-surface border border-workshop-border rounded-lg my-auto max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-workshop-border shrink-0">
          <div>
            <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-accent">
              {createdOrder ? 'TIKET ORDER TERBIT' : 'NEW DISPATCH ORDER'}
            </p>
            <h2 className="font-display text-lg font-bold text-workshop-text">
              {createdOrder ? `Order ${createdOrder.order_code} Dibuat` : 'Input Order Baru'}
            </h2>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="h-10 w-10 rounded-md bg-workshop-elevated hover:bg-workshop-border flex items-center justify-center text-workshop-muted hover:text-workshop-text cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {createdOrder ? (
          <div className="p-6 space-y-5">
            <div className="rounded-md bg-workshop-elevated border border-workshop-border p-5 text-center space-y-2">
              <CheckCircle2 className="w-9 h-9 text-status-ready mx-auto" />
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-workshop-subtle">
                KODE NOTA OTOMATIS
              </p>
              <p className="font-mono text-3xl font-bold text-accent">
                {createdOrder.order_code}
              </p>
              <p className="text-sm text-workshop-text">
                {createdOrder.customer_name} · {createdOrder.items.length} Pasang Sepatu
              </p>
              <p className="font-mono text-xs text-workshop-muted">
                PIN Verifikasi WA:{' '}
                <strong className="text-workshop-text">
                  {createdOrder.customer_phone_last4}
                </strong>
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleSendCreatedWA}
                className="flex-1 min-h-12 rounded-md bg-status-ready hover:opacity-90 text-workshop-bg font-display font-bold text-sm uppercase tracking-wide flex items-center justify-center gap-2 px-4 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Kirim WA Nota &amp; Link Tracking</span>
              </button>
              <button
                type="button"
                onClick={resetAndClose}
                className="min-h-12 px-5 rounded-md bg-workshop-elevated border border-workshop-border text-xs font-semibold text-workshop-text cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-5">
            {error && (
              <div className="rounded-md border-l-2 border-l-status-danger border border-status-danger/35 bg-status-danger/10 p-3.5 text-xs sm:text-sm text-status-danger">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-workshop-muted mb-1.5">
                  Nama Customer *
                </label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Contoh: Reza Pratama"
                  className="w-full h-11 px-3.5 rounded-md bg-workshop-elevated border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-workshop-muted mb-1.5">
                  No. WhatsApp Customer *
                </label>
                <input
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="0812-3456-7890"
                  className="w-full h-11 px-3.5 rounded-md bg-workshop-elevated border border-workshop-border font-mono text-sm text-workshop-text focus:outline-none focus:border-accent"
                />
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-workshop-muted">
                  Daftar Sepatu ({shoes.length} Pasang)
                </span>
                <button
                  type="button"
                  onClick={() => setShoes((prev) => [...prev, createEmptyShoe()])}
                  className="text-xs font-semibold text-accent hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Sepatu Lain
                </button>
              </div>

              {shoes.map((shoe, idx) => {
                const isCustom = getWorkflowFromServices(shoe.services) === 'CUSTOM';
                return (
                  <div
                    key={idx}
                    className="rounded-md bg-workshop-elevated border border-workshop-border p-4 space-y-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-display text-sm font-bold text-workshop-text">
                          Sepatu #{idx + 1}
                        </span>
                        <span
                          className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded-[4px] border ${
                            isCustom
                              ? 'bg-accent/12 text-accent border-accent/35'
                              : 'bg-workshop-surface text-workshop-muted border-workshop-border'
                          }`}
                        >
                          {isCustom
                            ? 'CUSTOM · WAJIB APPROVAL'
                            : 'REGULAR · TANPA GATE'}
                        </span>
                      </div>
                      {shoes.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setShoes((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-xs text-status-danger flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] text-workshop-muted mb-1">
                          Merk &amp; Model Sepatu *
                        </label>
                        <input
                          type="text"
                          required
                          value={shoe.shoe_brand_model}
                          onChange={(e) =>
                            updateShoeField(idx, 'shoe_brand_model', e.target.value)
                          }
                          placeholder="Nike Air Force 1 Low"
                          className="w-full h-11 px-3 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-workshop-muted mb-1">
                          Ukuran *
                        </label>
                        <input
                          type="text"
                          required
                          value={shoe.shoe_size}
                          onChange={(e) =>
                            updateShoeField(idx, 'shoe_size', e.target.value)
                          }
                          placeholder="42"
                          className="w-full h-11 px-3 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-workshop-muted mb-1">
                          Warna Awal *
                        </label>
                        <input
                          type="text"
                          required
                          value={shoe.initial_color}
                          onChange={(e) =>
                            updateShoeField(idx, 'initial_color', e.target.value)
                          }
                          placeholder="Triple White"
                          className="w-full h-11 px-3 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-workshop-muted mb-1.5">
                        Pilih Layanan (Bisa lebih dari 1) *
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {SERVICE_CATALOG.map((svc) => {
                          const selected = shoe.services.includes(svc.code);
                          return (
                            <button
                              key={svc.code}
                              type="button"
                              onClick={() => toggleService(idx, svc.code)}
                              className={`h-9 px-3 rounded-[4px] text-xs font-semibold border transition-colors cursor-pointer ${
                                selected
                                  ? svc.category === 'Custom'
                                    ? 'bg-accent border-accent text-workshop-bg font-bold'
                                    : 'bg-workshop-text border-workshop-text text-workshop-bg font-bold'
                                  : 'bg-workshop-surface border-workshop-border text-workshop-muted hover:text-workshop-text'
                              }`}
                            >
                              {svc.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-workshop-muted mb-1">
                        Catatan Khusus / Request Warna (Opsional)
                      </label>
                      <textarea
                        rows={2}
                        value={shoe.special_notes}
                        onChange={(e) =>
                          updateShoeField(idx, 'special_notes', e.target.value)
                        }
                        placeholder="Contoh: Swoosh dicat biru navy matte, midsole jangan kena cat"
                        className="w-full p-3 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-workshop-border">
              <button
                type="button"
                onClick={resetAndClose}
                className="h-11 px-4 rounded-md bg-workshop-elevated border border-workshop-border text-xs font-semibold text-workshop-muted hover:text-workshop-text cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-11 px-5 rounded-md bg-accent hover:bg-accent-hover disabled:opacity-60 text-workshop-bg font-display font-bold text-xs uppercase tracking-wide flex items-center gap-2 cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Simpan &amp; Buat Kode Nota</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
