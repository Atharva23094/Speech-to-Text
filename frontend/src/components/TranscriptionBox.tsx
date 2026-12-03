
import { FileText, Copy, Check } from "lucide-react";
import { useState } from "react";

interface TranscriptionBoxProps {
    transcription: string;
    language: string;
}

function TranscriptionBox({
    transcription,
    language,
}: TranscriptionBoxProps) {

    const [copied, setCopied] = useState(false);

    const wordCount = transcription
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;

    const copyText = async () => {
        if (!transcription) return;

        await navigator.clipboard.writeText(transcription);

        setCopied(true);

        setTimeout(() => setCopied(false), 1500);
    };

    return (
        <div className="w-full rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">

            <div className="mb-5 flex items-center justify-between">

                <div className="flex items-center gap-2">
                    <FileText size={20} className="text-blue-600" />

                    <h2 className="font-semibold text-gray-800">
                        Transcription
                    </h2>
                </div>

                <button
                    onClick={copyText}
                    disabled={!transcription}
                    className="flex items-center gap-2 text-sm text-gray-500 hover:text-blue-600 disabled:opacity-40"
                >
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    {copied ? "Copied" : "Copy"}
                </button>

            </div>

            <div className="min-h-40 rounded-xl bg-gray-50 p-5">

                {transcription ? (
                    <p className="whitespace-pre-wrap text-base leading-8 text-gray-800">
                        {transcription}
                    </p>
                ) : (
                    <p className="text-sm text-gray-400">
                        Your recognized speech will appear here...
                    </p>
                )}

            </div>

            <div className="mt-4 flex justify-between text-xs text-gray-400">
                <span>Language: {language}</span>
                <span>{wordCount} words</span>
            </div>

        </div>
    );
}

export default TranscriptionBox;
