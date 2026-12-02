import { COVER_HEIGHT, COVER_INPUT_LIMIT, COVER_WIDTH } from './contract';
export type CoverCrop = { zoom: number; x: number; y: number };
export const initialCoverCrop = (): CoverCrop => ({ zoom: 1, x: 0, y: 0 });
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
export function coverCropGeometry(width: number, height: number, crop: CoverCrop) {
  const zoom = clamp(crop.zoom, 1, 3);
  const cropWidth = Math.min(width, height * (16 / 9)) / zoom;
  const cropHeight = cropWidth * (9 / 16);
  return {
    x: ((width - cropWidth) / 2) * (1 + clamp(crop.x, -1, 1)),
    y: ((height - cropHeight) / 2) * (1 + clamp(crop.y, -1, 1)),
    width: cropWidth,
    height: cropHeight,
  };
}
export function drawCoverCrop(canvas: HTMLCanvasElement, image: ImageBitmap, crop: CoverCrop) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const geometry = coverCropGeometry(image.width, image.height, crop);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, COVER_WIDTH, COVER_HEIGHT);
  ctx.drawImage(
    image,
    geometry.x,
    geometry.y,
    geometry.width,
    geometry.height,
    0,
    0,
    COVER_WIDTH,
    COVER_HEIGHT,
  );
  return true;
}
export async function exportCoverCrop(image: ImageBitmap, crop: CoverCrop) {
  const canvas = document.createElement('canvas');
  canvas.width = COVER_WIDTH;
  canvas.height = COVER_HEIGHT;
  if (!drawCoverCrop(canvas, image, crop)) return undefined;
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.9),
  );
  return blob && blob.type === 'image/jpeg' && blob.size > 0 && blob.size <= COVER_INPUT_LIMIT
    ? new File([blob], 'cover.jpg', { type: 'image/jpeg' })
    : undefined;
}
