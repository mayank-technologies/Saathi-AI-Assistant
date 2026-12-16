import type {
  CompanionId,
  FlirtLevelsMap,
  SupportedLanguage,
  UserGender,
} from '../lib/personas.ts';
import type { ThemeId } from '../lib/themes.ts';

export type SaathiGameType = 'truth_or_dare' | 'trivia' | 'rapid_fire';

export interface ChatImageAttachment {
  mimeType: string;
  dataUrl: string;
}

export interface ChatAudioAttachment {
  mimeType: string;
  dataUrl: string;
  durationSec: number;
  transcript?: string;
}

export interface ChatGameMeta {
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

export interface ActiveGameState {
  gameType: SaathiGameType;
  roundNumber: number;
  score: number;
  totalQuestions: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  companionId?: CompanionId;
  content: string;
  images?: ChatImageAttachment[];
  audio?: ChatAudioAttachment;
  gameMeta?: ChatGameMeta;
  createdAt: string;
}

export interface UserProfile {
  id: number;
  localUserId: string;
  name: string;
  gender: UserGender;
  language: SupportedLanguage;
  theme: ThemeId;
  romanticMode: boolean;
  flirtLevels: FlirtLevelsMap;
  autoVoice: boolean;
  lastActive: string;
  createdAt: string;
}

export interface ChatHistoryRecord {
  id: number;
  localUserId: string;
  threadId: string;
  companionId: CompanionId;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface GroupChatRecord {
  id: number;
  localUserId: string;
  groupId: string;
  title: string;
  memberIds: CompanionId[];
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserRow extends UserProfile {
  threadCount: number;
  messageCount: number;
}

export interface ComplaintRecord {
  id: number;
  localUserId: string;
  userName: string;
  companionId: CompanionId;
  summary: string;
  userQuote: string;
  assistantNote: string;
  status: 'open' | 'resolved';
  createdAt: string;
  updatedAt: string;
}

export interface RuntimeCapabilities {
  runtime: 'node' | 'vercel';
  persistence: 'postgres' | 'local';
  liveVoiceCall: boolean;
}
