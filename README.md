<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/wordmark-dark.svg">
    <img alt="realtime-voice-agent" src="docs/images/wordmark-light.svg" width="600">
  </picture>
</p>

<p align="center">
  <strong>An open-source voice agent you can talk to, measured end to end.</strong><br>
  Speak into a browser or a laptop mic, and a cascade of VAD, speech-to-text, a language model and text-to-speech answers out loud, with every stage timed.
</p>

<p align="center">
  <a href="https://github.com/Huy-Hieuu/realtime-voice-agent/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Huy-Hieuu/realtime-voice-agent/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-0d9488.svg"></a>
  <img alt="Python 3.11+" src="https://img.shields.io/badge/python-3.11%2B-3b82f6.svg">
  <img alt="Protocol: OpenAI Realtime over WebSocket" src="https://img.shields.io/badge/protocol-OpenAI%20Realtime-f472b6.svg">
  <img alt="First audio p50 1.24 s" src="https://img.shields.io/badge/first%20audio%20p50-1.24%20s-ffb35c.svg">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#the-browser-console">Console</a> ·
  <a href="#measured-results">Results</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="docs/flow.html">Flow page</a> ·
  <a href="docs/RUN_ON_GPU_SERVER.md">GPU server</a> ·
  <a href="docs/ROADMAP.md">Roadmap</a>
</p>

<p align="center">
  <img src="docs/images/console-hero.jpg" alt="The browser console mid-conversation in the dark theme: a scrolling amber and teal waveform of the user and the agent, the VAD, STT, LLM and TTS stage strip, the spoken conversation with per-turn timing chips, and the turn latency panel with stage bars, a session sparkline and the GPU reference run" width="100%">
</p>

<p align="center"><sub>
  A real live session on a laptop (Apple M1 Pro, MLX), three spoken questions in, the agent answering the third.
  The GPU server numbers are under <a href="#measured-results">Measured results</a>.
</sub></p>

## What it does

- **Listens and knows when you are done.** Silero VAD finds speech, and Smart Turn v3.2 decides whether a pause is the end of your turn or just a breath.
- **Answers out loud, fast.** Parakeet transcribes, a Qwen language model writes the reply, and Qwen3-TTS starts speaking as soon as the first sentences are ready, while the rest is still being written.
- **Lets you interrupt.** Start talking while the agent speaks and it stops, drops the rest of the reply and listens.
- **Speaks a standard protocol.** The server talks the OpenAI Realtime protocol over WebSocket, so any Realtime client works, including the browser console in this repo.
- **Shows where the time goes.** Every reply carries its own stage timings, and the console draws them as each turn lands.

## See it talk

<p align="center">
  <img src="docs/images/console-demo.gif" alt="Animated capture of a live turn in the console: the agent finishes its second answer, the user asks a third question in amber, the VAD and STT stages light up while the server thinks, then the teal reply plays and its timings land in the latency panel" width="100%">
</p>

<p align="center"><sub>Captured live in real time, no speed-up: the question, the wait, the reply, and its timings arriving in the latency panel.</sub></p>

## The browser console

Start the server and open `http://localhost:8765/console/`.
The console is a plain HTML, CSS and JavaScript page that the server ships and serves itself, with no build step.

- **Hands-free or push-to-talk.** The mic streams 16 kHz audio, and the server's voice activity detection ends each turn.
- **Live transcript.** Your words appear as they are transcribed, and the agent's reply appears as it is spoken.
- **Per-turn latency.** The stage bars and the history table come from the `speech_to_speech.turn_latency` metadata on each `response.done` event, never from guesses.
- **Replay mode.** `?demo` plays back a recorded WebSocket session through the same code path, with a banner that says so.

The design system behind it is written down in [DESIGN.md](DESIGN.md).

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/images/console-light.png"><img alt="The console in the light theme after a three-turn live session, with the conversation and the latency panel" src="docs/images/console-light.png"></a><br><sub><b>Light theme.</b> The same live session, one click on the theme toggle later.</sub></td>
    <td width="50%" valign="top"><a href="docs/images/latency-panel.png"><img alt="The turn latency panel in the dark and light themes side by side: the end-of-speech to first-audio headline, VAD, STT, LLM and TTS bars, the session sparkline, the per-turn history table and the GPU reference chips" src="docs/images/latency-panel.png"></a><br><sub><b>Turn latency.</b> Stage bars, a session sparkline and a history table from real server metadata.</sub></td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/images/console-mobile.png"><img alt="The console on two 390 pixel wide phones, one in the dark theme and one in the light theme, during a live session" src="docs/images/console-mobile.png"></a><br><sub><b>On a phone.</b> Every panel at 390px, in both themes.</sub></td>
    <td valign="top"><a href="docs/images/console-replay.png"><img alt="The console in replay mode with the replay banner, playing back a recorded session with its transcript and timings" src="docs/images/console-replay.png"></a><br><sub><b>Replay mode.</b> A recorded session played back through the live code path, clearly labelled.</sub></td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/images/flow-page.png"><img alt="The interactive flow page showing how one voice turn moves through the pipeline threads and queues" src="docs/images/flow-page.png"></a><br><sub><b>Flow page.</b> Animated, step-by-step views of each pipeline flow, with file and line links.</sub></td>
    <td valign="top"><a href="docs/images/console-ptt.png"><img alt="The console in push-to-talk mode with the mic held down while the user speaks" src="docs/images/console-ptt.png"></a><br><sub><b>Push-to-talk.</b> Hold the mic button or the space bar, and release to send.</sub></td>
  </tr>
</table>

The screenshots are live captures on a laptop (Apple M1 Pro, MLX: Parakeet TDT 0.6B v3, Qwen3.5-2B 4-bit, Qwen3-TTS 1.7B), with the questions played into a headless browser's microphone.
Laptop timings are slower and noisier than the GPU server numbers below, which is why the console shows the GPU reference run next to them.

## Measured results

All numbers come from a shared GPU server with the small LLM `Qwen/Qwen3.5-0.8B`.
Another job used the same GPU, so its load can move the numbers.
The full method is in [docs/stage0-baseline.md](docs/stage0-baseline.md), and the record is in [docs/baselines.md](docs/baselines.md).

### First audio, before and after

Time from the end of the question audio to the first reply audio, on the same 40 Big Bench Audio questions and the same day, 2026-12-30.
Each side ran three times. The table shows the middle run and the range.

| | Unchanged code | Low-latency settings |
|---|---|---|
| First audio p50 | 2.21 s (2.16-2.43) | **1.24 s** (1.24-1.24) |
| First audio p90 | 3.23 s (3.00-3.55) | **1.52 s** (1.52-1.54) |
| Server `e2e` p50 / p90 | 2.71 s / 3.60 s | 1.41 s / 1.85 s |
| VAD decision p50 | 0.96 s | 0.35 s |
| STT p50 | 0.05 s | 0.05 s |
| LLM to first TTS p50 | 1.37 s | 0.20 s |
| TTS first audio p50 | 0.10 s | 0.09 s |
| STT word error rate, 100 LibriSpeech utterances | 1.82% | 1.82% |
| Correct answers | 17 of 40 in every run | 16 of 40 in every run |

Stages overlap, so they do not add up. With the low-latency settings the VAD decision only starts the work early; it is not the end of your turn.

The goal was p50 under 1.2 s and p90 under 2 s. The p90 goal is met; the p50 goal is missed by 0.04 s.
Most of the time that is left is a deliberate wait: the agent holds its finished reply for about 1.4 s after your last word, in case you go on.

**The price is more cut-off turns.** A caller who stops for a while in the middle of a turn is answered too early more often. In a separate test with inserted pauses, the low-latency settings cut off 25 of 54 turns, against 18 of 54 for the unchanged code:

| Extra pause | Inside a sentence, unchanged | Inside a sentence, low-latency | After a full sentence, unchanged | After a full sentence, low-latency |
|---|---|---|---|---|
| 0.8 s | 0 of 12 | 0 of 12 | 1 of 6 | 4 of 6 |
| 1.4 s | 0 of 12 | 2 of 12 | 5 of 6 | 5 of 6 |
| 2.0 s | 6 of 12 | 8 of 12 | 6 of 6 | 6 of 6 |

`--finished_reopen_ms` allows the earlier replies. Without it, the reply keeps the longer waits of the unchanged code.

These settings are off by default:

```bash
speech-to-speech serve --stt parakeet-tdt --tts qwen3 --model_name Qwen/Qwen3.5-0.8B \
  --llm_compile --stream_batch_sentences 1 --min_silence_ms 300 \
  --speculative_reopen_ms 1440 --smart_turn_max_wait_ms 2640 --finished_reopen_ms 1000
```

A client can send its own silence time and override `--min_silence_ms`. The measured runs sent 300 ms that way, and the unchanged runs sent 900 ms.

### Stage 0 baseline, 2026-11-13

These are the first measurements, kept as a record. The latest numbers are in the table above.

| What | Result | How it was measured |
|---|---|---|
| STT word error rate | **1.82%** | 100 LibriSpeech test-clean utterances |
| First audio, client side | **p50 2.89 s / p90 4.43 s** | 40 Big Bench Audio questions |
| First audio, server `e2e` | p50 3.17 s / p90 4.85 s | Same 40 turns, from the estimated end of speech |
| Stage p50 | VAD decision 0.96 s, STT 0.30 s, LLM to first TTS 1.40 s, TTS first audio 0.34 s | Same 40 turns; stages overlap, so they do not add up |
| First audio from a laptop over an SSH tunnel | **3.26 s** after warm-up | [docs/RUN_ON_GPU_SERVER.md](docs/RUN_ON_GPU_SERVER.md) |
| Voice-turn dataset | **532 of 563** clips pass; split 424 / 55 / 53 | MInDS-14 bank calls, [docs/stage1-walkthrough.md](docs/stage1-walkthrough.md) |

## What I built

The voice pipeline code under `src/speech_to_speech/` is existing open-source code under the Apache-2.0 license.
I changed it in the places named in the first row; the rest works as before.
My work is this:

| Work | Files |
|---|---|
| Faster first audio, p50 2.21 s to 1.24 s on the same day. The reply is synthesized while the turn can still reopen; the LLM checks whether your words are a finished turn (`--finished_reopen_ms`); compiled token generation (`--llm_compile`); no repeated convolution planning for each prompt. Two fixes: replies cut to one word after a cancelled reply, and a one-second stall in the first reply. | [LLM/language_model.py](src/speech_to_speech/LLM/language_model.py), [LLM/lm_output_processor.py](src/speech_to_speech/LLM/lm_output_processor.py), [pipeline/speculative_turns.py](src/speech_to_speech/pipeline/speculative_turns.py), [VAD/vad_handler.py](src/speech_to_speech/VAD/vad_handler.py), [TTS/qwen3_tts_handler.py](src/speech_to_speech/TTS/qwen3_tts_handler.py) |
| Browser console: connect, hands-free or push-to-talk mic, live transcript, animated waveform, per-turn latency panel, light and dark themes, 390px layout, and a replay mode. The server serves it at `/console/`. | [src/speech_to_speech/api/openai_realtime/console/](src/speech_to_speech/api/openai_realtime/console/), [DESIGN.md](DESIGN.md), [tests/openai_realtime/test_console_route.py](tests/openai_realtime/test_console_route.py) |
| Session recorder: speak WAV files to a running server and save the WebSocket events and audio levels as a replay file for the console | [scripts/record_console_session.py](scripts/record_console_session.py) |
| A seven-stage plan (baseline, dataset, STT, LLM, TTS, inference, MLOps), with models, datasets, metrics and a done-check per stage | [docs/ROADMAP.md](docs/ROADMAP.md) |
| Stage 0 baseline: install, measure and record the pipeline. STT word error rate 1.82% on 100 LibriSpeech test-clean utterances. First-audio latency p50 2.89 s, p90 4.43 s on 40 Big Bench Audio questions (small LLM `Qwen/Qwen3.5-0.8B`). | [docs/stage0-baseline.md](docs/stage0-baseline.md), [docs/baselines.md](docs/baselines.md), [scripts/stage0_wer.py](scripts/stage0_wer.py) |
| Stage 1 dataset builder: fetch the MInDS-14 bank calls, write a reply per call, speak the reply, run quality checks, and split the data. 532 of 563 clips pass; split 424 / 55 / 53. | [scripts/stage1_dataset.py](scripts/stage1_dataset.py), [docs/stage1-walkthrough.md](docs/stage1-walkthrough.md) |
| Interactive flow page: animated, step-by-step views of every pipeline flow (startup, one voice turn, streaming, turn end, barge-in, run modes, chat history), with file:line links and a reader highlighter | [docs/flow.html](docs/flow.html) |
| Vietnamese version of the flow page | [docs/flow.vi.html](docs/flow.vi.html) |
| Run guide: run the server on a GPU server and talk to it from a Mac through an SSH tunnel. Measured first audio 3.26 s after warm-up. | [docs/RUN_ON_GPU_SERVER.md](docs/RUN_ON_GPU_SERVER.md) |
| WAV check client: send one WAV file to the Realtime server, save the spoken reply, and print the latency | [scripts/realtime_wav_check.py](scripts/realtime_wav_check.py) |

## Architecture

The pipeline is a cascade.
Each stage runs in its own thread, and queues connect the stages.
The server speaks the OpenAI Realtime protocol over WebSocket and serves the browser console from the same port.

```mermaid
flowchart LR
  WEB[Browser console<br/>/console/] <-- 16 kHz PCM16 and events --> WS
  MIC[Mic and speaker client<br/>speech-to-speech talk] <-- 16 kHz PCM16 and events --> WS
  subgraph Server["speech-to-speech serve"]
    WS[Realtime API<br/>WebSocket /v1/realtime] --> VAD[VAD<br/>Silero VAD + Smart Turn v3.2]
    VAD --> STT[STT<br/>nvidia/parakeet-tdt-0.6b-v3]
    STT --> LLM[LLM<br/>Qwen/Qwen3.5-4B]
    LLM --> TTS[TTS<br/>Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice]
    TTS -- reply audio and turn latency --> WS
  end
```

These are the pipeline defaults on Linux with CUDA.
When the GPU has less than about 24 GB free, use the smaller LLM `Qwen/Qwen3.5-0.8B` (`--model_name Qwen/Qwen3.5-0.8B`).
On a Mac the STT and TTS stages use MLX builds of the same models.

One voice turn, as the console sees it:

```mermaid
sequenceDiagram
  participant B as Browser console
  participant S as Realtime server
  B->>S: input_audio_buffer.append (mic frames)
  S-->>B: input_audio_buffer.speech_started
  S-->>B: input_audio_transcription.delta (live words)
  Note over S: Smart Turn decides the turn is over,<br/>STT final, LLM writes the first sentences.<br/>speech_stopped is held until the reply is ready.
  S-->>B: speech_stopped, transcription.completed, response.created
  S-->>B: response.output_audio.delta (reply audio, streamed)
  S-->>B: response.done with speech_to_speech.turn_latency
  Note over B: The latency panel draws<br/>VAD, STT, LLM, TTS and e2e
```

## Quick start

Use Python 3.11 or newer.

1. Install the project from a clone:

   ```bash
   git clone https://github.com/Huy-Hieuu/realtime-voice-agent.git
   cd realtime-voice-agent
   python3.11 -m venv .venv
   source .venv/bin/activate
   pip install -e .
   ```

   The install gives you the `speech-to-speech` command.
   The first run downloads the models.

2. Talk to the agent in a browser:

   ```bash
   speech-to-speech serve
   ```

   Open [localhost:8765/console/](http://localhost:8765/console/), choose **Connect**, then turn the mic on and speak.
   Use headphones in hands-free mode, so the agent does not hear itself.
   On a small machine, add `--model_name Qwen/Qwen3.5-0.8B` for a faster reply.

3. Or talk to it from a terminal on one machine:

   ```bash
   speech-to-speech local
   ```

   Speak, then pause.
   The agent answers through your speakers.
   Stop with `Ctrl+C`.

4. To run the server on a GPU server and talk to it from your laptop, follow [docs/RUN_ON_GPU_SERVER.md](docs/RUN_ON_GPU_SERVER.md).
   With the SSH tunnel open, the console works at the same `localhost:8765/console/` address.

5. To check a running server without a microphone:

   ```bash
   python scripts/realtime_wav_check.py question.wav --out reply.wav
   ```

6. To record a session the console can replay:

   ```bash
   python scripts/record_console_session.py q1.wav q2.wav --description "What, where, which models" --out session.json
   ```

For every server option, run `speech-to-speech serve -h`.

## Docs

| Doc | What is in it |
|---|---|
| [DESIGN.md](DESIGN.md) | The console's design system: tokens, components, data rules and layout |
| [docs/ROADMAP.md](docs/ROADMAP.md) | The seven-stage plan, with a done-check per stage |
| [docs/stage0-baseline.md](docs/stage0-baseline.md) | How the baseline numbers were measured, step by step |
| [docs/stage1-walkthrough.md](docs/stage1-walkthrough.md) | Building the voice-turn dataset |
| [docs/RUN_ON_GPU_SERVER.md](docs/RUN_ON_GPU_SERVER.md) | Running on a GPU server through an SSH tunnel |
| [docs/response-latency.md](docs/response-latency.md) | What each latency field means |
| [docs/configuration.md](docs/configuration.md) | Pipeline configuration files |
| [docs/flow.html](docs/flow.html) | The interactive flow page ([Vietnamese](docs/flow.vi.html)) |

## License

Apache-2.0.
See [LICENSE](LICENSE).
