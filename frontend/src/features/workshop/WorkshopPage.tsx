import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Lock,
  RefreshCw,
  Search,
} from 'lucide-react';
import { StaffTopBar } from '../../components/layout/StaffTopBar';
import { ApprovalBadge, StageBadge, WorkflowBadge } from '../../components/ui/Badges';
import { PhotoLightbox } from '../../components/ui/PhotoLightbox';
import { StageStepper } from '../../components/ui/StageStepper';
import { adminApi, ApiError, workshopApi } from '../../api/client';
import { useAuth } from '../auth/AuthContext';
import { compressWorkshopPhoto } from '../../lib/imageCompression';
import {
  formatFileSize,
  formatRelativeTimeID,
  getNextStage,
  SERVICE_LABELS,
  STAGE_LABELS,
} from '../../lib/formatters';
import type { ItemPhoto, OrderItem, Stage } from '../../types/domain';

type FilterTab =
  | 'ALL'
  | 'REVISION_REQUESTED'
  | 'RECEIVED'
  | 'DEEP_CLEAN'
  | 'SKETCH_BASECOAT'
  | 'FINISHING'
  | 'DRYING_QC'
  | 'READY_FOR_PICKUP';

const FILTER_TABS: Array<{ key: FilterTab; label: string }> = [
  { key: 'ALL', label: 'Semua Aktif' },
  { key: 'REVISION_REQUESTED', label: 'Perlu Revisi' },
  { key: 'RECEIVED', label: 'Diterima' },
  { key: 'DEEP_CLEAN', label: 'Deep Clean' },
  { key: 'SKETCH_BASECOAT', label: 'Sketsa / Cat Dasar' },
  { key: 'FINISHING', label: 'Finishing' },
  { key: 'DRYING_QC', label: 'Pengeringan & QC' },
  { key: 'READY_FOR_PICKUP', label: 'Siap Ambil' },
];

type PendingCameraAction =
  | { kind: 'advance'; item: OrderItem; targetStage: Stage }
  | { kind: 'reupload-sketch'; item: OrderItem }
  | { kind: 'add-photo'; item: OrderItem };

export function WorkshopPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<OrderItem[]>([]);
  const [activeTab, setActiveTab] = useState<FilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [busyStatus, setBusyStatus] = useState<string>('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<{
    photo: ItemPhoto;
    title: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingActionRef = useRef<PendingCameraAction | null>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    try {
      const params: { stage?: string; approval_status?: string; search?: string } = {};
      if (activeTab === 'REVISION_REQUESTED') {
        params.approval_status = 'REVISION_REQUESTED';
      } else if (activeTab !== 'ALL') {
        params.stage = activeTab;
      }
      if (search.trim()) {
        params.search = search.trim();
      }
      const res = await workshopApi.listItems(params);
      setItems(res.items || []);
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal memuat antrean bengkel');
    } finally {
      setLoading(false);
    }
  }, [activeTab, search, showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchQueue();
    }, 180);
    return () => clearTimeout(timer);
  }, [fetchQueue]);

  const replaceItem = (updated: OrderItem) => {
    setItems((prev) =>
      prev
        .map((it) => (it.id === updated.id ? { ...it, ...updated } : it))
        .filter((it) => it.current_stage !== 'PICKED_UP')
    );
  };

  const triggerCameraFor = (action: PendingCameraAction) => {
    pendingActionRef.current = action;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    if (!rawFile || !action) return;

    const item = action.item;
    setBusyItemId(item.id);
    setBusyStatus(`Mengompres foto (${formatFileSize(rawFile.size)})...`);

    try {
      const compressed = await compressWorkshopPhoto(rawFile);
      setBusyStatus(
        `Mengunggah ${formatFileSize(compressed.compressedBytes)} (dari ${formatFileSize(
          compressed.originalBytes
        )})...`
      );

      if (action.kind === 'advance') {
        const res = await workshopApi.advanceItem(item.id, action.targetStage, {
          photo: compressed.file,
        });
        replaceItem(res.item);
        showToast(
          'success',
          `${item.order_code} lanjut ke ${STAGE_LABELS[action.targetStage]} (${formatFileSize(
            compressed.compressedBytes
          )})`
        );
      } else if (action.kind === 'reupload-sketch') {
        const res = await workshopApi.reuploadSketch(item.id, compressed.file);
        replaceItem(res.item);
        showToast(
          'success',
          `Foto revisi ${item.order_code} terkirim. Menunggu approval customer.`
        );
      } else {
        const res = await workshopApi.uploadPhoto(item.id, compressed.file);
        replaceItem(res.item);
        showToast('success', `Foto tambahan ${item.order_code} tersimpan.`);
      }
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal unggah foto');
    } finally {
      setBusyItemId(null);
      setBusyStatus('');
    }
  };

  const handleDirectAdvance = async (item: OrderItem, targetStage: Stage) => {
    setBusyItemId(item.id);
    setBusyStatus(`Memperbarui ke ${STAGE_LABELS[targetStage]}...`);
    try {
      const res = await workshopApi.advanceItem(item.id, targetStage);
      replaceItem(res.item);
      showToast(
        'success',
        `${item.order_code} (${item.shoe_brand_model}) -> ${STAGE_LABELS[targetStage]}`
      );
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal update tahap');
    } finally {
      setBusyItemId(null);
      setBusyStatus('');
    }
  };

  const handleAdminPickup = async (item: OrderItem) => {
    setBusyItemId(item.id);
    setBusyStatus('Mencatat serah terima...');
    try {
      await adminApi.pickupItem(item.id);
      setItems((prev) => prev.filter((it) => it.id !== item.id));
      showToast('success', `${item.order_code} ditandai Sudah Diambil`);
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal serah terima');
    } finally {
      setBusyItemId(null);
      setBusyStatus('');
    }
  };

  const revisionCount = items.filter(
    (it) => it.approval_status === 'REVISION_REQUESTED'
  ).length;

  return (
    <div className="min-h-screen bg-workshop-bg pb-16">
      <StaffTopBar active="workshop" />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileSelected}
        className="hidden"
      />

      {toast && (
        <div className="fixed bottom-4 inset-x-4 sm:left-auto sm:right-4 sm:w-96 z-40">
          <div
            className={`rounded-md px-4 py-3 border text-sm font-medium flex items-center gap-2.5 bg-workshop-surface ${
              toast.type === 'success'
                ? 'border-status-ready/45 border-l-2 border-l-status-ready text-status-ready'
                : 'border-status-danger/45 border-l-2 border-l-status-danger text-status-danger'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-4">
        {/* Sticky Search + Crisp Filter Strip */}
        <div className="sticky top-15 z-20 bg-workshop-bg/95 backdrop-blur-md pt-1 pb-3 space-y-3 border-b border-workshop-border">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-workshop-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari SC-084, model sepatu, warna..."
                className="w-full h-12 pl-10 pr-4 rounded-md bg-workshop-surface border border-workshop-border text-sm text-workshop-text placeholder:text-workshop-subtle focus:outline-none focus:border-accent"
              />
            </div>
            <button
              type="button"
              onClick={fetchQueue}
              aria-label="Muat ulang antrean"
              className="h-12 w-12 rounded-md bg-workshop-surface hover:bg-workshop-elevated border border-workshop-border flex items-center justify-center text-workshop-muted hover:text-workshop-text cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-accent' : ''}`} />
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {FILTER_TABS.map((tab) => {
              const selected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`min-h-10 px-3 rounded-[4px] text-xs font-semibold whitespace-nowrap border flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                    selected
                      ? 'bg-accent border-accent text-workshop-bg font-bold'
                      : 'bg-workshop-surface border-workshop-border text-workshop-muted hover:text-workshop-text'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.key === 'REVISION_REQUESTED' && revisionCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-[3px] font-mono text-[10px] font-bold ${
                        selected
                          ? 'bg-workshop-bg text-accent'
                          : 'bg-status-danger text-white'
                      }`}
                    >
                      {revisionCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Job Ticket List */}
        {loading && items.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-workshop-muted">
            <Loader2 className="w-7 h-7 animate-spin text-accent" />
            <p className="text-sm">Memuat antrean meja bengkel...</p>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-lg bg-workshop-surface border border-workshop-border p-10 text-center space-y-1">
            <p className="font-display font-semibold text-workshop-text">
              Tidak ada sepatu pada filter ini
            </p>
            <p className="text-xs text-workshop-muted">
              Pilih tab &ldquo;Semua Aktif&rdquo; atau hapus pencarian di atas.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((item) => {
              const nextStage = getNextStage(item.workflow_type, item.current_stage);
              const isBusy = busyItemId === item.id;
              const isRevision = item.approval_status === 'REVISION_REQUESTED';
              const isWaitingApproval =
                item.current_stage === 'SKETCH_BASECOAT' &&
                item.approval_status === 'WAITING_APPROVAL';

              const leftRail = isRevision
                ? 'border-l-[3px] border-l-status-danger'
                : isWaitingApproval
                  ? 'border-l-[3px] border-l-status-waiting'
                  : item.current_stage === 'READY_FOR_PICKUP'
                    ? 'border-l-[3px] border-l-status-ready'
                    : item.workflow_type === 'CUSTOM'
                      ? 'border-l-[3px] border-l-accent'
                      : 'border-l-[3px] border-l-workshop-border';

              return (
                <article
                  key={item.id}
                  className={`rounded-lg bg-workshop-surface border border-workshop-border ${leftRail} overflow-hidden`}
                >
                  <div className="p-4 space-y-4">
                    {/* Ticket Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-lg font-bold text-accent tracking-tight">
                            {item.order_code}
                          </span>
                          <span className="font-mono text-[11px] text-workshop-subtle">
                            #{item.item_index}
                          </span>
                          <WorkflowBadge workflow={item.workflow_type} />
                        </div>
                        <h2 className="font-display text-lg font-bold text-workshop-text mt-1 leading-snug">
                          {item.shoe_brand_model}
                        </h2>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <StageBadge stage={item.current_stage} />
                        <p className="font-mono text-[10px] text-workshop-subtle">
                          {formatRelativeTimeID(item.updated_at)}
                        </p>
                      </div>
                    </div>

                    {/* Hairline 3-Column Spec Bar */}
                    <div className="grid grid-cols-3 divide-x divide-workshop-border rounded-md bg-workshop-elevated border border-workshop-border">
                      <div className="px-2.5 py-2">
                        <p className="font-mono text-[9px] tracking-[0.1em] uppercase text-workshop-subtle">
                          SIZE
                        </p>
                        <p className="text-xs font-semibold text-workshop-text mt-0.5">
                          {item.shoe_size}
                        </p>
                      </div>
                      <div className="px-2.5 py-2">
                        <p className="font-mono text-[9px] tracking-[0.1em] uppercase text-workshop-subtle">
                          WARNA
                        </p>
                        <p className="text-xs font-semibold text-workshop-text mt-0.5 truncate">
                          {item.initial_color}
                        </p>
                      </div>
                      <div className="px-2.5 py-2">
                        <p className="font-mono text-[9px] tracking-[0.1em] uppercase text-workshop-subtle">
                          LAYANAN
                        </p>
                        <p className="text-xs font-semibold text-workshop-text mt-0.5 truncate">
                          {item.services.map((s) => SERVICE_LABELS[s] || s).join(', ')}
                        </p>
                      </div>
                    </div>

                    {/* Progress & Approval Tag */}
                    <StageStepper
                      workflowType={item.workflow_type}
                      currentStage={item.current_stage}
                      approvalStatus={item.approval_status}
                      compact
                    />

                    {item.approval_status !== 'NOT_REQUIRED' &&
                      item.approval_status !== 'PENDING_STAGE' && (
                        <div>
                          <ApprovalBadge
                            status={item.approval_status}
                            revisionCount={item.revision_count}
                          />
                        </div>
                      )}

                    {/* Special Notes */}
                    {item.special_notes && (
                      <div className="rounded-md bg-workshop-elevated px-3.5 py-2.5 text-xs text-workshop-text space-y-0.5">
                        <span className="font-mono text-[10px] tracking-[0.1em] uppercase text-workshop-subtle block">
                          INSTRUKSI KHUSUS
                        </span>
                        <p className="leading-relaxed">{item.special_notes}</p>
                      </div>
                    )}

                    {/* Urgent Revision Alert */}
                    {isRevision && item.latest_revision_note && (
                      <div className="rounded-md bg-status-danger/12 border border-status-danger/45 p-3.5 space-y-1">
                        <p className="font-mono text-[10px] font-bold tracking-[0.1em] uppercase text-status-danger flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          REVISI CUSTOMER #{item.revision_count}/2 WAJIB DIKERJAKAN
                        </p>
                        <p className="text-sm font-medium text-workshop-text">
                          &ldquo;{item.latest_revision_note}&rdquo;
                        </p>
                      </div>
                    )}

                    {/* Photos Strip */}
                    {item.photos && item.photos.length > 0 && (
                      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                        {item.photos.map((photo) => (
                          <button
                            key={photo.id}
                            type="button"
                            onClick={() =>
                              setLightboxPhoto({
                                photo,
                                title: `${item.order_code} · ${item.shoe_brand_model}`,
                              })
                            }
                            className="w-16 h-16 rounded-md overflow-hidden border border-workshop-border shrink-0 cursor-pointer"
                          >
                            <img
                              src={photo.public_url}
                              alt={STAGE_LABELS[photo.stage]}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}

                    {isBusy && busyStatus && (
                      <p className="font-mono text-xs text-accent flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        {busyStatus}
                      </p>
                    )}
                  </div>

                  {/* Bottom Chunky Thumb-Zone Action Bar (min 52px tap target) */}
                  <div className="px-4 py-3 bg-workshop-elevated/60 border-t border-workshop-border">
                    {isRevision ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          triggerCameraFor({ kind: 'reupload-sketch', item })
                        }
                        className="w-full min-h-[52px] rounded-md bg-accent hover:bg-accent-hover disabled:opacity-60 text-workshop-bg font-display font-bold text-sm uppercase tracking-wide flex items-center justify-center gap-2 px-4 cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Camera className="w-4 h-4" />
                        )}
                        <span>Foto Ulang Revisi &amp; Minta Approval</span>
                      </button>
                    ) : isWaitingApproval ? (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 min-h-12 rounded-md bg-workshop-surface border border-status-waiting/35 px-3 flex items-center gap-2 text-xs font-medium text-status-waiting">
                          <Lock className="w-4 h-4 shrink-0" />
                          <span>Finishing terkunci — menunggu persetujuan customer</span>
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => triggerCameraFor({ kind: 'add-photo', item })}
                          className="min-h-12 px-3.5 rounded-md bg-workshop-surface hover:bg-workshop-border border border-workshop-border text-xs font-semibold text-workshop-text flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <ImagePlus className="w-4 h-4 text-accent" />
                          <span>+ Foto</span>
                        </button>
                      </div>
                    ) : nextStage === 'SKETCH_BASECOAT' ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          triggerCameraFor({
                            kind: 'advance',
                            item,
                            targetStage: 'SKETCH_BASECOAT',
                          })
                        }
                        className="w-full min-h-[52px] rounded-md bg-accent hover:bg-accent-hover disabled:opacity-60 text-workshop-bg font-display font-bold text-sm uppercase tracking-wide flex items-center justify-center gap-2 px-4 cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Camera className="w-4 h-4" />
                        )}
                        <span>Foto Sketsa / Cat Dasar &amp; Kirim Approval</span>
                      </button>
                    ) : item.current_stage === 'READY_FOR_PICKUP' ? (
                      user?.role === 'ADMIN' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAdminPickup(item)}
                          className="w-full min-h-[52px] rounded-md bg-status-ready hover:opacity-90 disabled:opacity-60 text-workshop-bg font-display font-bold text-sm uppercase tracking-wide flex items-center justify-center gap-2 px-4 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Tandai Sudah Diambil</span>
                        </button>
                      ) : (
                        <div className="min-h-12 rounded-md bg-status-ready/10 border border-status-ready/30 px-3.5 flex items-center justify-between gap-2 text-xs font-medium text-status-ready">
                          <span>Siap Ambil · Menunggu serah terima Admin</span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => triggerCameraFor({ kind: 'add-photo', item })}
                            className="underline text-workshop-text shrink-0 cursor-pointer"
                          >
                            + Foto QC
                          </button>
                        </div>
                      )
                    ) : nextStage && nextStage !== 'PICKED_UP' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            triggerCameraFor({
                              kind: 'advance',
                              item,
                              targetStage: nextStage,
                            })
                          }
                          className="min-h-[52px] rounded-md bg-accent hover:bg-accent-hover disabled:opacity-60 text-workshop-bg font-display font-bold text-xs sm:text-sm uppercase tracking-wide flex items-center justify-center gap-2 px-3 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Camera className="w-4 h-4" />
                          )}
                          <span>Foto + {STAGE_LABELS[nextStage]}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDirectAdvance(item, nextStage)}
                          className="min-h-[52px] rounded-md bg-workshop-surface hover:bg-workshop-border disabled:opacity-60 border border-workshop-border text-workshop-text font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 px-3 cursor-pointer"
                        >
                          <span>Lanjut {STAGE_LABELS[nextStage]}</span>
                          <ArrowRight className="w-4 h-4 text-accent" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      <PhotoLightbox
        photo={lightboxPhoto?.photo || null}
        shoeTitle={lightboxPhoto?.title}
        onClose={() => setLightboxPhoto(null)}
      />
    </div>
  );
}
