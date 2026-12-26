#!/usr/bin/env bash
# ==============================================================================
# Exporta os dados da stack ANTIGA (containers fubika_*) para levar a outro
# servidor. Roda no servidor antigo.
# ==============================================================================
#
#   sudo infra/scripts/exportar-dados.sh RAIZ_ANTIGA PASTA_SAIDA            ensaio
#   sudo infra/scripts/exportar-dados.sh RAIZ_ANTIGA PASTA_SAIDA --parar    valendo
#
# RAIZ_ANTIGA é a pasta que contém volumes/. Sem --parar nada sai do ar, e a cópia
# serve para ensaio. Com --parar, bancho, API e bot são parados antes da cópia e
# FICAM parados, para nenhum score novo se perder. Nada é apagado nem alterado.
#
# Gera um único fubika-dados-AAAAMMDD-HHMM.tar (contém senhas com hash e e-mails
# dos jogadores: apague as cópias depois da mudança).
# ==============================================================================
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
. "$ROOT/infra/scripts/lib.sh"

PARAR=0
if [ "$#" -lt 2 ] || [ "$#" -gt 3 ] || { [ "$#" -eq 3 ] && [ "$3" != --parar ]; }; then
    erro "uso: $0 RAIZ_ANTIGA PASTA_SAIDA [--parar]"
    exit 1
fi
[ "$#" -eq 3 ] && PARAR=1
ANTIGA="$(cd -- "$1" && pwd)"
[ -d "$ANTIGA/volumes" ] || {
    erro "$ANTIGA não contém a pasta volumes/"
    exit 1
}
umask 077
mkdir -p "$2"
SAIDA="$(cd -- "$2" && pwd)"

[ -n "$(docker ps -q --filter 'name=^/?fubika_mysql$')" ] || {
    erro "o container fubika_mysql não está no ar neste servidor"
    exit 1
}

PASTAS=()
for pasta in avatars replays maps assets; do
    if [ -d "$ANTIGA/volumes/$pasta" ]; then
        PASTAS+=("volumes/$pasta")
    else
        aviso "volumes/$pasta não existe: ficou de fora"
    fi
done

# Disco cheio derrubaria o MySQL que está no ar: só começa se couber tudo com
# 1 GB de sobra. O tamanho do datadir é um teto folgado para o dump.
precisa_kb="$( (cd "$ANTIGA" && du -skc volumes/mysql "${PASTAS[@]}") | tail -n 1 | cut -f1)"
precisa_kb=$((precisa_kb + 1048576))
livre_kb="$(df -Pk "$SAIDA" | awk 'NR == 2 { print $4 }')"
info "espaço: até $((precisa_kb / 1024)) MB necessários, $((livre_kb / 1024)) MB livres"
[ "$livre_kb" -gt "$precisa_kb" ] || {
    erro "não há espaço livre suficiente em $SAIDA. Nada foi copiado."
    exit 1
}

TMP="$(mktemp -d "$SAIDA/.exportando.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

if [ "$PARAR" -eq 1 ]; then
    aviso "bancho, API e bot vão parar agora e não voltam sozinhos"
    read -r -p "Digite PARAR para continuar: " resposta
    [ "$resposta" = PARAR ] || {
        erro "cancelado: nada foi parado"
        exit 1
    }
    for c in fubika_bot fubika_bancho fubika_api; do
        if [ -n "$(docker ps -q --filter "name=^/?$c\$")" ]; then docker stop "$c" >/dev/null; fi
    done
    ok "nada mais escreve no banco"
fi

info "copiando o banco..."
# A senha é lida do ambiente do próprio container: não passa pela linha de comando.
no_mysql() { docker exec -i fubika_mysql sh -c "MYSQL_PWD=\"\$MYSQL_ROOT_PASSWORD\" exec $1"; }
no_mysql 'mysqldump -u root --single-transaction --quick --routines --no-tablespaces "$MYSQL_DATABASE"' |
    gzip >"$TMP/banco.sql.gz"
# O mysqldump só escreve esta linha se chegou ao fim.
[[ "$(zcat "$TMP/banco.sql.gz" | tail -n 1)" == '-- Dump completed'* ]] || {
    erro "o dump do banco está incompleto"
    exit 1
}

info "copiando o Redis (posições do ranking)..."
if [ -n "$(docker ps -q --filter 'name=^/?fubika_redis$')" ]; then
    senha="$(docker inspect -f '{{range .Config.Cmd}}{{println .}}{{end}}' fubika_redis |
        sed -n 's/.*--requirepass "\([^"]*\)".*/\1/p' | head -n 1)"
    REDISCLI_AUTH="$senha" docker exec -e REDISCLI_AUTH fubika_redis redis-cli --rdb /tmp/fubika.rdb >/dev/null
    docker cp -q fubika_redis:/tmp/fubika.rdb "$TMP/dump.rdb"
    docker exec fubika_redis rm -f /tmp/fubika.rdb
else
    aviso "fubika_redis não está no ar: usando o último dump.rdb do disco"
    cp "$ANTIGA/volumes/redis/dump.rdb" "$TMP/dump.rdb"
fi

info "copiando os arquivos..."
mkdir -p "$TMP/volumes"
# Na stack antiga as screenshots viviam só dentro do container do bancho.
if ! docker cp -q fubika_bancho:/srv/root/.data/ss "$TMP/volumes/screenshots" 2>/dev/null; then
    aviso "sem screenshots no container do bancho"
fi

ARQUIVO="$SAIDA/fubika-dados-$(date +%Y%m%d-%H%M).tar"
# Direto da origem, sem cópia intermediária. O tar sai com 1 quando um arquivo muda
# durante a leitura, o que é esperado com o servidor no ar; 2 ou mais é erro.
rc=0
tar -cf "$ARQUIVO" -C "$TMP" . -C "$ANTIGA" "${PASTAS[@]}" || rc=$?
if [ "$rc" -gt 1 ] || { [ "$rc" -eq 1 ] && [ "$PARAR" -eq 1 ]; }; then
    rm -f "$ARQUIVO"
    erro "a cópia dos arquivos falhou"
    exit 1
fi
(cd "$SAIDA" && sha256sum "$(basename "$ARQUIVO")") >"$ARQUIVO.sha256"
if [ -n "${SUDO_UID:-}" ]; then chown "$SUDO_UID:${SUDO_GID:-$SUDO_UID}" "$ARQUIVO" "$ARQUIVO.sha256"; fi
ok "pronto: $ARQUIVO ($(du -h "$ARQUIVO" | cut -f1))"
[ "$PARAR" -eq 1 ] || aviso "cópia de ENSAIO: o servidor continua no ar e recebendo scores"
