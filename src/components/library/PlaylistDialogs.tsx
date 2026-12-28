import { useEffect, useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { X } from 'lucide-react';
import { errorMessage } from '../../lib/format';
import { LlamaLogo, TitleBar } from '../controls';

export function LibraryDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop library-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="window library-modal" role="dialog" aria-modal="true" aria-label={title}>
        <TitleBar
          icon={<LlamaLogo size={18} />}
          title={title}
          actions={
            <button type="button" className="win-close-btn" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`}>
              <X size={14} />
            </button>
          }
        />
        <div className="library-modal-body">{children}</div>
      </section>
    </div>
  );
}

interface PlaylistNameDialogProps {
  title: string;
  heading: string;
  description?: string;
  initialName?: string;
  nameLabel?: string;
  placeholder?: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}

export function PlaylistNameDialog({
  title,
  heading,
  description,
  initialName = '',
  nameLabel = 'PLAYLIST NAME',
  placeholder = 'Late night mix',
  submitLabel,
  onSubmit,
  onClose,
}: PlaylistNameDialogProps) {
  const inputId = useId();
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a name.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(trimmed);
    } catch (submitError) {
      setError(errorMessage(submitError));
      setBusy(false);
    }
  };

  return (
    <LibraryDialog title={title} onClose={onClose}>
      <form className="library-modal-form" onSubmit={(event) => void handleSubmit(event)}>
        <div className="library-modal-heading">
          <h2>{heading}</h2>
          {description && <p>{description}</p>}
        </div>
        <div className="retro-field">
          <label className="retro-label" htmlFor={inputId}>
            {nameLabel}
          </label>
          <input
            id={inputId}
            className="retro-input"
            type="text"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (error) setError(null);
            }}
            maxLength={120}
            placeholder={placeholder}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
          />
        </div>
        {error && (
          <div className="library-modal-error" role="alert">
            {error}
          </div>
        )}
        <div className="library-modal-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            CANCEL
          </button>
          <button type="submit" className="btn primary" disabled={busy || !name.trim()}>
            {busy ? 'SAVING…' : submitLabel}
          </button>
        </div>
      </form>
    </LibraryDialog>
  );
}
