import { BackendError, backendRequest } from '../api/backend.js'
import type { FileAttachment, Session, SessionSummary } from './types.js'

/**
 * 会话与附件的远端存储：服务端是唯一数据源，本地不再保留副本。
 * 对外接口与原来的本地存储保持一致，调用方无需区分。
 */

/** 附件原件 */
export type StoredFile = {
  id: string
  blob: Blob
}

/** 导入历史时收集的会话与附件 */
export type HistoryPayload = {
  sessions: Session[]
  files: StoredFile[]
}

const encode = encodeURIComponent

/** 会话里的附件按 id 索引：上传时需要名称、MIME 等元数据 */
const attachmentsOf = (session: Session): Map<string, FileAttachment> => {
  const map = new Map<string, FileAttachment>()
  for (const message of session.messages) {
    if (message.role === 'user') {
      for (const file of message.files) {
        map.set(file.id, file)
      }
    }
  }
  return map
}

/** 会话列表，按更新时间倒序 */
export const loadSessionSummaries = async (): Promise<SessionSummary[]> => {
  const response = await backendRequest('/sessions')
  const sessions = (await response.json()) as (Omit<SessionSummary, 'pinned'> & {
    pinned?: boolean
  })[]
  // 旧服务端没有置顶字段，一律按未置顶处理
  return sessions.map((session) => ({ ...session, pinned: session.pinned === true }))
}

/** 补齐提问的附件列表：服务端按原样保存，旧数据可能没有该字段 */
const sanitizeSession = (session: Session): Session => {
  const pinned = session.pinned === true
  if (
    pinned === session.pinned &&
    !session.messages.some((message) => message.role === 'user' && !message.files)
  ) {
    return session
  }
  return {
    ...session,
    pinned,
    messages: session.messages.map((message) =>
      message.role === 'user' && !message.files ? { ...message, files: [] } : message
    ),
  }
}

/** 读取完整会话；不存在时返回 undefined */
export const loadSession = async (id: string): Promise<Session | undefined> => {
  try {
    const response = await backendRequest(`/sessions/${encode(id)}`)
    return sanitizeSession((await response.json()) as Session)
  } catch (error) {
    if (error instanceof BackendError && error.status === 404) {
      return undefined
    }
    throw error
  }
}

/** 上传附件原件；元数据随查询参数带上 */
const saveFile = async (file: StoredFile, attachment?: FileAttachment): Promise<void> => {
  const query = new URLSearchParams({
    id: file.id,
    name: attachment?.name ?? '',
    mimeType: attachment?.mimeType || file.blob.type || '',
    isImage: String(attachment?.isImage ?? false),
  })
  await backendRequest(`/files?${query.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file.blob,
  })
}

/**
 * 保存会话：先上传新增的附件原件，再整份覆盖写会话。
 * 这是「所有变更即时同步」与「每次 AI 回复后同步一次」的落点。
 */
export const saveSession = async (session: Session, files: StoredFile[] = []): Promise<void> => {
  const attachments = attachmentsOf(session)
  for (const file of files) {
    await saveFile(file, attachments.get(file.id))
  }
  await backendRequest(`/sessions/${encode(session.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(session),
  })
}

/** 只改标题，用于列表元数据变更 */
export const renameSession = async (id: string, title: string): Promise<void> => {
  await backendRequest(`/sessions/${encode(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  })
}

/** 只改置顶状态，用于列表元数据变更 */
export const setSessionPinned = async (id: string, pinned: boolean): Promise<void> => {
  await backendRequest(`/sessions/${encode(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pinned }),
  })
}

/** 删除会话 */
export const deleteSession = async (id: string): Promise<void> => {
  await backendRequest(`/sessions/${encode(id)}`, { method: 'DELETE' })
}

/** 读取附件原件；不存在时返回 undefined */
export const loadFile = async (id: string): Promise<Blob | undefined> => {
  try {
    const response = await backendRequest(`/files/${encode(id)}`)
    return await response.blob()
  } catch (error) {
    if (error instanceof BackendError && error.status === 404) {
      return undefined
    }
    throw error
  }
}

/** 附件上传并发数：归档里的图片可能很多，逐个串行太慢，全部并发又挤占带宽 */
const UPLOAD_CONCURRENCY = 3
/** 会话分批提交：单批条数与字节上限 */
const BATCH_COUNT = 10
const BATCH_BYTES = 8 * 1024 * 1024

/**
 * 替换该用户的全部会话与附件，历史导出动辄几十 MB：
 * 1. 附件按原件二进制逐个上传（base64 塞进一个请求会把体积放大到上百 MB）；
 * 2. 会话按 NDJSON 分批写入服务端暂存区；
 * 3. 让服务端用暂存区原子替换，并清理不再被引用的附件。
 * 中途失败时丢弃暂存区，原有数据保持不变。
 */
export const replaceHistory = async (
  sessions: Session[],
  files: StoredFile[]
): Promise<SessionSummary[]> => {
  const attachments = new Map<string, FileAttachment>()
  for (const session of sessions) {
    for (const [id, attachment] of attachmentsOf(session)) {
      attachments.set(id, attachment)
    }
  }
  for (let start = 0; start < files.length; start += UPLOAD_CONCURRENCY) {
    await Promise.all(
      files
        .slice(start, start + UPLOAD_CONCURRENCY)
        .map((file) => saveFile(file, attachments.get(file.id)))
    )
  }

  // 上次中断可能留下暂存数据，先清空再开始
  await backendRequest('/history/staging', { method: 'DELETE' })
  try {
    let batch: string[] = []
    let bytes = 0
    const flush = async () => {
      if (batch.length === 0) {
        return
      }
      await backendRequest('/history/staging', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-ndjson' },
        body: batch.join('\n'),
      })
      batch = []
      bytes = 0
    }
    for (const session of sessions) {
      const line = JSON.stringify(session)
      batch.push(line)
      bytes += line.length
      if (batch.length >= BATCH_COUNT || bytes >= BATCH_BYTES) {
        await flush()
      }
    }
    await flush()
    const response = await backendRequest('/history/replace', { method: 'POST' })
    const body = (await response.json()) as { sessions: SessionSummary[] }
    return body.sessions
  } catch (error) {
    await backendRequest('/history/staging', { method: 'DELETE' }).catch(() => {})
    throw error
  }
}

/** 远端存储失败不打断对话，只在控制台留痕 */
export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}
