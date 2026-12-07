import type { PurchaseAttachment } from '../types';
import { uploadAttachment } from '../api/sync';

const MAX_PDF_BYTES = 8 * 1024 * 1024;

const readDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

/** Shrink a photo of a challan to a readable JPEG (long side 1800px). */
async function compressImage(file: File): Promise<string> {
  const src = await readDataUrl(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = src;
  });
  const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return src;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.72);
}

/**
 * Prepare and upload a challan copy (photo or PDF).
 * Returns the stored reference; when the server can't be reached the file is
 * kept inline (dataUrl) so nothing is lost.
 */
export async function prepareChallan(file: File): Promise<PurchaseAttachment> {
  const isPdf = file.type === 'application/pdf';
  if (!isPdf && !file.type.startsWith('image/')) throw new Error('Choose a photo or a PDF of the challan.');
  if (isPdf && file.size > MAX_PDF_BYTES) throw new Error('That PDF is over 8 MB. Choose a smaller file or a photo.');
  const dataUrl = isPdf ? await readDataUrl(file) : await compressImage(file);
  const mime = isPdf ? 'application/pdf' : 'image/jpeg';
  const size = Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 0.75);
  const uploaded = await uploadAttachment(file.name, dataUrl);
  if (uploaded) return { id: uploaded.id, name: file.name, mime, size: uploaded.size };
  return { name: file.name, mime, size, dataUrl };
}
