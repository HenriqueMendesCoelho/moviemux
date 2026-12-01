import { defineStore } from 'pinia';
import { useUserStore } from 'src/core/stores/UserStore';
const requests = new WeakMap<object, number>();
const sessions = new WeakMap<object, string>();
import MovieWatchlistService from '../services/MovieWatchlistService';
import type { WatchlistType } from 'src/core/types/movie-watchlist/WatchlistType';
import { showError } from 'src/core/utils/NotificationUtils';

export const useMovieWatchlistStore = defineStore('MovieWatchlistStore', {
  state: () => {
    return {
      watchlists: [] as WatchlistType[],
      pendingMembership: {} as Record<string, boolean>,
      selectedWatchlist: undefined as WatchlistType | undefined,
    };
  },
  actions: {
    syncScope() {
      const { user } = useUserStore();
      const scope = JSON.stringify([user.id, user.generation, user.isLoged]);
      const previous = sessions.get(this);
      if (previous !== undefined && previous !== scope) {
        requests.set(this, (requests.get(this) || 0) + 1);
        this.watchlists = [];
        this.pendingMembership = {};
        this.selectedWatchlist = undefined;
      }
      sessions.set(this, scope);
    },
    async addMovie(watchlistId: string, tmdbId: number) {
      this.syncScope();
      const user = useUserStore();
      const account = user.user.id;
      const session = user.user;
      const generation = session.generation;
      const target = this.watchlists.find(
        (list) => list.id === watchlistId && list.user.id === account,
      );
      if (
        !user.user.isLoged ||
        !target ||
        this.pendingMembership[watchlistId] ||
        target.movies_wishlists.length >= 100 ||
        target.movies_wishlists.some((movie) => movie.tmdb_id === tmdbId)
      )
        return false;
      this.pendingMembership[watchlistId] = true;
      const current = () =>
        user.user === session &&
        user.user.generation === generation &&
        user.user.id === account &&
        user.user.isLoged;
      try {
        const result = await MovieWatchlistService.addMovieToWatchlist(watchlistId, tmdbId);
        if (!current()) return false;
        if (
          result.id !== watchlistId ||
          result.user?.id !== account ||
          !result.movies_wishlists?.some((movie) => movie.tmdb_id === tmdbId)
        ) {
          throw new Error('Unconfirmed watchlist membership');
        }
        // A list read that began before this confirmed write must not undo it.
        requests.set(this, (requests.get(this) || 0) + 1);
        const index = this.watchlists.findIndex(
          (list) => list.id === watchlistId && list.user.id === account,
        );
        if (index !== -1) this.watchlists[index] = result;
        else this.watchlists.push(result);
        return true;
      } catch (error) {
        if (current()) {
          // Reconcile possible committed-but-unconfirmed writes without retrying the mutation.
          await this.getWatchlists();
        }
        if (!current()) return false;
        throw error;
      } finally {
        if (current()) delete this.pendingMembership[watchlistId];
      }
    },
    async getWatchlists() {
      this.syncScope();
      const user = useUserStore();
      const account = user.user.id;
      const session = user.user;
      const generation = session.generation;
      const version = (requests.get(this) || 0) + 1;
      requests.set(this, version);
      const current = () =>
        requests.get(this) === version &&
        user.user === session &&
        user.user.generation === generation &&
        user.user.isLoged &&
        user.user.id === account;
      if (!user.user.isLoged) {
        this.watchlists = [];
        return false;
      }
      try {
        const result = await MovieWatchlistService.listWatchlists();
        if (!current()) return false;
        this.watchlists = result;
        return true;
      } catch {
        if (current()) showError('library.loadListsFailed');
        return false;
      }
    },
  },
});
