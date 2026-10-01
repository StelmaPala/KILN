class KilnRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunkSize = 4096;
    this.left = new Float32Array(this.chunkSize);
    this.right = new Float32Array(this.chunkSize);
    this.offset = 0;
    this.stopping = false;
    this.port.onmessage = (event) => {
      if (event.data?.type === "stop") {
        this.stopping = true;
        this.flush();
        this.port.postMessage({ stopped: true });
      }
    };
  }

  flush() {
    if (this.offset === 0) return;
    const left = this.left.slice(0, this.offset);
    const right = this.right.slice(0, this.offset);
    this.left = new Float32Array(this.chunkSize);
    this.right = new Float32Array(this.chunkSize);
    this.offset = 0;
    this.port.postMessage({ left, right }, [left.buffer, right.buffer]);
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (output) {
      for (const channel of output) channel.fill(0);
    }
    if (this.stopping) return false;
    const input = inputs[0];
    if (!input?.[0]) return true;
    const left = input[0];
    const right = input[1] || left;
    for (let index = 0; index < left.length; index += 1) {
      this.left[this.offset] = left[index];
      this.right[this.offset] = right[index];
      this.offset += 1;
      if (this.offset === this.chunkSize) this.flush();
    }
    return true;
  }
}

registerProcessor("kiln-recorder-processor", KilnRecorderProcessor);
