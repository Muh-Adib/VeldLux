import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createProjectFromPreset, ProjectStore, type VeldLuxProject } from '@veldlux/core';

export interface McpSessionRecord {
  id: string;
  token: string;
  store: ProjectStore;
  createdAt: number;
  lastActiveAt: number;
}

const MAX_SESSIONS = 200;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function safeTokenEquals(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Isolated per-user ProjectStore sessions with 256-bit Bearer authentication.
 * Prevents staging users or remote MCP agents from seeing or mutating another user's 3D scene.
 */
export class SessionManager {
  private readonly sessions = new Map<string, McpSessionRecord>();
  private readonly adminToken?: string;

  constructor(options?: { adminToken?: string }) {
    this.adminToken = options?.adminToken?.trim() || undefined;
  }

  get size(): number {
    this.sweepExpired();
    return this.sessions.size;
  }

  createSession(initialProject?: VeldLuxProject): McpSessionRecord {
    this.sweepExpired();
    if (this.sessions.size >= MAX_SESSIONS) {
      let oldestId: string | null = null;
      let oldestAt = Infinity;
      for (const [id, rec] of this.sessions.entries()) {
        if (rec.lastActiveAt < oldestAt) {
          oldestAt = rec.lastActiveAt;
          oldestId = id;
        }
      }
      if (oldestId) this.sessions.delete(oldestId);
    }

    const now = Date.now();
    const id = `vlx-${randomBytes(6).toString('hex')}`;
    const token = randomBytes(32).toString('hex');
    const baseProject =
      initialProject ?? createProjectFromPreset('blank-studio', { startWithoutGroups: true });
    const store = new ProjectStore(baseProject);
    const rec: McpSessionRecord = {
      id,
      token,
      store,
      createdAt: now,
      lastActiveAt: now,
    };
    this.sessions.set(id, rec);
    return rec;
  }

  getSession(sessionId: string): McpSessionRecord | undefined {
    this.sweepExpired();
    return this.sessions.get(sessionId);
  }

  verify(sessionId: string | null | undefined, token: string | null | undefined): McpSessionRecord | null {
    if (!sessionId || !token) return null;
    this.sweepExpired();
    const rec = this.sessions.get(sessionId);
    if (!rec) return null;
    if (!safeTokenEquals(rec.token, token)) return null;
    rec.lastActiveAt = Date.now();
    return rec;
  }

  verifyAnyToken(token: string | null | undefined): boolean {
    if (!token) return false;
    this.sweepExpired();
    if (this.adminToken && safeTokenEquals(this.adminToken, token)) {
      return true;
    }
    for (const rec of this.sessions.values()) {
      if (safeTokenEquals(rec.token, token)) {
        rec.lastActiveAt = Date.now();
        return true;
      }
    }
    return false;
  }

  rotateToken(sessionId: string): McpSessionRecord | null {
    const rec = this.sessions.get(sessionId);
    if (!rec) return null;
    rec.token = randomBytes(32).toString('hex');
    rec.lastActiveAt = Date.now();
    return rec;
  }

  sweepExpired(now = Date.now()): void {
    for (const [id, rec] of this.sessions.entries()) {
      if (now - rec.lastActiveAt > SESSION_TTL_MS) {
        this.sessions.delete(id);
      }
    }
  }
}

export function extractBearerToken(req: Request, url?: URL): string | null {
  const auth = req.headers.get('authorization');
  if (auth && /^Bearer\s+/i.test(auth)) {
    const t = auth.replace(/^Bearer\s+/i, '').trim();
    if (t) return t;
  }
  const paramToken = url?.searchParams.get('token')?.trim();
  return paramToken || null;
}
