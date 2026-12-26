from __future__ import annotations

import asyncio
import hmac

import bcrypt

import app.state.cache


async def verify_password(pw_md5: bytes, pw_bcrypt: bytes) -> bool:
    """Check a password's md5 against its bcrypt hash.

    Successful checks are kept in an in-memory cache, as bcrypt is slow by
    design. The cache starts empty whenever the server restarts, so a missing
    entry means the password must be checked, not that it's wrong.
    """
    cached_pw_md5 = app.state.cache.bcrypt.get(pw_bcrypt)
    if cached_pw_md5 is not None:  # ~0.01 ms
        return hmac.compare_digest(pw_md5, cached_pw_md5)

    try:  # ~200ms, so keep it out of the event loop
        is_correct = await asyncio.to_thread(bcrypt.checkpw, pw_md5, pw_bcrypt)
    except ValueError:
        # not a bcrypt hash; this account (e.g. the bot) can't be logged into
        return False

    if is_correct:
        app.state.cache.bcrypt[pw_bcrypt] = pw_md5

    return is_correct
