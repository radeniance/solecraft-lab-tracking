import React, { useEffect, useState } from 'react';
import { Loader2, Save, X } from 'lucide-react';
import { adminApi, ApiError } from '../../api/client';
import {
  getStageLabel,
  getWorkflowFromServices,
  SERVICE_CATALOG,
} from '../../lib/formatters';
import type { Order, ServiceCode } from '../../types/domain';

interface EditableItemDraft {
  id: number;
  item_index: number;
  current_stage: Order['items'][number]['current_stage'];
  shoe_brand_model: string;
  shoe_size: string;
  initial_color: string;
  services: ServiceCode[];
  special_notes: string;
}

interface EditOrderModalProps {
  order: Order | null;
  onClose: () => void;
  onSaved: () => void;
}

export function EditOrderModal({ order, onClose, onSaved }: EditOrderModalProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [items, setItems] = useState<EditableItemDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!order) return;
    setCustomerName(order.customer_name);
    setCustomerPhone(order.customer_phone);
    setItems(
      order.items.map((it) => ({
        id: it.id,
        item_index: it.item_index,
        current_stage: it.current_stage,
        shoe_brand_model: it.shoe_brand_model,
        shoe_size: it.shoe_size,
        initial_color: it.initial_color,
        services: [...it.services],
        special_notes: it.special_notes || '',
      }))
    );
    setError(null);
  }, [order]);

  if (!order) return null;

  const toggleService = (idx: number, code: ServiceCode) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const exists = item.services.includes(code);
        return {
          ...item,
          services: exists
            ? item.services.filter((s) => s !== code)
            : [...item.services, code],
        };
      })
    );
  };

  const updateItemField = <K extends keyof EditableItemDraft>(
    idx: number,
    field: K,
    value: EditableItemDraft[K]
  ) => {
    setItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    for (let i = 0; i < items.length; i++) {
      if (items[i].services.length === 0) {
        setError(`Pilih minimal 1 layanan pada Sepatu #${items[i].item_index}`);
        return;
      }
    }

    setSaving(true);
    try {
      await adminApi.updateOrder(order.id, {
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
      });

      for (const draft of items) {
        await adminApi.updateOrderItem(draft.id, {
          shoe_brand_model: draft.shoe_brand_model.trim(),
          shoe_size: draft.shoe_size.trim(),
          initial_color: draft.initial_color.trim(),
          special_notes: draft.special_notes.trim(),
          services: draft.services,
        });
      }

      onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Gagal menyimpan perubahan order'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/82 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-workshop-surface border border-workshop-border rounded-lg my-auto max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-workshop-border shrink-0">
          <div>
            <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-accent">
              EDIT ORDER // {order.order_code}
            </p>
            <h2 className="font-display text-lg font-bold text-workshop-text">
              Ubah Data Customer &amp; Spesifikasi Sepatu
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-10 w-10 rounded-md bg-workshop-elevated hover:bg-workshop-border flex items-center justify-center text-workshop-muted hover:text-workshop-text cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="rounded-md border-l-2 border-l-status-danger border border-status-danger/35 bg-status-danger/10 p-3.5 text-xs sm:text-sm text-status-danger">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-mono text-[10px] tracking-[0.1em] uppercase text-workshop-muted mb-1.5">
                Nama Customer *
              </label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-md bg-workshop-elevated border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="block font-mono text-[10px] tracking-[0.1em] uppercase text-workshop-muted mb-1.5">
                Nomor WhatsApp *
              </label>
              <input
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="w-full h-11 px-3.5 rounded-md bg-workshop-elevated border border-workshop-border font-mono text-sm text-workshop-text focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="space-y-4">
            {items.map((item, idx) => {
              const wf = getWorkflowFromServices(item.services);
              const workflowLocked =
                item.current_stage !== 'RECEIVED' &&
                item.current_stage !== 'DEEP_CLEAN';

              return (
                <div
                  key={item.id}
                  className="rounded-md bg-workshop-elevated border border-workshop-border p-4 space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-display text-sm font-bold text-workshop-text">
                      Sepatu #{item.item_index} ·{' '}
                      <span className="font-mono text-xs font-normal text-workshop-muted">
                        Tahap: {getStageLabel(item.current_stage, item.services)}
                      </span>
                    </span>
                    <span
                      className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded-[4px] border ${
                        wf === 'CUSTOM'
                          ? 'bg-accent/12 text-accent border-accent/35'
                          : 'bg-workshop-surface text-workshop-muted border-workshop-border'
                      }`}
                    >
                      {wf}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-workshop-muted mb-1">
                        Merk &amp; Model *
                      </label>
                      <input
                        type="text"
                        required
                        value={item.shoe_brand_model}
                        onChange={(e) =>
                          updateItemField(idx, 'shoe_brand_model', e.target.value)
                        }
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
                        value={item.shoe_size}
                        onChange={(e) =>
                          updateItemField(idx, 'shoe_size', e.target.value)
                        }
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
                        value={item.initial_color}
                        onChange={(e) =>
                          updateItemField(idx, 'initial_color', e.target.value)
                        }
                        className="w-full h-11 px-3 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text focus:outline-none focus:border-accent"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-workshop-muted mb-1.5">
                      Layanan{' '}
                      {workflowLocked && (
                        <span className="text-status-waiting">
                          (Tipe workflow terkunci karena sudah melewati tahap Deep Clean / Treatment)
                        </span>
                      )}
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {SERVICE_CATALOG.map((svc) => {
                        const selected = item.services.includes(svc.code);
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
                      Catatan Khusus
                    </label>
                    <textarea
                      rows={2}
                      value={item.special_notes}
                      onChange={(e) =>
                        updateItemField(idx, 'special_notes', e.target.value)
                      }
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
              onClick={onClose}
              className="h-11 px-4 rounded-md bg-workshop-elevated border border-workshop-border text-xs font-semibold text-workshop-muted hover:text-workshop-text cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-11 px-5 rounded-md bg-accent hover:bg-accent-hover disabled:opacity-60 text-workshop-bg font-display font-bold text-xs uppercase tracking-wide flex items-center gap-2 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>Simpan Perubahan</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
