
import { Mic, MicOff } from "lucide-react";

interface MicrophoneProps {
  isRecording: boolean;
  onToggle: () => void;
  status: string;
}

function Microphone({
  isRecording,
  onToggle,
  status,
}: MicrophoneProps) {
  return (
    <div className="flex flex-col items-center gap-5">

      <button
        onClick={onToggle}
        className={`flex h-24 w-24 items-center justify-center rounded-full text-white shadow-lg transition hover:scale-105 ${
          isRecording
            ? "bg-red-600 hover:bg-red-700"
            : "bg-blue-600 hover:bg-blue-700"
        }`}
      >
        {isRecording ? (
          <MicOff size={38} />
        ) : (
          <Mic size={38} />
        )}
      </button>

      <div className="text-center">
        <h2 className="text-lg font-semibold text-gray-800">
          {isRecording ? "Listening..." : "Ready to listen"}
        </h2>

        <p className="mt-1 text-sm text-gray-500">
          {status}
        </p>
      </div>

    </div>
  );
}

export default Microphone;
