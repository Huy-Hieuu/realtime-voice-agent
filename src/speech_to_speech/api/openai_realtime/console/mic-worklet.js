// @ts-nocheck - AudioWorkletGlobalScope globals are not in the DOM lib.
// Downsamples the microphone to 16 kHz mono PCM16 and posts 20 ms frames.
// Box-filter decimation: each output sample is the mean of the input samples
// that fall in its window, which also works for non-integer rate ratios.

const TARGET_RATE = 16000;
const FRAME_SAMPLES = 320; // 20 ms at 16 kHz

class MicCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / TARGET_RATE;
    this.acc = 0;
    this.accCount = 0;
    this.pos = 0; // input samples consumed into the current output window
    this.frame = new Int16Array(FRAME_SAMPLES);
    this.frameLen = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i++) {
      this.acc += channel[i];
      this.accCount++;
      this.pos++;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        const sample = Math.max(-1, Math.min(1, this.acc / this.accCount));
        this.acc = 0;
        this.accCount = 0;
        this.frame[this.frameLen++] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        if (this.frameLen === FRAME_SAMPLES) {
          this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
          this.frame = new Int16Array(FRAME_SAMPLES);
          this.frameLen = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("mic-capture", MicCapture);
