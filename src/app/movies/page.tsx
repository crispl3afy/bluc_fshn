
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const movies = [
  {
    number: "MOVIE 01",
    title: "MONEY LAUNDRY",
    videoId: "0WXi3EDqpUo",
    thumbnail: "/bluc-money.png",
  },
  {
    number: "MOVIE 02",
    title: "NO VIOLENCE BANDANAS",
    videoId: "ACoqtgEHFqc",
    thumbnail: "/no-violence thumb.png",
  },
  {
    number: "MOVIE 03",
    title: 'DROP THREE "OUR TURN"',
    videoId: "x5PH7dYeABw",
  },
  {
    number: "MOVIE 04",
    title: "A MOVIE WAS MADE…",
    subtitle: "BLUC FSHN",
    videoId: "N_w4oHHJYBg",
  },
  {
    number: "MOVIE 05",
    title: "DROP 1 MOVIE",
    subtitle: "THE BEGINNING OF THE GREATEST KENYAN BRAND",
    videoId: "E5VFbxcteik",
  },
];

export default function MoviesPage() {
  const [cursorPosition, setCursorPosition] = useState({
    x: 50,
    y: 50,
  });

  const [activeMovie, setActiveMovie] = useState<string | null>(null);

  useEffect(() => {
    const moveCursor = (event: MouseEvent) => {
      setCursorPosition({
        x: (event.clientX / window.innerWidth) * 100,
        y: (event.clientY / window.innerHeight) * 100,
      });
    };

    window.addEventListener("mousemove", moveCursor);

    return () => {
      window.removeEventListener("mousemove", moveCursor);
    };
  }, []);

  useEffect(() => {
    document.documentElement.style.cursor = "none";
    document.body.style.cursor = "none";

    return () => {
      document.documentElement.style.cursor = "";
      document.body.style.cursor = "";
    };
  }, []);

  return (
    <main
      className="min-h-screen bg-[#050505] text-[#f5f5f0]"
      style={{
        backgroundImage: `
          radial-gradient(
            circle at ${cursorPosition.x}% ${cursorPosition.y}%,
            rgba(255,20,60,0.16),
            transparent 24%
          ),
          radial-gradient(
            circle at ${100 - cursorPosition.x}% ${100 - cursorPosition.y}%,
            rgba(170,255,0,0.10),
            transparent 28%
          )
        `,
      }}
    >
      {/* CUSTOM CAN CURSOR */}
      <img
        src="/can.cursor.png"
        alt=""
        className="fixed hidden md:block pointer-events-none z-[99999] w-20 h-20 object-contain"
        style={{
          left: `${cursorPosition.x}%`,
          top: `${cursorPosition.y}%`,
          transform: "translate(-50%, -50%)",
        }}
      />

      {/* HEADER */}
      <header className="sticky top-0 z-50 flex items-center justify-between px-6 md:px-10 py-6 bg-[#050505]/80 backdrop-blur-md">
        <Link
          href="/"
          className="text-sm tracking-[0.25em] font-medium hover:opacity-60 transition-opacity"
        >
          BLUC FSHN
        </Link>

        <nav className="flex items-center gap-8 text-xs tracking-[0.2em]">
          <Link
            href="/"
            className="hover:opacity-60 transition-opacity"
          >
            HOME
          </Link>

          <Link
            href="/collections"
            className="hover:opacity-60 transition-opacity"
          >
            COLLECTION
          </Link>

          <Link
            href="/movies"
            className="opacity-50 hover:opacity-100 transition-opacity"
          >
            MOVIES
          </Link>
        </nav>
      </header>

      {/* PAGE TITLE */}
      <section className="px-6 md:px-10 pt-16 pb-16">
        <p className="text-xs tracking-[0.3em] opacity-50 mb-5">
          BLUC FSHN / 005
        </p>

        <h1 className="text-[clamp(4rem,13vw,11rem)] leading-[0.8] tracking-[-0.06em] font-light">
          MOVIES
        </h1>
      </section>

      {/* MOVIES */}
      <section className="px-6 md:px-10 pb-24">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-16">
          {movies.map((movie, index) => (
            <article
              key={movie.videoId}
              className={`group ${
                index === movies.length - 1
                  ? "md:col-span-2 md:max-w-[calc(50%-0.75rem)]"
                  : ""
              }`}
            >
              {/* VIDEO / THUMBNAIL */}
              <div className="relative aspect-video overflow-hidden bg-neutral-900">
                {activeMovie === movie.videoId ? (
                  <iframe
                    src={`https://www.youtube-nocookie.com/embed/${movie.videoId}?autoplay=1`}
                    title={movie.title}
                    className="absolute inset-0 w-full h-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveMovie(movie.videoId)}
                    className="absolute inset-0 w-full h-full cursor-none"
                    aria-label={`Play ${movie.title}`}
                  >
                    {/* THUMBNAIL */}
                    <img

                      src={

                        movie.thumbnail ||

                        `https://img.youtube.com/vi/${movie.videoId}/maxresdefault.jpg`

                      }

                      alt={movie.title}

                      className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"

                    />

                    {/* DARK HOVER */}
                    <div className="absolute inset-0 bg-black/10 group-hover:bg-black/30 transition-colors duration-500" />

                    {/* PLAY */}
                    <div className="absolute inset-0 flex items-center justify-center">
                      <span className="px-5 py-3 border border-white/60 bg-black/20 backdrop-blur-sm text-[10px] tracking-[0.3em] opacity-80 group-hover:opacity-100 group-hover:bg-black/40 transition-all duration-500">
                        PLAY →
                      </span>
                    </div>

                    {/* MOVIE NUMBER */}
                    <div className="absolute top-4 left-4 z-10">
                      <span className="bg-black/70 backdrop-blur-sm px-3 py-2 text-[10px] tracking-[0.25em]">
                        {movie.number}
                      </span>
                    </div>
                  </button>
                )}
              </div>

              {/* MOVIE INFO */}
              <div className="flex items-start justify-between py-5 border-b border-white/20">
                <div className="max-w-[85%]">
                  <h2 className="text-xl md:text-2xl tracking-[-0.02em] leading-tight">
                    {movie.title}
                  </h2>

                  {movie.subtitle && (
                    <p className="mt-2 text-xs md:text-sm tracking-[0.2em] opacity-50 uppercase">
                      {movie.subtitle}
                    </p>
                  )}
                </div>

                <span className="text-xl group-hover:translate-x-2 transition-transform">
                  →
                </span>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* FOOTER */}
      <footer className="border-t border-white/10 px-6 md:px-10 py-10 flex flex-col md:flex-row justify-between gap-4 text-xs tracking-[0.2em] opacity-50">
        <span>© 2023 BLUC FSHN</span>
        <span>MADE IN NAIROBI</span>
      </footer>
    </main>
  );
}

