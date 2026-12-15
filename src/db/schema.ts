import { relations } from 'drizzle-orm';
import { boolean, jsonb, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';
import type { CompanionId, FlirtLevelsMap } from '../lib/personas.ts';

export type SaathiGameType = 'truth_or_dare' | 'trivia' | 'rapid_fire';

export interface StoredChatImage {
  mimeType: string;
  dataUrl: string;
}

export interface StoredChatAudio {
  mimeType: string;
  dataUrl: string;
  durationSec: number;
  transcript?: string;
}

export interface StoredGameMeta {
  gameType: SaathiGameType;
  roundNumber: number;
  promptTitle?: string;
  options?: string[];
  correctOptionIndex?: number;
  selectedOptionIndex?: number;
  actionButtons?: string[];
  selectedAction?: string;
  score?: number;
  totalQuestions?: number;
}

export interface StoredChatMessage {
  id: string;
  role: 'user' | 'assistant';
  companionId?: CompanionId;
  content: string;
  images?: StoredChatImage[];
  audio?: StoredChatAudio;
  gameMeta?: StoredGameMeta;
  createdAt: string;
}

export const appUsers = pgTable('app_users', {
  id: serial('id').primaryKey(),
  localUserId: text('local_user_id').notNull().unique(),
  name: text('name').notNull(),
  gender: text('gender').notNull().default('male'),
  language: text('language').notNull().default('hinglish'),
  theme: text('theme').notNull().default('cyberpunk-neon'),
  romanticMode: boolean('romantic_mode').notNull().default(false),
  flirtLevels: jsonb('flirt_levels').$type<FlirtLevelsMap>().notNull(),
  autoVoice: boolean('auto_voice').notNull().default(false),
  lastActive: timestamp('last_active').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const chatHistories = pgTable('chat_histories', {
  id: serial('id').primaryKey(),
  localUserId: text('local_user_id')
    .references(() => appUsers.localUserId, { onDelete: 'cascade' })
    .notNull(),
  threadId: text('thread_id').notNull().unique(),
  companionId: text('companion_id').notNull(),
  title: text('title').notNull().default('New Conversation'),
  messages: jsonb('messages').$type<StoredChatMessage[]>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const groupChats = pgTable('group_chats', {
  id: serial('id').primaryKey(),
  localUserId: text('local_user_id')
    .references(() => appUsers.localUserId, { onDelete: 'cascade' })
    .notNull(),
  groupId: text('group_id').notNull().unique(),
  title: text('title').notNull().default('Saathi Squad'),
  memberIds: jsonb('member_ids').$type<CompanionId[]>().notNull(),
  messages: jsonb('messages').$type<StoredChatMessage[]>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const complaints = pgTable('complaints', {
  id: serial('id').primaryKey(),
  localUserId: text('local_user_id')
    .references(() => appUsers.localUserId, { onDelete: 'cascade' })
    .notNull(),
  userName: text('user_name').notNull(),
  companionId: text('companion_id').notNull(),
  summary: text('summary').notNull(),
  userQuote: text('user_quote').notNull(),
  assistantNote: text('assistant_note').notNull(),
  status: text('status').notNull().default('open'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const appUsersRelations = relations(appUsers, ({ many }) => ({
  chatHistories: many(chatHistories),
  groupChats: many(groupChats),
  complaints: many(complaints),
}));

export const chatHistoriesRelations = relations(chatHistories, ({ one }) => ({
  user: one(appUsers, {
    fields: [chatHistories.localUserId],
    references: [appUsers.localUserId],
  }),
}));

export const groupChatsRelations = relations(groupChats, ({ one }) => ({
  user: one(appUsers, {
    fields: [groupChats.localUserId],
    references: [appUsers.localUserId],
  }),
}));

export const complaintsRelations = relations(complaints, ({ one }) => ({
  user: one(appUsers, {
    fields: [complaints.localUserId],
    references: [appUsers.localUserId],
  }),
}));
