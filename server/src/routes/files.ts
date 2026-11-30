import type { FastifyInstance } from 'fastify'
import type { Config } from '../config.js'
import { requireAuth } from '../auth.js'
import type { Database } from '../db.js'

/** 上传附件时带的元数据 */
type FileQuery = {
  id?: string
  name?: string
  mimeType?: string
  isImage?: string
}

export const registerFileRoutes = (
  app: FastifyInstance,
  config: Config,
  db: Database
): void => {
  const auth = { preHandler: requireAuth(config) }

  /**
   * 上传附件原件。请求体是原始字节，元数据走查询参数，避免引入 multipart 依赖。
   */
  app.post<{ Querystring: FileQuery }>('/api/files', auth, async (request, reply) => {
    const { id, name, mimeType, isImage } = request.query
    if (!id) {
      return reply.code(400).send({ error: { message: '缺少附件 id' } })
    }
    const body = request.body
    if (!Buffer.isBuffer(body) || body.length === 0) {
      return reply.code(400).send({ error: { message: '附件内容为空' } })
    }
    const blob = new Uint8Array(body)
    db.putFile(request.user.username, {
      id,
      name: name ?? '',
      size: blob.length,
      mimeType: mimeType ?? '',
      isImage: isImage === 'true',
      blob,
    })
    return reply.code(201).send({ id, size: blob.length })
  })

  /** 取回附件原件 */
  app.get<{ Params: { id: string } }>('/api/files/:id', auth, async (request, reply) => {
    const file = db.getFile(request.user.username, request.params.id)
    if (!file) {
      return reply.code(404).send({ error: { message: '附件不存在' } })
    }
    return reply
      .header('Content-Type', file.mimeType || 'application/octet-stream')
      .header('Content-Length', String(file.blob.length))
      .send(Buffer.from(file.blob))
  })

  /** 删除附件 */
  app.delete<{ Params: { id: string } }>('/api/files/:id', auth, async (request, reply) => {
    const deleted = db.deleteFile(request.user.username, request.params.id)
    if (!deleted) {
      return reply.code(404).send({ error: { message: '附件不存在' } })
    }
    return reply.code(204).send()
  })
}
