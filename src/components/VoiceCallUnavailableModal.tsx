import { useEffect } from 'react';
import { Mic, PhoneOff, Volume2, X } from 'lucide-react';

interface VoiceCallUnavailableModalProps {
  open: boolean;
  companionName: string;
  onClose: () => void;
}

export function VoiceCallUnavailableModal({
  open,
  companionName,
  onClose,
}: VoiceCallUnavailableModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-call-unavailable-title"
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4"
        style={{
          backgroundColor: 'var(--saathi-surface)',
          color: 'var(--saathi-text)',
          border: '1px solid var(--saathi-border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor:
                  'color-mix(in oklch, var(--saathi-primary) 16%, var(--saathi-bg))',
                border: '1px solid color-mix(in oklch, var(--saathi-primary) 40%, var(--saathi-border))',
                color: 'var(--saathi-primary)',
              }}
            >
              <PhoneOff className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="voice-call-unavailable-title"
                className="font-display text-base font-semibold"
              >
                Live Voice Call Unavailable
              </h2>
              <p
                className="text-xs"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                Vercel Serverless Deployment
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close notice"
            className="min-h-[44px] min-w-[44px] -mt-1 -mr-1 flex items-center justify-center rounded-xl cursor-pointer transition-opacity opacity-75 hover:opacity-100"
            style={{ color: 'var(--saathi-text-muted)' }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p
          className="text-sm leading-relaxed"
          style={{ color: 'var(--saathi-text-muted)' }}
        >
          Real-time two-way voice calls with {companionName} require a persistent
          WebSocket server, which isn&apos;t supported on Vercel serverless hosting.
        </p>

        <div
          className="rounded-xl p-3.5 space-y-2 text-xs"
          style={{
            backgroundColor: 'var(--saathi-bg)',
            border: '1px solid var(--saathi-border)',
          }}
        >
          <p className="font-semibold" style={{ color: 'var(--saathi-text)' }}>
            Still working right here:
          </p>
          <div
            className="flex items-center gap-2"
            style={{ color: 'var(--saathi-text-muted)' }}
          >
            <Mic className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--saathi-primary)' }} />
            <span>Hold the mic button to send Voice Notes</span>
          </div>
          <div
            className="flex items-center gap-2"
            style={{ color: 'var(--saathi-text-muted)' }}
          >
            <Volume2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--saathi-primary)' }} />
            <span>Tap Listen on any reply for {companionName}&apos;s voice</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] px-4 rounded-xl text-sm font-semibold transition-transform active:scale-[0.99] cursor-pointer"
          style={{
            backgroundColor: 'var(--saathi-primary)',
            color: 'var(--saathi-primary-text)',
          }}
        >
          Got it
        </button>
      </div>
    </div>
  );
}
