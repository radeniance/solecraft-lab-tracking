import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  ImagePlus,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import { StaffTopBar } from '../../components/layout/StaffTopBar';
import { ApprovalBadge, StageBadge, WorkflowBadge } from '../../components/ui/Badges';
import { PhotoLightbox } from '../../components/ui/PhotoLightbox';
import { StageStepper } from '../../components/ui/StageStepper';
import { ApiError, workshopApi } from '../../api/client';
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

    setBusyItemId(action.item.id);
    setBusyStatus('Mengompresi foto...');

    try {
      const compressed = await compressWorkshopPhoto(rawFile);
      const ratioNote = `${formatFileSize(compressed.originalBytes)} -> ${formatFileSize(compressed.compressedBytes)}`;

      setBusyStatus('Mengunggah foto...');
      if (action.kind === 'advance') {
        await workshopApi.advanceItem(action.item.id, action.targetStage, {
          photo: compressed.file,
        });
        showToast(
          'success',
          `${action.item.order_code} lanjut ke ${STAGE_LABELS[action.targetStage]} (${ratioNote})`
        );
      } else if (action.kind === 'reupload-sketch') {
        await workshopApi.reuploadSketch(action.item.id, compressed.file);
        showToast(
          'success',
          `Foto revisi ${action.item.order_code} terunggah (${ratioNote}). Menunggu approval customer.`
        );
      } else {
        await workshopApi.uploadPhoto(action.item.id, compressed.file);
        showToast('success', `Foto tambahan tersimpan (${ratioNote})`);
      }

      await fetchQueue();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal memproses foto');
    } finally {
      setBusyItemId(null);
      setBusyStatus('');
    }
  };

  const handleDirectAdvance = async (item: OrderItem, targetStage: Stage) => {
    setBusyItemId(item.id);
    setBusyStatus(`Memindahkan ke ${STAGE_LABELS[targetStage]}...`);
    try {
      await workshopApi.advanceItem(item.id, targetStage);
      showToast('success', `${item.order_code} (${item.shoe_brand_model}) -> ${STAGE_LABELS[targetStage]}`);
      await fetchQueue();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mengubah tahap sepatu');
    } finally {
      setBusyItemId(null);
      setBusyStatus('');
    }
  };

  const revisionCount = items.filter((i) => i.approval_status === 'REVISION_REQUESTED').length;

  return (
    <div className="min-h-screen bg-workshop-bg pb-20">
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
        <div className="fixed bottom-4 left-4 right-4 z-40 max-w-lg mx-auto">
          <div
            className={`rounded-xl px-4 py-3.5 shadow-2xl border text-sm font-semibold flex items-center gap-2.5 ${
              toast.type === 'success'
                ? 'bg-workshop-surface border-status-ready/60 text-status-ready'
                : 'bg-workshop-surface border-status-danger/60 text-status-danger'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-5 w-5 shrink-0" />
            ) : (
              <AlertTriangle className="h-5 w-5 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      <main className="max-w-2xl mx-auto px-4 pt-4">
        <div className="flex items-center gap-2 mb-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-workshop-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari SC-084, merk sepatu, warna..."
              className="w-full h-12 pl-10 pr-4 rounded-xl bg-workshop-surface border border-workshop-border text-sm text-workshop-text placeholder:text-workshop-muted focus:outline-none focus:border-accent"
            />
          </div>
          <button
            type="button"
            onClick={fetchQueue}
            disabled={loading}
            className="h-12 w-12 rounded-xl bg-workshop-surface border border-workshop-border flex items-center justify-center text-workshop-muted hover:text-workshop-text cursor-pointer shrink-0"
            aria-label="Muat ulang antrean"
          >
            <RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin text-accent' : ''}`} />
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-3 mb-2">
          {FILTER_TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            const isRev = tab.key === 'REVISION_REQUESTED';
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`h-10 px-3.5 rounded-full text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                  isActive
                    ? isRev
                      ? 'bg-status-danger text-white border-status-danger'
                      : 'bg-accent text-white border-accent'
                    : isRev && revisionCount > 0
                      ? 'bg-status-danger/15 text-status-danger border-status-danger/50'
                      : 'bg-workshop-surface text-workshop-muted border-workshop-border hover:text-workshop-text'
                }`}
              >
                {tab.label}
                {isRev && revisionCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-black/30 text-[10px]">
                    {revisionCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {loading && items.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-workshop-muted gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-accent" />
            <p className="text-sm">Memuat antrean sepatu...</p>
          </div>
        ) : items.length === 0 ? (
          <div className="bg-workshop-surface border border-workshop-border rounded-2xl p-8 text-center mt-4">
            <Sparkles className="h-8 w-8 text-workshop-muted mx-auto mb-3" />
            <p className="font-semibold text-workshop-text">Tidak ada sepatu di filter ini</p>
            <p className="text-xs text-workshop-muted mt-1">
              Coba pilih tab &ldquo;Semua Aktif&rdquo; atau tekan muat ulang.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((item) => {
              const isBusy = busyItemId === item.id;
              const nextStage = getNextStage(item.workflow_type, item.current_stage);
              const isRevision = item.approval_status === 'REVISION_REQUESTED';
              const isWaitingApproval =
                item.current_stage === 'SKETCH_BASECOAT' &&
                item.approval_status === 'WAITING_APPROVAL';
              const isReadyForPickup = item.current_stage === 'READY_FOR_PICKUP';
              const needsMandatoryPhoto = nextStage === 'SKETCH_BASECOAT';

              return (
                <article
                  key={item.id}
                  className={`bg-workshop-surface rounded-2xl p-4 border transition-colors ${
                    isRevision
                      ? 'border-status-danger/70 ring-1 ring-status-danger/30'
                      : 'border-workshop-border'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-base font-bold text-accent tracking-tight">
                        {item.order_code}
                      </span>
                      <span className="text-xs font-mono text-workshop-muted">
                        #{item.item_index}
                      </span>
                      <WorkflowBadge workflow={item.workflow_type} />
                    </div>
                    <span className="text-[11px] text-workshop-muted shrink-0">
                      {formatRelativeTimeID(item.updated_at)}
                    </span>
                  </div>

                  <h2 className="font-display text-lg font-bold text-workshop-text leading-snug">
                    {item.shoe_brand_model}
                  </h2>
                  <p className="text-xs text-workshop-muted mt-0.5">
                    Size <strong className="text-workshop-text">{item.shoe_size}</strong> · Warna{' '}
                    <strong className="text-workshop-text">{item.initial_color}</strong>
                    {item.customer_name && <> · {item.customer_name}</>}
                  </p>

                  <div className="mt-3">
                    <StageStepper
                      workflowType={item.workflow_type}
                      currentStage={item.current_stage}
                      approvalStatus={item.approval_status}
                      compact
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 mt-3">
                    <StageBadge stage={item.current_stage} />
                    <ApprovalBadge
                      status={item.approval_status}
                      revisionCount={item.revision_count}
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {item.services.map((srv) => (
                      <span
                        key={srv}
                        className="px-2 py-0.5 rounded bg-workshop-elevated border border-workshop-border text-[11px] font-medium text-workshop-text"
                      >
                        {SERVICE_LABELS[srv] || srv}
                      </span>
                    ))}
                  </div>

                  {item.special_notes && (
                    <div className="mt-3 rounded-xl bg-workshop-elevated/80 border border-workshop-border px-3 py-2.5 text-xs text-workshop-text">
                      <span className="font-bold uppercase tracking-wider text-[10px] text-workshop-muted block mb-0.5">
                        Catatan Pengerjaan
                      </span>
                      {item.special_notes}
                    </div>
                  )}

                  {isRevision && item.latest_revision_note && (
                    <div className="mt-3 rounded-xl bg-status-danger/15 border border-status-danger/50 px-3.5 py-3">
                      <div className="flex items-center gap-1.5 text-status-danger text-xs font-bold uppercase tracking-wider mb-1">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        Permintaan Revisi Customer ({item.revision_count}/2)
                      </div>
                      <p className="text-sm text-workshop-text font-medium">
                        &ldquo;{item.latest_revision_note}&rdquo;
                      </p>
                    </div>
                  )}

                  {item.photos && item.photos.length > 0 && (
                    <div className="mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                      {item.photos.map((photo) => (
                        <button
                          key={photo.id}
                          type="button"
                          onClick={() =>
                            setLightboxPhoto({
                              photo,
                              title: `${item.order_code} - ${item.shoe_brand_model}`,
                            })
                          }
                          className="relative h-16 w-16 rounded-lg overflow-hidden border border-workshop-border shrink-0 cursor-pointer hover:border-accent transition-colors"
                        >
                          <img
                            src={photo.public_url}
                            alt={STAGE_LABELS[photo.stage]}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => triggerCameraFor({ kind: 'add-photo', item })}
                        className="h-16 w-16 rounded-lg border border-dashed border-workshop-border bg-workshop-elevated/50 flex flex-col items-center justify-center text-workshop-muted hover:text-workshop-text hover:border-accent shrink-0 cursor-pointer"
                        title="Tambah foto progres"
                      >
                        <ImagePlus className="h-4 w-4" />
                        <span className="text-[10px] mt-0.5">Foto</span>
                      </button>
                    </div>
                  )}

                  <div className="mt-4 pt-3 border-t border-workshop-border">
                    {isBusy ? (
                      <div className="min-h-[52px] rounded-xl bg-workshop-elevated border border-accent/40 flex items-center justify-center gap-2.5 text-sm font-semibold text-accent">
                        <Loader2 className="h-5 w-5 animate-spin" />
                        <span>{busyStatus || 'Memproses...'}</span>
                      </div>
                    ) : isRevision ? (
                      <button
                        type="button"
                        onClick={() => triggerCameraFor({ kind: 'reupload-sketch', item })}
                        className="w-full min-h-[52px] px-4 rounded-xl bg-accent hover:bg-accent-hover text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Camera className="h-5 w-5" />
                        Ambil Foto Revisi &amp; Kirim Approval
                      </button>
                    ) : isWaitingApproval ? (
                      <div className="w-full min-h-[52px] px-4 rounded-xl bg-status-waiting/10 border border-status-waiting/40 text-status-waiting font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 text-center">
                        <Clock className="h-4 w-4 shrink-0" />
                        Menunggu Persetujuan Customer (Finishing Terkunci)
                      </div>
                    ) : isReadyForPickup ? (
                      <div className="flex items-center justify-between gap-2 min-h-[48px] px-3.5 rounded-xl bg-status-ready/10 border border-status-ready/35 text-status-ready text-xs sm:text-sm font-semibold">
                        <span className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          Siap Diambil (Serah Terima oleh Admin)
                        </span>
                        <button
                          type="button"
                          onClick={() => triggerCameraFor({ kind: 'add-photo', item })}
                          className="h-9 px-2.5 rounded-lg bg-workshop-surface border border-workshop-border text-workshop-text text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          Foto
                        </button>
                      </div>
                    ) : needsMandatoryPhoto && nextStage ? (
                      <button
                        type="button"
                        onClick={() =>
                          triggerCameraFor({ kind: 'advance', item, targetStage: nextStage })
                        }
                        className="w-full min-h-[52px] px-4 rounded-xl bg-accent hover:bg-accent-hover text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Camera className="h-5 w-5" />
                        Foto Sketsa/Cat Dasar &amp; Minta Approval
                      </button>
                    ) : nextStage && nextStage !== 'PICKED_UP' ? (
                      <div className="grid grid-cols-5 gap-2">
                        <button
                          type="button"
                          onClick={() => handleDirectAdvance(item, nextStage)}
                          className="col-span-3 min-h-[52px] px-3 rounded-xl bg-accent hover:bg-accent-hover text-white font-bold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <span className="truncate">Ke {STAGE_LABELS[nextStage]}</span>
                          <ArrowRight className="h-4 w-4 shrink-0" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            triggerCameraFor({ kind: 'advance', item, targetStage: nextStage })
                          }
                          className="col-span-2 min-h-[52px] px-3 rounded-xl bg-workshop-elevated hover:bg-workshop-border border border-workshop-border text-workshop-text font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Camera className="h-4 w-4 text-accent shrink-0" />
                          <span>Foto + Lanjut</span>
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
