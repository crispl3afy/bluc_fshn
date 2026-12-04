import Phaser from "phaser";

/**
 * BLUC RUN - Phase 2 (foundation)
 *
 * What works in this file:
 *  - Start screen -> playing -> game over -> restart
 *  - Bee (public/bee.boy.png) on a skateboard
 *  - Endless scrolling rooftops with gaps
 *  - Jump (UP arrow, or swipe up on touch screens) with proper gravity
 *  - Landing on rooftops, falling into gaps, crashing into walls
 *  - Distance score and gradually increasing speed
 *
 * IMPORTANT DESIGN CHOICE:
 * Rooftop collision is done by hand (simple maths), NOT with Arcade Physics bodies.
 * Moving static bodies and resizing them is what usually causes "the player falls
 * through the floor" bugs. Our own collision is ~15 lines and easy to reason about.
 */

// ---------- Tunable constants ----------
const W = 1000; // must match width in config.ts
const H = 600; // must match height in config.ts
const PLAYER_X = 240; // the bee stays here; the world scrolls past
const FOOT_HALF = 18; // half of the bee's "feet width" used for collisions
const GRAVITY = 2200; // pixels / second^2
const JUMP_V = 850; // upward speed of a jump (pixels / second)
const BASE_SPEED = 380; // starting scroll speed (pixels / second)
const MAX_SPEED = 760;
const SPEED_RAMP = 6; // extra pixels/second of speed gained every second
const COYOTE = 0.1; // seconds you can still jump after leaving a roof edge
const BUFFER = 0.12; // seconds a jump press is remembered before landing
const BEE_HEIGHT = 96; // on-screen height of the bee image
const FONT = "Impact, 'Arial Black', sans-serif";

const YELLOW = 0xffd400;
const RED = 0xe10600;
const BLUE = 0x2a6bff;

type Roof = { x: number; w: number; top: number };
type Building = { x: number; w: number; h: number };
type GameState = "menu" | "playing" | "gameover";

export default class GameScene extends Phaser.Scene {
  // world
  private roofs: Roof[] = [];
  private farBuildings: Building[] = [];
  private nearBuildings: Building[] = [];
  private bgGfx!: Phaser.GameObjects.Graphics;
  private roofGfx!: Phaser.GameObjects.Graphics;
  private bgOffset = 0;

  // player
  private player!: Phaser.GameObjects.Container;
  private beeImg!: Phaser.GameObjects.Image;
  private feetY = 430;
  private vy = 0;
  private grounded = true;
  private coyote = 0;
  private jumpBuffer = 0;

  // game state
  private state: GameState = "menu";
  private speed = BASE_SPEED;
  private elapsed = 0;
  private distance = 0;
  private deadAt = 0;
  private t = 0; // running clock for little animations

  // input
  private swipeStartY: number | null = null;

  // UI
  private scoreText!: Phaser.GameObjects.Text;
  private menuUI!: Phaser.GameObjects.Container;
  private overUI!: Phaser.GameObjects.Container;
  private finalScoreText!: Phaser.GameObjects.Text;
  private deathReasonText!: Phaser.GameObjects.Text;
  private debugText!: Phaser.GameObjects.Text;
  private exitBtn!: Phaser.GameObjects.Text;

  constructor() {
    super("GameScene");
  }

  // ------------------------------------------------------------------
  // PRELOAD
  // ------------------------------------------------------------------
  preload() {
    this.load.on("loaderror", (file: Phaser.Loader.File) => {
      console.warn(`[BLUC RUN] Could not load asset: ${file.key} (${file.url})`);
    });
    // Files in /public are served from the site root, so no "public" in the path.
    this.load.image("bee", "/bee.boy.png");
  }

  // ------------------------------------------------------------------
  // CREATE
  // ------------------------------------------------------------------
  create() {
    // If the bee image failed to load, make a yellow placeholder so the game still runs.
    if (!this.textures.exists("bee")) {
      console.warn("[BLUC RUN] bee texture missing - using a yellow placeholder.");
      const g = this.add.graphics();
      g.fillStyle(YELLOW, 1);
      g.fillRect(0, 0, 60, 80);
      g.generateTexture("bee", 60, 80);
      g.destroy();
    }

    this.bgGfx = this.add.graphics().setDepth(0);
    this.roofGfx = this.add.graphics().setDepth(1);

    this.buildSkyline();
    this.buildPlayer();
    this.buildUI();
    this.setupInput();

    this.resetWorld();
    this.setState("menu");
  }

  private buildSkyline() {
    const make = (count: number, minW: number, maxW: number, minH: number, maxH: number) => {
      const list: Building[] = [];
      const spacing = 1600 / count;
      for (let i = 0; i < count; i++) {
        list.push({
          x: i * spacing + Phaser.Math.Between(-20, 20),
          w: Phaser.Math.Between(minW, maxW),
          h: Phaser.Math.Between(minH, maxH),
        });
      }
      return list;
    };
    this.farBuildings = make(14, 80, 150, 140, 300);
    this.nearBuildings = make(10, 90, 170, 90, 200);
  }

  private buildPlayer() {
    // Skateboard drawn with simple shapes. (0,0) = bottom of the wheels.
    const board = this.add.graphics();
    board.fillStyle(0x000000, 1);
    board.fillRoundedRect(-38, -17, 76, 8, 4); // deck
    board.fillStyle(YELLOW, 1);
    board.fillRect(-30, -15, 60, 2); // yellow stripe
    board.fillStyle(RED, 1);
    board.fillCircle(-22, -6, 6); // wheels
    board.fillCircle(22, -6, 6);

    // Bee image: origin at bottom-centre so its shoes sit on the deck.
    // The original artwork faces left, so flip it horizontally to face right (the run direction).
    this.beeImg = this.add.image(0, -15, "bee").setOrigin(0.5, 1).setFlipX(true);
    const frame = this.textures.getFrame("bee");
    this.beeImg.setScale(BEE_HEIGHT / frame.height);

    // The container's position is the point where the wheels touch the roof.
    this.player = this.add.container(PLAYER_X, this.feetY, [board, this.beeImg]);
    this.player.setDepth(2);
  }

  private buildUI() {
    const txt = (
      x: number,
      y: number,
      s: string,
      size: number,
      color: string,
      stroke = 6
    ) =>
      this.add
        .text(x, y, s, {
          fontFamily: FONT,
          fontSize: `${size}px`,
          color,
          stroke: "#000000",
          strokeThickness: stroke,
          align: "center",
        })
        .setOrigin(0.5);

    // HUD
    this.scoreText = txt(0, 0, "SCORE 0", 34, "#ffd400", 6)
      .setOrigin(0, 0)
      .setPosition(24, 16)
      .setDepth(10);

    // Menu
    const title = txt(W / 2, 150, "BLUC RUN", 110, "#ffd400", 10);
    title.setShadow(7, 7, "#e10600", 0, true, true);
    const sub = txt(W / 2, 235, "YELLOW JACKET'S ROOFTOP SESSION  ·  BLUC FSHN", 22, "#ffffff", 4);
    const how = txt(W / 2, 300, "UP ARROW  /  SWIPE UP  =  JUMP", 24, "#5b8cff", 4);
    const prompt = txt(W / 2, 360, "CLICK  or  press ENTER to start", 28, "#ffffff", 5);
    this.tweens.add({ targets: prompt, alpha: 0.25, duration: 600, yoyo: true, repeat: -1 });
    this.menuUI = this.add.container(0, 0, [title, sub, how, prompt]).setDepth(20);

    // Game over
    const dim = this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.55);
    const over = txt(W / 2, 170, "WIPED OUT", 100, "#e10600", 10);
    this.deathReasonText = txt(W / 2, 245, "", 22, "#ffffff", 4);
    this.finalScoreText = txt(W / 2, 310, "", 44, "#ffd400", 7);
    const again = txt(W / 2, 390, "CLICK  or  press ENTER to try again", 28, "#ffffff", 5);
    this.tweens.add({ targets: again, alpha: 0.25, duration: 600, yoyo: true, repeat: -1 });
    this.overUI = this.add
      .container(0, 0, [dim, over, this.deathReasonText, this.finalScoreText, again])
      .setDepth(20);

    // Exit button (shown on the start and game-over screens, hidden while playing)
    this.exitBtn = txt(W / 2, 450, "EXIT GAME", 24, "#9a9a9a", 4)
      .setDepth(25)
      .setInteractive({ useHandCursor: true });
    this.exitBtn.on("pointerover", () => this.exitBtn.setColor("#ffd400"));
    this.exitBtn.on("pointerout", () => this.exitBtn.setColor("#9a9a9a"));
    this.exitBtn.on("pointerdown", () => this.exitGame());

    // Debug overlay (press D to toggle)
    this.debugText = this.add
      .text(24, H - 24, "", { fontFamily: "monospace", fontSize: "14px", color: "#00ff88" })
      .setOrigin(0, 1)
      .setDepth(30)
      .setVisible(false);
  }

  private setupInput() {
    const kb = this.input.keyboard;
    if (kb) {
      // Stop arrow keys / space from scrolling the web page while playing.
      kb.addCapture("UP,DOWN,SPACE");
      kb.on("keydown-UP", (e: KeyboardEvent) => {
        if (e.repeat) return;
        if (this.state === "playing") this.requestJump();
        else this.onConfirm();
      });
      kb.on("keydown-ENTER", (e: KeyboardEvent) => {
        if (e.repeat) return;
        this.onConfirm();
      });
      kb.on("keydown-ESC", () => {
        if (this.state !== "playing") this.exitGame();
      });
      kb.on("keydown-D", () => {
        this.debugText.setVisible(!this.debugText.visible);
      });
    }

    // Mouse click / touch
    this.input.on(
      "pointerdown",
      (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
        if (over.length > 0) return; // the click was on a button (e.g. EXIT), not the game
        if (this.state !== "playing") {
          this.onConfirm();
          this.swipeStartY = null;
          return;
        }
        this.swipeStartY = p.y;
      }
    );

    // Swipe up = jump. Detected while the finger moves so it feels instant.
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (this.state !== "playing" || !p.isDown || this.swipeStartY === null) return;
      if (this.swipeStartY - p.y > 40) {
        this.requestJump();
        this.swipeStartY = null; // one jump per swipe
      }
    });

    this.input.on("pointerup", () => {
      this.swipeStartY = null;
    });
  }

  // ------------------------------------------------------------------
  // STATE HELPERS
  // ------------------------------------------------------------------
  private setState(s: GameState) {
    this.state = s;
    this.menuUI.setVisible(s === "menu");
    this.overUI.setVisible(s === "gameover");
    this.scoreText.setVisible(s !== "menu");

    // The EXIT button only exists outside gameplay, so it can't be hit by accident mid-run.
    const showExit = s !== "playing";
    this.exitBtn.setVisible(showExit);
    if (this.exitBtn.input) this.exitBtn.input.enabled = showExit;
  }

  /** Leaves the game page. Game.tsx supplies the real "go home" function. */
  private exitGame() {
    const goHome = this.game.registry.get("onExit") as (() => void) | undefined;
    if (goHome) goHome();
    else window.location.assign("/");
  }

  /** Called by ENTER, UP (outside gameplay) or any click outside gameplay. */
  private onConfirm() {
    if (this.state === "menu") {
      this.resetWorld();
      this.setState("playing");
    } else if (this.state === "gameover") {
      // Small delay so a frantic click at the moment of death doesn't skip the screen.
      if (this.time.now - this.deadAt > 500) {
        this.resetWorld();
        this.setState("playing");
      }
    }
  }

  private requestJump() {
    this.jumpBuffer = BUFFER;
  }

  private resetWorld() {
    this.speed = BASE_SPEED;
    this.elapsed = 0;
    this.distance = 0;
    this.bgOffset = 0;

    // One long starting rooftop so the player has a safe runway.
    this.roofs = [{ x: -100, w: 1000, top: 430 }];
    while (this.lastRoofEnd() < W + 300) this.spawnRoof();

    this.feetY = this.roofs[0].top;
    this.vy = 0;
    this.grounded = true;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.swipeStartY = null;

    this.player.setPosition(PLAYER_X, this.feetY);
    this.player.setRotation(0);
    this.scoreText.setText("SCORE 0");
  }

  private lastRoofEnd(): number {
    const last = this.roofs[this.roofs.length - 1];
    return last.x + last.w;
  }

  /**
   * Adds one rooftop after the last one. Gap size scales with the current speed,
   * because faster scrolling means a jump covers more distance.
   * (Jump covers about speed * 0.77 px; gaps are at most speed * 0.30 px.)
   */
  private spawnRoof() {
    const last = this.roofs[this.roofs.length - 1];
    const gap = this.speed * Phaser.Math.FloatBetween(0.18, 0.3);
    // Roofs get longer as we speed up, so fast jumps still have room to land.
    const w = Math.round(this.speed * Phaser.Math.FloatBetween(0.85, 1.4));
    // Height change of at most 40px up or down - always jumpable.
    const top = Phaser.Math.Clamp(last.top + Phaser.Math.Between(-40, 40), 340, 470);
    this.roofs.push({ x: last.x + last.w + gap, w, top });
  }

  private die(reason: "fall" | "crash") {
    if (this.state !== "playing") return;
    this.deadAt = this.time.now;
    this.deathReasonText.setText(
      reason === "fall" ? "You missed the next rooftop!" : "You hit the side of a building!"
    );
    this.finalScoreText.setText(`SCORE ${this.currentScore()}`);
    this.setState("gameover");
    this.cameras.main.shake(250, 0.012);
    this.cameras.main.flash(120, 255, 60, 60);
  }

  private currentScore(): number {
    return Math.floor(this.distance / 20);
  }

  // ------------------------------------------------------------------
  // UPDATE (runs every frame)
  // ------------------------------------------------------------------
  update(_time: number, delta: number) {
    // Clamp dt so a lag spike / switching tabs can't teleport the player through a roof.
    const dt = Math.min(delta / 1000, 1 / 30);
    this.t += dt;

    if (this.state === "menu") {
      this.bgOffset += 25 * dt; // slow background drift behind the title
      this.player.y = this.feetY;
      this.beeImg.y = -15 + Math.sin(this.t * 3) * 3;
    } else if (this.state === "playing") {
      this.stepPlaying(dt);
    }

    this.drawBackground();
    this.drawRoofs();

    if (this.debugText.visible) {
      this.debugText.setText(
        `state=${this.state} feetY=${this.feetY.toFixed(1)} vy=${this.vy.toFixed(0)} ` +
          `grounded=${this.grounded} roofs=${this.roofs.length} speed=${this.speed.toFixed(0)}`
      );
    }
  }

  private stepPlaying(dt: number) {
    // 1. Difficulty and scrolling
    this.elapsed += dt;
    this.speed = Math.min(MAX_SPEED, BASE_SPEED + this.elapsed * SPEED_RAMP);
    const dx = this.speed * dt;
    this.distance += dx;
    this.bgOffset += dx;
    for (const r of this.roofs) r.x -= dx;

    // Remove roofs that left the screen, add new ones on the right.
    while (this.roofs.length > 1 && this.roofs[0].x + this.roofs[0].w < -100) {
      this.roofs.shift();
    }
    while (this.lastRoofEnd() < W + 300) this.spawnRoof();

    // 2. Jump (with a little forgiveness: coyote time + input buffer)
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = Math.max(0, this.coyote - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      this.vy = -JUMP_V;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
    }

    // 3. Gravity
    const prevFeet = this.feetY;
    this.vy += GRAVITY * dt;
    this.feetY += this.vy * dt;
    this.grounded = false;

    // 4. Roof collision
    for (const r of this.roofs) {
      const overlapsX = PLAYER_X + FOOT_HALF > r.x && PLAYER_X - FOOT_HALF < r.x + r.w;
      if (!overlapsX) continue;

      const crossedTop = this.vy >= 0 && prevFeet <= r.top + 4 && this.feetY >= r.top;
      if (crossedTop) {
        // Land (or keep standing) on this roof.
        this.feetY = r.top;
        this.vy = 0;
        this.grounded = true;
        this.coyote = COYOTE;
      } else if (this.feetY > r.top + 8 && prevFeet > r.top + 4) {
        // We are inside the building's side wall: crash.
        this.die("crash");
        return;
      }
    }

    // 5. Fell into a gap
    if (this.feetY > H + 80) {
      this.die("fall");
      return;
    }

    // 6. Update visuals
    this.player.setPosition(PLAYER_X, this.feetY);
    if (this.grounded) {
      this.player.setRotation(0);
      this.beeImg.y = -15 + Math.sin(this.t * 18) * 1.5; // tiny skating wobble
    } else {
      this.player.setRotation(Phaser.Math.Clamp(this.vy * 0.0003, -0.25, 0.25));
      this.beeImg.y = -15;
    }
    this.scoreText.setText(`SCORE ${this.currentScore()}`);
  }

  // ------------------------------------------------------------------
  // DRAWING
  // ------------------------------------------------------------------
  private drawBackground() {
    const g = this.bgGfx;
    g.clear();
    g.fillStyle(0x080808, 1);
    g.fillRect(0, 0, W, H);
    g.fillStyle(0x0d1530, 1);
    g.fillRect(0, 250, W, H - 250);
    g.fillStyle(0x3a0d14, 1);
    g.fillCircle(780, 160, 70); // dusky red sun

    this.drawSkyline(g, this.farBuildings, 0.12, 0x10162b);
    this.drawSkyline(g, this.nearBuildings, 0.3, 0x171a2b);
  }

  private drawSkyline(
    g: Phaser.GameObjects.Graphics,
    list: Building[],
    parallax: number,
    color: number
  ) {
    const total = 1600;
    const off = this.bgOffset * parallax;
    g.fillStyle(color, 1);
    for (const b of list) {
      const x = ((((b.x - off) % total) + total) % total) - 200;
      g.fillRect(x, H - b.h - 20, b.w, b.h + 20);
    }
  }

  private drawRoofs() {
    const g = this.roofGfx;
    g.clear();
    for (const r of this.roofs) {
      if (r.x > W || r.x + r.w < 0) continue;

      // building body
      g.fillStyle(0x1b1b22, 1);
      g.fillRect(r.x, r.top, r.w, H - r.top + 20);

      // windows (pattern is tied to the roof so it doesn't flicker as it scrolls)
      const seed = Math.floor(r.top);
      let i = 0;
      for (let wx = r.x + 26; wx < r.x + r.w - 40; wx += 48, i++) {
        let j = 0;
        for (let wy = r.top + 34; wy < H; wy += 44, j++) {
          const lit = (i * 7 + j * 13 + seed) % 5 === 0;
          g.fillStyle(lit ? BLUE : 0x101015, lit ? 0.85 : 1);
          g.fillRect(wx, wy, 22, 26);
        }
      }

      // roof edge: black underside + yellow lip
      g.fillStyle(0x000000, 1);
      g.fillRect(r.x, r.top, r.w, 14);
      g.fillStyle(YELLOW, 1);
      g.fillRect(r.x, r.top, r.w, 6);
    }
  }
}