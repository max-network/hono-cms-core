import type { D1Database } from "@cloudflare/workers-types"
import { randomHex, serializeCookie, sha256Hex, timingSafeEqual, type LegacyPasswordCheck } from "@max-network/worker-utils"

const SESSION_COOKIE = "session"
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60

export function generateSessionId(): string {
  return randomHex(32)
}

/** Verifies the pre-0.11 `saltHex:sha256Hex(saltHex + password)` format, for worker-utils' `verifyPassword`. */
export const legacyPasswordMatches: LegacyPasswordCheck = async (password, stored) => {
  const [salt, hash] = stored.split(":")
  if (!salt || !hash) return false
  return timingSafeEqual(await sha256Hex(salt + password), hash)
}

export async function createSession(db: D1Database, userId: number): Promise<string> {
  const sessionId = generateSessionId()
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString()

  await db
    .prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(sessionId, userId, expiresAt)
    .run()

  return sessionId
}

export async function validateSession(
  db: D1Database,
  sessionId: string
): Promise<{ userId: number; username: string } | null> {
  const result = await db
    .prepare(`
      SELECT s.user_id, u.username
      FROM sessions s
      JOIN admin_users u ON s.user_id = u.id
      WHERE s.id = ? AND datetime(s.expires_at) > datetime('now')
    `)
    .bind(sessionId)
    .first<{ user_id: number; username: string }>()

  if (!result) return null
  return { userId: result.user_id, username: result.username }
}

export async function deleteSession(db: D1Database, sessionId: string): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE id = ?").bind(sessionId).run()
}

export async function cleanupExpiredSessions(db: D1Database): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE datetime(expires_at) <= datetime('now')").run()
}

export function getSessionIdFromCookie(cookieHeader: string | undefined | null): string | null {
  if (!cookieHeader) return null

  const cookies = cookieHeader.split(";").map((c) => c.trim())
  for (const cookie of cookies) {
    const [name, value] = cookie.split("=")
    if (name === SESSION_COOKIE) return value ?? null
  }
  return null
}

export function createSessionCookie(sessionId: string): string {
  return serializeCookie(SESSION_COOKIE, sessionId, { sameSite: "Strict", maxAge: SESSION_TTL_SECONDS })
}

export function deleteSessionCookie(): string {
  return serializeCookie(SESSION_COOKIE, "", { sameSite: "Strict", maxAge: 0 })
}
