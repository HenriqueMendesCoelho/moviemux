import { discordDiagnostics } from '../utils/discordDiagnosticsContract';
import api from '~/core/http';
import { rankingIdPattern } from './RankingService';

function endpoint(id: string): string {
  if (!rankingIdPattern.test(id)) throw new Error('Invalid collection');
  return `/movies/collections/${id.toLowerCase()}/integrations`;
}
function configured(data: unknown): boolean {
  if (
    !data ||
    typeof data !== 'object' ||
    Object.keys(data).length !== 2 ||
    !('provider' in data) ||
    data.provider !== 'DISCORD' ||
    !('configured' in data) ||
    typeof data.configured !== 'boolean'
  )
    throw new Error('Invalid integration response');
  return data.configured;
}
export default {
  async diagnostics(id: string, signal?: AbortSignal) {
    const result = await api.get(endpoint(id) + '/discord/diagnostics', { signal });
    if (result.status !== 200) throw new Error('Invalid diagnostics');
    return discordDiagnostics(result.data);
  },
  async list(id: string, signal?: AbortSignal): Promise<boolean> {
    const { status, data } = await api.get(endpoint(id), { signal });
    if (status !== 200 || !Array.isArray(data) || data.length !== 1)
      throw new Error('Invalid integration response');
    return configured(data[0]);
  },
  async configure(id: string, webhookUrl: string): Promise<boolean> {
    const { status, data } = await api.put(endpoint(id) + '/discord', { webhookUrl });
    if (status !== 200 || !configured(data))
      throw new Error('Unconfirmed integration configuration');
    return true;
  },
  async disconnect(id: string): Promise<boolean> {
    const { status, data } = await api.delete(endpoint(id) + '/discord');
    if (status !== 200 || configured(data)) throw new Error('Unconfirmed integration disconnect');
    return false;
  },
};
