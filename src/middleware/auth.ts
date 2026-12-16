import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ensureDatabaseSchema, isDatabaseConfigured } from '../db/index.ts';
import { getAppUserByLocalId } from '../db/queries.ts';
import {
  COMPANION_MAP,
  DEFAULT_FLIRT_LEVELS,
  type CompanionId,
  type FlirtLevel,
  type FlirtLevelsMap,
  type SupportedLanguage,
  type UserGender,
} from '../lib/personas.ts';
import { THEME_MAP, type ThemeId } from '../lib/themes.ts';

export interface ActiveSessionUser {
  id: number;
  localUserId: string;
  name: string;
  gender: string;
  language: string;
  theme: string;
  romanticMode: boolean;
  flirtLevels: FlirtLevelsMap;
  autoVoice: boolean;
  lastActive: Date | string;
  createdAt: Date | string;
}

export interface SessionRequest extends Request {
  appUser?: ActiveSessionUser;
}

export const USER_COOKIE_NAME = 'saathi_session';

const VALID_GENDERS = new Set<string>(['male', 'female', 'other']);
const VALID_LANGUAGES = new Set<string>(['hinglish', 'hindi', 'english', 'punjabi']);
const VALID_THEMES = new Set<string>(Object.keys(THEME_MAP));
const VALID_FLIRT_LEVELS = new Set<string>(['off', 'subtle', 'playful', 'warm']);

const envSigningSecret =
  process.env.SESSION_SECRET?.trim() ||
  process.env.ADMIN_SECRET_KEY?.trim() ||
  '';

const SESSION_SIGNING_KEY = envSigningSecret
  ? crypto.createHash('sha256').update(envSigningSecret).digest()
  : crypto.randomBytes(32);

export function sanitizeProfileContext(
  raw: unknown,
  fallbackLocalUserId = 'local_dost',
): ActiveSessionUser {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 60)
      : 'Dost';
  const localUserId =
    typeof obj.localUserId === 'string' && obj.localUserId.trim()
      ? obj.localUserId.trim().slice(0, 64)
      : fallbackLocalUserId;
  const gender: UserGender =
    typeof obj.gender === 'string' && VALID_GENDERS.has(obj.gender)
      ? (obj.gender as UserGender)
      : 'male';
  const language: SupportedLanguage =
    typeof obj.language === 'string' && VALID_LANGUAGES.has(obj.language)
      ? (obj.language as SupportedLanguage)
      : 'hinglish';
  const theme: ThemeId =
    typeof obj.theme === 'string' && VALID_THEMES.has(obj.theme)
      ? (obj.theme as ThemeId)
      : 'cyberpunk-neon';
  const romanticMode = Boolean(obj.romanticMode);
  const autoVoice = Boolean(obj.autoVoice);

  const flirtLevels: FlirtLevelsMap = { ...DEFAULT_FLIRT_LEVELS };
  if (obj.flirtLevels && typeof obj.flirtLevels === 'object') {
    const fl = obj.flirtLevels as Record<string, unknown>;
    for (const key of Object.keys(COMPANION_MAP) as CompanionId[]) {
      const val = fl[key];
      if (typeof val === 'string' && VALID_FLIRT_LEVELS.has(val)) {
        flirtLevels[key] = val as FlirtLevel;
      }
    }
  }

  const now = new Date().toISOString();
  return {
    id: 0,
    localUserId,
    name,
    gender,
    language,
    theme,
    romanticMode,
    flirtLevels,
    autoVoice,
    lastActive: now,
    createdAt: now,
  };
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(passcode, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function verifyEnvAdminSecret(passcode: string): boolean {
  const envSecret = process.env.ADMIN_SECRET_KEY;
  if (!envSecret) return false;
  const a = Buffer.from(passcode, 'utf8');
  const b = Buffer.from(envSecret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signPayload(payloadObj: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    return JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function issueUserToken(localUserId: string): string {
  return signPayload({
    localUserId,
    role: 'user',
    exp: Date.now() + 1000 * 60 * 60 * 24 * 30, // 30 days
  });
}

export function verifyUserToken(token: string): string | null {
  const parsed = verifySignedPayload(token);
  if (!parsed || parsed.role !== 'user') return null;
  if (typeof parsed.localUserId !== 'string' || !parsed.localUserId) return null;
  if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
  return parsed.localUserId;
}

export function issueAdminToken(): string {
  return signPayload({
    role: 'admin',
    exp: Date.now() + 1000 * 60 * 60 * 4, // 4 hours
  });
}

export function verifyAdminToken(token: string): boolean {
  const parsed = verifySignedPayload(token);
  if (!parsed || parsed.role !== 'admin') return false;
  if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return false;
  return true;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

export function extractUserTokenFromHeaders(
  headers: {
    authorization?: string;
    cookie?: string;
  },
  queryToken?: string,
): string {
  const authHeader = headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  if (queryToken && queryToken.trim()) {
    return queryToken.trim();
  }
  const cookies = parseCookies(headers.cookie);
  return cookies[USER_COOKIE_NAME] ?? '';
}

export function setUserSessionCookie(
  req: Request,
  res: Response,
  token: string,
) {
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  const maxAge = 60 * 60 * 24 * 30;
  const parts = [
    `${USER_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearUserSessionCookie(req: Request, res: Response) {
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${USER_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export const verifyCsrfForMutations = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  const customHeader = req.headers['x-requested-with'];
  if (customHeader === 'SaathiClient') {
    return next();
  }
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        return next();
      }
    } catch {
      // fall through
    }
  }
  return res.status(403).json({ error: 'Invalid request origin' });
};

export const requireUserSession = async (
  req: SessionRequest,
  res: Response,
  next: NextFunction,
) => {
  const token = extractUserTokenFromHeaders({
    authorization:
      typeof req.headers.authorization === 'string'
        ? req.headers.authorization
        : undefined,
    cookie:
      typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
  });

  if (!isDatabaseConfigured()) {
    const body = req.body as Record<string, unknown> | undefined;
    const verifiedId = token ? verifyUserToken(token) : null;
    const rawContext = body?.profileContext;
    if (rawContext && typeof rawContext === 'object') {
      req.appUser = sanitizeProfileContext(
        rawContext,
        verifiedId || 'local_dost',
      );
      return next();
    }
    if (verifiedId) {
      req.appUser = sanitizeProfileContext(undefined, verifiedId);
      return next();
    }
    // In Zero-DB local-storage fallback mode, allow stateless AI generation
    // requests with sanitized default context if an edge cold start rotated keys.
    req.appUser = sanitizeProfileContext(undefined, 'local_dost');
    return next();
  }

  if (!token) {
    return res.status(401).json({ error: 'Onboarding required' });
  }

  const localUserId = verifyUserToken(token);
  if (!localUserId) {
    return res.status(401).json({ error: 'Session expired or invalid' });
  }

  try {
    await ensureDatabaseSchema();
    const appUser = await getAppUserByLocalId(localUserId);
    if (!appUser) {
      return res.status(401).json({ error: 'Profile not found' });
    }
    req.appUser = appUser;
    next();
  } catch (error) {
    console.error('Error loading user session:', error);
    return res.status(500).json({ error: 'Failed to verify session' });
  }
};

export const requireAdminSession = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const adminHeader = req.headers['x-admin-token'];
  const token = typeof adminHeader === 'string' ? adminHeader.trim() : '';
  if (!token || !verifyAdminToken(token)) {
    return res.status(403).json({ error: 'Admin verification required' });
  }
  next();
};
