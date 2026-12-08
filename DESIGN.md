# Console design

The browser console is a small client for the Realtime server.
It lives in [`src/speech_to_speech/api/openai_realtime/console/`](src/speech_to_speech/api/openai_realtime/console/) and the server serves it at `/console/`.
It is plain HTML, CSS and ES modules with `// @ts-check`: no build step, no framework, no network calls except to the server you connect to.

## Idea

A voice agent is a conversation in time, so the console is built around one picture: a scrolling waveform where your voice and the agent's voice take turns.
Everything else answers one question about that picture: what was said, which pipeline stage is working, and how long each stage took.

Two voices, two colours.
The user is warm amber, the agent is teal.
The same two colours mark the waveform, the avatars, the brand mark and the mic button, so you can tell who is talking at a glance.

## Files

| File | Job |
| --- | --- |
| `index.html` | Page structure and the inline theme bootstrap (no flash of the wrong theme) |
| `console.css` | Tokens, components and the responsive layout |
| `console.js` | Connection, server event handling, transcript, latency panel, replay |
| `audio.js` | Microphone capture (16 kHz PCM16) and gapless playback with barge-in |
| `mic-worklet.js` | AudioWorklet that downsamples the microphone to 16 kHz in 20 ms frames |
| `waveform.js` | Canvas renderer for the scrolling waveform |
| `demo-session.json` | A recorded session for replay mode |

## Tokens

All colours are CSS custom properties on `:root` and `[data-theme]`.
Components use tokens only, never raw colours.

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| `--bg` | `#090b0f` | `#f4f5f7` | Page |
| `--surface` | `#11141a` | `#ffffff` | Cards |
| `--surface-2` | `#171b23` | `#f3f5f8` | Inputs, wells, chips |
| `--surface-3` | `#1e2330` | `#e9edf2` | Bar tracks, code |
| `--border` | `#222833` | `#e1e5eb` | Hairlines |
| `--border-strong` | `#303846` | `#cdd3dc` | Hover borders, idle waveform |
| `--text` | `#e9edf3` | `#0f141b` | Body text |
| `--text-muted` | `#949eae` | `#566072` | Secondary text |
| `--text-faint` | `#636c7b` | `#8a93a2` | Labels, captions |
| `--user` | `#ffb35c` | `#c2650a` | The user's voice |
| `--agent` / `--accent` | `#5eead4` | `#0d9488` | The agent's voice, primary action |
| `--ok` / `--warn` / `--danger` | green / amber / red | darker variants | Connection state only |

Pipeline stages have their own colours, used for the stage strip, latency bars and chips:

| Token | Dark | Light | Stage |
| --- | --- | --- | --- |
| `--stage-vad` | `#b49cff` | `#7454e0` | Voice activity detection, turn end |
| `--stage-stt` | `#6eaaff` | `#2a6fdb` | Speech to text |
| `--stage-llm` | `#ff7ac0` | `#d13f8a` | Language model |
| `--stage-tts` | `#5eead4` | `#0d9488` | Text to speech (same as the agent) |
| `--stage-e2e` | `#e9edf3` | `#0f141b` | End to end |

Type: the system sans stack for text, a monospace stack for every number, id and stage name.
Numbers use `font-variant-numeric: tabular-nums` so columns do not jitter while values update.
Sizes: 12, 13, 15 and 18 px, plus 44 px for the headline latency.

Spacing is a 4 px scale (`--space-1` to `--space-8`).
Radii: 16 px cards, 10 px controls, pills fully round.

## Components

- **Status pill.** Offline (grey), Connecting (amber, pulsing), Live (green with a halo and the session id tail), Replay (amber), Unreachable (red).
- **Waveform.** One 2.5 px bar every 70 ms (about ten seconds across a desktop card), newest on the right, older bars fade to the left. Silence is a short grey dash, so time keeps moving even when nobody talks.
- **Stage strip.** VAD, STT, LLM and TTS. A stage pulses while it works and keeps a solid dot when done, driven only by server events: `speech_started`, `speech_stopped`, transcription `completed`, first `output_audio.delta`, `response.done`.
- **Mic button.** The only round control. Amber when the mic is open, with a ring that grows with your input level. Hands-free toggles it; push to talk holds it (pointer or space bar).
- **Transcript.** One row per message with an avatar, time and text. Text streams in with a caret while pending. Agent rows get latency chips when the reply finishes.
- **Latency panel.** The headline is server `e2e` for the latest turn. Below it, one bar per stage on a shared scale, a sparkline of `e2e` over the session with the GPU reference p50 as a dashed line, a table of the last eight turns, and the reference run from [docs/baselines.md](docs/baselines.md).

## Data rules

- Every number comes from the server or the browser clock, never from the console's own guesses.
- Stage timings are the `speech_to_speech.turn_latency` JSON in `response.done` metadata ([docs/response-latency.md](docs/response-latency.md)). Stages overlap, so the panel never sums them.
- The server can hold `speech_stopped` until its reply is ready (speculative turns), so "Hearing you" versus "Thinking" follows the user's own audio level, not that event.
- A value the server did not report shows as `-`, not zero.
- Replay mode plays a recorded session through the same event handler as live mode, and says so in a banner. Record a new one with [`scripts/record_console_session.py`](scripts/record_console_session.py).

## Layout

- Wide (over 960 px): session and transcript on the left, latency on the right.
- Medium (960 px and below): one column, latency above the transcript so the numbers stay visible.
- Narrow (600 px and below, tested at 390 px): the endpoint field takes its own row, stage hints hide, the mic button sits next to the mode switch.

## Motion and access

- Motion is short and functional: 120 ms for hovers, 220 ms for state changes, 500 ms for latency bars. `prefers-reduced-motion` turns it off.
- Every control is a real button or input with a label. The status pill and the transcript are live regions.
- Focus rings use `--focus` on every interactive element.
- Contrast: body and muted text pass WCAG AA on their surfaces in both themes.
