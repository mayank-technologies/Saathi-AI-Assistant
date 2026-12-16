import { getCompanionById, type CompanionId } from '../lib/personas.ts';
import type {
  ChatHistoryRecord,
  ChatMessage,
  GroupChatRecord,
  UserProfile,
} from '../types/chat.ts';

const PROFILE_KEY = 'saathi_local_profile_v1';
const CHATS_KEY = 'saathi_local_chats_v1';
const GROUP_KEY = 'saathi_local_group_v1';

function compactMessagesForStorage(messages: ChatMessage[], maxCount = 120): ChatMessage[] {
  const sliced = messages.slice(-maxCount);
  // Strip heavy base64 media payloads from older messages if needed
  return sliced.map((msg, idx) => {
    const isRecent = idx >= sliced.length - 12;
    if (isRecent) return msg;
    if (!msg.images && !msg.audio) return msg;
    return {
      ...msg,
      images: undefined,
      audio: msg.audio
        ? {
            mimeType: msg.audio.mimeType,
            dataUrl: '',
            durationSec: msg.audio.durationSec,
            transcript: msg.audio.transcript,
          }
        : undefined,
    };
  });
}

function writeStorageSafe(key: string, value: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Best-effort quota protection
  }
}

export function loadLocalProfile(): UserProfile | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    if (!parsed || typeof parsed.localUserId !== 'string' || !parsed.name) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveLocalProfile(profile: UserProfile | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (!profile) {
    window.localStorage.removeItem(PROFILE_KEY);
    return;
  }
  writeStorageSafe(PROFILE_KEY, JSON.stringify(profile));
}

export function loadLocalHistories(): Record<string, ChatHistoryRecord> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(CHATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ChatHistoryRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalHistories(
  histories: Record<string, ChatHistoryRecord>,
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CHATS_KEY, JSON.stringify(histories));
  } catch {
    const compacted: Record<string, ChatHistoryRecord> = {};
    for (const [cid, record] of Object.entries(histories)) {
      if (!record) continue;
      compacted[cid] = {
        ...record,
        messages: compactMessagesForStorage(record.messages, 60),
      };
    }
    writeStorageSafe(CHATS_KEY, JSON.stringify(compacted));
  }
}

export function saveLocalCompanionThread(
  localUserId: string,
  companionId: CompanionId,
  messages: ChatMessage[],
): void {
  const existing = loadLocalHistories();
  const firstUserLine = messages.find((m) => m.role === 'user')?.content;
  const title = firstUserLine
    ? firstUserLine.slice(0, 48)
    : `${getCompanionById(companionId).name} Chat`;
  const now = new Date().toISOString();
  const prev = existing[companionId];
  existing[companionId] = {
    id: prev?.id ?? 0,
    localUserId,
    threadId: `${localUserId}__${companionId}`,
    companionId,
    title,
    messages: compactMessagesForStorage(messages),
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
  saveLocalHistories(existing);
}

export function deleteLocalCompanionThread(companionId: CompanionId): void {
  const existing = loadLocalHistories();
  delete existing[companionId];
  saveLocalHistories(existing);
}

export function createDefaultLocalGroupChat(localUserId = ''): GroupChatRecord {
  const now = new Date().toISOString();
  return {
    id: 0,
    localUserId,
    groupId: localUserId ? `${localUserId}__squad` : 'squad',
    title: 'Saathi Squad',
    memberIds: ['kashish', 'karan', 'riya'],
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function loadLocalGroupChat(localUserId = ''): GroupChatRecord {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultLocalGroupChat(localUserId);
  }
  try {
    const raw = window.localStorage.getItem(GROUP_KEY);
    if (!raw) return createDefaultLocalGroupChat(localUserId);
    const parsed = JSON.parse(raw) as GroupChatRecord;
    if (!parsed || !Array.isArray(parsed.memberIds) || parsed.memberIds.length < 2) {
      return createDefaultLocalGroupChat(localUserId);
    }
    return parsed;
  } catch {
    return createDefaultLocalGroupChat(localUserId);
  }
}

export function saveLocalGroupChat(groupChat: GroupChatRecord): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const payload: GroupChatRecord = {
    ...groupChat,
    messages: compactMessagesForStorage(groupChat.messages),
  };
  try {
    window.localStorage.setItem(GROUP_KEY, JSON.stringify(payload));
  } catch {
    writeStorageSafe(
      GROUP_KEY,
      JSON.stringify({
        ...groupChat,
        messages: compactMessagesForStorage(groupChat.messages, 50),
      }),
    );
  }
}

export function clearAllLocalSaathiData(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.removeItem(PROFILE_KEY);
  window.localStorage.removeItem(CHATS_KEY);
  window.localStorage.removeItem(GROUP_KEY);
}
