import { LlamaLogo } from './controls';

export function UnsupportedScreen() {
  return (
    <div className="boot-screen">
      <div className="boot-card">
        <LlamaLogo size={92} />
        <div className="boot-wordmark">LLAMADROME</div>
        <div className="boot-edition">NAVIDROME EDITION</div>
        <p>This is a desktop app. Open it with the LlamaDrome launcher, not in a web browser.</p>
      </div>
    </div>
  );
}

export function BootSplash() {
  return (
    <div className="boot-screen boot-splash" role="status" aria-live="polite">
      <div className="boot-card">
        <LlamaLogo size={92} className="boot-logo" />
        <div className="boot-wordmark">LLAMADROME</div>
        <div className="boot-edition">NAVIDROME EDITION</div>
        <div className="boot-loading">
          <span className="spinner" aria-hidden="true" />
          STARTING THE DECKS…
        </div>
      </div>
    </div>
  );
}
