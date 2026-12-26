import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import Fastify, { FastifyInstance } from 'fastify'
import fastifyJwt from '@fastify/jwt'
import multipart from '@fastify/multipart'
import fs from 'fs'
import os from 'os'
import path from 'path'

const { BOT_KEY, MAX_SIZE, users } = vi.hoisted(() => {
    const BOT_KEY = 'chave-de-servico-do-bot'
    const MAX_SIZE = 1000
    process.env.API_KEY = BOT_KEY
    process.env.UPLOAD_MAX_SIZE = String(MAX_SIZE)

    const users = [
        { id: 5, name: 'comum', priv: 1, discord_id: '500000000000000005' },
        { id: 7, name: 'outro', priv: 1, discord_id: '700000000000000007' },
    ]
    return { BOT_KEY, MAX_SIZE, users }
})

vi.mock('ioredis', () => ({
    default: class Redis { publish = vi.fn(async () => 1); on = vi.fn() }
}))

vi.mock('../src/utils/prisma', () => ({
    default: { users: { findUnique: vi.fn(), findFirst: vi.fn() } }
}))

import prisma from '../src/utils/prisma'
import userRoutes from '../src/modules/user/user.route'
import { globalErrorHandler } from '../src/utils/errorHandler'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'

let app: FastifyInstance
let dir: string

const find = (({ where }: any) => Promise.resolve(
    users.find(u => (where.id === undefined || u.id === where.id)
        && (where.discord_id === undefined || u.discord_id === where.discord_id)) ?? null
)) as any

beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-'))
    vi.spyOn(process, 'cwd').mockReturnValue(dir)
    vi.mocked(prisma.users.findUnique).mockImplementation(find)
    vi.mocked(prisma.users.findFirst).mockImplementation(find)

    app = Fastify()
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    app.setErrorHandler(globalErrorHandler)
    await app.register(fastifyJwt, { secret: 'test_secret' })
    await app.register(multipart, { limits: { fileSize: MAX_SIZE, files: 1 } })
    await app.register(userRoutes, { prefix: '/user' })
    await app.ready()
})

afterEach(async () => {
    await app.close()
    fs.rmSync(dir, { recursive: true, force: true })
})

const enviar = (headers: Record<string, string>, discordId: string, conteudo: string, tipo = 'image/png') => {
    const payload = [
        '--limite', 'Content-Disposition: form-data; name="discord_id"', '', discordId,
        '--limite', 'Content-Disposition: form-data; name="avatar"; filename="a.png"', `Content-Type: ${tipo}`, '', conteudo,
        '--limite--', ''
    ].join('\r\n')

    return app.inject({
        method: 'POST', url: '/user/avatar', payload,
        headers: { ...headers, 'content-type': 'multipart/form-data; boundary=limite' },
    })
}

const bot = { 'x-api-key': BOT_KEY }
const jwt = (id: number) => ({ authorization: `Bearer ${app.jwt.sign({ id, name: 'x', priv: 1 })}` })
const arquivos = () => {
    const pasta = path.join(dir, '.data', 'avatars')
    return fs.existsSync(pasta) ? fs.readdirSync(pasta) : []
}
const ler = (id: number) => fs.readFileSync(path.join(dir, '.data', 'avatars', `${id}.png`), 'utf8')

describe('POST /user/avatar', () => {
    it('o bot troca a foto de quem usou o comando', async () => {
        const res = await enviar(bot, '500000000000000005', 'imagem')
        expect(res.statusCode).toBe(200)
        expect(ler(5)).toBe('imagem')
    })

    it('o jogador troca a própria foto, mas não a de outro', async () => {
        expect((await enviar(jwt(5), '500000000000000005', 'minha')).statusCode).toBe(200)
        expect(ler(5)).toBe('minha')

        expect((await enviar(jwt(5), '700000000000000007', 'invasor')).statusCode).toBe(403)
        expect(arquivos()).toEqual(['5.png'])
    })

    it('recusa quem não vinculou o Discord e arquivo que não é imagem', async () => {
        expect((await enviar(bot, '999999999999999999', 'x')).statusCode).toBe(404)
        expect((await enviar(bot, '500000000000000005', 'x', 'text/html')).statusCode).toBe(400)
        expect(arquivos()).toEqual([])
    })

    it('imagem acima do limite responde 413 e preserva a foto atual', async () => {
        await enviar(bot, '500000000000000005', 'atual')
        const res = await enviar(bot, '500000000000000005', 'x'.repeat(MAX_SIZE * 3))
        expect(res.statusCode).toBe(413)
        expect(ler(5)).toBe('atual')
        expect(arquivos()).toEqual(['5.png'])
    })
})
