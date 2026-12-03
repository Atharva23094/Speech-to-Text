
import { useRef, useState } from "react";
import {
    Activity,
    AudioLines,
    Check,
    CircleStop,
    Copy,
    FileText,
    LoaderCircle,
    Mic,
    Radio,
    ShieldCheck,
} from "lucide-react";

function App() {

    // ------------------------------------------
    // REACT STATES
    // ------------------------------------------

    const [isRecording, setIsRecording] = useState(false);

    const [isFinalizing, setIsFinalizing] = useState(false);

    const [status, setStatus] = useState(
        "Click the microphone to start speaking"
    );

    const [transcription, setTranscription] = useState("");

    const [language, setLanguage] = useState("English");

    const [receivedChunks, setReceivedChunks] = useState(0);

    const [copied, setCopied] = useState(false);

    // Live microphone waveform levels (visual only; audio sent to Whisper is unchanged).
    const [waveformLevels, setWaveformLevels] = useState<number[]>(
        Array.from({ length: 36 }, () => 3)
    );


    // ------------------------------------------
    // REFERENCES
    // ------------------------------------------

    const websocketRef = useRef<WebSocket | null>(null);

    const audioContextRef = useRef<AudioContext | null>(null);

    const streamRef = useRef<MediaStream | null>(null);

    const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);

    const workletRef = useRef<AudioWorkletNode | null>(null);

    const gainRef = useRef<GainNode | null>(null);

    const analyserRef = useRef<AnalyserNode | null>(null);

    const waveformFrameRef = useRef<number | null>(null);

    const isRecordingRef = useRef(false);

    const isStartingRef = useRef(false);

    const isStoppingRef = useRef(false);

    const finalReceivedRef = useRef(false);

    const hasErrorRef = useRef(false);

    const flushTimeoutRef = useRef<number | null>(null);


    // ------------------------------------------
    // AUDIO RESAMPLING
    // ------------------------------------------

    const resampleAudio = (
        input: Float32Array,
        inputRate: number,
        outputRate: number
    ): Float32Array => {

        if (inputRate === outputRate) {
            return input;
        }

        const ratio = inputRate / outputRate;

        const outputLength = Math.floor(input.length / ratio);

        const output = new Float32Array(outputLength);

        for (let i = 0; i < outputLength; i++) {

            const position = i * ratio;

            const index = Math.floor(position);

            const fraction = position - index;

            const nextIndex = Math.min(
                index + 1,
                input.length - 1
            );

            output[i] =
                input[index] * (1 - fraction) +
                input[nextIndex] * fraction;

        }

        return output;
    };


    // ------------------------------------------
    // FLOAT32 TO PCM16 CONVERSION
    // ------------------------------------------

    const convertToPCM16 = (
        audio: Float32Array
    ): ArrayBuffer => {

        const pcmData = new Int16Array(audio.length);

        for (let i = 0; i < audio.length; i++) {

            const sample = Math.max(
                -1,
                Math.min(1, audio[i])
            );

            pcmData[i] =
                sample < 0
                    ? sample * 32768
                    : sample * 32767;

        }

        return pcmData.buffer as ArrayBuffer;
    };


    // ------------------------------------------
    // UPDATE TRANSCRIPTION
    // ------------------------------------------

    const updateTranscription = (response: any) => {

        setTranscription(response.text || "");

        setLanguage(
            response.language === "en"
                ? "English"
                : response.language || "English"
        );

    };


    // ------------------------------------------
    // LIVE WAVEFORM VISUALIZER
    // Reads microphone volume locally. It does not modify or send extra audio.
    // ------------------------------------------

    const startWaveformVisualizer = (analyser: AnalyserNode) => {

        const frequencyData = new Uint8Array(analyser.frequencyBinCount);
        let lastUiUpdate = 0;

        const draw = (timestamp: number) => {

            if (analyserRef.current !== analyser) {
                return;
            }

            analyser.getByteFrequencyData(frequencyData);

            // Sample the spectrum into 36 smooth bars.
            const bars = Array.from({ length: 36 }, (_, index) => {
                const bin = Math.min(
                    frequencyData.length - 1,
                    Math.floor((index / 36) * frequencyData.length)
                );
                const volume = frequencyData[bin] / 255;
                return Math.max(3, Math.min(42, 3 + volume * 78));
            });

            // Limit React updates to about 30 FPS to keep rendering lightweight.
            if (timestamp - lastUiUpdate >= 33) {
                setWaveformLevels(bars);
                lastUiUpdate = timestamp;
            }

            waveformFrameRef.current = window.requestAnimationFrame(draw);
        };

        if (waveformFrameRef.current !== null) {
            window.cancelAnimationFrame(waveformFrameRef.current);
        }

        waveformFrameRef.current = window.requestAnimationFrame(draw);
    };


    // ------------------------------------------
    // CLEANUP AUDIO RESOURCES
    // ------------------------------------------

    const cleanupAudio = () => {

        if (waveformFrameRef.current !== null) {
            window.cancelAnimationFrame(waveformFrameRef.current);
            waveformFrameRef.current = null;
        }

        if (analyserRef.current) {
            analyserRef.current.disconnect();
            analyserRef.current = null;
        }

        setWaveformLevels(Array.from({ length: 36 }, () => 3));

        if (flushTimeoutRef.current !== null) {

            window.clearTimeout(flushTimeoutRef.current);

            flushTimeoutRef.current = null;

        }

        if (workletRef.current) {

            workletRef.current.port.onmessage = null;

            workletRef.current.disconnect();

            workletRef.current = null;

        }

        if (sourceRef.current) {

            sourceRef.current.disconnect();

            sourceRef.current = null;

        }

        if (gainRef.current) {

            gainRef.current.disconnect();

            gainRef.current = null;

        }

        if (streamRef.current) {

            streamRef.current.getTracks().forEach(
                track => track.stop()
            );

            streamRef.current = null;

        }

        if (audioContextRef.current) {

            const context = audioContextRef.current;

            audioContextRef.current = null;

            void context.close();

        }

    };


    // ------------------------------------------
    // CLEANUP ALL RESOURCES
    // ------------------------------------------

    const cleanupConnection = () => {

        cleanupAudio();

        const websocket = websocketRef.current;

        // Clear reference before closing.
        // This prevents onclose from treating
        // our intentional closure as an error.

        websocketRef.current = null;

        if (
            websocket &&
            websocket.readyState !== WebSocket.CLOSED
        ) {

            websocket.close(
                1000,
                "Session completed"
            );

        }

        isRecordingRef.current = false;

        isStartingRef.current = false;

        isStoppingRef.current = false;

        setIsRecording(false);

        setIsFinalizing(false);

    };


    // ------------------------------------------
    // START RECORDING
    // ------------------------------------------

    const startRecording = async () => {

        if (
            isRecordingRef.current ||
            isStartingRef.current ||
            isStoppingRef.current
        ) {
            return;
        }

        isStartingRef.current = true;

        finalReceivedRef.current = false;

        hasErrorRef.current = false;

        try {

            setStatus("Requesting microphone permission...");

            setTranscription("");

            setReceivedChunks(0);

            setLanguage("English");

            setIsFinalizing(false);


            // ----------------------------------
            // 1. ACCESS MICROPHONE
            // ----------------------------------

            const stream = await navigator.mediaDevices.getUserMedia({

                audio: {
                    channelCount: 1,
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }

            });

            streamRef.current = stream;


            // ----------------------------------
            // 2. CREATE AUDIO CONTEXT
            // ----------------------------------

            const audioContext = new AudioContext({

                sampleRate: 16000

            });

            audioContextRef.current = audioContext;

            await audioContext.resume();

            if (audioContext.sampleRate !== 16000) {

                throw new Error(
                    `Expected 16000 Hz audio, received ${audioContext.sampleRate} Hz`
                );

            }


            // ----------------------------------
            // 3. LOAD AUDIOWORKLET
            // ----------------------------------

            setStatus("Initializing audio processor...");

            await audioContext.audioWorklet.addModule(
                "/pcm-processor.js"
            );


            // ----------------------------------
            // 4. ESTABLISH WEBSOCKET
            // ----------------------------------

            setStatus("Connecting to backend...");

            const websocket = new WebSocket(
                "ws://127.0.0.1:8000/ws/transcribe"
            );

            websocket.binaryType = "arraybuffer";

            websocketRef.current = websocket;


            // ----------------------------------
            // 5. HANDLE BACKEND MESSAGES
            // ----------------------------------

            websocket.onmessage = (event) => {

                try {

                    const response = JSON.parse(event.data);

                    console.log(
                        "Backend message:",
                        response
                    );


                    // Connection established

                    if (response.type === "connected") {

                        console.log(
                            "WebSocket connected successfully"
                        );

                    }


                    // Interim transcription

                    else if (
                        response.type === "transcription_update"
                    ) {

                        updateTranscription(response);

                        if (!isStoppingRef.current) {

                            setStatus(
                                "Live preview — the final model will refine this when you stop."
                            );

                        }

                    }


                    // Final transcription

                    else if (
                        response.type === "final_transcription" ||
                        response.type === "transcription_complete"
                    ) {

                        console.log(
                            "Final transcription received:",
                            response.text
                        );

                        finalReceivedRef.current = true;

                        updateTranscription(response);

                        setStatus(
                            "Transcription completed"
                        );

                        // Close the connection only after
                        // receiving the complete transcript.

                        cleanupConnection();

                    }


                    // Interim warning: keep the WebSocket alive.
                    // The final Large V3 Turbo transcription can still run.

                    else if (response.type === "warning") {

                        console.warn(
                            "Backend warning:",
                            response.message
                        );

                        if (!isStoppingRef.current) {
                            setStatus(
                                "Live preview temporarily unavailable. Keep speaking; final transcription will still run."
                            );
                        }

                    }


                    // Backend error

                    else if (response.type === "error") {

                        console.error(
                            "Backend error:",
                            response.message
                        );

                        hasErrorRef.current = true;

                        setStatus(
                            `Error: ${response.message}`
                        );

                        cleanupConnection();

                    }

                } catch (error) {

                    console.error(
                        "Error processing backend response:",
                        error
                    );

                }

            };


            // ----------------------------------
            // WEBSOCKET ERROR
            // ----------------------------------

            websocket.onerror = () => {

                console.error(
                    "WebSocket connection error"
                );

                hasErrorRef.current = true;

                setStatus(
                    "WebSocket connection error"
                );

                if (websocketRef.current === websocket) {

                    cleanupConnection();

                }

            };


            // ----------------------------------
            // WEBSOCKET CLOSE
            // ----------------------------------

            websocket.onclose = (event) => {

                console.log(
                    "WebSocket closed:",
                    event.code,
                    event.reason
                );

                // Ignore intentional closure.
                // cleanupConnection clears this reference
                // before calling websocket.close().

                if (websocketRef.current !== websocket) {
                    return;
                }

                const wasStopping = isStoppingRef.current;

                cleanupAudio();

                websocketRef.current = null;

                isRecordingRef.current = false;

                isStartingRef.current = false;

                isStoppingRef.current = false;

                setIsRecording(false);

                setIsFinalizing(false);

                if (!finalReceivedRef.current && !hasErrorRef.current) {

                    setStatus(
                        wasStopping
                            ? "Connection closed before final transcription was received"
                            : "WebSocket connection closed unexpectedly"
                    );

                }

            };


            // Wait for WebSocket connection

            await new Promise<void>((resolve, reject) => {

                const timeout = window.setTimeout(() => {

                    reject(
                        new Error("WebSocket connection timed out")
                    );

                }, 10000);

                websocket.addEventListener(
                    "open",
                    () => {

                        window.clearTimeout(timeout);

                        resolve();

                    },
                    { once: true }
                );

                websocket.addEventListener(
                    "error",
                    () => {

                        window.clearTimeout(timeout);

                        reject(
                            new Error("WebSocket connection failed")
                        );

                    },
                    { once: true }
                );

                websocket.addEventListener(
                    "close",
                    () => {

                        window.clearTimeout(timeout);

                        reject(
                            new Error("WebSocket closed before connecting")
                        );

                    },
                    { once: true }
                );

            });


            // ----------------------------------
            // 6. CREATE MICROPHONE SOURCE
            // ----------------------------------

            const source = audioContext.createMediaStreamSource(
                stream
            );

            sourceRef.current = source;


            // ----------------------------------
            // 7. CREATE ANALYSER FOR LIVE WAVEFORM
            // ----------------------------------

            const analyser = audioContext.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.82;
            analyserRef.current = analyser;

            // ----------------------------------
            // 8. CREATE AUDIOWORKLET
            // ----------------------------------

            const worklet = new AudioWorkletNode(
                audioContext,
                "pcm-processor"
            );

            workletRef.current = worklet;


            // ----------------------------------
            // 9. CREATE SILENT GAIN NODE
            // ----------------------------------

            const gain = audioContext.createGain();

            gain.gain.value = 0;

            gainRef.current = gain;


            // ----------------------------------
            // 10. HANDLE AUDIOWORKLET MESSAGES
            // ----------------------------------

            worklet.port.onmessage = (event) => {

                const data = event.data;


                // Audio samples

                if (data instanceof Float32Array) {

                    if (
                        websocket.readyState !== WebSocket.OPEN
                    ) {
                        return;
                    }

                    const resampledAudio = resampleAudio(
                        data,
                        audioContext.sampleRate,
                        16000
                    );

                    const pcmBuffer = convertToPCM16(
                        resampledAudio
                    );

                    websocket.send(pcmBuffer);

                    setReceivedChunks(
                        previous => previous + 1
                    );

                    return;

                }


                // AudioWorklet flush completed

                if (data?.type === "flushed") {

                    console.log(
                        "AUDIOWORKLET FLUSH CONFIRMED"
                    );

                    if (flushTimeoutRef.current !== null) {

                        window.clearTimeout(
                            flushTimeoutRef.current
                        );

                        flushTimeoutRef.current = null;

                    }

                    if (
                        websocket.readyState !== WebSocket.OPEN
                    ) {

                        hasErrorRef.current = true;

                        setStatus(
                            "WebSocket disconnected during finalization"
                        );

                        cleanupConnection();

                        return;

                    }


                    // Send end-of-audio control message

                    console.log(
                        "SENDING END_OF_AUDIO TO BACKEND"
                    );

                    websocket.send(
                        JSON.stringify({
                            type: "end_of_audio"
                        })
                    );

                    setStatus(
                        "Recording stopped. Completing final transcription..."
                    );


                    // Audio is no longer required.
                    // Keep the WebSocket open.

                    cleanupAudio();

                }

            };


            // ----------------------------------
            // 11. CONNECT AUDIO NODES
            // ----------------------------------

            // Route audio through the analyser before the existing worklet.
            // The analyser is pass-through and does not alter the PCM stream.
            source.connect(analyser);
            analyser.connect(worklet);
            startWaveformVisualizer(analyser);

            worklet.connect(gain);

            gain.connect(audioContext.destination);


            isRecordingRef.current = true;

            isStartingRef.current = false;

            setIsRecording(true);

            setStatus(
                "Connected. Listening to microphone..."
            );

            console.log(
                "Audio streaming started successfully"
            );

        } catch (error) {

            console.error(
                "Recording initialization failed:",
                error
            );

            hasErrorRef.current = true;

            setStatus(
                error instanceof Error
                    ? error.message
                    : "Unable to start recording"
            );

            cleanupConnection();

        } finally {

            isStartingRef.current = false;

        }

    };


    // ------------------------------------------
    // STOP RECORDING
    // ------------------------------------------

    const stopRecording = () => {

        if (
            !isRecordingRef.current ||
            isStoppingRef.current
        ) {
            return;
        }

        console.log(
            "Stopping microphone recording..."
        );

        isStoppingRef.current = true;

        isRecordingRef.current = false;

        setIsRecording(false);

        setIsFinalizing(true);

        setStatus(
            "Stopping microphone and preparing final transcription..."
        );


        // 1. Stop microphone immediately

        if (streamRef.current) {

            streamRef.current.getTracks().forEach(
                track => track.stop()
            );

            streamRef.current = null;

        }


        // 2. Disconnect microphone source

        sourceRef.current?.disconnect();

        sourceRef.current = null;


        // 3. Get active AudioWorklet

        const worklet = workletRef.current;

        const websocket = websocketRef.current;


        if (!worklet || !websocket) {

            hasErrorRef.current = true;

            setStatus(
                "Unable to finalize: audio connection missing"
            );

            cleanupConnection();

            return;

        }


        if (websocket.readyState !== WebSocket.OPEN) {

            hasErrorRef.current = true;

            setStatus(
                "WebSocket connection lost before finalization"
            );

            cleanupConnection();

            return;

        }


        // 4. Set flush timeout

        flushTimeoutRef.current = window.setTimeout(() => {

            console.error(
                "AudioWorklet flush timed out"
            );

            hasErrorRef.current = true;

            setStatus(
                "Error: AudioWorklet did not finish flushing audio"
            );

            cleanupConnection();

        }, 5000);


        // 5. Ask AudioWorklet to flush remaining samples

        console.log(
            "Sending flush command to AudioWorklet..."
        );

        worklet.port.postMessage({
            type: "flush"
        });


        // IMPORTANT:
        // Do not close WebSocket here.
        // Wait for the flushed acknowledgement.
        // Then send end_of_audio.
        // Finally wait for final_transcription.

    };


    // ------------------------------------------
    // MICROPHONE BUTTON HANDLER
    // ------------------------------------------

    const handleToggle = () => {

        if (
            isStartingRef.current ||
            isStoppingRef.current
        ) {
            return;
        }

        if (isRecordingRef.current) {

            stopRecording();

        } else {

            void startRecording();

        }

    };


    // ------------------------------------------
    // COPY TRANSCRIPTION
    // ------------------------------------------

    const copyTranscription = async () => {
        if (!transcription.trim()) return;

        try {
            await navigator.clipboard.writeText(transcription);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
        } catch (error) {
            console.error("Unable to copy transcription:", error);
            setStatus("Could not copy text. Check browser clipboard permissions.");
        }
    };


    // ------------------------------------------
    // FRONTEND UI
    // ------------------------------------------

    const statusLabel = isFinalizing
        ? "Finalizing recording"
        : isRecording
            ? "Listening"
            : finalReceivedRef.current
                ? "Transcription complete"
                : "Ready";

    const statusDescription = isFinalizing
        ? "Large V3 Turbo is processing your complete recording."
        : isRecording
            ? "Speak naturally. Your words will appear here as the preview updates."
            : finalReceivedRef.current
                ? "Your final transcription is ready."
                : status;

    return (
        <div className="h-[100dvh] w-full overflow-hidden bg-[#05070D] text-[#F1F5FF]">
            <div className="flex h-full min-h-0 flex-col">
                {/* Top navigation */}
                <header className="flex h-[68px] shrink-0 items-center justify-between border-b border-[#1D2B43] bg-[#090E18] px-5 sm:px-8">
                    <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#3B82F6]/35 bg-[#3B82F6]/15 text-[#60A5FA]">
                            <AudioLines size={19} strokeWidth={2} />
                        </div>
                        <div className="min-w-0">
                            <div className="truncate text-sm font-semibold tracking-wide text-[#F1F5FF]">
                                Speech to text
                            </div>
                            <div className="hidden text-[10px] uppercase tracking-[0.2em] text-[#91A8CC] sm:block">
                                Speech recognition workspace
                            </div>
                        </div>
                    </div>
                </header>

                {/* Main workspace: fixed to viewport, no page scrolling */}
                <main className="mx-auto grid min-h-0 w-full max-w-[1600px] flex-1 grid-cols-1 gap-4 overflow-hidden p-4 sm:p-5 lg:grid-cols-[minmax(270px,0.78fr)_minmax(0,1.55fr)] lg:gap-5 lg:p-6">
                    {/* Left: recording controls */}
                    <section className="flex min-h-0 flex-col rounded-2xl border border-[#22324D] bg-[#0D1422] p-5 sm:p-6 lg:p-7">
                        <div>
                            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#3B82F6]">
                                Workspace
                            </p>
                            <h1 className="mt-2 text-xl font-semibold tracking-tight text-white sm:text-2xl">
                                Speech to text
                            </h1>
                            <p className="mt-2 max-w-sm text-xs leading-5 text-[#A8B8D4] sm:text-sm">
                                Convert your speech into clear, accurate text in real time.
                            </p>
                        </div>

                        <div className="flex min-h-0 flex-1 flex-col items-center justify-center py-4">
                            <div className={`relative flex h-32 w-32 items-center justify-center rounded-full border ${
                                isRecording
                                    ? "border-[#3B82F6]/40 bg-[#3B82F6]/[0.08]"
                                    : "border-[#3B82F6]/35 bg-[#3B82F6]/[0.09]"
                            }`}>
                                {isRecording && (
                                    <>
                                        <span className="absolute inset-[-9px] animate-ping rounded-full border border-[#3B82F6]/30" />
                                        <span className="absolute inset-[-18px] rounded-full border border-[#3B82F6]/[0.12]" />
                                    </>
                                )}
                                <div className={`flex h-20 w-20 items-center justify-center rounded-full shadow-xl transition-colors ${
                                    isRecording
                                        ? "bg-[#3B82F6] text-[#061326] shadow-[#3B82F6]/20"
                                        : "bg-[#3B82F6] text-white shadow-[#1D4ED8]/30"
                                }`}>
                                    {isFinalizing
                                        ? <LoaderCircle size={31} className="animate-spin" />
                                        : isRecording
                                            ? <AudioLines size={32} strokeWidth={1.8} />
                                            : <Mic size={32} strokeWidth={1.8} />
                                    }
                                </div>
                            </div>

                            {/* Microphone-reactive sound bars */}
                            <div
                                className="mt-5 flex h-12 w-full max-w-[300px] items-center justify-center gap-[3px] rounded-xl border border-[#22324D]/80 bg-[#070C16]/70 px-3"
                                aria-label={isRecording ? "Live microphone audio waveform" : "Audio waveform idle"}
                            >
                                {waveformLevels.map((level, index) => (
                                    <span
                                        key={index}
                                        className="w-[3px] rounded-full"
                                        style={{
                                            height: `${isRecording ? level : 3}px`,
                                            backgroundColor: "#3B82F6",
                                            opacity: isRecording ? 0.95 : 0.45,
                                            transition: "height 70ms ease-out, opacity 180ms ease-out",
                                        }}
                                    />
                                ))}
                            </div>

                            <div className="mt-5 text-center">
                                <div className="flex items-center justify-center gap-2">
                                    <span className={`h-2 w-2 rounded-full ${
                                        isRecording
                                            ? "animate-pulse bg-[#3B82F6]"
                                            : isFinalizing
                                                ? "animate-pulse bg-[#3B82F6]"
                                                : "bg-[#60A5FA]"
                                    }`} />
                                    <h2 className="text-base font-semibold text-[#F1F5FF]">
                                        {statusLabel}
                                    </h2>
                                </div>
                                <p className="mx-auto mt-2 max-w-[300px] text-xs leading-5 text-[#A8B8D4]">
                                    {statusDescription}
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={handleToggle}
                                disabled={isFinalizing || isStartingRef.current || isStoppingRef.current}
                                className={`mt-7 inline-flex min-h-12 w-full max-w-[260px] items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-[#60A5FA]/60 focus:ring-offset-2 focus:ring-offset-[#05070D] disabled:cursor-not-allowed disabled:opacity-50 ${
                                    isRecording
                                        ? "bg-[#3B82F6] text-[#061326] shadow-lg shadow-[#3B82F6]/15 hover:bg-[#60A5FA]"
                                        : "bg-[#3B82F6] text-white shadow-lg shadow-[#1D4ED8]/25 hover:bg-[#60A5FA]"
                                }`}
                            >
                                {isRecording
                                    ? <><CircleStop size={17} /> Stop recording</>
                                    : isFinalizing
                                        ? <><LoaderCircle size={17} className="animate-spin" /> Processing audio</>
                                        : <><Mic size={17} /> Start recording</>
                                }
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-3 border-t border-[#22324D] pt-4">
                            <div className="rounded-xl bg-[#0A111D] p-3">
                                <div className="flex items-center gap-2 text-[#9AABC8]">
                                    <Radio size={13} />
                                    <span className="text-[10px] uppercase tracking-wider">Connection</span>
                                </div>
                                <p className="mt-2 text-xs font-medium text-[#F1F5FF]">
                                    {isRecording ? "Streaming" : isFinalizing ? "Processing" : "Standby"}
                                </p>
                            </div>
                            <div className="rounded-xl bg-[#0A111D] p-3">
                                <div className="flex items-center gap-2 text-[#9AABC8]">
                                    <Activity size={13} />
                                    <span className="text-[10px] uppercase tracking-wider">Audio packets</span>
                                </div>
                                <p className="mt-2 text-xs font-medium tabular-nums text-[#F1F5FF]">
                                    {receivedChunks.toLocaleString("en-IN")}
                                </p>
                            </div>
                        </div>

                        <div className="mt-3 flex items-center justify-center gap-1.5 text-[10px] text-[#91A8CC]">
                            <ShieldCheck size={12} className="text-[#60A5FA]" />
                            <span>Audio is processed by your local backend</span>
                        </div>
                    </section>

                    {/* Right: transcription workspace */}
                    <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[#22324D] bg-[#0D1422]">
                        <div className="flex shrink-0 items-center justify-between border-b border-[#22324D] px-5 py-4 sm:px-6">
                            <div className="flex items-center gap-3">
                                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#3B82F6]/15 text-[#60A5FA]">
                                    <FileText size={17} />
                                </div>
                                <div>
                                    <h2 className="text-sm font-semibold text-[#F1F5FF]">
                                        Transcription
                                    </h2>
                                    <p className="mt-0.5 text-[11px] text-[#91A8CC]">
                                        Live preview and final result
                                    </p>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={copyTranscription}
                                disabled={!transcription.trim()}
                                className="inline-flex items-center gap-2 rounded-lg border border-[#2B3D5B] bg-[#14213A] px-3 py-2 text-xs font-medium text-[#DCE7F8] transition hover:border-[#60A5FA]/50 hover:bg-[#3B82F6]/15 hover:text-[#DBEAFE] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                {copied ? <Check size={14} /> : <Copy size={14} />}
                                <span>{copied ? "Copied" : "Copy text"}</span>
                            </button>
                        </div>

                        <div className="flex min-h-0 flex-1 flex-col p-4 sm:p-5">
                            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#22324D] bg-[#070C16]">
                                <div className="flex shrink-0 items-center justify-between border-b border-[#22324D] px-4 py-3">
                                    <div className="flex items-center gap-2">
                                        <span className="h-1.5 w-1.5 rounded-full bg-[#3B82F6]" />
                                        <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-[#91A8CC]">
                                            {isFinalizing ? "Finalizing" : isRecording ? "Live transcript" : finalReceivedRef.current ? "Final transcript" : "Output"}
                                        </span>
                                    </div>
                                    <span className="text-[10px] text-[#91A8CC]">
                                        {language}
                                    </span>
                                </div>

                                <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                                    {transcription ? (
                                        <p className="whitespace-pre-wrap text-sm leading-7 text-[#F1F5FF] sm:text-[15px] sm:leading-8">
                                            {transcription}
                                            {isRecording && (
                                                <span className="ml-1 inline-block h-4 w-[2px] translate-y-[3px] animate-pulse bg-[#60A5FA]" />
                                            )}
                                        </p>
                                    ) : (
                                        <div className="flex h-full min-h-[130px] flex-col items-center justify-center text-center">
                                            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#2B3D5B] bg-[#0D1422] text-[#91A8CC]">
                                                <AudioLines size={21} />
                                            </div>
                                            <p className="mt-4 text-sm font-medium text-[#DCE7F8]">
                                                Your transcript will appear here
                                            </p>
                                            <p className="mt-1 max-w-xs text-xs leading-5 text-[#91A8CC]">
                                                Start recording and speak naturally. Your live preview will show in this workspace.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="flex shrink-0 items-center justify-between gap-3 px-1 pt-3">
                                <div className="flex items-center gap-2 text-[11px] text-[#91A8CC]">
                                    <span className="rounded-md border border-[#2B3D5B] px-2 py-1">
                                        {language}
                                    </span>
                                    <span>{transcription.trim() ? transcription.trim().split(/\s+/).length : 0} words</span>
                                </div>
                                <span className="text-[10px] text-[#8299BD]">
                                    {finalReceivedRef.current ? "Verified final output" : isRecording ? "Preview may update" : "Waiting for audio"}
                                </span>
                            </div>
                        </div>
                    </section>
                </main>
            </div>
        </div>
    );

}

export default App;
