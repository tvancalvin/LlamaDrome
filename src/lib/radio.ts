import type { RadioStation, Song } from '../types';

/* Turn a Navidrome radio station into a queue entry the player can stream. */
export function radioStationToSong(station: RadioStation): Song {
  return {
    id: `radio:${station.id}`,
    radioStationId: station.id,
    title: station.name,
    artist: 'Internet Radio',
    album: station.name,
    coverArt: station.coverArt,
    duration: 0,
    starred: false,
    suffix: 'RADIO',
  };
}
