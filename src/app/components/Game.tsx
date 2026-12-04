"use client";

import { useEffect, useRef } from "react";
import type Phaser from "phaser";
import { useRouter } from "next/navigation";

/**
 * Boots the Phaser game in the browser only.
 * Phaser and the game config are imported INSIDE useEffect, because Phaser touches
 * `window` the moment it is imported, which would crash during Next.js server rendering.
 */
export default function Game() {
  const gameRef = useRef<Phaser.Game | null>(null);
  const router = useRouter();
  const routerRef = useRef(router); // keeps the latest router without re-creating the game
  routerRef.current = router;

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      const PhaserLib = (await import("phaser")).default;
      const { default: gameConfig } = await import("../game-engine/config");

      // React dev mode mounts, unmounts and re-mounts components. If we were
      // unmounted while loading, don't create a game.
      if (cancelled || gameRef.current) return;
      gameRef.current = new PhaserLib.Game(gameConfig);
      // The scene calls this when the player presses EXIT GAME.
      gameRef.current.registry.set("onExit", () => routerRef.current.push("/"));
    }

    boot();

    return () => {
      cancelled = true;
      gameRef.current?.destroy(true); // true = also remove the <canvas>
      gameRef.current = null;
    };
  }, []);

  // Phaser's FIT scaling needs a parent with a real size. The game is 1000x600, so we give
  // the box the same shape (aspect ratio) and let it shrink to fit the page width.
  return (
    <div
      id="bluc-game"
      style={{ width: "100%", aspectRatio: "1000 / 600", background: "#080808" }}
    />
  );
}