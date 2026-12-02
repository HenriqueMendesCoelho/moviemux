import http from '~/core/http';
import { coverPath, coverState, type CoverKind } from './contract';

function confirmed(value: unknown) {
  const result = coverState(value);
  if (!result) throw new Error('Unconfirmed cover state');
  return result;
}
export const CoverService = {
  async get(kind: CoverKind, id: string, signal?: AbortSignal) {
    const response = await http.get(coverPath(kind, id), { signal });
    if (response.status !== 200) throw new Error('Unconfirmed cover state');
    return confirmed(response.data);
  },
  async save(kind: CoverKind, id: string, file: File) {
    const response = await http.put(coverPath(kind, id), file, {
      headers: { 'Content-Type': 'image/jpeg' },
    });
    const result = confirmed(response.data);
    if (response.status !== 200 || !result.enabled || result.version === null)
      throw new Error('Unconfirmed cover save');
    return result;
  },
  async remove(kind: CoverKind, id: string) {
    const response = await http.delete(coverPath(kind, id));
    const result = confirmed(response.data);
    if (response.status !== 200 || !result.enabled || result.version !== null)
      throw new Error('Unconfirmed cover removal');
    return result;
  },
};
