import { useEffect, useState } from 'react';
import { Server } from 'lucide-react';
import type { PublicAuth, ServerInfo, WindowAction } from '../types';
import { LlamaLogo } from './controls';
import { cn } from '../lib/format';

interface TopBarProps {
  auth: PublicAuth | null;
  serverInfo: ServerInfo | null;
  onOpenSettings: () => void;
}

function WindowGlyph({ action, maximized }: { action: WindowAction; maximized?: boolean }) {
  if (action === 'minimize') {
    return (
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <rect x="2" y="7.5" width="8" height="1.6" fill="currentColor" />
      </svg>
    );
  }
  if (action === 'close') {
    return (
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M2.2 2.2 L9.8 9.8 M9.8 2.2 L2.2 9.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" />
      </svg>
    );
  }
  if (maximized) {
    return (
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <rect x="2" y="3.6" width="6.4" height="6.4" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M4.4 3.6 V2 H10 V7.6 H8.4" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <rect x="2.2" y="2.2" width="7.6" height="7.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function TopBar({ auth, serverInfo, onOpenSettings }: TopBarProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const bridge = window.winamp;
    if (!bridge) return;
    return bridge.onMaximizeChange(setMaximized);
  }, []);

  const control = (action: WindowAction) => window.winamp?.windowControl(action);

  const label = auth
    ? new URL(auth.url).host + (new URL(auth.url).pathname !== '/' ? new URL(auth.url).pathname.replace(/\/+$/, '') : '')
    : '';
  const version = serverInfo?.serverVersion ? serverInfo.serverVersion.split(' ')[0] : '';

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <span className="topbar-logo">
          <LlamaLogo size={26} />
        </span>
        <span className="topbar-name">LLAMADROME</span>
        <span className="topbar-edition">NAVIDROME EDITION</span>
      </div>

      <div className="topbar-spacer" />

      {auth ? (
        <button
          type="button"
          className="topbar-connection no-drag"
          onClick={onOpenSettings}
          title="Server settings"
        >
          <span className="led is-on" aria-hidden="true" />
          <span className="topbar-connection-text">
            <strong>{auth.username}</strong>
            <span>@{label}</span>
          </span>
          {version && <span className="topbar-version">v{version}</span>}
          <Server size={14} aria-hidden="true" />
        </button>
      ) : (
        <div className="topbar-tagline no-drag">
          <span className="led" aria-hidden="true" />
          <span>DESKTOP PLAYER</span>
        </div>
      )}

      <div className="window-controls no-drag" role="group" aria-label="Window controls">
        <button type="button" onClick={() => control('minimize')} aria-label="Minimize window" title="Minimize">
          <WindowGlyph action="minimize" />
        </button>
        <button
          type="button"
          onClick={() => control('maximize')}
          aria-label={maximized ? 'Restore window' : 'Maximize window'}
          title={maximized ? 'Restore' : 'Maximize'}
        >
          <WindowGlyph action="maximize" maximized={maximized} />
        </button>
        <button
          type="button"
          className={cn('close')}
          onClick={() => control('close')}
          aria-label="Close window"
          title="Close"
        >
          <WindowGlyph action="close" />
        </button>
      </div>
    </header>
  );
}
