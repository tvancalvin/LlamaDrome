import { useEffect, useRef, useState } from 'react';
import { Minus, Server, Volume2, VolumeX, X } from 'lucide-react';
import type { PlayerController, RepeatMode } from '../hooks/usePlayer';
import { cn, formatTime, pad2 } from '../lib/format';
import { LlamaLogo, RetroSlider, SegmentDisplay, TitleBar } from './controls';
import { EqualizerPanel } from './EqualizerPanel';
import { Visualizer } from './Visualizer';

interface PlayerWindowProps {
  player: PlayerController;
  onOpenSettings: () => void;
  onPlayPause: () => void;
  onNext: () => void;
  onEject: () => void;
}

function IconPrev() {
  return (
    <svg viewBox="0 0 20 16" width="18" height="15" aria-hidden="true">
      <rect x="2" y="2" width="2.4" height="12" fill="currentColor" />
      <path d="M18 2.2 L7.4 8 L18 13.8 Z" fill="currentColor" />
      <path d="M11.4 2.2 L2.8 8 L11.4 13.8 Z" fill="currentColor" />
    </svg>
  );
}

function IconNext() {
  return (
    <svg viewBox="0 0 20 16" width="18" height="15" aria-hidden="true">
      <rect x="15.6" y="2" width="2.4" height="12" fill="currentColor" />
      <path d="M2 2.2 L12.6 8 L2 13.8 Z" fill="currentColor" />
      <path d="M8.6 2.2 L17.2 8 L8.6 13.8 Z" fill="currentColor" />
    </svg>
  );
}

function IconPlay() {
  return (
    <svg viewBox="0 0 18 16" width="17" height="15" aria-hidden="true">
      <path d="M4 1.6 L16 8 L4 14.4 Z" fill="currentColor" />
    </svg>
  );
}

function IconPause() {
  return (
    <svg viewBox="0 0 18 16" width="17" height="15" aria-hidden="true">
      <rect x="4" y="2" width="3.6" height="12" fill="currentColor" />
      <rect x="10.4" y="2" width="3.6" height="12" fill="currentColor" />
    </svg>
  );
}

function IconStop() {
  return (
    <svg viewBox="0 0 18 16" width="16" height="15" aria-hidden="true">
      <rect x="3.5" y="2.5" width="11" height="11" fill="currentColor" />
    </svg>
  );
}

function IconEject() {
  return (
    <svg viewBox="0 0 20 16" width="18" height="15" aria-hidden="true">
      <path d="M10 2 L17.2 9.6 L2.8 9.6 Z" fill="currentColor" />
      <rect x="2.6" y="11.4" width="14.8" height="2.4" fill="currentColor" />
    </svg>
  );
}

interface MarqueeProps {
  text: string;
  onActivate?: () => void;
  activateLabel?: string;
}

function Marquee({ text, onActivate, activateLabel }: MarqueeProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    const check = () => {
      const wrap = wrapRef.current;
      const node = textRef.current;
      if (!wrap || !node) return;
      setOverflow(node.scrollWidth > wrap.clientWidth + 2);
    };
    check();
    const observer = new ResizeObserver(check);
    if (wrapRef.current) observer.observe(wrapRef.current);
    let cancelled = false;
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) check();
      });
    }
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [text]);

  return (
    <div
      ref={wrapRef}
      className={cn('lcd-marquee', onActivate && 'is-link')}
      aria-live="polite"
      aria-atomic="true"
      role={onActivate ? 'button' : undefined}
      tabIndex={onActivate ? 0 : undefined}
      title={onActivate ? activateLabel : undefined}
      onClick={onActivate}
      onKeyDown={
        onActivate
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                onActivate();
                event.currentTarget.blur();
              }
            }
          : undefined
      }
    >
      <div className={cn('lcd-marquee-inner', overflow && 'is-scrolling')}>
        <span ref={textRef} className="lcd-marquee-text">
          {text}
        </span>
        {overflow && (
          <span className="lcd-marquee-text" aria-hidden="true">
            {text}
          </span>
        )}
      </div>
    </div>
  );
}

function repeatTitle(repeat: RepeatMode): string {
  if (repeat === 'off') return 'Repeat: off. Click for repeat all.';
  if (repeat === 'all') return 'Repeat: all tracks. Click for repeat one.';
  return 'Repeat: this track. Click to turn repeat off.';
}

export function PlayerWindow({
  player,
  onOpenSettings,
  onPlayPause,
  onNext,
  onEject,
}: PlayerWindowProps) {
  const {
    currentSong,
    currentTime,
    duration,
    isPlaying,
    buffering,
    error,
    queue,
    index,
    volume,
    muted,
    balance,
    shuffle,
    repeat,
    autoDj,
    crossfadeSeconds,
    eqEnabled,
    eqOpen,
    playlistOpen,
    libraryOpen,
    visualizerOpen,
  } = player;

  const isRadio = Boolean(currentSong?.radioStationId);
  const totalSeconds = isRadio ? 0 : duration > 0 ? duration : currentSong?.duration ?? 0;
  const displayTime = currentSong && !isRadio ? Math.min(currentTime, totalSeconds || currentTime) : 0;
  const trackNumber = currentSong ? pad2(index + 1) : '--';

  let statusLabel = 'READY';
  let statusTone: 'idle' | 'error' | 'busy' | 'playing' | 'paused' | 'stopped' = 'idle';
  if (error) {
    statusLabel = 'ERROR';
    statusTone = 'error';
  } else if (buffering && currentSong) {
    statusLabel = 'BUFFERING';
    statusTone = 'busy';
  } else if (isPlaying) {
    statusLabel = 'PLAYING';
    statusTone = 'playing';
  } else if (currentSong) {
    if (currentTime > 0) {
      statusLabel = 'PAUSED';
      statusTone = 'paused';
    } else {
      statusLabel = 'STOPPED';
      statusTone = 'stopped';
    }
  }

  const titleText = error
    ? `!! ${error}`
    : currentSong
      ? `${currentSong.artist} - ${currentSong.title}`
      : queue.length > 0
        ? 'PRESS PLAY TO START THE PLAYLIST'
        : 'LLAMADROME READY - PICK A TRACK FROM THE LIBRARY';

  const albumId = currentSong?.albumId;
  const openAlbum = () => {
    if (albumId) window.winamp?.openAlbumInLibrary(albumId);
  };

  const bitrateText = currentSong?.bitRate ? `${Math.round(currentSong.bitRate)}` : '---';
  const codecText = currentSong?.suffix ? currentSong.suffix.toUpperCase() : 'AUDIO';
  const indicatorPlaying = statusTone === 'playing';
  const indicatorPaused = statusTone === 'paused';
  const stereoOn = Boolean(currentSong) && statusTone !== 'error';

  return (
    <section className="window player-window" aria-label="LlamaDrome player">
      <TitleBar
        icon={<LlamaLogo size={16} />}
        title="LLAMADROME"
        actions={
          <>
            <button
              type="button"
              className="win-title-btn"
              onClick={onOpenSettings}
              title="Server settings"
              aria-label="Server settings"
            >
              <Server size={11} />
            </button>
            <button
              type="button"
              className="win-title-btn"
              onClick={() => window.winamp?.windowControl('minimize')}
              title="Minimize"
              aria-label="Minimize window"
            >
              <Minus size={11} />
            </button>
            <button
              type="button"
              className="win-close-btn"
              onClick={() => window.winamp?.windowControl('close')}
              title="Close"
              aria-label="Close window"
            >
              <X size={11} />
            </button>
          </>
        }
      />

      <div className="player-body">
        <div className="lcd-panel">
          <div className="lcd-left">
            <div className="lcd-time-row">
              <span
                className={cn(
                  'lcd-play-indicator',
                  indicatorPlaying && 'is-active',
                  indicatorPaused && 'is-paused',
                )}
                aria-hidden="true"
              >
                {indicatorPaused ? <IconPause /> : <IconPlay />}
              </span>
              <SegmentDisplay seconds={displayTime} colonBlink={isPlaying && !buffering} dim={!currentSong} />
            </div>
            <div className="lcd-viz">
              <Visualizer analyserRef={player.analyserRef} active={isPlaying && !buffering} />
            </div>
          </div>

          <div className="lcd-right">
            <div className="lcd-track-row">
              <span className="lcd-trackno" title="Track number in playlist">
                {trackNumber}
              </span>
              <Marquee
                text={titleText}
                onActivate={albumId ? openAlbum : undefined}
                activateLabel={
                  albumId ? `Open “${currentSong.album || currentSong.title}” in the Library` : undefined
                }
              />
            </div>

            <div className="lcd-format-row">
              <span className="lcd-value">{bitrateText}</span>
              <span className="lcd-unit">KBPS</span>
              <span className="lcd-value lcd-codec">{codecText}</span>
              <span className="lcd-unit">STEREO</span>
              <span className={cn('lcd-stereo-led', stereoOn && 'is-on')} aria-hidden="true" />
            </div>

            <div className="lcd-seek">
              <RetroSlider
                className="seek-slider"
                value={currentSong && !isRadio ? displayTime : 0}
                min={0}
                max={totalSeconds > 0 ? totalSeconds : 1}
                step={1}
                keyStep={5}
                onChange={player.seek}
                disabled={!currentSong || isRadio}
                ariaLabel="Seek position"
                ariaValueText={isRadio ? 'Live stream' : `${formatTime(displayTime)} of ${formatTime(totalSeconds)}`}
              />
            </div>

            <div className="lcd-seek-times">
              <span className="lcd-seek-status">{statusLabel}</span>
              <span className="lcd-seek-total">
                {isRadio ? 'LIVE' : currentSong && totalSeconds > 0 ? formatTime(totalSeconds) : '0:00'}
              </span>
            </div>
          </div>
        </div>

        <div className="transport-row" role="group" aria-label="Playback controls">
          <button
            type="button"
            className="transport-btn"
            onClick={player.previous}
            title="Previous track (Z)"
            aria-label="Previous track"
          >
            <IconPrev />
          </button>
          <button
            type="button"
            className={cn('transport-btn', isPlaying && 'is-active')}
            onClick={onPlayPause}
            title="Play (X or Space)"
            aria-label="Play"
          >
            <IconPlay />
          </button>
          <button
            type="button"
            className={cn('transport-btn', currentSong && !isPlaying && !error && 'is-ready')}
            onClick={() => {
              if (player.isPlaying) player.togglePlay();
            }}
            title="Pause (C)"
            aria-label="Pause"
          >
            <IconPause />
          </button>
          <button
            type="button"
            className="transport-btn"
            onClick={player.stop}
            title="Stop (V)"
            aria-label="Stop"
          >
            <IconStop />
          </button>
          <button
            type="button"
            className="transport-btn"
            onClick={onNext}
            title="Next track (B)"
            aria-label="Next track"
          >
            <IconNext />
          </button>
          <button
            type="button"
            className="transport-btn eject-btn"
            onClick={onEject}
            title="Eject: load a fresh Auto DJ mix"
            aria-label="Load a fresh Auto DJ mix"
          >
            <IconEject />
          </button>
        </div>

        <div className="player-lower">
          <div className="toggle-bank" role="group" aria-label="Playback mode">
            <button
              type="button"
              className={cn('lcd-btn', shuffle && 'is-on')}
              onClick={player.toggleShuffle}
              aria-pressed={shuffle}
              title="Shuffle tracks"
            >
              <span className={cn('led', shuffle && 'is-on')} aria-hidden="true" />
              SHUFFLE
            </button>
            <button
              type="button"
              className={cn('lcd-btn', repeat !== 'off' && 'is-on', repeat === 'one' && 'is-one')}
              onClick={player.cycleRepeat}
              aria-pressed={repeat !== 'off'}
              title={repeatTitle(repeat)}
            >
              <span className={cn('led', repeat !== 'off' && 'is-on', repeat === 'one' && 'is-amber')} aria-hidden="true" />
              {repeat === 'one' ? 'REP 1' : 'REPEAT'}
            </button>
            <button
              type="button"
              className={cn('lcd-btn', autoDj && 'is-on')}
              onClick={player.toggleAutoDj}
              aria-pressed={autoDj}
              title="Auto DJ: when the queue ends, add similar tracks from Navidrome. Off for radio and repeat one."
            >
              <span className={cn('led', autoDj && 'is-on')} aria-hidden="true" />
              AUTO DJ
            </button>
            <button
              type="button"
              className={cn('lcd-btn', crossfadeSeconds > 0 && 'is-on')}
              onClick={player.cycleCrossfade}
              title={
                crossfadeSeconds > 0
                  ? `Crossfade: ${crossfadeSeconds} seconds between tracks. Click to change.`
                  : 'Crossfade: off. Tracks change gaplessly. Click to set a crossfade.'
              }
            >
              <span className={cn('led', crossfadeSeconds > 0 && 'is-on')} aria-hidden="true" />
              {crossfadeSeconds > 0 ? `XFADE ${crossfadeSeconds}S` : 'XFADE OFF'}
            </button>
          </div>

          <div className="slider-bank">
            <div className="mini-slider-row">
              <span className="mini-label">VOL</span>
              <RetroSlider
                className="mini-slider"
                value={muted ? 0 : volume}
                min={0}
                max={1}
                step={0.01}
                keyStep={0.05}
                onChange={player.setVolume}
                ariaLabel="Volume"
                ariaValueText={muted ? 'Muted' : `${Math.round(volume * 100)} percent`}
              />
              <button
                type="button"
                className={cn('mute-btn', muted && 'is-on')}
                onClick={player.toggleMute}
                title={muted ? 'Unmute' : 'Mute'}
                aria-label={muted ? 'Unmute' : 'Mute'}
                aria-pressed={muted}
              >
                {muted || volume === 0 ? <VolumeX size={12} /> : <Volume2 size={12} />}
              </button>
            </div>
            <div className="mini-slider-row">
              <span className="mini-label">BAL</span>
              <RetroSlider
                className="mini-slider"
                value={balance}
                min={-1}
                max={1}
                step={0.02}
                keyStep={0.1}
                onChange={player.setBalance}
                ariaLabel="Balance"
                ariaValueText={
                  Math.abs(balance) < 0.02
                    ? 'Center'
                    : `${Math.round(Math.abs(balance) * 100)} percent ${balance < 0 ? 'left' : 'right'}`
                }
              />
              <span className="mini-label mini-value">{balance === 0 ? 'C' : balance < 0 ? 'L' : 'R'}</span>
            </div>
          </div>

          <div className="mode-bank" role="group" aria-label="Player windows">
            <button
              type="button"
              className={cn('lcd-btn', eqOpen && 'is-open', eqEnabled && 'is-on')}
              onClick={() => player.setEqOpen(!eqOpen)}
              aria-expanded={eqOpen}
              aria-controls="equalizer-panel"
              title={eqOpen ? 'Hide equalizer' : 'Show equalizer'}
            >
              <span className={cn('led', eqEnabled && 'is-on')} aria-hidden="true" />
              EQ
            </button>
            <button
              type="button"
              className={cn('lcd-btn', playlistOpen && 'is-open', playlistOpen && 'is-on')}
              onClick={() => player.setPlaylistOpen(!playlistOpen)}
              aria-pressed={playlistOpen}
              title={playlistOpen ? 'Hide playlist window' : 'Show playlist window'}
            >
              <span className={cn('led', playlistOpen && 'is-on')} aria-hidden="true" />
              PL
            </button>
            <button
              type="button"
              className={cn('lcd-btn', libraryOpen && 'is-open', libraryOpen && 'is-on')}
              onClick={() => player.setLibraryOpen(!libraryOpen)}
              aria-pressed={libraryOpen}
              title={libraryOpen ? 'Hide library window' : 'Show library window'}
            >
              <span className={cn('led', libraryOpen && 'is-on')} aria-hidden="true" />
              LIB
            </button>
            <button
              type="button"
              className={cn('lcd-btn', visualizerOpen && 'is-open', visualizerOpen && 'is-on')}
              onClick={() => player.setVisualizerOpen(!visualizerOpen)}
              aria-pressed={visualizerOpen}
              title={visualizerOpen ? 'Hide visualizer window' : 'Show visualizer window'}
            >
              <span className={cn('led', visualizerOpen && 'is-on')} aria-hidden="true" />
              VIZ
            </button>
          </div>
        </div>
      </div>

      <div
        id="equalizer-panel"
        className={cn('eq-drawer', eqOpen && 'is-open')}
        aria-hidden={!eqOpen}
        inert={!eqOpen}
      >
        <EqualizerPanel player={player} />
      </div>
    </section>
  );
}
