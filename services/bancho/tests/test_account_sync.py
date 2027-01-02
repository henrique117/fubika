from __future__ import annotations

from collections.abc import AsyncIterator
from collections.abc import Iterator
from fnmatch import fnmatch
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import app.packets
import app.state
from app.api.domains import cho
from app.constants.gamemodes import GameMode
from app.constants.privileges import ClientPrivileges
from app.constants.privileges import Privileges
from app.objects.channel import Channel
from app.objects.player import ModeData
from app.objects.player import Player
from app.repositories import stats as stats_repo
from app.repositories import users as users_repo

NORMAL = Privileges.UNRESTRICTED | Privileges.VERIFIED


class Redis:
    """Os sorted sets do Redis, em memória."""

    def __init__(self) -> None:
        self.keys: dict[str, dict[str, float]] = {}

    async def scan_iter(self, match: str) -> AsyncIterator[str]:
        for key in list(self.keys):
            if fnmatch(key, match):
                yield key

    async def zrem(self, key: str, member: int) -> None:
        self.keys[key].pop(str(member), None)

    async def zadd(self, key: str, mapping: dict[str, float]) -> None:
        self.keys.setdefault(key, {}).update(mapping)


class World:
    def __init__(self) -> None:
        self.users: dict[int, dict[str, Any]] = {}
        self.stats: list[dict[str, Any]] = []
        self.redis = Redis()

    def add(self, id: int, name: str, priv: Privileges = NORMAL) -> Player:
        """Cria uma conta e a deixa online."""
        self.users[id] = {
            "id": id,
            "name": name,
            "priv": int(priv),
            "pw_bcrypt": "hash antigo",
            "country": "SP",
        }
        player = Player(
            id=id,
            name=name,
            priv=priv,
            pw_bcrypt=b"hash antigo",
            token=f"token-{id}",
        )
        player.stats[GameMode.VANILLA_OSU] = ModeData(
            tscore=0,
            rscore=0,
            pp=0,
            acc=0.0,
            plays=0,
            playtime=0,
            max_combo=0,
            total_hits=0,
            rank=0,
            grades={},
        )
        app.state.sessions.players.append(player)
        return player

    async def fetch_user(self, id: int, **_: Any) -> dict[str, Any] | None:
        return self.users.get(id)

    async def fetch_stats(self, player_id: int) -> list[dict[str, Any]]:
        return [row for row in self.stats if row["id"] == player_id]


@pytest.fixture
def world(monkeypatch: pytest.MonkeyPatch) -> Iterator[World]:
    world = World()
    monkeypatch.setattr(users_repo, "fetch_one", world.fetch_user)
    monkeypatch.setattr(stats_repo, "fetch_many", world.fetch_stats)
    monkeypatch.setattr(app.state.services, "redis", world.redis)
    sessions = app.state.sessions
    for collection in (sessions.players, sessions.api_keys, sessions.logout_messages):
        collection.clear()
    yield world
    for collection in (sessions.players, sessions.api_keys, sessions.logout_messages):
        collection.clear()


async def publish(user_id: int, *changes: str) -> None:
    await app.state.services.handle_account_event(
        {"user_id": user_id, "changes": list(changes)},
    )


def poll(token: str) -> bytes:
    """O que o cliente do osu! recebe na próxima requisição."""
    asgi_app = FastAPI()
    asgi_app.include_router(cho.router)
    response = TestClient(asgi_app).post(
        "/",
        headers={"osu-token": token, "user-agent": "osu!"},
    )
    return response.content


@pytest.mark.parametrize(
    ("change", "field", "value", "message"),
    [
        ("name", "name", "Novo Nome", "Seu nome agora é Novo Nome"),
        ("password", "pw_bcrypt", "hash novo", "Sua senha foi alterada"),
        ("privileges", "priv", 2, "Sua conta foi restrita"),
    ],
)
async def test_player_must_log_in_again(
    world: World,
    change: str,
    field: str,
    value: Any,
    message: str,
) -> None:
    player = world.add(3, "jogador")
    other = world.add(4, "outro")
    world.users[3][field] = value

    await publish(3, change)

    assert app.state.sessions.players == [other]
    assert not player.is_online
    assert other.dequeue() == app.packets.logout(3)

    content = poll("token-3")
    assert message.encode() in content
    assert content.endswith(app.packets.restart_server(0))
    # o aviso é entregue uma vez só
    assert message.encode() not in poll("token-3")


async def test_deleted_account_leaves_the_game(world: World) -> None:
    player = world.add(3, "jogador")
    app.state.sessions.api_keys.update({"dele": 3, "de outro": 4})
    world.redis.keys = {
        "bancho:leaderboard:0": {"3": 100, "4": 50},
        "bancho:leaderboard:0:RJ": {"3": 100},
        "outra:chave": {"3": 1},
    }
    del world.users[3]

    await publish(3, "deleted")

    assert list(app.state.sessions.players) == []
    assert player.restricted  # um score em andamento não o devolve ao ranking
    assert app.state.sessions.api_keys == {"de outro": 4}
    assert world.redis.keys == {
        "bancho:leaderboard:0": {"4": 50},
        "bancho:leaderboard:0:RJ": {},
        "outra:chave": {"3": 1},
    }


async def test_ranking_follows_ban_and_unban_while_offline(world: World) -> None:
    app.state.sessions.players.remove(world.add(3, "jogador"))
    world.stats = [
        {"id": 3, "mode": 0, "pp": 100, "plays": 5},
        {"id": 3, "mode": 1, "pp": 0, "plays": 0},
    ]
    ranked = {
        "bancho:leaderboard:0": {"3": 100},
        "bancho:leaderboard:0:SP": {"3": 100},
    }

    await publish(3, "privileges")
    assert world.redis.keys == ranked

    world.users[3]["priv"] = int(Privileges.VERIFIED)
    await publish(3, "privileges")
    assert not any(world.redis.keys.values())

    world.users[3]["priv"] = int(NORMAL)
    await publish(3, "privileges")
    assert world.redis.keys == ranked


async def test_role_change_keeps_the_player_online(world: World) -> None:
    staff = Channel("#staff", "", read_priv=Privileges.STAFF)
    player = world.add(3, "jogador", NORMAL | Privileges.MODERATOR)
    player.join_channel(staff)
    assert player.bancho_priv  # preenche o cache
    world.users[3]["priv"] = int(NORMAL)

    await publish(3, "privileges")

    assert player.is_online
    assert player.priv == NORMAL
    assert not player.bancho_priv & ClientPrivileges.MODERATOR
    assert player.channels == []


async def test_avatar_only_notifies(world: World) -> None:
    player = world.add(3, "jogador")

    await publish(3, "avatar")

    assert player.is_online
    assert player.dequeue() == app.packets.notification(
        "Sua foto de perfil foi alterada.",
    )


async def test_bot_is_never_disconnected(world: World) -> None:
    bot = Player(
        id=1,
        name="Bot",
        priv=Privileges.UNRESTRICTED,
        pw_bcrypt=None,
        token="bot",
        is_bot_client=True,
    )
    app.state.sessions.players.append(bot)

    await publish(1, "name")

    assert bot.is_online
