import { afterEach, describe, expect, it } from "vitest"
import { createSqliteD1, type SqliteD1 } from "@max-network/worker-utils/testing"
import { cleanupExpiredSessions, createSession, validateSession } from "../src/lib/auth.js"

const SCHEMA = `
  CREATE TABLE admin_users (id INTEGER PRIMARY KEY, username TEXT NOT NULL);
  CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL);
  INSERT INTO admin_users (id, username) VALUES (1, 'admin');
`

describe("session expiry", () => {
  let d1: SqliteD1
  afterEach(() => d1.close())

  function setup(): SqliteD1 {
    d1 = createSqliteD1()
    d1.raw.exec(SCHEMA)
    return d1
  }

  it("accepts a fresh session", async () => {
    const { db } = setup()
    const id = await createSession(db, 1)
    expect(await validateSession(db, id)).toEqual({ userId: 1, username: "admin" })
  })

  it("rejects a session that expired earlier today", async () => {
    const { db, raw } = setup()
    const id = await createSession(db, 1)
    const aSecondAgo = new Date(Date.now() - 1000).toISOString()
    raw.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").run(aSecondAgo, id)
    expect(await validateSession(db, id)).toBeNull()
  })

  it("cleans up a session that expired earlier today", async () => {
    const { db, raw } = setup()
    const id = await createSession(db, 1)
    raw.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), id)
    await cleanupExpiredSessions(db)
    expect(raw.prepare("SELECT COUNT(*) AS n FROM sessions").get()?.n).toBe(0)
  })
})
