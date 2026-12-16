import {
  ChevronDown,
  ChevronUp,
  Phone,
  Power,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import type { CompanionPersona } from '../lib/personas.ts';
import { AvatarImg } from './AvatarImg.tsx';

interface ChatHeaderProps {
  isGroupMode: boolean;
  companion: CompanionPersona;
  groupMembers: CompanionPersona[];
  isPowerOn: boolean;
  liveVoiceCallSupported?: boolean;
  onTogglePower: () => void;
  onStartVoiceCall: () => void;
  onOpenSettings: () => void;
  searchOpen: boolean;
  searchQuery: string;
  matchCount: number;
  activeMatchIndex: number;
  onToggleSearch: () => void;
  onSearchQueryChange: (q: string) => void;
  onPrevMatch: () => void;
  onNextMatch: () => void;
}

export function ChatHeader({
  isGroupMode,
  companion,
  groupMembers,
  isPowerOn,
  liveVoiceCallSupported = true,
  onTogglePower,
  onStartVoiceCall,
  onOpenSettings,
  searchOpen,
  searchQuery,
  matchCount,
  activeMatchIndex,
  onToggleSearch,
  onSearchQueryChange,
  onPrevMatch,
  onNextMatch,
}: ChatHeaderProps) {
  return (
    <div
      className="shrink-0 border-b"
      style={{
        backgroundColor: 'var(--saathi-surface)',
        borderColor: 'var(--saathi-border)',
      }}
    >
      <header className="h-16 px-3 sm:px-5 flex items-center justify-between gap-2.5">
        {isGroupMode ? (
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-[42px] h-[42px] rounded-full flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--saathi-surface-elevated)',
                border: '1px solid var(--saathi-primary)',
                color: 'var(--saathi-primary)',
              }}
            >
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-display text-sm sm:text-base font-semibold truncate">
                  Saathi Squad
                </h1>
                <span
                  className="text-xs shrink-0 font-mono-tabular hidden sm:inline"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  · {groupMembers.length} active
                </span>
              </div>
              <p
                className="text-xs truncate"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                {groupMembers.map((m) => m.name).join(', ')}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 min-w-0">
            <AvatarImg
              src={companion.avatarUrl}
              name={companion.name}
              sizeClass="w-[42px] h-[42px]"
              accentHex={companion.accentHex}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-display text-sm sm:text-base font-semibold truncate">
                  {companion.name}
                </h1>
                <span
                  className="text-xs shrink-0 hidden sm:inline"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  · {companion.roleLabel}
                </span>
              </div>
              <p
                className="text-xs truncate"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                {isPowerOn ? companion.tagline : 'Companion paused'}
              </p>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          {!isGroupMode ? (
            <>
              <button
                type="button"
                onClick={onTogglePower}
                aria-pressed={isPowerOn}
                className="h-10 px-2.5 sm:px-3 flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: isPowerOn
                    ? 'var(--saathi-primary)'
                    : 'var(--saathi-surface-elevated)',
                  color: isPowerOn
                    ? 'var(--saathi-primary-text)'
                    : 'var(--saathi-text-muted)',
                  border: '1px solid var(--saathi-border)',
                  borderRadius: 'var(--saathi-radius)',
                }}
                title={isPowerOn ? 'Turn companion off' : 'Turn companion on'}
              >
                <Power className="w-3.5 h-3.5" />
                <span>{isPowerOn ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={onStartVoiceCall}
                className="h-10 min-w-[40px] sm:min-w-[44px] px-2 sm:px-2.5 flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: 'var(--saathi-surface-elevated)',
                  color:
                    isPowerOn && liveVoiceCallSupported
                      ? 'var(--saathi-primary)'
                      : 'var(--saathi-text-muted)',
                  border: '1px solid var(--saathi-border)',
                  borderRadius: 'var(--saathi-radius)',
                  opacity: isPowerOn ? 1 : 0.55,
                }}
                aria-label={`Voice call ${companion.name}`}
                title={
                  !liveVoiceCallSupported
                    ? 'Live voice calls unavailable on Vercel serverless'
                    : isPowerOn
                      ? `Voice call ${companion.name}`
                      : 'Turn companion ON to start a voice call'
                }
              >
                <Phone className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Call</span>
              </button>
            </>
          ) : null}

          <button
            type="button"
            onClick={onToggleSearch}
            aria-pressed={searchOpen}
            aria-label="Search messages"
            title="Search messages"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg transition-colors cursor-pointer"
            style={{
              backgroundColor: searchOpen
                ? 'var(--saathi-primary)'
                : 'transparent',
              color: searchOpen
                ? 'var(--saathi-primary-text)'
                : 'var(--saathi-text-muted)',
            }}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg cursor-pointer"
            style={{ color: 'var(--saathi-text-muted)' }}
            aria-label="Open Settings"
            title="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {searchOpen ? (
        <div
          className="px-3 sm:px-5 py-2 border-t flex items-center gap-2"
          style={{
            backgroundColor: 'var(--saathi-surface-elevated)',
            borderColor: 'var(--saathi-border)',
          }}
        >
          <Search
            className="w-4 h-4 shrink-0"
            style={{ color: 'var(--saathi-text-muted)' }}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Search messages in this chat..."
            autoFocus
            className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm outline-none"
            style={{ color: 'var(--saathi-text)' }}
          />
          {searchQuery.trim() ? (
            <span
              className="text-xs font-mono-tabular whitespace-nowrap shrink-0"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              {matchCount === 0
                ? '0 matches'
                : `${activeMatchIndex + 1} / ${matchCount}`}
            </span>
          ) : null}
          <button
            type="button"
            onClick={onPrevMatch}
            disabled={matchCount === 0}
            aria-label="Previous match"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md disabled:opacity-40 cursor-pointer"
            style={{ color: 'var(--saathi-text)' }}
          >
            <ChevronUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onNextMatch}
            disabled={matchCount === 0}
            aria-label="Next match"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md disabled:opacity-40 cursor-pointer"
            style={{ color: 'var(--saathi-text)' }}
          >
            <ChevronDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleSearch}
            aria-label="Close search"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md cursor-pointer"
            style={{ color: 'var(--saathi-text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
