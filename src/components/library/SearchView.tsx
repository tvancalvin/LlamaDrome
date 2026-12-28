import { SearchX } from 'lucide-react';
import type { Album, Artist, MusicSource, SearchResults, Song } from '../../types';
import type { PlayerControls } from '../../hooks/usePlayer';
import { formatCount } from '../../lib/format';
import { SEARCH_LIMITS } from '../../lib/navidrome';
import {
  AlbumCard,
  ArtistCard,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  TrackTable,
  ViewHeader,
  albumCoverSrc,
  artistCoverSrc,
} from './shared';

interface SearchViewProps {
  api: MusicSource;
  query: string;
  results: SearchResults | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  player: PlayerControls;
  onOpenAlbum: (album: Album) => void;
  onOpenArtist: (artist: Artist) => void;
  onPlayAlbum: (album: Album) => void;
  onToggleStar: (song: Song, index: number) => void;
  onAdd: (song: Song) => void;
  onAddToPlaylist?: (song: Song) => void;
  onOpenSettings: () => void;
}

export function SearchView({
  api,
  query,
  results,
  loading,
  error,
  onRetry,
  player,
  onOpenAlbum,
  onOpenArtist,
  onPlayAlbum,
  onToggleStar,
  onAdd,
  onAddToPlaylist,
  onOpenSettings,
}: SearchViewProps) {
  const total = results ? results.artists.length + results.albums.length + results.songs.length : 0;
  const artistsCapped = Boolean(results && results.artists.length >= SEARCH_LIMITS.artists);
  const albumsCapped = Boolean(results && results.albums.length >= SEARCH_LIMITS.albums);
  const songsCapped = Boolean(results && results.songs.length >= SEARCH_LIMITS.songs);
  const anyCapped = artistsCapped || albumsCapped || songsCapped;
  const countText = (count: number, capped: boolean, singular: string, plural?: string) =>
    `${formatCount(count, singular, plural)}${capped ? '+' : ''}`;

  return (
    <div className="view search-view">
      <ViewHeader
        eyebrow="SEARCH // NAVIDROME"
        title={results && !loading ? `Results for “${query}”` : `Searching for “${query}”`}
        subtitle={
          results && !loading
            ? [
                'Top matches',
                countText(results.artists.length, artistsCapped, 'artist'),
                countText(results.albums.length, albumsCapped, 'album'),
                countText(results.songs.length, songsCapped, 'track'),
              ].join(' · ')
            : 'Looking through artists, albums, and tracks'
        }
      />

      {!loading && results && anyCapped && (
        <p className="search-cap-note">Showing the top matches. Type a more specific search to see more.</p>
      )}

      {loading && <LoadingState label={`SEARCHING FOR “${query.toUpperCase()}”…`} />}

      {!loading && error && (
        <ErrorState message={error} onRetry={onRetry} onOpenSettings={onOpenSettings} />
      )}

      {!loading && !error && results && total === 0 && (
        <EmptyState
          icon={<SearchX size={28} />}
          title="No matches found"
          text={`Nothing in your library matched “${query}”. Try a different title, artist, or album.`}
        />
      )}

      {!loading && !error && results && total > 0 && (
        <>
          {results.artists.length > 0 && (
            <section className="search-section">
              <SectionHeader title="Artists" meta={countText(results.artists.length, artistsCapped, 'match', 'matches')} />
              <div className="artist-grid search-artist-grid">
                {results.artists.map((artist) => (
                  <ArtistCard
                    key={artist.id}
                    artist={artist}
                    coverSrc={artistCoverSrc(api, artist, 320)}
                    onOpen={onOpenArtist}
                  />
                ))}
              </div>
            </section>
          )}

          {results.albums.length > 0 && (
            <section className="search-section">
              <SectionHeader title="Albums" meta={countText(results.albums.length, albumsCapped, 'match', 'matches')} />
              <div className="album-grid">
                {results.albums.map((album) => (
                  <AlbumCard
                    key={album.id}
                    album={album}
                    coverSrc={albumCoverSrc(api, album, 400)}
                    onOpen={onOpenAlbum}
                    onPlay={onPlayAlbum}
                  />
                ))}
              </div>
            </section>
          )}

          {results.songs.length > 0 && (
            <section className="search-section">
              <SectionHeader title="Tracks" meta={countText(results.songs.length, songsCapped, 'match', 'matches')} />
              <TrackTable
                songs={results.songs}
                currentSongId={player.currentSong?.id}
                isPlaying={player.isPlaying}
                onPlay={(index) => player.playSongs(results.songs, index)}
                onToggleStar={onToggleStar}
                onAdd={onAdd}
                onAddToPlaylist={onAddToPlaylist}
                showArtist
                showAlbum
              />
            </section>
          )}
        </>
      )}
    </div>
  );
}
