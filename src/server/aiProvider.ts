import type { Content, FunctionDeclaration, Part, Schema } from '@google/genai';
import { ai } from '../lib/gemini.ts';

export const GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

export const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const GROQ_TEXT_PRIMARY_MODEL = 'llama-3.3-70b-versatile';
export const GROQ_TEXT_FAST_MODEL = 'llama-3.1-8b-instant';
export const GROQ_VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';

const GEMINI_PRIMARY_TIMEOUT_MS = 7_500;
const GEMINI_FALLBACK_TIMEOUT_MS = 20_000;
const COOLDOWN_MS = 5 * 60 * 1000;

// In-memory circuit breaker so repeated stalls on a struggling model route
// immediately to the healthy fallback tier without waiting on timeouts every turn.
const modelCooldownUntil = new Map<string, number>();

function isModelInCooldown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function markModelCooldown(model: string, durationMs = COOLDOWN_MS): void {
  modelCooldownUntil.set(model, Date.now() + durationMs);
}

export function hasGeminiApiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export function hasGroqApiKey(): boolean {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().length > 0);
}

export function hasAnyChatAiProvider(): boolean {
  return hasGeminiApiKey() || hasGroqApiKey();
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface InlineImageInput {
  mimeType: string;
  data: string;
  dataUrl?: string;
}

export interface ComplaintToolPayload {
  summary: string;
  userComplaintQuote: string;
  assistantNote: string;
}

export type ComplaintCallback = (payload: ComplaintToolPayload) => Promise<boolean>;

interface GroqMessageContentPart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
}

interface GroqToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface GroqMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | GroqMessageContentPart[] | null;
  tool_calls?: GroqToolCall[];
  tool_call_id?: string;
}

interface GroqToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createTimeoutController(ms: number, label: string): {
  signal: AbortSignal;
  clear: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`${label} timed out after ${ms}ms`));
  }, ms);
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  };
}

function isTimeoutOrAbortError(error: unknown): boolean {
  if (!error) return false;
  const msg = (error instanceof Error ? `${error.name} ${error.message}` : String(error)).toLowerCase();
  return msg.includes('timed out') || msg.includes('timeout') || msg.includes('abort');
}

export function isRetryableAiError(error: unknown): boolean {
  if (isTimeoutOrAbortError(error)) return true;
  if (!error || typeof error !== 'object') {
    const str = String(error ?? '').toLowerCase();
    return (
      str.includes('429') ||
      str.includes('503') ||
      str.includes('500') ||
      str.includes('502') ||
      str.includes('504') ||
      str.includes('resource_exhausted') ||
      str.includes('rate limit') ||
      str.includes('overloaded') ||
      str.includes('fetch failed')
    );
  }

  const errObj = error as { status?: unknown; code?: unknown; message?: unknown };
  const status = typeof errObj.status === 'number' ? errObj.status : Number(errObj.status);
  if ([408, 429, 500, 502, 503, 504].includes(status)) {
    return true;
  }

  const msg = `${typeof errObj.message === 'string' ? errObj.message : ''} ${typeof errObj.code === 'string' ? errObj.code : ''}`.toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed')
  );
}

export function formatFriendlyAiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();
  const groqAvailable = hasGroqApiKey();

  if (!hasGeminiApiKey() && !groqAvailable) {
    return {
      status: 503,
      message:
        'AI service is not configured yet. Add GEMINI_API_KEY or GROQ_API_KEY in server environment variables.',
    };
  }

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('invalid api key')) {
    return {
      status: 502,
      message: groqAvailable
        ? 'Primary and backup AI keys could not authenticate. Please verify GEMINI_API_KEY and GROQ_API_KEY in your server settings.'
        : 'Gemini API key was rejected or lacks permission. Please verify GEMINI_API_KEY or add a backup GROQ_API_KEY in Settings / Vercel Environment Variables.',
    };
  }

  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('rate limit')) {
    return {
      status: 429,
      message: groqAvailable
        ? 'Both Gemini and Groq hit temporary rate limits. Please wait a few seconds and send again.'
        : 'Gemini API rate limit reached. Please wait a few seconds, or add a free backup GROQ_API_KEY in Vercel / Secrets.',
    };
  }

  if (
    lower.includes('503') ||
    lower.includes('overloaded') ||
    lower.includes('unavailable') ||
    lower.includes('timeout') ||
    lower.includes('timed out')
  ) {
    return {
      status: 503,
      message: groqAvailable
        ? 'AI providers are temporarily busy right now. Please try again in a moment.'
        : 'Gemini service is temporarily busy. Please try again in a moment or configure GROQ_API_KEY as backup.',
    };
  }

  return {
    status: 502,
    message: groqAvailable
      ? 'Could not generate a response from Gemini or Groq right now. Please try again.'
      : 'Gemini could not formulate a response right now. Please try again or add GROQ_API_KEY as backup.',
  };
}

function buildGeminiContents(
  history: ChatHistoryTurn[],
  userText: string,
  images: InlineImageInput[],
): Content[] {
  const contents: Content[] = [];
  for (const item of history) {
    if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
    contents.push({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: item.content.slice(0, 4000) }],
    });
  }

  const currentParts: Part[] = images.map((img) => ({
    inlineData: {
      mimeType: img.mimeType,
      data: img.data,
    },
  }));
  currentParts.push({ text: userText });
  contents.push({ role: 'user', parts: currentParts });
  return contents;
}

function buildGroqMessages(
  systemInstruction: string,
  history: ChatHistoryTurn[],
  userText: string,
  images: InlineImageInput[],
): GroqMessage[] {
  const messages: GroqMessage[] = [
    { role: 'system', content: systemInstruction },
  ];

  for (const item of history) {
    if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
    messages.push({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: item.content.slice(0, 4000),
    });
  }

  if (images.length > 0) {
    const parts: GroqMessageContentPart[] = [
      { type: 'text', text: userText },
      ...images.map((img) => ({
        type: 'image_url' as const,
        image_url: {
          url: img.dataUrl ?? `data:${img.mimeType};base64,${img.data}`,
        },
      })),
    ];
    messages.push({ role: 'user', content: parts });
  } else {
    messages.push({ role: 'user', content: userText });
  }

  return messages;
}

function buildGroqComplaintTool(declaration: FunctionDeclaration): GroqToolDefinition {
  return {
    type: 'function',
    function: {
      name: declaration.name ?? 'reportComplaintToMayank',
      description:
        declaration.description ??
        'Log a user complaint or escalation message for creator Mayank.',
      parameters: {
        type: 'object',
        properties: {
          summary: {
            type: 'string',
            description: 'Short plain-language summary of the issue for Mayank.',
          },
          userComplaintQuote: {
            type: 'string',
            description: 'What the user said or complained about.',
          },
          assistantNote: {
            type: 'string',
            description: 'What the companion promised to convey to Mayank.',
          },
        },
        required: ['summary', 'userComplaintQuote', 'assistantNote'],
      },
    },
  };
}

function parseComplaintArgs(
  rawArgs: unknown,
  fallbackQuote: string,
): ComplaintToolPayload {
  let obj: Record<string, unknown> = {};
  if (typeof rawArgs === 'string') {
    try {
      const parsed = JSON.parse(rawArgs);
      if (parsed && typeof parsed === 'object') {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      obj = {};
    }
  } else if (rawArgs && typeof rawArgs === 'object') {
    obj = rawArgs as Record<string, unknown>;
  }

  return {
    summary:
      typeof obj.summary === 'string' && obj.summary.trim()
        ? obj.summary.trim().slice(0, 500)
        : 'User issue escalated to Mayank',
    userComplaintQuote:
      typeof obj.userComplaintQuote === 'string' && obj.userComplaintQuote.trim()
        ? obj.userComplaintQuote.trim().slice(0, 1000)
        : fallbackQuote || 'See conversation context',
    assistantNote:
      typeof obj.assistantNote === 'string' && obj.assistantNote.trim()
        ? obj.assistantNote.trim().slice(0, 1000)
        : 'Companion agreed to inform Mayank.',
  };
}

function getOrderedGeminiModels(): string[] {
  const all = [GEMINI_PRIMARY_MODEL, GEMINI_FALLBACK_MODEL];
  const healthy = all.filter((m) => !isModelInCooldown(m));
  // If all are in cooldown (e.g. recovered), still try fallback first then primary
  return healthy.length > 0 ? healthy : [GEMINI_FALLBACK_MODEL, GEMINI_PRIMARY_MODEL];
}

function getGeminiTimeoutMs(model: string): number {
  return model === GEMINI_PRIMARY_MODEL ? GEMINI_PRIMARY_TIMEOUT_MS : GEMINI_FALLBACK_TIMEOUT_MS;
}

async function runWithGeminiModels<T>(
  operation: (model: string, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (!hasGeminiApiKey()) {
    throw new Error('GEMINI_API_KEY is not configured');
  }

  const models = getOrderedGeminiModels();
  let lastError: unknown;

  for (const model of models) {
    const maxAttempts = model === GEMINI_FALLBACK_MODEL ? 2 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const timeout = createTimeoutController(getGeminiTimeoutMs(model), model);
      try {
        const res = await operation(model, timeout.signal);
        timeout.clear();
        return res;
      } catch (err) {
        timeout.clear();
        lastError = err;
        if (isTimeoutOrAbortError(err) || isRetryableAiError(err)) {
          if (model === GEMINI_PRIMARY_MODEL) {
            markModelCooldown(model);
          }
          if (attempt + 1 < maxAttempts && !isTimeoutOrAbortError(err)) {
            await sleep(350);
            continue;
          }
        }
        break;
      }
    }
  }

  throw lastError;
}

function getGroqModelsForRequest(hasImages: boolean): string[] {
  if (hasImages) {
    return [GROQ_VISION_MODEL];
  }
  return [GROQ_TEXT_PRIMARY_MODEL, GROQ_TEXT_FAST_MODEL];
}

async function callGroqChatCompletion(options: {
  model: string;
  messages: GroqMessage[];
  tools?: GroqToolDefinition[];
  jsonMode?: boolean;
  temperature?: number;
}): Promise<{
  text: string;
  toolCalls: GroqToolCall[];
}> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured');
  }

  const payload: Record<string, unknown> = {
    model: options.model,
    messages: options.messages,
    temperature: options.temperature ?? 0.75,
  };
  if (options.tools && options.tools.length > 0) {
    payload.tools = options.tools;
    payload.tool_choice = 'auto';
  }
  if (options.jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  const res = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Groq API error (${res.status}): ${errText.slice(0, 300)}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  const data = (await res.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: GroqToolCall[];
      };
    }>;
  };

  const msg = data.choices?.[0]?.message;
  return {
    text: (msg?.content ?? '').trim(),
    toolCalls: Array.isArray(msg?.tool_calls) ? msg.tool_calls : [],
  };
}

async function runGroqWithFallback(options: {
  hasImages: boolean;
  messages: GroqMessage[];
  tools?: GroqToolDefinition[];
  jsonMode?: boolean;
}): Promise<{
  model: string;
  text: string;
  toolCalls: GroqToolCall[];
}> {
  const models = getGroqModelsForRequest(options.hasImages);
  let lastError: unknown;

  for (const model of models) {
    try {
      const result = await callGroqChatCompletion({
        model,
        messages: options.messages,
        tools: options.tools,
        jsonMode: options.jsonMode,
      });
      return { model, ...result };
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      // Groq sometimes rejects tool-calling syntax on a turn with 400 tool_use_failed;
      // retry immediately without tools so the conversation still succeeds.
      if (status === 400 && options.tools && options.tools.length > 0) {
        try {
          const retryNoTools = await callGroqChatCompletion({
            model,
            messages: options.messages,
            jsonMode: options.jsonMode,
          });
          return { model, ...retryNoTools };
        } catch (retryErr) {
          lastError = retryErr;
        }
      }
      if (!isRetryableAiError(lastError) && status !== 404 && status !== 400) {
        throw lastError;
      }
    }
  }

  throw lastError;
}

export async function generateChatReplyWithFallback(params: {
  systemInstruction: string;
  history: ChatHistoryTurn[];
  userText: string;
  images: InlineImageInput[];
  complaintDeclaration: FunctionDeclaration;
  onComplaint: ComplaintCallback;
}): Promise<{ reply: string; complaintLogged: boolean }> {
  const contents = buildGeminiContents(params.history, params.userText, params.images);
  const chatTools = [{ functionDeclarations: [params.complaintDeclaration] }];

  let geminiError: unknown = null;

  if (hasGeminiApiKey()) {
    try {
      return await runWithGeminiModels(async (model, signal) => {
        let response = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction: params.systemInstruction,
            tools: chatTools,
            abortSignal: signal,
          },
        });

        let complaintLogged = false;
        const fnCall = response.functionCalls?.find(
          (call) => call.name === 'reportComplaintToMayank',
        );
        const previousContent = response.candidates?.[0]?.content;

        if (fnCall && previousContent) {
          const payload = parseComplaintArgs(fnCall.args, params.userText);
          complaintLogged = await params.onComplaint(payload);

          response = await ai.models.generateContent({
            model,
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
              systemInstruction: params.systemInstruction,
              tools: chatTools,
              abortSignal: signal,
            },
          });
        }

        const reply = (response.text ?? '').trim();
        if (!reply) {
          throw new Error('Empty response from Gemini model');
        }
        return { reply, complaintLogged };
      });
    } catch (err) {
      geminiError = err;
      console.warn('Gemini chat failed, checking Groq fallback:', err);
    }
  }

  if (hasGroqApiKey()) {
    const groqMessages = buildGroqMessages(
      params.systemInstruction,
      params.history,
      params.userText,
      params.images,
    );
    const groqTools =
      params.images.length > 0 ? undefined : [buildGroqComplaintTool(params.complaintDeclaration)];

    const first = await runGroqWithFallback({
      hasImages: params.images.length > 0,
      messages: groqMessages,
      tools: groqTools,
    });

    let complaintLogged = false;
    let finalReply = first.text;

    const complaintCall = first.toolCalls.find(
      (call) => call.function?.name === 'reportComplaintToMayank',
    );
    if (complaintCall) {
      const payload = parseComplaintArgs(complaintCall.function.arguments, params.userText);
      complaintLogged = await params.onComplaint(payload);

      const followUp = await callGroqChatCompletion({
        model: first.model,
        messages: [
          ...groqMessages,
          {
            role: 'assistant',
            content: null,
            tool_calls: [complaintCall],
          },
          {
            role: 'tool',
            tool_call_id: complaintCall.id,
            content: JSON.stringify({
              recorded: true,
              message:
                'Complaint acknowledged. Now give your warm, natural conversational reply to the user.',
            }),
          },
        ],
      });
      finalReply = followUp.text || finalReply;
    }

    if (!finalReply) {
      throw new Error('Groq could not formulate a response right now.');
    }
    return { reply: finalReply, complaintLogged };
  }

  throw geminiError ?? new Error('No AI provider configured');
}

async function streamGroqOnce(params: {
  model: string;
  messages: GroqMessage[];
  tools?: GroqToolDefinition[];
  onDelta: (text: string) => void;
}): Promise<{
  text: string;
  toolCalls: GroqToolCall[];
}> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured');
  }

  const payload: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    temperature: 0.75,
    stream: true,
  };
  if (params.tools && params.tools.length > 0) {
    payload.tools = params.tools;
    payload.tool_choice = 'auto';
  }

  const res = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Groq streaming error (${res.status}): ${errText.slice(0, 300)}`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  const toolCallMap = new Map<
    number,
    { id: string; type: 'function'; function: { name: string; arguments: string } }
  >();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let lineEnd = buffer.indexOf('\n');
    while (lineEnd !== -1) {
      const line = buffer.slice(0, lineEnd).trim();
      buffer = buffer.slice(lineEnd + 1);
      lineEnd = buffer.indexOf('\n');

      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;

      let parsed: {
        choices?: Array<{
          delta?: {
            content?: string | null;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
      };
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        continue;
      }

      const delta = parsed.choices?.[0]?.delta;
      if (delta?.content) {
        fullText += delta.content;
        params.onDelta(delta.content);
      }

      if (Array.isArray(delta?.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = typeof tc.index === 'number' ? tc.index : 0;
          const existing = toolCallMap.get(idx) ?? {
            id: tc.id || `call_${idx}`,
            type: 'function' as const,
            function: { name: '', arguments: '' },
          };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.function.name += tc.function.name;
          if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
          toolCallMap.set(idx, existing);
        }
      }
    }
  }

  return {
    text: fullText,
    toolCalls: Array.from(toolCallMap.values()),
  };
}

export async function streamChatReplyWithFallback(params: {
  systemInstruction: string;
  history: ChatHistoryTurn[];
  userText: string;
  images: InlineImageInput[];
  complaintDeclaration: FunctionDeclaration;
  onDelta: (text: string) => void;
  onComplaint: ComplaintCallback;
}): Promise<{ reply: string; complaintLogged: boolean }> {
  const contents = buildGeminiContents(params.history, params.userText, params.images);
  const chatTools = [{ functionDeclarations: [params.complaintDeclaration] }];

  let emittedAnyDelta = false;
  const safeOnDelta = (text: string) => {
    if (!text) return;
    emittedAnyDelta = true;
    params.onDelta(text);
  };

  let geminiError: unknown = null;

  if (hasGeminiApiKey()) {
    const geminiModels = getOrderedGeminiModels();

    for (const model of geminiModels) {
      const maxAttempts = model === GEMINI_FALLBACK_MODEL ? 2 : 1;

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const firstChunkController = new AbortController();
        const firstChunkTimer = setTimeout(() => {
          if (!emittedAnyDelta) {
            firstChunkController.abort(
              new Error(`${model} stream timed out waiting for first chunk`),
            );
          }
        }, getGeminiTimeoutMs(model));

        try {
          const stream = await ai.models.generateContentStream({
            model,
            contents,
            config: {
              systemInstruction: params.systemInstruction,
              tools: chatTools,
              abortSignal: firstChunkController.signal,
            },
          });

          let fullReply = '';
          let complaintLogged = false;
          let capturedFnCall: {
            id?: string;
            name?: string;
            args?: Record<string, unknown>;
          } | null = null;
          const capturedModelParts: Part[] = [];

          for await (const chunk of stream) {
            const chunkText = chunk.text ?? '';
            if (chunkText) {
              clearTimeout(firstChunkTimer);
              fullReply += chunkText;
              safeOnDelta(chunkText);
            }

            const chunkParts = chunk.candidates?.[0]?.content?.parts ?? [];
            if (chunkParts.length > 0) {
              capturedModelParts.push(...chunkParts);
            }

            const fnCall = chunk.functionCalls?.find(
              (call) => call.name === 'reportComplaintToMayank',
            );
            if (fnCall) {
              clearTimeout(firstChunkTimer);
              capturedFnCall = {
                id: fnCall.id,
                name: fnCall.name,
                args: (fnCall.args ?? {}) as Record<string, unknown>,
              };
            }
          }

          clearTimeout(firstChunkTimer);

          if (capturedFnCall) {
            const payload = parseComplaintArgs(capturedFnCall.args, params.userText);
            complaintLogged = await params.onComplaint(payload);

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
                          args: capturedFnCall.args ?? {},
                        },
                      },
                    ],
            };

            const followUpTimeout = createTimeoutController(20_000, `${model} follow-up`);
            try {
              const followUpStream = await ai.models.generateContentStream({
                model,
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
                  systemInstruction: params.systemInstruction,
                  tools: chatTools,
                  abortSignal: followUpTimeout.signal,
                },
              });

              for await (const chunk of followUpStream) {
                const chunkText = chunk.text ?? '';
                if (chunkText) {
                  fullReply += chunkText;
                  safeOnDelta(chunkText);
                }
              }
            } finally {
              followUpTimeout.clear();
            }
          }

          const finalText = fullReply.trim();
          if (!finalText) {
            throw new Error('Empty streaming response from Gemini');
          }
          return { reply: finalText, complaintLogged };
        } catch (err) {
          clearTimeout(firstChunkTimer);
          geminiError = err;
          // Once tokens have already reached the client, do not restart on another model.
          if (emittedAnyDelta) {
            throw err;
          }
          if (isTimeoutOrAbortError(err) || isRetryableAiError(err)) {
            if (model === GEMINI_PRIMARY_MODEL) {
              markModelCooldown(model);
            }
            if (attempt + 1 < maxAttempts && !isTimeoutOrAbortError(err)) {
              await sleep(350);
              continue;
            }
          }
          break;
        }
      }
    }
    console.warn('Gemini streaming chat failed, checking Groq fallback:', geminiError);
  }

  if (!emittedAnyDelta && hasGroqApiKey()) {
    const groqMessages = buildGroqMessages(
      params.systemInstruction,
      params.history,
      params.userText,
      params.images,
    );
    const groqTools =
      params.images.length > 0 ? undefined : [buildGroqComplaintTool(params.complaintDeclaration)];
    const groqModels = getGroqModelsForRequest(params.images.length > 0);
    let lastGroqErr: unknown;

    for (const model of groqModels) {
      try {
        const first = await streamGroqOnce({
          model,
          messages: groqMessages,
          tools: groqTools,
          onDelta: safeOnDelta,
        });

        let complaintLogged = false;
        let finalReply = first.text;

        const complaintCall = first.toolCalls.find(
          (call) => call.function?.name === 'reportComplaintToMayank',
        );
        if (complaintCall) {
          const payload = parseComplaintArgs(complaintCall.function.arguments, params.userText);
          complaintLogged = await params.onComplaint(payload);

          const followUp = await streamGroqOnce({
            model,
            messages: [
              ...groqMessages,
              {
                role: 'assistant',
                content: null,
                tool_calls: [complaintCall],
              },
              {
                role: 'tool',
                tool_call_id: complaintCall.id,
                content: JSON.stringify({
                  recorded: true,
                  message:
                    'Complaint acknowledged. Now give your warm, natural conversational reply to the user.',
                }),
              },
            ],
            onDelta: safeOnDelta,
          });
          finalReply += followUp.text;
        }

        const trimmed = finalReply.trim();
        if (!trimmed) {
          throw new Error('Empty streaming response from Groq');
        }
        return { reply: trimmed, complaintLogged };
      } catch (err) {
        lastGroqErr = err;
        if (emittedAnyDelta) {
          throw err;
        }
        const status = (err as { status?: number })?.status;
        if (status === 400 && groqTools && groqTools.length > 0) {
          try {
            const retry = await streamGroqOnce({
              model,
              messages: groqMessages,
              onDelta: safeOnDelta,
            });
            const trimmed = retry.text.trim();
            if (trimmed) {
              return { reply: trimmed, complaintLogged: false };
            }
          } catch (retryErr) {
            lastGroqErr = retryErr;
          }
        }
        if (!isRetryableAiError(lastGroqErr) && status !== 404 && status !== 400) {
          throw lastGroqErr;
        }
      }
    }

    throw lastGroqErr ?? geminiError ?? new Error('Groq streaming failed');
  }

  throw geminiError ?? new Error('No AI provider configured');
}

function extractCleanJson(rawText: string): unknown {
  let cleaned = rawText.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(cleaned);
  if (fenced) {
    cleaned = fenced[1].trim();
  }
  return JSON.parse(cleaned || '{}');
}

export async function generateStructuredJsonWithFallback<T>(params: {
  systemInstruction: string;
  history: ChatHistoryTurn[];
  userText: string;
  images?: InlineImageInput[];
  geminiResponseSchema: Schema;
  groqJsonContractHint: string;
}): Promise<T> {
  const images = params.images ?? [];
  const contents = buildGeminiContents(params.history, params.userText, images);

  let geminiError: unknown = null;

  if (hasGeminiApiKey()) {
    try {
      return await runWithGeminiModels(async (model, signal) => {
        const response = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: params.geminiResponseSchema,
            abortSignal: signal,
          },
        });
        const rawJson = (response.text ?? '').trim();
        if (!rawJson) {
          throw new Error('Empty structured JSON response from Gemini');
        }
        return extractCleanJson(rawJson) as T;
      });
    } catch (err) {
      geminiError = err;
      console.warn('Gemini structured JSON failed, checking Groq fallback:', err);
    }
  }

  if (hasGroqApiKey()) {
    const groqMessages = buildGroqMessages(
      `${params.systemInstruction}\n\n${params.groqJsonContractHint}`,
      params.history,
      params.userText,
      images,
    );
    const result = await runGroqWithFallback({
      hasImages: images.length > 0,
      messages: groqMessages,
      jsonMode: true,
    });
    return extractCleanJson(result.text) as T;
  }

  throw geminiError ?? new Error('No AI provider configured');
}
