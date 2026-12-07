/** Deterministic desktop-only enhancement. Never persists or fetches a derivative. */
export const ENHANCED_WIDTH = 1440;
export const ENHANCED_HEIGHT = 810;

export function desktopCoverEligible(viewport: {
  desktop: boolean;
  saveData?: boolean;
  deviceMemory?: number;
}) {
  return (
    viewport.desktop &&
    !viewport.saveData &&
    (viewport.deviceMemory === undefined || viewport.deviceMemory >= 4)
  );
}

function bicubicAxis(inSize: number, outSize: number) {
  const indices = new Int32Array(outSize * 4);
  const weights = new Float32Array(outSize * 4);
  for (let k = 0; k < outSize; k++) {
    const position = ((k + 0.5) * inSize) / outSize - 0.5;
    const centre = Math.floor(position);
    const t = position - centre;
    const square = t * t;
    const cube = square * t;
    const offset = k * 4;
    // Catmull-Rom interpolation with clamped border coordinates.
    weights.set(
      [
        -0.5 * t + square - 0.5 * cube,
        1 - 2.5 * square + 1.5 * cube,
        0.5 * t + 2 * square - 1.5 * cube,
        -0.5 * square + 0.5 * cube,
      ],
      offset,
    );
    for (let i = 0; i < 4; i++)
      indices[offset + i] = Math.max(0, Math.min(inSize - 1, centre + i - 1));
  }
  return { indices, weights };
}

/** Separable cubic resampling. JPEG covers are opaque; output RGBA is bounded. */
export function resampleCoverBicubic(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  outWidth: number,
  outHeight: number,
) {
  if (
    ![width, height, outWidth, outHeight].every(Number.isSafeInteger) ||
    width < 1 ||
    height < 1 ||
    outWidth < width ||
    outHeight < height ||
    outWidth > ENHANCED_WIDTH ||
    outHeight > ENHANCED_HEIGHT ||
    pixels.length !== width * height * 4
  )
    return;
  const x = bicubicAxis(width, outWidth);
  const horizontal = new Uint8ClampedArray(outWidth * height * 4);
  for (let y = 0; y < height; y++) {
    for (let col = 0; col < outWidth; col++) {
      const k = col * 4;
      const base = y * width;
      const dest = (y * outWidth + col) * 4;
      for (let channel = 0; channel < 4; channel++) {
        horizontal[dest + channel] =
          pixels[(base + x.indices[k]!) * 4 + channel]! * x.weights[k]! +
          pixels[(base + x.indices[k + 1]!) * 4 + channel]! * x.weights[k + 1]! +
          pixels[(base + x.indices[k + 2]!) * 4 + channel]! * x.weights[k + 2]! +
          pixels[(base + x.indices[k + 3]!) * 4 + channel]! * x.weights[k + 3]!;
      }
    }
  }
  const y = bicubicAxis(height, outHeight);
  const output = new Uint8ClampedArray(outWidth * outHeight * 4);
  const stride = outWidth * 4;
  for (let row = 0; row < outHeight; row++) {
    const k = row * 4;
    for (let col = 0; col < stride; col++) {
      output[row * stride + col] =
        horizontal[y.indices[k]! * stride + col]! * y.weights[k]! +
        horizontal[y.indices[k + 1]! * stride + col]! * y.weights[k + 1]! +
        horizontal[y.indices[k + 2]! * stride + col]! * y.weights[k + 2]! +
        horizontal[y.indices[k + 3]! * stride + col]! * y.weights[k + 3]!;
    }
  }
  return output;
}
