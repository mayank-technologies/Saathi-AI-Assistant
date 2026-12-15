import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  CheckCircle2,
  Flame,
  Gamepad2,
  HelpCircle,
  Loader2,
  Mic,
  Pause,
  Play,
  Sparkles,
  Square,
  Users,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import {
  COMPANIONS,
  getCompanionById,
  type CompanionId,
  type CompanionPersona,
} from '../lib/personas.ts';
import type {
  ChatAudioAttachment,
  ChatMessage,
  SaathiGameType,
} from '../types/chat.ts';
import {
  formatMessageTime,
  getCalendarDayKey,
  getDateDividerLabel,
} from '../utils/dateFormat.ts';
import type { TtsPlaybackState } from '../utils/tts.ts';
import { AvatarImg } from './AvatarImg.tsx';
import { TypingIndicator } from './TypingIndicator.tsx';

interface MessageListProps {
  isGroupMode: boolean;
  companion: CompanionPersona;
  groupMembers: CompanionPersona[];
  onToggleGroupMember?: (id: CompanionId) => void;
  messages: ChatMessage[];
  sending: boolean;
  streamingContent?: string;
  isPowerOn: boolean;
  ttsMessageId: string | null;
  ttsState: TtsPlaybackState;
  onPlayVoice: (message: ChatMessage, companionOverride?: CompanionId) => void;
  onStarterClick: (prompt: string) => void;
  onStartGame: (gameType: SaathiGameType) => void;
  onGameChoice: (
    messageId: string,
    choice: { optionIndex?: number; actionLabel?: string },
  ) => void;
  searchQuery?: string;
  activeMatchMessageId?: string | null;
}

const GROUP_STARTER_PROMPTS = [
  'Sab log apna intro do aur batao aaj ka kya mood hai!',
  'Weekend ke liye koi mast plan suggest karo, sab apni-apni choice batao',
  'Aaj thoda tired feel ho raha hai, squad mujhe cheer up karo',
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

function formatAudioSeconds(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function renderHighlightedText(text: string, query?: string): ReactNode {
  const trimmed = query?.trim() ?? '';
  if (!trimmed) return text;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;

  const lowerTarget = trimmed.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerTarget ? (
      <mark
        key={`m-${idx}`}
        className="rounded px-0.5 font-medium"
        style={{
          backgroundColor: 'color-mix(in oklch, var(--saathi-primary) 34%, transparent)',
          color: 'inherit',
        }}
      >
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

interface VoiceNoteBubbleProps {
  messageId: string;
  audio: ChatAudioAttachment;
  activeAudioMsgId: string | null;
  onSetActiveAudioMsgId: (id: string | null) => void;
  searchQuery?: string;
}

function VoiceNoteBubble({
  messageId,
  audio,
  activeAudioMsgId,
  onSetActiveAudioMsgId,
  searchQuery,
}: VoiceNoteBubbleProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const isPlaying = activeAudioMsgId === messageId;

  useEffect(() => {
    if (!isPlaying && audioRef.current) {
      audioRef.current.pause();
    }
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  function togglePlay() {
    if (isPlaying) {
      audioRef.current?.pause();
      onSetActiveAudioMsgId(null);
      return;
    }

    if (!audioRef.current) {
      const el = new Audio(audio.dataUrl);
      el.ontimeupdate = () => {
        const dur = el.duration && Number.isFinite(el.duration) ? el.duration : audio.durationSec;
        setCurrentTime(el.currentTime);
        setProgress(dur > 0 ? Math.min(100, (el.currentTime / dur) * 100) : 0);
      };
      el.onended = () => {
        setProgress(0);
        setCurrentTime(0);
        onSetActiveAudioMsgId(null);
      };
      audioRef.current = el;
    }

    onSetActiveAudioMsgId(messageId);
    void audioRef.current.play().catch(() => {
      onSetActiveAudioMsgId(null);
    });
  }

  return (
    <div className="space-y-2 min-w-[210px] sm:min-w-[240px]">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pause voice note' : 'Play voice note'}
          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95"
          style={{
            backgroundColor: 'color-mix(in oklch, currentColor 14%, transparent)',
          }}
        >
          {isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        <div className="flex-1 min-w-0 space-y-1">
          <div
            className="h-1.5 rounded-full overflow-hidden"
            style={{
              backgroundColor: 'color-mix(in oklch, currentColor 20%, transparent)',
            }}
          >
            <div
              className="h-full rounded-full transition-all duration-100"
              style={{
                width: `${progress}%`,
                backgroundColor: 'currentColor',
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono-tabular opacity-80">
            <span className="flex items-center gap-1">
              <Mic className="w-3 h-3" />
              <span>Voice note</span>
            </span>
            <span>
              {formatAudioSeconds(isPlaying ? currentTime : audio.durationSec)}
            </span>
          </div>
        </div>
      </div>

      {audio.transcript ? (
        <p className="text-xs leading-relaxed opacity-90 italic border-t pt-1.5" style={{ borderColor: 'color-mix(in oklch, currentColor 18%, transparent)' }}>
          &ldquo;{renderHighlightedText(audio.transcript, searchQuery)}&rdquo;
        </p>
      ) : null}
    </div>
  );
}

export function MessageList({
  isGroupMode,
  companion,
  groupMembers,
  onToggleGroupMember,
  messages,
  sending,
  streamingContent,
  isPowerOn,
  ttsMessageId,
  ttsState,
  onPlayVoice,
  onStarterClick,
  onStartGame,
  onGameChoice,
  searchQuery,
  activeMatchMessageId,
}: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [activeAudioMsgId, setActiveAudioMsgId] = useState<string | null>(null);

  useEffect(() => {
    if (searchQuery?.trim()) return;
    bottomRef.current?.scrollIntoView({ behavior: streamingContent ? 'auto' : 'smooth' });
  }, [messages.length, sending, streamingContent, companion.id, isGroupMode, searchQuery]);

  useEffect(() => {
    if (!activeMatchMessageId) return;
    const node = messageRefs.current[activeMatchMessageId];
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeMatchMessageId]);

  let lastDayKey = '';
  const activeMemberIds = new Set(groupMembers.map((m) => m.id));

  return (
    <div className="flex-1 min-h-0 overflow-y-auto saathi-scroll px-3 sm:px-6 py-4">
      <div className="max-w-3xl mx-auto space-y-3">
        {isGroupMode && onToggleGroupMember ? (
          <div
            className="p-2.5 sm:p-3 space-y-2"
            style={{
              backgroundColor: 'var(--saathi-surface)',
              border: '1px solid var(--saathi-border)',
              borderRadius: 'var(--saathi-radius)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-medium flex items-center gap-1.5"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                <Users className="w-3.5 h-3.5" style={{ color: 'var(--saathi-primary)' }} />
                <span>Squad Members ({groupMembers.length}/6 · min 2)</span>
              </span>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {COMPANIONS.map((member) => {
                const inRoom = activeMemberIds.has(member.id);
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => onToggleGroupMember(member.id)}
                    aria-pressed={inRoom}
                    className="h-9 px-2.5 rounded-full flex items-center gap-1.5 shrink-0 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                    style={{
                      backgroundColor: inRoom
                        ? 'var(--saathi-surface-elevated)'
                        : 'transparent',
                      color: inRoom
                        ? 'var(--saathi-text)'
                        : 'var(--saathi-text-muted)',
                      border: inRoom
                        ? `1px solid ${member.accentHex}`
                        : '1px solid var(--saathi-border)',
                      opacity: inRoom ? 1 : 0.65,
                    }}
                  >
                    <AvatarImg
                      src={member.avatarUrl}
                      name={member.name}
                      sizeClass="w-5 h-5"
                      accentHex={member.accentHex}
                    />
                    <span>{member.name}</span>
                    {inRoom ? (
                      <Check
                        className="w-3 h-3 shrink-0"
                        style={{ color: member.accentHex }}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {messages.length === 0 ? (
          isGroupMode ? (
            <div
              className="mt-4 sm:mt-8 p-5 sm:p-6 space-y-4"
              style={{
                backgroundColor: 'var(--saathi-surface)',
                border: '1px solid var(--saathi-border)',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              <div className="flex items-center gap-3.5">
                <div className="flex -space-x-2.5 shrink-0">
                  {groupMembers.slice(0, 4).map((m) => (
                    <AvatarImg
                      key={m.id}
                      src={m.avatarUrl}
                      name={m.name}
                      sizeClass="w-10 h-10"
                      accentHex={m.accentHex}
                    />
                  ))}
                </div>
                <div>
                  <h2 className="font-display text-base sm:text-lg font-semibold">
                    Saathi Squad Room
                  </h2>
                  <p
                    className="text-xs sm:text-sm"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    {groupMembers.map((m) => m.name).join(', ')} are online together
                  </p>
                </div>
              </div>

              <p
                className="text-sm leading-relaxed"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                Chat, send voice notes, or play Truth or Dare, Trivia, and Rapid Fire with multiple companions in one room.
              </p>

              <div className="space-y-2 pt-1">
                <p
                  className="text-xs font-medium"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  Start the group chat
                </p>
                <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                  {GROUP_STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => onStarterClick(prompt)}
                      className="text-left text-xs px-3.5 py-2.5 min-h-[40px] transition-colors cursor-pointer disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--saathi-surface-elevated)',
                        color: 'var(--saathi-text)',
                        border: '1px solid var(--saathi-border)',
                        borderRadius: 'var(--saathi-radius)',
                      }}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <p
                  className="text-xs font-medium"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  Play with the squad
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => onStartGame('truth_or_dare')}
                    className="text-xs px-3.5 py-2 min-h-[40px] flex items-center gap-2 font-medium cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--saathi-surface-elevated)',
                      color: 'var(--saathi-text)',
                      border: '1px solid var(--saathi-border)',
                      borderRadius: 'var(--saathi-radius)',
                    }}
                  >
                    <Flame className="w-3.5 h-3.5" style={{ color: 'var(--saathi-primary)' }} />
                    <span>Truth or Dare</span>
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => onStartGame('trivia')}
                    className="text-xs px-3.5 py-2 min-h-[40px] flex items-center gap-2 font-medium cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--saathi-surface-elevated)',
                      color: 'var(--saathi-text)',
                      border: '1px solid var(--saathi-border)',
                      borderRadius: 'var(--saathi-radius)',
                    }}
                  >
                    <HelpCircle className="w-3.5 h-3.5" style={{ color: 'var(--saathi-primary)' }} />
                    <span>Trivia Quiz</span>
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => onStartGame('rapid_fire')}
                    className="text-xs px-3.5 py-2 min-h-[40px] flex items-center gap-2 font-medium cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--saathi-surface-elevated)',
                      color: 'var(--saathi-text)',
                      border: '1px solid var(--saathi-border)',
                      borderRadius: 'var(--saathi-radius)',
                    }}
                  >
                    <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--saathi-primary)' }} />
                    <span>Rapid Fire</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div
              className="mt-6 sm:mt-12 p-5 sm:p-6 space-y-4"
              style={{
                backgroundColor: 'var(--saathi-surface)',
                border: '1px solid var(--saathi-border)',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              <div className="flex items-center gap-3.5">
                <AvatarImg
                  src={companion.avatarUrl}
                  name={companion.name}
                  sizeClass="w-14 h-14"
                  accentHex={companion.accentHex}
                />
                <div>
                  <h2 className="font-display text-base sm:text-lg font-semibold">
                    {companion.name}
                  </h2>
                  <p
                    className="text-xs sm:text-sm"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    {companion.tagline}
                  </p>
                </div>
              </div>

              <p
                className="text-sm leading-relaxed"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                {companion.personaPrompt}
              </p>

              <div className="space-y-2 pt-1">
                <p
                  className="text-xs font-medium"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  Start a conversation
                </p>
                <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                  {companion.starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={!isPowerOn || sending}
                      onClick={() => onStarterClick(prompt)}
                      className="text-left text-xs px-3.5 py-2.5 min-h-[40px] transition-colors cursor-pointer disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--saathi-surface-elevated)',
                        color: 'var(--saathi-text)',
                        border: '1px solid var(--saathi-border)',
                        borderRadius: 'var(--saathi-radius)',
                      }}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <p
                  className="text-xs font-medium"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  Or play a game with {companion.name}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!isPowerOn || sending}
                    onClick={() => onStartGame('truth_or_dare')}
                    className="text-xs px-3.5 py-2 min-h-[40px] flex items-center gap-2 font-medium cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--saathi-surface-elevated)',
                      color: 'var(--saathi-text)',
                      border: '1px solid var(--saathi-border)',
                      borderRadius: 'var(--saathi-radius)',
                    }}
                  >
                    <Flame className="w-3.5 h-3.5" style={{ color: 'var(--saathi-primary)' }} />
                    <span>Truth or Dare</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isPowerOn || sending}
                    onClick={() => onStartGame('trivia')}
                    className="text-xs px-3.5 py-2 min-h-[40px] flex items-center gap-2 font-medium cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--saathi-surface-elevated)',
                      color: 'var(--saathi-text)',
                      border: '1px solid var(--saathi-border)',
                      borderRadius: 'var(--saathi-radius)',
                    }}
                  >
                    <HelpCircle className="w-3.5 h-3.5" style={{ color: 'var(--saathi-primary)' }} />
                    <span>Trivia Quiz</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isPowerOn || sending}
                    onClick={() => onStartGame('rapid_fire')}
                    className="text-xs px-3.5 py-2 min-h-[40px] flex items-center gap-2 font-medium cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--saathi-surface-elevated)',
                      color: 'var(--saathi-text)',
                      border: '1px solid var(--saathi-border)',
                      borderRadius: 'var(--saathi-radius)',
                    }}
                  >
                    <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--saathi-primary)' }} />
                    <span>Rapid Fire</span>
                  </button>
                </div>
              </div>
            </div>
          )
        ) : (
          messages.map((msg) => {
            const dayKey = getCalendarDayKey(msg.createdAt);
            const showDateDivider = dayKey !== lastDayKey;
            lastDayKey = dayKey;
            const isUser = msg.role === 'user';
            const isThisVoiceActive = ttsMessageId === msg.id;
            const speaker =
              !isUser && msg.companionId
                ? getCompanionById(msg.companionId)
                : companion;
            const isActiveSearchMatch = activeMatchMessageId === msg.id;
            const gameMeta = msg.gameMeta;

            return (
              <div
                key={msg.id}
                ref={(el) => {
                  messageRefs.current[msg.id] = el;
                }}
                className="space-y-3"
              >
                {showDateDivider ? (
                  <div className="flex justify-center py-1.5">
                    <span
                      className="px-3 py-1 rounded-full text-[11px] font-medium font-mono-tabular"
                      style={{
                        backgroundColor: 'var(--saathi-surface)',
                        color: 'var(--saathi-text-muted)',
                        border: '1px solid var(--saathi-border)',
                      }}
                    >
                      {getDateDividerLabel(msg.createdAt)}
                    </span>
                  </div>
                ) : null}

                <div
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] sm:max-w-[75%] px-3.5 py-2.5 space-y-2 transition-shadow ${
                      isUser ? 'ml-8' : 'mr-8'
                    }`}
                    style={{
                      backgroundColor: isUser
                        ? 'var(--saathi-user-bubble)'
                        : 'var(--saathi-assistant-bubble)',
                      color: isUser
                        ? 'var(--saathi-user-bubble-text)'
                        : 'var(--saathi-text)',
                      border: isActiveSearchMatch
                        ? '1px solid var(--saathi-primary)'
                        : isUser
                          ? '1px solid transparent'
                          : '1px solid var(--saathi-border)',
                      boxShadow: isActiveSearchMatch
                        ? '0 0 0 2px color-mix(in oklch, var(--saathi-primary) 35%, transparent)'
                        : undefined,
                      borderRadius: 'var(--saathi-radius)',
                    }}
                  >
                    {isGroupMode && !isUser ? (
                      <div className="flex items-center gap-2 pb-0.5">
                        <AvatarImg
                          src={speaker.avatarUrl}
                          name={speaker.name}
                          sizeClass="w-5 h-5"
                          accentHex={speaker.accentHex}
                        />
                        <span
                          className="text-xs font-semibold"
                          style={{ color: speaker.accentHex }}
                        >
                          {speaker.name}
                        </span>
                        <span
                          className="text-[11px]"
                          style={{ color: 'var(--saathi-text-muted)' }}
                        >
                          · {speaker.roleLabel}
                        </span>
                      </div>
                    ) : null}

                    {gameMeta ? (
                      <div
                        className="flex items-center gap-1.5 text-xs font-medium"
                        style={{ color: 'var(--saathi-primary)' }}
                      >
                        <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{gameMeta.promptTitle || 'Game'}</span>
                        <span style={{ color: 'var(--saathi-text-muted)' }}>·</span>
                        <span
                          className="font-mono-tabular"
                          style={{ color: 'var(--saathi-text-muted)' }}
                        >
                          Round {gameMeta.roundNumber}
                        </span>
                      </div>
                    ) : null}

                    {msg.images && msg.images.length > 0 ? (
                      <div
                        className={`grid gap-1.5 ${
                          msg.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                        }`}
                      >
                        {msg.images.map((img, idx) => (
                          <button
                            key={`${msg.id}-img-${idx}`}
                            type="button"
                            onClick={() => setLightboxSrc(img.dataUrl)}
                            className="overflow-hidden rounded-lg block cursor-zoom-in"
                          >
                            <img
                              src={img.dataUrl}
                              alt={`Attachment ${idx + 1}`}
                              className="w-full max-h-56 object-cover rounded-lg"
                            />
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {msg.audio ? (
                      <VoiceNoteBubble
                        messageId={msg.id}
                        audio={msg.audio}
                        activeAudioMsgId={activeAudioMsgId}
                        onSetActiveAudioMsgId={setActiveAudioMsgId}
                        searchQuery={searchQuery}
                      />
                    ) : msg.content ? (
                      <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                        {renderHighlightedText(msg.content, searchQuery)}
                      </p>
                    ) : null}

                    {gameMeta?.options && gameMeta.options.length > 0 ? (
                      <div
                        className={`pt-1 grid gap-1.5 ${
                          gameMeta.gameType === 'rapid_fire'
                            ? 'grid-cols-1 sm:grid-cols-2'
                            : 'grid-cols-1'
                        }`}
                      >
                        {gameMeta.options.map((opt, idx) => {
                          const hasPicked = gameMeta.selectedOptionIndex !== undefined;
                          const isPicked = gameMeta.selectedOptionIndex === idx;
                          const isTrivia = gameMeta.gameType === 'trivia';
                          const isCorrect =
                            isTrivia && gameMeta.correctOptionIndex === idx;
                          const showCorrect = hasPicked && isCorrect;
                          const showWrong = hasPicked && isPicked && !isCorrect;

                          let borderColor = 'var(--saathi-border)';
                          let bgColor = 'var(--saathi-surface-elevated)';
                          if (showCorrect) {
                            borderColor = '#10b981';
                            bgColor = 'color-mix(in oklch, #10b981 18%, var(--saathi-surface-elevated))';
                          } else if (showWrong) {
                            borderColor = '#f43f5e';
                            bgColor = 'color-mix(in oklch, #f43f5e 18%, var(--saathi-surface-elevated))';
                          } else if (!isTrivia && isPicked) {
                            borderColor = 'var(--saathi-primary)';
                            bgColor = 'color-mix(in oklch, var(--saathi-primary) 18%, var(--saathi-surface-elevated))';
                          }

                          return (
                            <button
                              key={`${msg.id}-opt-${idx}`}
                              type="button"
                              disabled={hasPicked || sending || !isPowerOn}
                              onClick={() =>
                                onGameChoice(msg.id, { optionIndex: idx })
                              }
                              className="w-full min-h-[42px] px-3 py-2 text-left text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:cursor-default"
                              style={{
                                backgroundColor: bgColor,
                                color: 'var(--saathi-text)',
                                border: `1px solid ${borderColor}`,
                                borderRadius: 'var(--saathi-radius)',
                                opacity:
                                  hasPicked && !isPicked && !showCorrect ? 0.55 : 1,
                              }}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span
                                  className="font-mono-tabular font-semibold shrink-0"
                                  style={{ color: 'var(--saathi-primary)' }}
                                >
                                  {OPTION_LETTERS[idx] ?? idx + 1}.
                                </span>
                                <span className="break-words">{opt}</span>
                              </span>

                              {showCorrect ? (
                                <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-400 shrink-0">
                                  <CheckCircle2 className="w-4 h-4" />
                                  <span>Correct</span>
                                </span>
                              ) : showWrong ? (
                                <span className="flex items-center gap-1 text-[11px] font-semibold text-rose-400 shrink-0">
                                  <XCircle className="w-4 h-4" />
                                  <span>Picked</span>
                                </span>
                              ) : !isTrivia && isPicked ? (
                                <span
                                  className="flex items-center gap-1 text-[11px] font-semibold shrink-0"
                                  style={{ color: 'var(--saathi-primary)' }}
                                >
                                  <Check className="w-4 h-4" />
                                  <span>Picked</span>
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {gameMeta?.actionButtons && gameMeta.actionButtons.length > 0 ? (
                      <div className="pt-1 flex flex-wrap gap-2">
                        {gameMeta.actionButtons.map((btnLabel) => {
                          const hasActed = Boolean(gameMeta.selectedAction);
                          const isChosen = gameMeta.selectedAction === btnLabel;
                          return (
                            <button
                              key={`${msg.id}-act-${btnLabel}`}
                              type="button"
                              disabled={hasActed || sending || !isPowerOn}
                              onClick={() =>
                                onGameChoice(msg.id, { actionLabel: btnLabel })
                              }
                              className="h-10 px-3.5 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-default whitespace-nowrap"
                              style={{
                                backgroundColor: isChosen
                                  ? 'var(--saathi-primary)'
                                  : 'var(--saathi-surface-elevated)',
                                color: isChosen
                                  ? 'var(--saathi-primary-text)'
                                  : 'var(--saathi-text)',
                                border: '1px solid var(--saathi-border)',
                                borderRadius: 'var(--saathi-radius)',
                                opacity: hasActed && !isChosen ? 0.5 : 1,
                              }}
                            >
                              {isChosen ? <Check className="w-3.5 h-3.5" /> : null}
                              <span>{btnLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    <div className="flex items-center justify-between gap-3 pt-0.5">
                      <span
                        className="text-[10px] font-mono-tabular opacity-75"
                      >
                        {formatMessageTime(msg.createdAt)}
                      </span>

                      {!isUser && msg.content ? (
                        <button
                          type="button"
                          onClick={() => onPlayVoice(msg, msg.companionId)}
                          aria-label={
                            isThisVoiceActive && ttsState === 'playing'
                              ? 'Stop voice playback'
                              : `Play ${speaker.name} voice response`
                          }
                          className="h-7 px-2 rounded-md flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer"
                          style={{
                            backgroundColor: isThisVoiceActive
                              ? 'var(--saathi-primary)'
                              : 'var(--saathi-surface-elevated)',
                            color: isThisVoiceActive
                              ? 'var(--saathi-primary-text)'
                              : 'var(--saathi-text-muted)',
                          }}
                        >
                          {isThisVoiceActive && ttsState === 'loading' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : isThisVoiceActive && ttsState === 'playing' ? (
                            <Square className="w-3 h-3 fill-current" />
                          ) : (
                            <Volume2 className="w-3 h-3" />
                          )}
                          <span>
                            {isThisVoiceActive && ttsState === 'playing'
                              ? 'Stop'
                              : 'Listen'}
                          </span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {sending && !isGroupMode && streamingContent ? (
          <div className="flex justify-start">
            <div
              className="max-w-[85%] sm:max-w-[75%] px-3.5 py-2.5 space-y-1.5 mr-8"
              style={{
                backgroundColor: 'var(--saathi-assistant-bubble)',
                color: 'var(--saathi-text)',
                border: '1px solid var(--saathi-border)',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                {streamingContent}
                <span
                  className="inline-block w-1.5 h-4 ml-1 align-middle animate-pulse rounded-xs"
                  style={{ backgroundColor: 'var(--saathi-primary)' }}
                  aria-hidden="true"
                />
              </p>
            </div>
          </div>
        ) : sending ? (
          <TypingIndicator
            companion={isGroupMode ? (groupMembers[0] ?? companion) : companion}
            labelOverride={isGroupMode ? 'Saathi Squad is replying...' : undefined}
          />
        ) : null}

        <div ref={bottomRef} />
      </div>

      {lightboxSrc ? (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setLightboxSrc(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxSrc(null)}
            className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
            aria-label="Close image preview"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxSrc}
            alt="Full attachment preview"
            className="max-w-full max-h-[85vh] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}
    </div>
  );
}
