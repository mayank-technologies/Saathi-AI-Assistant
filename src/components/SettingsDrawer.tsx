import { useEffect, useState } from 'react';
import { RefreshCw, Trash2, X } from 'lucide-react';
import type {
  SupportedLanguage,
  UserGender,
} from '../lib/personas.ts';
import { SAATHI_THEMES, type ThemeId } from '../lib/themes.ts';
import type { UserProfile } from '../types/chat.ts';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  activeCompanionName: string;
  onUpdateProfile: (updates: {
    name?: string;
    gender?: UserGender;
    language?: SupportedLanguage;
    theme?: ThemeId;
    romanticMode?: boolean;
    autoVoice?: boolean;
  }) => Promise<void>;
  onClearCurrentChat: () => Promise<void>;
  onResetProfile: () => Promise<void>;
}

const GENDERS: Array<{ value: UserGender; label: string }> = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
];

const LANGUAGES: Array<{ value: SupportedLanguage; label: string }> = [
  { value: 'hinglish', label: 'Hinglish' },
  { value: 'hindi', label: 'Hindi' },
  { value: 'english', label: 'English' },
  { value: 'punjabi', label: 'Punjabi' },
];

export function SettingsDrawer({
  open,
  onClose,
  profile,
  activeCompanionName,
  onUpdateProfile,
  onClearCurrentChat,
  onResetProfile,
}: SettingsDrawerProps) {
  const [nameInput, setNameInput] = useState(profile.name);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [savingName, setSavingName] = useState(false);

  useEffect(() => {
    if (open) {
      setNameInput(profile.name);
      setConfirmClear(false);
      setConfirmReset(false);
    }
  }, [open, profile.name]);

  if (!open) return null;

  async function saveName() {
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed === profile.name) return;
    setSavingName(true);
    try {
      await onUpdateProfile({ name: trimmed });
    } finally {
      setSavingName(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[88vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--saathi-surface)',
          color: 'var(--saathi-text)',
          border: '1px solid var(--saathi-border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 flex items-center justify-between border-b shrink-0"
          style={{ borderColor: 'var(--saathi-border)' }}
        >
          <div>
            <h2 className="font-display text-base font-semibold">
              Companion Settings
            </h2>
            <p
              className="text-xs font-mono-tabular"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              ID: {profile.localUserId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg cursor-pointer"
            style={{ color: 'var(--saathi-text-muted)' }}
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto saathi-scroll p-5 space-y-6">
          {/* Profile Name */}
          <div className="space-y-2">
            <label
              htmlFor="saathi-user-name"
              className="block text-xs font-semibold"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              Your Name
            </label>
            <div className="flex items-center gap-2">
              <input
                id="saathi-user-name"
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onBlur={() => void saveName()}
                maxLength={60}
                className="flex-1 h-11 px-3.5 text-sm outline-none"
                style={{
                  backgroundColor: 'var(--saathi-bg)',
                  color: 'var(--saathi-text)',
                  border: '1px solid var(--saathi-border)',
                  borderRadius: 'var(--saathi-radius)',
                }}
              />
              <button
                type="button"
                disabled={savingName || !nameInput.trim() || nameInput.trim() === profile.name}
                onClick={() => void saveName()}
                className="h-11 px-4 text-xs font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--saathi-primary)',
                  color: 'var(--saathi-primary-text)',
                  borderRadius: 'var(--saathi-radius)',
                }}
              >
                {savingName ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>

          {/* Gender & Language */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <span
                className="block text-xs font-semibold"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                Addressing Gender
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {GENDERS.map((g) => {
                  const active = profile.gender === g.value;
                  return (
                    <button
                      key={g.value}
                      type="button"
                      onClick={() => void onUpdateProfile({ gender: g.value })}
                      className="h-10 text-xs font-medium cursor-pointer transition-colors"
                      style={{
                        backgroundColor: active
                          ? 'var(--saathi-primary)'
                          : 'var(--saathi-bg)',
                        color: active
                          ? 'var(--saathi-primary-text)'
                          : 'var(--saathi-text)',
                        border: '1px solid var(--saathi-border)',
                        borderRadius: 'var(--saathi-radius)',
                      }}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span
                className="block text-xs font-semibold"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                Conversation Language
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {LANGUAGES.map((lang) => {
                  const active = profile.language === lang.value;
                  return (
                    <button
                      key={lang.value}
                      type="button"
                      onClick={() =>
                        void onUpdateProfile({ language: lang.value })
                      }
                      className="h-10 text-xs font-medium cursor-pointer transition-colors"
                      style={{
                        backgroundColor: active
                          ? 'var(--saathi-primary)'
                          : 'var(--saathi-bg)',
                        color: active
                          ? 'var(--saathi-primary-text)'
                          : 'var(--saathi-text)',
                        border: '1px solid var(--saathi-border)',
                        borderRadius: 'var(--saathi-radius)',
                      }}
                    >
                      {lang.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 6 Futuristic Dark Themes */}
          <div className="space-y-2.5">
            <span
              className="block text-xs font-semibold"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              Theme Appearance
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SAATHI_THEMES.map((theme) => {
                const active = profile.theme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => void onUpdateProfile({ theme: theme.id })}
                    className="p-2.5 text-left flex items-center gap-2.5 cursor-pointer transition-colors"
                    style={{
                      backgroundColor: theme.bg,
                      color: theme.text,
                      border: active
                        ? `2px solid ${theme.primary}`
                        : `1px solid ${theme.border}`,
                      borderRadius: theme.radius,
                    }}
                  >
                    <span
                      className="w-4 h-4 rounded-full shrink-0"
                      style={{ backgroundColor: theme.primary }}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">
                        {theme.name}
                      </p>
                      <p
                        className="text-[10px] truncate"
                        style={{ color: theme.textMuted }}
                      >
                        {theme.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Toggles */}
          <div
            className="space-y-3 pt-2 border-t"
            style={{ borderColor: 'var(--saathi-border)' }}
          >
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Romantic Mode</p>
                <p
                  className="text-xs"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  Master switch enabling configured companion flirt levels.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={profile.romanticMode}
                onClick={() =>
                  void onUpdateProfile({ romanticMode: !profile.romanticMode })
                }
                className="w-12 h-7 rounded-full p-1 transition-colors cursor-pointer shrink-0 flex items-center"
                style={{
                  backgroundColor: profile.romanticMode
                    ? 'var(--saathi-primary)'
                    : 'var(--saathi-bg)',
                  border: '1px solid var(--saathi-border)',
                  justifyContent: profile.romanticMode
                    ? 'flex-end'
                    : 'flex-start',
                }}
              >
                <span
                  className="w-5 h-5 rounded-full"
                  style={{
                    backgroundColor: profile.romanticMode
                      ? 'var(--saathi-primary-text)'
                      : 'var(--saathi-text-muted)',
                  }}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Auto-Speak Replies</p>
                <p
                  className="text-xs"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  Automatically play TTS voice for new responses.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={profile.autoVoice}
                onClick={() =>
                  void onUpdateProfile({ autoVoice: !profile.autoVoice })
                }
                className="w-12 h-7 rounded-full p-1 transition-colors cursor-pointer shrink-0 flex items-center"
                style={{
                  backgroundColor: profile.autoVoice
                    ? 'var(--saathi-primary)'
                    : 'var(--saathi-bg)',
                  border: '1px solid var(--saathi-border)',
                  justifyContent: profile.autoVoice ? 'flex-end' : 'flex-start',
                }}
              >
                <span
                  className="w-5 h-5 rounded-full"
                  style={{
                    backgroundColor: profile.autoVoice
                      ? 'var(--saathi-primary-text)'
                      : 'var(--saathi-text-muted)',
                  }}
                />
              </button>
            </div>
          </div>

          {/* Actions */}
          <div
            className="pt-3 border-t flex flex-wrap items-center justify-between gap-3"
            style={{ borderColor: 'var(--saathi-border)' }}
          >
            {confirmClear ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-rose-400">
                  Clear {activeCompanionName} chat?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClear(false);
                    void onClearCurrentChat();
                  }}
                  className="h-9 px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="h-9 px-3 rounded-lg text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--saathi-bg)',
                    border: '1px solid var(--saathi-border)',
                  }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="h-10 px-3.5 text-xs font-medium flex items-center gap-2 cursor-pointer text-rose-400"
                style={{
                  backgroundColor: 'var(--saathi-bg)',
                  border: '1px solid var(--saathi-border)',
                  borderRadius: 'var(--saathi-radius)',
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear {activeCompanionName} Chat</span>
              </button>
            )}

            {confirmReset ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    void onResetProfile();
                  }}
                  className="h-9 px-3 rounded-lg text-xs font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--saathi-primary)',
                    color: 'var(--saathi-primary-text)',
                  }}
                >
                  Start Fresh Profile
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="h-9 px-3 rounded-lg text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--saathi-bg)',
                    border: '1px solid var(--saathi-border)',
                  }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="h-10 px-3.5 text-xs font-medium flex items-center gap-2 cursor-pointer"
                style={{
                  backgroundColor: 'var(--saathi-bg)',
                  color: 'var(--saathi-text)',
                  border: '1px solid var(--saathi-border)',
                  borderRadius: 'var(--saathi-radius)',
                }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>New Profile</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
