import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { StaffTopBar } from '../../components/layout/StaffTopBar';
import { ApprovalBadge, StageBadge, WorkflowBadge } from '../../components/ui/Badges';
import { PhotoLightbox } from '../../components/ui/PhotoLightbox';
import { SafePhoto } from '../../components/ui/SafePhoto';
import { StageStepper } from '../../components/ui/StageStepper';
import { adminApi, ApiError, workshopApi } from '../../api/client';
import { useAuth } from '../auth/AuthContext';
import {
  compressWorkshopPhoto,
  type CompressedImageResult,
} from '../../lib/imageCompression';
import {
  formatFileSize,
  formatRelativeTimeID,
  getNextStage,
  getStageLabel,
  isPhotoImmutable,
  isSoleWaitingSketchPhoto,
  SERVICE_LABELS,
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
  { key: 'DEEP_CLEAN', label: 'Deep Clean / Treatment' },
  { key: 'SKETCH_BASECOAT', label: 'Sketsa / Cat Dasar' },
  { key: 'FINISHING', label: 'Finishing' },
  { key: 'DRYING_QC', label: 'Pengeringan & QC' },
  { key: 'READY_FOR_PICKUP', label: 'Siap Ambil' },
];

type PendingCameraAction =
  | { kind: 'advance'; item: OrderItem; targetStage: Stage }
  | { kind: 'reupload-sketch'; item: OrderItem }
  | { kind: 'add-photo'; item: OrderItem }
  | { kind: 'replace-photo'; item: OrderItem; photo: ItemPhoto };

interface PhotoPreviewState {
  action: PendingCameraAction;
  compressed: CompressedImageResult;
  previewUrl: string;
}

export function WorkshopPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<OrderItem[]>([]);
  const [activeTab, setActiveTab] = useState<FilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [busyStatus, setBusyStatus] = useState<string>('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Layer 1: Preview & Confirmation modals before any write hits R2 / DB
  const [photoPreview, setPhotoPreview] = useState<PhotoPreviewState | null>(null);
  const [stageConfirm, setStageConfirm] = useState<{
    item: OrderItem;
    targetStage: Stage;
  } | null>(null);

  // Layer 2: Lightbox with staff Replace / Delete photo actions
  const [lightboxState, setLightboxState] = useState<{
    item: OrderItem;
    photo: ItemPhoto;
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

  // Clean up object URLs on preview change or unmount
  useEffect(() => {
    return () => {
      if (photoPreview?.previewUrl) {
        URL.revokeObjectURL(photoPreview.previewUrl);
      }
    };
  }, [photoPreview]);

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

  const replaceItemInList = (updated: OrderItem) => {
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

  // Step 2 of 3-tap flow: compress locally & show preview BEFORE uploading
  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    if (!rawFile || !action) return;

    setBusyItemId(action.item.id);
    setBusyStatus(`Menyiapkan preview (${formatFileSize(rawFile.size)})...`);

    try {
      const compressed = await compressWorkshopPhoto(rawFile);
      const previewUrl = URL.createObjectURL(compressed.file);
      setLightboxState(null);
      setPhotoPreview({ action, compressed, previewUrl });
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal membaca foto');
    } finally {
      setBusyItemId(null);
      setBusyStatus('');
    }
  };

  // Step 3 of 3-tap flow: confirmed upload to R2 + DB transition
  const handleConfirmPhotoAction = async () => {
    if (!photoPreview) return;
    const { action, compressed } = photoPreview;
    const item = action.item;

    setBusyItemId(item.id);
    setBusyStatus(`Mengunggah foto ${formatFileSize(compressed.compressedBytes)}...`);

    try {
      if (action.kind === 'advance') {
        const res = await workshopApi.advanceItem(item.id, action.targetStage, {
          photo: compressed.file,
        });
        replaceItemInList(res.item);
        showToast(
          'success',
          `${item.order_code} lanjut ke ${getStageLabel(action.targetStage, item.services)} (${formatFileSize(
            compressed.compressedBytes
          )})`
        );
      } else if (action.kind === 'reupload-sketch') {
        const res = await workshopApi.reuploadSketch(item.id, compressed.file);
        replaceItemInList(res.item);
        showToast(
          'success',
          `Foto revisi ${item.order_code} terkirim. Menunggu approval customer.`
        );
      } else if (action.kind === 'replace-photo') {
        const res = await workshopApi.replacePhoto(
          item.id,
          action.photo.id,
          compressed.file
        );
        replaceItemInList(res.item);
        showToast('success', `Foto ${item.order_code} berhasil diganti.`);
      } else {
        const res = await workshopApi.uploadPhoto(item.id, compressed.file);
        replaceItemInList(res.item);
        showToast('success', `Foto tambahan ${item.order_code} tersimpan.`);
      }
      setPhotoPreview(null);
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mengunggah foto');
    } finally {
      setBusyItemId(null);
      setBusyStatus('');
    }
  };

  const handleConfirmDirectAdvance = async () => {
    if (!stageConfirm) return;
    const { item, targetStage } = stageConfirm;
    const targetLabel = getStageLabel(targetStage, item.services);
    setBusyItemId(item.id);
    setBusyStatus(`Memperbarui ke ${targetLabel}...`);
    try {
      const res = await workshopApi.advanceItem(item.id, targetStage);
      replaceItemInList(res.item);
      showToast(
        'success',
        `${item.order_code} (${item.shoe_brand_model}) -> ${targetLabel}`
      );
      setStageConfirm(null);
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal update tahap');
    } finally {
      setBusyItemId(null);
      setBusyStatus('');
    }
  };

  const handleDeletePhoto = async (item: OrderItem, photo: ItemPhoto) => {
    const confirmed = window.confirm(
      `Hapus foto tahap ${getStageLabel(photo.stage, item.services)} pada ${item.order_code} (${item.shoe_brand_model})?`
    );
    if (!confirmed) return;

    setBusyItemId(item.id);
    try {
      const res = await workshopApi.deletePhoto(item.id, photo.id);
      replaceItemInList(res.item);
      setLightboxState(null);
      showToast('success', `Foto ${item.order_code} berhasil dihapus.`);
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus foto');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleAdminPickup = async (item: OrderItem) => {
    const confirmed = window.confirm(
      `Tandai ${item.order_code} (${item.shoe_brand_model}) sudah diambil customer?`
    );
    if (!confirmed) return;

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

  const getPreviewActionTitle = (action: PendingCameraAction): string => {
    switch (action.kind) {
      case 'advance':
        return `Kirim Foto & Lanjut ke ${getStageLabel(action.targetStage, action.item.services)}`;
      case 'reupload-sketch':
        return 'Kirim Foto Revisi & Minta Approval';
      case 'replace-photo':
        return `Ganti Foto Tahap ${getStageLabel(action.photo.stage, action.item.services)}`;
      case 'add-photo':
        return `Tambah Foto Tahap ${getStageLabel(action.item.current_stage, action.item.services)}`;
    }
  };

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
                        <StageBadge stage={item.current_stage} services={item.services} />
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
                      services={item.services}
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

                    {/* Photos Strip (Tap to view, replace, or delete) */}
                    {item.photos && item.photos.length > 0 && (
                      <div className="space-y-1">
                        <p className="font-mono text-[9px] tracking-[0.1em] uppercase text-workshop-subtle">
                          FOTO PROGRES (KETUK UNTUK GANTI / HAPUS)
                        </p>
                        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                          {item.photos.map((photo) => (
                            <button
                              key={photo.id}
                              type="button"
                              onClick={() => setLightboxState({ item, photo })}
                              className="w-16 h-16 rounded-md overflow-hidden border border-workshop-border shrink-0 cursor-pointer relative"
                            >
                              <SafePhoto
                                src={photo.public_url}
                                alt={getStageLabel(photo.stage, item.services)}
                                loading="lazy"
                                variant="thumbnail"
                                className="w-full h-full object-cover"
                              />
                              {isPhotoImmutable(item, photo) && (
                                <span
                                  title="Bukti approval terkunci"
                                  className="absolute top-1 right-1 w-4 h-4 rounded-sm bg-black/75 flex items-center justify-center text-status-ready"
                                >
                                  <Lock className="w-2.5 h-2.5" />
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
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
                        <Camera className="w-4 h-4" />
                        <span>Foto Ulang Revisi &amp; Minta Approval</span>
                      </button>
                    ) : isWaitingApproval ? (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 min-h-12 rounded-md bg-workshop-surface border border-status-waiting/35 px-3 flex items-center gap-2 text-xs font-medium text-status-waiting">
                          <Lock className="w-4 h-4 shrink-0" />
                          <span>Finishing terkunci, menunggu persetujuan customer</span>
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
                        <Camera className="w-4 h-4" />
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
                          <Camera className="w-4 h-4" />
                          <span>Foto + {getStageLabel(nextStage, item.services)}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setStageConfirm({ item, targetStage: nextStage })}
                          className="min-h-[52px] rounded-md bg-workshop-surface hover:bg-workshop-border disabled:opacity-60 border border-workshop-border text-workshop-text font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 px-3 cursor-pointer"
                        >
                          <span>Lanjut {getStageLabel(nextStage, item.services)}</span>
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

      {/* LAYER 1A: Photo Preview & Confirm Bottom Sheet (3rd Tap) */}
      {photoPreview && (
        <div
          className="fixed inset-0 z-50 bg-black/86 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (busyItemId === null) setPhotoPreview(null);
          }}
        >
          <div
            className="w-full max-w-lg bg-workshop-surface border-t sm:border border-workshop-border rounded-t-xl sm:rounded-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-workshop-border">
              <div className="min-w-0 pr-3">
                <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-accent">
                  CEK HASIL FOTO SEBELUM KIRIM
                </p>
                <h3 className="font-display text-base font-bold text-workshop-text truncate">
                  {photoPreview.action.item.order_code} ·{' '}
                  {photoPreview.action.item.shoe_brand_model}
                </h3>
              </div>
              <button
                type="button"
                disabled={busyItemId !== null}
                onClick={() => setPhotoPreview(null)}
                className="h-9 w-9 rounded-md bg-workshop-elevated flex items-center justify-center text-workshop-muted hover:text-workshop-text cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              <div className="relative rounded-md overflow-hidden bg-[#0B0B0B] border border-workshop-border">
                <img
                  src={photoPreview.previewUrl}
                  alt="Preview foto bengkel"
                  className="w-full max-h-[42vh] object-contain mx-auto"
                />
                <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-[4px] bg-black/75 font-mono text-[10px] text-workshop-text">
                  {formatFileSize(photoPreview.compressed.compressedBytes)} ·{' '}
                  {photoPreview.compressed.width}×{photoPreview.compressed.height}
                </span>
              </div>

              <div className="rounded-md bg-workshop-elevated border-l-2 border-l-accent px-3.5 py-2.5 text-xs text-workshop-text">
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-workshop-muted block">
                  AKSI YANG AKAN DIJALANKAN
                </span>
                <p className="font-semibold text-sm mt-0.5">
                  {getPreviewActionTitle(photoPreview.action)}
                </p>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={busyItemId !== null}
                  onClick={handleConfirmPhotoAction}
                  className="w-full min-h-[52px] rounded-md bg-accent hover:bg-accent-hover disabled:opacity-60 text-workshop-bg font-display font-bold text-sm uppercase tracking-wide flex items-center justify-center gap-2 cursor-pointer"
                >
                  {busyItemId !== null ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4 stroke-[2.5]" />
                  )}
                  <span>
                    {busyItemId !== null ? 'Mengunggah...' : 'Ya, Kirim & Lanjutkan'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busyItemId !== null}
                  onClick={() => {
                    const retryAction = photoPreview.action;
                    setPhotoPreview(null);
                    triggerCameraFor(retryAction);
                  }}
                  className="w-full min-h-12 rounded-md bg-workshop-elevated hover:bg-workshop-border border border-workshop-border text-workshop-text font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4 text-workshop-muted" />
                  <span>Foto Ulang</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LAYER 1B: 1-Tap Confirm Sheet for Direct Stage Advance (No Photo) */}
      {stageConfirm && (
        <div
          className="fixed inset-0 z-50 bg-black/82 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (busyItemId === null) setStageConfirm(null);
          }}
        >
          <div
            className="w-full max-w-md bg-workshop-surface border-t sm:border border-workshop-border rounded-t-xl sm:rounded-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-accent">
                KONFIRMASI UPDATE TAHAP
              </p>
              <h3 className="font-display text-lg font-bold text-workshop-text">
                {stageConfirm.item.order_code} · {stageConfirm.item.shoe_brand_model}
              </h3>
              <p className="text-sm text-workshop-muted leading-relaxed pt-1">
                Pindahkan tahap sepatu ini dari{' '}
                <strong className="text-workshop-text">
                  {getStageLabel(stageConfirm.item.current_stage, stageConfirm.item.services)}
                </strong>{' '}
                ke{' '}
                <strong className="text-accent">
                  {getStageLabel(stageConfirm.targetStage, stageConfirm.item.services)}
                </strong>
                ?
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={busyItemId !== null}
                onClick={handleConfirmDirectAdvance}
                className="flex-1 min-h-[52px] rounded-md bg-accent hover:bg-accent-hover disabled:opacity-60 text-workshop-bg font-display font-bold text-sm uppercase tracking-wide flex items-center justify-center gap-2 cursor-pointer"
              >
                {busyItemId !== null ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4 stroke-[2.5]" />
                )}
                <span>Ya, Lanjutkan</span>
              </button>
              <button
                type="button"
                disabled={busyItemId !== null}
                onClick={() => setStageConfirm(null)}
                className="min-h-[52px] px-4 rounded-md bg-workshop-elevated border border-workshop-border text-xs font-semibold text-workshop-muted hover:text-workshop-text cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LAYER 2: Photo Lightbox with Staff Replace / Delete Controls */}
      <PhotoLightbox
        photo={lightboxState?.photo || null}
        shoeTitle={
          lightboxState
            ? `${lightboxState.item.order_code} · ${lightboxState.item.shoe_brand_model}`
            : undefined
        }
        services={lightboxState?.item.services}
        onClose={() => setLightboxState(null)}
        staffControls={
          lightboxState
            ? {
                isImmutable: isPhotoImmutable(lightboxState.item, lightboxState.photo),
                cannotDeleteLastSketch: isSoleWaitingSketchPhoto(
                  lightboxState.item,
                  lightboxState.photo
                ),
                busy: busyItemId === lightboxState.item.id,
                onReplace: () =>
                  triggerCameraFor({
                    kind: 'replace-photo',
                    item: lightboxState.item,
                    photo: lightboxState.photo,
                  }),
                onDelete: () =>
                  handleDeletePhoto(lightboxState.item, lightboxState.photo),
              }
            : undefined
        }
      />
    </div>
  );
}
