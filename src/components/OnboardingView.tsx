import { useState } from 'react';
import type { SupportedLanguage, UserGender } from '../lib/personas.ts';
import type { ThemeId } from '../lib/themes.ts';

interface OnboardingViewProps {
  activeThemeId: ThemeId;
  onCompleteOnboarding: (payload: {
    name: string;
    gender: UserGender;
    language: SupportedLanguage;
    theme: ThemeId;
  }) => Promise<void>;
}

const GENDERS: Array<{ value: Extract<UserGender, 'male' | 'female'>; label: string }> = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
];

const LANGUAGES: Array<{ value: SupportedLanguage; label: string }> = [
  { value: 'hinglish', label: 'Hinglish' },
  { value: 'hindi', label: 'Hindi' },
  { value: 'english', label: 'English' },
  { value: 'punjabi', label: 'Punjabi' },
];

export function OnboardingView({
  activeThemeId,
  onCompleteOnboarding,
}: OnboardingViewProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | null>(null);
  const [language, setLanguage] = useState<SupportedLanguage>('hinglish');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmedName = name.trim();
  const progressPercent = (step / 3) * 100;

  function handleStep1Continue() {
    if (!trimmedName) {
      setError('Please enter your name to continue.');
      return;
    }
    setError(null);
    setStep(2);
  }

  function handleStep2Continue() {
    if (!gender) {
      setError('Please select Male or Female to continue.');
      return;
    }
    setError(null);
    setStep(3);
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (step === 1) {
      handleStep1Continue();
      return;
    }
    if (step === 2) {
      handleStep2Continue();
      return;
    }
    if (!trimmedName) {
      setStep(1);
      setError('Please enter your name to continue.');
      return;
    }
    if (!gender) {
      setStep(2);
      setError('Please select Male or Female to continue.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onCompleteOnboarding({
        name: trimmedName,
        gender,
        language,
        theme: activeThemeId,
      });
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to start session.',
      );
      setSubmitting(false);
    }
  }

  return (
    <div
      className="min-h-[100dvh] w-full relative overflow-hidden flex items-center justify-center p-4 sm:p-6"
      style={{
        backgroundColor: 'var(--saathi-bg)',
        color: 'var(--saathi-text)',
      }}
    >
      {/* Subtle atmospheric ambient backdrop glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 14% 16%, color-mix(in oklch, var(--saathi-primary) 22%, transparent) 0%, transparent 45%), radial-gradient(circle at 86% 12%, oklch(0.32 0.09 220 / 0.35) 0%, transparent 42%)',
        }}
      />

      <form
        onSubmit={(e) => void handleFormSubmit(e)}
        className="relative z-10 w-full max-w-[440px] rounded-2xl p-6 sm:p-7"
        style={{
          backgroundColor: 'color-mix(in oklch, var(--saathi-surface) 92%, black)',
          border:
            '1px solid color-mix(in oklch, var(--saathi-primary) 24%, var(--saathi-border))',
          boxShadow:
            '0 0 44px color-mix(in oklch, var(--saathi-primary) 16%, transparent), 0 24px 60px rgba(0, 0, 0, 0.55)',
        }}
      >
        {/* Header & Step Counter */}
        <div className="flex items-baseline justify-between gap-3">
          <h1
            className="font-display text-[22px] sm:text-2xl font-bold tracking-tight text-balance"
            style={{
              color: 'var(--saathi-primary)',
              textShadow:
                '0 0 18px color-mix(in oklch, var(--saathi-primary) 42%, transparent)',
            }}
          >
            Welcome to Saathi AI
          </h1>
          <span
            className="text-xs font-medium font-mono-tabular whitespace-nowrap shrink-0"
            style={{ color: 'var(--saathi-text-muted)' }}
          >
            Step {step} of 3
          </span>
        </div>

        {/* Step Progress Track */}
        <div
          className="mt-3 h-[3px] w-full rounded-full overflow-hidden"
          style={{
            backgroundColor:
              'color-mix(in oklch, var(--saathi-border) 55%, transparent)',
          }}
          role="progressbar"
          aria-valuenow={step}
          aria-valuemin={1}
          aria-valuemax={3}
          aria-label={`Onboarding step ${step} of 3`}
        >
          <div
            className="h-full rounded-full transition-all duration-200"
            style={{
              width: `${progressPercent}%`,
              backgroundColor: 'var(--saathi-primary)',
              boxShadow: '0 0 10px var(--saathi-primary)',
            }}
          />
        </div>

        {/* Description */}
        <p
          className="mt-4 text-sm leading-relaxed"
          style={{ color: 'var(--saathi-text-muted)' }}
        >
          Meet six distinct AI companions and choose one anytime in chat.
        </p>

        {/* Step 1: Name */}
        {step === 1 ? (
          <div className="mt-5 space-y-4">
            <div className="space-y-2">
              <label
                htmlFor="onboarding-name"
                className="block text-xs font-medium"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                What&apos;s your name?
              </label>
              <input
                id="onboarding-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Aarav"
                maxLength={60}
                autoFocus
                className="w-full h-12 px-4 text-sm rounded-xl outline-none transition-colors focus-visible:ring-2"
                style={{
                  backgroundColor: 'color-mix(in oklch, var(--saathi-bg) 82%, black)',
                  color: 'var(--saathi-text)',
                  border: '1px solid var(--saathi-border)',
                }}
              />
            </div>

            {error ? (
              <p className="text-xs text-rose-400" role="alert">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={!trimmedName}
              className="w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold transition-all duration-150 active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              style={{
                backgroundColor: 'var(--saathi-primary)',
                color: 'var(--saathi-primary-text)',
              }}
            >
              Continue
            </button>
          </div>
        ) : null}

        {/* Step 2: Gender */}
        {step === 2 ? (
          <div className="mt-5 space-y-4">
            <div className="space-y-2.5">
              <span
                className="block text-xs font-medium"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                You are...
              </span>
              <div className="grid grid-cols-2 gap-3">
                {GENDERS.map((g) => {
                  const active = gender === g.value;
                  return (
                    <button
                      key={g.value}
                      type="button"
                      onClick={() => {
                        setGender(g.value);
                        if (error) setError(null);
                      }}
                      aria-pressed={active}
                      className="min-h-[48px] px-4 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap"
                      style={{
                        backgroundColor: active
                          ? 'color-mix(in oklch, var(--saathi-primary) 16%, var(--saathi-bg))'
                          : 'color-mix(in oklch, var(--saathi-bg) 78%, black)',
                        color: 'var(--saathi-text)',
                        border: active
                          ? '1.5px solid var(--saathi-primary)'
                          : '1px solid var(--saathi-border)',
                        boxShadow: active
                          ? '0 0 16px color-mix(in oklch, var(--saathi-primary) 22%, transparent)'
                          : 'none',
                      }}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {error ? (
              <p className="text-xs text-rose-400" role="alert">
                {error}
              </p>
            ) : null}

            <div className="space-y-2">
              <button
                type="submit"
                disabled={!gender}
                className="w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold transition-all duration-150 active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                style={{
                  backgroundColor: 'var(--saathi-primary)',
                  color: 'var(--saathi-primary-text)',
                }}
              >
                Continue
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep(1);
                }}
                className="w-full min-h-[40px] text-xs font-medium flex items-center justify-center gap-1 transition-opacity opacity-75 hover:opacity-100 cursor-pointer"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                ← Back
              </button>
            </div>
          </div>
        ) : null}

        {/* Step 3: Language */}
        {step === 3 ? (
          <div className="mt-5 space-y-4">
            <div className="space-y-2.5">
              <span
                className="block text-xs font-medium"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                Preferred language...
              </span>
              <div className="grid grid-cols-2 gap-3">
                {LANGUAGES.map((lang) => {
                  const active = language === lang.value;
                  return (
                    <button
                      key={lang.value}
                      type="button"
                      onClick={() => {
                        setLanguage(lang.value);
                        if (error) setError(null);
                      }}
                      aria-pressed={active}
                      className="min-h-[48px] px-4 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap"
                      style={{
                        backgroundColor: active
                          ? 'color-mix(in oklch, var(--saathi-primary) 16%, var(--saathi-bg))'
                          : 'color-mix(in oklch, var(--saathi-bg) 78%, black)',
                        color: 'var(--saathi-text)',
                        border: active
                          ? '1.5px solid var(--saathi-primary)'
                          : '1px solid var(--saathi-border)',
                        boxShadow: active
                          ? '0 0 16px color-mix(in oklch, var(--saathi-primary) 22%, transparent)'
                          : 'none',
                      }}
                    >
                      {lang.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {error ? (
              <p className="text-xs text-rose-400" role="alert">
                {error}
              </p>
            ) : null}

            <div className="space-y-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold transition-all duration-150 active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                style={{
                  backgroundColor: 'var(--saathi-primary)',
                  color: 'var(--saathi-primary-text)',
                }}
              >
                {submitting ? 'Entering...' : 'Enter'}
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setError(null);
                  setStep(2);
                }}
                className="w-full min-h-[40px] text-xs font-medium flex items-center justify-center gap-1 transition-opacity opacity-75 hover:opacity-100 disabled:opacity-40 cursor-pointer"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                ← Back
              </button>
            </div>
          </div>
        ) : null}
      </form>
    </div>
  );
}
