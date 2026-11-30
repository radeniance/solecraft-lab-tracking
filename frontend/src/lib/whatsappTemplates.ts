import type { Order, OrderItem } from '../types';
import { getServiceLabel } from './formatters';

const PUBLIC_APP_URL = (
  import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin
).replace(/\/$/, '');

export const ADMIN_WHATSAPP_NUMBER =
  import.meta.env.VITE_ADMIN_WHATSAPP || '6281234567890';

export function getTrackingUrl(orderCode: string): string {
  return `${PUBLIC_APP_URL}/track/${encodeURIComponent(orderCode)}`;
}

export function buildOrderCreatedWAUrl(order: Order): string {
  const shoeLines = order.items
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.shoe_brand_model} (Size ${item.shoe_size}) - ${item.services
          .map(getServiceLabel)
          .join(', ')}`
    )
    .join('\n');

  const text = [
    `Halo Kak *${order.customer_name}*! Terima kasih sudah mempercayakan sepatu kamu di *SoleCraft Lab Bandung*.`,
    ``,
    `Kode Order: *${order.order_code}*`,
    `Daftar Sepatu:`,
    shoeLines,
    ``,
    `Cek progres pengerjaan & foto secara real-time melalui link berikut:`,
    `${getTrackingUrl(order.order_code)}`,
    ``,
    `*(Gunakan kode *${order.order_code}* dan 4 digit terakhir nomor WA ini: *${order.customer_phone_last4}* saat membuka halaman tracking)*`,
  ].join('\n');

  return `https://wa.me/${order.customer_phone}?text=${encodeURIComponent(text)}`;
}

export function buildApprovalNeededWAUrl(order: Order, item: OrderItem): string {
  const revSuffix =
    item.revision_count > 0 ? ` (Hasil Revisi #${item.revision_count})` : '';
  const text = [
    `Halo Kak *${order.customer_name}*, foto tahap *Sketsa / Cat Dasar${revSuffix}* untuk sepatu *${item.shoe_brand_model}* (Order *${order.order_code}*) sudah kami upload.`,
    ``,
    `Mohon cek foto dan klik tombol *"Setuju, Lanjut Finishing"* atau *"Minta Revisi"* melalui link berikut agar tim kami bisa lanjut ke tahap Finishing:`,
    `${getTrackingUrl(order.order_code)}`,
    ``,
    `*(Verifikasi 4 digit terakhir WA: *${order.customer_phone_last4}*)*`,
  ].join('\n');

  return `https://wa.me/${order.customer_phone}?text=${encodeURIComponent(text)}`;
}

export function buildReadyForPickupWAUrl(order: Order, item?: OrderItem): string {
  const readyItems = item
    ? [item]
    : order.items.filter((i) => i.current_stage === 'READY_FOR_PICKUP');

  const shoeList = readyItems
    .map((i) => `- *${i.shoe_brand_model}* (Size ${i.shoe_size})`)
    .join('\n');

  const text = [
    `Halo Kak *${order.customer_name}*! Kabar baik dari *SoleCraft Lab Bandung*`,
    ``,
    `Sepatu pada Order *${order.order_code}* berikut sudah selesai dan *SIAP DIAMBIL*:`,
    shoeList,
    ``,
    `Detail & foto hasil akhir bisa dicek di:`,
    `${getTrackingUrl(order.order_code)}`,
    ``,
    `Silakan tunjukkan kode order *${order.order_code}* saat pengambilan di workshop ya. Terima kasih!`,
  ].join('\n');

  return `https://wa.me/${order.customer_phone}?text=${encodeURIComponent(text)}`;
}

export function buildRevisionCapAdminWAUrl(
  orderCode: string,
  shoeBrandModel: string
): string {
  const text = `Halo Admin SoleCraft Lab, saya ingin konsultasi revisi lanjutan untuk Order *${orderCode}* pada sepatu *${shoeBrandModel}* (batas revisi 2x di sistem sudah tercapai).`;
  return `https://wa.me/${ADMIN_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}
