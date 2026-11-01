/**
 * POS-ANNISA WebP Image Optimization Engine
 * Converts any image format (PNG, JPEG, SVG, GIF, BMP, etc.) into ultra-lightweight WebP
 * with client-side Canvas processing, auto-resizing, and compression analytics.
 */

export interface WebPOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number; // 0.1 to 1.0 (default 0.82)
}

export interface ImageOptimizationResult {
  dataUrl: string;
  blob: Blob;
  originalName: string;
  originalSize: number;
  originalType: string;
  originalWidth: number;
  originalHeight: number;
  optimizedSize: number;
  optimizedWidth: number;
  optimizedHeight: number;
  savedBytes: number;
  savedPercentage: number;
  processingTimeMs: number;
  format: "image/webp";
}

/**
 * Format bytes into human readable format (e.g. 1.2 MB, 45.2 KB)
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes <= 0) return "0 B";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

/**
 * Convert any Image object / canvas to WebP Blob and DataURL
 */
function canvasToWebP(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<{ dataUrl: string; blob: Blob }> {
  return new Promise((resolve, reject) => {
    try {
      const dataUrl = canvas.toDataURL("image/webp", quality);
      
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve({ dataUrl, blob });
          } else {
            // Fallback: convert dataURL to Blob
            const byteString = atob(dataUrl.split(",")[1]);
            const ab = new ArrayBuffer(byteString.length);
            const ia = new Uint8Array(ab);
            for (let i = 0; i < byteString.length; i++) {
              ia[i] = byteString.charCodeAt(i);
            }
            const fallbackBlob = new Blob([ab], { type: "image/webp" });
            resolve({ dataUrl, blob: fallbackBlob });
          }
        },
        "image/webp",
        quality
      );
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Optimize an image File or Blob to WebP
 */
export async function optimizeImageToWebP(
  input: File | Blob | string,
  options: WebPOptions = {}
): Promise<ImageOptimizationResult> {
  const startTime = performance.now();
  const maxWidth = options.maxWidth || 1200;
  const maxHeight = options.maxHeight || 1200;
  const quality = options.quality ?? 0.82;

  let originalName = "image.png";
  let originalSize = 0;
  let originalType = "image/unknown";
  let imageSource = "";

  if (typeof input === "string") {
    imageSource = input;
    // Estimate size for dataURL or external string
    if (input.startsWith("data:")) {
      const mime = input.substring(5, input.indexOf(";"));
      originalType = mime;
      const base64Data = input.split(",")[1] || "";
      originalSize = Math.round((base64Data.length * 3) / 4);
    } else {
      originalSize = 100 * 1024; // estimate for external URL
      originalType = "image/remote";
    }
  } else {
    originalSize = input.size;
    originalType = input.type || "image/unknown";
    if (input instanceof File) {
      originalName = input.name;
    }
    imageSource = URL.createObjectURL(input);
  }

  return new Promise<ImageOptimizationResult>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";

    img.onload = async () => {
      try {
        const origWidth = img.naturalWidth || img.width;
        const origHeight = img.naturalHeight || img.height;

        // Calculate aspect-ratio preserved dimensions
        let targetWidth = origWidth;
        let targetHeight = origHeight;

        if (targetWidth > maxWidth || targetHeight > maxHeight) {
          const ratio = Math.min(maxWidth / targetWidth, maxHeight / targetHeight);
          targetWidth = Math.round(targetWidth * ratio);
          targetHeight = Math.round(targetHeight * ratio);
        }

        // Render to Canvas
        const canvas = document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext("2d");

        if (!ctx) {
          throw new Error("Gagal menginisialisasi 2D Canvas context");
        }

        // Smooth scaling
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        // Draw image onto canvas
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

        // Convert to WebP
        const { dataUrl, blob } = await canvasToWebP(canvas, quality);
        const optimizedSize = blob.size;

        // Calculate savings
        const savedBytes = Math.max(0, originalSize - optimizedSize);
        const savedPercentage = originalSize > 0 
          ? Math.max(0, Math.round(((originalSize - optimizedSize) / originalSize) * 100))
          : 0;

        const processingTimeMs = Math.round(performance.now() - startTime);

        // Clean up object URL if created
        if (typeof input !== "string" && imageSource.startsWith("blob:")) {
          URL.revokeObjectURL(imageSource);
        }

        resolve({
          dataUrl,
          blob,
          originalName,
          originalSize,
          originalType,
          originalWidth: origWidth,
          originalHeight: origHeight,
          optimizedSize,
          optimizedWidth: targetWidth,
          optimizedHeight: targetHeight,
          savedBytes,
          savedPercentage,
          processingTimeMs,
          format: "image/webp",
        });
      } catch (err) {
        if (typeof input !== "string" && imageSource.startsWith("blob:")) {
          URL.revokeObjectURL(imageSource);
        }
        reject(err);
      }
    };

    img.onerror = (e) => {
      if (typeof input !== "string" && imageSource.startsWith("blob:")) {
        URL.revokeObjectURL(imageSource);
      }
      reject(new Error("Gagal membaca file gambar. Pastikan format file valid."));
    };

    img.src = imageSource;
  });
}

/**
 * Trigger download of optimized WebP file in browser
 */
export function downloadWebP(dataUrl: string, filename = "optimized-image.webp") {
  const name = filename.replace(/\.[^/.]+$/, "") + ".webp";
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
