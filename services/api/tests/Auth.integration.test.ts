import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import Fastify, { FastifyInstance } from 'fastify'
import fastifyJwt from '@fastify/jwt'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'

// Diferente dos outros testes, aqui a autenticação é a de verdade: só o banco é
// simulado, com estas contas e chaves.
const { BOT_KEY, users, keys } = vi.hoisted(() => {
    const BOT_KEY = 'chave-de-servico-do-bot'
    process.env.API_KEY = BOT_KEY

    const users = [
        { id: 3, name: 'admin', priv: 1048575, discord_id: '300000000000000003', is_admin: true, is_dev: true },
        { id: 5, name: 'comum', priv: 1, discord_id: '500000000000000005', is_admin: false, is_dev: false },
        { id: 6, name: 'banido', priv: 0, discord_id: '600000000000000006', is_admin: true, is_dev: true },
    ]
    const keys = [
        { key: 'leitura-do-admin', owner_id: 3, can_write: false },
        { key: 'escrita-do-comum', owner_id: 5, can_write: true },
        { key: 'escrita-do-banido', owner_id: 6, can_write: true },
    ]
    return { BOT_KEY, users, keys }
})

vi.mock('ioredis', () => ({
    default: class Redis { publish = vi.fn(async () => 1); on = vi.fn() }
}))

vi.mock('../src/utils/prisma', () => ({
    default: {
        users: { findUnique: vi.fn(), findFirst: vi.fn() },
        invites: { findUnique: vi.fn(), create: vi.fn() },
        api_keys: { findUnique: vi.fn(), create: vi.fn() },
        verification_codes: { findFirst: vi.fn() }
    }
}))

import prisma from '../src/utils/prisma'
import inviteRoutes from '../src/modules/invite/invite.route'
import apikeyRoutes from '../src/modules/apikey/apikey.route'
import discordRoutes from '../src/modules/discord/discord.route'
import { authenticate } from '../src/middlewares/auth.middleware'
import { globalErrorHandler } from '../src/utils/errorHandler'
import { checkJwtSecret } from '../src/config/env'

const ADMIN = users[0]
const COMUM = users[1]
const BANIDO = users[2]

let app: FastifyInstance

beforeEach(async () => {
    vi.mocked(prisma.users.findUnique).mockImplementation((({ where }: any) =>
        Promise.resolve(users.find(u =>
            where.id !== undefined ? u.id === where.id : u.discord_id === where.discord_id) ?? null)) as any)
    vi.mocked(prisma.api_keys.findUnique).mockImplementation((({ where }: any) => {
        const found = keys.find(k => k.key === where.key)
        return Promise.resolve(found ? { ...found, user: users.find(u => u.id === found.owner_id) } : null)
    }) as any)
    vi.mocked(prisma.invites.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.invites.create).mockImplementation((({ data }: any) => Promise.resolve(data)) as any)
    vi.mocked(prisma.api_keys.create).mockImplementation((({ data }: any) => Promise.resolve(data)) as any)

    app = Fastify()
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    app.setErrorHandler(globalErrorHandler)
    await app.register(fastifyJwt, { secret: 'test_secret' })
    await app.register(inviteRoutes, { prefix: '/invite' })
    await app.register(apikeyRoutes, { prefix: '/key' })
    await app.register(discordRoutes, { prefix: '/discord' })
    app.get('/leitura', { preHandler: [authenticate] }, async (req) => req.user)
    await app.ready()
})

afterEach(async () => { await app.close() })

const jwt = (id: number) => ({ authorization: `Bearer ${app.jwt.sign({ id, name: 'x', priv: 1 })}` })
const key = (value: string) => ({ 'x-api-key': value })
const post = (url: string, headers: Record<string, string>, payload: object) =>
    app.inject({ method: 'POST', url, headers, payload })

describe('sessão e chaves', () => {
    it('recusa o token de quem foi banido depois do login', async () => {
        expect((await app.inject({ url: '/leitura', headers: jwt(BANIDO.id) })).statusCode).toBe(403)
    })

    it('recusa o token de uma conta excluída', async () => {
        expect((await app.inject({ url: '/leitura', headers: jwt(999) })).statusCode).toBe(401)
    })

    it('recusa a chave de API de uma conta banida', async () => {
        expect((await app.inject({ url: '/leitura', headers: key('escrita-do-banido') })).statusCode).toBe(403)
    })

    it('recusa chave desconhecida e pedido sem credencial', async () => {
        expect((await app.inject({ url: '/leitura', headers: key('qualquer') })).statusCode).toBe(401)
        expect((await app.inject({ url: '/leitura' })).statusCode).toBe(401)
    })

    it('chave sem can_write só faz leitura', async () => {
        expect((await app.inject({ url: '/leitura', headers: key('leitura-do-admin') })).statusCode).toBe(200)
        expect((await post('/invite/create', key('leitura-do-admin'), {})).statusCode).toBe(403)
    })
})

describe('criação de convites', () => {
    it.each([
        ['ID do jogo', ADMIN.id],
        ['Discord ID', ADMIN.discord_id],
    ])('conta comum não cria convite enviando o %s de um admin', async (_tipo, id) => {
        expect((await post('/invite/create', jwt(COMUM.id), { id })).statusCode).toBe(403)
        expect((await post('/invite/create', key('escrita-do-comum'), { id })).statusCode).toBe(403)
        expect(prisma.invites.create).not.toHaveBeenCalled()
    })

    it('admin logado cria em nome próprio, seja qual for o id enviado', async () => {
        const res = await post('/invite/create', jwt(ADMIN.id), { id: COMUM.id })
        expect(res.statusCode).toBe(201)
        expect(res.json().created_by_id).toBe(ADMIN.id)
    })

    it('bot cria em nome do admin que usou o comando', async () => {
        const res = await post('/invite/create', key(BOT_KEY), { id: ADMIN.discord_id })
        expect(res.statusCode).toBe(201)
        expect(res.json().created_by_id).toBe(ADMIN.id)
    })

    it('bot é recusado para conta comum, banida ou não vinculada', async () => {
        for (const id of [COMUM.discord_id, BANIDO.discord_id, '999']) {
            expect((await post('/invite/create', key(BOT_KEY), { id })).statusCode).toBe(403)
        }
    })

    it('bot precisa informar um Discord ID, não o ID do jogo', async () => {
        expect((await post('/invite/create', key(BOT_KEY), {})).statusCode).toBe(400)
        expect((await post('/invite/create', key(BOT_KEY), { id: ADMIN.id })).statusCode).toBe(400)
    })
})

describe('criação de chaves de API', () => {
    const corpo = { id_req: ADMIN.discord_id, id_target: COMUM.discord_id, name: 'Teste' }

    it('conta comum não cria chave enviando o Discord ID de um dev', async () => {
        expect((await post('/key', jwt(COMUM.id), corpo)).statusCode).toBe(403)
        expect(prisma.api_keys.create).not.toHaveBeenCalled()
    })

    it('bot cria chave em nome do dev que usou o comando', async () => {
        const res = await post('/key', key(BOT_KEY), corpo)
        expect(res.statusCode).toBe(201)
        expect(res.json()).toMatchObject({ owner_id: COMUM.id, can_write: false })
    })
})

describe('vínculo do Discord', () => {
    it.each(['/discord/createlink', '/discord/checklink'])('%s só aceita o bot', async (url) => {
        const corpo = { discord_id: '1', osu_name: 'comum', code: 'ABC' }

        expect((await post(url, jwt(ADMIN.id), corpo)).statusCode).toBe(403)
        expect((await post(url, key('escrita-do-comum'), corpo)).statusCode).toBe(403)
        expect(prisma.users.findFirst).not.toHaveBeenCalled()
        expect(prisma.verification_codes.findFirst).not.toHaveBeenCalled()

        // Passou da autorização: o erro agora é de conta ou código inexistente.
        expect([400, 404]).toContain((await post(url, key(BOT_KEY), corpo)).statusCode)
    })
})

describe('checkJwtSecret', () => {
    it.each(['', 'troque_este_segredo', 'fubika_secret_2026'])('recusa "%s" em produção', (secret) => {
        expect(() => checkJwtSecret(secret, true)).toThrow(/JWT_SECRET/)
        expect(checkJwtSecret(secret, false)).toBeNull()
    })

    it('avisa sobre segredo curto e aceita um forte', () => {
        expect(checkJwtSecret('curto', true)).toMatch(/menos de 32/)
        expect(checkJwtSecret('a'.repeat(64), true)).toBeNull()
    })
})
