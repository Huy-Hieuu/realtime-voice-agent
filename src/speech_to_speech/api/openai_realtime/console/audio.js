// @ts-check
// Browser audio for the console: microphone capture to 16 kHz PCM16, and
// gapless playback of the server's 16 kHz PCM16 reply chunks.

export const PIPELINE_RATE = 16000;

/** Map an RMS value to a 0..1 display level; speech RMS sits around 0.02-0.3. @param {number} rms */
export function displayLevel(rms) {
  return Math.min(1, Math.sqrt(Math.max(0, rms)) * 1.9);
}

/** @param {AnalyserNode} analyser @param {Float32Array<ArrayBuffer>} scratch */
export function analyserRms(analyser, scratch) {
  analyser.getFloatTimeDomainData(scratch);
  let sum = 0;
  for (let i = 0; i < scratch.length; i++) sum += scratch[i] * scratch[i];
  return Math.sqrt(sum / scratch.length);
}

/** @param {ArrayBuffer} buffer */
export function bytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + step)));
  }
  return btoa(binary);
}

/** @param {string} b64 */
export function base64ToInt16(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length & ~1);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

export class Microphone {
  /** @param {AudioContext} ctx @param {(frame: ArrayBuffer) => void} onFrame */
  constructor(ctx, onFrame) {
    this.ctx = ctx;
    this.onFrame = onFrame;
    /** @type {MediaStream | null} */
    this.stream = null;
    /** @type {AudioWorkletNode | null} */
    this.node = null;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.scratch = new Float32Array(this.analyser.fftSize);
    /** When false, frames are replaced by silence so server VAD can still end the turn. */
    this.open = false;
    this.silence = new Int16Array(320).buffer;
  }

  get started() {
    return this.stream !== null;
  }

  async start() {
    if (this.stream) return;
    await this.ctx.audioWorklet.addModule(new URL("./mic-worklet.js", import.meta.url));
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const source = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "mic-capture");
    this.node.port.onmessage = (event) => this.onFrame(this.open ? event.data : this.silence);
    source.connect(this.analyser);
    source.connect(this.node);
    // The worklet must reach the graph's destination to keep processing; its output is silent.
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    this.node.connect(mute).connect(this.ctx.destination);
  }

  stop() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.node?.disconnect();
    this.stream = null;
    this.node = null;
    this.open = false;
  }

  /** Current input level, 0 when the mic is closed. */
  level() {
    if (!this.stream || !this.open) return 0;
    return displayLevel(analyserRms(this.analyser, this.scratch));
  }
}

export class Player {
  /** @param {AudioContext} ctx */
  constructor(ctx) {
    this.ctx = ctx;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.scratch = new Float32Array(this.analyser.fftSize);
    this.analyser.connect(ctx.destination);
    this.nextTime = 0;
    /** @type {Set<AudioBufferSourceNode>} */
    this.sources = new Set();
  }

  /** Queue one PCM16 chunk right after the previous one. */
  /** @param {Int16Array} pcm */
  enqueue(pcm) {
    if (pcm.length === 0) return;
    const buffer = this.ctx.createBuffer(1, pcm.length, PIPELINE_RATE);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) data[i] = pcm[i] / 0x8000;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser);
    const startAt = Math.max(this.ctx.currentTime + 0.04, this.nextTime);
    source.start(startAt);
    this.nextTime = startAt + buffer.duration;
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
  }

  /** Stop everything queued, for barge-in or disconnect. */
  clear() {
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    this.sources.clear();
    this.nextTime = 0;
  }

  get playing() {
    return this.nextTime > this.ctx.currentTime;
  }

  level() {
    return this.playing ? displayLevel(analyserRms(this.analyser, this.scratch)) : 0;
  }
}
