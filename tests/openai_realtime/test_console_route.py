"""The browser console is served as static files next to the Realtime endpoint."""

import json
from threading import Event as ThreadingEvent

import pytest
from starlette.testclient import TestClient

from speech_to_speech.api.openai_realtime.websocket_router import CONSOLE_DIR, create_app
from tests.openai_realtime.conftest import make_pipeline_unit


@pytest.fixture
def client():
    app = create_app(pool=[make_pipeline_unit()], stop_event=ThreadingEvent())
    with TestClient(app) as test_client:
        yield test_client


def test_root_redirects_to_console(client):
    response = client.get("/", follow_redirects=False)
    assert response.status_code == 307
    assert response.headers["location"] == "/console/"


def test_console_page_and_assets_are_served(client):
    page = client.get("/console/")
    assert page.status_code == 200
    assert page.headers["content-type"].startswith("text/html")
    assert 'src="console.js"' in page.text
    for asset in ("console.js", "console.css", "audio.js", "waveform.js", "mic-worklet.js", "demo-session.json"):
        assert client.get(f"/console/{asset}").status_code == 200, asset
    script_type = client.get("/console/console.js").headers["content-type"]
    assert script_type.startswith(("text/javascript", "application/javascript"))


def test_console_does_not_shadow_api_routes(client):
    assert client.get("/v1/pool").json()["size"] == 1
    assert client.get("/console/../pyproject.toml").status_code == 404


def test_replay_session_matches_the_events_the_console_reads():
    trace = json.loads((CONSOLE_DIR / "demo-session.json").read_text())
    assert trace["meta"]["description"]
    times = [event["t"] for event in trace["events"]]
    assert times == sorted(times)
    done = [event for event in trace["events"] if event["type"] == "response.done"]
    assert done, "the replay needs at least one finished response"
    for event in done:
        latency = json.loads(event["response"]["metadata"]["speech_to_speech.turn_latency"])
        assert latency["status"] == event["response"]["status"]
        assert isinstance(latency["e2e_s"], float)
