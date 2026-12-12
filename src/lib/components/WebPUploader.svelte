<script lang="ts">
  import { 
    Upload, 
    Sparkles, 
    X, 
    CheckCircle2, 
    ImageIcon, 
    FileImage,
    ArrowRight,
    Zap,
    Copy,
    Check
  } from "lucide-svelte";
  import { optimizeImageToWebP, formatBytes, type ImageOptimizationResult } from "$lib/utils/imageOptimizer";

  interface Props {
    value?: string;
    label?: string;
    sublabel?: string;
    maxWidth?: number;
    maxHeight?: number;
    quality?: number;
    compact?: boolean;
    onOptimized?: (res: ImageOptimizationResult) => void;
  }

  let {
    value = $bindable(""),
    label = "Upload & Konversi Otomatis ke WebP",
    sublabel = "Drag & drop file gambar atau klik untuk memilih (PNG, JPG, SVG, GIF)",
    maxWidth = 800,
    maxHeight = 800,
    quality = 0.82,
    compact = false,
    onOptimized = (_res: ImageOptimizationResult) => {}
  }: Props = $props();

  let isDragging = $state(false);
  let isConverting = $state(false);
  let lastResult = $state<ImageOptimizationResult | null>(null);
  let errorMessage = $state<string | null>(null);
  let copied = $state(false);

  async function processFile(file: File) {
    if (!file.type.startsWith("image/") && !file.name.match(/\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i)) {
      errorMessage = "File harus berformat gambar (PNG, JPG, WebP, SVG, dll)";
      return;
    }

    errorMessage = null;
    isConverting = true;

    try {
      const res = await optimizeImageToWebP(file, { maxWidth, maxHeight, quality });
      lastResult = res;
      value = res.dataUrl;
      onOptimized(res);
    } catch (err: any) {
      console.error("Gagal mengoptimasi gambar:", err);
      errorMessage = err?.message || "Gagal mengonversi gambar ke WebP";
    } finally {
      isConverting = false;
    }
  }

  function handleFileInput(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      processFile(file);
    }
    input.value = "";
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault();
    isDragging = false;
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      processFile(file);
    }
  }

  function handleDragOver(e: DragEvent) {
    e.preventDefault();
    isDragging = true;
  }

  function handleDragLeave(e: DragEvent) {
    e.preventDefault();
    isDragging = false;
  }

  function clearImage() {
    value = "";
    lastResult = null;
    errorMessage = null;
  }

  function copyDataUrl() {
    if (!value) return;
    navigator.clipboard.writeText(value);
    copied = true;
    setTimeout(() => {
      copied = false;
    }, 2000);
  }
</script>

<div class="webp-uploader" class:compact>
  {#if !value}
    <!-- DROPZONE -->
    <label 
      class="dropzone-box"
      class:dragover={isDragging}
      class:converting={isConverting}
      ondrop={handleDrop}
      ondragover={handleDragOver}
      ondragleave={handleDragLeave}
    >
      <input 
        type="file" 
        accept="image/*" 
        class="hidden-file-input" 
        onchange={handleFileInput}
        disabled={isConverting}
      />

      <div class="dropzone-content">
        {#if isConverting}
          <div class="spinner-icon pulsing-icon">
            <Zap size={28} />
          </div>
          <p class="dropzone-title">Mengonversi ke WebP...</p>
          <span class="dropzone-subtitle">Kompresi lossy performa tinggi & resize otomatis</span>
        {:else}
          <div class="icon-bubble">
            <Upload size={22} />
          </div>
          <div class="dropzone-text">
            <p class="dropzone-title">{label}</p>
            <span class="dropzone-subtitle">{sublabel}</span>
          </div>
          <div class="badge-auto-webp">
            <Sparkles size={12} /> Auto WebP (Maks {maxWidth}px)
          </div>
        {/if}
      </div>
    </label>
  {:else}
    <!-- PREVIEW & STATS CARD -->
    <div class="preview-card">
      <div class="preview-img-wrapper">
        <img src={value} alt="Preview WebP" class="preview-img" />
        <span class="format-tag">WEBP</span>
      </div>

      <div class="preview-meta">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;">
          <div class="badge-success-glow">
            <CheckCircle2 size={13} />
            <span>Terkonversi ke WebP</span>
          </div>
          <div class="actions-group">
            <button 
              type="button" 
              class="btn-icon" 
              onclick={copyDataUrl} 
              title="Salin Data Base64"
            >
              {#if copied}
                <Check size={14} style="color: var(--success);" />
              {:else}
                <Copy size={14} />
              {/if}
            </button>
            <button 
              type="button" 
              class="btn-icon btn-danger-icon" 
              onclick={clearImage} 
              title="Hapus / Ganti Gambar"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {#if lastResult}
          <!-- Compression Stats -->
          <div class="stats-row">
            <div class="stat-pill">
              <span class="stat-lbl">Asli</span>
              <span class="stat-val font-mono">{formatBytes(lastResult.originalSize)}</span>
            </div>
            <ArrowRight size={12} style="color: var(--text-muted); opacity: 0.7;" />
            <div class="stat-pill stat-pill-highlight">
              <span class="stat-lbl">WebP</span>
              <span class="stat-val font-mono">{formatBytes(lastResult.optimizedSize)}</span>
            </div>
            {#if lastResult.savedPercentage > 0}
              <div class="stat-saving-badge">
                -{lastResult.savedPercentage}% Lebih Ringan
              </div>
            {/if}
          </div>
          <div class="resolution-info font-mono">
            {lastResult.optimizedWidth} × {lastResult.optimizedHeight} px • {lastResult.processingTimeMs}ms
          </div>
        {:else}
          <div class="text-xs text-muted" style="margin-top: 0.25rem;">
            Gambar aktif tersimpan dalam format WebP siap pakai.
          </div>
        {/if}
      </div>
    </div>
  {/if}

  {#if errorMessage}
    <div class="error-banner">
      {errorMessage}
    </div>
  {/if}
</div>

<style>
  .webp-uploader {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .hidden-file-input {
    display: none;
  }

  .dropzone-box {
    display: block;
    cursor: pointer;
    background: var(--bg-input);
    border: 2px dashed rgba(218, 101, 86, 0.35);
    border-radius: var(--radius-md);
    padding: 1.25rem 1rem;
    text-align: center;
    transition: all 0.2s cubic-bezier(0.34, 1.25, 0.64, 1);
    box-shadow: var(--shadow-sunken);
  }

  .dropzone-box:hover {
    border-color: var(--palette-coral);
    background: rgba(218, 101, 86, 0.05);
    transform: translateY(-1px);
  }

  .dropzone-box.dragover {
    border-color: var(--palette-coral);
    background: rgba(218, 101, 86, 0.12);
    box-shadow: 0 0 15px var(--primary-glow);
    transform: scale(1.01);
  }

  .dropzone-box.converting {
    pointer-events: none;
    opacity: 0.85;
  }

  .dropzone-content {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.45rem;
  }

  .icon-bubble {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: var(--primary-glow);
    color: var(--palette-coral);
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: var(--shadow-raised);
    transition: transform 0.2s ease;
  }

  .dropzone-box:hover .icon-bubble {
    transform: scale(1.08);
  }

  .dropzone-text {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .dropzone-title {
    font-size: 0.86rem;
    font-weight: 700;
    color: var(--text-main);
  }

  .dropzone-subtitle {
    font-size: 0.72rem;
    color: var(--text-muted);
  }

  .badge-auto-webp {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.68rem;
    font-weight: 700;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    background: rgba(218, 101, 86, 0.15);
    color: var(--palette-coral);
    border: 1px solid rgba(218, 101, 86, 0.3);
    margin-top: 0.2rem;
  }

  .spinner-icon {
    width: 44px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--palette-peach);
  }

  .pulsing-icon {
    animation: pulseGlow 1s infinite alternate ease-in-out;
  }

  @keyframes pulseGlow {
    from {
      transform: scale(0.9);
      opacity: 0.7;
    }
    to {
      transform: scale(1.15);
      opacity: 1;
    }
  }

  /* PREVIEW CARD */
  .preview-card {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 0.75rem 0.9rem;
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-raised);
  }

  .preview-img-wrapper {
    position: relative;
    width: 64px;
    height: 64px;
    border-radius: 12px;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    overflow: hidden;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 3px;
  }

  .preview-img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: 8px;
  }

  .format-tag {
    position: absolute;
    bottom: 2px;
    right: 2px;
    font-size: 0.55rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    background: rgba(0, 0, 0, 0.75);
    color: #4ade80;
    padding: 1px 4px;
    border-radius: 4px;
    line-height: 1;
  }

  .preview-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .badge-success-glow {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.72rem;
    font-weight: 700;
    color: var(--success);
  }

  .actions-group {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }

  .btn-icon {
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    color: var(--text-muted);
    border-radius: 8px;
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.15s ease;
  }

  .btn-icon:hover {
    color: var(--text-main);
    border-color: var(--palette-coral);
    transform: translateY(-1px);
  }

  .btn-danger-icon:hover {
    color: var(--danger);
    border-color: var(--danger);
    background: rgba(239, 68, 68, 0.1);
  }

  .stats-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .stat-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    background: var(--bg-input);
    border: 1px solid var(--border-subtle);
    border-radius: 6px;
    padding: 0.15rem 0.45rem;
    font-size: 0.68rem;
  }

  .stat-pill-highlight {
    background: rgba(16, 185, 129, 0.12);
    border-color: rgba(16, 185, 129, 0.3);
  }

  .stat-lbl {
    color: var(--text-muted);
    font-weight: 600;
  }

  .stat-val {
    font-weight: 800;
    color: var(--text-main);
  }

  .stat-saving-badge {
    font-size: 0.65rem;
    font-weight: 800;
    padding: 0.15rem 0.45rem;
    border-radius: 999px;
    background: var(--primary-gradient);
    color: #fff;
    box-shadow: 0 2px 6px rgba(218, 101, 86, 0.3);
  }

  .resolution-info {
    font-size: 0.65rem;
    color: var(--text-subtle);
  }

  .error-banner {
    background: rgba(239, 68, 68, 0.12);
    border: 1px solid rgba(239, 68, 68, 0.3);
    color: var(--danger);
    padding: 0.45rem 0.75rem;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
  }

  /* Compact Mode */
  .compact .dropzone-box {
    padding: 0.75rem 0.85rem;
  }
  .compact .icon-bubble {
    width: 32px;
    height: 32px;
  }
  .compact .preview-img-wrapper {
    width: 48px;
    height: 48px;
  }
</style>
