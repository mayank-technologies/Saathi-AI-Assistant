import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { ChatComposer } from './components/ChatComposer.tsx';
import { ChatHeader } from './components/ChatHeader.tsx';
import {
  CompanionSwitcher,
  type ActiveChatView,
} from './components/CompanionSwitcher.tsx';
import { MessageList } from './components/MessageList.tsx';
import { OnboardingView } from './components/OnboardingView.tsx';
import { SettingsDrawer } from './components/SettingsDrawer.tsx';
import { VoiceCallOverlay } from './components/VoiceCallOverlay.tsx';
import { VoiceCallUnavailableModal } from './components/VoiceCallUnavailableModal.tsx';
import {
  getCompanionById,
  type CompanionId,
  type SupportedLanguage,
  type UserGender,
} from './lib/personas.ts';
import { getThemeById, type ThemeId } from './lib/themes.ts';
import type {
  ActiveGameState,
  ChatAudioAttachment,
  ChatGameMeta,
  ChatHistoryRecord,
  ChatImageAttachment,
  ChatMessage,
  GroupChatRecord,
  RuntimeCapabilities,
  SaathiGameType,
  UserProfile,
} from './types/chat.ts';
import { readJsonSafe } from './utils/http.ts';
import {
  clearAllLocalSaathiData,
  createDefaultLocalGroupChat,
  deleteLocalCompanionThread,
  loadLocalGroupChat,
  loadLocalHistories,
  loadLocalProfile,
  saveLocalCompanionThread,
  saveLocalGroupChat,
  saveLocalProfile,
} from './utils/localFallback.ts';
import {
  playCompanionVoice,
  setTtsStateListener,
  stopVoice,
  type TtsPlaybackState,
} from './utils/tts.ts';

function applyThemeTokens(themeId: ThemeId | undefined) {
  const theme = getThemeById(themeId);
  const root = document.documentElement;
  root.style.setProperty('--saathi-bg', theme.bg);
  root.style.setProperty('--saathi-surface', theme.surface);
  root.style.setProperty('--saathi-surface-elevated', theme.surfaceElevated);
  root.style.setProperty('--saathi-primary', theme.primary);
  root.style.setProperty('--saathi-primary-text', theme.primaryText);
  root.style.setProperty('--saathi-text', theme.text);
  root.style.setProperty('--saathi-text-muted', theme.textMuted);
  root.style.setProperty('--saathi-border', theme.border);
  root.style.setProperty('--saathi-radius', theme.radius);
  root.style.setProperty('--saathi-user-bubble', theme.userBubbleBg);
  root.style.setProperty('--saathi-user-bubble-text', theme.userBubbleText);
  root.style.setProperty('--saathi-assistant-bubble', theme.assistantBubbleBg);
}

function createEmptyGroupChat(localUserId = ''): GroupChatRecord {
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

export default function App() {
  const [route, setRoute] = useState<'chat' | 'admin'>(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'chat',
  );

  const [sessionLoading, setSessionLoading] = useState(true);
  const [capabilities, setCapabilities] = useState<RuntimeCapabilities>({
    runtime: 'node',
    persistence: 'postgres',
    liveVoiceCall: true,
  });
  const [userToken, setUserToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const defaultTheme: ThemeId = 'cyberpunk-neon';
  const [activeView, setActiveView] = useState<ActiveChatView>('kashish');
  const [historiesByCompanion, setHistoriesByCompanion] = useState<
    Record<string, ChatHistoryRecord>
  >({});
  const [groupChat, setGroupChat] = useState<GroupChatRecord>(() =>
    createEmptyGroupChat(),
  );

  const [powerStateByCompanion, setPowerStateByCompanion] = useState<
    Record<CompanionId, boolean>
  >({
    kashish: true,
    karan: true,
    riya: true,
    arjun: true,
    neha: true,
    kavya: true,
  });

  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [callCompanionId, setCallCompanionId] = useState<CompanionId | null>(null);
  const [callUnavailableOpen, setCallUnavailableOpen] = useState(false);
  const [ttsMessageId, setTtsMessageId] = useState<string | null>(null);
  const [ttsState, setTtsState] = useState<TtsPlaybackState>('idle');
  const [activeGameByView, setActiveGameByView] = useState<
    Record<string, ActiveGameState | null>
  >({});

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  const debounceTimersRef = useRef<Record<string, number>>({});
  const groupDebounceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onPopState = () => {
      setRoute(window.location.pathname.startsWith('/admin') ? 'admin' : 'chat');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = useCallback((nextRoute: 'chat' | 'admin') => {
    const targetPath = nextRoute === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(nextRoute);
    stopVoice();
  }, []);

  useEffect(() => {
    applyThemeTokens(profile?.theme ?? defaultTheme);
  }, [profile?.theme]);

  useEffect(() => {
    setTtsStateListener((msgId, state) => {
      setTtsMessageId(msgId);
      setTtsState(state);
    });
    return () => {
      setTtsStateListener(null);
      stopVoice();
    };
  }, []);

  const buildRequestHeaders = useCallback(
    (tokenOverride?: string | null, includeJson = false): Record<string, string> => {
      const headers: Record<string, string> = {
        'X-Requested-With': 'SaathiClient',
      };
      if (includeJson) {
        headers['Content-Type'] = 'application/json';
      }
      const activeToken = tokenOverride !== undefined ? tokenOverride : userToken;
      if (activeToken) {
        headers.Authorization = `Bearer ${activeToken}`;
      }
      return headers;
    },
    [userToken],
  );

  const profileContext = useMemo(
    () =>
      profile
        ? {
            localUserId: profile.localUserId,
            name: profile.name,
            gender: profile.gender,
            language: profile.language,
            theme: profile.theme,
            romanticMode: profile.romanticMode,
            flirtLevels: profile.flirtLevels,
            autoVoice: profile.autoVoice,
          }
        : undefined,
    [profile],
  );

  const loadWorkspaceData = useCallback(
    async (tokenOverride?: string | null) => {
      setSessionLoading(true);
      try {
        const headers = buildRequestHeaders(tokenOverride, false);
        const meRes = await fetch('/api/me', {
          credentials: 'include',
          headers,
        });

        const meData = await readJsonSafe<{
          user?: UserProfile | null;
          capabilities?: RuntimeCapabilities;
          error?: string;
        }>(meRes, 'Could not load user profile');

        if (meData.capabilities) {
          setCapabilities(meData.capabilities);
        }

        if (meData.capabilities?.persistence === 'local') {
          const localProfile = loadLocalProfile();
          if (localProfile) {
            setProfile(localProfile);
            setHistoriesByCompanion(loadLocalHistories());
            setGroupChat(loadLocalGroupChat(localProfile.localUserId));
          } else {
            setProfile(null);
            setHistoriesByCompanion({});
            setGroupChat(createDefaultLocalGroupChat());
          }
          return;
        }

        if (meRes.status === 401) {
          setProfile(null);
          setHistoriesByCompanion({});
          setGroupChat(createEmptyGroupChat());
          return;
        }
        if (!meRes.ok || !meData.user) {
          throw new Error(meData.error || 'Could not load user profile');
        }

        setProfile(meData.user);

        const [chatsRes, groupRes] = await Promise.all([
          fetch('/api/chats', { credentials: 'include', headers }),
          fetch('/api/group-chat', { credentials: 'include', headers }),
        ]);

        if (chatsRes.ok) {
          const chatsData = await readJsonSafe<{
            histories: ChatHistoryRecord[];
          }>(chatsRes, 'Could not load chat history');
          const map: Record<string, ChatHistoryRecord> = {};
          for (const h of chatsData.histories ?? []) {
            map[h.companionId] = h;
          }
          setHistoriesByCompanion(map);
        }

        if (groupRes.ok) {
          const groupData = await readJsonSafe<{
            groupChat: GroupChatRecord;
          }>(groupRes, 'Could not load group chat');
          setGroupChat(groupData.groupChat);
        } else {
          setGroupChat(createEmptyGroupChat(meData.user.localUserId));
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to sync data';
        toast.error(msg);
      } finally {
        setSessionLoading(false);
      }
    },
    [buildRequestHeaders],
  );

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const handleCompleteOnboarding = useCallback(
    async (payload: {
      name: string;
      gender: UserGender;
      language: SupportedLanguage;
      theme: ThemeId;
    }) => {
      const res = await fetch('/api/onboarding', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SaathiClient',
        },
        body: JSON.stringify(payload),
      });

      const data = await readJsonSafe<{
        user?: UserProfile;
        userToken?: string;
        capabilities?: RuntimeCapabilities;
        error?: string;
      }>(res, 'Could not start onboarding session');

      if (!res.ok || !data.user || !data.userToken) {
        throw new Error(data.error || 'Could not start onboarding session');
      }

      if (data.capabilities) {
        setCapabilities(data.capabilities);
      }
      const nextPersistence =
        data.capabilities?.persistence ?? capabilities.persistence;

      if (nextPersistence === 'local') {
        clearAllLocalSaathiData();
        saveLocalProfile(data.user);
        const freshGroup = createDefaultLocalGroupChat(data.user.localUserId);
        saveLocalGroupChat(freshGroup);
        setGroupChat(freshGroup);
      } else {
        setGroupChat(createEmptyGroupChat(data.user.localUserId));
      }

      setUserToken(data.userToken);
      setProfile(data.user);
      setHistoriesByCompanion({});
      toast.success(`Welcome, ${data.user.name}!`);
    },
    [capabilities.persistence],
  );

  const handleResetProfile = useCallback(async () => {
    try {
      await fetch('/api/onboarding/reset', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'SaathiClient' },
      });
      clearAllLocalSaathiData();
      stopVoice();
      setUserToken(null);
      setProfile(null);
      setHistoriesByCompanion({});
      setGroupChat(createEmptyGroupChat());
      setActiveGameByView({});
      setActiveView('kashish');
      setSearchOpen(false);
      setSearchQuery('');
      setActiveMatchIndex(0);
      setSettingsOpen(false);
    } catch {
      toast.error('Failed to reset profile');
    }
  }, []);

  // 400ms Debounced Cloud Auto-Persistence (or immediate localStorage write) for 1-on-1 threads
  const schedulePersistCompanionThread = useCallback(
    (companionId: CompanionId, nextMessages: ChatMessage[]) => {
      if (capabilities.persistence === 'local') {
        saveLocalCompanionThread(
          profile?.localUserId ?? 'local_dost',
          companionId,
          nextMessages,
        );
        return;
      }

      const existingTimer = debounceTimersRef.current[companionId];
      if (existingTimer) {
        window.clearTimeout(existingTimer);
      }
      debounceTimersRef.current[companionId] = window.setTimeout(async () => {
        try {
          const firstUserLine = nextMessages.find((m) => m.role === 'user')?.content;
          const title = firstUserLine
            ? firstUserLine.slice(0, 48)
            : `${getCompanionById(companionId).name} Chat`;
          await fetch(`/api/chats/${companionId}`, {
            method: 'PUT',
            credentials: 'include',
            headers: buildRequestHeaders(undefined, true),
            body: JSON.stringify({
              title,
              messages: nextMessages,
              profileContext,
            }),
          });
        } catch {
          // Silent background persistence error handled on next sync
        }
      }, 400);
    },
    [buildRequestHeaders, capabilities.persistence, profile?.localUserId, profileContext],
  );

  // 400ms Debounced Cloud Auto-Persistence (or immediate localStorage write) for Saathi Squad Group Chat
  const schedulePersistGroupChat = useCallback(
    (nextGroup: GroupChatRecord) => {
      if (capabilities.persistence === 'local') {
        saveLocalGroupChat(nextGroup);
        return;
      }

      if (groupDebounceTimerRef.current) {
        window.clearTimeout(groupDebounceTimerRef.current);
      }
      groupDebounceTimerRef.current = window.setTimeout(async () => {
        try {
          await fetch('/api/group-chat', {
            method: 'PUT',
            credentials: 'include',
            headers: buildRequestHeaders(undefined, true),
            body: JSON.stringify({
              title: nextGroup.title,
              memberIds: nextGroup.memberIds,
              messages: nextGroup.messages,
              profileContext,
            }),
          });
        } catch {
          // Silent background persistence error handled on next sync
        }
      }, 400);
    },
    [buildRequestHeaders, capabilities.persistence, profileContext],
  );

  const handleUpdateProfile = useCallback(
    async (updates: {
      name?: string;
      gender?: UserGender;
      language?: SupportedLanguage;
      theme?: ThemeId;
      romanticMode?: boolean;
      autoVoice?: boolean;
    }) => {
      const previous = profile;
      const optimisticProfile = profile
        ? { ...profile, ...updates, lastActive: new Date().toISOString() }
        : null;
      if (optimisticProfile) {
        setProfile(optimisticProfile);
      }

      if (capabilities.persistence === 'local') {
        if (optimisticProfile) {
          saveLocalProfile(optimisticProfile);
        }
        return;
      }

      try {
        const res = await fetch('/api/me', {
          method: 'PATCH',
          credentials: 'include',
          headers: buildRequestHeaders(undefined, true),
          body: JSON.stringify(updates),
        });
        const data = await readJsonSafe<{ user?: UserProfile; error?: string }>(
          res,
          'Failed to save settings',
        );
        if (!res.ok || !data.user) {
          throw new Error(data.error || 'Update failed');
        }
        setProfile(data.user);
      } catch {
        setProfile(previous);
        toast.error('Failed to save settings');
      }
    },
    [profile, buildRequestHeaders, capabilities.persistence],
  );

  const handlePlayVoice = useCallback(
    async (message: ChatMessage, companionOverride?: CompanionId) => {
      const targetCompanionId: CompanionId =
        companionOverride ??
        message.companionId ??
        (activeView === 'group' ? 'kashish' : activeView);
      try {
        await playCompanionVoice({
          messageId: message.id,
          text: message.content,
          companionId: targetCompanionId,
          userToken,
        });
      } catch {
        toast.error('Voice playback unavailable');
      }
    },
    [activeView, userToken],
  );

  const handleToggleGroupMember = useCallback(
    (memberId: CompanionId) => {
      setGroupChat((prev) => {
        const exists = prev.memberIds.includes(memberId);
        let nextMemberIds: CompanionId[];
        if (exists) {
          if (prev.memberIds.length <= 2) {
            toast.info('Keep at least 2 companions in Saathi Squad.');
            return prev;
          }
          nextMemberIds = prev.memberIds.filter((id) => id !== memberId);
        } else {
          nextMemberIds = [...prev.memberIds, memberId].slice(0, 6);
        }
        const nextGroup: GroupChatRecord = {
          ...prev,
          memberIds: nextMemberIds,
          updatedAt: new Date().toISOString(),
        };
        schedulePersistGroupChat(nextGroup);
        return nextGroup;
      });
    },
    [schedulePersistGroupChat],
  );

  const sendChatTurn = useCallback(
    async (
      text: string,
      images: ChatImageAttachment[],
      audioAttachment?: ChatAudioAttachment,
    ) => {
      if (activeView === 'group') {
        const currentMessages = groupChat.messages;
        const userMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'user',
          content: text,
          images: images.length > 0 ? images : undefined,
          audio: audioAttachment,
          createdAt: new Date().toISOString(),
        };
        const optimisticMessages = [...currentMessages, userMsg];
        const optimisticGroup: GroupChatRecord = {
          ...groupChat,
          messages: optimisticMessages,
          updatedAt: new Date().toISOString(),
        };
        setGroupChat(optimisticGroup);
        schedulePersistGroupChat(optimisticGroup);

        setSending(true);
        try {
          const res = await fetch('/api/group-chat', {
            method: 'POST',
            credentials: 'include',
            headers: buildRequestHeaders(undefined, true),
            body: JSON.stringify({
              memberIds: groupChat.memberIds,
              message: text,
              images: images.map((img) => img.dataUrl),
              profileContext,
              history: currentMessages.slice(-16).map((m) => ({
                role: m.role,
                companionId: m.companionId,
                content: m.content,
              })),
            }),
          });

          const data = await readJsonSafe<{
            replies?: Array<{ companionId: CompanionId; content: string }>;
            complaintLogged?: boolean;
            error?: string;
          }>(res, 'Squad could not reply');

          if (!res.ok || !data.replies || data.replies.length === 0) {
            throw new Error(data.error || 'Squad could not reply');
          }

          if (data.complaintLogged) {
            toast.info('Note forwarded to Mayank.');
          }

          const now = new Date().toISOString();
          const replyMsgs: ChatMessage[] = data.replies.map((r) => ({
            id: crypto.randomUUID(),
            role: 'assistant',
            companionId: r.companionId,
            content: r.content,
            createdAt: now,
          }));

          const updatedMessages = [...optimisticMessages, ...replyMsgs];
          const savedGroup: GroupChatRecord = {
            ...optimisticGroup,
            messages: updatedMessages,
            updatedAt: now,
          };
          setGroupChat(savedGroup);
          schedulePersistGroupChat(savedGroup);

          if (profile?.autoVoice && replyMsgs[0]) {
            void handlePlayVoice(replyMsgs[0], replyMsgs[0].companionId);
          }
        } catch (err: unknown) {
          const msg =
            err instanceof Error ? err.message : 'Failed to send group message';
          toast.error(msg);
          throw err;
        } finally {
          setSending(false);
        }
        return;
      }

      // 1-on-1 Real-Time SSE Streaming Chat
      const companionId = activeView;
      const companion = getCompanionById(companionId);
      const currentMessages = historiesByCompanion[companionId]?.messages ?? [];

      const userMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        content: text,
        images: images.length > 0 ? images : undefined,
        audio: audioAttachment,
        createdAt: new Date().toISOString(),
      };

      const optimisticMessages = [...currentMessages, userMsg];
      setHistoriesByCompanion((prev) => ({
        ...prev,
        [companionId]: {
          ...(prev[companionId] ?? {
            id: 0,
            localUserId: profile?.localUserId ?? '',
            threadId: `${profile?.localUserId ?? ''}__${companionId}`,
            companionId,
            title: `${companion.name} Chat`,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }),
          messages: optimisticMessages,
        },
      }));
      schedulePersistCompanionThread(companionId, optimisticMessages);

      setSending(true);
      setStreamingText('');
      try {
        const res = await fetch('/api/chat/stream', {
          method: 'POST',
          credentials: 'include',
          headers: buildRequestHeaders(undefined, true),
          body: JSON.stringify({
            companionId,
            message: text,
            images: images.map((img) => img.dataUrl),
            profileContext,
            history: currentMessages.slice(-18).map((m) => ({
              role: m.role,
              content: m.content,
            })),
          }),
        });

        if (!res.ok) {
          let errText = 'Companion could not reply';
          try {
            const errJson = await readJsonSafe<{ error?: string }>(
              res,
              'Companion could not reply',
            );
            if (errJson.error) errText = errJson.error;
          } catch (parseErr: unknown) {
            if (parseErr instanceof Error && parseErr.message) {
              errText = parseErr.message;
            }
          }
          throw new Error(errText);
        }

        if (!res.body) {
          throw new Error('Streaming response unavailable');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let finalizedReply: string | null = null;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() ?? '';

          for (const block of blocks) {
            const dataLine = block
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!dataLine) continue;
            const jsonStr = dataLine.slice(6).trim();
            if (!jsonStr) continue;

            const evt = JSON.parse(jsonStr) as {
              type: 'delta' | 'complaintLogged' | 'done' | 'error';
              text?: string;
              reply?: string;
              error?: string;
            };

            if (evt.type === 'delta' && evt.text) {
              accumulated += evt.text;
              setStreamingText(accumulated);
            } else if (evt.type === 'complaintLogged') {
              toast.info('Note forwarded to Mayank.');
            } else if (evt.type === 'done') {
              finalizedReply = (evt.reply ?? accumulated).trim();
            } else if (evt.type === 'error') {
              throw new Error(evt.error || 'Companion could not reply');
            }
          }
        }

        const replyContent = (finalizedReply ?? accumulated).trim();
        if (!replyContent) {
          throw new Error('Companion could not reply right now.');
        }

        const assistantMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: replyContent,
          createdAt: new Date().toISOString(),
        };

        const updatedMessages = [...optimisticMessages, assistantMsg];
        setHistoriesByCompanion((prev) => ({
          ...prev,
          [companionId]: {
            ...prev[companionId],
            messages: updatedMessages,
            updatedAt: new Date().toISOString(),
          },
        }));
        schedulePersistCompanionThread(companionId, updatedMessages);

        if (profile?.autoVoice) {
          void handlePlayVoice(assistantMsg, companionId);
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'Failed to send message';
        toast.error(msg);
        throw err;
      } finally {
        setSending(false);
        setStreamingText('');
      }
    },
    [
      activeView,
      groupChat,
      historiesByCompanion,
      profile,
      profileContext,
      buildRequestHeaders,
      schedulePersistCompanionThread,
      schedulePersistGroupChat,
      handlePlayVoice,
    ],
  );

  const handleSendMessage = useCallback(
    async (text: string, images: ChatImageAttachment[]) => {
      await sendChatTurn(text, images);
    },
    [sendChatTurn],
  );

  const handleSendVoiceNote = useCallback(
    async (audio: ChatAudioAttachment) => {
      setSending(true);
      try {
        const res = await fetch('/api/voice-note/transcribe', {
          method: 'POST',
          credentials: 'include',
          headers: buildRequestHeaders(undefined, true),
          body: JSON.stringify({
            audioDataUrl: audio.dataUrl,
            profileContext,
          }),
        });
        const data = await readJsonSafe<{
          transcript?: string;
          error?: string;
        }>(res, 'Could not process voice note');
        if (!res.ok || !data.transcript) {
          throw new Error(data.error || 'Could not process voice note');
        }
        const transcript = data.transcript.trim();
        await sendChatTurn(transcript, [], {
          ...audio,
          transcript,
        });
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'Failed to send voice note';
        toast.error(msg);
        setSending(false);
      }
    },
    [buildRequestHeaders, profileContext, sendChatTurn],
  );

  const runGameTurn = useCallback(
    async (params: {
      view: ActiveChatView;
      gameType: SaathiGameType;
      roundNumber: number;
      score: number;
      totalQuestions: number;
      userAction: string;
      historySnapshot: ChatMessage[];
    }) => {
      const isGroup = params.view === 'group';
      setSending(true);
      try {
        const res = await fetch('/api/games/turn', {
          method: 'POST',
          credentials: 'include',
          headers: buildRequestHeaders(undefined, true),
          body: JSON.stringify({
            gameType: params.gameType,
            mode: isGroup ? 'group' : 'single',
            companionId: isGroup ? undefined : params.view,
            memberIds: isGroup ? groupChat.memberIds : undefined,
            roundNumber: params.roundNumber,
            score: params.score,
            totalQuestions: params.totalQuestions,
            userAction: params.userAction,
            profileContext,
            history: params.historySnapshot.slice(-10).map((m) => ({
              role: m.role,
              companionId: m.companionId,
              content: m.content,
            })),
          }),
        });

        const data = await readJsonSafe<{
          companionId?: CompanionId;
          content?: string;
          gameMeta?: ChatGameMeta;
          error?: string;
        }>(res, 'Could not run game turn');
        if (!res.ok || !data.content || !data.gameMeta) {
          throw new Error(data.error || 'Could not run game turn');
        }

        const now = new Date().toISOString();
        const gameMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'assistant',
          companionId: isGroup ? data.companionId : undefined,
          content: data.content,
          gameMeta: data.gameMeta,
          createdAt: now,
        };

        if (params.view === 'group') {
          setGroupChat((prev) => {
            const updatedMessages = [...prev.messages, gameMsg];
            const nextGroup: GroupChatRecord = {
              ...prev,
              messages: updatedMessages,
              updatedAt: now,
            };
            schedulePersistGroupChat(nextGroup);
            return nextGroup;
          });
        } else {
          const cid = params.view;
          const comp = getCompanionById(cid);
          setHistoriesByCompanion((prev) => {
            const existing = prev[cid];
            const updatedMessages = [...(existing?.messages ?? []), gameMsg];
            schedulePersistCompanionThread(cid, updatedMessages);
            return {
              ...prev,
              [cid]: {
                ...(existing ?? {
                  id: 0,
                  localUserId: profile?.localUserId ?? '',
                  threadId: `${profile?.localUserId ?? ''}__${cid}`,
                  companionId: cid,
                  title: `${comp.name} Chat`,
                  createdAt: now,
                }),
                messages: updatedMessages,
                updatedAt: now,
              },
            };
          });
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Game turn failed';
        toast.error(msg);
      } finally {
        setSending(false);
      }
    },
    [
      buildRequestHeaders,
      groupChat.memberIds,
      profile?.localUserId,
      profileContext,
      schedulePersistCompanionThread,
      schedulePersistGroupChat,
    ],
  );

  const handleStartGame = useCallback(
    (gameType: SaathiGameType) => {
      if (sending) return;
      const view = activeView;
      const currentMessages =
        view === 'group'
          ? groupChat.messages
          : (historiesByCompanion[view]?.messages ?? []);

      setActiveGameByView((prev) => ({
        ...prev,
        [view]: {
          gameType,
          roundNumber: 1,
          score: 0,
          totalQuestions: 0,
        },
      }));

      void runGameTurn({
        view,
        gameType,
        roundNumber: 1,
        score: 0,
        totalQuestions: 0,
        userAction: 'START_GAME',
        historySnapshot: currentMessages,
      });
    },
    [activeView, groupChat.messages, historiesByCompanion, runGameTurn, sending],
  );

  const handleGameChoice = useCallback(
    (
      messageId: string,
      choice: { optionIndex?: number; actionLabel?: string },
    ) => {
      if (sending) return;
      const view = activeView;
      const isGroup = view === 'group';
      const currentMessages = isGroup
        ? groupChat.messages
        : (historiesByCompanion[view]?.messages ?? []);
      const targetMsg = currentMessages.find((m) => m.id === messageId);
      if (!targetMsg?.gameMeta) return;

      const meta = targetMsg.gameMeta;
      const gameType = meta.gameType;
      const existingState = activeGameByView[view];
      let nextScore = existingState?.score ?? meta.score ?? 0;
      let nextTotal = existingState?.totalQuestions ?? meta.totalQuestions ?? 0;
      let userActionPrompt = '';

      const updatedMeta: ChatGameMeta = { ...meta };
      if (typeof choice.optionIndex === 'number' && meta.options) {
        updatedMeta.selectedOptionIndex = choice.optionIndex;
        const pickedLabel = meta.options[choice.optionIndex] ?? '';
        if (gameType === 'trivia') {
          nextTotal += 1;
          const isCorrect = choice.optionIndex === meta.correctOptionIndex;
          if (isCorrect) nextScore += 1;
          const correctLabel =
            typeof meta.correctOptionIndex === 'number'
              ? meta.options[meta.correctOptionIndex] ?? ''
              : '';
          userActionPrompt = `User picked option "${pickedLabel}" which was ${
            isCorrect ? 'CORRECT' : `WRONG (correct answer: "${correctLabel}")`
          }. React and give the next Trivia question!`;
        } else {
          userActionPrompt = `User picked "${pickedLabel}" in Rapid Fire! React playfully and give the next 2-choice dilemma.`;
        }
      } else if (choice.actionLabel) {
        updatedMeta.selectedAction = choice.actionLabel;
        userActionPrompt = `User clicked "${choice.actionLabel}" in Truth or Dare.`;
      } else {
        return;
      }

      const nextRound = meta.roundNumber + 1;
      const updatedMessages = currentMessages.map((m) =>
        m.id === messageId ? { ...m, gameMeta: updatedMeta } : m,
      );

      if (isGroup) {
        const nextGroup: GroupChatRecord = {
          ...groupChat,
          messages: updatedMessages,
          updatedAt: new Date().toISOString(),
        };
        setGroupChat(nextGroup);
        schedulePersistGroupChat(nextGroup);
      } else {
        setHistoriesByCompanion((prev) => ({
          ...prev,
          [view]: {
            ...prev[view],
            messages: updatedMessages,
            updatedAt: new Date().toISOString(),
          },
        }));
        schedulePersistCompanionThread(view, updatedMessages);
      }

      setActiveGameByView((prev) => ({
        ...prev,
        [view]: {
          gameType,
          roundNumber: nextRound,
          score: nextScore,
          totalQuestions: nextTotal,
        },
      }));

      void runGameTurn({
        view,
        gameType,
        roundNumber: nextRound,
        score: nextScore,
        totalQuestions: nextTotal,
        userAction: userActionPrompt,
        historySnapshot: updatedMessages,
      });
    },
    [
      activeGameByView,
      activeView,
      groupChat,
      historiesByCompanion,
      runGameTurn,
      schedulePersistCompanionThread,
      schedulePersistGroupChat,
      sending,
    ],
  );

  const handleEndGame = useCallback(() => {
    setActiveGameByView((prev) => ({ ...prev, [activeView]: null }));
    toast.info('Game ended.');
  }, [activeView]);

  const handleAppendCallMessages = useCallback(
    (
      companionId: CompanionId,
      turns: Array<{ role: 'user' | 'assistant'; content: string }>,
    ) => {
      if (turns.length === 0) return;
      const companion = getCompanionById(companionId);
      const now = new Date().toISOString();
      const newMessages: ChatMessage[] = turns.map((t) => ({
        id: crypto.randomUUID(),
        role: t.role,
        content: t.content,
        createdAt: now,
      }));

      setHistoriesByCompanion((prev) => {
        const existingThread = prev[companionId];
        const existingMessages = existingThread?.messages ?? [];
        const updatedMessages = [...existingMessages, ...newMessages];
        schedulePersistCompanionThread(companionId, updatedMessages);
        return {
          ...prev,
          [companionId]: {
            ...(existingThread ?? {
              id: 0,
              localUserId: profile?.localUserId ?? '',
              threadId: `${profile?.localUserId ?? ''}__${companionId}`,
              companionId,
              title: `${companion.name} Chat`,
              createdAt: now,
            }),
            messages: updatedMessages,
            updatedAt: now,
          },
        };
      });
    },
    [profile?.localUserId, schedulePersistCompanionThread],
  );

  const handleClearCurrentChat = useCallback(async () => {
    try {
      if (activeView === 'group') {
        if (capabilities.persistence !== 'local') {
          const res = await fetch('/api/group-chat', {
            method: 'DELETE',
            credentials: 'include',
            headers: buildRequestHeaders(undefined, false),
          });
          if (!res.ok) throw new Error('Delete failed');
        }
        setGroupChat((prev) => {
          const nextGroup: GroupChatRecord = {
            ...prev,
            messages: [],
            updatedAt: new Date().toISOString(),
          };
          if (capabilities.persistence === 'local') {
            saveLocalGroupChat(nextGroup);
          }
          return nextGroup;
        });
        setActiveGameByView((prev) => ({ ...prev, group: null }));
        stopVoice();
        toast.success('Cleared Saathi Squad chat');
        return;
      }

      if (capabilities.persistence === 'local') {
        deleteLocalCompanionThread(activeView);
      } else {
        const res = await fetch(`/api/chats/${activeView}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: buildRequestHeaders(undefined, false),
        });
        if (!res.ok) throw new Error('Delete failed');
      }

      setHistoriesByCompanion((prev) => {
        const next = { ...prev };
        delete next[activeView];
        return next;
      });
      setActiveGameByView((prev) => ({ ...prev, [activeView]: null }));
      stopVoice();
      toast.success(`Cleared ${getCompanionById(activeView).name} chat`);
    } catch {
      toast.error('Failed to clear chat history');
    }
  }, [activeView, buildRequestHeaders, capabilities.persistence]);

  const isGroupMode = activeView === 'group';
  const activeMessages = useMemo(
    () =>
      isGroupMode
        ? groupChat.messages
        : (historiesByCompanion[activeView]?.messages ?? []),
    [isGroupMode, groupChat.messages, historiesByCompanion, activeView],
  );

  const matchingMessageIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return activeMessages
      .filter((m) =>
        (m.content || m.audio?.transcript || '').toLowerCase().includes(q),
      )
      .map((m) => m.id);
  }, [activeMessages, searchQuery]);

  const safeMatchIndex =
    matchingMessageIds.length === 0
      ? 0
      : Math.min(activeMatchIndex, matchingMessageIds.length - 1);
  const activeMatchMessageId = matchingMessageIds[safeMatchIndex] ?? null;

  if (route === 'admin') {
    return (
      <>
        <Toaster position="top-center" richColors />
        <AdminDashboard
          onBackToChat={() => {
            navigateTo('chat');
            void loadWorkspaceData();
          }}
        />
      </>
    );
  }

  if (sessionLoading) {
    return (
      <div
        className="h-screen w-full flex items-center justify-center text-sm"
        style={{
          backgroundColor: 'var(--saathi-bg)',
          color: 'var(--saathi-text-muted)',
        }}
      >
        Loading Saathi AI Assistant...
      </div>
    );
  }

  if (!profile) {
    return (
      <>
        <Toaster position="top-center" richColors />
        <OnboardingView
          activeThemeId={defaultTheme}
          onCompleteOnboarding={handleCompleteOnboarding}
        />
      </>
    );
  }

  const groupMembers = groupChat.memberIds.map((id) => getCompanionById(id));
  const activeCompanion = isGroupMode
    ? (groupMembers[0] ?? getCompanionById('kashish'))
    : getCompanionById(activeView);
  const isPowerOn = isGroupMode
    ? true
    : (powerStateByCompanion[activeView] ?? true);
  const lastAssistantMsg = [...activeMessages]
    .reverse()
    .find((m) => m.role === 'assistant');

  return (
    <div
      className="h-[100dvh] w-full flex flex-col lg:flex-row overflow-hidden"
      style={{
        backgroundColor: 'var(--saathi-bg)',
        color: 'var(--saathi-text)',
      }}
    >
      <Toaster position="top-center" richColors />

      <CompanionSwitcher
        activeView={activeView}
        onSelectView={(view) => {
          setActiveView(view);
          setSearchOpen(false);
          setSearchQuery('');
          setActiveMatchIndex(0);
          stopVoice();
        }}
        historiesByCompanion={historiesByCompanion}
        groupChat={groupChat}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="flex-1 min-w-0 min-h-0 flex flex-col">
        <ChatHeader
          isGroupMode={isGroupMode}
          companion={activeCompanion}
          groupMembers={groupMembers}
          isPowerOn={isPowerOn}
          liveVoiceCallSupported={capabilities.liveVoiceCall}
          onTogglePower={() => {
            if (isGroupMode) return;
            const targetId = activeView;
            setPowerStateByCompanion((prev) => {
              const nextVal = !prev[targetId];
              if (!nextVal) {
                stopVoice();
                if (callCompanionId === targetId) {
                  setCallCompanionId(null);
                }
              }
              return { ...prev, [targetId]: nextVal };
            });
          }}
          onStartVoiceCall={() => {
            if (isGroupMode) return;
            if (!capabilities.liveVoiceCall) {
              stopVoice();
              setCallUnavailableOpen(true);
              return;
            }
            if (!isPowerOn) {
              toast.info(
                `Turn ${activeCompanion.name} ON first to start a voice call.`,
              );
              return;
            }
            stopVoice();
            setCallCompanionId(activeView);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          searchOpen={searchOpen}
          searchQuery={searchQuery}
          matchCount={matchingMessageIds.length}
          activeMatchIndex={safeMatchIndex}
          onToggleSearch={() => {
            setSearchOpen((prev) => {
              const next = !prev;
              if (!next) {
                setSearchQuery('');
                setActiveMatchIndex(0);
              }
              return next;
            });
          }}
          onSearchQueryChange={(q) => {
            setSearchQuery(q);
            setActiveMatchIndex(0);
          }}
          onPrevMatch={() => {
            if (matchingMessageIds.length === 0) return;
            setActiveMatchIndex(
              (prev) =>
                (prev - 1 + matchingMessageIds.length) %
                matchingMessageIds.length,
            );
          }}
          onNextMatch={() => {
            if (matchingMessageIds.length === 0) return;
            setActiveMatchIndex(
              (prev) => (prev + 1) % matchingMessageIds.length,
            );
          }}
        />

        <MessageList
          isGroupMode={isGroupMode}
          companion={activeCompanion}
          groupMembers={groupMembers}
          onToggleGroupMember={handleToggleGroupMember}
          messages={activeMessages}
          sending={sending}
          streamingContent={streamingText}
          isPowerOn={isPowerOn}
          ttsMessageId={ttsMessageId}
          ttsState={ttsState}
          onPlayVoice={(msg, companionOverride) =>
            void handlePlayVoice(msg, companionOverride)
          }
          onStarterClick={(prompt) => void handleSendMessage(prompt, [])}
          onStartGame={handleStartGame}
          onGameChoice={handleGameChoice}
          searchQuery={searchQuery}
          activeMatchMessageId={activeMatchMessageId}
        />

        <ChatComposer
          companionName={isGroupMode ? 'Saathi Squad' : activeCompanion.name}
          isPowerOn={isPowerOn}
          sending={sending}
          hasLastAssistantMessage={Boolean(lastAssistantMsg)}
          activeGame={activeGameByView[activeView] ?? null}
          onSend={handleSendMessage}
          onSendVoiceNote={handleSendVoiceNote}
          onStartGame={handleStartGame}
          onEndGame={handleEndGame}
          onSpeakLatest={() => {
            if (lastAssistantMsg) {
              void handlePlayVoice(
                lastAssistantMsg,
                lastAssistantMsg.companionId,
              );
            }
          }}
        />
      </main>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        profile={profile}
        activeCompanionName={isGroupMode ? 'Saathi Squad' : activeCompanion.name}
        onUpdateProfile={handleUpdateProfile}
        onClearCurrentChat={handleClearCurrentChat}
        onResetProfile={handleResetProfile}
      />

      {callCompanionId ? (
        <VoiceCallOverlay
          companion={getCompanionById(callCompanionId)}
          userToken={userToken}
          onAppendCallMessages={handleAppendCallMessages}
          onClose={() => setCallCompanionId(null)}
        />
      ) : null}

      <VoiceCallUnavailableModal
        open={callUnavailableOpen}
        companionName={activeCompanion.name}
        onClose={() => setCallUnavailableOpen(false)}
      />
    </div>
  );
}
