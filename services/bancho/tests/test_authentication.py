from __future__ import annotations

import hashlib
from collections.abc import Iterator
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import bcrypt
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import app.state
from app.api.domains import osu
from app.constants.privileges import Privileges
from app.objects.player import Player
from app.repositories import users as users_repo
from app.state.services import IPResolver
from app.utils import make_safe_name

PASSWORD = hashlib.md5(b"senha certa").hexdigest()
WRONG_PASSWORD = hashlib.md5(b"senha errada").hexdigest()


def hash_password(pw_md5: str) -> str:
    return bcrypt.hashpw(pw_md5.encode(), bcrypt.gensalt(4)).decode()


class Users:
    """Um banco de usuários em memória."""

    def __init__(self) -> None:
        self.rows: list[dict[str, Any]] = []

    def add(
        self,
        id: int,
        name: str,
        safe_name: str | None = None,
        pw_bcrypt: str | None = None,
    ) -> dict[str, Any]:
        row = {
            "id": id,
            "name": name,
            "safe_name": safe_name or make_safe_name(name),
            "priv": int(Privileges.UNRESTRICTED | Privileges.VERIFIED),
            "pw_bcrypt": pw_bcrypt or hash_password(PASSWORD),
            "country": "SP",
            "silence_end": 0,
            "donor_end": 0,
            "clan_id": 0,
            "clan_priv": 0,
            "api_key": None,
        }
        self.rows.append(row)
        return row

    async def fetch_one(
        self,
        id: int | None = None,
        name: str | None = None,
        email: str | None = None,
        fetch_all_fields: bool = False,
    ) -> dict[str, Any] | None:
        for row in self.rows:
            if id is not None and row["id"] != id:
                continue
            if name is not None and row["safe_name"] != make_safe_name(name):
                continue
            return row
        return None


@pytest.fixture
def users(monkeypatch: pytest.MonkeyPatch) -> Iterator[Users]:
    users = Users()
    monkeypatch.setattr(users_repo, "fetch_one", users.fetch_one)
    app.state.cache.bcrypt.clear()
    app.state.sessions.players.clear()
    yield users
    app.state.cache.bcrypt.clear()
    app.state.sessions.players.clear()


def log_in(row: dict[str, Any]) -> Player:
    player = Player(
        id=row["id"],
        name=row["name"],
        priv=Privileges(row["priv"]),
        pw_bcrypt=row["pw_bcrypt"].encode(),
        token=Player.generate_token(),
    )
    app.state.sessions.players.append(player)
    return player


async def test_correct_password_works_with_a_cold_cache(users: Users) -> None:
    # é o estado logo após um restart do servidor
    users.add(3, "jogador")

    player = await osu.authenticate_player("jogador", PASSWORD)

    assert player is not None and player.id == 3


@pytest.mark.parametrize("online", [True, False])
@pytest.mark.parametrize("warm_cache", [True, False])
async def test_wrong_password_is_refused(
    users: Users,
    online: bool,
    warm_cache: bool,
) -> None:
    row = users.add(3, "jogador")
    if online:
        log_in(row)
    if warm_cache:
        app.state.cache.bcrypt[row["pw_bcrypt"].encode()] = PASSWORD.encode()

    assert await osu.authenticate_player("jogador", WRONG_PASSWORD) is None


@pytest.mark.parametrize(
    ("name", "safe_name", "sent_name"),
    [
        ("Um Nome", "um_nome", "Um Nome"),
        ("Um Nome", "um_nome", "um_nome"),
        ("Um Nome", "um_nome", "Um%20Nome"),
        ("Um Nome", "um_nome", "Um+Nome"),
        ("Um_Nome", "um_nome", "Um_Nome"),
        ("[clan] x", "[clan]_x", "[clan] x"),
        ("_nome_", "_nome_", "_nome_"),
        # o site remove os espaços das pontas só do safe_name
        (" nome", "nome", "nome"),
        (" nome", "nome", " nome"),
        ("nome ", "nome", "nome"),
        ("nome ", "nome", "nome "),
        # contas criadas fora do site mantêm o espaço no safe_name
        (" nome", "_nome", "nome"),
        (" nome", "_nome", " nome"),
    ],
)
async def test_session_is_found_for_unusual_names(
    users: Users,
    name: str,
    safe_name: str,
    sent_name: str,
) -> None:
    online_player = log_in(users.add(3, name, safe_name))

    player = await osu.authenticate_player(sent_name, PASSWORD, sql=False)

    assert player is online_player


async def test_exact_name_wins_when_similar_names_share_a_password(
    users: Users,
) -> None:
    log_in(users.add(3, "nome"))
    log_in(users.add(4, "_nome"))

    for name, user_id in (("nome", 3), ("_nome", 4), (" nome", 4)):
        player = await osu.authenticate_player(name, PASSWORD)
        assert player is not None and player.id == user_id


async def test_offline_player_has_no_session(users: Users) -> None:
    users.add(3, "jogador")

    assert await osu.authenticate_player("jogador", PASSWORD, sql=False) is None


async def test_bot_account_cannot_be_used(users: Users) -> None:
    row = users.add(1, "Fubika", pw_bcrypt="placeholder_hash")
    bot = log_in(row)
    bot.pw_bcrypt = None

    assert await osu.authenticate_player("Fubika", "placeholder_hash") is None


MD5 = "0" * 32
PROTECTED_ENDPOINTS = [
    ("GET", "osu-getfriends.php", "u", "h", {}),
    ("GET", "osu-getfavourites.php", "u", "h", {}),
    ("GET", "osu-addfavourite.php", "u", "h", {"a": 1}),
    ("GET", "lastfm.php", "us", "ha", {"action": "np", "b": "a1"}),
    ("GET", "osu-search.php", "u", "h", {"r": 4, "q": "x", "m": 0, "p": 0}),
    ("GET", "osu-search-set.php", "u", "h", {"s": 1}),
    ("GET", "osu-getreplay.php", "u", "h", {"m": 0, "c": 1}),
    ("GET", "osu-rate.php", "u", "p", {"c": MD5}),
    ("GET", "osu-markasread.php", "u", "h", {"channel": "x"}),
    ("GET", "bancho_connect.php", "u", "h", {"v": "x"}),
    (
        "GET",
        "osu-osz2-getscores.php",
        "us",
        "ha",
        {
            "s": 0, "vv": 4, "v": 1, "c": MD5, "f": "x", "m": 0,
            "i": 1, "mods": 0, "h": "", "a": 0,
        },
    ),
    ("POST", "osu-getbeatmapinfo.php", "u", "h", {}),
    ("POST", "osu-screenshot.php", "u", "p", {"v": 1}),
    (
        "POST",
        "osu-comment.php",
        "u",
        "p",
        {"b": 1, "s": 1, "r": 1, "m": 0, "a": "get"},
    ),
]


@pytest.fixture
def client() -> TestClient:
    asgi_app = FastAPI()
    asgi_app.include_router(osu.router)
    return TestClient(asgi_app)


@pytest.mark.parametrize(
    ("method", "path", "user_param", "password_param", "params"),
    PROTECTED_ENDPOINTS,
    ids=[endpoint[1] for endpoint in PROTECTED_ENDPOINTS],
)
def test_endpoints_refuse_a_wrong_password(
    users: Users,
    client: TestClient,
    method: str,
    path: str,
    user_param: str,
    password_param: str,
    params: dict[str, Any],
) -> None:
    log_in(users.add(3, "jogador"))

    def request(credentials: dict[str, str]) -> int:
        kwargs: dict[str, Any] = {"params": params | credentials}
        if path == "osu-getbeatmapinfo.php":
            kwargs["json"] = {"Filenames": [], "Ids": []}
        elif method == "POST":
            kwargs = {"data": params | credentials}
            if path == "osu-screenshot.php":
                kwargs["files"] = {"ss": ("ss", b"x")}
        return client.request(method, f"/web/{path}", **kwargs).status_code

    assert request({user_param: "jogador", password_param: WRONG_PASSWORD}) == 401
    # só o nome, sem senha
    assert request({user_param: "jogador"}) == 422


def submit_score(client: TestClient, username: str, pw_md5: str) -> bytes:
    # a descriptografia é substituída na fixture; o resto é o formulário real
    response = client.post(
        "/web/osu-submit-modular-selector.php",
        headers={"token": "x"},
        data={
            "x": "0", "ft": "0", "fs": "x", "bmk": MD5, "iv": "x", "c1": "a|b",
            "st": "0", "pass": pw_md5, "osuver": "20260101", "s": "x",
            "score": username,
        },
        files={"score": ("replay", b"x" * 30)},
    )
    assert response.status_code == 200
    return response.content


@pytest.fixture
def accepted_scores(monkeypatch: pytest.MonkeyPatch) -> list[Player]:
    """Jogadores a quem um score chegou a ser atribuído."""
    accepted: list[Player] = []

    def decrypt(
        score_data_b64: bytes,
        client_hash_b64: bytes,
        iv_b64: bytes,
        osu_version: str,
    ) -> tuple[list[str], str]:
        return [MD5, score_data_b64.decode()], ""

    async def refuse_as_duplicate(*args: Any) -> bool:
        return True

    def from_submission(data: list[str]) -> Any:
        class FakeScore(SimpleNamespace):
            def __setattr__(self, name: str, value: Any) -> None:
                if name == "player":
                    accepted.append(value)
                super().__setattr__(name, value)

        return FakeScore(client_checksum="x", mode=0)

    monkeypatch.setattr(osu.encryption, "decrypt_score_aes_data", decrypt)
    monkeypatch.setattr(osu.Beatmap, "from_md5", AsyncMock())
    monkeypatch.setattr(osu.Score, "from_submission", from_submission)
    monkeypatch.setattr(app.state.services.database, "fetch_one", refuse_as_duplicate)
    monkeypatch.setattr(app.state.services, "log_strange_occurrence", AsyncMock())
    monkeypatch.setattr(Player, "update_latest_activity_soon", lambda self: None)
    return accepted


def test_score_requires_the_players_password(
    users: Users,
    client: TestClient,
    accepted_scores: list[Player],
) -> None:
    player = log_in(users.add(3, "jogador"))

    assert submit_score(client, "jogador", WRONG_PASSWORD) == b""
    assert accepted_scores == []

    assert submit_score(client, "jogador", PASSWORD) == b"error: no"
    assert accepted_scores == [player]


def test_score_accepts_the_supporter_suffix(
    users: Users,
    client: TestClient,
    accepted_scores: list[Player],
) -> None:
    player = log_in(users.add(3, "Um Nome"))

    submit_score(client, "Um Nome ", PASSWORD)

    assert accepted_scores == [player]


def test_score_without_a_session_is_left_for_the_client_to_retry(
    users: Users,
    client: TestClient,
    accepted_scores: list[Player],
) -> None:
    users.add(3, "jogador")

    assert submit_score(client, "jogador", PASSWORD) == b""
    assert accepted_scores == []


def test_client_cannot_choose_its_own_ip() -> None:
    headers = {
        "CF-Connecting-IP": "1.1.1.1",
        "X-Forwarded-For": "2.2.2.2, 3.3.3.3",
        "X-Real-IP": "200.1.2.3",
    }

    assert str(IPResolver().get_ip(headers)) == "200.1.2.3"
    del headers["X-Real-IP"]
    assert str(IPResolver().get_ip(headers)) == "127.0.0.1"
