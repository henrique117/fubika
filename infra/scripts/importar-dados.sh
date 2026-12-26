#!/usr/bin/env bash
# ==============================================================================
# Carrega em um servidor NOVO o arquivo gerado por exportar-dados.sh.
# ==============================================================================
#
#   infra/scripts/importar-dados.sh fubika-dados-AAAAMMDD-HHMM.tar
#
# Roda na pasta do deploy, com o .env já preenchido e a aplicação ainda parada.
# Recusa-se a rodar se o banco já tiver tabelas: nunca sobrescreve dados. Para
# repetir depois de um ensaio, veja infra/README.md, "Mudar de servidor".
# ==============================================================================
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
. "$ROOT/infra/scripts/lib.sh"

[ "$#" -eq 1 ] && [ -f "$1" ] || {
    erro "uso: $0 ARQUIVO.tar"
    exit 1
}
ARQUIVO="$(cd -- "$(dirname -- "$1")" && pwd)/$(basename -- "$1")"
exigir_env_file
cd "$ROOT"

if [ -f "$ARQUIVO.sha256" ]; then
    (cd "$(dirname "$ARQUIVO")" && sha256sum --quiet -c "$(basename "$ARQUIVO").sha256") || {
        erro "o arquivo chegou corrompido: copie de novo"
        exit 1
    }
else
    aviso "sem o .sha256 ao lado: a integridade da cópia não foi conferida"
fi

for s in bancho api bot; do
    [ -z "$(docker compose ps -q "$s" 2>/dev/null)" ] || {
        erro "$s já está no ar neste servidor: importe antes do primeiro deploy"
        exit 1
    }
done

info "subindo só o MySQL..."
docker compose up -d --wait --wait-timeout 180 mysql
mysql_root() {
    docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root -N -B "$MYSQL_DATABASE"'
}
# No primeiro boot o MySQL responde ao health check antes de terminar a criação.
for _ in $(seq 30); do
    if tabelas="$(mysql_root <<<'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()' 2>/dev/null)"; then break; fi
    sleep 2
done
[ -n "${tabelas:-}" ] || {
    erro "não consegui entrar no MySQL: confira DB_ROOT_PASS e DB_NAME no .env"
    exit 1
}
[ "$tabelas" -eq 0 ] || {
    erro "o banco já tem $tabelas tabela(s). Nada foi alterado."
    exit 1
}

TMP="$(mktemp -d "$ROOT/.importando.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
tar -C "$TMP" --no-same-owner -xf "$ARQUIVO"

info "carregando o banco..."
zcat "$TMP/banco.sql.gz" | mysql_root

info "copiando os arquivos..."
mkdir -p volumes/redis backups
for origem in "$TMP"/volumes/*/; do
    [ -d "$origem" ] || continue
    pasta="$(basename "$origem")"
    mkdir -p "volumes/$pasta"
    cp -R "$origem." "volumes/$pasta/"
done

info "convertendo o Redis..."
docker compose stop redis >/dev/null 2>&1 || true
docker run --rm -v "$ROOT/volumes/redis:/data" -v "$TMP/dump.rdb:/dump.rdb:ro" redis:7.2-alpine \
    sh -c '[ ! -e /data/appendonlydir ] && cp /dump.rdb /data/dump.rdb && chown redis:redis /data /data/dump.rdb' || {
    erro "volumes/redis já tem dados: esvazie a pasta e rode redis-para-aof.sh"
    exit 1
}
"$ROOT/infra/scripts/redis-para-aof.sh"

mysql_root <<'SQL' | while IFS=$'\t' read -r tabela total; do info "$tabela: $total"; done
SELECT 'users', COUNT(*) FROM users UNION ALL
SELECT 'scores', COUNT(*) FROM scores UNION ALL
SELECT 'stats', COUNT(*) FROM stats UNION ALL
SELECT 'maps', COUNT(*) FROM maps;
SQL
ok "dados carregados. Próximo passo: infra/scripts/baseline.sh"
