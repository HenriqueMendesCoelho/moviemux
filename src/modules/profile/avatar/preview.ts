import { AVATAR_INPUT_LIMIT, validAvatarDimensions } from './contract';

export type AvatarPreview =
  { kind: 'ready'; image: ImageBitmap } | { kind: 'dimensions' } | { kind: 'unavailable' };
export type AvatarCrop = { zoom: number; x: number; y: number };
export const defaultAvatarCrop = (): AvatarCrop => ({ zoom: 1, x: 0, y: 0 });
const unit = (n: number) => Math.max(-1, Math.min(1, n));
export function cropGeometry(width: number, height: number, crop: AvatarCrop) {
  const zoom = Math.max(1, Math.min(3, crop.zoom));
  const size = Math.min(width, height) / zoom;
  const x = ((width - size) / 2) * (1 + unit(crop.x));
  const y = ((height - size) / 2) * (1 + unit(crop.y));
  return { x, y, size };
}
export function drawAvatarCrop(canvas: HTMLCanvasElement, image: ImageBitmap, crop: AvatarCrop) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const { x, y, size } = cropGeometry(image.width, image.height, crop);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 256);
  ctx.drawImage(image, x, y, size, size, 0, 0, 256, 256);
  return true;
}
export async function createAvatarPreview(file: File): Promise<AvatarPreview> {
  if (typeof createImageBitmap !== 'function') return { kind: 'unavailable' };
  let image: ImageBitmap | undefined;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    if (!validAvatarDimensions(image.width, image.height)) {
      image.close();
      return { kind: 'dimensions' };
    }
    return { kind: 'ready', image };
  } catch {
    image?.close();
    return { kind: 'unavailable' };
  }
}
export async function exportAvatarCrop(
  image: ImageBitmap,
  crop: AvatarCrop,
): Promise<File | undefined> {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    if (!drawAvatarCrop(canvas, image, crop)) return;
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.9),
    );
    if (!blob || blob.type !== 'image/jpeg' || !blob.size || blob.size > AVATAR_INPUT_LIMIT) return;
    return new File([blob], 'avatar.jpg', { type: 'image/jpeg' });
  } catch {
    return;
  }
}
