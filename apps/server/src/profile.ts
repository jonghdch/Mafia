import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { limits } from './config.js';

export interface Profile {
  profileId: string;
  nickname: string;
  photo: string | null;
}

const PHOTO_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Returns a clean profile, or null when it is invalid (-> `invalid_profile`). A bad photo is dropped, not fatal. */
export function parseProfile(raw: unknown): Profile | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const profileId = typeof o.profileId === 'string' ? o.profileId.trim() : '';
  if (profileId.length < 1 || profileId.length > 64) return null;
  const nickname = typeof o.nickname === 'string' ? o.nickname.trim() : '';
  const len = [...nickname].length;
  if (len < limits.nicknameMin || len > limits.nicknameMax) return null;
  let photo: string | null = null;
  if (typeof o.photo === 'string' && o.photo.length <= limits.photoMaxBytes && PHOTO_RE.test(o.photo)) {
    photo = o.photo;
  }
  return { profileId, nickname, photo };
}

/**
 * 머더 미스터리에서 모두에게 보여 줄 페르소나: 이름·사진만 (소개·성격은 받지 않는다, design.md "페르소나 공개").
 * null = 내 프로필로 하기. 잘못된 값이면 undefined. 잘못된 사진은 빼고 받는다.
 */
export function parsePersona(raw: unknown): { name: string; photo: string } | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (name.length < 1 || [...name].length > limits.personaNameMax) return undefined;
  const photo = typeof o.photo === 'string' && o.photo.length <= limits.photoMaxBytes && PHOTO_RE.test(o.photo) ? o.photo : '';
  return { name, photo };
}

export interface AiPersona {
  name: string;
  photo: string;
  intro: string;
  personality: string;
}

/** AI 클론용 페르소나. 이름·사진은 공개하고 소개·성격은 서버에서 모델 프롬프트에만 쓴다. */
export function parseAiPersona(raw: unknown): AiPersona | null | undefined {
  const visible = parsePersona(raw);
  if (visible === null || visible === undefined) return visible;
  const o = raw as Record<string, unknown>;
  const intro = o.intro === undefined ? '' : typeof o.intro === 'string' ? o.intro.trim() : null;
  const personality = o.personality === undefined ? '' : typeof o.personality === 'string' ? o.personality.trim() : null;
  if (intro === null || personality === null) return undefined;
  if ([...intro].length > limits.personaIntroMax || [...personality].length > limits.personaPersonalityMax) return undefined;
  return { ...visible, intro, personality };
}

// A 4-digit pin has 10^4 values, so a slow KDF adds nothing (it can be brute-forced offline either
// way) and only blocks the event loop.
const digest = (salt: Buffer, password: string) => createHash('sha256').update(salt).update(password).digest();

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${digest(salt, password).toString('hex')}`;
}

export function verifyPassword(password: unknown, stored: string): boolean {
  if (typeof password !== 'string') return false;
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = digest(Buffer.from(saltHex, 'hex'), password);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function isValidPassword(p: unknown): p is string {
  return typeof p === 'string' && /^\d{4}$/.test(p);
}

/** Trim + length check for chat style text. Returns null when invalid. */
export function cleanText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  return s.length >= limits.chatMin && s.length <= limits.chatMax ? s : null;
}
