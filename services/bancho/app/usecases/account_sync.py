"""Aplica no jogo as mudanças de conta feitas fora do bancho (API e painel admin).

O evento só diz qual conta mudou. Os dados são sempre relidos do banco, então
um evento repetido ou fora de ordem não causa problema.
"""

from __future__ import annotations

from collections.abc import Collection

import app.packets
import app.state
from app.constants.privileges import ClientPrivileges
from app.constants.privileges import Privileges
from app.logging import Ansi
from app.logging import log
from app.objects.player import Player
from app.repositories import stats as stats_repo
from app.repositories import users as users_repo
from app.repositories.users import User


async def sync_account(user_id: int, changes: Collection[str]) -> None:
    """Reflete no jogo o estado atual da conta no banco."""
    user = await sync_sessions(user_id)

    if user is None:
        for api_key, owner_id in list(app.state.sessions.api_keys.items()):
            if owner_id == user_id:
                del app.state.sessions.api_keys[api_key]

    if user is None or "privileges" in changes:
        await _sync_leaderboards(user_id, user)

    if "avatar" in changes:
        # o arquivo é servido direto pelo Caddy; aqui só resta avisar o jogador.
        for player in _sessions_of(user_id):
            player.enqueue(
                app.packets.notification("Sua foto de perfil foi alterada."),
            )

    log(f"Conta {user_id} sincronizada ({', '.join(changes)}).", Ansi.LCYAN)


async def sync_sessions(user_id: int) -> User | None:
    """Atualiza as sessões abertas da conta e retorna a conta, se existir."""
    user = await users_repo.fetch_one(id=user_id, fetch_all_fields=True)

    for player in _sessions_of(user_id):
        _sync_session(player, user)

    return user


def _sessions_of(user_id: int) -> list[Player]:
    # clientes de torneio permitem mais de uma sessão por conta.
    return [
        player
        for player in app.state.sessions.players
        if player.id == user_id and not player.is_bot_client
    ]


def _sync_session(player: Player, user: User | None) -> None:
    if user is None:
        _disconnect(player, Privileges(0), "Sua conta foi excluída.")
        return

    priv = Privileges(user["priv"])
    reasons = []

    if player.priv & Privileges.UNRESTRICTED != priv & Privileges.UNRESTRICTED:
        if priv & Privileges.UNRESTRICTED:
            reasons.append("Sua conta não está mais restrita.")
        else:
            reasons.append("Sua conta foi restrita.")

    # o cliente guarda o nome e a senha do login e os envia a cada score, então
    # precisa entrar de novo quando um deles muda.
    if player.name != user["name"]:
        reasons.append(f"Seu nome agora é {user['name']}. Use-o para entrar de novo.")

    if player.pw_bcrypt != user["pw_bcrypt"].encode():
        reasons.append("Sua senha foi alterada. Entre de novo com a nova senha.")

    if reasons:
        _disconnect(player, priv, "\n".join(reasons))
    elif player.priv != priv:
        _set_privileges(player, priv)
        # igual ao login: todos têm os recursos de supporter no próprio cliente.
        player.enqueue(
            app.packets.bancho_privileges(
                player.bancho_priv | ClientPrivileges.SUPPORTER,
            ),
        )
        for channel in list(player.channels):
            if not channel.can_read(priv):
                player.leave_channel(channel)

        if not player.restricted:
            app.state.sessions.players.enqueue(app.packets.user_presence(player))


def _disconnect(player: Player, priv: Privileges, message: str) -> None:
    """Encerra a sessão; o cliente recebe `message` na próxima requisição."""
    app.state.sessions.logout_messages[player.token] = message

    # o logout só é anunciado aos outros se o jogador ainda não estiver restrito,
    # por isso os privilégios mudam depois. Eles precisam mudar mesmo com a sessão
    # encerrada: um score em andamento não pode devolver o jogador ao ranking.
    player.logout()
    _set_privileges(player, priv)


def _set_privileges(player: Player, priv: Privileges) -> None:
    player.priv = priv
    vars(player).pop("bancho_priv", None)  # wipe cached_property


async def _sync_leaderboards(user_id: int, user: User | None) -> None:
    redis = app.state.services.redis

    if user is None or not user["priv"] & Privileges.UNRESTRICTED:
        # todas as chaves, e não só a do estado atual: o jogador pode ter
        # pontuado em outros estados.
        async for key in redis.scan_iter(match="bancho:leaderboard:*"):
            await redis.zrem(key, user_id)
        return

    country = user["country"].upper()

    for stats in await stats_repo.fetch_many(player_id=user_id):
        if not stats["plays"]:
            continue

        entry = {str(user_id): stats["pp"]}
        await redis.zadd(f"bancho:leaderboard:{stats['mode']}", entry)
        if country in app.state.services.country_codes:
            await redis.zadd(f"bancho:leaderboard:{stats['mode']}:{country}", entry)
