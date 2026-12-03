import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * 会话与附件的持久化。会话是唯一数据源，附件原件整体存库。
 * 会话内部的分支结构（parentId / selectedChildId / rootMessageId）随整份 JSON 一起存，
 * 不拆消息表：前端 Session 本身就是「扁平消息数组 + 分支指针」。
 */

export type SessionSummary = {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  /** 是否置顶；置顶会话在列表顶部单独成组 */
  pinned: boolean
}

export type StoredSession = SessionSummary & {
  /** 完整会话 JSON，原样存取 */
  payload: unknown
}

export type StoredFile = {
  id: string
  name: string
  size: number
  mimeType: string
  isImage: boolean
  blob: Uint8Array
}

type SessionRow = {
  id: string
  title: string
  created_at: number
  updated_at: number
  pinned: number
  payload: string
}

type FileRow = {
  id: string
  name: string
  size: number
  mime_type: string
  is_image: number
  blob: Uint8Array
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  pinned     INTEGER NOT NULL DEFAULT 0,
  payload    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_updated ON sessions(user_id, updated_at DESC);

-- 导入历史的暂存区：分批写入，最后一次性替换正式会话
CREATE TABLE IF NOT EXISTS sessions_staging (
  user_id    TEXT NOT NULL,
  id         TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  pinned     INTEGER NOT NULL DEFAULT 0,
  payload    TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS files (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  name       TEXT NOT NULL DEFAULT '',
  size       INTEGER NOT NULL DEFAULT 0,
  mime_type  TEXT NOT NULL DEFAULT '',
  is_image   INTEGER NOT NULL DEFAULT 0,
  blob       BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS files_user ON files(user_id);
`

export class Database {
  private readonly db: DatabaseSync

  constructor(databasePath: string) {
    mkdirSync(path.dirname(databasePath), { recursive: true })
    this.db = new DatabaseSync(databasePath)
    this.db.exec('PRAGMA journal_mode = WAL')
    this.db.exec(SCHEMA)
    this.migrate()
  }

  /**
   * 补齐旧库缺失的列：CREATE TABLE IF NOT EXISTS 不会改动已存在的表。
   * 置顶状态是后加的列，旧数据按未置顶处理。
   */
  private migrate = () => {
    for (const table of ['sessions', 'sessions_staging']) {
      const columns = this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
      if (!columns.some((column) => column.name === 'pinned')) {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0`)
      }
    }
  }

  close = (): void => {
    this.db.close()
  }

  // ---------- 会话 ----------

  listSessions = (userId: string): SessionSummary[] => {
    const rows = this.db
      .prepare(
        'SELECT id, title, created_at, updated_at, pinned FROM sessions WHERE user_id = ? ORDER BY updated_at DESC'
      )
      .all(userId) as SessionRow[]
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      pinned: row.pinned === 1,
    }))
  }

  getSession = (userId: string, id: string): StoredSession | undefined => {
    const row = this.db
      .prepare(
        'SELECT id, title, created_at, updated_at, pinned, payload FROM sessions WHERE user_id = ? AND id = ?'
      )
      .get(userId, id) as SessionRow | undefined
    if (!row) {
      return undefined
    }
    const pinned = row.pinned === 1
    const parsed = JSON.parse(row.payload) as unknown
    const payload = (
      typeof parsed === 'object' && parsed !== null ? parsed : {}
    ) as Record<string, unknown>
    // 置顶状态以列为准，详情里的标记与列表保持一致
    payload.pinned = pinned
    return {
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      pinned,
      payload,
    }
  }

  /** 整份覆盖写；会话 id 属于别的用户时不改动 */
  putSession = (userId: string, session: SessionSummary, payload: unknown): void => {
    this.db
      .prepare(
        `INSERT INTO sessions (id, user_id, title, created_at, updated_at, pinned, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at,
           pinned = excluded.pinned,
           payload = excluded.payload
         WHERE sessions.user_id = excluded.user_id`
      )
      .run(
        session.id,
        userId,
        session.title,
        session.createdAt,
        session.updatedAt,
        session.pinned ? 1 : 0,
        JSON.stringify(payload)
      )
  }

  renameSession = (userId: string, id: string, title: string): boolean => {
    const result = this.db
      .prepare('UPDATE sessions SET title = ? WHERE user_id = ? AND id = ?')
      .run(title, userId, id)
    return Number(result.changes) > 0
  }

  /** 只改置顶状态，用于列表元数据变更 */
  setSessionPinned = (userId: string, id: string, pinned: boolean): boolean => {
    const result = this.db
      .prepare('UPDATE sessions SET pinned = ? WHERE user_id = ? AND id = ?')
      .run(pinned ? 1 : 0, userId, id)
    return Number(result.changes) > 0
  }

  deleteSession = (userId: string, id: string): boolean => {
    const result = this.db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND id = ?')
      .run(userId, id)
    const deleted = Number(result.changes) > 0
    if (deleted) {
      this.deleteOrphanFiles(userId)
    }
    return deleted
  }

  deleteAllSessions = (userId: string): void => {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
    this.deleteAllFiles(userId)
  }

  /**
   * 清理不再被任何会话引用的附件。附件按 id 在多个会话间共用，
   * 只有扫描剩余会话的消息才能确定哪些还能删。
   */
  private deleteOrphanFiles = (userId: string): void => {
    const rows = this.db
      .prepare('SELECT payload FROM sessions WHERE user_id = ?')
      .all(userId) as { payload: string }[]
    const referenced = new Set<string>()
    for (const row of rows) {
      let messages: unknown
      try {
        messages = (JSON.parse(row.payload) as { messages?: unknown }).messages
      } catch {
        continue
      }
      if (!Array.isArray(messages)) {
        continue
      }
      for (const message of messages) {
        const files = (message as { files?: unknown }).files
        if (!Array.isArray(files)) {
          continue
        }
        for (const file of files) {
          const id = (file as { id?: unknown }).id
          if (typeof id === 'string') {
            referenced.add(id)
          }
        }
      }
    }
    const stored = this.db
      .prepare('SELECT id FROM files WHERE user_id = ?')
      .all(userId) as { id: string }[]
    for (const { id } of stored) {
      if (!referenced.has(id)) {
        this.db.prepare('DELETE FROM files WHERE user_id = ? AND id = ?').run(userId, id)
      }
    }
  }

  // ---------- 附件 ----------

  putFile = (userId: string, file: StoredFile): void => {
    this.db
      .prepare(
        `INSERT INTO files (id, user_id, name, size, mime_type, is_image, blob, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           size = excluded.size,
           mime_type = excluded.mime_type,
           is_image = excluded.is_image,
           blob = excluded.blob
         WHERE files.user_id = excluded.user_id`
      )
      .run(
        file.id,
        userId,
        file.name,
        file.size,
        file.mimeType,
        file.isImage ? 1 : 0,
        file.blob,
        Date.now()
      )
  }

  getFile = (userId: string, id: string): StoredFile | undefined => {
    const row = this.db
      .prepare(
        'SELECT id, name, size, mime_type, is_image, blob FROM files WHERE user_id = ? AND id = ?'
      )
      .get(userId, id) as FileRow | undefined
    if (!row) {
      return undefined
    }
    return {
      id: row.id,
      name: row.name,
      size: row.size,
      mimeType: row.mime_type,
      isImage: row.is_image === 1,
      blob: new Uint8Array(row.blob),
    }
  }

  deleteFile = (userId: string, id: string): boolean => {
    const result = this.db.prepare('DELETE FROM files WHERE user_id = ? AND id = ?').run(userId, id)
    return Number(result.changes) > 0
  }

  deleteAllFiles = (userId: string): void => {
    this.db.prepare('DELETE FROM files WHERE user_id = ?').run(userId)
  }

  // ---------- 导入暂存 ----------

  /** 清空该用户的暂存区（开始新的导入前调用） */
  clearStaging = (userId: string): void => {
    this.db.prepare('DELETE FROM sessions_staging WHERE user_id = ?').run(userId)
  }

  /** 分批写入暂存区；历史可能很大，不能整个放在一个请求或一个事务里 */
  putStagingSessions = (
    userId: string,
    sessions: { session: SessionSummary; payload: unknown }[]
  ): number => {
    const insert = this.db.prepare(
      `INSERT OR REPLACE INTO sessions_staging (user_id, id, title, created_at, updated_at, pinned, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    this.db.exec('BEGIN')
    try {
      for (const { session, payload } of sessions) {
        insert.run(
          userId,
          session.id,
          session.title,
          session.createdAt,
          session.updatedAt,
          session.pinned ? 1 : 0,
          JSON.stringify(payload)
        )
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return sessions.length
  }

  /**
   * 用暂存区替换该用户的全部会话：单条 SQL 完成，期间不与其他请求交错。
   * 附件由前端事先上传，替换完成后再清理不再被引用的附件。
   */
  commitStaging = (userId: string): SessionSummary[] => {
    this.db.exec('BEGIN')
    try {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
      // id 是全局主键：同一份归档可能曾以其他用户名存在过，先清理同 id 的遗留行，避免 UNIQUE 冲突
      this.db
        .prepare(
          'DELETE FROM sessions WHERE id IN (SELECT id FROM sessions_staging WHERE user_id = ?)'
        )
        .run(userId)
      this.db
        .prepare(
          `INSERT INTO sessions (id, user_id, title, created_at, updated_at, pinned, payload)
           SELECT id, user_id, title, created_at, updated_at, pinned, payload
           FROM sessions_staging WHERE user_id = ?`
        )
        .run(userId)
      this.db.prepare('DELETE FROM sessions_staging WHERE user_id = ?').run(userId)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    this.deleteOrphanFiles(userId)
    return this.listSessions(userId)
  }
}
