import Link from "next/link";
import Game from "../components/Game";

export default function GamePage() {
  return (
    <main className="min-h-screen bg-[#050505] text-white px-4 py-10">

      {/* Exit link (always visible) */}
      <div className="max-w-[1000px] mx-auto mb-6">
        <Link
          href="/"
          className="text-xs tracking-[0.3em] text-gray-400 hover:text-[#baff00] transition-colors"
        >
          ← EXIT GAME
        </Link>
      </div>

      {/* Header */}
      <div className="max-w-[1000px] mx-auto mb-8 text-center">
        <h1 className="text-5xl md:text-7xl font-black tracking-tighter">
          BLUC <span className="text-[#baff00]">RUN.</span>
        </h1>

        <p className="text-gray-400 text-sm tracking-[0.3em] mt-3">
          THE CITY IS YOUR PLAYGROUND
        </p>
      </div>

      {/* Game */}
      <div className="border border-[#333] max-w-[1000px] mx-auto">
        <Game />
      </div>

      {/* Instructions */}
      <div className="max-w-[1000px] mx-auto mt-8 text-center">
        <p className="text-sm text-gray-400">
          UP ARROW OR SWIPE UP TO JUMP
        </p>

        <p className="text-xs text-[#baff00] mt-3 tracking-widest">
          A BLUC FSHN EXPERIENCE
        </p>
      </div>

    </main>
  );
}