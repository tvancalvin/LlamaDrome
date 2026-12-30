/* Shared data types for the renderer and the Electron bridge. */

export type AlbumSort =
  | 'newest'
  | 'recent'
  | 'frequent'
  | 'random'
  | 'alphabeticalByName'
  | 'alphabeticalByArtist';

export interface Song {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId?: string;
  artistId?: string;
  coverArt?: string;
  duration: number;
  track?: number;
  discNumber?: number;
  year?: number;
  genre?: string;
  starred: boolean;
  bitRate?: number;
  suffix?: string;
  playCount?: number;
  lastPlayed?: string;
  created?: string;
  userRating?: number;
  /* ReplayGain values from Navidrome: gain in dB, peak as a linear sample value. */
  trackGain?: number;
  albumGain?: number;
  trackPeak?: number;
  albumPeak?: number;
  radioStationId?: string;
}

export interface Album {
  id: string;
  name: string;
  artist: string;
  artistId?: string;
  coverArt?: string;
  songCount: number;
  duration: number;
  year?: number;
  genre?: string;
  starred: boolean;
  playCount: number;
  created?: string;
}

export interface AlbumDetail extends Album {
  songs: Song[];
}

export interface Artist {
  id: string;
  name: string;
  coverArt?: string;
  albumCount: number;
  starred: boolean;
}

export interface ArtistDetail extends Artist {
  albums: Album[];
}

export interface Genre {
  value: string;
  songCount: number;
  albumCount: number;
}

export interface SearchResults {
  artists: Artist[];
  albums: Album[];
  songs: Song[];
}

export interface HomeStats {
  albums: number;
  artists: number;
  songs: number;
  genres: number;
}

export interface HomeData {
  newest: Album[];
  recent: Album[];
  frequent: Album[];
  random: Album[];
  starred: Album[];
  genres: Genre[];
  stats: HomeStats;
}

export type StarKind = 'song' | 'album' | 'artist';

export interface Playlist {
  id: string;
  name: string;
  comment?: string;
  owner: string;
  public: boolean;
  songCount: number;
  duration: number;
  created?: string;
  changed?: string;
  coverArt?: string;
  readonly?: boolean;
}

export interface PlaylistDetail extends Playlist {
  songs: Song[];
}

export interface RadioStation {
  id: string;
  name: string;
  streamUrl: string;
  homePageUrl?: string;
  coverArt?: string;
}

export interface PlaylistChanges {
  name?: string;
  comment?: string;
  public?: boolean;
  addSongIds?: string[];
  removeIndices?: number[];
}

export interface MusicSource {
  getHome(): Promise<HomeData>;
  getAlbums(sort: AlbumSort, offset?: number, limit?: number): Promise<Album[]>;
  getAlbum(id: string): Promise<AlbumDetail>;
  getArtists(): Promise<Artist[]>;
  getArtist(id: string): Promise<ArtistDetail>;
  getSongs(offset: number, limit: number): Promise<Song[]>;
  getRandomSongs(size?: number): Promise<Song[]>;
  getStarred(): Promise<{ albums: Album[]; artists: Artist[]; songs: Song[] }>;
  getPlaylists(): Promise<Playlist[]>;
  getPlaylist(id: string): Promise<PlaylistDetail>;
  createPlaylist(name: string, songIds?: string[]): Promise<Playlist>;
  updatePlaylist(id: string, changes: PlaylistChanges): Promise<void>;
  deletePlaylist(id: string): Promise<void>;
  getGenres(): Promise<Genre[]>;
  getAlbumsByGenre(genre: string, offset?: number, limit?: number): Promise<Album[]>;
  search(query: string): Promise<SearchResults>;
  getSimilarSongs(id: string, count?: number): Promise<Song[]>;
  getRadioStations(): Promise<RadioStation[]>;
  setStar(kind: StarKind, id: string, starred: boolean): Promise<void>;
  scrobble(song: Song, submission: boolean): void;
  getStreamUrl(song: Song): string;
  getCoverUrl(coverArtId: string | undefined, size?: number): string | undefined;
}

/* ------------------------------------------------------------------ */
/* Electron bridge                                                     */
/* ------------------------------------------------------------------ */

export type WindowAction = 'minimize' | 'maximize' | 'close';
export type AuxWindowRole = 'library' | 'playlist' | 'visualizer';
export type WindowRole = 'player' | AuxWindowRole;

export interface ConnectInput {
  url: string;
  username: string;
  password: string;
  remember: boolean;
}

export interface PublicAuth {
  url: string;
  username: string;
  remember: boolean;
  /* Stays the same when a server redirect changes the URL. */
  sessionId: string;
}

export interface ServerInfo {
  type: string;
  serverVersion: string;
  apiVersion: string;
  openSubsonic: boolean;
}

export interface ApiErrorShape {
  kind: string;
  message: string;
  code?: number;
  httpStatus?: number;
}

export type ApiResult<T = unknown> = { ok: true; data: T } | { ok: false; error: ApiErrorShape };

export type ConnectResult =
  | { ok: true; auth: PublicAuth; info: ServerInfo }
  | { ok: false; error: ApiErrorShape };

export type RestoreResult = { ok: true; auth: PublicAuth | null; info: ServerInfo | null };

export type ApiParams = Record<string, string | number | boolean | undefined | null | string[]>;

export type RepeatMode = 'off' | 'all' | 'one';
export type ReplayGainMode = 'off' | 'track' | 'album';
export type EqPresetName =
  | 'Flat'
  | 'Acoustic'
  | 'Bass Boost'
  | 'Classical'
  | 'Club'
  | 'Dance'
  | 'Electronic'
  | 'Hip-Hop'
  | 'Jazz'
  | 'Metal'
  | 'Podcast'
  | 'Pop'
  | 'Reggae'
  | 'Rock'
  | 'Treble'
  | 'Vocal';

export interface PlayerSnapshot {
  queue: Song[];
  index: number;
  isPlaying: boolean;
  buffering: boolean;
  currentTime: number;
  duration: number;
  error: string | null;
  volume: number;
  muted: boolean;
  balance: number;
  shuffle: boolean;
  repeat: RepeatMode;
  eqEnabled: boolean;
  eqOpen: boolean;
  eqGains: number[];
  preamp: number;
  preset: EqPresetName | 'Custom';
  replayGainMode: ReplayGainMode;
  playlistOpen: boolean;
  libraryOpen: boolean;
  visualizerOpen: boolean;
  autoDj: boolean;
  crossfadeSeconds: number;
}

export type VisualizerFrame = {
  bands: number[];
  wave: number[];
  /** Peak level for each channel, mapped from -42 dB to 0 dB. */
  left: number;
  right: number;
  /** RMS level for each channel, mapped from -42 dB to 0 dB. */
  leftRms: number;
  rightRms: number;
  active: boolean;
};

export type PlayerStateMessage =
  | { kind: 'full'; state: PlayerSnapshot }
  | { kind: 'time'; currentTime: number; duration: number };

export type PlayerCommand =
  | { type: 'playSongs'; songs: Song[]; startIndex?: number }
  | { type: 'playAt'; index: number }
  | { type: 'addToQueue'; songs: Song[] }
  | { type: 'randomizeQueue' }
  | { type: 'removeIndices'; indices: number[] }
  | { type: 'clearQueue' }
  | { type: 'togglePlay' }
  | { type: 'playPauseOrMix' }
  | { type: 'pauseIfPlaying' }
  | { type: 'stop' }
  | { type: 'playNext'; auto?: boolean }
  | { type: 'nextOrMix' }
  | { type: 'ejectMix' }
  | { type: 'previous' }
  | { type: 'seek'; seconds: number }
  | { type: 'seekBy'; delta: number }
  | { type: 'setVolume'; value: number }
  | { type: 'setBalance'; value: number }
  | { type: 'toggleMute' }
  | { type: 'toggleShuffle' }
  | { type: 'setShuffle'; value: boolean }
  | { type: 'cycleRepeat' }
  | { type: 'setRepeat'; value: RepeatMode }
  | { type: 'toggleAutoDj' }
  | { type: 'cycleCrossfade' }
  | { type: 'setEqEnabled'; value: boolean }
  | { type: 'toggleEq' }
  | { type: 'setEqOpen'; value: boolean }
  | { type: 'setEqGain'; bandIndex: number; value: number }
  | { type: 'setPreamp'; value: number }
  | { type: 'applyPreset'; name: EqPresetName }
  | { type: 'resetEq' }
  | { type: 'setReplayGainMode'; value: ReplayGainMode }
  | { type: 'setPlaylistOpen'; value: boolean }
  | { type: 'setLibraryOpen'; value: boolean }
  | { type: 'setVisualizerOpen'; value: boolean };

export interface AuthChangedPayload {
  auth: PublicAuth | null;
  info: ServerInfo | null;
}

export interface ElectronBridge {
  platform: string;
  mediaBase: string;
  initialAuth: PublicAuth | null;
  initialInfo: ServerInfo | null;
  connect(input: ConnectInput): Promise<ConnectResult>;
  restore(): Promise<RestoreResult>;
  disconnect(): Promise<{ ok: boolean }>;
  api(endpoint: string, params?: ApiParams): Promise<ApiResult>;
  windowControl(action: WindowAction): void;
  onMaximizeChange(callback: (maximized: boolean) => void): () => void;
  onAuthChanged(callback: (payload: AuthChangedPayload) => void): () => void;
  focusWindow(role: AuxWindowRole): void;
  openAlbumInLibrary(albumId: string): void;
  onOpenAlbum(callback: (albumId: string) => void): () => void;
  takePendingAlbum(): string | null;
  publishPlayerState(message: PlayerStateMessage): void;
  getPlayerState(): Promise<{ state: PlayerSnapshot | null }>;
  onPlayerState(callback: (message: PlayerStateMessage) => void): () => void;
  sendPlayerCommand(command: PlayerCommand): void;
  onPlayerCommand(callback: (command: PlayerCommand) => void): () => void;
  publishVisualizerFrame(frame: VisualizerFrame): void;
  onVisualizerFrame(callback: (frame: VisualizerFrame) => void): () => void;
}
