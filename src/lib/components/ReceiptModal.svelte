<script lang="ts">
  import { Printer, Check, X } from "lucide-svelte";

  interface Props {
    show?: boolean;
    invoiceData?: any;
    title?: string;
    onClose?: () => void;
  }

  let {
    show = false,
    invoiceData = null,
    title = "Transaksi Berhasil!",
    onClose = () => {}
  }: Props = $props();

  function printReceipt() {
    window.print();
  }

  function formatRp(val: number) {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(val || 0);
  }

  function formatReceiptTime(createdAt?: string) {
    const dt = createdAt ? new Date(createdAt) : new Date();
    if (Number.isNaN(dt.getTime())) {
      return new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    }
    return createdAt
      ? dt.toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
      : dt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  }
</script>

{#if show && invoiceData}
  <div class="modal-backdrop">
    <div class="modal-dialog" style="max-width: 440px;">
      <div class="modal-header">
        <h3 style="font-size: 1.1rem; display: flex; align-items: center; gap: 0.5rem;">
          <Check size={20} class="text-success" /> {title}
        </h3>
        <button class="btn btn-outline btn-sm" onclick={onClose}><X size={16} /></button>
      </div>

      <div class="modal-body" style="background: var(--bg-app); padding: 1.25rem; display: flex; justify-content: center;">
        <div id="thermal-receipt" style="background: #fff; color: #000; padding: 1.25rem; border-radius: var(--radius-sm); font-family: var(--font-mono); font-size: 0.8rem; width: 100%; max-width: 320px; box-shadow: 0 4px 16px rgba(0,0,0,0.15); border: 1px solid var(--border-subtle);">
          <div style="text-align: center; border-bottom: 1px dashed #000; padding-bottom: 0.5rem; margin-bottom: 0.5rem;">
            <h4 style="color: #000; font-size: 1rem; font-weight: 800;">ANNISA PONSEL</h4>
            <p style="font-size: 0.7rem; color: #444;">Konter POS & Jasa Agen</p>
          </div>

          <div style="display: flex; justify-content: space-between; font-size: 0.7rem; margin-bottom: 0.35rem; gap: 0.5rem;">
            <span>No: {invoiceData.invoice}</span>
            <span>{formatReceiptTime(invoiceData.createdAt)}</span>
          </div>

          <div style="border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 0.5rem 0; margin: 0.5rem 0;">
            {#each invoiceData.items || [] as item}
              <div style="display: flex; justify-content: space-between; margin-bottom: 0.25rem;">
                <div>
                  <div style="font-weight: 600;">{item.name}</div>
                  <div style="font-size: 0.7rem; color: #555;">{item.quantity} x {formatRp(item.price)}</div>
                </div>
                <div style="font-weight: 600;">{formatRp(item.subtotal)}</div>
              </div>
            {/each}
          </div>

          <div style="display: flex; justify-content: space-between; margin-bottom: 0.2rem; font-weight: 700; font-size: 0.85rem;">
            <span>Total Belanja:</span>
            <span>{formatRp(invoiceData.total)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 0.2rem; font-size: 0.75rem;">
            <span>Bayar ({invoiceData.paymentMethod}):</span>
            <span>{formatRp(invoiceData.payment)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin-bottom: 0.5rem; font-weight: 700; font-size: 0.85rem; color: #047857;">
            <span>Kembalian:</span>
            <span>{formatRp(invoiceData.change)}</span>
          </div>

          <div style="text-align: center; border-top: 1px dashed #000; padding-top: 0.5rem; font-size: 0.65rem; color: #666;">
            Terima kasih atas kunjungan Anda!<br>
            Barang yang dibeli tidak dapat ditukar.
          </div>
        </div>
      </div>

      <div class="modal-footer">
        <button class="btn btn-outline" onclick={onClose}>Selesai</button>
        <button class="btn btn-primary" onclick={printReceipt}>
          <Printer size={16} /> Cetak Struk (ESC/POS)
        </button>
      </div>
    </div>
  </div>
{/if}
