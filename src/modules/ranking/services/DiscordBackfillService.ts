import api from '~/core/http';
import {
  discordBackfillId,
  discordBackfillPage,
  discordBackfillQuery,
  discordBackfillRequest,
  discordBackfillResult,
  type DiscordBackfillPreview,
  type DiscordBackfillRequest,
} from '../utils/discordBackfillContract';

function path(rankingId: string) {
  return `/movies/collections/${discordBackfillId(rankingId)}/integrations/discord/backfill`;
}

export default {
  async preview(rankingId: string, input: DiscordBackfillPreview, signal?: AbortSignal) {
    const params = discordBackfillQuery(input);
    const { status, data } = await api.get(path(rankingId), { params, signal });
    if (status !== 200) throw new Error('Invalid Discord history preview status');
    return discordBackfillPage(data, params);
  },
  async submit(rankingId: string, input: DiscordBackfillRequest) {
    const request = discordBackfillRequest(input);
    const { status, data } = await api.post(path(rankingId), request);
    if (status !== 202) throw new Error('Unconfirmed Discord history submission');
    return discordBackfillResult(data, request);
  },
};
