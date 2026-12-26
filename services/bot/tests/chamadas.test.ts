import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { AddressInfo } from 'node:net'

/*
 * API do Fubika e Groq de mentira, em HTTP de verdade: os testes conferem o que o
 * bot envia e o que ele mostra para cada resposta.
 */
interface Pedido { method: string, url: string, headers: http.IncomingHttpHeaders, body: string }

let pedidos: Pedido[] = []
let responder: (pedido: Pedido) => { status?: number, body: unknown }

const server = http.createServer((req, res) => {
    const partes: Buffer[] = []
    req.on('data', parte => partes.push(parte))
    req.on('end', () => {
        const pedido = { method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(partes).toString() }
        pedidos.push(pedido)
        const { status = 200, body } = responder(pedido)
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
    })
})

type Modulos = ReturnType<typeof carregar>
let m: Modulos

// require, e não import(): no Node 20 o import() criaria uma segunda cópia dos módulos.
function carregar() {
    const recent = require('../src/services/logic/recent.logic') as typeof import('../src/services/logic/recent.logic')
    const user = require('../src/services/logic/userProfile.logic') as typeof import('../src/services/logic/userProfile.logic')
    const compare = require('../src/services/logic/compare.logic') as typeof import('../src/services/logic/compare.logic')
    const avatar = require('../src/services/logic/changeAvatar.logic') as typeof import('../src/services/logic/changeAvatar.logic')
    const invite = require('../src/services/logic/sendInvite.logic') as typeof import('../src/services/logic/sendInvite.logic')
    const apiKey = require('../src/services/logic/generateApiKey.logic') as typeof import('../src/services/logic/generateApiKey.logic')
    const tools = require('../src/services/mcp-tools') as typeof import('../src/services/mcp-tools')
    const groq = require('../src/services/llm/groq.service') as typeof import('../src/services/llm/groq.service')
    const llm = require('../src/config/llm.config') as typeof import('../src/config/llm.config')
    return { ...recent, ...user, ...compare, ...avatar, ...invite, ...apiKey, ...tools, ...groq, ...llm }
}

let base: string

before(async () => {
    await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    // Lidas uma vez, no import dos módulos.
    Object.assign(process.env, { API_URL: base, API_KEY: 'chave-do-bot', PUBLIC_DOMAIN: 'fubika.test', GROQ_API_KEY: 'g' })
    m = carregar()
    m.groqClient.baseURL = `${base}/groq`
})

after(() => { server.close(); server.closeAllConnections() })
beforeEach(() => { pedidos = [] })

const EU = '400000000000000004'
const player = { id: 4, name: 'Joao', pfp: 'http://127.0.0.1:1/4', pp: 1, acc: 1, rank: 1, top_200: [] }
const erro = (status: number, error: string, message: string) => () => ({ status, body: { error, message } })

test('/recent pede à API scores suficientes para o index', async () => {
    const scores = Array.from({ length: 20 }, (_, i) => ({ id: i + 1 }))
    responder = p => ({ body: p.url.includes('/recent') ? scores : player })

    const result = await m.executeRecent(null, EU, 20)

    assert.equal(result.score.id, 20)
    assert.ok(pedidos.some(p => p.url === `/api/v1/user/${EU}/recent?limit=20`))
    assert.ok(pedidos.every(p => p.headers['x-api-key'] === 'chave-do-bot'))
})

test('/recent recusa index fora do que a API aceita, sem chamá-la', async () => {
    for (const index of [0, 101, 1.5]) {
        assert.equal((await m.executeRecent(null, EU, index)).success, false)
    }
    assert.equal(pedidos.length, 0)
})

test('menção vira Discord ID e nick com espaços vai inteiro', async () => {
    responder = () => ({ body: player })

    await m.executeUserProfile(`<@${EU}>`, '1')
    await m.executeUserProfile(`{@user:${EU}}`, '1')
    await m.executeUserProfile('Joao Da Silva', '1')

    assert.deepEqual(pedidos.map(p => p.url), [
        `/api/v1/user/${EU}`, `/api/v1/user/${EU}`, '/api/v1/user/Joao%20Da%20Silva'
    ])
})

test('404 de jogador diz quem não foi encontrado', async () => {
    responder = erro(404, 'Not Found', 'Usuário não encontrado.')

    assert.match((await m.executeUserProfile('fulano', EU)).error!, /`fulano` não encontrado/)
    assert.match((await m.executeUserProfile(null, EU)).error!, /osu-link/)
})

test('/compare distingue jogador inexistente de mapa inexistente', async () => {
    responder = p => p.url.includes('/user/') ? erro(404, 'Not Found', 'x')() : { body: {} }
    assert.match((await m.executeCompare('75', 'fulano', EU)).error!, /Player/)

    responder = p => p.url.includes('/beatmap/') ? erro(404, 'Not Found', 'x')() : { body: player }
    assert.match((await m.executeCompare('75', 'fulano', EU)).error!, /Beatmap/)
})

test('mostra a mensagem da API, não o nome do status', async () => {
    responder = erro(403, 'Forbidden', 'Apenas administradores podem criar convites.')
    assert.equal((await m.executeSendInvite(EU)).error, 'Apenas administradores podem criar convites.')
})

test('401 aponta a chave do bot, e não quem usou o comando', async () => {
    responder = erro(401, 'Unauthorized', 'API Key inválida.')
    assert.match((await m.executeSendInvite(EU)).error!, /bot está sem acesso/)
})

test('/generate-api-key envia os ids como texto', async () => {
    responder = () => ({ status: 201, body: { key: 'k' } })
    await m.executeGenerateApiKey(EU, 'app')
    assert.deepEqual(JSON.parse(pedidos[0]!.body), { id_req: EU, id_target: EU, name: 'app' })
})

test('/change-avatar envia multipart com o Discord ID antes do arquivo', async () => {
    responder = () => ({ body: {} })
    const result = await m.executeChangeAvatar(EU, `${base}/imagem`, 'image/jpeg')

    assert.equal(result.success, true)
    const envio = pedidos.at(-1)!
    assert.match(envio.headers['content-type']!, /^multipart\/form-data; boundary=/)
    assert.ok(envio.body.indexOf('name="discord_id"') < envio.body.indexOf('name="avatar"'))
    assert.match(envio.body, /Content-Type: image\/jpeg/)
})

test('ferramentas da IA recebem os parâmetros que o modelo mandou', async () => {
    responder = p => ({ body: p.url.includes('ranking') ? [] : { beatmap_id: 75, title: 't', diff: 'd', star_rating: 1, thumbnail: '', scores: [] } })

    assert.equal((await m.executeTool('ranking', { gamemode: '3' }, EU)).success, true)
    assert.equal((await m.executeTool('leaderboard', { beatmapId: 'https://osu.ppy.sh/beatmapsets/1#osu/75' }, EU)).success, true)
    assert.equal((await m.executeTool('help', null, EU)).success, true)
    assert.deepEqual(pedidos.map(p => p.url), ['/api/v1/ranking/global?mode=3', '/api/v1/beatmap/75'])
})

test('IA: refaz uma chamada de ferramenta inválida e não vaza o erro da Groq', async () => {
    const service = new m.GroqService()
    responder = () => pedidos.length === 1
        ? { status: 400, body: { error: { message: 'x', code: 'tool_use_failed' } } }
        : { body: { choices: [{ message: { content: 'Oi!' } }] } }

    assert.deepEqual(await service.processMessage('oi', m.allTools, 'joao'), { directResponse: 'Oi!' })
    assert.match(JSON.parse(pedidos[0]!.body).messages[0].content, /conversando com: joao/)

    responder = () => ({ status: 404, body: { error: { message: 'model gone', code: 'model_not_found' } } })
    assert.match((await service.processMessage('oi', m.allTools)).error!, /comandos continuam funcionando/)
})
