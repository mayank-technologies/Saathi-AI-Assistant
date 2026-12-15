import { useState } from 'react';

interface AvatarImgProps {
  src: string;
  name: string;
  sizeClass?: string;
  accentHex?: string;
  className?: string;
}

export function AvatarImg({
  src,
  name,
  sizeClass = 'w-10 h-10',
  accentHex = '#a855f7',
  className = '',
}: AvatarImgProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`${sizeClass} ${className} rounded-full flex items-center justify-center font-display font-semibold text-sm shrink-0 select-none`}
        style={{
          background: `linear-gradient(135deg, ${accentHex}33, var(--saathi-surface-elevated))`,
          color: 'var(--saathi-text)',
          border: '1px solid var(--saathi-border)',
        }}
        aria-label={name}
      >
        {name.slice(0, 1).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`${name} portrait`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} ${className} rounded-full object-cover shrink-0`}
      style={{ border: '1px solid var(--saathi-border)' }}
    />
  );
}
