import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { Modality, type LiveServerMessage } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import {
  DEFAULT_FLIRT_LEVELS,
  buildSystemPrompt,
  getCompanionById,
  type SupportedLanguage,
  type UserGender,
} from './src/lib/personas.ts';
import { liveAi } from './src/lib/gemini.ts';
import { ensureDatabaseSchema, isDatabaseConfigured } from './src/db/index.ts';
import {
  createComplaint,
  getAllChatHistoriesForUser,
  getAppUserByLocalId,
} from './src/db/queries.ts';
import {
  extractUserTokenFromHeaders,
  verifyUserToken,
} from './src/middleware/auth.ts';
import {
  VALID_COMPANIONS,
  createApiApp,
  reportComplaintToMayankDeclaration,
} from './src/server/app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  if (isDatabaseConfigured()) {
    try {
      await ensureDatabaseSchema();
    } catch (err) {
      console.error('Database schema initialization warning:', err);
    }
  }

  const app = createApiApp();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  const server = http.createServer(app);
  const liveWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    try {
      const requestUrl = new URL(req.url || '/', 'http://localhost');
      if (requestUrl.pathname !== '/api/live-call') {
        return;
      }

      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== host) {
            socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
            socket.destroy();
            return;
          }
        } catch {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      }

      const queryToken = requestUrl.searchParams.get('token') ?? undefined;
      const token = extractUserTokenFromHeaders(
        {
          authorization:
            typeof req.headers.authorization === 'string'
              ? req.headers.authorization
              : undefined,
          cookie:
            typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
        },
        queryToken,
      );

      const localUserId = token ? verifyUserToken(token) : null;
      if (!localUserId) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const appUser = isDatabaseConfigured()
        ? await getAppUserByLocalId(localUserId)
        : null;
      if (!appUser) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const companionId = requestUrl.searchParams.get('companionId') || 'kashish';
      if (!VALID_COMPANIONS.has(companionId)) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      liveWss.handleUpgrade(req, socket, head, (ws) => {
        liveWss.emit('connection', ws, req, { appUser, companionId });
      });
    } catch (error) {
      console.error('Live call WebSocket upgrade error:', error);
      socket.destroy();
    }
  });

  liveWss.on(
    'connection',
    async (
      clientWs: WebSocket,
      _req: http.IncomingMessage,
      context: {
        appUser: NonNullable<Awaited<ReturnType<typeof getAppUserByLocalId>>>;
        companionId: string;
      },
    ) => {
      const { appUser, companionId } = context;
      const companion = getCompanionById(companionId);
      const flirtLevels = appUser.flirtLevels ?? DEFAULT_FLIRT_LEVELS;
      const flirtLevel = flirtLevels[companion.id] ?? 'off';

      const basePrompt = buildSystemPrompt({
        companion,
        userName: appUser.name,
        userGender: (appUser.gender as UserGender) || 'male',
        language: (appUser.language as SupportedLanguage) || 'hinglish',
        romanticMode: Boolean(appUser.romanticMode),
        flirtLevel,
      });

      let recentContextSnippet = '';
      try {
        const histories = await getAllChatHistoriesForUser(appUser.localUserId);
        const thread = histories.find((h) => h.companionId === companion.id);
        const recent = (thread?.messages ?? [])
          .filter((m) => m.content.trim().length > 0)
          .slice(-8);
        if (recent.length > 0) {
          const lines = recent.map(
            (m) =>
              `${m.role === 'user' ? appUser.name : companion.name}: ${m.content.slice(0, 220)}`,
          );
          recentContextSnippet = `\n\nRECENT CHAT CONTEXT (you and ${appUser.name} were just talking about this):\n${lines.join('\n')}`;
        }
      } catch {
        // Non-fatal: continue live call without historical snippet
      }

      const liveSystemInstruction = [
        basePrompt,
        '',
        'VOICE CALL DELIVERY:',
        '- You are currently on a live real-time phone call (like a WhatsApp voice call).',
        `- Speak with your natural Indian vocal personality: ${companion.speechStyle}.`,
        '- Keep every spoken reply natural, expressive, and brief (1 to 3 crisp conversational sentences) so dialogue feels lively and back-and-forth.',
        '- Never read out markdown symbols, asterisks, or emojis aloud.',
        recentContextSnippet,
      ].join('\n');

      const sendToClient = (payload: Record<string, unknown>) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify(payload));
        }
      };

      let closed = false;

      const sessionPromise = liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: companion.geminiVoiceName,
              },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: [reportComplaintToMayankDeclaration] }],
          systemInstruction: liveSystemInstruction,
        },
        callbacks: {
          onopen: () => {
            sendToClient({ type: 'ready' });
          },
          onmessage: async (message: LiveServerMessage) => {
            const content = message.serverContent;

            if (content?.inputTranscription?.text) {
              sendToClient({
                type: 'inputTranscript',
                text: content.inputTranscription.text,
              });
            }

            if (content?.outputTranscription?.text) {
              sendToClient({
                type: 'outputTranscript',
                text: content.outputTranscription.text,
              });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendToClient({
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            if (content?.interrupted) {
              sendToClient({ type: 'interrupted' });
            }

            if (content?.turnComplete) {
              sendToClient({ type: 'turnComplete' });
            }

            const fnCalls = message.toolCall?.functionCalls ?? [];
            if (fnCalls.length > 0) {
              const session = await sessionPromise.catch(() => null);
              for (const call of fnCalls) {
                if (call.name === 'reportComplaintToMayank') {
                  const args = (call.args ?? {}) as Record<string, unknown>;
                  const summary =
                    typeof args.summary === 'string' && args.summary.trim()
                      ? args.summary.trim()
                      : 'Voice call issue escalated to Mayank';
                  const userQuote =
                    typeof args.userComplaintQuote === 'string' &&
                    args.userComplaintQuote.trim()
                      ? args.userComplaintQuote.trim()
                      : 'Reported during live voice call';
                  const assistantNote =
                    typeof args.assistantNote === 'string' && args.assistantNote.trim()
                      ? args.assistantNote.trim()
                      : `${companion.name} agreed to inform Mayank during voice call.`;

                  try {
                    await createComplaint({
                      localUserId: appUser.localUserId,
                      userName: appUser.name,
                      companionId: companion.id,
                      summary,
                      userQuote,
                      assistantNote,
                    });
                    sendToClient({ type: 'complaintLogged' });
                  } catch (err) {
                    console.error('Failed to persist live-call complaint:', err);
                  }

                  session?.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: {
                          recorded: true,
                          message:
                            'Complaint saved in Mayank Admin Panel. Reassure the user naturally in voice.',
                        },
                      },
                    ],
                  });
                }
              }
            }
          },
          onerror: (err: unknown) => {
            console.error('Gemini Live session error:', err);
            sendToClient({
              type: 'error',
              message: 'Live voice connection encountered an error.',
            });
          },
          onclose: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              sendToClient({ type: 'closed' });
              clientWs.close();
            }
          },
        },
      });

      // Trigger a warm natural phone pickup greeting as soon as Live session opens
      sessionPromise
        .then((session) => {
          if (closed) {
            session.close();
            return;
          }
          session.sendRealtimeInput({
            text: `(${appUser.name} just called you on voice call. Pick up and say a warm, natural 1-sentence greeting in character.)`,
          });
        })
        .catch((err) => {
          console.error('Failed to establish Gemini Live call:', err);
          sendToClient({
            type: 'error',
            message: 'Unable to start live voice session right now.',
          });
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.close();
          }
        });

      clientWs.on('message', (rawData) => {
        if (closed) return;
        let parsed: { type?: string; audio?: string };
        try {
          parsed = JSON.parse(rawData.toString()) as {
            type?: string;
            audio?: string;
          };
        } catch {
          return;
        }
        if (parsed.type === 'audio' && typeof parsed.audio === 'string' && parsed.audio) {
          sessionPromise
            .then((session) => {
              if (!closed) {
                session.sendRealtimeInput({
                  audio: {
                    data: parsed.audio!,
                    mimeType: 'audio/pcm;rate=16000',
                  },
                });
              }
            })
            .catch(() => {
              // Handled by initial catch
            });
        }
      });

      clientWs.on('close', () => {
        closed = true;
        sessionPromise
          .then((session) => {
            session.close();
          })
          .catch(() => {
            // Already closed/failed
          });
      });
    },
  );

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Saathi AI Assistant listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
