#!/usr/bin/env bash
# ==============================================================================
# Converte os dados do Redis da stack antiga (dump.rdb) para AOF — uso ÚNICO
# ==============================================================================
#
# A stack atual roda o Redis com `--appendonly yes`. Ligado assim sobre uma pasta
# que só tem dump.rdb, o Redis 7 IGNORA o dump e começa vazio. As posições do
# ranking (bancho:leaderboard:*) só existem no Redis: sem elas, todo jogador
# aparece sem posição até enviar um score novo.
#
#   infra/scripts/redis-para-aof.sh [PASTA]     (padrão: volumes/redis)
#
# Rode com o Redis parado. Não faz nada se a pasta já estiver em AOF.
# ==============================================================================
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
. "$ROOT/infra/scripts/lib.sh"

PASTA="${1:-$ROOT/volumes/redis}"
IMAGEM=redis:7.2-alpine
NOME="fubika_redis_aof_$$"

[ -d "$PASTA" ] || {
    erro "a pasta $PASTA não existe"
    exit 1
}
PASTA="$(cd -- "$PASTA" && pwd)"

# A pasta é do uid do Redis: quem lê é um container, para não exigir sudo.
na_pasta() { docker run --rm -v "$PASTA:/data" "$IMAGEM" sh -c "$1"; }

if na_pasta '[ -d /data/appendonlydir ]'; then
    ok "Redis já está em AOF: nada a fazer"
    exit 0
fi
if ! na_pasta '[ -s /data/dump.rdb ]'; then
    aviso "não há dump.rdb em $PASTA: o Redis vai começar vazio"
    exit 0
fi

trap 'docker rm -f "$NOME" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$NOME" --network none -v "$PASTA:/data" "$IMAGEM" >/dev/null

cli() { docker exec "$NOME" redis-cli "$@"; }
esperar() { # esperar "descrição" comando...
    local descricao="$1"
    shift
    for _ in $(seq 60); do
        if "$@"; then return 0; fi
        sleep 1
    done
    erro "tempo esgotado: $descricao"
    docker logs --tail 20 "$NOME" >&2
    exit 1
}
pronto() { [ "$(cli ping 2>/dev/null)" = PONG ]; }
convertido() {
    local estado
    estado="$(cli info persistence | tr -d '\r')"
    grep -qx 'aof_enabled:1' <<<"$estado" &&
        grep -qx 'aof_rewrite_in_progress:0' <<<"$estado" &&
        grep -qx 'aof_rewrite_scheduled:0' <<<"$estado" &&
        grep -qx 'aof_last_bgrewrite_status:ok' <<<"$estado"
}

esperar "o Redis não carregou o dump.rdb" pronto
antes="$(cli dbsize)"
cli config set appendonly yes >/dev/null
esperar "a conversão para AOF não terminou" convertido
docker stop "$NOME" >/dev/null
na_pasta '[ -d /data/appendonlydir ]' || {
    erro "a pasta appendonlydir não foi criada"
    exit 1
}
ok "Redis convertido para AOF com $antes chave(s)"
