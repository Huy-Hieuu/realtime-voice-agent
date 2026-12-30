# Baselines

Measured numbers for the upstream pipeline and every later change. One row per run. Never edit an old row: add a new one.
How to measure: [stage0-baseline.md](stage0-baseline.md). Roadmap: [ROADMAP.md](ROADMAP.md).

Columns:
- **GPU free at start:** `gpufree` just before the GPU steps. The GPU is a shared MIG 7g.80gb (79.1 GiB usable).
- **First-audio latency:** Big Bench Audio `vibe` sample, first N questions, `--speed 1`. Client-side `ttfb` = end of question audio → first reply audio delta. p90 from the per-item values in the report JSON.
- **STT WER:** `scripts/stage0_wer.py`, first N utterances of LibriSpeech test-clean (`openslr/librispeech_asr@71cacbfb`, file order), normalized (lowercase, letters/digits/apostrophes), corpus-level `jiwer`.

| Date (UTC) | Git SHA | Models (VAD / STT / LLM / TTS) | GPU free at start | First-audio p50 / p90 | STT WER (set, n) | Notes |
|---|---|---|---|---|---|---|
| 2026-11-13 | `7681845` (upstream, unchanged) | Silero + Smart Turn v3.2 / `nvidia/parakeet-tdt-0.6b-v3` / **`Qwen/Qwen3.5-0.8B`** (swap) / `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice` (GGML) | 18.2 GiB at 13:43Z (latency run); 8.0 GiB at 12:43Z (WER run) | **2.89 s / 4.43 s** (n=40); server `e2e` 3.17 s / 4.85 s | **1.82%** WER, 0.59% CER (LibriSpeech test-clean, n=100, 11.2 min) | Default `Qwen/Qwen3.5-4B` not measured: free GPU memory stayed 1.1-19.2 GiB from 11:38Z to 13:44Z, below its ~24 GB. Big Bench Audio accuracy 42.5% (17/40, 0 errors). Stage p50: `vad_decision` 0.96 s, `stt` 0.30 s, `llm_first_tts` 1.40 s, `tts_ttfa` 0.34 s. Pipeline used ~9.6 GiB GPU (drop in MIG free memory). STT p50 0.28 s/utterance on GPU, 0.30 s on CPU; probably the other user's job kept the GPU busy [INFERENCE]. torch 2.9.1+cu128, transformers 5.22.2, nano-parakeet 0.2.1, faster-qwen3-tts 0.5.4, qwentts-cpp-python 0.5.0+cu124; env lock sha256 `2798463a7a41`. |
| 2026-12-30 | `eb7d6b7` (unchanged) | Silero + Smart Turn v3.2 / `nvidia/parakeet-tdt-0.6b-v3` / `Qwen/Qwen3.5-0.8B` / `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice` (GGML) | 13.2 GiB at 17:38Z | **2.43 s / 3.55 s** (n=40); server `e2e` 2.92 s / 3.84 s | 1.82% WER, 0.59% CER (same set, n=100) | Unchanged code, run 1 of 3. Accuracy 17/40, 0 errors. Stage p50 / p90: `vad_decision` 0.96 / 0.96 s, `stt` 0.07 / 0.15 s, `llm_first_tts` 1.42 / 2.50 s, `tts_ttfa` 0.12 / 0.17 s. |
| 2026-12-30 | `eb7d6b7` (unchanged) | Silero + Smart Turn v3.2 / `nvidia/parakeet-tdt-0.6b-v3` / `Qwen/Qwen3.5-0.8B` / `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice` (GGML) | 14.4 GiB at 18:29Z | **2.16 s / 3.00 s** (n=40); server `e2e` 2.60 s / 3.42 s | see run 1 | Unchanged code, run 2 of 3. 17/40, 0 errors. `vad_decision` 0.96 / 0.96 s, `stt` 0.05 / 0.08 s, `llm_first_tts` 1.35 / 2.17 s, `tts_ttfa` 0.10 / 0.12 s. |
| 2026-12-30 | `eb7d6b7` (unchanged) | Silero + Smart Turn v3.2 / `nvidia/parakeet-tdt-0.6b-v3` / `Qwen/Qwen3.5-0.8B` / `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice` (GGML) | 14.4 GiB at 21:35Z | **2.21 s / 3.23 s** (n=40); server `e2e` 2.71 s / 3.60 s | see run 1 | Unchanged code, run 3 of 3. 17/40, 0 errors. `vad_decision` 0.96 / 0.96 s, `stt` 0.05 / 0.08 s, `llm_first_tts` 1.37 / 2.32 s, `tts_ttfa` 0.10 / 0.13 s. |
| 2026-12-30 | `1849e2e` (low-latency settings) | Silero + Smart Turn v3.2 / `nvidia/parakeet-tdt-0.6b-v3` / `Qwen/Qwen3.5-0.8B` / `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice` (GGML) | 14.4 GiB at 21:14Z | **1.24 s / 1.52 s** (n=40); server `e2e` 1.40 s / 1.85 s | 1.82% WER, 0.59% CER (same set, n=100) | Run 1 of 3. Accuracy 16/40, 0 errors, no gap in the reply audio. `vad_decision` 0.35 / 0.35 s, `stt` 0.04 / 0.08 s, `llm_first_tts` 0.19 / 0.25 s, `tts_ttfa` 0.09 / 0.13 s. |
| 2026-12-30 | `1849e2e` (low-latency settings) | Silero + Smart Turn v3.2 / `nvidia/parakeet-tdt-0.6b-v3` / `Qwen/Qwen3.5-0.8B` / `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice` (GGML) | 14.4 GiB at 21:55Z | **1.24 s / 1.52 s** (n=40); server `e2e` 1.41 s / 1.85 s | see run 1 | Run 2 of 3. 16/40, 0 errors, no gap. `vad_decision` 0.35 / 0.35 s, `stt` 0.05 / 0.08 s, `llm_first_tts` 0.20 / 0.28 s, `tts_ttfa` 0.09 / 0.13 s. |
| 2026-12-30 | `1849e2e` (low-latency settings) | Silero + Smart Turn v3.2 / `nvidia/parakeet-tdt-0.6b-v3` / `Qwen/Qwen3.5-0.8B` / `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice` (GGML) | 14.4 GiB at 22:13Z | **1.24 s / 1.54 s** (n=40); server `e2e` 1.41 s / 1.85 s | see run 1 | Run 3 of 3. 16/40, 0 errors, no gap. `vad_decision` 0.35 / 0.35 s, `stt` 0.05 / 0.08 s, `llm_first_tts` 0.20 / 0.25 s, `tts_ttfa` 0.09 / 0.12 s. |

## Notes on the 2026-12-30 runs

All six runs used one shared GPU server. Another job held about 64 GiB of the GPU, and its load can move the numbers.
Both sides answered the same 40 questions with the command in [stage0-baseline.md](stage0-baseline.md) step 7 plus `--model_name Qwen/Qwen3.5-0.8B`.
The low-latency runs added these options:

```text
eval:   --silence-ms 300        (the unchanged runs use the eval default, 900)
server: --llm_compile --stream_batch_sentences 1 --speculative_reopen_ms 1440
        --smart_turn_max_wait_ms 2640 --finished_reopen_ms 1000
```

- **Where the time went.** `llm_first_tts` fell from about 1.4 s to 0.2 s. Then the wait at the end of the turn became the biggest part.
- **When the reply starts, after the last word.** Unchanged code: 1.8 s at the earliest, or 3.0 s when Smart Turn hears an unfinished turn. Low-latency settings: the same, but 1.4 s and 1.8 s when the LLM judges that the words are finished.
- **`vad_decision` is not the end of the turn.** With 300 ms of silence the server starts to work early and holds the reply. Compare `ttfb` and `e2e` instead.
- **How the wait was chosen.** The threshold (0.6) and the 1.4 s come from 60 other Big Bench Audio questions, not from these 40. A shorter wait of 1.25 s would cut off one of the 40 questions, which has a pause of 1.3 s.
- **Two unchanged runs are not in the table.** One server stopped at startup, and one run answered every question with a single word. Both come from a bug that `9357cd6` fixes.
- **Cut-off turns got worse.** 18 LibriSpeech utterances, each with an extra pause of 0.8, 1.4 or 2.0 s. The unchanged code cut off 18 of 54 turns, the low-latency settings 25 of 54. By pause length, inside a sentence: 0, 0, 6 of 12 before and 0, 2, 8 of 12 after. After a full sentence: 1, 5, 6 of 6 before and 4, 5, 6 of 6 after. For this reason `--finished_reopen_ms` is off by default.
- **Answers did not get worse.** On 100 questions (these 40 and the 60 for tuning), run without real-time playback, the unchanged code got 42 right and the low-latency settings 45. Replies differ a little because compiled decoding rounds differently and because pauses split the audio in other places.
- **Interrupting still works.** In 5 of 5 tries both versions noticed the new speech after about 0.9 s. In the 3 tries where the reply was still being sent, it was cancelled and no audio followed.
