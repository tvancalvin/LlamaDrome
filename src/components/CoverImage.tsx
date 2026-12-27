import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { fallbackPalette, cn } from '../lib/format';

interface CoverImageProps {
  src?: string;
  alt: string;
  seed?: string;
  className?: string;
  imgClassName?: string;
  loading?: 'eager' | 'lazy';
}

function initialsFor(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return '♫';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function CoverImage({ src, alt, seed, className, imgClassName, loading = 'lazy' }: CoverImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const palette = fallbackPalette(seed || alt || 'cover');
  const style = {
    '--cover-from': palette.from,
    '--cover-to': palette.to,
    '--cover-accent': palette.accent,
  } as CSSProperties;
  const showImage = Boolean(src) && !failed;

  return (
    <div className={cn('cover-image', !showImage && 'is-fallback', className)} style={style}>
      {showImage ? (
        <img
          src={src}
          alt={alt}
          className={cn('cover-img', imgClassName)}
          loading={loading}
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="cover-fallback" aria-label={alt} role="img">
          <span className="cover-fallback-ring ring-one" />
          <span className="cover-fallback-ring ring-two" />
          <span className="cover-fallback-letter">{initialsFor(alt)}</span>
          <span className="cover-fallback-note">♪</span>
        </div>
      )}
      <span className="cover-shine" aria-hidden="true" />
    </div>
  );
}
