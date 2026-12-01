import http from '~/core/http';
import { readAvatarState, validateAvatarFile, type AvatarMime } from './contract';

function confirmed(value: unknown) {
  const state = readAvatarState(value);
  if (!state) throw new Error('Unconfirmed avatar response');
  return state;
}
export const AvatarService = {
  async get() {
    const response = await http.get('/user/avatar');
    if (response.status !== 200) throw new Error('Unconfirmed avatar state');
    return confirmed(response.data);
  },
  async upload(file: File, mime: AvatarMime) {
    const validation = validateAvatarFile(file);
    if ('error' in validation || validation.mime !== mime) throw new Error('Invalid avatar input');
    const response = await http.put('/user/avatar', file, { headers: { 'Content-Type': mime } });
    const result = confirmed(response.data);
    if (response.status !== 200 || !result.enabled || result.avatar_url === null)
      throw new Error('Unconfirmed avatar upload');
    return result;
  },
  async remove() {
    const response = await http.delete('/user/avatar');
    const result = confirmed(response.data);
    if (response.status !== 200 || !result.enabled || result.avatar_url !== null)
      throw new Error('Unconfirmed avatar removal');
    return result;
  },
};
