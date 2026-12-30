import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ElectronBridge, VisualizerFrame } from '../types';
import type { PlayerControls } from '../hooks/usePlayer';
import { cn, formatTime } from '../lib/format';
import {
  EMPTY_VISUALIZER_FRAME,
  VISUALIZER_MODES,
  type VisualizerMode,
} from '../lib/visualizer';
import { LlamaLogo, TitleBar } from './controls';
import { CoverImage } from './CoverImage';
import { VisualizerCanvas } from './visualizer/VisualizerCanvas';

interface VisualizerWindowProps {
  bridge: ElectronBridge;
  player: PlayerControls;
}

const MODE_STORAGE_KEY = 'winamp.visualizer.mode.v1';

function loadVisualizerMode(): VisualizerMode {
  try {
    const stored = window.localStorage.getItem(MODE_STORAGE_KEY);
    /* The old PEAK mode became the analog VU meter. */
    const normalized = stored === 'peak' ? 'vu' : stored;
    if (normalized && VISUALIZER_MODES.some((item) => item.id === normalized)) {
      return normalized as VisualizerMode;
    }
  } catch {
    /* saved mode is optional */
  }
  return 'spectrum';
}

export function VisualizerWindow({ bridge, player }: VisualizerWindowProps) {
  const [mode, setMode] = useState<VisualizerMode>(loadVisualizerMode);
  const frameRef = useRef<VisualizerFrame | null>(EMPTY_VISUALIZER_FRAME);

  const modeInfo = VISUALIZER_MODES.find((item) => item.id === mode) ?? VISUALIZER_MODES[0];

  useEffect(() => {
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      /* saved mode is optional */
    }
  }, [mode]);

  useEffect(
    () =>
      bridge.onVisualizerFrame((frame) => {
        if (frame && Array.isArray(frame.bands) && Array.isArray(frame.wave)) {
          frameRef.current = frame;
        }
      }),
    [bridge],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

      const match = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
      if (match) {
        const next = VISUALIZER_MODES[Number(match[1]) - 1];
        if (next) {
          event.preventDefault();
          setMode(next.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const track = player.currentSong;
  const total = player.duration > 0 ? player.duration : track?.duration ?? 0;
  const elapsed = Math.min(player.currentTime, total || player.currentTime);
  const subtitle = track
    ? `${track.artist}${total > 0 ? ` · ${formatTime(elapsed)} / ${formatTime(total)}` : ''}`
    : 'Press play in the Player or Library to start the show';
  const albumId = track?.albumId;
  const openAlbum = () => {
    if (albumId) bridge.openAlbumInLibrary(albumId);
  };
  const coverId = track ? track.coverArt ?? track.albumId ?? track.id : undefined;
  const coverSrc =
    coverId && bridge.mediaBase
      ? `${bridge.mediaBase}/cover?id=${encodeURIComponent(coverId)}&size=160`
      : undefined;

  return (
    <div className="solo-window visualizer-solo">
      <section className="window visualizer-window" aria-label="Visualizer">
        <TitleBar
          icon={<LlamaLogo size={16} />}
          title="LLAMADROME VISUALIZER"
          actions={
            <button
              type="button"
              className="win-close-btn"
              onClick={() => bridge.windowControl('close')}
              title="Close visualizer"
              aria-label="Close visualizer"
            >
              <X size={11} />
            </button>
          }
        />

        <div className="visualizer-stage">
          <VisualizerCanvas mode={mode} frameRef={frameRef} />
          <div className="visualizer-scanlines" aria-hidden="true" />

          <div className="visualizer-overlay">
            <div className="viz-top">
              <div
                className={cn('viz-now', albumId && 'viz-now-link')}
                role={albumId ? 'button' : undefined}
                tabIndex={albumId ? 0 : undefined}
                title={albumId ? `Open “${track?.album || track?.title}” in the Library` : undefined}
                onClick={albumId ? openAlbum : undefined}
                onKeyDown={
                  albumId
                    ? (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          event.stopPropagation();
                          openAlbum();
                          event.currentTarget.blur();
                        }
                      }
                    : undefined
                }
              >
                {track && (
                  <CoverImage
                    src={coverSrc}
                    alt={`${track.album || track.title} cover art`}
                    seed={track.albumId ?? track.album ?? track.id}
                    className="viz-now-cover"
                    loading="eager"
                  />
                )}
                <span
                  className={cn('led', player.isPlaying && !player.buffering && 'is-on')}
                  aria-hidden="true"
                />
                <div className="viz-now-text">
                  <span className="viz-now-title">
                    {track ? track.title : 'LLAMADROME VISUALIZER'}
                  </span>
                  <span className="viz-now-sub">{subtitle}</span>
                </div>
              </div>
              <div className="viz-mode-name">
                <span className="viz-mode-led" aria-hidden="true" />
                {modeInfo.name}
              </div>
            </div>

            <div className="viz-bottom">
              <div className="viz-modes" role="group" aria-label="Visualizer mode">
                {VISUALIZER_MODES.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    className={cn('viz-mode-btn', mode === item.id && 'is-active')}
                    aria-pressed={mode === item.id}
                    title={`${item.name} (${index + 1})`}
                    onClick={() => setMode(item.id)}
                  >
                    <span className="viz-mode-key" aria-hidden="true">
                      {index + 1}
                    </span>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
