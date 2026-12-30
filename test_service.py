"""Run with pytest. Uses a temporary DB unless TEST_DATABASE_URL is set."""

import os
import secrets
import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor
import httpx
import pytest
import uvicorn


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv(
        "DATABASE_URL", os.getenv("TEST_DATABASE_URL", f"sqlite:///{tmp_path}/test.db")
    )
    monkeypatch.setenv("COOKIE_SECURE", "0")
    from main import app

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(app, log_level="error"))
        thread = threading.Thread(
            target=server.run, kwargs={"sockets": [sock]}, daemon=True
        )
        thread.start()
        for _ in range(200):
            if server.started:
                break
            time.sleep(0.05)
        clients = []

        def new():
            c = httpx.Client(
                base_url=f"http://127.0.0.1:{sock.getsockname()[1]}/api/",
                headers={"X-Pum": "1"},
                trust_env=False,
            )
            clients.append(c)
            return c

        try:
            yield new
        finally:
            for c in clients:
                c.close()
            server.should_exit = True
            thread.join(5)


def test_two_sided_trade(client):
    s, a, b = client(), client(), client()
    assert s.get("state").status_code == 401
    for c in (s, a, b):
        cred = dict(login=secrets.token_hex(6), password=secrets.token_urlsafe())
        assert c.post("signup", json=dict(shop="테스트", **cred)).status_code == 201
        assert c.post("logout").is_success
        assert c.get("state").status_code == 401
        assert c.post("login", json=cred).is_success
    start = s.get("state").json()["fund"]
    body = dict(category=1, title="주방", hours="오후", price=12000, agreed=True)
    assert s.post("resources", json=dict(body, price=-1)).status_code == 422
    rid = s.post("resources", json=body).json()["id"]
    path = f"resources/{rid}/"
    assert a.post(path + "attest?version=1").status_code == 409
    assert s.post(path + "attest?version=1").is_success
    assert s.post(path + "request?version=2").status_code == 409
    with ThreadPoolExecutor(2) as pool:
        results = list(
            pool.map(lambda c: c.post(path + "request?version=2").status_code, [a, b])
        )
    assert sorted(results) == [200, 409]
    winner = [a, b][results.index(200)]
    order = "bookings/" + str(winner.get("state").json()["records"][0]["id"]) + "/"
    assert winner.post(order + "approve").status_code == 403
    assert winner.post(order + "complete").status_code == 409
    assert s.post(order + "approve").is_success
    assert winner.post(order + "complete").json()["share"] == 240
    assert winner.post(order + "complete").status_code == 409
    assert s.get("state").json()["fund"] == start + 240
    assert s.post(path + "attest?version=5").is_success
    assert a.post(path + "request?version=6").is_success
    bid = a.get("state").json()["records"][0]["id"]
    assert a.post(f"bookings/{bid}/cancel").is_success
    assert b.post(path + "request?version=8").is_success
    bid = b.get("state").json()["records"][0]["id"]
    assert s.post(f"bookings/{bid}/reject").is_success
    assert s.get("state").json()["fund"] == start + 240
