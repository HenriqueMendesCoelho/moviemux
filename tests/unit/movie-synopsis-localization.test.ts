import { describe, expect, it } from 'vitest';
import { localizedMovieSynopsis, movieSynopsis } from '../../src/core/i18n/movieSynopsis';
import { libraryDetail } from '../../src/modules/ranking/utils/collectionLibraryContract';
import { legacyMovieWritePayload } from '../../src/modules/movie/services/MovieService';

const id = '11111111-1111-4111-8111-111111111111';
describe('bilingual movie synopsis', () => {
  it('prefers the requested locale without altering the legacy field', () => {
    const movie = {
      description: 'Legado',
      description_pt_br: 'Português',
      description_en: 'English',
    };
    expect(movieSynopsis(movie, 'en')).toBe('English');
    expect(movieSynopsis(movie, 'pt-BR')).toBe('Português');
    expect(movie.description).toBe('Legado');
  });

  it('chooses only nonblank available metadata and handles old responses', () => {
    expect(movieSynopsis({ description: 'Legado' }, 'en')).toBe('Legado');
    expect(movieSynopsis({ description_en: '   ', description_pt_br: 'Português' }, 'en')).toBe(
      'Português',
    );
    expect(movieSynopsis({ description_en: 'English', description_pt_br: null }, 'pt-BR')).toBe(
      'English',
    );
    expect(movieSynopsis({ description: '\n', description_en: null }, 'en')).toBeUndefined();
    expect(movieSynopsis(undefined, 'en')).toBeUndefined();
    expect(localizedMovieSynopsis({ description_en: {}, description_pt_br: null })).toEqual({
      description_pt_br: null,
    });
    expect(localizedMovieSynopsis({ description: 'Legado' })).toEqual({});
  });

  it('preserves optional translations in collection detail without changing contextual notes', () => {
    const source = {
      film: {
        entry_id: id,
        movie_id: id,
        tmdb_id: 12,
        original_title: 'Original',
        english_title: 'Film',
        portuguese_title: 'Filme',
        url_image: null,
        release_date: null,
        runtime: null,
        created_at: '2026-01-01T00:00:00Z',
        rating_total: '0',
        rating_votes: '0',
        partial: false,
        round_count: 0,
      },
      description: 'Legado',
      director: null,
      imdb_id: null,
      portuguese_url_trailer: null,
      english_url_trailer: null,
      genres: [],
      repeat_rounds_enabled: false,
      latest_round: null,
      entry_description: 'Comentário pessoal',
    };
    expect(libraryDetail(source, id)).not.toHaveProperty('description_en');
    const detail = libraryDetail({ ...source, description_pt_br: 'PT', description_en: 'EN' }, id);
    expect(movieSynopsis(detail, 'en')).toBe('EN');
    expect(detail.entry_description).toBe('Comentário pessoal');
    expect(libraryDetail({ ...source, description_en: 42 }, id)).not.toHaveProperty(
      'description_en',
    );
  });

  it('never submits optional display fields in legacy write payloads', () => {
    const draft = {
      id,
      description: 'Escrito pelo administrador',
      description_pt_br: 'PT',
      description_en: 'EN',
    };
    expect(legacyMovieWritePayload(draft)).toEqual({
      id,
      description: 'Escrito pelo administrador',
    });
    expect(draft.description_en).toBe('EN');
  });
});
