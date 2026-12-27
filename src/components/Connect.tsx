import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Link2,
  Lock,
  LogOut,
  Server,
  User,
  X,
} from 'lucide-react';
import type { ConnectResult, PublicAuth, ServerInfo } from '../types';
import { LlamaLogo, TitleBar } from './controls';
import { cn, errorMessage } from '../lib/format';

const FEATURES = [
  'Streams straight from your Navidrome server',
  'Albums, artists, tracks, genres, search and favorites',
  '10-band graphic equalizer with real presets',
  'Playlist, repeat, shuffle and keyboard shortcuts',
];

interface ConnectFormProps {
  initialUrl: string;
  initialUsername: string;
  submitLabel?: string;
  autoFocus?: boolean;
  onConnected: (result: { auth: PublicAuth; info: ServerInfo }) => void;
  footer?: ReactNode;
}

export function ConnectForm({
  initialUrl,
  initialUsername,
  submitLabel = 'CONNECT TO NAVIDROME',
  autoFocus = false,
  onConnected,
  footer,
}: ConnectFormProps) {
  const fieldId = useId();
  const [url, setUrl] = useState(initialUrl);
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setUrl(initialUrl);
    setUsername(initialUsername);
    setPassword('');
  }, [initialUrl, initialUsername]);

  useEffect(() => {
    if (autoFocus) {
      const timer = window.setTimeout(() => urlRef.current?.focus(), 60);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [autoFocus]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!url.trim()) {
      setError('Enter your Navidrome server address.');
      urlRef.current?.focus();
      return;
    }
    if (!username.trim()) {
      setError('Enter your Navidrome username.');
      return;
    }
    if (!password) {
      setError('Enter your Navidrome password.');
      return;
    }
    const bridge = window.winamp;
    if (!bridge) {
      setError('The desktop bridge is not available. Start the app with Electron.');
      return;
    }
    setBusy(true);
    setError(null);
    let result: ConnectResult | null = null;
    try {
      result = await bridge.connect({ url, username, password, remember });
    } catch (connectError) {
      setError(errorMessage(connectError));
    } finally {
      setBusy(false);
    }
    if (!result) return;
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    setPassword('');
    onConnected({ auth: result.auth, info: result.info });
  };

  const urlId = `${fieldId}-url`;
  const userFieldId = `${fieldId}-user`;
  const passFieldId = `${fieldId}-pass`;

  return (
    <form className="connect-form" onSubmit={handleSubmit} noValidate>
      <div className="retro-field">
        <label htmlFor={urlId} className="retro-label">
          <Link2 size={13} aria-hidden="true" /> SERVER ADDRESS
        </label>
        <input
          ref={urlRef}
          id={urlId}
          className="retro-input"
          type="url"
          inputMode="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://music.example.com/navidrome"
          autoComplete="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={busy}
        />
        <span className="field-hint">Start with http:// or https://. If you leave out /navidrome or port 4533, the app tries them for you.</span>
      </div>

      <div className="connect-grid">
        <div className="retro-field">
          <label htmlFor={userFieldId} className="retro-label">
            <User size={13} aria-hidden="true" /> USERNAME
          </label>
          <input
            id={userFieldId}
            className="retro-input"
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="Your Navidrome user"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={busy}
          />
        </div>

        <div className="retro-field">
          <label htmlFor={passFieldId} className="retro-label">
            <Lock size={13} aria-hidden="true" /> PASSWORD
          </label>
          <div className="password-wrap">
            <input
              id={passFieldId}
              className="retro-input"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Your Navidrome password"
              autoComplete="current-password"
              spellCheck={false}
              disabled={busy}
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              title={showPassword ? 'Hide password' : 'Show password'}
              tabIndex={-1}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="connect-error" role="alert">
          <AlertTriangle size={17} aria-hidden="true" />
          <div>
            <strong>Could not connect</strong>
            <span>{error}</span>
          </div>
        </div>
      )}

      <label className="retro-check">
        <input
          type="checkbox"
          checked={remember}
          onChange={(event) => setRemember(event.target.checked)}
          disabled={busy}
        />
        <span className="retro-check-box" aria-hidden="true">
          <Check size={12} strokeWidth={3.2} />
        </span>
        <span>Keep me signed in on this computer</span>
      </label>

      <button type="submit" className="btn primary connect-submit" disabled={busy}>
        {busy ? (
          <>
            <span className="spinner" aria-hidden="true" /> CONNECTING…
          </>
        ) : (
          <>
            {submitLabel} <ArrowRight size={16} aria-hidden="true" />
          </>
        )}
      </button>

      {footer}
    </form>
  );
}

interface ConnectScreenProps {
  initialUrl: string;
  initialUsername: string;
  onConnected: (result: { auth: PublicAuth; info: ServerInfo }) => void;
}

export function ConnectScreen({ initialUrl, initialUsername, onConnected }: ConnectScreenProps) {
  return (
    <main className="connect-screen">
      <div className="connect-stage">
        <section className="connect-poster" aria-label="About this app">
          <div className="poster-scanlines" aria-hidden="true" />
          <div className="poster-kicker">YOUR LIBRARY · YOUR SERVER · CLASSIC CONTROLS</div>
          <div className="poster-brand">
            <LlamaLogo size={112} className="poster-logo" />
            <div>
              <h1 className="poster-title">LLAMADROME</h1>
              <p className="poster-edition">NAVIDROME EDITION</p>
            </div>
          </div>
          <p className="poster-copy">
            A classic desktop player, rebuilt for the music you own. It talks straight to your
            Navidrome server and streams your collection to this desktop.
          </p>

          <ul className="poster-features">
            {FEATURES.map((feature) => (
              <li key={feature}>
                <span className="poster-check" aria-hidden="true">
                  <Check size={12} strokeWidth={3.4} />
                </span>
                {feature}
              </li>
            ))}
          </ul>

          <div className="poster-deck" aria-hidden="true">
            <div className="poster-deck-bars">
              {[34, 58, 44, 82, 66, 92, 52, 74, 38, 64, 88, 48, 72, 30, 56, 78].map((height, i) => (
                <span key={i} style={{ height: `${height}%`, animationDelay: `${i * 0.11}s` }} />
              ))}
            </div>
            <div className="poster-deck-meta">
              <span>YOUR MUSIC, YOUR SERVER</span>
              <span>BUILT 2026</span>
            </div>
          </div>
        </section>

        <section className="window connect-window" aria-labelledby="connect-heading">
          <TitleBar
            icon={<LlamaLogo size={18} />}
            title="NAVIDROME CONNECTION"
            subtitle="SECURE LOGIN"
          />
          <div className="connect-window-body">
            <div className="connect-heading">
              <div className="eyebrow">
                <Server size={13} aria-hidden="true" /> PLUG IN YOUR LIBRARY
              </div>
              <h2 id="connect-heading">Connect your Navidrome</h2>
              <p>
                Sign in with your Navidrome account. The app sends your login directly to your
                server. Nothing passes through us.
              </p>
            </div>

            <ConnectForm
              initialUrl={initialUrl}
              initialUsername={initialUsername}
              autoFocus
              onConnected={onConnected}
            />

            <div className="connect-privacy">
              <Lock size={13} aria-hidden="true" />
              <span>
                Your password is used only to create a salted login token. With “Keep me signed in”,
                the token is stored in this computer&apos;s secure storage and the password is not
                saved.
              </span>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

interface ConnectModalProps {
  open: boolean;
  auth: PublicAuth;
  serverInfo: ServerInfo | null;
  onClose: () => void;
  onConnected: (result: { auth: PublicAuth; info: ServerInfo }) => void;
  onDisconnected: () => void;
}

export function ConnectModal({
  open,
  auth,
  serverInfo,
  onClose,
  onConnected,
  onDisconnected,
}: ConnectModalProps) {
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    setError(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleDisconnect = async () => {
    if (disconnecting) return;
    setDisconnecting(true);
    setError(null);
    try {
      await window.winamp?.disconnect();
      onDisconnected();
    } catch (disconnectError) {
      setError(errorMessage(disconnectError));
    } finally {
      setDisconnecting(false);
    }
  };

  const connectedLabel = serverInfo
    ? `${serverInfo.type}${serverInfo.serverVersion ? ` ${serverInfo.serverVersion}` : ''}`
    : 'Connected';

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="window connect-window connect-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-heading"
      >
        <TitleBar
          icon={<LlamaLogo size={18} />}
          title="SERVER SETTINGS"
          subtitle="NAVIDROME"
          actions={
            <button type="button" className="win-close-btn" onClick={onClose} aria-label="Close server settings">
              <X size={14} />
            </button>
          }
        />
        <div className="connect-window-body">
          <div className="connect-heading">
            <div className="eyebrow">
              <span className="led is-on" aria-hidden="true" />
              {connectedLabel.toUpperCase()}
            </div>
            <h2 id="settings-heading">Server settings</h2>
            <p>
              You are signed in as <strong>{auth.username}</strong> on <strong>{auth.url}</strong>.
              Enter your password again to switch server or account.
            </p>
          </div>

          <ConnectForm
            initialUrl={auth.url}
            initialUsername={auth.username}
            submitLabel="RECONNECT"
            onConnected={(result) => {
              onConnected(result);
            }}
            footer={
              <div className="connect-modal-footer">
                {error && (
                  <div className="connect-error" role="alert">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <div>
                      <strong>Could not disconnect</strong>
                      <span>{error}</span>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  className={cn('btn', 'danger', 'full-width')}
                  onClick={handleDisconnect}
                  disabled={disconnecting}
                >
                  <LogOut size={15} aria-hidden="true" />
                  {disconnecting ? 'DISCONNECTING…' : 'DISCONNECT AND CLEAR SAVED LOGIN'}
                </button>
              </div>
            }
          />
        </div>
      </section>
    </div>
  );
}
