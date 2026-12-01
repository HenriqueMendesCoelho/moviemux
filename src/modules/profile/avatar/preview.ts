import { validAvatarDimensions } from './contract';

export type AvatarPreview =
  { kind: 'ready'; blob: Blob } | { kind: 'dimensions' } | { kind: 'unavailable' };
/** Center-square local preview. The original file, not this convenience image,
 * is sent to the authoritative server decoder; GIF preview is a static frame. */
export async function createAvatarPreview(file: File): Promise<AvatarPreview> {
  if (typeof createImageBitmap !== 'function') return { kind: 'unavailable' };
  let image: ImageBitmap | undefined;
  try {
    image = await createImageBitmap(file);
    if (!validAvatarDimensions(image.width, image.height)) return { kind: 'dimensions' };
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { kind: 'unavailable' };
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    const square = Math.min(image.width, image.height);
    ctx.drawImage(
      image,
      (image.width - square) / 2,
      (image.height - square) / 2,
      square,
      square,
      0,
      0,
      256,
      256,
    );
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85),
    );
    return blob ? { kind: 'ready', blob } : { kind: 'unavailable' };
  } catch {
    return { kind: 'unavailable' };
  } finally {
    image?.close();
  }
}
