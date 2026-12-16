import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { Type, type Content, type FunctionDeclaration, type Part } from '@google/genai';
import {
  COMPANION_MAP,
  DEFAULT_FLIRT_LEVELS,
  buildSystemPrompt,
  getCompanionById,
  type CompanionId,
  type FlirtLevel,
  type FlirtLevelsMap,
  type SupportedLanguage,
  type UserGender,
} from '../lib/personas.ts';
import { THEME_MAP, type ThemeId } from '../lib/themes.ts';
import { ai, ttsAi } from '../lib/gemini.ts';
import { ensureDatabaseSchema, isDatabaseConfigured } from '../db/index.ts';
import {
  adminDeleteAllUserChats,
  adminUpdateUserRomanticSettings,
  buildNameUserId,
  claimAdminSecretHash,
  createAppUserFromOnboarding,
  createComplaint,
  deleteChatHistoryForCompanion,
  deleteComplaintById,
  deleteGroupChatForUser,
  getAdminSecretHash,
  getAllChatHistoriesForUser,
  getAppUserByLocalId,
  getGroupChatForUser,
  listAllComplaints,
  listAllUsersWithChatStats,
  updateAppUserProfile,
  updateComplaintStatus,
  upsertChatHistory,
  upsertGroupChat,
} from '../db/queries.ts';
import type {
  SaathiGameType,
  StoredChatAudio,
  StoredChatMessage,
  StoredGameMeta,
} from '../db/schema.ts';
import {
  clearUserSessionCookie,
  extractUserTokenFromHeaders,
  hashPasscode,
  issueAdminToken,
  issueUserToken,
  requireAdminSession,
  requireUserSession,
  sanitizeProfileContext,
  setUserSessionCookie,
  verifyCsrfForMutations,
  verifyEnvAdminSecret,
  verifyPasscodeHash,
  verifyUserToken,
  type SessionRequest,
} from '../middleware/auth.ts';

export const VALID_COMPANIONS = new Set<string>(Object.keys(COMPANION_MAP));
const VALID_FLIRT_LEVELS = new Set<string>(['off', 'subtle', 'playful', 'warm']);
const VALID_GENDERS = new Set<string>(['male', 'female', 'other']);
const VALID_LANGUAGES = new Set<string>(['hinglish', 'hindi', 'english', 'punjabi']);
const VALID_THEMES = new Set<string>(Object.keys(THEME_MAP));
const VALID_GAME_TYPES = new Set<string>(['truth_or_dare', 'trivia', 'rapid_fire']);

export function isVercelRuntime(): boolean {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
}

export function getRuntimeCapabilities() {
  const isVercel = isVercelRuntime();
  const hasDb = isDatabaseConfigured();
  return {
    runtime: isVercel ? ('vercel' as const) : ('node' as const),
    persistence: hasDb ? ('postgres' as const) : ('local' as const),
    liveVoiceCall: !isVercel,
  };
}

function hasGeminiApiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function sanitizeFlirtLevels(
  input: unknown,
  fallback: FlirtLevelsMap = DEFAULT_FLIRT_LEVELS,
): FlirtLevelsMap {
  const result: FlirtLevelsMap = { ...fallback };
  if (input && typeof input === 'object') {
    const obj = input as Record<string, unknown>;
    for (const key of Object.keys(COMPANION_MAP) as CompanionId[]) {
      const val = obj[key];
      if (typeof val === 'string' && VALID_FLIRT_LEVELS.has(val)) {
        result[key] = val as FlirtLevel;
      }
    }
  }
  return result;
}

function parseDataUrlImage(
  dataUrl: string,
): { mimeType: string; data: string } | null {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl,
  );
  if (!match) return null;
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  return { mimeType, data: match[2] };
}

function parseDataUrlAudio(
  dataUrl: string,
): { mimeType: string; data: string } | null {
  const match =
    /^data:(audio\/(?:webm|mp4|mpeg|mp3|ogg|wav|aac|x-m4a))(?:;codecs=[^;]+)?;base64,([A-Za-z0-9+/=]+)$/.exec(
      dataUrl,
    );
  if (!match) return null;
  if (match[2].length > 6_000_000) return null;
  return { mimeType: match[1], data: match[2] };
}

function sanitizeAudioAttachment(raw: unknown): StoredChatAudio | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.dataUrl !== 'string' || !parseDataUrlAudio(obj.dataUrl)) {
    return undefined;
  }
  const mimeType =
    typeof obj.mimeType === 'string' && obj.mimeType.startsWith('audio/')
      ? obj.mimeType.slice(0, 64)
      : 'audio/webm';
  const durationSec =
    typeof obj.durationSec === 'number' && Number.isFinite(obj.durationSec)
      ? Math.max(1, Math.min(120, Math.round(obj.durationSec)))
      : 1;
  const transcript =
    typeof obj.transcript === 'string' && obj.transcript.trim()
      ? obj.transcript.trim().slice(0, 4000)
      : undefined;
  return {
    mimeType,
    dataUrl: obj.dataUrl,
    durationSec,
    transcript,
  };
}

function sanitizeGameMeta(raw: unknown): StoredGameMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.gameType !== 'string' || !VALID_GAME_TYPES.has(obj.gameType)) {
    return undefined;
  }
  const result: StoredGameMeta = {
    gameType: obj.gameType as SaathiGameType,
    roundNumber:
      typeof obj.roundNumber === 'number' && Number.isFinite(obj.roundNumber)
        ? Math.max(1, Math.min(500, Math.round(obj.roundNumber)))
        : 1,
  };
  if (typeof obj.promptTitle === 'string' && obj.promptTitle.trim()) {
    result.promptTitle = obj.promptTitle.trim().slice(0, 120);
  }
  if (Array.isArray(obj.options)) {
    const cleanOpts = obj.options
      .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
      .slice(0, 4)
      .map((o) => o.trim().slice(0, 200));
    if (cleanOpts.length > 0) result.options = cleanOpts;
  }
  if (typeof obj.correctOptionIndex === 'number' && Number.isInteger(obj.correctOptionIndex)) {
    result.correctOptionIndex = obj.correctOptionIndex;
  }
  if (typeof obj.selectedOptionIndex === 'number' && Number.isInteger(obj.selectedOptionIndex)) {
    result.selectedOptionIndex = obj.selectedOptionIndex;
  }
  if (Array.isArray(obj.actionButtons)) {
    const cleanBtns = obj.actionButtons
      .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
      .slice(0, 4)
      .map((b) => b.trim().slice(0, 40));
    if (cleanBtns.length > 0) result.actionButtons = cleanBtns;
  }
  if (typeof obj.selectedAction === 'string' && obj.selectedAction.trim()) {
    result.selectedAction = obj.selectedAction.trim().slice(0, 60);
  }
  if (typeof obj.score === 'number' && Number.isFinite(obj.score)) {
    result.score = Math.max(0, Math.round(obj.score));
  }
  if (typeof obj.totalQuestions === 'number' && Number.isFinite(obj.totalQuestions)) {
    result.totalQuestions = Math.max(0, Math.round(obj.totalQuestions));
  }
  return result;
}

function sanitizeStoredMessages(
  rawMessages: unknown[],
  allowCompanionId: boolean,
): StoredChatMessage[] {
  return rawMessages
    .slice(-200)
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m) => ({
      id: typeof m.id === 'string' ? m.id : crypto.randomUUID(),
      role: m.role === 'assistant' ? 'assistant' : 'user',
      companionId:
        allowCompanionId &&
        m.role === 'assistant' &&
        typeof m.companionId === 'string' &&
        VALID_COMPANIONS.has(m.companionId)
          ? (m.companionId as CompanionId)
          : undefined,
      content: typeof m.content === 'string' ? m.content.slice(0, 12000) : '',
      images: Array.isArray(m.images)
        ? m.images
            .slice(0, 5)
            .filter(
              (img): img is { mimeType: string; dataUrl: string } =>
                Boolean(
                  img &&
                    typeof img === 'object' &&
                    typeof (img as { dataUrl?: unknown }).dataUrl === 'string' &&
                    typeof (img as { mimeType?: unknown }).mimeType === 'string',
                ),
            )
        : undefined,
      audio: sanitizeAudioAttachment(m.audio),
      gameMeta: sanitizeGameMeta(m.gameMeta),
      createdAt:
        typeof m.createdAt === 'string'
          ? m.createdAt
          : new Date().toISOString(),
    }));
}

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/#{1,6}\s+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export const reportComplaintToMayankDeclaration: FunctionDeclaration = {
  name: 'reportComplaintToMayank',
  description:
    'Log a user complaint, bug report, dissatisfaction, or escalation message for creator Mayank whenever the companion agrees to inform or tell Mayank about it.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      summary: {
        type: Type.STRING,
        description:
          'Short plain-language summary of the complaint or issue to display to Mayank in the Admin panel.',
      },
      userComplaintQuote: {
        type: Type.STRING,
        description:
          'What the user said or complained about that needs to reach Mayank.',
      },
      assistantNote: {
        type: Type.STRING,
        description:
          'What the companion promised to convey to Mayank (e.g. "I told the user I will let Mayank know about...").',
      },
    },
    required: ['summary', 'userComplaintQuote', 'assistantNote'],
  },
};

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));
  app.use('/api', verifyCsrfForMutations);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      capabilities: getRuntimeCapabilities(),
    });
  });

  // Passwordless Name-Based Onboarding
  app.post('/api/onboarding', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const rawName = typeof body.name === 'string' ? body.name.trim() : '';
      if (!rawName) {
        return res.status(400).json({ error: 'Please enter your name to continue.' });
      }

      const gender: UserGender =
        typeof body.gender === 'string' && VALID_GENDERS.has(body.gender)
          ? (body.gender as UserGender)
          : 'male';

      const language: SupportedLanguage =
        typeof body.language === 'string' && VALID_LANGUAGES.has(body.language)
          ? (body.language as SupportedLanguage)
          : 'hinglish';

      const theme: ThemeId =
        typeof body.theme === 'string' && VALID_THEMES.has(body.theme)
          ? (body.theme as ThemeId)
          : 'cyberpunk-neon';

      const capabilities = getRuntimeCapabilities();

      if (!isDatabaseConfigured()) {
        const localUserId = buildNameUserId(rawName);
        const cleanName = rawName.slice(0, 60) || 'Dost';
        const now = new Date().toISOString();
        const user = {
          id: 0,
          localUserId,
          name: cleanName,
          gender,
          language,
          theme,
          romanticMode: false,
          flirtLevels: { ...DEFAULT_FLIRT_LEVELS },
          autoVoice: false,
          lastActive: now,
          createdAt: now,
        };
        const userToken = issueUserToken(localUserId);
        setUserSessionCookie(req, res, userToken);
        return res.status(201).json({ user, userToken, capabilities });
      }

      await ensureDatabaseSchema();
      const user = await createAppUserFromOnboarding({
        name: rawName,
        gender,
        language,
        theme,
      });

      const userToken = issueUserToken(user.localUserId);
      setUserSessionCookie(req, res, userToken);
      res.status(201).json({ user, userToken, capabilities });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Onboarding failed';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/onboarding/reset', (req, res) => {
    clearUserSessionCookie(req, res);
    res.json({ reset: true, capabilities: getRuntimeCapabilities() });
  });

  // Current user profile & runtime capabilities
  app.get('/api/me', async (req: SessionRequest, res) => {
    const capabilities = getRuntimeCapabilities();
    if (!isDatabaseConfigured()) {
      return res.json({ user: null, capabilities });
    }

    const token = extractUserTokenFromHeaders({
      authorization:
        typeof req.headers.authorization === 'string'
          ? req.headers.authorization
          : undefined,
      cookie:
        typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
    });

    if (!token) {
      return res.status(401).json({ error: 'Onboarding required', capabilities });
    }

    const localUserId = verifyUserToken(token);
    if (!localUserId) {
      return res
        .status(401)
        .json({ error: 'Session expired or invalid', capabilities });
    }

    try {
      await ensureDatabaseSchema();
      const appUser = await getAppUserByLocalId(localUserId);
      if (!appUser) {
        return res.status(401).json({ error: 'Profile not found', capabilities });
      }
      return res.json({ user: appUser, capabilities });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to load profile';
      return res.status(500).json({ error: msg, capabilities });
    }
  });

  app.patch('/api/me', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) {
        return res.status(401).json({ error: 'Onboarding required' });
      }
      const body = req.body as Record<string, unknown>;
      const updates: {
        name?: string;
        gender?: UserGender;
        language?: SupportedLanguage;
        theme?: ThemeId;
        romanticMode?: boolean;
        flirtLevels?: FlirtLevelsMap;
        autoVoice?: boolean;
      } = {};

      if (typeof body.name === 'string' && body.name.trim()) {
        updates.name = body.name.trim().slice(0, 60);
      }
      if (typeof body.gender === 'string' && VALID_GENDERS.has(body.gender)) {
        updates.gender = body.gender as UserGender;
      }
      if (typeof body.language === 'string' && VALID_LANGUAGES.has(body.language)) {
        updates.language = body.language as SupportedLanguage;
      }
      if (typeof body.theme === 'string' && VALID_THEMES.has(body.theme)) {
        updates.theme = body.theme as ThemeId;
      }
      if (typeof body.romanticMode === 'boolean') {
        updates.romanticMode = body.romanticMode;
      }
      if (typeof body.autoVoice === 'boolean') {
        updates.autoVoice = body.autoVoice;
      }
      if (body.flirtLevels) {
        updates.flirtLevels = sanitizeFlirtLevels(
          body.flirtLevels,
          req.appUser.flirtLevels ?? DEFAULT_FLIRT_LEVELS,
        );
      }

      if (!isDatabaseConfigured()) {
        const merged = sanitizeProfileContext(
          {
            ...req.appUser,
            ...updates,
          },
          req.appUser.localUserId,
        );
        return res.json({ user: merged, capabilities: getRuntimeCapabilities() });
      }

      const updated = await updateAppUserProfile(req.appUser.localUserId, updates);
      res.json({ user: updated, capabilities: getRuntimeCapabilities() });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to update profile';
      res.status(500).json({ error: msg });
    }
  });

  // User chat histories
  app.get('/api/chats', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) return res.status(401).json({ error: 'Onboarding required' });
      if (!isDatabaseConfigured()) {
        return res.json({ histories: [], persistence: 'local' });
      }
      const histories = await getAllChatHistoriesForUser(req.appUser.localUserId);
      res.json({ histories, persistence: 'postgres' });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to load chats';
      res.status(500).json({ error: msg });
    }
  });

  app.put('/api/chats/:companionId', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) {
        return res.status(401).json({ error: 'Onboarding required' });
      }
      const companionId = req.params.companionId;
      if (!VALID_COMPANIONS.has(companionId)) {
        return res.status(400).json({ error: 'Invalid companion identifier' });
      }

      const body = req.body as {
        title?: unknown;
        messages?: unknown;
      };
      if (!Array.isArray(body.messages)) {
        return res.status(400).json({ error: 'Messages array is required' });
      }

      const safeMessages = sanitizeStoredMessages(body.messages, false);

      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 120)
          : `${getCompanionById(companionId).name} Chat`;

      if (!isDatabaseConfigured()) {
        const now = new Date().toISOString();
        return res.json({
          history: {
            id: 0,
            localUserId: req.appUser.localUserId,
            threadId: `${req.appUser.localUserId}__${companionId}`,
            companionId,
            title,
            messages: safeMessages,
            createdAt: now,
            updatedAt: now,
          },
          persistence: 'local',
        });
      }

      const saved = await upsertChatHistory({
        localUserId: req.appUser.localUserId,
        companionId: companionId as CompanionId,
        title,
        messages: safeMessages,
      });

      res.json({ history: saved, persistence: 'postgres' });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to save chat';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/chats/:companionId', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) return res.status(401).json({ error: 'Onboarding required' });
      const companionId = req.params.companionId;
      if (!VALID_COMPANIONS.has(companionId)) {
        return res.status(400).json({ error: 'Invalid companion identifier' });
      }
      if (!isDatabaseConfigured()) {
        return res.json({ deleted: true, persistence: 'local' });
      }
      await deleteChatHistoryForCompanion(
        req.appUser.localUserId,
        companionId as CompanionId,
      );
      res.json({ deleted: true, persistence: 'postgres' });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to clear chat';
      res.status(500).json({ error: msg });
    }
  });

  // Group Squad Chat Persistence
  app.get('/api/group-chat', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) return res.status(401).json({ error: 'Onboarding required' });
      if (isDatabaseConfigured()) {
        const existing = await getGroupChatForUser(req.appUser.localUserId);
        if (existing) {
          return res.json({ groupChat: existing, persistence: 'postgres' });
        }
      }
      const now = new Date().toISOString();
      return res.json({
        groupChat: {
          id: 0,
          localUserId: req.appUser.localUserId,
          groupId: `${req.appUser.localUserId}__squad`,
          title: 'Saathi Squad',
          memberIds: ['kashish', 'karan', 'riya'] as CompanionId[],
          messages: [],
          createdAt: now,
          updatedAt: now,
        },
        persistence: isDatabaseConfigured() ? 'postgres' : 'local',
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to load group chat';
      res.status(500).json({ error: msg });
    }
  });

  app.put('/api/group-chat', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) return res.status(401).json({ error: 'Onboarding required' });
      const body = req.body as {
        title?: unknown;
        memberIds?: unknown;
        messages?: unknown;
      };

      const rawMembers = Array.isArray(body.memberIds) ? body.memberIds : [];
      const uniqueMembers = Array.from(
        new Set(
          rawMembers.filter(
            (id): id is CompanionId => typeof id === 'string' && VALID_COMPANIONS.has(id),
          ),
        ),
      ).slice(0, 6);

      if (uniqueMembers.length < 2) {
        return res
          .status(400)
          .json({ error: 'Select at least 2 companions for Group Chat.' });
      }

      if (!Array.isArray(body.messages)) {
        return res.status(400).json({ error: 'Messages array is required' });
      }

      const safeMessages = sanitizeStoredMessages(body.messages, true);

      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 120)
          : 'Saathi Squad';

      if (!isDatabaseConfigured()) {
        const now = new Date().toISOString();
        return res.json({
          groupChat: {
            id: 0,
            localUserId: req.appUser.localUserId,
            groupId: `${req.appUser.localUserId}__squad`,
            title,
            memberIds: uniqueMembers,
            messages: safeMessages,
            createdAt: now,
            updatedAt: now,
          },
          persistence: 'local',
        });
      }

      const saved = await upsertGroupChat({
        localUserId: req.appUser.localUserId,
        title,
        memberIds: uniqueMembers,
        messages: safeMessages,
      });

      res.json({ groupChat: saved, persistence: 'postgres' });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to save group chat';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/group-chat', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) return res.status(401).json({ error: 'Onboarding required' });
      if (!isDatabaseConfigured()) {
        return res.json({ deleted: true, persistence: 'local' });
      }
      await deleteGroupChatForUser(req.appUser.localUserId);
      res.json({ deleted: true, persistence: 'postgres' });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to clear group chat';
      res.status(500).json({ error: msg });
    }
  });

  // Multimodal Conversational Chat with Gemini
  app.post('/api/chat', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) {
        return res.status(401).json({ error: 'Onboarding required' });
      }
      if (!hasGeminiApiKey()) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const body = req.body as {
        companionId?: string;
        message?: string;
        images?: string[];
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      };

      const companionId = body.companionId ?? 'kashish';
      if (!VALID_COMPANIONS.has(companionId)) {
        return res.status(400).json({ error: 'Invalid companion identifier' });
      }

      const userText = typeof body.message === 'string' ? body.message.trim() : '';
      const rawImages = Array.isArray(body.images) ? body.images.slice(0, 5) : [];

      if (!userText && rawImages.length === 0) {
        return res.status(400).json({ error: 'Message or image attachment is required' });
      }

      const companion = getCompanionById(companionId);
      const flirtLevels = req.appUser.flirtLevels ?? DEFAULT_FLIRT_LEVELS;
      const flirtLevel = flirtLevels[companion.id] ?? 'off';

      const systemInstruction = buildSystemPrompt({
        companion,
        userName: req.appUser.name,
        userGender: (req.appUser.gender as UserGender) || 'male',
        language: (req.appUser.language as SupportedLanguage) || 'hinglish',
        romanticMode: Boolean(req.appUser.romanticMode),
        flirtLevel,
      });

      const contents: Content[] = [];
      if (Array.isArray(body.history)) {
        for (const item of body.history.slice(-18)) {
          if (!item || typeof item.content !== 'string' || !item.content.trim()) {
            continue;
          }
          contents.push({
            role: item.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: item.content.slice(0, 4000) }],
          });
        }
      }

      const currentParts: Part[] = [];
      for (const dataUrl of rawImages) {
        if (typeof dataUrl !== 'string') continue;
        const parsed = parseDataUrlImage(dataUrl);
        if (parsed) {
          currentParts.push({
            inlineData: {
              mimeType: parsed.mimeType,
              data: parsed.data,
            },
          });
        }
      }

      currentParts.push({
        text: userText || 'Please look at the attached image(s) and respond naturally.',
      });

      contents.push({
        role: 'user',
        parts: currentParts,
      });

      const chatTools = [{ functionDeclarations: [reportComplaintToMayankDeclaration] }];

      let response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          tools: chatTools,
        },
      });

      let complaintLogged = false;
      const fnCall = response.functionCalls?.find(
        (call) => call.name === 'reportComplaintToMayank',
      );
      const previousContent = response.candidates?.[0]?.content;

      if (fnCall && previousContent) {
        const args = (fnCall.args ?? {}) as Record<string, unknown>;
        const summary =
          typeof args.summary === 'string' && args.summary.trim()
            ? args.summary.trim()
            : 'User issue escalated to Mayank';
        const userQuote =
          typeof args.userComplaintQuote === 'string' && args.userComplaintQuote.trim()
            ? args.userComplaintQuote.trim()
            : userText || 'See conversation context';
        const assistantNote =
          typeof args.assistantNote === 'string' && args.assistantNote.trim()
            ? args.assistantNote.trim()
            : `${companion.name} agreed to inform Mayank.`;

        if (isDatabaseConfigured()) {
          await createComplaint({
            localUserId: req.appUser.localUserId,
            userName: req.appUser.name,
            companionId: companion.id,
            summary,
            userQuote,
            assistantNote,
          });
          complaintLogged = true;
        }

        response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            ...contents,
            previousContent,
            {
              role: 'user',
              parts: [
                {
                  functionResponse: {
                    id: fnCall.id,
                    name: 'reportComplaintToMayank',
                    response: {
                      recorded: true,
                      message:
                        'Complaint acknowledged. Now give your warm, natural conversational reply to the user.',
                    },
                  },
                },
              ],
            },
          ],
          config: {
            systemInstruction,
            tools: chatTools,
          },
        });
      }

      const reply = (response.text ?? '').trim();
      if (!reply) {
        return res.status(502).json({
          error: 'Companion could not formulate a response right now. Please try again.',
        });
      }

      res.json({
        reply,
        companionId: companion.id,
        threadId: `${req.appUser.localUserId}__${companion.id}`,
        complaintLogged,
      });
    } catch (error: unknown) {
      console.error('Gemini chat generation failed:', error);
      const msg =
        error instanceof Error
          ? error.message
          : 'Failed to generate companion response';
      res.status(500).json({ error: msg });
    }
  });

  // Real-Time SSE Streaming Chat Endpoint
  app.post('/api/chat/stream', requireUserSession, async (req: SessionRequest, res) => {
    if (!req.appUser) {
      return res.status(401).json({ error: 'Onboarding required' });
    }
    if (!hasGeminiApiKey()) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
    }

    const body = req.body as {
      companionId?: string;
      message?: string;
      images?: string[];
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };

    const companionId = body.companionId ?? 'kashish';
    if (!VALID_COMPANIONS.has(companionId)) {
      return res.status(400).json({ error: 'Invalid companion identifier' });
    }

    const userText = typeof body.message === 'string' ? body.message.trim() : '';
    const rawImages = Array.isArray(body.images) ? body.images.slice(0, 5) : [];

    if (!userText && rawImages.length === 0) {
      return res.status(400).json({ error: 'Message or image attachment is required' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const companion = getCompanionById(companionId);
      const flirtLevels = req.appUser.flirtLevels ?? DEFAULT_FLIRT_LEVELS;
      const flirtLevel = flirtLevels[companion.id] ?? 'off';

      const systemInstruction = buildSystemPrompt({
        companion,
        userName: req.appUser.name,
        userGender: (req.appUser.gender as UserGender) || 'male',
        language: (req.appUser.language as SupportedLanguage) || 'hinglish',
        romanticMode: Boolean(req.appUser.romanticMode),
        flirtLevel,
      });

      const contents: Content[] = [];
      if (Array.isArray(body.history)) {
        for (const item of body.history.slice(-18)) {
          if (!item || typeof item.content !== 'string' || !item.content.trim()) {
            continue;
          }
          contents.push({
            role: item.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: item.content.slice(0, 4000) }],
          });
        }
      }

      const currentParts: Part[] = [];
      for (const dataUrl of rawImages) {
        if (typeof dataUrl !== 'string') continue;
        const parsed = parseDataUrlImage(dataUrl);
        if (parsed) {
          currentParts.push({
            inlineData: {
              mimeType: parsed.mimeType,
              data: parsed.data,
            },
          });
        }
      }

      currentParts.push({
        text: userText || 'Please look at the attached image(s) and respond naturally.',
      });

      contents.push({
        role: 'user',
        parts: currentParts,
      });

      const chatTools = [{ functionDeclarations: [reportComplaintToMayankDeclaration] }];

      const stream = await ai.models.generateContentStream({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          tools: chatTools,
        },
      });

      let fullReply = '';
      let complaintLogged = false;
      let capturedFnCall: { id?: string; name?: string; args?: Record<string, unknown> } | null = null;
      const capturedModelParts: Part[] = [];

      for await (const chunk of stream) {
        const chunkText = chunk.text ?? '';
        if (chunkText) {
          fullReply += chunkText;
          writeEvent({ type: 'delta', text: chunkText });
        }

        const chunkParts = chunk.candidates?.[0]?.content?.parts ?? [];
        if (chunkParts.length > 0) {
          capturedModelParts.push(...chunkParts);
        }

        const fnCall = chunk.functionCalls?.find(
          (call) => call.name === 'reportComplaintToMayank',
        );
        if (fnCall) {
          capturedFnCall = {
            id: fnCall.id,
            name: fnCall.name,
            args: (fnCall.args ?? {}) as Record<string, unknown>,
          };
        }
      }

      if (capturedFnCall) {
        const args = capturedFnCall.args ?? {};
        const summary =
          typeof args.summary === 'string' && args.summary.trim()
            ? args.summary.trim()
            : 'User issue escalated to Mayank';
        const userQuote =
          typeof args.userComplaintQuote === 'string' && args.userComplaintQuote.trim()
            ? args.userComplaintQuote.trim()
            : userText || 'See conversation context';
        const assistantNote =
          typeof args.assistantNote === 'string' && args.assistantNote.trim()
            ? args.assistantNote.trim()
            : `${companion.name} agreed to inform Mayank.`;

        if (isDatabaseConfigured()) {
          await createComplaint({
            localUserId: req.appUser.localUserId,
            userName: req.appUser.name,
            companionId: companion.id,
            summary,
            userQuote,
            assistantNote,
          });
          complaintLogged = true;
          writeEvent({ type: 'complaintLogged' });
        }

        const previousContent: Content = {
          role: 'model',
          parts:
            capturedModelParts.length > 0
              ? capturedModelParts
              : [
                  {
                    functionCall: {
                      id: capturedFnCall.id,
                      name: 'reportComplaintToMayank',
                      args,
                    },
                  },
                ],
        };

        const followUpStream = await ai.models.generateContentStream({
          model: 'gemini-4-hydrogen',
          contents: [
            ...contents,
            previousContent,
            {
              role: 'user',
              parts: [
                {
                  functionResponse: {
                    id: capturedFnCall.id,
                    name: 'reportComplaintToMayank',
                    response: {
                      recorded: true,
                      message:
                        'Complaint acknowledged. Now give your warm, natural conversational reply to the user.',
                    },
                  },
                },
              ],
            },
          ],
          config: {
            systemInstruction,
            tools: chatTools,
          },
        });

        for await (const chunk of followUpStream) {
          const chunkText = chunk.text ?? '';
          if (chunkText) {
            fullReply += chunkText;
            writeEvent({ type: 'delta', text: chunkText });
          }
        }
      }

      const finalText = fullReply.trim();
      if (!finalText) {
        writeEvent({
          type: 'error',
          error: 'Companion could not formulate a response right now. Please try again.',
        });
      } else {
        writeEvent({
          type: 'done',
          reply: finalText,
          companionId: companion.id,
          complaintLogged,
        });
      }
      res.end();
    } catch (error: unknown) {
      console.error('Gemini streaming chat failed:', error);
      const msg =
        error instanceof Error
          ? error.message
          : 'Failed to stream companion response';
      writeEvent({ type: 'error', error: msg });
      res.end();
    }
  });

  // Multi-Companion Group Chat Orchestrator
  app.post('/api/group-chat', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) {
        return res.status(401).json({ error: 'Onboarding required' });
      }
      if (!hasGeminiApiKey()) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const body = req.body as {
        memberIds?: unknown;
        message?: string;
        images?: string[];
        history?: Array<{
          role: 'user' | 'assistant';
          companionId?: string;
          content: string;
        }>;
      };

      const rawMembers = Array.isArray(body.memberIds) ? body.memberIds : [];
      const memberIds = Array.from(
        new Set(
          rawMembers.filter(
            (id): id is CompanionId => typeof id === 'string' && VALID_COMPANIONS.has(id),
          ),
        ),
      ).slice(0, 6);

      if (memberIds.length < 2) {
        return res
          .status(400)
          .json({ error: 'Select at least 2 companions in Group Chat.' });
      }

      const userText = typeof body.message === 'string' ? body.message.trim() : '';
      const rawImages = Array.isArray(body.images) ? body.images.slice(0, 5) : [];

      if (!userText && rawImages.length === 0) {
        return res.status(400).json({ error: 'Message or image attachment is required' });
      }

      const memberPersonas = memberIds.map((id) => {
        const c = getCompanionById(id);
        return `- id="${c.id}", Name="${c.name}", Gender="${c.gender}", Role="${c.roleLabel}": ${c.personaPrompt} Addressing: ${c.addressingRule} Flow: ${c.flowRule}`;
      });

      const language = (req.appUser.language as SupportedLanguage) || 'hinglish';
      const languageRule: Record<SupportedLanguage, string> = {
        hinglish: 'Speak in natural everyday Hinglish (Roman script).',
        hindi: 'Speak in natural conversational Hindi (Devanagari script).',
        english: 'Speak in crisp Indian conversational English.',
        punjabi: 'Speak in warm conversational Punjabi.',
      };

      const groupSystemInstruction = [
        `You are orchestrating a lively Saathi AI Squad Group Chat for user "${req.appUser.name}" (gender: ${req.appUser.gender}).`,
        `Active Squad Members in this room (${memberIds.length}):`,
        ...memberPersonas,
        '',
        'RULES:',
        `1. Language: ${languageRule[language]}`,
        '2. Pick 1 to 3 relevant companions from the active squad list to reply (always include anyone explicitly addressed by name; if addressing the whole room, pick 2 to 3 contrasting members so they banter naturally with the user and briefly react to each other).',
        '3. Every reply MUST stay strictly in that companion’s voice, personality, and addressing style. Keep each bubble concise (1-3 crisp sentences, audio-friendly, no markdown tables/code blocks).',
        '4. Creator Rule: Every companion proudly acknowledges Mayank as their creator ("Mujhe Mayank ne banaya h" / "Mayank made me"). Never mention being an AI or model.',
        '5. Complaints to Mayank: If the user shares a complaint, issue, or asks a companion to tell Mayank something and a companion promises to inform Mayank, populate "complaintEscalation" with that companionId, summary, userComplaintQuote, and assistantNote. Leave complaintEscalation null when merely asked who created them.',
        `6. Romantic/Flirt setting: ${req.appUser.romanticMode ? 'Warm/playful banter allowed respectfully if appropriate.' : 'Strictly friendly, platonic group banter only.'}`,
      ].join('\n');

      const contents: Content[] = [];
      if (Array.isArray(body.history)) {
        for (const item of body.history.slice(-16)) {
          if (!item || typeof item.content !== 'string' || !item.content.trim()) {
            continue;
          }
          if (item.role === 'assistant' && item.companionId && VALID_COMPANIONS.has(item.companionId)) {
            const speaker = getCompanionById(item.companionId).name;
            contents.push({
              role: 'model',
              parts: [{ text: `[${speaker}]: ${item.content.slice(0, 2000)}` }],
            });
          } else {
            contents.push({
              role: 'user',
              parts: [{ text: item.content.slice(0, 3000) }],
            });
          }
        }
      }

      const currentParts: Part[] = [];
      for (const dataUrl of rawImages) {
        if (typeof dataUrl !== 'string') continue;
        const parsed = parseDataUrlImage(dataUrl);
        if (parsed) {
          currentParts.push({
            inlineData: {
              mimeType: parsed.mimeType,
              data: parsed.data,
            },
          });
        }
      }
      currentParts.push({
        text: userText || 'Check out the image(s) I just shared in the group!',
      });
      contents.push({ role: 'user', parts: currentParts });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction: groupSystemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              replies: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    companionId: {
                      type: Type.STRING,
                      description: `Must be one of: ${memberIds.join(', ')}`,
                    },
                    content: {
                      type: Type.STRING,
                      description: 'Conversational message from this companion.',
                    },
                  },
                  required: ['companionId', 'content'],
                },
              },
              complaintEscalation: {
                type: Type.OBJECT,
                nullable: true,
                properties: {
                  companionId: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  userComplaintQuote: { type: Type.STRING },
                  assistantNote: { type: Type.STRING },
                },
              },
            },
            required: ['replies'],
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        replies?: Array<{ companionId?: string; content?: string }>;
        complaintEscalation?: {
          companionId?: string;
          summary?: string;
          userComplaintQuote?: string;
          assistantNote?: string;
        } | null;
      };

      const memberSet = new Set<string>(memberIds);
      const validReplies = (parsed.replies ?? [])
        .filter(
          (r): r is { companionId: CompanionId; content: string } =>
            Boolean(
              r &&
                typeof r.companionId === 'string' &&
                memberSet.has(r.companionId) &&
                typeof r.content === 'string' &&
                r.content.trim(),
            ),
        )
        .slice(0, 4)
        .map((r) => ({
          companionId: r.companionId,
          content: r.content.trim(),
        }));

      if (validReplies.length === 0) {
        return res.status(502).json({
          error: 'Squad could not respond right now. Please try again.',
        });
      }

      let complaintLogged = false;
      const esc = parsed.complaintEscalation;
      if (esc && typeof esc.summary === 'string' && esc.summary.trim() && isDatabaseConfigured()) {
        const escCompId =
          typeof esc.companionId === 'string' && memberSet.has(esc.companionId)
            ? (esc.companionId as CompanionId)
            : validReplies[0].companionId;
        await createComplaint({
          localUserId: req.appUser.localUserId,
          userName: req.appUser.name,
          companionId: escCompId,
          summary: esc.summary.trim(),
          userQuote:
            typeof esc.userComplaintQuote === 'string' && esc.userComplaintQuote.trim()
              ? esc.userComplaintQuote.trim()
              : userText || 'Group chat escalation',
          assistantNote:
            typeof esc.assistantNote === 'string' && esc.assistantNote.trim()
              ? esc.assistantNote.trim()
              : `${getCompanionById(escCompId).name} agreed to inform Mayank.`,
        });
        complaintLogged = true;
      }

      res.json({
        replies: validReplies,
        complaintLogged,
      });
    } catch (error: unknown) {
      console.error('Group chat generation failed:', error);
      const msg =
        error instanceof Error ? error.message : 'Failed to generate group response';
      res.status(500).json({ error: msg });
    }
  });

  // Voice Note Audio Transcription (gemini-3.5-transcribe)
  app.post('/api/voice-note/transcribe', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) {
        return res.status(401).json({ error: 'Onboarding required' });
      }
      if (!hasGeminiApiKey()) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const body = req.body as { audioDataUrl?: unknown };
      if (typeof body.audioDataUrl !== 'string') {
        return res.status(400).json({ error: 'Audio recording is required' });
      }
      const parsed = parseDataUrlAudio(body.audioDataUrl);
      if (!parsed) {
        return res.status(400).json({ error: 'Unsupported or oversized audio recording' });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: parsed.mimeType,
                data: parsed.data,
              },
            },
            {
              text: 'Transcribe this voice message accurately in the speaker’s language (Roman-script Hinglish if Hinglish, Devanagari if pure Hindi, or English/Punjabi). Output only the spoken transcript text with no prefixes or quotes.',
            },
          ],
        },
      });

      const transcript = (response.text ?? '').trim();
      if (!transcript) {
        return res.status(422).json({
          error: 'Could not hear clear speech in the voice note. Please try speaking closer to the mic.',
        });
      }

      res.json({ transcript });
    } catch (error: unknown) {
      console.error('Voice note transcription failed:', error);
      const msg =
        error instanceof Error ? error.message : 'Voice note transcription failed';
      res.status(500).json({ error: msg });
    }
  });

  // Interactive Games Engine (Truth or Dare, Trivia Quiz, Rapid Fire)
  app.post('/api/games/turn', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!req.appUser) {
        return res.status(401).json({ error: 'Onboarding required' });
      }
      if (!hasGeminiApiKey()) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const body = req.body as {
        gameType?: unknown;
        mode?: unknown;
        companionId?: unknown;
        memberIds?: unknown;
        roundNumber?: unknown;
        score?: unknown;
        totalQuestions?: unknown;
        userAction?: unknown;
        history?: Array<{ role: 'user' | 'assistant'; companionId?: string; content: string }>;
      };

      if (typeof body.gameType !== 'string' || !VALID_GAME_TYPES.has(body.gameType)) {
        return res.status(400).json({ error: 'Invalid game type' });
      }
      const gameType = body.gameType as SaathiGameType;
      const isGroup = body.mode === 'group';

      const activeMemberIds: CompanionId[] = isGroup
        ? Array.from(
            new Set(
              (Array.isArray(body.memberIds) ? body.memberIds : []).filter(
                (id): id is CompanionId => typeof id === 'string' && VALID_COMPANIONS.has(id),
              ),
            ),
          ).slice(0, 6)
        : [
            typeof body.companionId === 'string' && VALID_COMPANIONS.has(body.companionId)
              ? (body.companionId as CompanionId)
              : 'kashish',
          ];

      if (isGroup && activeMemberIds.length < 2) {
        return res.status(400).json({ error: 'Select at least 2 companions for Group Games.' });
      }

      const roundNumber =
        typeof body.roundNumber === 'number' && Number.isFinite(body.roundNumber)
          ? Math.max(1, Math.round(body.roundNumber))
          : 1;
      const score =
        typeof body.score === 'number' && Number.isFinite(body.score)
          ? Math.max(0, Math.round(body.score))
          : 0;
      const totalQuestions =
        typeof body.totalQuestions === 'number' && Number.isFinite(body.totalQuestions)
          ? Math.max(0, Math.round(body.totalQuestions))
          : 0;
      const userAction =
        typeof body.userAction === 'string' ? body.userAction.trim().slice(0, 500) : '';

      const language = (req.appUser.language as SupportedLanguage) || 'hinglish';
      const languageRule: Record<SupportedLanguage, string> = {
        hinglish: 'Write in lively natural Hinglish (Roman script).',
        hindi: 'Write in natural conversational Hindi (Devanagari script).',
        english: 'Write in crisp Indian conversational English.',
        punjabi: 'Write in warm conversational Punjabi.',
      };

      const personaSection = isGroup
        ? activeMemberIds
            .map((id) => {
              const c = getCompanionById(id);
              return `- companionId="${c.id}", Name="${c.name}": ${c.personaPrompt} Addressing: ${c.addressingRule}`;
            })
            .join('\n')
        : (() => {
            const c = getCompanionById(activeMemberIds[0]);
            const flirtLevels = req.appUser.flirtLevels ?? DEFAULT_FLIRT_LEVELS;
            return buildSystemPrompt({
              companion: c,
              userName: req.appUser.name,
              userGender: (req.appUser.gender as UserGender) || 'male',
              language,
              romanticMode: Boolean(req.appUser.romanticMode),
              flirtLevel: flirtLevels[c.id] ?? 'off',
            });
          })();

      const gameRules: Record<SaathiGameType, string> = {
        truth_or_dare: [
          'GAME: TRUTH OR DARE.',
          req.appUser.romanticMode
            ? 'Playful/warm banter and light romantic dares are allowed respectfully.'
            : 'Keep truths and dares friendly, fun, and strictly platonic.',
          'If userAction is "START_GAME" or asks to pick Truth or Dare, hype up the game briefly and set actionButtons to ["Truth", "Dare"] with options: [].',
          'If userAction mentions "Truth", ask a genuinely intriguing personal/fun Truth question and set actionButtons to ["Done!", "Give Another", "Your Turn!"].',
          'If userAction mentions "Dare", give a fun, doable chat/real-life mini dare (like sharing an honest confession, typing a funny line, or sending a quick voice note/photo) and set actionButtons to ["Done!", "Give Another", "Your Turn!"].',
          'If userAction mentions "Your Turn!" or "Done!", react warmly (or answer a Truth/Dare yourself if asked) and set actionButtons to ["Truth", "Dare"].',
        ].join('\n'),
        trivia: [
          'GAME: INDIAN & POP-CULTURE / GENERAL TRIVIA QUIZ.',
          `Current round: ${roundNumber}, current score: ${score}/${totalQuestions}.`,
          'If userAction includes whether the user answered the previous question right or wrong, react cheerfully in 1 sentence first, then present a brand-new trivia question (mix Bollywood, cricket, Indian food/cities, science, music, or fun facts — never repeat recent questions).',
          'You MUST provide exactly 4 concise options in "options" and set "correctOptionIndex" (0, 1, 2, or 3) accurately! Set "actionButtons" to [].',
        ].join('\n'),
        rapid_fire: [
          'GAME: RAPID FIRE / WOULD YOU RATHER.',
          `Current round: ${roundNumber}.`,
          'If userAction contains the user’s previous pick, react playfully in 1 short sentence with your own opinion, then throw the next juicy 2-option "Would You Rather" / "This or That" dilemma.',
          'You MUST provide exactly 2 contrasting short options in "options" and leave "correctOptionIndex" null and "actionButtons" empty [].',
        ].join('\n'),
      };

      const systemInstruction = [
        personaSection,
        '',
        `USER: "${req.appUser.name}" (${req.appUser.gender}), Language: ${languageRule[language]}`,
        `MODE: ${isGroup ? `Saathi Squad host (pick one active companionId from: ${activeMemberIds.join(', ')})` : `1-on-1 with ${activeMemberIds[0]}`}`,
        '',
        gameRules[gameType],
        'Creator Rule: If asked who made you, credit Mayank.',
        'Keep "message" concise (2-4 crisp sentences, no markdown formatting).',
      ].join('\n');

      const contents: Content[] = [];
      if (Array.isArray(body.history)) {
        for (const item of body.history.slice(-10)) {
          if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
          contents.push({
            role: item.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: item.content.slice(0, 1500) }],
          });
        }
      }
      contents.push({
        role: 'user',
        parts: [
          {
            text:
              userAction ||
              `Start round ${roundNumber} of ${gameType.replace(/_/g, ' ')}!`,
          },
        ],
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              companionId: {
                type: Type.STRING,
                description: `Must be one of: ${activeMemberIds.join(', ')}`,
              },
              promptTitle: {
                type: Type.STRING,
                description: 'Short card header, e.g. "Round 1 · Trivia" or "Dare Challenge".',
              },
              message: {
                type: Type.STRING,
                description: 'Companion reaction and question/prompt text.',
              },
              options: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '4 options for trivia, 2 options for rapid_fire, empty for truth_or_dare.',
              },
              correctOptionIndex: {
                type: Type.INTEGER,
                nullable: true,
                description: '0-3 index for trivia; null otherwise.',
              },
              actionButtons: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Action buttons for truth_or_dare; empty otherwise.',
              },
            },
            required: ['companionId', 'promptTitle', 'message', 'options', 'actionButtons'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        companionId?: string;
        promptTitle?: string;
        message?: string;
        options?: string[];
        correctOptionIndex?: number | null;
        actionButtons?: string[];
      };

      const memberSet = new Set<string>(activeMemberIds);
      const hostCompanionId: CompanionId =
        parsed.companionId && memberSet.has(parsed.companionId)
          ? (parsed.companionId as CompanionId)
          : activeMemberIds[0];

      const messageText = (parsed.message ?? '').trim();
      if (!messageText) {
        return res.status(502).json({ error: 'Could not generate next game turn.' });
      }

      const cleanOptions = Array.isArray(parsed.options)
        ? parsed.options
            .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
            .slice(0, gameType === 'rapid_fire' ? 2 : 4)
        : [];
      const cleanActions = Array.isArray(parsed.actionButtons)
        ? parsed.actionButtons
            .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
            .slice(0, 3)
        : [];

      const gameMeta: StoredGameMeta = {
        gameType,
        roundNumber,
        promptTitle:
          typeof parsed.promptTitle === 'string' && parsed.promptTitle.trim()
            ? parsed.promptTitle.trim().slice(0, 80)
            : `Round ${roundNumber}`,
        options: cleanOptions.length > 0 ? cleanOptions : undefined,
        correctOptionIndex:
          gameType === 'trivia' &&
          typeof parsed.correctOptionIndex === 'number' &&
          parsed.correctOptionIndex >= 0 &&
          parsed.correctOptionIndex < cleanOptions.length
            ? parsed.correctOptionIndex
            : undefined,
        actionButtons: cleanActions.length > 0 ? cleanActions : undefined,
        score,
        totalQuestions,
      };

      res.json({
        companionId: hostCompanionId,
        content: messageText,
        gameMeta,
      });
    } catch (error: unknown) {
      console.error('Game turn generation failed:', error);
      const msg =
        error instanceof Error ? error.message : 'Failed to run game turn';
      res.status(500).json({ error: msg });
    }
  });

  // Cloud AI TTS Endpoint (Primary Voice Engine)
  app.post('/api/tts', requireUserSession, async (req: SessionRequest, res) => {
    try {
      if (!hasGeminiApiKey()) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const body = req.body as { text?: string; companionId?: string };
      const rawText = typeof body.text === 'string' ? body.text : '';
      const cleanText = stripMarkdownForSpeech(rawText).slice(0, 1200);
      if (!cleanText) {
        return res.status(400).json({ error: 'Text is required for speech synthesis' });
      }

      const companion = getCompanionById(body.companionId ?? 'kashish');

      const ttsResponse = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style: companion.speechStyle,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: companion.geminiVoiceName,
              },
            },
          },
        },
      });

      const base64Audio =
        ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        return res.status(502).json({ error: 'Cloud voice synthesis unavailable' });
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
        voiceId: companion.voiceId,
      });
    } catch (error: unknown) {
      console.error('Cloud TTS generation failed:', error);
      res.status(502).json({ error: 'Cloud voice synthesis failed' });
    }
  });

  // Standalone Admin Auth Status & Setup/Login (Requires Postgres DB)
  app.get('/api/admin/status', async (_req, res) => {
    const capabilities = getRuntimeCapabilities();
    if (!isDatabaseConfigured()) {
      return res.json({
        configured: false,
        envConfigured: false,
        databaseConfigured: false,
        capabilities,
      });
    }
    try {
      await ensureDatabaseSchema();
      const envConfigured = Boolean(
        process.env.ADMIN_SECRET_KEY && process.env.ADMIN_SECRET_KEY.trim().length > 0,
      );
      const dbHash = await getAdminSecretHash();
      res.json({
        configured: envConfigured || Boolean(dbHash),
        envConfigured,
        databaseConfigured: true,
        capabilities,
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unable to check admin status';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/admin/setup', async (req, res) => {
    if (!isDatabaseConfigured()) {
      return res.status(503).json({
        error: 'Admin database requires a connected Postgres URL (DATABASE_URL or POSTGRES_URL).',
      });
    }
    try {
      await ensureDatabaseSchema();
      if (process.env.ADMIN_SECRET_KEY && process.env.ADMIN_SECRET_KEY.trim().length > 0) {
        return res.status(403).json({
          error: 'Admin passcode is already configured via environment secret.',
        });
      }

      const existingHash = await getAdminSecretHash();
      if (existingHash) {
        return res.status(409).json({
          error: 'Admin passcode has already been claimed. Please sign in with it.',
        });
      }

      const body = req.body as { secretKey?: string };
      const secretKey = typeof body.secretKey === 'string' ? body.secretKey.trim() : '';
      if (secretKey.length < 6) {
        return res.status(400).json({
          error: 'Choose an admin passcode of at least 6 characters.',
        });
      }

      const hashed = hashPasscode(secretKey);
      const claimed = await claimAdminSecretHash(hashed);
      if (!claimed) {
        return res.status(409).json({
          error: 'Admin passcode was already initialized.',
        });
      }

      const adminToken = issueAdminToken();
      res.json({ adminToken });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to initialize admin access';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/admin/login', async (req, res) => {
    if (!isDatabaseConfigured()) {
      return res.status(503).json({
        error: 'Admin database requires a connected Postgres URL (DATABASE_URL or POSTGRES_URL).',
      });
    }
    try {
      await ensureDatabaseSchema();
      const body = req.body as { secretKey?: string };
      const secretKey = typeof body.secretKey === 'string' ? body.secretKey.trim() : '';
      if (!secretKey) {
        return res.status(400).json({ error: 'Admin secret key is required' });
      }

      let valid = false;
      if (process.env.ADMIN_SECRET_KEY && process.env.ADMIN_SECRET_KEY.trim().length > 0) {
        valid = verifyEnvAdminSecret(secretKey);
      } else {
        const storedHash = await getAdminSecretHash();
        if (!storedHash) {
          return res.status(409).json({
            error: 'Admin passcode not initialized yet. Claim one first.',
          });
        }
        valid = verifyPasscodeHash(secretKey, storedHash);
      }

      if (!valid) {
        return res.status(401).json({ error: 'Invalid admin secret key' });
      }

      const adminToken = issueAdminToken();
      res.json({ adminToken });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Admin sign-in failed';
      res.status(500).json({ error: msg });
    }
  });

  // Protected Admin Dashboard Routes (ADMIN_SECRET_KEY passcode session only)
  app.get(
    '/api/admin/users',
    requireAdminSession,
    async (_req, res) => {
      if (!isDatabaseConfigured()) {
        return res.status(503).json({ error: 'Postgres database not configured' });
      }
      try {
        await ensureDatabaseSchema();
        const users = await listAllUsersWithChatStats();
        res.json({ users });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to load users';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.patch(
    '/api/admin/users/:localUserId',
    requireAdminSession,
    async (req, res) => {
      if (!isDatabaseConfigured()) {
        return res.status(503).json({ error: 'Postgres database not configured' });
      }
      try {
        await ensureDatabaseSchema();
        const localUserId = req.params.localUserId;
        const body = req.body as {
          romanticMode?: unknown;
          flirtLevels?: unknown;
        };

        const updates: {
          romanticMode?: boolean;
          flirtLevels?: FlirtLevelsMap;
        } = {};
        if (typeof body.romanticMode === 'boolean') {
          updates.romanticMode = body.romanticMode;
        }
        if (body.flirtLevels) {
          updates.flirtLevels = sanitizeFlirtLevels(body.flirtLevels);
        }

        const updated = await adminUpdateUserRomanticSettings(localUserId, updates);
        if (!updated) {
          return res.status(404).json({ error: 'User not found' });
        }
        res.json({ user: updated });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to update user';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.get(
    '/api/admin/users/:localUserId/chats',
    requireAdminSession,
    async (req, res) => {
      if (!isDatabaseConfigured()) {
        return res.status(503).json({ error: 'Postgres database not configured' });
      }
      try {
        await ensureDatabaseSchema();
        const localUserId = req.params.localUserId;
        const histories = await getAllChatHistoriesForUser(localUserId);
        res.json({ histories });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to inspect chats';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.delete(
    '/api/admin/users/:localUserId/chats',
    requireAdminSession,
    async (req, res) => {
      if (!isDatabaseConfigured()) {
        return res.status(503).json({ error: 'Postgres database not configured' });
      }
      try {
        await ensureDatabaseSchema();
        const localUserId = req.params.localUserId;
        const companionId =
          typeof req.query.companionId === 'string' &&
          VALID_COMPANIONS.has(req.query.companionId)
            ? (req.query.companionId as CompanionId)
            : undefined;
        await adminDeleteAllUserChats(localUserId, companionId);
        res.json({ deleted: true });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to delete chats';
        res.status(500).json({ error: msg });
      }
    },
  );

  // Admin Complaints Queue Endpoints
  app.get(
    '/api/admin/complaints',
    requireAdminSession,
    async (_req, res) => {
      if (!isDatabaseConfigured()) {
        return res.status(503).json({ error: 'Postgres database not configured' });
      }
      try {
        await ensureDatabaseSchema();
        const list = await listAllComplaints();
        res.json({ complaints: list });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to load complaints';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.patch(
    '/api/admin/complaints/:id',
    requireAdminSession,
    async (req, res) => {
      if (!isDatabaseConfigured()) {
        return res.status(503).json({ error: 'Postgres database not configured' });
      }
      try {
        await ensureDatabaseSchema();
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'Invalid complaint ID' });
        }
        const body = req.body as { status?: unknown };
        if (body.status !== 'open' && body.status !== 'resolved') {
          return res.status(400).json({ error: 'Status must be open or resolved' });
        }
        const updated = await updateComplaintStatus(id, body.status);
        if (!updated) {
          return res.status(404).json({ error: 'Complaint not found' });
        }
        res.json({ complaint: updated });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to update complaint';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.delete(
    '/api/admin/complaints/:id',
    requireAdminSession,
    async (req, res) => {
      if (!isDatabaseConfigured()) {
        return res.status(503).json({ error: 'Postgres database not configured' });
      }
      try {
        await ensureDatabaseSchema();
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'Invalid complaint ID' });
        }
        const deleted = await deleteComplaintById(id);
        if (!deleted) {
          return res.status(404).json({ error: 'Complaint not found' });
        }
        res.json({ deleted: true });
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Failed to delete complaint';
        res.status(500).json({ error: msg });
      }
    },
  );

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found' });
  });

  return app;
}
