import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toast } from 'sonner';
import type { CompanionPersona } from '../lib/personas.ts';
import { AvatarImg } from './AvatarImg.tsx';

interface VoiceCallOverlayProps {
  companion: CompanionPersona;
  userToken: string | null;
  onAppendCallMessages: (
    companionId: CompanionPersona['id'],
    turns: Array<{ role: 'user' | 'assistant'; content: string }>,
  ) => void;
  onClose: () => void;
}

type CallStatus = 'connecting' | 'connected' | 'error';

function float32ToPcm16Base64(floatData: Float32Array): string {
  const pcm = new Int16Array(floatData.length);
  for (let i = 0; i < floatData.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, floatData[i]));
    pcm[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(len / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    const int16 = view.getInt16(i * 2, true);
    float32[i] = int16 / 32768;
  }
  return float32;
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function mergeTranscriptChunk(existing: string, incoming: string): string {
  const next = incoming;
  if (!existing) return next.trimStart();
  if (!next) return existing;
  const needsSpace =
    !/\s$/.test(existing) &&
    !/^[\s.,!?;:'"’)\]-]/.test(next);
  return needsSpace ? `${existing} ${next}` : `${existing}${next}`;
}

export function VoiceCallOverlay({
  companion,
  userToken,
  onAppendCallMessages,
  onClose,
}: VoiceCallOverlayProps) {
  const [status, setStatus] = useState<CallStatus>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [assistantSpeaking, setAssistantSpeaking] = useState(false);
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [liveCaption, setLiveCaption] = useState<{
    speaker: string;
    text: string;
  } | null>(null);

  const isMutedRef = useRef(false);
  const speakerOnRef = useRef(true);
  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  const pendingUserRef = useRef('');
  const pendingAssistantRef = useRef('');
  const cleanedUpRef = useRef(false);

  const flushPendingTurns = useCallback(
    (which: 'user' | 'assistant' | 'both') => {
      const turns: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      if (which === 'user' || which === 'both') {
        const u = pendingUserRef.current.trim();
        if (u) {
          turns.push({ role: 'user', content: u });
        }
        pendingUserRef.current = '';
      }
      if (which === 'assistant' || which === 'both') {
        const a = pendingAssistantRef.current.trim();
        if (a) {
          turns.push({ role: 'assistant', content: a });
        }
        pendingAssistantRef.current = '';
      }
      if (turns.length > 0) {
        onAppendCallMessages(companion.id, turns);
      }
    },
    [companion.id, onAppendCallMessages],
  );

  const stopScheduledAudio = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setAssistantSpeaking(false);
  }, []);

  const teardownCall = useCallback(() => {
    if (cleanedUpRef.current) return;
    cleanedUpRef.current = true;

    flushPendingTurns('both');
    stopScheduledAudio();

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore disconnect error
      }
      processorRef.current = null;
    }

    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }

    if (outputAudioCtxRef.current) {
      void outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }

    if (wsRef.current) {
      if (
        wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING
      ) {
        wsRef.current.close();
      }
      wsRef.current = null;
    }
  }, [flushPendingTurns, stopScheduledAudio]);

  const handleEndCall = useCallback(() => {
    teardownCall();
    onClose();
  }, [teardownCall, onClose]);

  useEffect(() => {
    if (status !== 'connected') return;
    const timer = window.setInterval(() => {
      setDurationSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  // Core audio + WebSocket Live API lifecycle
  useEffect(() => {
    let cancelled = false;

    async function startCall() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Microphone access is not supported in this browser.');
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        inputAudioCtxRef.current = inputCtx;
        outputAudioCtxRef.current = outputCtx;

        if (inputCtx.state === 'suspended') {
          await inputCtx.resume();
        }
        if (outputCtx.state === 'suspended') {
          await outputCtx.resume();
        }

        const gainNode = outputCtx.createGain();
        gainNode.gain.value = speakerOnRef.current ? 1 : 0;
        gainNode.connect(outputCtx.destination);
        gainNodeRef.current = gainNode;

        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        const zeroGain = inputCtx.createGain();
        zeroGain.gain.value = 0;
        source.connect(processor);
        processor.connect(zeroGain);
        zeroGain.connect(inputCtx.destination);

        const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const params = new URLSearchParams({ companionId: companion.id });
        if (userToken) {
          params.set('token', userToken);
        }
        const ws = new WebSocket(
          `${wsProtocol}//${window.location.host}/api/live-call?${params.toString()}`,
        );
        wsRef.current = ws;

        processor.onaudioprocess = (event) => {
          if (
            cancelled ||
            isMutedRef.current ||
            !wsRef.current ||
            wsRef.current.readyState !== WebSocket.OPEN
          ) {
            setUserSpeaking(false);
            return;
          }

          const channelData = event.inputBuffer.getChannelData(0);
          let sumSq = 0;
          for (let i = 0; i < channelData.length; i += 1) {
            sumSq += channelData[i] * channelData[i];
          }
          const rms = Math.sqrt(sumSq / channelData.length);
          setUserSpeaking(rms > 0.018);

          const base64Audio = float32ToPcm16Base64(channelData);
          wsRef.current.send(JSON.stringify({ type: 'audio', audio: base64Audio }));
        };

        ws.onmessage = (event) => {
          if (cancelled) return;
          let msg: {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
          };
          try {
            msg = JSON.parse(event.data as string) as typeof msg;
          } catch {
            return;
          }

          if (msg.type === 'ready') {
            setStatus('connected');
            return;
          }

          if (msg.type === 'audio' && msg.data && outputAudioCtxRef.current && gainNodeRef.current) {
            const ctx = outputAudioCtxRef.current;
            const samples = base64Pcm16ToFloat32(msg.data);
            if (samples.length === 0) return;

            const audioBuffer = ctx.createBuffer(1, samples.length, 24000);
            audioBuffer.copyToChannel(new Float32Array(samples), 0);

            const bufSource = ctx.createBufferSource();
            bufSource.buffer = audioBuffer;
            bufSource.connect(gainNodeRef.current);

            const startAt = Math.max(ctx.currentTime + 0.02, nextStartTimeRef.current);
            nextStartTimeRef.current = startAt + audioBuffer.duration;
            activeSourcesRef.current.add(bufSource);
            setAssistantSpeaking(true);

            bufSource.onended = () => {
              activeSourcesRef.current.delete(bufSource);
              if (activeSourcesRef.current.size === 0) {
                setAssistantSpeaking(false);
              }
            };

            bufSource.start(startAt);
            return;
          }

          if (msg.type === 'interrupted') {
            stopScheduledAudio();
            flushPendingTurns('assistant');
            return;
          }

          if (msg.type === 'inputTranscript' && msg.text) {
            if (pendingAssistantRef.current.trim()) {
              flushPendingTurns('assistant');
            }
            pendingUserRef.current = mergeTranscriptChunk(
              pendingUserRef.current,
              msg.text,
            );
            setLiveCaption({
              speaker: 'You',
              text: pendingUserRef.current.trim(),
            });
            return;
          }

          if (msg.type === 'outputTranscript' && msg.text) {
            if (pendingUserRef.current.trim()) {
              flushPendingTurns('user');
            }
            pendingAssistantRef.current = mergeTranscriptChunk(
              pendingAssistantRef.current,
              msg.text,
            );
            setLiveCaption({
              speaker: companion.name,
              text: pendingAssistantRef.current.trim(),
            });
            return;
          }

          if (msg.type === 'turnComplete') {
            flushPendingTurns('both');
            return;
          }

          if (msg.type === 'complaintLogged') {
            toast.info(`${companion.name} noted this for Mayank.`);
            return;
          }

          if (msg.type === 'error') {
            setStatus('error');
            setErrorMessage(msg.message || 'Live call disconnected.');
          }
        };

        ws.onerror = () => {
          if (!cancelled) {
            setStatus('error');
            setErrorMessage('Could not maintain live call connection.');
          }
        };

        ws.onclose = () => {
          if (!cancelled && !cleanedUpRef.current) {
            flushPendingTurns('both');
          }
        };
      } catch (err: unknown) {
        if (!cancelled) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Microphone permission is required for live calls.';
          setStatus('error');
          setErrorMessage(msg);
        }
      }
    }

    void startCall();

    return () => {
      cancelled = true;
      teardownCall();
    };
  }, [
    companion.id,
    companion.name,
    userToken,
    flushPendingTurns,
    stopScheduledAudio,
    teardownCall,
  ]);

  const toggleMute = () => {
    const next = !isMuted;
    isMutedRef.current = next;
    setIsMuted(next);
    if (next) {
      setUserSpeaking(false);
    }
  };

  const toggleSpeaker = () => {
    const next = !speakerOn;
    speakerOnRef.current = next;
    setSpeakerOn(next);
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = next ? 1 : 0;
    }
  };

  const statusText =
    status === 'error'
      ? errorMessage || 'Call ended'
      : status === 'connecting'
        ? 'Connecting...'
        : isMuted
          ? `${formatDuration(durationSec)} · Mic muted`
          : assistantSpeaking
            ? `${formatDuration(durationSec)} · Speaking`
            : userSpeaking
              ? `${formatDuration(durationSec)} · Hearing you`
              : `${formatDuration(durationSec)} · Listening`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Voice call with ${companion.name}`}
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden select-none"
      style={{
        backgroundColor: 'var(--saathi-bg)',
        color: 'var(--saathi-text)',
      }}
    >
      {/* Ambient blurred companion atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 35%, color-mix(in oklch, ${companion.accentHex} 22%, transparent) 0%, transparent 62%), radial-gradient(circle at 50% 90%, color-mix(in oklch, var(--saathi-primary) 14%, transparent) 0%, transparent 55%)`,
        }}
      />

      {/* Top Call Header */}
      <header className="relative z-10 pt-6 pb-3 px-6 flex flex-col items-center text-center gap-1">
        <span
          className="text-xs font-medium tracking-wide"
          style={{ color: 'var(--saathi-text-muted)' }}
        >
          Saathi Voice Call
        </span>
        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
          {companion.name}
        </h2>
        <p
          className="text-sm font-mono-tabular"
          style={{
            color:
              status === 'error'
                ? '#fb7185'
                : assistantSpeaking
                  ? 'var(--saathi-primary)'
                  : 'var(--saathi-text-muted)',
          }}
        >
          {statusText}
        </p>
      </header>

      {/* Centerpiece Avatar & Speech Aura */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 gap-5 min-h-0">
        <div className="relative flex items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute rounded-full transition-transform duration-200"
            style={{
              width: '196px',
              height: '196px',
              transform: assistantSpeaking
                ? 'scale(1.12)'
                : userSpeaking
                  ? 'scale(1.05)'
                  : 'scale(0.95)',
              opacity: assistantSpeaking ? 0.5 : userSpeaking ? 0.3 : 0.14,
              background: `radial-gradient(circle, ${companion.accentHex} 0%, transparent 70%)`,
            }}
          />
          <div
            aria-hidden="true"
            className="absolute rounded-full transition-transform duration-150"
            style={{
              width: '160px',
              height: '160px',
              border: `1.5px solid ${assistantSpeaking ? companion.accentHex : 'var(--saathi-border)'}`,
              transform: assistantSpeaking ? 'scale(1.06)' : 'scale(1)',
              opacity: assistantSpeaking ? 0.85 : 0.4,
            }}
          />

          <AvatarImg
            src={companion.avatarUrl}
            name={companion.name}
            sizeClass="w-32 h-32 sm:w-36 sm:h-36"
            accentHex={companion.accentHex}
          />
        </div>

        <p
          className="text-xs sm:text-sm text-center max-w-xs"
          style={{ color: 'var(--saathi-text-muted)' }}
        >
          {companion.roleLabel} · {companion.tagline}
        </p>

        {/* Live Caption Strip */}
        <div className="w-full max-w-md min-h-[56px] flex items-center justify-center">
          {liveCaption ? (
            <div
              className="w-full px-4 py-2.5 rounded-2xl text-center text-xs sm:text-sm leading-relaxed"
              style={{
                backgroundColor:
                  'color-mix(in oklch, var(--saathi-surface) 82%, transparent)',
                border: '1px solid var(--saathi-border)',
              }}
            >
              <span
                className="font-semibold mr-1.5"
                style={{ color: 'var(--saathi-primary)' }}
              >
                {liveCaption.speaker}:
              </span>
              <span className="line-clamp-2">{liveCaption.text}</span>
            </div>
          ) : (
            <p
              className="text-xs text-center"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              {status === 'connected'
                ? 'Speak naturally — you can interrupt anytime. Turns save to chat.'
                : status === 'connecting'
                  ? `Connecting to ${companion.name}...`
                  : null}
            </p>
          )}
        </div>
      </div>

      {/* WhatsApp-style Bottom Call Dock */}
      <footer className="relative z-10 px-4 pb-8 pt-4 flex items-center justify-center">
        <div
          className="px-5 py-4 rounded-3xl flex items-center gap-4 sm:gap-6"
          style={{
            backgroundColor:
              'color-mix(in oklch, var(--saathi-surface) 88%, black)',
            border: '1px solid var(--saathi-border)',
          }}
        >
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={isMuted}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              className="w-13 h-13 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-colors cursor-pointer"
              style={{
                backgroundColor: isMuted
                  ? 'var(--saathi-primary)'
                  : 'var(--saathi-surface-elevated)',
                color: isMuted
                  ? 'var(--saathi-primary-text)'
                  : 'var(--saathi-text)',
                border: '1px solid var(--saathi-border)',
              }}
            >
              {isMuted ? (
                <MicOff className="w-5 h-5" />
              ) : (
                <Mic className="w-5 h-5" />
              )}
            </button>
            <span
              className="text-[11px] font-medium whitespace-nowrap"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              {isMuted ? 'Unmute' : 'Mute'}
            </span>
          </div>

          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={toggleSpeaker}
              aria-pressed={!speakerOn}
              aria-label={speakerOn ? 'Mute speaker audio' : 'Enable speaker audio'}
              className="w-13 h-13 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-colors cursor-pointer"
              style={{
                backgroundColor: !speakerOn
                  ? 'var(--saathi-primary)'
                  : 'var(--saathi-surface-elevated)',
                color: !speakerOn
                  ? 'var(--saathi-primary-text)'
                  : 'var(--saathi-text)',
                border: '1px solid var(--saathi-border)',
              }}
            >
              {speakerOn ? (
                <Volume2 className="w-5 h-5" />
              ) : (
                <VolumeX className="w-5 h-5" />
              )}
            </button>
            <span
              className="text-[11px] font-medium whitespace-nowrap"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              {speakerOn ? 'Speaker' : 'Muted'}
            </span>
          </div>

          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={handleEndCall}
              aria-label="End call"
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer shadow-lg shadow-rose-950/50"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
            <span
              className="text-[11px] font-medium whitespace-nowrap"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              End
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
