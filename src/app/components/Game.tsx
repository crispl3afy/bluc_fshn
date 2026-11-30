"use client";

import { useEffect, useRef } from "react";

export default function Game() {
  const gameRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;

    async function startGame() {
      const Phaser = (await import("phaser")).default;
      const { default: gameConfig } = await import("../game-engine/config");

      if (cancelled) return;

      gameRef.current = new Phaser.Game(gameConfig);

      const canvas = gameRef.current.canvas;

     if (canvas) {
        canvas.style.cursor = "auto";
}
    }

    startGame();

    return () => {
      cancelled = true;
      gameRef.current?.destroy(true);
      gameRef.current = null;
    };
  }, []);

  return (
    <div
      id="bluc-game"
      className="w-full max-w-[1000px] aspect-[5/3] mx-auto overflow-hidden cursor-auto"
    />
  );
}