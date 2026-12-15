import { Settings, Users } from 'lucide-react';
import {
  COMPANIONS,
  getCompanionById,
  type CompanionId,
} from '../lib/personas.ts';
import type { ChatHistoryRecord, GroupChatRecord } from '../types/chat.ts';
import { AvatarImg } from './AvatarImg.tsx';

export type ActiveChatView = CompanionId | 'group';

interface CompanionSwitcherProps {
  activeView: ActiveChatView;
  onSelectView: (view: ActiveChatView) => void;
  historiesByCompanion: Record<string, ChatHistoryRecord>;
  groupChat: GroupChatRecord;
  onOpenSettings: () => void;
}

export function CompanionSwitcher({
  activeView,
  onSelectView,
  historiesByCompanion,
  groupChat,
  onOpenSettings,
}: CompanionSwitcherProps) {
  const isGroupActive = activeView === 'group';
  const groupMsgCount = groupChat.messages.length;
  const lastGroupMsg =
    groupMsgCount > 0
      ? groupChat.messages[groupMsgCount - 1]
      : null;
  const lastGroupPreview = lastGroupMsg
    ? lastGroupMsg.role === 'assistant' && lastGroupMsg.companionId
      ? `${getCompanionById(lastGroupMsg.companionId).name}: ${lastGroupMsg.content}`
      : lastGroupMsg.content
    : `${groupChat.memberIds.length} companions together`;

  return (
    <>
      {/* Mobile / Tablet Compact Top Switcher (~44px height) */}
      <nav
        aria-label="Companion switcher"
        className="lg:hidden shrink-0 h-11 flex items-center gap-1.5 px-2.5 overflow-x-auto no-scrollbar border-b"
        style={{
          backgroundColor: 'var(--saathi-surface)',
          borderColor: 'var(--saathi-border)',
        }}
      >
        <button
          type="button"
          onClick={() => onSelectView('group')}
          className="h-9 px-2.5 rounded-full flex items-center gap-2 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
          style={{
            backgroundColor: isGroupActive
              ? 'var(--saathi-primary)'
              : 'transparent',
            color: isGroupActive
              ? 'var(--saathi-primary-text)'
              : 'var(--saathi-text)',
            border: isGroupActive
              ? '1px solid transparent'
              : '1px solid var(--saathi-border)',
          }}
        >
          <span
            className="w-7 h-7 rounded-full flex items-center justify-center"
            style={{
              backgroundColor: isGroupActive
                ? 'color-mix(in oklch, var(--saathi-primary-text) 14%, transparent)'
                : 'var(--saathi-surface-elevated)',
            }}
          >
            <Users className="w-3.5 h-3.5" />
          </span>
          <span className="text-xs font-semibold whitespace-nowrap">
            Squad
          </span>
        </button>

        {COMPANIONS.map((companion) => {
          const isActive = activeView === companion.id;
          return (
            <button
              key={companion.id}
              type="button"
              onClick={() => onSelectView(companion.id)}
              className="h-9 px-2.5 rounded-full flex items-center gap-2 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: isActive
                  ? 'var(--saathi-primary)'
                  : 'transparent',
                color: isActive
                  ? 'var(--saathi-primary-text)'
                  : 'var(--saathi-text)',
                border: isActive
                  ? '1px solid transparent'
                  : '1px solid var(--saathi-border)',
              }}
            >
              <AvatarImg
                src={companion.avatarUrl}
                name={companion.name}
                sizeClass="w-7 h-7"
                accentHex={companion.accentHex}
              />
              <span className="text-xs font-semibold whitespace-nowrap">
                {companion.name}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Desktop Companion Rail */}
      <aside
        className="hidden lg:flex lg:w-76 xl:w-80 shrink-0 flex-col border-r h-full"
        style={{
          backgroundColor: 'var(--saathi-surface)',
          borderColor: 'var(--saathi-border)',
        }}
      >
        <div
          className="px-4 h-16 flex items-center justify-between border-b shrink-0"
          style={{ borderColor: 'var(--saathi-border)' }}
        >
          <span className="font-display text-base font-bold tracking-tight whitespace-nowrap">
            Saathi AI Assistant
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg transition-colors cursor-pointer hover:opacity-80"
            style={{ color: 'var(--saathi-text-muted)' }}
            aria-label="Open Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto saathi-scroll p-2.5 space-y-1.5">
          {/* Group Squad Entry */}
          <button
            type="button"
            onClick={() => onSelectView('group')}
            className="w-full text-left p-2.5 flex items-center gap-3 transition-colors cursor-pointer"
            style={{
              backgroundColor: isGroupActive
                ? 'var(--saathi-surface-elevated)'
                : 'transparent',
              border: isGroupActive
                ? '1px solid var(--saathi-primary)'
                : '1px solid transparent',
              borderRadius: 'var(--saathi-radius)',
            }}
          >
            <div
              className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--saathi-surface-elevated)',
                border: '1px solid var(--saathi-border)',
                color: 'var(--saathi-primary)',
              }}
            >
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-semibold truncate">
                  Saathi Squad
                </span>
                <span
                  className="text-[11px] font-mono-tabular shrink-0"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  {groupMsgCount > 0
                    ? `${groupMsgCount}`
                    : `${groupChat.memberIds.length} in room`}
                </span>
              </div>
              <p
                className="text-xs truncate mt-0.5"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                {lastGroupPreview}
              </p>
            </div>
          </button>

          <div
            className="h-px mx-2 my-1"
            style={{ backgroundColor: 'var(--saathi-border)' }}
          />

          {COMPANIONS.map((companion) => {
            const isActive = activeView === companion.id;
            const thread = historiesByCompanion[companion.id];
            const msgCount = thread?.messages?.length ?? 0;
            const lastMsg =
              msgCount > 0 ? thread.messages[msgCount - 1]?.content : companion.tagline;

            return (
              <button
                key={companion.id}
                type="button"
                onClick={() => onSelectView(companion.id)}
                className="w-full text-left p-2.5 flex items-center gap-3 transition-colors cursor-pointer"
                style={{
                  backgroundColor: isActive
                    ? 'var(--saathi-surface-elevated)'
                    : 'transparent',
                  border: isActive
                    ? '1px solid var(--saathi-primary)'
                    : '1px solid transparent',
                  borderRadius: 'var(--saathi-radius)',
                }}
              >
                <AvatarImg
                  src={companion.avatarUrl}
                  name={companion.name}
                  sizeClass="w-11 h-11"
                  accentHex={companion.accentHex}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold truncate">
                      {companion.name}
                    </span>
                    <span
                      className="text-[11px] font-mono-tabular shrink-0"
                      style={{ color: 'var(--saathi-text-muted)' }}
                    >
                      {msgCount > 0 ? `${msgCount}` : companion.roleLabel}
                    </span>
                  </div>
                  <p
                    className="text-xs truncate mt-0.5"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    {lastMsg}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        <div
          className="px-4 py-3 border-t text-xs flex items-center justify-between shrink-0"
          style={{
            borderColor: 'var(--saathi-border)',
            color: 'var(--saathi-text-muted)',
          }}
        >
          <span>6 Companions</span>
          <span>Made by Mayank</span>
        </div>
      </aside>
    </>
  );
}
