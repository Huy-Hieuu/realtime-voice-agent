// @ts-check
// Realtime Voice Agent console: a browser client for the server's
// OpenAI Realtime WebSocket endpoint. Live mode streams the microphone and
// plays the reply; replay mode feeds a recorded session through the same
// event handler, so both modes render identically.

import { Microphone, Player, base64ToInt16, bytesToBase64, displayLevel } from "./audio.js";
import { TICK_MS, Waveform } from "./waveform.js";

const LATENCY_KEY = "speech_to_speech.turn_latency";
const REFERENCE_E2E_S = 3.17; // GPU server p50, docs/baselines.md
const URL_STORAGE_KEY = "rva-server-url";
const THEME_STORAGE_KEY = "rva-theme";
const VOICE_LEVEL = 0.12; // display level above which the user counts as talking
const VOICE_HANGOVER_MS = 700;

/** Latency rows, in pipeline order. Keys match the turn_latency metadata. */
const STAGES = [
  { key: "vad_decision_s", label: "VAD", stage: "vad", title: "Estimated end of speech until the VAD closes the turn" },
  { key: "stt_s", label: "STT", stage: "stt", title: "Final transcription of the turn" },
  { key: "llm_first_tts_s", label: "LLM", stage: "llm", title: "LLM start until the first text is sent to TTS" },
  { key: "tts_ttfa_s", label: "TTS", stage: "tts", title: "TTS start until its first audio chunk" },
  { key: "e2e_s", label: "E2E", stage: "e2e", title: "Estimated end of speech until the first reply audio (server)" },
];

/** @template {HTMLElement} T @param {string} id @returns {T} */
function $(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing`);
  return /** @type {T} */ (el);
}

const ui = {
  statusPill: $("status-pill"),
  statusText: $("status-text"),
  statusDetail: $("status-detail"),
  themeToggle: $("theme-toggle"),
  form: /** @type {HTMLFormElement} */ ($("endpoint-form")),
  url: /** @type {HTMLInputElement} */ ($("endpoint-url")),
  connect: /** @type {HTMLButtonElement} */ ($("connect-button")),
  demo: /** @type {HTMLButtonElement} */ ($("demo-button")),
  ribbon: $("demo-ribbon"),
  ribbonText: $("demo-ribbon-text"),
  ribbonExit: $("demo-exit"),
  vizState: $("viz-state"),
  pipeline: $("pipeline"),
  mic: /** @type {HTMLButtonElement} */ ($("mic-button")),
  micLabel: $("mic-label"),
  hint: $("controls-hint"),
  messages: $("messages"),
  messagesEmpty: $("messages-empty"),
  clear: $("clear-button"),
  latencyTurn: $("latency-turn"),
  headline: $("headline-e2e"),
  bars: $("latency-bars"),
  sparkline: $("sparkline"),
  history: $("history-body"),
};

const wave = new Waveform(/** @type {HTMLCanvasElement} */ ($("wave")));

/**
 * @typedef {{ el: HTMLElement, text: string }} Message
 * @typedef {{ index: number, values: Record<string, number | null>, status: string }} Turn
 */

const state = {
  /** @type {"vad" | "ptt"} */
  mode: "vad",
  /** @type {"offline" | "connecting" | "live" | "replay" | "error"} */
  conn: "offline",
  /** @type {WebSocket | null} */
  ws: null,
  /** @type {AudioContext | null} */
  ctx: null,
  /** @type {Microphone | null} */
  mic: null,
  /** @type {Player | null} */
  player: null,
  micOn: false,
  /** @type {Map<string, Message>} */
  users: new Map(),
  /** @type {Map<string, Message & { firstAudio: boolean }>} */
  agents: new Map(),
  /** @type {Turn[]} */
  turns: [],
  userSpeaking: false,
  awaitingReply: false,
  /** Last time the user's audio was above the voice threshold (ms, performance clock). */
  lastVoiceAt: 0,
  /** @type {Replay | null} */
  replay: null,
};

// ---------- Server events ----------

/** One handler for live and replayed events. @param {any} ev */
function handleEvent(ev) {
  switch (ev.type) {
    case "session.created":
      if (state.conn !== "replay") setConn("live", ev.session?.id);
      break;

    case "input_audio_buffer.speech_started":
      state.player?.clear();
      state.replay?.clearAgent();
      state.userSpeaking = true;
      state.awaitingReply = false;
      resetPipeline();
      setStage("vad", "active");
      userMessage(ev.item_id);
      break;

    case "input_audio_buffer.speech_stopped":
      state.userSpeaking = false;
      state.awaitingReply = true;
      setStage("vad", "done");
      setStage("stt", "active");
      break;

    case "conversation.item.input_audio_transcription.delta": {
      const msg = userMessage(ev.item_id);
      setText(msg, msg.text + (ev.delta || ""), true);
      setStage("stt", "active");
      break;
    }

    case "conversation.item.input_audio_transcription.completed": {
      const msg = userMessage(ev.item_id);
      setText(msg, (ev.transcript || "").trim() || "(no words recognised)", false);
      setStage("stt", "done");
      setStage("llm", "active");
      break;
    }

    case "conversation.item.input_audio_transcription.failed": {
      const msg = userMessage(ev.item_id);
      setText(msg, "Transcription failed", false);
      setStage("stt", "done");
      break;
    }

    case "response.created":
      agentMessage(ev.response?.id);
      break;

    case "response.output_audio_transcript.delta":
    case "response.output_text.delta": {
      const msg = agentMessage(ev.response_id);
      setText(msg, msg.text + (ev.delta || ""), true);
      break;
    }

    case "response.output_audio.delta": {
      const msg = agentMessage(ev.response_id);
      if (!msg.firstAudio) {
        msg.firstAudio = true;
        state.awaitingReply = false;
        setStage("llm", "done");
        setStage("tts", "active");
      }
      if (ev.delta && state.player) state.player.enqueue(base64ToInt16(ev.delta));
      if (ev.levels && state.replay) state.replay.queueAgent(ev.levels);
      break;
    }

    case "response.done":
      finishResponse(ev.response);
      break;

    case "error":
      systemNote(ev.error?.message || "Server error");
      break;
  }
}

/** @param {any} response */
function finishResponse(response) {
  if (!response?.id) return;
  const msg = agentMessage(response.id);
  state.awaitingReply = false;
  for (const stage of ["vad", "stt", "llm", "tts"]) setStage(stage, "done");

  const raw = response.metadata?.[LATENCY_KEY];
  /** @type {Record<string, number | null>} */
  let values = {};
  if (typeof raw === "string") {
    try {
      values = JSON.parse(raw);
    } catch {
      values = {};
    }
  }
  const status = response.status || "completed";
  setText(msg, msg.text.trim() || (status === "completed" ? "(no reply text)" : "(interrupted)"), false);
  if (status !== "completed") msg.el.dataset.status = status;

  const hasTiming = STAGES.some((s) => typeof values[s.key] === "number");
  if (!hasTiming) return;
  const turn = { index: state.turns.length + 1, values, status };
  state.turns.push(turn);
  addChips(msg.el, values, status);
  renderLatency(turn);
  renderHistory();
}

// ---------- Transcript ----------

/** @param {string} role @returns {HTMLElement} */
function messageElement(role) {
  ui.messagesEmpty.hidden = true;
  const li = document.createElement("li");
  li.className = "message";
  li.dataset.role = role;
  li.dataset.pending = "true";
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  li.innerHTML = `
    <span class="message-avatar" aria-hidden="true">${role === "user" ? "YOU" : "AI"}</span>
    <div class="message-body">
      <div class="message-meta"><span class="message-who">${role === "user" ? "You" : "Agent"}</span><time>${time}</time></div>
      <p class="message-text"></p>
    </div>`;
  ui.messages.append(li);
  scrollMessages();
  return li;
}

/** @param {string | undefined} id */
function userMessage(id) {
  const key = id || "user-unknown";
  let msg = state.users.get(key);
  if (!msg) {
    msg = { el: messageElement("user"), text: "" };
    state.users.set(key, msg);
  }
  return msg;
}

/** @param {string | undefined} id */
function agentMessage(id) {
  const key = id || "response-unknown";
  let msg = state.agents.get(key);
  if (!msg) {
    msg = { el: messageElement("agent"), text: "", firstAudio: false };
    state.agents.set(key, msg);
  }
  return msg;
}

/** @param {Message} msg @param {string} text @param {boolean} pending */
function setText(msg, text, pending) {
  msg.text = text;
  const p = msg.el.querySelector(".message-text");
  if (p) p.textContent = text;
  msg.el.dataset.pending = String(pending);
  scrollMessages();
}

/** @param {HTMLElement} el @param {Record<string, number | null>} values @param {string} status */
function addChips(el, values, status) {
  const chips = document.createElement("div");
  chips.className = "message-chips";
  for (const s of STAGES) {
    const v = values[s.key];
    if (typeof v !== "number") continue;
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.title = s.title;
    chip.innerHTML = `<span class="chip-dot" data-stage="${s.stage}"></span>${s.label.toLowerCase()} ${v.toFixed(2)} s`;
    chips.append(chip);
  }
  if (status !== "completed") {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = status;
    chips.append(chip);
  }
  el.querySelector(".message-body")?.append(chips);
  scrollMessages();
}

/** @param {string} text */
function systemNote(text) {
  ui.messagesEmpty.hidden = true;
  const li = document.createElement("li");
  li.className = "message-note";
  li.textContent = text;
  ui.messages.append(li);
  scrollMessages();
}

let scrollQueued = false;

/** Scroll the transcript to the newest line after the browser lays it out. */
function scrollMessages() {
  if (scrollQueued) return;
  scrollQueued = true;
  requestAnimationFrame(() => {
    scrollQueued = false;
    ui.messages.scrollTo({ top: ui.messages.scrollHeight });
  });
}

function clearConversation() {
  state.users.clear();
  state.agents.clear();
  state.turns = [];
  ui.messages.querySelectorAll(".message, .message-note").forEach((el) => el.remove());
  ui.messagesEmpty.hidden = false;
  resetPipeline();
  renderLatency(null);
  renderHistory();
}

// ---------- Pipeline strip ----------

/** @param {string} stage @param {"active" | "done"} status */
function setStage(stage, status) {
  const el = ui.pipeline.querySelector(`[data-stage="${stage}"]`);
  if (!(el instanceof HTMLElement)) return;
  el.dataset.active = String(status === "active");
  el.dataset.done = String(status === "done");
}

function resetPipeline() {
  ui.pipeline.querySelectorAll("[data-stage]").forEach((el) => {
    if (el instanceof HTMLElement) {
      el.dataset.active = "false";
      el.dataset.done = "false";
    }
  });
}

// ---------- Latency panel ----------

/** @param {number | null | undefined} v */
function fmt(v) {
  return typeof v === "number" ? v.toFixed(2) : "-";
}

/** @param {Turn | null} turn */
function renderLatency(turn) {
  const values = turn?.values ?? {};
  ui.latencyTurn.textContent = turn ? `Turn ${turn.index} · ${turn.status}` : "No turns yet";
  ui.headline.textContent = fmt(values.e2e_s);
  const max = Math.max(1, ...STAGES.map((s) => (typeof values[s.key] === "number" ? Number(values[s.key]) : 0)));
  ui.bars.replaceChildren();
  for (const s of STAGES) {
    const v = values[s.key];
    const dt = document.createElement("dt");
    dt.title = s.title;
    dt.innerHTML = `<span class="chip-dot" data-stage="${s.stage}"></span>${s.label}`;
    const track = document.createElement("dd");
    track.className = "bar-track";
    track.style.margin = "0";
    const fill = document.createElement("div");
    fill.className = "bar-fill";
    fill.style.setProperty("--stage", `var(--stage-${s.stage})`);
    track.append(fill);
    const value = document.createElement("dd");
    value.className = "bar-value";
    value.dataset.empty = String(typeof v !== "number");
    value.textContent = typeof v === "number" ? `${v.toFixed(2)} s` : "-";
    ui.bars.append(dt, track, value);
    requestAnimationFrame(() => {
      fill.style.width = typeof v === "number" ? `${Math.max(1.5, (v / max) * 100)}%` : "0";
    });
  }
}

function renderHistory() {
  const turns = state.turns.slice(-8);
  if (turns.length === 0) {
    ui.history.innerHTML = `<tr class="history-empty"><td colspan="5">Timings land here after each reply.</td></tr>`;
  } else {
    ui.history.replaceChildren(
      ...turns
        .slice()
        .reverse()
        .map((t) => {
          const tr = document.createElement("tr");
          const v = t.values;
          tr.innerHTML = `<td>#${t.index}</td><td>${fmt(v.stt_s)}</td><td>${fmt(v.llm_first_tts_s)}</td><td>${fmt(v.tts_ttfa_s)}</td><td>${fmt(v.e2e_s)}</td>`;
          return tr;
        }),
    );
  }
  renderSparkline();
}

function renderSparkline() {
  const svg = ui.sparkline;
  const W = 280;
  const H = 56;
  const points = state.turns.map((t) => t.values.e2e_s).filter((v) => typeof v === "number");
  const top = Math.max(REFERENCE_E2E_S, ...points.map(Number)) * 1.2;
  const y = (/** @type {number} */ v) => H - 6 - (v / top) * (H - 14);
  const refY = y(REFERENCE_E2E_S).toFixed(1);
  let body = `<line class="sparkline-ref" x1="0" x2="${W}" y1="${refY}" y2="${refY}"><title>GPU reference p50 ${REFERENCE_E2E_S} s</title></line>`;
  if (points.length > 0) {
    const step = points.length > 1 ? (W - 16) / (points.length - 1) : 0;
    const coords = points.map((v, i) => [8 + i * step, y(Number(v))]);
    if (coords.length === 1) coords.push([W - 8, coords[0][1]]);
    const line = coords.map(([x, yy]) => `${x.toFixed(1)},${yy.toFixed(1)}`).join(" ");
    const first = coords[0];
    const last = coords[coords.length - 1];
    body += `<polygon class="sparkline-area" points="${first[0].toFixed(1)},${H} ${line} ${last[0].toFixed(1)},${H}" />`;
    body += `<polyline class="sparkline-line" points="${line}" />`;
  }
  svg.innerHTML = body;
}

// ---------- Connection ----------

/** @param {typeof state.conn} conn @param {string} [detail] */
function setConn(conn, detail) {
  state.conn = conn;
  ui.statusPill.dataset.state = conn;
  const labels = {
    offline: "Offline",
    connecting: "Connecting",
    live: "Live",
    replay: "Replay",
    error: "Unreachable",
  };
  ui.statusText.textContent = labels[conn];
  ui.statusDetail.textContent = detail && conn === "live" ? ` · ${detail.slice(-6)}` : "";
  ui.statusPill.title = detail && conn === "live" ? `Session ${detail}` : "";
  const connected = conn === "live" || conn === "connecting";
  ui.connect.textContent = connected ? "Disconnect" : "Connect";
  ui.connect.dataset.connected = String(connected);
  ui.connect.disabled = conn === "replay";
  ui.url.disabled = connected || conn === "replay";
  ui.demo.disabled = connected;
  ui.mic.disabled = conn !== "live";
  if (conn !== "live") setMicOpen(false);
  updateMicUi();
}

async function connect() {
  const url = ui.url.value.trim();
  if (!url) return;
  localStorage.setItem(URL_STORAGE_KEY, url);
  ensureAudio();
  setConn("connecting");
  let ws;
  try {
    ws = new WebSocket(url);
  } catch {
    setConn("error");
    systemNote(`Not a valid WebSocket URL: ${url}`);
    return;
  }
  state.ws = ws;
  ws.onmessage = (message) => {
    try {
      handleEvent(JSON.parse(message.data));
    } catch (err) {
      console.error("Bad server event", err);
    }
  };
  ws.onclose = (event) => {
    if (state.ws !== ws) return;
    state.ws = null;
    const wasLive = state.conn === "live";
    state.mic?.stop();
    state.player?.clear();
    state.userSpeaking = false;
    state.awaitingReply = false;
    if (wasLive) {
      setConn("offline");
      systemNote(event.reason ? `Disconnected: ${event.reason}` : "Disconnected");
    } else {
      setConn("error");
      systemNote(event.reason || `Could not open ${url}. Is the server running?`);
    }
  };
}

function disconnect() {
  const ws = state.ws;
  state.ws = null;
  ws?.close();
  state.mic?.stop();
  state.player?.clear();
  state.userSpeaking = false;
  state.awaitingReply = false;
  setConn("offline");
}

function ensureAudio() {
  if (!state.ctx) {
    state.ctx = new AudioContext();
    state.player = new Player(state.ctx);
    state.mic = new Microphone(state.ctx, (frame) => {
      if (state.ws?.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({ type: "input_audio_buffer.append", audio: bytesToBase64(frame) }));
      }
    });
  }
  void state.ctx.resume();
}

// ---------- Microphone ----------

/** @param {boolean} open */
async function setMicOpen(open) {
  if (open && state.conn !== "live") return;
  if (open && state.mic && !state.mic.started) {
    try {
      await state.mic.start();
    } catch (err) {
      systemNote(`Microphone unavailable: ${err instanceof Error ? err.message : err}`);
      return;
    }
  }
  if (state.mic) state.mic.open = open;
  updateMicUi();
}

function updateMicUi() {
  const open = Boolean(state.mic?.open);
  const started = Boolean(state.mic?.started);
  ui.mic.dataset.live = String(open);
  ui.mic.dataset.armed = String(state.mode === "ptt" && started && !open);
  ui.mic.setAttribute("aria-pressed", String(open));
  if (state.mode === "vad") {
    ui.micLabel.textContent = open ? "Mic on" : "Mic off";
    ui.hint.textContent = "Hands-free: the server detects when you stop talking. Use headphones.";
  } else {
    ui.micLabel.textContent = open ? "Talking" : "Hold";
    ui.hint.textContent = "Push to talk: hold the button or the space bar while you speak.";
  }
}

/** @param {"vad" | "ptt"} mode */
function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".segmented-option").forEach((el) => {
    el.setAttribute("aria-checked", String(el instanceof HTMLElement && el.dataset.mode === mode));
  });
  void setMicOpen(false);
  updateMicUi();
}

// ---------- Replay ----------

class Replay {
  /** @param {any} trace */
  constructor(trace) {
    this.trace = trace;
    /** @type {any[]} */
    this.events = trace.events;
    this.index = 0;
    this.t0 = performance.now();
    /** Reply audio levels waiting to "play", one per level frame. @type {number[]} */
    this.agentLevels = [];
    this.levelFrameMs = trace.level_frame_ms || 40;
    /** @type {number | null} */
    this.playStart = null;
    /** @type {{ start_ms: number, frame_ms: number, levels: number[] }[]} */
    this.inputs = trace.inputs || [];
  }

  get finished() {
    return this.index >= this.events.length && !this.agentSpeaking;
  }

  /** Reply audio plays back at real time from its first chunk, like the live player. */
  get agentSpeaking() {
    if (this.playStart === null) return false;
    const played = (performance.now() - this.playStart) / this.levelFrameMs;
    if (played < this.agentLevels.length) return true;
    this.clearAgent();
    return false;
  }

  update() {
    const elapsed = performance.now() - this.t0;
    while (this.index < this.events.length && this.events[this.index].t <= elapsed) {
      handleEvent(this.events[this.index++]);
    }
  }

  userLevel() {
    const elapsed = performance.now() - this.t0;
    for (const input of this.inputs) {
      const i = Math.floor((elapsed - input.start_ms) / input.frame_ms);
      if (i >= 0 && i < input.levels.length) return displayLevel(input.levels[i]);
    }
    return 0;
  }

  /** @param {number[]} levels */
  queueAgent(levels) {
    if (!this.agentSpeaking) this.playStart = performance.now();
    this.agentLevels.push(...levels);
  }

  agentLevel() {
    if (!this.agentSpeaking || this.playStart === null) return 0;
    const i = Math.floor((performance.now() - this.playStart) / this.levelFrameMs);
    return displayLevel(this.agentLevels[i] ?? 0);
  }

  clearAgent() {
    this.agentLevels = [];
    this.playStart = null;
  }
}

async function startReplay() {
  let trace;
  try {
    const response = await fetch(new URL("./demo-session.json", import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    trace = await response.json();
  } catch (err) {
    systemNote(`Could not load the recorded session: ${err instanceof Error ? err.message : err}`);
    return;
  }
  disconnect();
  clearConversation();
  wave.clear();
  setConn("replay");
  ui.ribbon.hidden = false;
  ui.ribbonText.textContent = trace.meta?.description || "Recorded session. No server is connected.";
  state.replay = new Replay(trace);
}

function stopReplay() {
  state.replay = null;
  ui.ribbon.hidden = true;
  state.userSpeaking = false;
  state.awaitingReply = false;
  setConn("offline");
}

// ---------- Frame loop ----------

let tickOrigin = performance.now();
let ticks = 0;

function agentSpeaking() {
  if (state.replay) return state.replay.agentSpeaking;
  return Boolean(state.player?.playing);
}

/** @param {number} now */
function frame(now) {
  state.replay?.update();

  const due = Math.floor((now - tickOrigin) / TICK_MS);
  if (due - ticks > wave.capacity) ticks = due - wave.capacity;
  let pushed = false;
  while (ticks < due) {
    ticks++;
    const user = state.replay ? state.replay.userLevel() : (state.mic?.level() ?? 0);
    const agent = state.replay ? state.replay.agentLevel() : (state.player?.level() ?? 0);
    if (user > VOICE_LEVEL) state.lastVoiceAt = now;
    wave.push(user, agent);
    ui.mic.style.setProperty("--level", user.toFixed(3));
    pushed = true;
  }
  if (pushed) wave.draw();

  if (state.replay?.finished) {
    ui.ribbonText.textContent = "Replay finished. Every value above came from the recorded session.";
  }
  if (!agentSpeaking() && !state.awaitingReply && !state.userSpeaking) {
    const tts = ui.pipeline.querySelector('[data-stage="tts"]');
    if (tts instanceof HTMLElement && tts.dataset.active === "true") setStage("tts", "done");
  }
  renderVizState(now);
  requestAnimationFrame(frame);
}

/** @param {number} now */
function renderVizState(now) {
  /** @type {[string, string]} */
  let label;
  // The server can hold speech_stopped until its reply is ready, so the
  // user's own audio level decides between "hearing" and "thinking".
  if (state.userSpeaking) label = now - state.lastVoiceAt < VOICE_HANGOVER_MS ? ["Hearing you", "user"] : ["Thinking", "agent"];
  else if (agentSpeaking()) label = ["Speaking", "agent"];
  else if (state.awaitingReply) label = ["Thinking", "agent"];
  else if (state.conn === "live") {
    label = state.mode === "ptt" ? ["Hold the mic to talk", ""] : state.mic?.open ? ["Listening", ""] : ["Turn the mic on to talk", ""];
  } else if (state.conn === "replay") label = [state.replay?.finished ? "Replay finished" : "Replaying", ""];
  else if (state.conn === "connecting") label = ["Connecting", ""];
  else label = ["Connect to start a voice session", ""];
  if (ui.vizState.textContent !== label[0]) ui.vizState.textContent = label[0];
  ui.vizState.dataset.tone = label[1];
}

// ---------- Theme ----------

function applyThemeLabel() {
  const theme = document.documentElement.dataset.theme;
  ui.themeToggle.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
}

// ---------- Wiring ----------

function defaultUrl() {
  const params = new URLSearchParams(location.search);
  const fromQuery = params.get("server");
  if (fromQuery) return fromQuery;
  const saved = localStorage.getItem(URL_STORAGE_KEY);
  if (saved) return saved;
  if (location.protocol === "http:" || location.protocol === "https:") {
    return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/v1/realtime`;
  }
  return "ws://localhost:8765/v1/realtime";
}

ui.url.value = defaultUrl();

ui.form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (state.conn === "live" || state.conn === "connecting") disconnect();
  else void connect();
});

ui.demo.addEventListener("click", () => void startReplay());
ui.ribbonExit.addEventListener("click", stopReplay);
ui.clear.addEventListener("click", clearConversation);

ui.themeToggle.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem(THEME_STORAGE_KEY, next);
  wave.readColors();
  wave.draw();
  applyThemeLabel();
});

document.querySelectorAll(".segmented-option").forEach((el) => {
  el.addEventListener("click", () => {
    if (el instanceof HTMLElement) setMode(el.dataset.mode === "ptt" ? "ptt" : "vad");
  });
});

ui.mic.addEventListener("click", () => {
  if (state.mode === "vad") void setMicOpen(!state.mic?.open);
});
ui.mic.addEventListener("pointerdown", (event) => {
  if (state.mode !== "ptt" || ui.mic.disabled) return;
  ui.mic.setPointerCapture(event.pointerId);
  void setMicOpen(true);
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  ui.mic.addEventListener(type, () => {
    if (state.mode === "ptt") void setMicOpen(false);
  });
}

window.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.repeat || state.mode !== "ptt" || state.conn !== "live") return;
  if (event.target instanceof HTMLInputElement) return;
  event.preventDefault();
  void setMicOpen(true);
});
window.addEventListener("keyup", (event) => {
  if (event.code !== "Space" || state.mode !== "ptt") return;
  void setMicOpen(false);
});

applyThemeLabel();
setConn("offline");
renderLatency(null);
renderHistory();
requestAnimationFrame((now) => {
  tickOrigin = now;
  frame(now);
});

if (new URLSearchParams(location.search).has("demo")) void startReplay();
