
import { AudioLines } from "lucide-react";

function Header() {
  return (
    <header className="flex items-center justify-between border-b border-gray-200 px-8 py-5">
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-blue-600 p-2 text-white">
          <AudioLines size={23} />
        </div>

        <div>
          <h1 className="text-xl font-bold text-gray-900">
            Speech-to-Text
          </h1>
          <p className="text-xs text-gray-500">
            Real-time speech recognition
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 text-sm text-gray-500">
        <span className="h-2 w-2 rounded-full bg-green-500"></span>
        Ready
      </div>
    </header>
  );
}

export default Header;
