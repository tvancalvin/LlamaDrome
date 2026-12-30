import type {
  Album,
  AlbumDetail,
  AlbumSort,
  ApiErrorShape,
  ApiParams,
  Artist,
  ArtistDetail,
  ElectronBridge,
  Genre,
  HomeData,
  MusicSource,
  Playlist,
  PlaylistChanges,
  PlaylistDetail,
  RadioStation,
  SearchResults,
  ServerInfo,
  Song,
  StarKind,
} from '../types';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = Record<string, any>;

/** Caps for one search request. SearchView marks counts that reach these caps with a plus. */
export const SEARCH_LIMITS = { artists: 20, albums: 60, songs: 200 } as const;

export class NavidromeError extends Error {
  kind: string;
  code?: number;
  httpStatus?: number;

  constructor(error: ApiErrorShape) {
    super(error.message);
    this.name = 'NavidromeError';
    this.kind = error.kind;
    this.code = error.code;
    this.httpStatus = error.httpStatus;
  }
}

function asArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function mapSong(raw: Raw): Song {
  const track = asNumber(raw.track);
  const discNumber = asNumber(raw.discNumber);
  const year = asNumber(raw.year);
  const bitRate = asNumber(raw.bitRate);
  const playCount = asNumber(raw.playCount);
  const userRating = asNumber(raw.userRating ?? raw.rating);
  const albumId = raw.albumId ? String(raw.albumId) : raw.parent ? String(raw.parent) : undefined;
  const replayGain = raw.replayGain && typeof raw.replayGain === 'object' ? (raw.replayGain as Raw) : {};
  return {
    id: String(raw.id ?? ''),
    title: asString(raw.title, 'Untitled'),
    artist: asString(raw.artist, 'Unknown Artist'),
    album: asString(raw.album, 'Unknown Album'),
    albumId,
    artistId: raw.artistId ? String(raw.artistId) : undefined,
    coverArt: raw.coverArt ? String(raw.coverArt) : undefined,
    duration: asNumber(raw.duration),
    track: track > 0 ? track : undefined,
    discNumber: discNumber > 0 ? discNumber : undefined,
    year: year > 0 ? year : undefined,
    genre: asString(raw.genre) || undefined,
    starred: Boolean(raw.starred),
    bitRate: bitRate > 0 ? bitRate : undefined,
    suffix: asString(raw.suffix) || undefined,
    playCount: playCount > 0 ? playCount : undefined,
    lastPlayed: asString(raw.lastPlayed) || undefined,
    created: asString(raw.created) || undefined,
    userRating: userRating > 0 ? userRating : undefined,
    trackGain: asOptionalNumber(replayGain.trackGain ?? raw.rgTrackGain),
    albumGain: asOptionalNumber(replayGain.albumGain ?? raw.rgAlbumGain),
    trackPeak: asOptionalNumber(replayGain.trackPeak ?? raw.rgTrackPeak),
    albumPeak: asOptionalNumber(replayGain.albumPeak ?? raw.rgAlbumPeak),
  };
}

function mapAlbum(raw: Raw): Album {
  const year = asNumber(raw.year);
  return {
    id: String(raw.id ?? raw.name ?? ''),
    name: asString(raw.name, 'Untitled Album'),
    artist: asString(raw.artist, 'Unknown Artist'),
    artistId: raw.artistId ? String(raw.artistId) : undefined,
    coverArt: raw.coverArt ? String(raw.coverArt) : undefined,
    songCount: asNumber(raw.songCount),
    duration: asNumber(raw.duration),
    year: year > 0 ? year : undefined,
    genre: asString(raw.genre) || undefined,
    starred: Boolean(raw.starred),
    playCount: asNumber(raw.playCount),
    created: asString(raw.created) || undefined,
  };
}

function mapArtist(raw: Raw): Artist {
  return {
    id: String(raw.id ?? raw.name ?? ''),
    name: asString(raw.name, 'Unknown Artist'),
    coverArt: raw.coverArt ? String(raw.coverArt) : undefined,
    albumCount: asNumber(raw.albumCount),
    starred: Boolean(raw.starred),
  };
}

function mapPlaylist(raw: Raw): Playlist {
  return {
    id: String(raw.id ?? ''),
    name: asString(raw.name, 'Untitled Playlist'),
    comment: asString(raw.comment) || undefined,
    owner: asString(raw.owner),
    public: Boolean(raw.public),
    songCount: asNumber(raw.songCount),
    duration: asNumber(raw.duration),
    created: asString(raw.created) || undefined,
    changed: asString(raw.changed) || undefined,
    coverArt: raw.coverArt ? String(raw.coverArt) : undefined,
    readonly: Boolean(raw.readonly),
  };
}

function sortSongsForAlbum(songs: Song[]): Song[] {
  return [...songs].sort((a, b) => {
    const disc = (a.discNumber ?? 1) - (b.discNumber ?? 1);
    if (disc !== 0) return disc;
    const trackA = a.track ?? Number.MAX_SAFE_INTEGER;
    const trackB = b.track ?? Number.MAX_SAFE_INTEGER;
    if (trackA !== trackB) return trackA - trackB;
    return a.title.localeCompare(b.title);
  });
}

export class NavidromeClient implements MusicSource {
  readonly bridge: ElectronBridge;

  constructor(bridge: ElectronBridge) {
    this.bridge = bridge;
  }

  private async call<T = Raw>(endpoint: string, params: ApiParams = {}): Promise<T> {
    const result = await this.bridge.api(endpoint, params);
    if (!result.ok) throw new NavidromeError(result.error);
    return result.data as T;
  }

  async ping(): Promise<ServerInfo> {
    const body = await this.call<Raw>('ping');
    return {
      type: asString(body.type, 'Navidrome'),
      serverVersion: asString(body.serverVersion),
      apiVersion: asString(body.version),
      openSubsonic: Boolean(body.openSubsonic),
    };
  }

  private async albumList(
    type: AlbumSort | 'starred' | 'byGenre',
    offset: number,
    size: number,
    extra: ApiParams = {},
  ): Promise<Album[]> {
    const body = await this.call<Raw>('getAlbumList2', { type, size, offset, ...extra });
    return asArray<Raw>(body.albumList2?.album).map(mapAlbum);
  }

  async getHome(): Promise<HomeData> {
    const [newest, recent, frequent, random, starred, genres, artists] = await Promise.all([
      this.albumList('newest', 0, 12),
      this.albumList('recent', 0, 12),
      this.albumList('frequent', 0, 12),
      this.albumList('random', 0, 12),
      this.albumList('starred', 0, 12).catch(() => [] as Album[]),
      this.getGenres().catch(() => [] as Genre[]),
      this.getArtists().catch(() => [] as Artist[]),
    ]);

    const albumsFromArtists = artists.reduce((sum, artist) => sum + artist.albumCount, 0);
    const songsFromGenres = genres.reduce((sum, genre) => sum + genre.songCount, 0);
    const albumCount = Math.max(
      albumsFromArtists,
      genres.reduce((sum, genre) => sum + genre.albumCount, 0),
      newest.length,
    );

    return {
      newest,
      recent,
      frequent,
      random,
      starred,
      genres,
      stats: {
        albums: albumCount,
        artists: artists.length,
        songs: songsFromGenres,
        genres: genres.length,
      },
    };
  }

  async getAlbums(sort: AlbumSort, offset = 0, limit = 100): Promise<Album[]> {
    return this.albumList(sort, offset, limit);
  }

  async getAlbum(id: string): Promise<AlbumDetail> {
    const body = await this.call<Raw>('getAlbum', { id });
    const raw = body.album;
    if (!raw) throw new NavidromeError({ kind: 'api', code: 70, message: 'That album is no longer in your library.' });
    const album = mapAlbum(raw);
    const songs = sortSongsForAlbum(asArray<Raw>(raw.song).map(mapSong));
    return { ...album, songs };
  }

  async getArtists(): Promise<Artist[]> {
    const body = await this.call<Raw>('getArtists');
    const indexes = asArray<Raw>(body.artists?.index);
    const artists = indexes.flatMap((index) => asArray<Raw>(index.artist).map(mapArtist));
    return artists.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  async getArtist(id: string): Promise<ArtistDetail> {
    const body = await this.call<Raw>('getArtist', { id });
    const raw = body.artist;
    if (!raw) throw new NavidromeError({ kind: 'api', code: 70, message: 'That artist is no longer in your library.' });
    const artist = mapArtist(raw);
    const albums = asArray<Raw>(raw.album)
      .map(mapAlbum)
      .sort((a, b) => {
        const yearDiff = (b.year ?? 0) - (a.year ?? 0);
        return yearDiff !== 0 ? yearDiff : a.name.localeCompare(b.name);
      });
    return { ...artist, albums };
  }

  async getSongs(offset: number, limit: number): Promise<Song[]> {
    const body = await this.call<Raw>('search3', {
      query: '',
      artistCount: 0,
      artistOffset: 0,
      albumCount: 0,
      albumOffset: 0,
      songCount: limit,
      songOffset: offset,
    });
    return asArray<Raw>(body.searchResult3?.song).map(mapSong);
  }

  async getRandomSongs(size = 200): Promise<Song[]> {
    const body = await this.call<Raw>('getRandomSongs', {
      size: Math.max(1, Math.min(500, Math.floor(size))),
    });
    const raw = body.randomSongs && body.randomSongs.song;
    return asArray<Raw>(raw).map(mapSong);
  }

  async getStarred(): Promise<{ albums: Album[]; artists: Artist[]; songs: Song[] }> {
    const body = await this.call<Raw>('getStarred2');
    const starred = body.starred2 ?? {};
    return {
      albums: asArray<Raw>(starred.album).map(mapAlbum),
      artists: asArray<Raw>(starred.artist).map(mapArtist),
      songs: asArray<Raw>(starred.song).map(mapSong),
    };
  }

  async getPlaylists(): Promise<Playlist[]> {
    const body = await this.call<Raw>('getPlaylists');
    return asArray<Raw>(body.playlists?.playlist)
      .map(mapPlaylist)
      .filter((playlist) => playlist.id.length > 0);
  }

  async getPlaylist(id: string): Promise<PlaylistDetail> {
    const body = await this.call<Raw>('getPlaylist', { id });
    const raw = body.playlist;
    if (!raw) throw new NavidromeError({ kind: 'api', code: 70, message: 'That playlist is no longer on your server.' });
    return {
      ...mapPlaylist(raw),
      songs: asArray<Raw>(raw.entry).map(mapSong),
    };
  }

  async createPlaylist(name: string, songIds: string[] = []): Promise<Playlist> {
    const body = await this.call<Raw>('createPlaylist', {
      name,
      songId: songIds.length > 0 ? songIds : undefined,
    });
    return mapPlaylist(body.playlist ?? { name, songCount: songIds.length });
  }

  async updatePlaylist(id: string, changes: PlaylistChanges): Promise<void> {
    const params: ApiParams = {
      playlistId: id,
      name: changes.name,
      comment: changes.comment,
      public: changes.public,
      songIdToAdd: changes.addSongIds && changes.addSongIds.length > 0 ? changes.addSongIds : undefined,
      songIndexToRemove:
        changes.removeIndices && changes.removeIndices.length > 0
          ? changes.removeIndices.map(String)
          : undefined,
    };
    await this.call('updatePlaylist', params);
  }

  async deletePlaylist(id: string): Promise<void> {
    await this.call('deletePlaylist', { id });
  }

  async getGenres(): Promise<Genre[]> {
    const body = await this.call<Raw>('getGenres');
    return asArray<Raw>(body.genres?.genre)
      .map((raw) => ({
        value: asString(raw.value, 'Unknown'),
        songCount: asNumber(raw.songCount),
        albumCount: asNumber(raw.albumCount),
      }))
      .filter((genre) => genre.value.length > 0);
  }

  async getAlbumsByGenre(genre: string, offset = 0, limit = 100): Promise<Album[]> {
    return this.albumList('byGenre', offset, limit, { genre });
  }

  async search(query: string): Promise<SearchResults> {
    const body = await this.call<Raw>('search3', {
      query,
      artistCount: SEARCH_LIMITS.artists,
      artistOffset: 0,
      albumCount: SEARCH_LIMITS.albums,
      albumOffset: 0,
      songCount: SEARCH_LIMITS.songs,
      songOffset: 0,
    });
    const result = body.searchResult3 ?? {};
    return {
      artists: asArray<Raw>(result.artist).map(mapArtist),
      albums: asArray<Raw>(result.album).map(mapAlbum),
      songs: asArray<Raw>(result.song).map(mapSong),
    };
  }

  async getSimilarSongs(id: string, count = 12): Promise<Song[]> {
    const body = await this.call<Raw>('getSimilarSongs2', {
      id,
      count: Math.max(1, Math.min(500, Math.floor(count))),
    });
    const raw = body.similarSongs2 && body.similarSongs2.song;
    return asArray<Raw>(raw).map(mapSong);
  }

  async getRadioStations(): Promise<RadioStation[]> {
    const body = await this.call<Raw>('getInternetRadioStations');
    const raw = body.internetRadioStations && body.internetRadioStations.internetRadioStation;
    return asArray<Raw>(raw)
      .map((item) => ({
        id: String(item.id ?? ''),
        name: asString(item.name, 'Radio station'),
        streamUrl: asString(item.streamUrl),
        homePageUrl: asString(item.homePageUrl) || undefined,
        coverArt: item.coverArt ? String(item.coverArt) : undefined,
      }))
      .filter((station) => station.id.length > 0 && station.streamUrl.length > 0);
  }

  async setStar(kind: StarKind, id: string, starred: boolean): Promise<void> {
    const endpoint = starred ? 'star' : 'unstar';
    const key = kind === 'song' ? 'id' : kind === 'album' ? 'albumId' : 'artistId';
    await this.call(endpoint, { [key]: id });
  }

  scrobble(song: Song, submission: boolean): void {
    const params: ApiParams = submission
      ? { id: song.id, submission: true, time: Date.now() }
      : { id: song.id, submission: false };
    void this.call('scrobble', params).catch(() => undefined);
  }

  getStreamUrl(song: Song): string {
    if (song.radioStationId) {
      return `${this.bridge.mediaBase}/radio?id=${encodeURIComponent(song.radioStationId)}`;
    }
    return `${this.bridge.mediaBase}/stream?id=${encodeURIComponent(song.id)}`;
  }

  getCoverUrl(coverArtId: string | undefined, size = 400): string | undefined {
    if (!coverArtId) return undefined;
    return `${this.bridge.mediaBase}/cover?id=${encodeURIComponent(coverArtId)}&size=${size}`;
  }
}
