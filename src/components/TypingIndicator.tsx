import type { CompanionPersona } from '../lib/personas.ts';
import { AvatarImg } from './AvatarImg.tsx';

interface TypingIndicatorProps {
  companion: CompanionPersona;
  labelOverride?: string;
}

export function TypingIndicator({ companion, labelOverride }: TypingIndicatorProps) {
  const label = labelOverride ?? `${companion.name} is typing...`;
  return (
    <div
      className="flex justify-start items-end gap-2.5"
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <AvatarImg
        src={companion.avatarUrl}
        name={companion.name}
        sizeClass="w-8 h-8"
        accentHex={companion.accentHex}
      />

      <div
        className="px-3.5 py-2.5 flex items-center gap-3"
        style={{
          backgroundColor: 'var(--saathi-assistant-bubble)',
          color: 'var(--saathi-text)',
          border: '1px solid var(--saathi-border)',
          borderRadius: 'var(--saathi-radius)',
        }}
      >
        <div className="flex items-center gap-1" aria-hidden="true">
          <span
            className="w-2 h-2 rounded-full saathi-typing-dot"
            style={{
              backgroundColor: 'var(--saathi-primary)',
              animationDelay: '0ms',
            }}
          />
          <span
            className="w-2 h-2 rounded-full saathi-typing-dot"
            style={{
              backgroundColor: 'var(--saathi-primary)',
              animationDelay: '180ms',
            }}
          />
          <span
            className="w-2 h-2 rounded-full saathi-typing-dot"
            style={{
              backgroundColor: 'var(--saathi-primary)',
              animationDelay: '360ms',
            }}
          />
        </div>

        <span
          className="text-xs font-medium"
          style={{ color: 'var(--saathi-text-muted)' }}
        >
          {label}
        </span>
      </div>
    </div>
  );
}
