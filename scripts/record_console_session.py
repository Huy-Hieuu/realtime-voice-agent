"""Record a spoken session against a running Realtime server, for the console's replay mode.

    python scripts/record_console_session.py q1.wav q2.wav q3.wav \\
        --description "Recorded on ..." --out session.json

Each WAV is streamed at real-time speed as 16 kHz PCM16 in one WebSocket
session, like a person talking into the browser console. Silence keeps flowing
between questions so server VAD ends each turn. After a reply, the script waits
for the reply audio to finish playing (by its length) before the next question.

The output keeps only what the console renders: the events with their arrival
time in ms, the transcripts, the ``response.done`` latency metadata, and audio
levels (RMS per 40 ms frame) instead of audio. Load it into the console by
copying it to ``src/speech_to_speech/api/openai_realtime/console/demo-session.json``.
"""

import argparse
import asyncio
import base64
import json
import sys
import time
from datetime import datetime, timezone

import numpy as np
import websockets
from realtime_wav_check import CHUNK_MS, CHUNK_SAMPLES, RATE, append_event, load_pcm16

LATENCY_KEY = "speech_to_speech.turn_latency"
LEVEL_FRAME_MS = 40
LEVEL_FRAME_SAMPLES = RATE * LEVEL_FRAME_MS // 1000
GAP_AFTER_REPLY_S = 1.0


def rms_levels(samples: np.ndarray) -> list[float]:
    """RMS of each full 40 ms frame of int16 samples, scaled to 0..1."""
    frames = len(samples) // LEVEL_FRAME_SAMPLES
    if frames == 0:
        return []
    block = samples[: frames * LEVEL_FRAME_SAMPLES].astype(np.float32).reshape(frames, -1) / 32768.0
    return [round(float(v), 4) for v in np.sqrt((block**2).mean(axis=1))]


def keep(event: dict) -> dict | None:
    """Reduce a server event to the fields the console reads, or None to drop it."""
    kind = event.get("type", "")
    if kind == "session.created":
        return {"type": kind}
    if kind in ("input_audio_buffer.speech_started", "input_audio_buffer.speech_stopped"):
        return {"type": kind, "item_id": event.get("item_id")}
    if kind == "conversation.item.input_audio_transcription.delta":
        return {"type": kind, "item_id": event.get("item_id"), "delta": event.get("delta", "")}
    if kind == "conversation.item.input_audio_transcription.completed":
        return {"type": kind, "item_id": event.get("item_id"), "transcript": event.get("transcript", "")}
    if kind == "conversation.item.input_audio_transcription.failed":
        return {"type": kind, "item_id": event.get("item_id")}
    if kind == "response.created":
        return {"type": kind, "response": {"id": event["response"]["id"]}}
    if kind in ("response.output_audio_transcript.delta", "response.output_text.delta"):
        return {"type": kind, "response_id": event.get("response_id"), "delta": event.get("delta", "")}
    if kind == "response.done":
        response = event["response"]
        metadata = response.get("metadata") or {}
        kept = {k: v for k, v in metadata.items() if k == LATENCY_KEY}
        return {"type": kind, "response": {"id": response["id"], "status": response.get("status"), "metadata": kept}}
    if kind == "error":
        return {"type": kind, "error": {"message": (event.get("error") or {}).get("message", "")}}
    return None


async def run(args: argparse.Namespace) -> int:
    questions = [load_pcm16(path) for path in args.wav]
    chunk_bytes = CHUNK_SAMPLES * 2
    silence = b"\x00" * chunk_bytes
    events: list[dict] = []
    inputs: list[dict] = []
    queue: asyncio.Queue[bytes] = asyncio.Queue()
    reply_tail: dict[str, np.ndarray] = {}

    async with websockets.connect(args.url, max_size=2**24) as ws:
        t0 = time.monotonic()

        def now_ms() -> int:
            return round((time.monotonic() - t0) * 1000)

        async def sender() -> None:
            # One continuous microphone: queued speech when there is some, silence otherwise.
            while True:
                try:
                    chunk = queue.get_nowait()
                except asyncio.QueueEmpty:
                    chunk = silence
                await ws.send(append_event(chunk))
                await asyncio.sleep(CHUNK_MS / 1000)

        async def next_event(deadline: float) -> dict:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("timeout waiting for the server")
            return json.loads(await asyncio.wait_for(ws.recv(), timeout=remaining))

        def record(event: dict) -> None:
            kept = keep(event)
            if kept is not None:
                events.append({"t": now_ms(), **kept})

        first = await next_event(time.monotonic() + 10)
        if first.get("type") != "session.created":
            print(f"unexpected first event: {first}", file=sys.stderr)
            return 1
        record(first)
        send_task = asyncio.create_task(sender())

        try:
            await asyncio.sleep(args.lead_in)
            for number, pcm in enumerate(questions, start=1):
                # Speech starts once the frames already queued have been sent.
                inputs.append(
                    {
                        "start_ms": now_ms() + queue.qsize() * CHUNK_MS,
                        "frame_ms": LEVEL_FRAME_MS,
                        "levels": rms_levels(np.frombuffer(pcm, dtype=np.int16)),
                    }
                )
                for i in range(0, len(pcm), chunk_bytes):
                    queue.put_nowait(pcm[i : i + chunk_bytes].ljust(chunk_bytes, b"\x00"))

                deadline = time.monotonic() + args.timeout
                first_audio: float | None = None
                reply_samples = 0
                user_text = assistant_text = ""
                while True:
                    event = await next_event(deadline)
                    kind = event.get("type", "")
                    if kind == "response.output_audio.delta":
                        pcm_out = np.frombuffer(base64.b64decode(event.get("delta", "")), dtype=np.int16)
                        if first_audio is None:
                            first_audio = time.monotonic()
                        reply_samples += len(pcm_out)
                        key = event.get("response_id", "")
                        joined = np.concatenate([reply_tail.get(key, np.zeros(0, np.int16)), pcm_out])
                        full = len(joined) // LEVEL_FRAME_SAMPLES * LEVEL_FRAME_SAMPLES
                        reply_tail[key] = joined[full:]
                        levels = rms_levels(joined[:full])
                        if levels:
                            events.append({"t": now_ms(), "type": kind, "response_id": key, "levels": levels})
                        continue
                    record(event)
                    if kind == "conversation.item.input_audio_transcription.completed":
                        user_text = event.get("transcript", "")
                    elif kind == "response.output_audio_transcript.delta":
                        assistant_text += event.get("delta", "")
                    elif kind == "error":
                        print(f"server error: {event.get('error')}", file=sys.stderr)
                    elif kind == "response.done":
                        break

                latency = json.loads((event["response"].get("metadata") or {}).get(LATENCY_KEY, "{}"))
                print(f"[{number}] USER: {user_text.strip()}")
                print(f"[{number}] ASSISTANT: {assistant_text.strip()}")
                print(f"[{number}] e2e={latency.get('e2e_s')} reply audio {reply_samples / RATE:.2f} s")

                # Let the reply finish playing, as a listener would, before the next question.
                if first_audio is not None:
                    playback_end = first_audio + reply_samples / RATE
                    await asyncio.sleep(max(0.0, playback_end - time.monotonic()) + GAP_AFTER_REPLY_S)
        finally:
            send_task.cancel()

    trace = {
        "meta": {
            "description": args.description,
            "recorded_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "recorder": "scripts/record_console_session.py",
        },
        "level_frame_ms": LEVEL_FRAME_MS,
        "inputs": inputs,
        "events": events,
    }
    with open(args.out, "w") as f:
        json.dump(trace, f, separators=(",", ":"))
        f.write("\n")
    print(f"wrote {len(events)} events to {args.out}")
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("wav", nargs="+", help="Question WAVs, spoken in order (any rate; mono or stereo).")
    parser.add_argument("--url", default="ws://127.0.0.1:8765/v1/realtime")
    parser.add_argument("--out", default="session.json", help="Where to write the trace JSON.")
    parser.add_argument("--description", required=True, help="Shown in the console's replay banner.")
    parser.add_argument("--lead-in", type=float, default=1.0, help="Seconds of silence before the first question.")
    parser.add_argument("--timeout", type=float, default=120.0, help="Seconds to wait for each response.done.")
    sys.exit(asyncio.run(run(parser.parse_args())))


if __name__ == "__main__":
    main()
