import { getCompanionById, type CompanionId } from '../lib/personas.ts';
import { readJsonSafe } from './http.ts';

export type TtsPlaybackState = 'idle' | 'loading' | 'playing';

let activeAudio: HTMLAudioElement | null = null;
let activeMessageId: string | null = null;
const audioCache = new Map<string, string>();
let stateListener: ((messageId: string | null, state: TtsPlaybackState) => void) | null = null;

export function setTtsStateListener(
  listener: ((messageId: string | null, state: TtsPlaybackState) => void) | null,
) {
  stateListener = listener;
}

function notify(messageId: string | null, state: TtsPlaybackState) {
  activeMessageId = state === 'idle' ? null : messageId;
  stateListener?.(activeMessageId, state);
}

export function stopVoice() {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  notify(null, 'idle');
}

function speakWithWebSpeech(
  text: string,
  companionId: CompanionId,
  messageId: string,
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    notify(null, 'idle');
    return false;
  }
  const companion = getCompanionById(companionId);
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.pitch = companion.webSpeechConfig.pitch;
  utterance.rate = companion.webSpeechConfig.rate;
  utterance.lang = 'en-IN';

  const voices = window.speechSynthesis.getVoices();
  if (voices.length > 0) {
    const preferredGender = companion.webSpeechConfig.preferredGender;
    const indianVoices = voices.filter((v) =>
      v.lang.toLowerCase().includes('in'),
    );
    const pool = indianVoices.length > 0 ? indianVoices : voices;
    const isFemaleVoice = (lower: string) =>
      lower.includes('female') ||
      lower.includes('neerja') ||
      lower.includes('swara') ||
      lower.includes('heera') ||
      lower.includes('kalpana') ||
      lower.includes('lekha') ||
      lower.includes('veena') ||
      lower.includes('aditi') ||
      lower.includes('raveena') ||
      lower.includes('priya') ||
      lower.includes('samantha') ||
      lower.includes('karen') ||
      lower.includes('aria') ||
      lower.includes('jenny');
    const isMaleVoice = (lower: string) =>
      lower.includes('male') ||
      lower.includes('prabhat') ||
      lower.includes('madhur') ||
      lower.includes('ravi') ||
      lower.includes('rishi') ||
      lower.includes('hemant') ||
      lower.includes('daniel') ||
      lower.includes('guy') ||
      lower.includes('alex');

    const genderMatched = pool.find((v) => {
      const lower = v.name.toLowerCase();
      return preferredGender === 'female' ? isFemaleVoice(lower) : isMaleVoice(lower);
    });
    const nonOpposite = pool.find((v) => {
      const lower = v.name.toLowerCase();
      return preferredGender === 'female' ? !isMaleVoice(lower) : !isFemaleVoice(lower);
    });
    utterance.voice = genderMatched ?? nonOpposite ?? pool[0];
  }

  utterance.onstart = () => notify(messageId, 'playing');
  utterance.onend = () => notify(null, 'idle');
  utterance.onerror = () => notify(null, 'idle');

  window.speechSynthesis.speak(utterance);
  notify(messageId, 'playing');
  return true;
}

export async function playCompanionVoice(params: {
  messageId: string;
  text: string;
  companionId: CompanionId;
  userToken?: string | null;
}): Promise<void> {
  const { messageId, text, companionId, userToken } = params;

  if (activeMessageId === messageId) {
    stopVoice();
    return;
  }

  stopVoice();
  notify(messageId, 'loading');

  try {
    let audioSrc = audioCache.get(`${companionId}:${messageId}`);

    if (!audioSrc) {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SaathiClient',
      };
      if (userToken) {
        headers.Authorization = `Bearer ${userToken}`;
      }

      const response = await fetch('/api/tts', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ text, companionId }),
      });

      if (!response.ok) {
        throw new Error('Cloud TTS unavailable');
      }

      const data = await readJsonSafe<{
        audioBase64?: string;
        mimeType?: string;
      }>(response, 'Cloud voice synthesis unavailable');
      if (!data.audioBase64) {
        throw new Error('Empty audio payload');
      }

      const byteChars = atob(data.audioBase64);
      const bytes = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i += 1) {
        bytes[i] = byteChars.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
      audioSrc = URL.createObjectURL(blob);
      audioCache.set(`${companionId}:${messageId}`, audioSrc);
    }

    const audio = new Audio(audioSrc);
    activeAudio = audio;
    audio.onended = () => {
      activeAudio = null;
      notify(null, 'idle');
    };
    audio.onerror = () => {
      activeAudio = null;
      speakWithWebSpeech(text, companionId, messageId);
    };
    await audio.play();
    notify(messageId, 'playing');
  } catch {
    speakWithWebSpeech(text, companionId, messageId);
  }
}
