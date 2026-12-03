
class PCMProcessor extends AudioWorkletProcessor {

    constructor() {
        super();

        this.buffer = [];

        this.batchSize = 4000;

        this.port.onmessage = (event) => {

            if (event.data.type === "flush") {

                // Send remaining audio samples
                if (this.buffer.length > 0) {

                    const audioData = new Float32Array(
                        this.buffer
                    );

                    this.buffer = [];

                    this.port.postMessage(
                        audioData,
                        [audioData.buffer]
                    );

                }

                // Notify frontend that all samples were sent
                this.port.postMessage({
                    type: "flushed"
                });

            }

        };

    }

    process(inputs) {

        const input = inputs[0];

        if (input && input[0]) {

            const samples = input[0];

            for (let i = 0; i < samples.length; i++) {

                this.buffer.push(samples[i]);

            }

            while (this.buffer.length >= this.batchSize) {

                const batch = this.buffer.splice(
                    0,
                    this.batchSize
                );

                const audioData = new Float32Array(batch);

                this.port.postMessage(
                    audioData,
                    [audioData.buffer]
                );

            }

        }

        return true;
    }

}

registerProcessor("pcm-processor", PCMProcessor);
