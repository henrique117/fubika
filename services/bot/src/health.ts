import http from 'http'
import { Client, Status } from 'discord.js'

const PORTA = 3001

/*
 * client.isReady() continua true depois que a conexão cai: só o estado de cada
 * shard mostra se o bot está de fato ligado ao Discord agora.
 */
function conectadoAoDiscord(client: Client): boolean {
    return client.isReady() && client.ws.shards.every(shard => shard.status === Status.Ready)
}

/*
 * Consultado pelo HEALTHCHECK do Dockerfile. Escuta só em loopback: não é
 * acessível de fora do container.
 */
export function iniciarHealthServer(client: Client): void {
    const server = http.createServer((_req, res) => {
        const ok = conectadoAoDiscord(client)
        res.writeHead(ok ? 200 : 503, { 'Content-Type': 'text/plain' })
        res.end(ok ? 'ok' : 'sem conexão com o Discord')
    })

    // Em dev a porta pode estar ocupada na máquina: o bot funciona sem ela.
    server.on('error', err => console.warn(`[health] servidor de health check indisponível: ${err.message}`))
    server.listen(PORTA, '127.0.0.1')
}
