import { useState } from 'react';
import {
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Users,
} from 'lucide-react';
import {
  COMPANIONS,
  getCompanionById,
  type CompanionId,
} from '../lib/personas.ts';
import type { ChatHistoryRecord, GroupChatRecord } from '../types/chat.ts';
import { AvatarImg } from './AvatarImg.tsx';

export type ActiveChatView = CompanionId | 'group';

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'saathi_sidebar_collapsed_v1';

function readInitialCollapsedState(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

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
  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsedState);

  const handleToggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem(
            SIDEBAR_COLLAPSED_STORAGE_KEY,
            String(next),
          );
        } catch {
          // Ignore storage quota errors
        }
      }
      return next;
    });
  };

  const isGroupActive = activeView === 'group';
  const groupMsgCount = groupChat.messages.length;
  const lastGroupMsg =
    groupMsgCount > 0 ? groupChat.messages[groupMsgCount - 1] : null;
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

      {/* Desktop Companion Rail (Expanded ~272px / Collapsed ~76px Icon Rail) */}
      <aside
        aria-label="Desktop companion sidebar"
        className={`hidden lg:flex shrink-0 flex-col border-r h-full transition-colors duration-200 ${
          collapsed ? 'lg:w-[76px]' : 'lg:w-[272px]'
        }`}
        style={{
          backgroundColor: 'var(--saathi-surface)',
          borderColor: 'var(--saathi-border)',
        }}
      >
        {/* Top Sidebar Bar */}
        {collapsed ? (
          <div
            className="h-16 px-2 flex items-center justify-center border-b shrink-0"
            style={{ borderColor: 'var(--saathi-border)' }}
          >
            <button
              type="button"
              onClick={handleToggleCollapse}
              aria-expanded={false}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-all duration-150 cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2"
              style={{
                backgroundColor: 'var(--saathi-surface-elevated)',
                color: 'var(--saathi-text)',
                border: '1px solid var(--saathi-border)',
              }}
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div
            className="px-3.5 h-16 flex items-center justify-between gap-2 border-b shrink-0"
            style={{ borderColor: 'var(--saathi-border)' }}
          >
            <span className="font-display text-[15px] font-bold tracking-tight truncate">
              Saathi AI Assistant
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onOpenSettings}
                title="Settings"
                aria-label="Open Settings"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg transition-colors cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleToggleCollapse}
                aria-expanded={true}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg transition-colors cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2"
                style={{
                  backgroundColor: 'var(--saathi-surface-elevated)',
                  color: 'var(--saathi-text)',
                  border: '1px solid var(--saathi-border)',
                }}
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Companion Navigation List / Compact Avatar Rail */}
        {collapsed ? (
          <div className="flex-1 overflow-y-auto saathi-scroll py-3 px-2 flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectView('group')}
              aria-label="Saathi Squad"
              aria-current={isGroupActive ? 'page' : undefined}
              title={`Saathi Squad · ${groupChat.memberIds.length} in room`}
              className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2"
              style={{
                backgroundColor: isGroupActive
                  ? 'color-mix(in oklch, var(--saathi-primary) 16%, var(--saathi-surface-elevated))'
                  : 'var(--saathi-surface-elevated)',
                border: isGroupActive
                  ? '1.5px solid var(--saathi-primary)'
                  : '1px solid var(--saathi-border)',
                color: isGroupActive
                  ? 'var(--saathi-primary)'
                  : 'var(--saathi-text-muted)',
                boxShadow: isGroupActive
                  ? '0 0 14px color-mix(in oklch, var(--saathi-primary) 28%, transparent)'
                  : 'none',
              }}
            >
              <Users className="w-5 h-5" />
            </button>

            <div
              className="w-8 h-px my-0.5 shrink-0"
              style={{ backgroundColor: 'var(--saathi-border)' }}
            />

            {COMPANIONS.map((companion) => {
              const isActive = activeView === companion.id;
              return (
                <button
                  key={companion.id}
                  type="button"
                  onClick={() => onSelectView(companion.id)}
                  aria-label={`${companion.name} (${companion.roleLabel})`}
                  aria-current={isActive ? 'page' : undefined}
                  title={`${companion.name} · ${companion.roleLabel}`}
                  className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-all duration-150 cursor-pointer hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2"
                  style={{
                    border: isActive
                      ? '2px solid var(--saathi-primary)'
                      : '1px solid transparent',
                    boxShadow: isActive
                      ? '0 0 16px color-mix(in oklch, var(--saathi-primary) 32%, transparent)'
                      : 'none',
                    padding: '1px',
                  }}
                >
                  <AvatarImg
                    src={companion.avatarUrl}
                    name={companion.name}
                    sizeClass="w-10 h-10"
                    accentHex={companion.accentHex}
                  />
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto saathi-scroll p-2.5 space-y-1">
            {/* Group Squad Entry */}
            <button
              type="button"
              onClick={() => onSelectView('group')}
              aria-current={isGroupActive ? 'page' : undefined}
              className="w-full text-left px-2.5 py-2 flex items-center gap-2.5 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2"
              style={{
                backgroundColor: isGroupActive
                  ? 'color-mix(in oklch, var(--saathi-primary) 12%, var(--saathi-surface-elevated))'
                  : 'transparent',
                border: isGroupActive
                  ? '1px solid var(--saathi-primary)'
                  : '1px solid transparent',
                boxShadow: isGroupActive
                  ? '0 0 18px color-mix(in oklch, var(--saathi-primary) 18%, transparent)'
                  : 'none',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'var(--saathi-surface-elevated)',
                  border: isGroupActive
                    ? '1px solid var(--saathi-primary)'
                    : '1px solid var(--saathi-border)',
                  color: 'var(--saathi-primary)',
                }}
              >
                <Users className="w-[18px] h-[18px]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-[13px] font-semibold truncate">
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
              className="h-px mx-2 my-1.5"
              style={{ backgroundColor: 'var(--saathi-border)' }}
            />

            {COMPANIONS.map((companion) => {
              const isActive = activeView === companion.id;
              const thread = historiesByCompanion[companion.id];
              const msgCount = thread?.messages?.length ?? 0;
              const lastMsg =
                msgCount > 0
                  ? thread.messages[msgCount - 1]?.content
                  : companion.tagline;

              return (
                <button
                  key={companion.id}
                  type="button"
                  onClick={() => onSelectView(companion.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className="w-full text-left px-2.5 py-2 flex items-center gap-2.5 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2"
                  style={{
                    backgroundColor: isActive
                      ? 'color-mix(in oklch, var(--saathi-primary) 12%, var(--saathi-surface-elevated))'
                      : 'transparent',
                    border: isActive
                      ? '1px solid var(--saathi-primary)'
                      : '1px solid transparent',
                    boxShadow: isActive
                      ? '0 0 18px color-mix(in oklch, var(--saathi-primary) 18%, transparent)'
                      : 'none',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <AvatarImg
                    src={companion.avatarUrl}
                    name={companion.name}
                    sizeClass="w-10 h-10"
                    accentHex={companion.accentHex}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-[13px] font-semibold truncate">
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
        )}

        {/* Bottom Sidebar Footer */}
        {collapsed ? (
          <div
            className="py-2.5 border-t flex items-center justify-center shrink-0"
            style={{ borderColor: 'var(--saathi-border)' }}
          >
            <button
              type="button"
              onClick={onOpenSettings}
              title="Settings"
              aria-label="Open Settings"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div
            className="px-3.5 py-2.5 border-t text-[11px] flex items-center justify-between shrink-0"
            style={{
              borderColor: 'var(--saathi-border)',
              color: 'var(--saathi-text-muted)',
            }}
          >
            <span>6 Companions</span>
            <span>Made by Mayank</span>
          </div>
        )}
      </aside>
    </>
  );
}
