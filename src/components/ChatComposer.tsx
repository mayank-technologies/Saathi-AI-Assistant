import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Flame,
  Gamepad2,
  HelpCircle,
  ImagePlus,
  Mic,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  ActiveGameState,
  ChatAudioAttachment,
  ChatImageAttachment,
  SaathiGameType,
} from '../types/chat.ts';
import { resizeImageFileToJpeg } from '../utils/imageResize.ts';

interface ChatComposerProps {
  companionName: string;
  isPowerOn: boolean;
  sending: boolean;
  hasLastAssistantMessage: boolean;
  activeGame: ActiveGameState | null;
  onSend: (text: string, images: ChatImageAttachment[]) => Promise<void>;
  onSendVoiceNote: (audio: ChatAudioAttachment) => Promise<void>;
  onStartGame: (gameType: SaathiGameType) => void;
  onEndGame: () => void;
  onSpeakLatest: () => void;
}

const MAX_IMAGES = 5;
const MAX_VOICE_SECONDS = 60;

const GAME_LABELS: Record<SaathiGameType, string> = {
  truth_or_dare: 'Truth or Dare',
  trivia: 'Trivia Quiz',
  rapid_fire: 'Rapid Fire',
};

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function ChatComposer({
  companionName,
  isPowerOn,
  sending,
  hasLastAssistantMessage,
  activeGame,
  onSend,
  onSendVoiceNote,
  onStartGame,
  onEndGame,
  onSpeakLatest,
}: ChatComposerProps) {
  const [text, setText] = useState('');
  const [images, setImages] = useState<ChatImageAttachment[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);

  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [levelBars, setLevelBars] = useState<number[]>([25, 35, 28, 45, 32, 40, 26, 36]);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const meterRef = useRef<number | null>(null);
  const startMsRef = useRef<number>(0);
  const shouldSendOnStopRef = useRef<boolean>(false);
  const durationRef = useRef<number>(0);
  const pointerTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [text]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const cleanupRecorderResources = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (meterRef.current !== null) {
      window.clearInterval(meterRef.current);
      meterRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    recorderRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      shouldSendOnStopRef.current = false;
      cleanupRecorderResources();
    };
  }, [cleanupRecorderResources]);

  const finishRecording = useCallback((sendAfterStop: boolean) => {
    shouldSendOnStopRef.current = sendAfterStop;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      cleanupRecorderResources();
      setRecording(false);
      setRecordingSec(0);
    }
  }, [cleanupRecorderResources]);

  const startRecording = useCallback(async () => {
    if (!isPowerOn || sending || recording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Voice notes are not supported in this browser.');
      return;
    }

    setMenuOpen(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMime = pickSupportedAudioMime();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      startMsRef.current = Date.now();
      durationRef.current = 1;
      shouldSendOnStopRef.current = true;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const shouldSend = shouldSendOnStopRef.current;
        const mimeType = (recorder.mimeType || preferredMime || 'audio/webm').split(';')[0];
        const recordedDuration = Math.max(
          1,
          Math.round((Date.now() - startMsRef.current) / 1000),
        );
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];

        cleanupRecorderResources();
        setRecording(false);
        setRecordingSec(0);

        if (!shouldSend || blob.size < 400) {
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (dataUrl) {
            void onSendVoiceNote({
              mimeType,
              dataUrl,
              durationSec: recordedDuration,
            });
          }
        };
        reader.readAsDataURL(blob);
      };

      // Real-time microphone level meter
      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 32;
        source.connect(analyser);
        const dataArr = new Uint8Array(analyser.frequencyBinCount);
        meterRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(dataArr);
          const bars: number[] = [];
          for (let i = 0; i < 8; i += 1) {
            const val = dataArr[i] ?? 20;
            bars.push(Math.max(18, Math.min(100, Math.round((val / 255) * 100))));
          }
          setLevelBars(bars);
        }, 90);
      } catch {
        // Fallback meter unaffected
      }

      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      setRecordingSec(0);

      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startMsRef.current) / 1000);
        durationRef.current = Math.max(1, elapsed);
        setRecordingSec(elapsed);
        if (elapsed >= MAX_VOICE_SECONDS) {
          finishRecording(true);
        }
      }, 250);
    } catch {
      cleanupRecorderResources();
      toast.error('Microphone permission is required for voice notes.');
    }
  }, [
    isPowerOn,
    sending,
    recording,
    cleanupRecorderResources,
    finishRecording,
    onSendVoiceNote,
  ]);

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setMenuOpen(false);
    const remaining = MAX_IMAGES - images.length;
    if (remaining <= 0) {
      toast.error('Maximum 5 images allowed per message.');
      return;
    }

    const filesToProcess = Array.from(fileList).slice(0, remaining);
    if (fileList.length > remaining) {
      toast.info(`Added ${remaining} image(s); max ${MAX_IMAGES} per message.`);
    }

    try {
      const resized = await Promise.all(
        filesToProcess.map((f) => resizeImageFileToJpeg(f)),
      );
      setImages((prev) => [...prev, ...resized].slice(0, MAX_IMAGES));
    } catch {
      toast.error('Could not process one or more selected images.');
    }
  }

  async function submitMessage() {
    if (!isPowerOn || sending) return;
    const trimmed = text.trim();
    if (!trimmed && images.length === 0) return;

    const currentText = trimmed;
    const currentImages = [...images];
    setText('');
    setImages([]);

    try {
      await onSend(currentText, currentImages);
    } catch {
      setText(currentText);
      setImages(currentImages);
    }
  }

  const hasDraft = Boolean(text.trim() || images.length > 0);

  return (
    <div
      className="shrink-0 border-t px-3 sm:px-6 py-2.5 relative"
      style={{
        backgroundColor: 'var(--saathi-surface)',
        borderColor: 'var(--saathi-border)',
      }}
    >
      <div className="max-w-3xl mx-auto space-y-2">
        {activeGame ? (
          <div
            className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
            style={{
              backgroundColor: 'var(--saathi-surface-elevated)',
              border: '1px solid var(--saathi-border)',
              borderRadius: 'var(--saathi-radius)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Gamepad2
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: 'var(--saathi-primary)' }}
              />
              <span className="font-semibold truncate">
                {GAME_LABELS[activeGame.gameType]}
              </span>
              <span
                className="font-mono-tabular whitespace-nowrap"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                · Round {activeGame.roundNumber}
                {activeGame.gameType === 'trivia' && activeGame.totalQuestions > 0
                  ? ` · Score ${activeGame.score}/${activeGame.totalQuestions}`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={onEndGame}
              className="px-2 py-1 rounded-md text-xs font-medium flex items-center gap-1 cursor-pointer hover:opacity-85 whitespace-nowrap shrink-0"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
              <span>End Game</span>
            </button>
          </div>
        ) : null}

        {images.length > 0 ? (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {images.map((img, index) => (
              <div key={`draft-img-${index}`} className="relative shrink-0">
                <img
                  src={img.dataUrl}
                  alt={`Selected attachment ${index + 1}`}
                  className="w-14 h-14 object-cover rounded-lg"
                  style={{ border: '1px solid var(--saathi-border)' }}
                />
                <button
                  type="button"
                  onClick={() =>
                    setImages((prev) => prev.filter((_, i) => i !== index))
                  }
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/80 text-white flex items-center justify-center cursor-pointer"
                  aria-label="Remove image"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {recording ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => finishRecording(false)}
              aria-label="Cancel voice recording"
              title="Discard recording"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0 text-rose-400 cursor-pointer"
              style={{
                backgroundColor: 'var(--saathi-surface-elevated)',
                border: '1px solid var(--saathi-border)',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              <Trash2 className="w-4 h-4" />
            </button>

            <div
              className="flex-1 min-w-0 min-h-[44px] px-3.5 flex items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--saathi-bg)',
                border: '1px solid var(--saathi-primary)',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0"
                  aria-hidden="true"
                />
                <span className="text-xs font-medium truncate">
                  Recording...
                </span>
              </div>

              <div className="flex items-center gap-1 h-5 shrink-0" aria-hidden="true">
                {levelBars.map((heightPct, idx) => (
                  <span
                    key={`bar-${idx}`}
                    className="w-1 rounded-full transition-all duration-100"
                    style={{
                      height: `${heightPct}%`,
                      backgroundColor: 'var(--saathi-primary)',
                    }}
                  />
                ))}
              </div>

              <span className="text-xs font-mono-tabular font-semibold shrink-0">
                {formatTimer(recordingSec)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => finishRecording(true)}
              aria-label="Send voice note"
              className="min-h-[44px] min-w-[44px] px-3.5 flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer"
              style={{
                backgroundColor: 'var(--saathi-primary)',
                color: 'var(--saathi-primary-text)',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <div ref={menuContainerRef} className="relative shrink-0">
              <button
                type="button"
                disabled={!isPowerOn}
                onClick={() => setMenuOpen((prev) => !prev)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: menuOpen
                    ? 'var(--saathi-primary)'
                    : 'var(--saathi-surface-elevated)',
                  color: menuOpen
                    ? 'var(--saathi-primary-text)'
                    : 'var(--saathi-text)',
                  border: '1px solid var(--saathi-border)',
                  borderRadius: 'var(--saathi-radius)',
                }}
                aria-label="Attachments and games menu"
                title="Attach photos or play a game"
              >
                <Plus className="w-5 h-5" />
              </button>

              {menuOpen ? (
                <div
                  className="absolute bottom-14 left-0 z-30 w-52 p-1.5 shadow-xl space-y-1"
                  style={{
                    backgroundColor: 'var(--saathi-surface-elevated)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => uploadInputRef.current?.click()}
                    className="w-full min-h-[40px] px-3 flex items-center gap-2.5 text-xs font-medium rounded-lg hover:opacity-85 cursor-pointer text-left"
                    style={{ color: 'var(--saathi-text)' }}
                  >
                    <ImagePlus className="w-4 h-4 shrink-0" />
                    <span>Upload Photos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="w-full min-h-[40px] px-3 flex items-center gap-2.5 text-xs font-medium rounded-lg hover:opacity-85 cursor-pointer text-left"
                    style={{ color: 'var(--saathi-text)' }}
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>Take Photo</span>
                  </button>

                  <div
                    className="h-px mx-2 my-1"
                    style={{ backgroundColor: 'var(--saathi-border)' }}
                  />
                  <p
                    className="px-3 pt-1 pb-0.5 text-[11px] font-semibold"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    Play Games
                  </p>

                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setMenuOpen(false);
                      onStartGame('truth_or_dare');
                    }}
                    className="w-full min-h-[40px] px-3 flex items-center gap-2.5 text-xs font-medium rounded-lg hover:opacity-85 cursor-pointer text-left disabled:opacity-40"
                    style={{ color: 'var(--saathi-text)' }}
                  >
                    <Flame className="w-4 h-4 shrink-0" style={{ color: 'var(--saathi-primary)' }} />
                    <span>Truth or Dare</span>
                  </button>

                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setMenuOpen(false);
                      onStartGame('trivia');
                    }}
                    className="w-full min-h-[40px] px-3 flex items-center gap-2.5 text-xs font-medium rounded-lg hover:opacity-85 cursor-pointer text-left disabled:opacity-40"
                    style={{ color: 'var(--saathi-text)' }}
                  >
                    <HelpCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--saathi-primary)' }} />
                    <span>Trivia Quiz</span>
                  </button>

                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setMenuOpen(false);
                      onStartGame('rapid_fire');
                    }}
                    className="w-full min-h-[40px] px-3 flex items-center gap-2.5 text-xs font-medium rounded-lg hover:opacity-85 cursor-pointer text-left disabled:opacity-40"
                    style={{ color: 'var(--saathi-text)' }}
                  >
                    <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--saathi-primary)' }} />
                    <span>Rapid Fire</span>
                  </button>
                </div>
              ) : null}

              <input
                ref={uploadInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            <div
              className="flex-1 min-w-0 flex items-end px-3 py-1.5"
              style={{
                backgroundColor: 'var(--saathi-bg)',
                border: '1px solid var(--saathi-border)',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={text}
                disabled={!isPowerOn}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void submitMessage();
                  }
                }}
                placeholder={
                  isPowerOn
                    ? `Message ${companionName}...`
                    : `${companionName} is paused — turn ON to chat`
                }
                className="w-full bg-transparent text-[15px] leading-6 resize-none outline-none py-1.5 max-h-32 placeholder:opacity-55"
                style={{ color: 'var(--saathi-text)' }}
              />
            </div>

            <button
              type="button"
              disabled={!hasLastAssistantMessage}
              onClick={onSpeakLatest}
              title="Speak latest reply"
              aria-label="Speak latest reply"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-35"
              style={{
                backgroundColor: 'var(--saathi-surface-elevated)',
                color: 'var(--saathi-text)',
                border: '1px solid var(--saathi-border)',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              <Volume2 className="w-4 h-4" />
            </button>

            {hasDraft ? (
              <button
                type="button"
                disabled={!isPowerOn || sending}
                onClick={() => void submitMessage()}
                aria-label="Send message"
                className="min-h-[44px] min-w-[44px] px-3.5 flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--saathi-primary)',
                  color: 'var(--saathi-primary-text)',
                  borderRadius: 'var(--saathi-radius)',
                }}
              >
                <Send className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!isPowerOn || sending}
                onPointerDown={() => {
                  pointerTriggeredRef.current = true;
                  void startRecording();
                }}
                onPointerUp={() => {
                  if (recording && Date.now() - startMsRef.current >= 650) {
                    finishRecording(true);
                  }
                }}
                onPointerCancel={() => {
                  if (recording) finishRecording(false);
                }}
                onClick={() => {
                  if (pointerTriggeredRef.current) {
                    pointerTriggeredRef.current = false;
                    return;
                  }
                  if (!recording) {
                    void startRecording();
                  }
                }}
                title="Hold to record voice note (or tap to start)"
                aria-label="Record voice note"
                className="min-h-[44px] min-w-[44px] px-3.5 flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--saathi-primary)',
                  color: 'var(--saathi-primary-text)',
                  borderRadius: 'var(--saathi-radius)',
                }}
              >
                <Mic className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
