import http from '~/core/http';
import { miniProfilePath, readMiniProfile, type MiniProfileReference } from '../contract';

export async function readProfile(ref: MiniProfileReference, signal: AbortSignal) {
  const path = miniProfilePath(ref);
  if (!path) return;
  const result = await http.get(path, { signal });
  return readMiniProfile(result.data);
}
