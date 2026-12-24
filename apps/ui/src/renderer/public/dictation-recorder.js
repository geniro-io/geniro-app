/* global AudioWorkletProcessor, registerProcessor */
const BLOCK_SAMPLES = 2000;

class DictationRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(BLOCK_SAMPLES);
    this.filled = 0;
    this.stopped = false;
    this.port.onmessage = () => {
      this.stopped = true;
      this.port.postMessage({
        samples: this.block.slice(0, this.filled),
        last: true,
      });
    };
  }

  process([input]) {
    const samples = input[0];
    if (this.stopped) {
      return false;
    }
    if (samples !== undefined) {
      for (const sample of samples) {
        this.block[this.filled] = sample;
        this.filled += 1;
        if (this.filled === BLOCK_SAMPLES) {
          this.port.postMessage({ samples: this.block.slice(), last: false });
          this.filled = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('dictation-recorder', DictationRecorder);
