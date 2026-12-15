import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  appSettings,
  appUsers,
  chatHistories,
  complaints,
  groupChats,
  type StoredChatMessage,
} from './schema.ts';
import {
  DEFAULT_FLIRT_LEVELS,
  type CompanionId,
  type FlirtLevelsMap,
  type SupportedLanguage,
  type UserGender,
} from '../lib/personas.ts';
import type { ThemeId } from '../lib/themes.ts';

export function buildNameUserId(name: string): string {
  const slug =
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'user';
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${slug}_${suffix}`;
}

export async function createAppUserFromOnboarding(params: {
  name: string;
  gender: UserGender;
  language: SupportedLanguage;
  theme: ThemeId;
}) {
  try {
    const cleanName = params.name.trim().slice(0, 60) || 'Dost';
    const localUserId = buildNameUserId(cleanName);

    const result = await db
      .insert(appUsers)
      .values({
        localUserId,
        name: cleanName,
        gender: params.gender,
        language: params.language,
        theme: params.theme,
        romanticMode: false,
        flirtLevels: DEFAULT_FLIRT_LEVELS,
        autoVoice: false,
        lastActive: new Date(),
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database createAppUserFromOnboarding failed:', error);
    throw new Error('Unable to create user profile.', { cause: error });
  }
}

export async function getAppUserByLocalId(localUserId: string) {
  try {
    const rows = await db
      .select()
      .from(appUsers)
      .where(eq(appUsers.localUserId, localUserId))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getAppUserByLocalId failed:', error);
    throw new Error('Unable to load user profile.', { cause: error });
  }
}

export async function touchAppUserActivity(localUserId: string) {
  try {
    await db
      .update(appUsers)
      .set({ lastActive: new Date() })
      .where(eq(appUsers.localUserId, localUserId));
  } catch (error) {
    console.error('Database touchAppUserActivity failed:', error);
  }
}

export async function updateAppUserProfile(
  localUserId: string,
  updates: {
    name?: string;
    gender?: UserGender;
    language?: SupportedLanguage;
    theme?: ThemeId;
    romanticMode?: boolean;
    flirtLevels?: FlirtLevelsMap;
    autoVoice?: boolean;
  },
) {
  try {
    const setData: Record<string, unknown> = { lastActive: new Date() };
    if (typeof updates.name === 'string' && updates.name.trim()) {
      setData.name = updates.name.trim().slice(0, 60);
    }
    if (updates.gender) setData.gender = updates.gender;
    if (updates.language) setData.language = updates.language;
    if (updates.theme) setData.theme = updates.theme;
    if (typeof updates.romanticMode === 'boolean') {
      setData.romanticMode = updates.romanticMode;
    }
    if (updates.flirtLevels) {
      setData.flirtLevels = updates.flirtLevels;
    }
    if (typeof updates.autoVoice === 'boolean') {
      setData.autoVoice = updates.autoVoice;
    }

    const result = await db
      .update(appUsers)
      .set(setData)
      .where(eq(appUsers.localUserId, localUserId))
      .returning();

    return result[0] ?? null;
  } catch (error) {
    console.error('Database updateAppUserProfile failed:', error);
    throw new Error('Unable to save profile preferences.', { cause: error });
  }
}

export async function getAllChatHistoriesForUser(localUserId: string) {
  try {
    return await db
      .select()
      .from(chatHistories)
      .where(eq(chatHistories.localUserId, localUserId))
      .orderBy(desc(chatHistories.updatedAt));
  } catch (error) {
    console.error('Database getAllChatHistoriesForUser failed:', error);
    throw new Error('Unable to load chat history.', { cause: error });
  }
}

export async function upsertChatHistory(params: {
  localUserId: string;
  companionId: CompanionId;
  title: string;
  messages: StoredChatMessage[];
}) {
  try {
    const threadId = `${params.localUserId}__${params.companionId}`;
    const result = await db
      .insert(chatHistories)
      .values({
        localUserId: params.localUserId,
        threadId,
        companionId: params.companionId,
        title: params.title.slice(0, 120) || 'New Conversation',
        messages: params.messages,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: chatHistories.threadId,
        set: {
          title: params.title.slice(0, 120) || 'New Conversation',
          messages: params.messages,
          updatedAt: new Date(),
        },
      })
      .returning();

    await db
      .update(appUsers)
      .set({ lastActive: new Date() })
      .where(eq(appUsers.localUserId, params.localUserId));

    return result[0];
  } catch (error) {
    console.error('Database upsertChatHistory failed:', error);
    throw new Error('Unable to save conversation.', { cause: error });
  }
}

export async function deleteChatHistoryForCompanion(
  localUserId: string,
  companionId: CompanionId,
) {
  try {
    await db
      .delete(chatHistories)
      .where(
        and(
          eq(chatHistories.localUserId, localUserId),
          eq(chatHistories.companionId, companionId),
        ),
      );
  } catch (error) {
    console.error('Database deleteChatHistoryForCompanion failed:', error);
    throw new Error('Unable to clear conversation.', { cause: error });
  }
}

export async function getGroupChatForUser(localUserId: string) {
  try {
    const groupId = `${localUserId}__squad`;
    const rows = await db
      .select()
      .from(groupChats)
      .where(eq(groupChats.groupId, groupId))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getGroupChatForUser failed:', error);
    throw new Error('Unable to load group chat.', { cause: error });
  }
}

export async function upsertGroupChat(params: {
  localUserId: string;
  title: string;
  memberIds: CompanionId[];
  messages: StoredChatMessage[];
}) {
  try {
    const groupId = `${params.localUserId}__squad`;
    const result = await db
      .insert(groupChats)
      .values({
        localUserId: params.localUserId,
        groupId,
        title: params.title.slice(0, 120) || 'Saathi Squad',
        memberIds: params.memberIds,
        messages: params.messages,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: groupChats.groupId,
        set: {
          title: params.title.slice(0, 120) || 'Saathi Squad',
          memberIds: params.memberIds,
          messages: params.messages,
          updatedAt: new Date(),
        },
      })
      .returning();

    await db
      .update(appUsers)
      .set({ lastActive: new Date() })
      .where(eq(appUsers.localUserId, params.localUserId));

    return result[0];
  } catch (error) {
    console.error('Database upsertGroupChat failed:', error);
    throw new Error('Unable to save group chat.', { cause: error });
  }
}

export async function deleteGroupChatForUser(localUserId: string) {
  try {
    const groupId = `${localUserId}__squad`;
    await db
      .delete(groupChats)
      .where(eq(groupChats.groupId, groupId));
  } catch (error) {
    console.error('Database deleteGroupChatForUser failed:', error);
    throw new Error('Unable to clear group chat.', { cause: error });
  }
}

export async function listAllUsersWithChatStats() {
  try {
    const users = await db
      .select()
      .from(appUsers)
      .orderBy(desc(appUsers.lastActive));
    const histories = await db.select().from(chatHistories);

    const statsById = new Map<
      string,
      { threadCount: number; messageCount: number }
    >();
    for (const h of histories) {
      const current = statsById.get(h.localUserId) ?? {
        threadCount: 0,
        messageCount: 0,
      };
      current.threadCount += 1;
      current.messageCount += Array.isArray(h.messages) ? h.messages.length : 0;
      statsById.set(h.localUserId, current);
    }

    return users.map((u) => {
      const stats = statsById.get(u.localUserId) ?? {
        threadCount: 0,
        messageCount: 0,
      };
      return {
        ...u,
        threadCount: stats.threadCount,
        messageCount: stats.messageCount,
      };
    });
  } catch (error) {
    console.error('Database listAllUsersWithChatStats failed:', error);
    throw new Error('Unable to load user directory.', { cause: error });
  }
}

export async function adminUpdateUserRomanticSettings(
  localUserId: string,
  updates: {
    romanticMode?: boolean;
    flirtLevels?: FlirtLevelsMap;
  },
) {
  try {
    const setData: Record<string, unknown> = {};
    if (typeof updates.romanticMode === 'boolean') {
      setData.romanticMode = updates.romanticMode;
    }
    if (updates.flirtLevels) {
      setData.flirtLevels = updates.flirtLevels;
    }
    const result = await db
      .update(appUsers)
      .set(setData)
      .where(eq(appUsers.localUserId, localUserId))
      .returning();
    return result[0] ?? null;
  } catch (error) {
    console.error('Database adminUpdateUserRomanticSettings failed:', error);
    throw new Error('Unable to update user romantic settings.', {
      cause: error,
    });
  }
}

export async function adminDeleteAllUserChats(
  localUserId: string,
  companionId?: CompanionId,
) {
  try {
    if (companionId) {
      await db
        .delete(chatHistories)
        .where(
          and(
            eq(chatHistories.localUserId, localUserId),
            eq(chatHistories.companionId, companionId),
          ),
        );
    } else {
      await db
        .delete(chatHistories)
        .where(eq(chatHistories.localUserId, localUserId));
    }
  } catch (error) {
    console.error('Database adminDeleteAllUserChats failed:', error);
    throw new Error('Unable to delete user chat history.', { cause: error });
  }
}

const ADMIN_SECRET_HASH_KEY = 'admin_secret_hash';

export async function getAdminSecretHash(): Promise<string | null> {
  try {
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, ADMIN_SECRET_HASH_KEY))
      .limit(1);
    return rows[0]?.value ?? null;
  } catch (error) {
    console.error('Database getAdminSecretHash failed:', error);
    throw new Error('Unable to read admin configuration.', { cause: error });
  }
}

export async function claimAdminSecretHash(hashedValue: string): Promise<boolean> {
  try {
    const inserted = await db
      .insert(appSettings)
      .values({
        key: ADMIN_SECRET_HASH_KEY,
        value: hashedValue,
        updatedAt: new Date(),
      })
      .onConflictDoNothing({ target: appSettings.key })
      .returning();

    return inserted.length > 0;
  } catch (error) {
    console.error('Database claimAdminSecretHash failed:', error);
    throw new Error('Unable to initialize admin passcode.', { cause: error });
  }
}

export async function createComplaint(params: {
  localUserId: string;
  userName: string;
  companionId: CompanionId;
  summary: string;
  userQuote: string;
  assistantNote: string;
}) {
  try {
    const result = await db
      .insert(complaints)
      .values({
        localUserId: params.localUserId,
        userName: params.userName.slice(0, 60) || 'Dost',
        companionId: params.companionId,
        summary: params.summary.slice(0, 500),
        userQuote: params.userQuote.slice(0, 2000),
        assistantNote: params.assistantNote.slice(0, 1000),
        status: 'open',
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database createComplaint failed:', error);
    throw new Error('Unable to record complaint.', { cause: error });
  }
}

export async function listAllComplaints() {
  try {
    return await db
      .select()
      .from(complaints)
      .orderBy(desc(complaints.createdAt));
  } catch (error) {
    console.error('Database listAllComplaints failed:', error);
    throw new Error('Unable to load complaints.', { cause: error });
  }
}

export async function updateComplaintStatus(
  id: number,
  status: 'open' | 'resolved',
) {
  try {
    const result = await db
      .update(complaints)
      .set({
        status,
        updatedAt: new Date(),
      })
      .where(eq(complaints.id, id))
      .returning();
    return result[0] ?? null;
  } catch (error) {
    console.error('Database updateComplaintStatus failed:', error);
    throw new Error('Unable to update complaint status.', { cause: error });
  }
}

export async function deleteComplaintById(id: number) {
  try {
    const result = await db
      .delete(complaints)
      .where(eq(complaints.id, id))
      .returning();
    return result.length > 0;
  } catch (error) {
    console.error('Database deleteComplaintById failed:', error);
    throw new Error('Unable to delete complaint.', { cause: error });
  }
}
