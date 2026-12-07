import { ENHANCED_HEIGHT, ENHANCED_WIDTH, resampleCoverBicubic } from './enhance';
import { COVER_HEIGHT, COVER_WIDTH, COVER_OUTPUT_LIMIT } from './contract';

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  let bitmap: ImageBitmap | undefined;
  try {
    if (
      !(data instanceof Blob) ||
      data.size > COVER_OUTPUT_LIMIT ||
      typeof OffscreenCanvas !== 'function' ||
      typeof createImageBitmap !== 'function'
    ) {
      self.postMessage(null);
      return;
    }
    bitmap = await createImageBitmap(data);
    if (bitmap.width !== COVER_WIDTH || bitmap.height !== COVER_HEIGHT) {
      self.postMessage(null);
      return;
    }
    const canvas = new OffscreenCanvas(COVER_WIDTH, COVER_HEIGHT);
    const source = canvas.getContext('2d');
    if (!source) throw new Error('Canvas unavailable');
    source.drawImage(bitmap, 0, 0);
    bitmap.close();
    bitmap = undefined;
    const pixels = source.getImageData(0, 0, COVER_WIDTH, COVER_HEIGHT);
    const enhanced = resampleCoverBicubic(
      pixels.data,
      COVER_WIDTH,
      COVER_HEIGHT,
      ENHANCED_WIDTH,
      ENHANCED_HEIGHT,
    );
    if (!enhanced) throw new Error('Invalid dimensions');
    canvas.width = ENHANCED_WIDTH;
    canvas.height = ENHANCED_HEIGHT;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    const result = context.createImageData(ENHANCED_WIDTH, ENHANCED_HEIGHT);
    result.data.set(enhanced);
    context.putImageData(result, 0, 0);
    // A lossless derivative exists only in the current browser scope.
    self.postMessage(await canvas.convertToBlob({ type: 'image/png' }));
  } catch {
    self.postMessage(null);
  } finally {
    bitmap?.close();
  }
};
