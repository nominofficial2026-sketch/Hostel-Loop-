/**
 * On-device vision for parcel photos — nothing leaves the device to be "seen".
 *
 *  findSubject(): where the parcel/label is in a frame. The frame is shrunk to ~160px wide,
 *    edge strength is measured (Sobel), and the rows/columns where strong edges are dense mark
 *    the subject. Cheap enough to run several times a second on a tablet.
 *  cropTo(): cuts the photo down to that box (plus a small margin).
 *  readLabel(): reads the text with Tesseract.js (loaded only when first needed) and pulls out a
 *    Member ID such as AG0137 if one is printed on the label.
 */
export type Box = { x: number; y: number; w: number; h: number }; // fractions of the frame (0–1)

const W = 160;
let scratch: HTMLCanvasElement | null = null;

export function findSubject(source: CanvasImageSource, srcW: number, srcH: number): Box | null {
  if (!srcW || !srcH) return null;
  const h = Math.max(1, Math.round((W * srcH) / srcW));
  scratch ??= document.createElement("canvas");
  scratch.width = W;
  scratch.height = h;
  const ctx = scratch.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, W, h);
  const { data } = ctx.getImageData(0, 0, W, h);
  const g = new Float32Array(W * h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114;
  const col = new Float32Array(W);
  const row = new Float32Array(h);
  let total = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const gx = g[i - W + 1] + 2 * g[i + 1] + g[i + W + 1] - g[i - W - 1] - 2 * g[i - 1] - g[i + W - 1];
      const gy = g[i + W - 1] + 2 * g[i + W] + g[i + W + 1] - g[i - W - 1] - 2 * g[i - W] - g[i - W + 1];
      const m = Math.abs(gx) + Math.abs(gy);
      if (m > 90) {
        col[x] += 1;
        row[y] += 1;
        total++;
      }
    }
  }
  if (total < W * h * 0.01) return null; // flat frame (lens covered, blank wall): no subject
  const span = (hist: Float32Array, keep: number) => {
    // Trim the sparse edges on both sides until `keep` of the edge mass remains.
    const sum = hist.reduce((a, b) => a + b, 0);
    let lo = 0;
    let hi = hist.length - 1;
    let cut = 0;
    const limit = (sum * (1 - keep)) / 2;
    while (lo < hi && cut + hist[lo] <= limit) cut += hist[lo++];
    cut = 0;
    while (hi > lo && cut + hist[hi] <= limit) cut += hist[hi--];
    return [lo, hi] as const;
  };
  const [x0, x1] = span(col, 0.9);
  const [y0, y1] = span(row, 0.9);
  const box = { x: x0 / W, y: y0 / h, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / h };
  if (box.w < 0.12 || box.h < 0.12) return null;
  return box;
}

/** Eases a box toward the new reading so the blue frame glides instead of jittering. */
export function smoothBox(prev: Box | null, next: Box | null, k = 0.35): Box | null {
  if (!next) return prev;
  if (!prev) return next;
  return { x: prev.x + (next.x - prev.x) * k, y: prev.y + (next.y - prev.y) * k, w: prev.w + (next.w - prev.w) * k, h: prev.h + (next.h - prev.h) * k };
}

/** Crop to the box with a margin, scaled to ≤1600px, as JPEG. */
export async function cropTo(source: CanvasImageSource, srcW: number, srcH: number, box: Box | null, margin = 0.06): Promise<Blob> {
  const b = box ?? { x: 0, y: 0, w: 1, h: 1 };
  const sx = Math.max(0, (b.x - margin) * srcW);
  const sy = Math.max(0, (b.y - margin) * srcH);
  const sw = Math.min(srcW - sx, (b.w + margin * 2) * srcW);
  const sh = Math.min(srcH - sy, (b.h + margin * 2) * srcH);
  const scale = Math.min(1, 1600 / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  c.getContext("2d")!.drawImage(source, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return new Promise((resolve, reject) => c.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no image"))), "image/jpeg", 0.86));
}

/** Member IDs look like AG0137 (two letters + four digits); OCR often adds a space or swaps O/0. */
export function extractMemberId(text: string): string | null {
  const cleaned = text.toUpperCase().replace(/[|]/g, "I");
  const m = cleaned.match(/\b([A-Z]{2})\s?([0-9O]{4})\b/);
  if (!m) return null;
  return m[1] + m[2].replace(/O/g, "0");
}

type Reader = { recognize: (img: Blob) => Promise<{ data: { text: string } }>; terminate: () => Promise<unknown> };
let reader: Promise<Reader> | null = null;

/** Reads the text on the label (English). The engine loads once, on first use. */
export async function readLabel(image: Blob, onProgress?: (p: number) => void): Promise<{ text: string; memberId: string | null }> {
  reader ??= import("tesseract.js").then(({ createWorker }) =>
    createWorker("eng", 1, {
      logger: (m: { status: string; progress: number }) => {
        if (m.status === "recognizing text") onProgress?.(m.progress);
      },
    }) as unknown as Promise<Reader>,
  );
  const worker = await reader;
  const { data } = await worker.recognize(image);
  const text = data.text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 1)
    .join(" · ")
    .slice(0, 240);
  return { text, memberId: extractMemberId(data.text) };
}
