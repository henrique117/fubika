import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import Fastify, { FastifyInstance } from 'fastify'
import fastifyJwt from '@fastify/jwt'
import multipart from '@fastify/multipart'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'

// Autenticação e permissões de verdade: só o banco e o Redis são simulados.
const { publish, db } = vi.hoisted(() => {
    process.env.API_KEY = 'chave-do-bot'
    process.env.OWNER_DISCORD_ID = ''
    return { publish: vi.fn(), db: { users: [] as any[] } }
})

vi.mock('ioredis', () => ({ default: class Redis { publish = publish; on = vi.fn() } }))

vi.mock('../src/utils/prisma', () => {
    const many = () => ({ deleteMany: vi.fn(async () => ({ count: 0 })) })
    const client: any = {
        users: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), update: vi.fn(), delete: vi.fn() },
        api_keys: { findUnique: vi.fn() },
        clans: { findUnique: vi.fn() },
        logs: { create: vi.fn() },
        ratings: many(), favourites: many(), ingame_logins: many(), map_requests: many(), stats: many(), scores: many(),
    }
    client.$transaction = vi.fn(async (fn: any) => fn(client))
    return { default: client }
})

import prisma from '../src/utils/prisma'
import accountsRoutes from '../src/modules/admin/accounts.route'
import { globalErrorHandler } from '../src/utils/errorHandler'
import { verifyPassword } from '../src/utils/hash'

const OWNER = 3, ADMIN = 4, OTHER_ADMIN = 5, PLAYER = 10, BANNED = 11

const conta = (id: number, name: string, extra = {}) => ({
    id, name, safe_name: name.toLowerCase(), email: `${name}@x.com`, country: 'br', priv: 3,
    pw_bcrypt: 'segredo', is_admin: false, is_dev: false, discord_id: null, creation_time: 0, latest_activity: 0, ...extra,
})

let app: FastifyInstance

beforeEach(async () => {
    const admin = { priv: 1048575, is_admin: true, is_dev: true }
    db.users = [
        conta(1, 'Fubika'), conta(OWNER, 'Dono', admin), conta(ADMIN, 'Admin', admin), conta(OTHER_ADMIN, 'Outro', admin),
        conta(PLAYER, 'Jogador', { priv: 3 | 2048, discord_id: '999' }), conta(BANNED, 'Banido', { priv: 2 }),
    ]
    publish.mockResolvedValue(1)
    const find = (id: number) => db.users.find(u => u.id === id) ?? null
    vi.mocked(prisma.users.findUnique).mockImplementation((async ({ where }: any) => find(where.id)) as any)
    vi.mocked(prisma.users.findMany).mockImplementation((async () => db.users) as any)
    vi.mocked(prisma.users.update).mockImplementation((async ({ where, data }: any) => Object.assign(find(where.id), data)) as any)
    vi.mocked(prisma.users.delete).mockImplementation((async ({ where }: any) => { db.users = db.users.filter(u => u.id !== where.id) }) as any)
    vi.mocked(prisma.$transaction).mockImplementation((async (fn: any) => fn(prisma)) as any)

    app = Fastify()
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    app.setErrorHandler(globalErrorHandler)
    await app.register(fastifyJwt, { secret: 'test_secret' })
    await app.register(multipart)
    await app.register(accountsRoutes, { prefix: '/accounts' })
    await app.ready()
})

afterEach(() => app.close())

const pedir = async (as: number, method: any, url: string, payload?: object) => {
    const res = await app.inject({
        method, url: `/accounts${url}`, payload,
        headers: { authorization: `Bearer ${app.jwt.sign({ id: as })}` },
    })
    return { status: res.statusCode, body: res.json() }
}
const user = (id: number) => db.users.find(u => u.id === id)
const eventos = () => publish.mock.calls.map(([canal, msg]) => [canal, JSON.parse(msg)])

describe('acesso', () => {
    it.each([
        ['GET', '/'], ['GET', '/10'], ['PATCH', '/10'], ['DELETE', '/10'], ['PUT', '/10/password'], ['PUT', '/10/avatar'],
        ['DELETE', '/10/avatar'], ['DELETE', '/10/discord'], ['PUT', '/10/ban'], ['PUT', '/10/admin'],
    ])('%s %s recusa visitante, jogador comum, admin banido e o bot', async (method, url) => {
        const payload: any = method === 'GET' ? undefined : {
            name: 'Hacker', password: 'senha123', banned: true, is_admin: true, confirm_name: 'Jogador',
        }
        expect((await app.inject({ method: method as any, url: `/accounts${url}`, payload })).statusCode).toBe(401)
        expect((await pedir(BANNED, method, url, payload)).status).toBe(403)
        const bot = await app.inject({ method: method as any, url: `/accounts${url}`, payload, headers: { 'x-api-key': 'chave-do-bot' } })
        expect(bot.statusCode).toBe(403)
        user(PLAYER).name = 'Jogador'
        expect((await pedir(PLAYER, method, url, payload)).status).toBe(403)
        expect(prisma.users.update).not.toHaveBeenCalled()
        expect(prisma.users.delete).not.toHaveBeenCalled()
    })

    it('nunca devolve o hash da senha', async () => {
        expect(JSON.stringify((await pedir(ADMIN, 'GET', '/10')).body)).not.toContain('segredo')
    })
})

describe('permissões entre admins', () => {
    it.each([
        ['PATCH', '', { name: 'Novo' }], ['PUT', '/password', { password: 'senha123' }],
        ['PUT', '/ban', { banned: true }], ['DELETE', '', { confirm_name: 'Outro' }], ['DELETE', '/discord', undefined],
    ])('um admin não faz %s %s em outro admin nem no dono', async (method, url, payload) => {
        for (const alvo of [OTHER_ADMIN, OWNER, 1]) {
            expect((await pedir(ADMIN, method, `/${alvo}${url}`, payload)).status).toBe(403)
        }
    })

    it('só o dono dá e tira o cargo de admin', async () => {
        expect((await pedir(ADMIN, 'PUT', '/10/admin', { is_admin: true })).status).toBe(403)
        expect((await pedir(OWNER, 'PUT', '/10/admin', { is_admin: true })).status).toBe(200)
        expect(user(PLAYER)).toMatchObject({ is_admin: true, is_dev: true, priv: 1048575 })
        expect((await pedir(OWNER, 'PUT', '/10/admin', { is_admin: false })).status).toBe(200)
        expect(user(PLAYER)).toMatchObject({ is_admin: false, is_dev: false, priv: 3 })
    })

    it('ninguém bane, exclui ou rebaixa a si mesmo', async () => {
        for (const eu of [ADMIN, OWNER]) {
            expect((await pedir(eu, 'PUT', `/${eu}/ban`, { banned: true })).status).toBe(403)
            expect((await pedir(eu, 'DELETE', `/${eu}`, { confirm_name: user(eu).name })).status).toBe(403)
            expect((await pedir(eu, 'PUT', `/${eu}/admin`, { is_admin: false })).status).toBe(403)
        }
    })
})

describe('mudanças', () => {
    it('troca nome e safe_name juntos, sem espaços nas pontas, e avisa o jogo', async () => {
        const { status, body } = await pedir(ADMIN, 'PATCH', '/10', { name: ' Novo Nome ' })
        expect(status).toBe(200)
        expect(body).toMatchObject({ game_synced: true, account: { name: 'Novo Nome' } })
        expect(user(PLAYER).safe_name).toBe('novo_nome')
        expect(eventos()).toEqual([['api:account', { user_id: 10, changes: ['name'] }]])
    })

    it('recusa nome curto depois de tirar os espaços', async () => {
        expect((await pedir(ADMIN, 'PATCH', '/10', { name: ' a ' })).status).toBe(400)
    })

    it('nome já usado vira 409', async () => {
        vi.mocked(prisma.users.update).mockRejectedValueOnce(Object.assign(new Error(), { code: 'P2002' }))
        expect((await pedir(ADMIN, 'PATCH', '/10', { name: 'Admin' })).status).toBe(409)
        expect(publish).not.toHaveBeenCalled()
    })

    it('banir e desbanir preserva os cargos do jogo', async () => {
        await pedir(ADMIN, 'PUT', '/10/ban', { banned: true })
        expect(user(PLAYER).priv).toBe(2 | 2048)
        const { body } = await pedir(ADMIN, 'PUT', '/10/ban', { banned: false })
        expect(user(PLAYER).priv).toBe(3 | 2048)
        expect(body.account.banned).toBe(false)
        expect(eventos().every(([, e]) => e.changes[0] === 'privileges')).toBe(true)
    })

    it('grava uma senha que o login aceita', async () => {
        await pedir(ADMIN, 'PUT', '/10/password', { password: 'senha nova' })
        expect(await verifyPassword('senha nova', user(PLAYER).pw_bcrypt)).toBe(true)
    })

    it.each([
        ['o Redis está fora', () => publish.mockRejectedValueOnce(new Error('redis fora'))],
        ['o bancho não está ouvindo', () => publish.mockResolvedValueOnce(0)],
    ])('avisa que o jogo não foi notificado quando %s, sem perder a mudança', async (_caso, falhar) => {
        falhar()
        const { status, body } = await pedir(ADMIN, 'PATCH', '/10', { name: 'Outronome' })
        expect(status).toBe(200)
        expect(body.game_synced).toBe(false)
        expect(user(PLAYER).name).toBe('Outronome')
    })
})

describe('exclusão', () => {
    it('exige o nome exato', async () => {
        expect((await pedir(ADMIN, 'DELETE', '/10', { confirm_name: 'jogador' })).status).toBe(400)
        expect(user(PLAYER)).toBeDefined()
    })

    it('recusa dono de clã', async () => {
        vi.mocked(prisma.clans.findUnique).mockResolvedValueOnce({ tag: 'ABC' } as any)
        expect((await pedir(ADMIN, 'DELETE', '/10', { confirm_name: 'Jogador' })).status).toBe(409)
        expect(user(PLAYER)).toBeDefined()
    })

    it('apaga a conta, registra quem fez e avisa o jogo', async () => {
        expect((await pedir(ADMIN, 'DELETE', '/10', { confirm_name: 'Jogador' })).status).toBe(200)
        expect(user(PLAYER)).toBeUndefined()
        expect(prisma.logs.create).toHaveBeenCalledWith({ data: expect.objectContaining({ from: ADMIN, to: ADMIN, action: 'web_delete' }) })
        expect(eventos()).toEqual([['api:account', { user_id: 10, changes: ['deleted'] }]])
    })
})
