import Phaser from "phaser";
import {
  cleanName,
  fetchTop,
  getName,
  getPlayerId,
  leaderboardConfigured,
  MAX_NAME,
  MIN_NAME,
  setName,
  submitScore,
  type Entry,
} from "./leaderboard";

/**
 * BLUC RUN - complete game
 *
 * Collision with rooftops is done by hand (simple maths), NOT with Arcade Physics
 * bodies. That is what fixes the "bee falls through the roof" bugs.
 *
 * Controls
 *   UP            ollie            (UP twice quickly = kickflip)
 *   SPACE         throw can
 *   ENTER/click   start / restart
 *   ESC           exit game (start / game-over screens)
 *   M             mute      D  debug overlay
 *   Touch         swipe up = jump (twice = kickflip), tap = throw can
 */

// ---------- Tunable constants ----------
const W = 1000; // must match width in config.ts
const H = 600; // must match height in config.ts
const PLAYER_X = 240;
const FOOT_HALF = 18;
const GRAVITY = 2200;
const JUMP_V = 850; // ollie
const KICK_APEX = 234; // kickflip peak height above take-off point (ollie peak is ~164)
const RAMP_V = 900; // launch speed off a ramp
const BASE_SPEED = 380;
const MAX_SPEED = 760;
const SPEED_RAMP = 6;
const COYOTE = 0.1;
const BUFFER = 0.12;
const FLIP_WINDOW = 0.3; // second UP press must come within this many seconds of take-off
const FLIP_TIME = 0.55; // how long the spin takes
const BEE_HEIGHT = 96;
const SLOW_FACTOR = 0.55;
const SLOW_DUR = 5;
const FLY_DUR = 6;
const FLY_LOW = 235;
const FLY_HIGH = 150;
const CAN_SPEED = 950;
const CAN_COOLDOWN = 0.26;
const CAN_H = 30; // on-screen height of the thrown can
const ZOMBIE_WALK = 30;
const MUSIC_VOL = 0.5; // soundtrack volume while playing (0 - 1)
const MUSIC_DUCK = 0.2; // soundtrack volume on the game-over screen
const FONT = "Impact, 'Arial Black', sans-serif";

const YELLOW = 0xffd400;
const RED = 0xe10600;
const BLUE = 0x2a6bff;

/**
 * OPTIONAL: use the REAL red crushed can from bee.boy.png.
 * Open bee.boy.png in an image editor, find the can the bee is holding and note its
 * top-left corner and size IN IMAGE PIXELS, then replace `null` below with e.g.
 *   { x: 120, y: 260, w: 70, h: 45 }
 * Until you do that, the game draws a red crushed can that matches the style.
 */
const CAN_CROP = null as { x: number; y: number; w: number; h: number } | null;

type Ramp = { ox: number; w: number; h: number; used: boolean };
type Decor = { kind: "tank" | "dish" | "line"; ox: number };
type Roof = {
  x: number;
  w: number;
  top: number;
  seed: number;
  ramp: Ramp | null;
  decor: Decor[];
  tag: Phaser.GameObjects.Text | null;
  tagOx: number;
};
type Building = { x: number; w: number; h: number };
type ZKind = "skinny" | "fat";
type Zombie = {
  img: Phaser.GameObjects.Image;
  roof: Roof;
  ox: number;
  hp: number;
  kind: ZKind;
  w: number;
  h: number;
  phase: number;
};
type Can = { img: Phaser.GameObjects.Image; x: number; y: number; vx: number; vy: number };
type PKind = "slow" | "fly";
type Pickup = {
  obj: Phaser.GameObjects.Container;
  roof: Roof;
  ox: number;
  yoff: number;
  kind: PKind;
  phase: number;
};
type GameState = "menu" | "playing" | "gameover";

export default class GameScene extends Phaser.Scene {
  // world
  private roofs: Roof[] = [];
  private roofCount = 0;
  private farBuildings: Building[] = [];
  private nearBuildings: Building[] = [];
  private stars: { x: number; y: number; s: number }[] = [];
  private streaks: { x: number; y: number; l: number }[] = [];
  private bgGfx!: Phaser.GameObjects.Graphics;
  private roofGfx!: Phaser.GameObjects.Graphics;
  private fxGfx!: Phaser.GameObjects.Graphics;
  private hudGfx!: Phaser.GameObjects.Graphics;
  private slowOverlay!: Phaser.GameObjects.Rectangle;
  private bgOffset = 0;

  // things on the roofs
  private zombies: Zombie[] = [];
  private cans: Can[] = [];
  private pickups: Pickup[] = [];
  private canKey = "can";
  private canFrame: string | undefined = undefined;
  private beeMissing = false;

  // player
  private player!: Phaser.GameObjects.Container;
  private rig!: Phaser.GameObjects.Container;
  private beeImg!: Phaser.GameObjects.Image;
  private wings!: Phaser.GameObjects.Graphics;
  private feetY = 440;
  private vy = 0;
  private grounded = true;
  private coyote = 0;
  private jumpBuffer = 0;
  private airTime = 0;
  private takeoffY = 440;
  private jumped = false;
  private flipped = false;
  private spinning = false;
  private spinT = 0;
  private spinP = 0;
  private fromRamp = false;
  private currentRoof: Roof | null = null;

  // timers
  private slowT = 0;
  private slowMul = 1;
  private flyT = 0;
  private flyUp = 0;
  private invuln = 0;
  private cooldown = 0;
  private throwT = 0;

  // game state
  private state: GameState = "menu";
  private baseSpeed = BASE_SPEED;
  private curSpeed = BASE_SPEED;
  private elapsed = 0;
  private distance = 0;
  private bonus = 0;
  private best = 0;
  private deadAt = 0;
  private t = 0;
  private muted = false;
  private alive = true; // false once the scene is shut down (stops late network replies touching dead objects)

  // sound track
  private music: Phaser.Sound.BaseSound | null = null;

  // NEW: player name + online leaderboard
  private playerName = "";
  private nameOpen = false;
  private nameOverlay: HTMLDivElement | null = null;
  private board: Entry[] = [];
  private boardStatus = "LOADING...";

  // input
  private swipeStartY: number | null = null;
  private tapOK = false;
  private pressTime = 0;
  private ignoreUp = false;
  private upKey: Phaser.Input.Keyboard.Key | null = null;

  // UI
  private scoreText!: Phaser.GameObjects.Text;
  private bestText!: Phaser.GameObjects.Text;
  private worldText!: Phaser.GameObjects.Text; // NEW: "#1 NAME 1234" under BEST while playing
  private slowLabel!: Phaser.GameObjects.Text;
  private flyLabel!: Phaser.GameObjects.Text;
  private menuUI!: Phaser.GameObjects.Container;
  private overUI!: Phaser.GameObjects.Container;
  private boardUI!: Phaser.GameObjects.Container; // NEW
  private boardOpen = false; // NEW: full-screen leaderboard is showing
  private modalObjs: (Phaser.GameObjects.Text | Phaser.GameObjects.Rectangle)[] = [];
  private modalDim!: Phaser.GameObjects.Rectangle;
  private modalClose!: Phaser.GameObjects.Text;
  private modalMsg!: Phaser.GameObjects.Text;
  private modalRows: { left: Phaser.GameObjects.Text; right: Phaser.GameObjects.Text }[] = [];
  private boardHead!: Phaser.GameObjects.Text; // NEW
  private boardMsg!: Phaser.GameObjects.Text; // NEW
  private boardRows: { left: Phaser.GameObjects.Text; right: Phaser.GameObjects.Text }[] = []; // NEW
  private rankText!: Phaser.GameObjects.Text; // NEW
  private nameBtn!: Phaser.GameObjects.Text; // NEW
  private finalScoreText!: Phaser.GameObjects.Text;
  private overBestText!: Phaser.GameObjects.Text;
  private deathReasonText!: Phaser.GameObjects.Text;
  private debugText!: Phaser.GameObjects.Text;
  private exitBtn!: Phaser.GameObjects.Text;

  constructor() {
    super("GameScene");
  }

  // ==================================================================
  // PRELOAD / CREATE
  // ==================================================================
  preload() {
    this.load.on("loaderror", (file: Phaser.Loader.File) => {
      console.warn(`[BLUC RUN] Could not load asset: ${file.key} (${file.url})`);
    });
    // Files in /public are served from the site root, so no "public" in the path.
    this.load.image("bee", "/bee.boy.png");
    // NEW: soundtrack. The browser picks the first format it can play.
    this.load.audio("music", ["/game_soundtrack.ogg", "/game_soundtrack.mp3"]);
  }

  create() {
    // If the bee image failed to load, make a yellow placeholder so the game still runs.
    if (!this.textures.exists("bee")) {
      console.warn("[BLUC RUN] bee texture missing - using a yellow placeholder.");
      this.beeMissing = true;
      const g = this.add.graphics();
      g.fillStyle(YELLOW, 1);
      g.fillRect(0, 0, 60, 80);
      g.generateTexture("bee", 60, 80);
      g.destroy();
    }

    this.alive = true;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.alive = false;
      this.closeNameOverlay();
    });

    this.makeTextures();

    this.bgGfx = this.add.graphics().setDepth(0);
    this.roofGfx = this.add.graphics().setDepth(1);
    this.fxGfx = this.add.graphics().setDepth(3);
    this.hudGfx = this.add.graphics().setDepth(9);
    this.slowOverlay = this.add.rectangle(W / 2, H / 2, W, H, BLUE, 0).setDepth(4);

    this.buildSkyline();
    this.buildPlayer();
    this.buildUI();
    this.setupInput();
    this.setupMusic();
    this.loadBest();
    this.playerName = getName();
    this.refreshNameUI();

    this.resetWorld();
    this.setState("menu");
    void this.refreshBoard();
  }

  // ------------------------------------------------------------------
  // Generated textures (zombies + crushed can)
  // ------------------------------------------------------------------
  private makeTextures() {
    const SKIN = 0x8fcf7a;
    const SKIN_D = 0x6fa85c;

    // --- skinny zombie (60 x 116), faces LEFT ---
    let g = this.add.graphics();
    g.fillStyle(0x15151c, 1);
    g.fillRect(20, 80, 9, 30);
    g.fillRect(33, 80, 9, 30);
    g.fillStyle(RED, 1);
    g.fillRect(14, 108, 17, 8);
    g.fillRect(31, 108, 17, 8);
    g.fillStyle(0x111111, 1);
    g.fillRect(16, 40, 30, 44);
    g.fillStyle(YELLOW, 1);
    g.fillRect(16, 56, 30, 8);
    g.fillStyle(SKIN, 1); // torn shirt
    g.fillTriangle(16, 40, 24, 40, 16, 52);
    g.fillTriangle(46, 84, 38, 84, 46, 72);
    g.fillStyle(SKIN_D, 1);
    g.fillRect(2, 46, 16, 7); // arms reaching forward
    g.fillRect(6, 62, 14, 7);
    g.fillStyle(SKIN, 1);
    g.fillCircle(32, 26, 17);
    g.fillStyle(0x1a1a1a, 1);
    g.fillRect(18, 7, 28, 7);
    g.fillRect(22, 3, 6, 6);
    g.fillRect(34, 2, 6, 7);
    g.fillStyle(RED, 1);
    g.fillCircle(26, 24, 5);
    g.fillCircle(38, 24, 5);
    g.fillStyle(0x000000, 1);
    g.fillCircle(25, 24, 2);
    g.fillCircle(37, 24, 2);
    g.fillRect(23, 34, 18, 5);
    g.fillStyle(0xffffff, 1);
    g.fillRect(25, 34, 3, 3);
    g.fillRect(31, 34, 3, 3);
    g.fillRect(37, 34, 3, 3);
    g.generateTexture("z_skinny", 60, 116);
    g.destroy();

    // --- fat zombie (90 x 106), faces LEFT ---
    g = this.add.graphics();
    g.fillStyle(0x15151c, 1);
    g.fillRect(28, 84, 14, 20);
    g.fillRect(50, 84, 14, 20);
    g.fillStyle(RED, 1);
    g.fillRect(22, 98, 20, 8);
    g.fillRect(50, 98, 20, 8);
    g.fillStyle(YELLOW, 1);
    g.fillCircle(46, 62, 32); // big belly
    g.fillStyle(0x111111, 1);
    g.fillRect(20, 58, 52, 8);
    g.fillStyle(SKIN, 1);
    g.fillCircle(40, 74, 8); // belly peeking out of torn shirt
    g.fillStyle(SKIN_D, 1);
    g.fillRect(2, 46, 26, 11);
    g.fillRect(6, 66, 24, 11);
    g.fillStyle(SKIN, 1);
    g.fillCircle(46, 24, 20);
    g.fillStyle(0x1a1a1a, 1);
    g.fillRect(30, 5, 32, 8);
    g.fillStyle(RED, 1);
    g.fillCircle(38, 22, 6);
    g.fillCircle(54, 22, 6);
    g.fillStyle(0x000000, 1);
    g.fillCircle(37, 22, 2);
    g.fillCircle(53, 22, 2);
    g.fillRect(34, 35, 24, 6);
    g.fillStyle(0xffffff, 1);
    g.fillRect(36, 35, 4, 4);
    g.fillRect(44, 35, 4, 4);
    g.fillRect(52, 35, 4, 4);
    g.generateTexture("z_fat", 90, 106);
    g.destroy();

    // --- the red crushed can ---
    if (CAN_CROP && !this.beeMissing) {
      // Use the real can cut out of bee.boy.png
      this.textures.get("bee").add("can", 0, CAN_CROP.x, CAN_CROP.y, CAN_CROP.w, CAN_CROP.h);
      this.canKey = "bee";
      this.canFrame = "can";
    } else {
      g = this.add.graphics();
      const body = [
        [4, 9], [14, 3], [26, 8], [38, 2], [47, 10], [45, 23],
        [35, 29], [24, 24], [12, 30], [3, 22],
      ];
      g.fillStyle(0x000000, 1); // outline
      g.beginPath();
      g.moveTo(body[0][0] - 2, body[0][1]);
      for (const p of body) g.lineTo(p[0], p[1] - 1);
      g.closePath();
      g.fillPath();
      g.fillStyle(RED, 1);
      g.beginPath();
      g.moveTo(body[0][0], body[0][1]);
      for (const p of body) g.lineTo(p[0], p[1]);
      g.closePath();
      g.fillPath();
      g.fillStyle(0x8a0300, 1); // dents
      g.fillTriangle(14, 3, 20, 16, 26, 8);
      g.fillTriangle(24, 24, 32, 13, 38, 26);
      g.fillStyle(0xd7d7d7, 1); // metal rim
      g.fillEllipse(6, 16, 8, 16);
      g.fillStyle(0xffffff, 0.8); // shine
      g.fillRect(14, 12, 12, 2);
      g.generateTexture("can", 50, 32);
      g.destroy();
      this.canKey = "can";
      this.canFrame = undefined;
    }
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
    for (let i = 0; i < 45; i++) {
      this.stars.push({
        x: Phaser.Math.Between(0, W),
        y: Phaser.Math.Between(0, 230),
        s: Phaser.Math.FloatBetween(0, 6),
      });
    }
    for (let i = 0; i < 8; i++) {
      this.streaks.push({
        x: Phaser.Math.Between(0, W),
        y: Phaser.Math.Between(40, H - 40),
        l: Phaser.Math.Between(60, 180),
      });
    }
  }

  private buildPlayer() {
    // Everything is drawn relative to the RIG, which is 50px above the wheels.
    // Rotating the rig spins the whole bee + board around its middle (kickflip).
    const board = this.add.graphics();
    board.fillStyle(0x000000, 1);
    board.fillRoundedRect(-38, -17, 76, 8, 4); // deck
    board.fillStyle(YELLOW, 1);
    board.fillRect(-30, -15, 60, 2); // yellow stripe
    board.fillStyle(RED, 1);
    board.fillCircle(-22, -6, 6); // wheels
    board.fillCircle(22, -6, 6);
    board.setPosition(0, 50); // (0,0) of the board = bottom of the wheels

    this.wings = this.add.graphics();
    this.wings.setVisible(false);

    // The original artwork faces left, so flip it to face right
    this.beeImg = this.add.image(0, 35, "bee").setOrigin(0.5, 1).setFlipX(true);
    const frame = this.textures.getFrame("bee");
    this.beeImg.setScale(BEE_HEIGHT / frame.height);

    this.rig = this.add.container(0, -50, [this.wings, board, this.beeImg]);
    // The player container's position = the point where the wheels touch the roof.
    this.player = this.add.container(PLAYER_X, this.feetY, [this.rig]);
    this.player.setDepth(2);
  }

  private buildUI() {
    const txt = (x: number, y: number, s: string, size: number, color: string, stroke = 6) =>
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

    const button = (x: number, y: number, label: string) => {
      const bg = this.add.rectangle(x, y, 280, 70, YELLOW).setStrokeStyle(6, 0x000000);
      const shadow = this.add.rectangle(x + 7, y + 7, 280, 70, RED);
      const t = this.add
        .text(x, y, label, { fontFamily: FONT, fontSize: "44px", color: "#000000" })
        .setOrigin(0.5);
      this.tweens.add({ targets: [bg, t], scale: 1.06, duration: 500, yoyo: true, repeat: -1 });
      return [shadow, bg, t];
    };

    // HUD
    this.scoreText = txt(0, 0, "SCORE 0", 34, "#ffd400", 6).setOrigin(0, 0).setPosition(24, 14).setDepth(10);
    this.bestText = txt(0, 0, "BEST 0", 20, "#ffffff", 4).setOrigin(1, 0).setPosition(W - 24, 18).setDepth(10);
    this.worldText = txt(0, 0, "", 16, "#ffd400", 4).setOrigin(1, 0).setPosition(W - 24, 46).setDepth(10);
    this.slowLabel = txt(0, 0, "SLOW DOWN", 16, "#5b8cff", 4).setOrigin(0, 0.5).setPosition(24, 78).setDepth(10);
    this.flyLabel = txt(0, 0, "GET FLY", 16, "#ffd400", 4).setOrigin(0, 0.5).setPosition(24, 104).setDepth(10);

    // Menu
    const title = txt(W / 2, 105, "BLUC RUN", 110, "#ffd400", 10);
    title.setShadow(7, 7, "#e10600", 0, true, true);
    const sub = txt(W / 2, 180, "YELLOW JACKET'S ROOFTOP SESSION  ·  BLUC FSHN", 22, "#ffffff", 4);
    const btn = button(W / 2, 265, "START");
    const how1 = txt(W / 2, 345, "UP = OLLIE    UP UP = KICKFLIP    SPACE = THROW CAN", 20, "#5b8cff", 4);
    const how2 = txt(W / 2, 375, "PHONE: SWIPE UP = JUMP (TWICE = KICKFLIP)    TAP = THROW CAN", 18, "#ffffff", 4);
    const how3 = txt(W / 2, 405, "FAT ZOMBIES TAKE 2 CANS  ·  GRAB SLOW DOWN & GET FLY", 18, "#ffd400", 4);
    const hint = txt(W / 2, 318, "click anywhere or press ENTER", 16, "#ffffff", 3);
    this.menuUI = this.add.container(0, 0, [title, sub, ...btn, hint, how1, how2, how3]).setDepth(20);

    // Game over
    const dim = this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6);
    const over = txt(W / 2, 110, "GAME OVER", 100, "#e10600", 10);
    this.deathReasonText = txt(W / 2, 185, "", 22, "#ffffff", 4);
    this.finalScoreText = txt(W / 2, 245, "", 52, "#ffd400", 8);
    this.overBestText = txt(W / 2, 300, "", 24, "#ffffff", 4);
    this.rankText = txt(W / 2, 330, "", 20, "#5b8cff", 4);
    const btn2 = button(W / 2, 385, "RESTART");
    const hint2 = txt(W / 2, 438, "click anywhere or press ENTER", 16, "#ffffff", 3);
    this.overUI = this.add
      .container(0, 0, [dim, over, this.deathReasonText, this.finalScoreText, this.overBestText, this.rankText, ...btn2, hint2])
      .setDepth(20);

    // NEW: leaderboard panel (top 10, two columns of 5) - shown on the start and game-over screens
    this.boardHead = txt(W / 2, 462, "LEADERBOARD", 20, "#ffd400", 4)
      .setDepth(25)
      .setInteractive({ useHandCursor: true });
    this.boardHead.on("pointerover", () => this.boardHead.setColor("#ffffff"));
    this.boardHead.on("pointerout", () => this.boardHead.setColor("#ffd400"));
    this.boardHead.on("pointerdown", () => this.openBoard());
    this.boardMsg = txt(W / 2, 530, "", 20, "#ffffff", 4);
    const boardItems: Phaser.GameObjects.Text[] = [this.boardMsg];
    for (let i = 0; i < 10; i++) {
      const x = i < 5 ? 80 : 540;
      const y = 492 + (i % 5) * 22;
      const left = txt(x, y, "", 18, "#ffffff", 3).setOrigin(0, 0.5);
      const right = txt(x + 380, y, "", 18, "#ffffff", 3).setOrigin(1, 0.5);
      this.boardRows.push({ left, right });
      boardItems.push(left, right);
    }
    this.boardUI = this.add.container(0, 0, boardItems).setDepth(21);

    // NEW: full-screen leaderboard, opened by clicking the LEADERBOARD line
    this.modalDim = this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.93).setDepth(40).setInteractive();
    const mTitle = txt(W / 2, 58, "LEADERBOARD", 70, "#ffd400", 8).setDepth(41);
    mTitle.setShadow(5, 5, "#e10600", 0, true, true);
    this.modalMsg = txt(W / 2, 300, "", 28, "#ffffff", 5).setDepth(41);
    this.modalObjs = [this.modalDim, mTitle, this.modalMsg];
    for (let i = 0; i < 10; i++) {
      const y = 135 + i * 38;
      const left = txt(240, y, "", 30, "#ffffff", 5).setOrigin(0, 0.5).setDepth(41);
      const right = txt(760, y, "", 30, "#ffffff", 5).setOrigin(1, 0.5).setDepth(41);
      this.modalRows.push({ left, right });
      this.modalObjs.push(left, right);
    }
    this.modalClose = txt(W / 2, 550, "CLOSE", 38, "#ffd400", 6)
      .setDepth(41)
      .setInteractive({ useHandCursor: true });
    this.modalClose.on("pointerover", () => this.modalClose.setColor("#ffffff"));
    this.modalClose.on("pointerout", () => this.modalClose.setColor("#ffd400"));
    this.modalClose.on("pointerdown", () => this.closeBoard());
    this.modalObjs.push(this.modalClose);
    this.showModal(false);

    // Exit button (top-right; shown on the start and game-over screens, hidden while playing)
    this.exitBtn = txt(0, 0, "EXIT GAME", 22, "#9a9a9a", 5)
      .setOrigin(1, 0)
      .setPosition(W - 24, 16)
      .setDepth(25)
      .setInteractive({ useHandCursor: true });
    this.exitBtn.on("pointerover", () => this.exitBtn.setColor("#ffd400"));
    this.exitBtn.on("pointerout", () => this.exitBtn.setColor("#9a9a9a"));
    this.exitBtn.on("pointerdown", () => this.exitGame());

    // NEW: "RIDING AS NAME - CHANGE" (top-centre, outside gameplay)
    this.nameBtn = txt(W / 2, 28, "", 20, "#9a9a9a", 4)
      .setDepth(25)
      .setInteractive({ useHandCursor: true });
    this.nameBtn.on("pointerover", () => this.nameBtn.setColor("#ffd400"));
    this.nameBtn.on("pointerout", () => this.nameBtn.setColor("#9a9a9a"));
    this.nameBtn.on("pointerdown", () => {
      if (this.state !== "playing" && !this.nameOpen) this.askName(true, () => this.refreshNameUI());
    });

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
      kb.addCapture("UP,DOWN,SPACE"); // stop the page scrolling while playing
      this.upKey = kb.addKey(Phaser.Input.Keyboard.KeyCodes.UP);

      kb.on("keydown-UP", (e: KeyboardEvent) => {
        if (e.repeat) return;
        if (this.state === "playing") this.requestJump();
        else this.onConfirm();
      });
      kb.on("keydown-SPACE", (e: KeyboardEvent) => {
        if (e.repeat) return;
        if (this.state === "playing") this.throwCan();
        else this.onConfirm();
      });
      kb.on("keydown-ENTER", (e: KeyboardEvent) => {
        if (e.repeat) return;
        this.onConfirm();
      });
      // ESC leaves the game (only outside gameplay)
      kb.on("keydown-ESC", () => {
        if (this.boardOpen) this.closeBoard();
        else if (this.state !== "playing") this.exitGame();
      });
      kb.on("keydown-M", () => {
        this.muted = !this.muted;
        this.sound.mute = this.muted; // NEW: mutes the soundtrack too
      });
      kb.on("keydown-D", () => {
        this.debugText.setVisible(!this.debugText.visible);
      });
    }

    // Mouse click / touch
    // "over" lists the objects under the pointer; if it's a button (EXIT / name), ignore the click here.
    this.input.on(
      "pointerdown",
      (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
        if (over.length > 0) return;
        if (this.state !== "playing") {
          this.onConfirm();
          this.ignoreUp = true; // don't let this same click also throw a can
          this.swipeStartY = null;
          return;
        }
        this.swipeStartY = p.y;
        this.tapOK = true;
        this.pressTime = this.time.now;
      }
    );

    // Swipe up = jump. Detected while the finger moves so it feels instant.
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (this.state !== "playing" || !p.isDown || this.swipeStartY === null) return;
      const dy = this.swipeStartY - p.y;
      if (Math.abs(dy) > 25) this.tapOK = false;
      if (dy > 40) {
        this.requestJump();
        this.swipeStartY = null; // one jump per swipe
      }
    });

    // Quick tap (no swipe) = throw a can
    this.input.on("pointerup", () => {
      if (this.ignoreUp) {
        this.ignoreUp = false;
        this.swipeStartY = null;
        return;
      }
      if (this.state === "playing" && this.tapOK && this.time.now - this.pressTime < 350) {
        this.throwCan();
      }
      this.tapOK = false;
      this.swipeStartY = null;
    });
  }

  // ==================================================================
  // SOUND (soundtrack + tiny synthesised effects)
  // ==================================================================
  private setupMusic() {
    if (!this.cache.audio.exists("music")) return; // file missing - game still runs, just silent
    this.music = this.sound.add("music", { loop: true, volume: MUSIC_VOL });
  }

  /** Starts the soundtrack (only called from a click/key press, so browsers allow it). */
  private startMusic() {
    if (!this.music) return;
    if (!this.music.isPlaying) this.music.play();
    this.fadeMusic(MUSIC_VOL);
  }

  private fadeMusic(volume: number) {
    if (!this.music) return;
    this.tweens.killTweensOf(this.music);
    this.tweens.add({ targets: this.music, volume, duration: 400 });
  }

  private sfx(freq: number, dur: number, type: OscillatorType = "square", vol = 0.06, slideTo?: number) {
    if (this.muted) return;
    try {
      const ctx = (this.sound as Phaser.Sound.WebAudioSoundManager).context;
      if (!ctx || ctx.state !== "running") return;
      const now = ctx.currentTime;
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, now);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.connect(gain);
      gain.connect(ctx.destination);
      o.start(now);
      o.stop(now + dur);
    } catch {
      /* sound is optional - never crash the game because of it */
    }
  }

  // ==================================================================
  // NAME ENTRY + LEADERBOARD
  // ==================================================================
  private refreshNameUI() {
    this.nameBtn.setText(this.playerName ? `RIDING AS ${this.playerName}  ·  CHANGE` : "PICK A NAME");
  }

  private closeNameOverlay() {
    if (this.nameOverlay) {
      this.nameOverlay.remove();
      this.nameOverlay = null;
    }
    this.nameOpen = false;
    if (this.input && this.input.keyboard) this.input.keyboard.enabled = true;
  }

  /**
   * Shows a small HTML pop-up asking for a leaderboard name (a real <input>, so phones get
   * their keyboard). While it is open the game's own key handling is switched off, otherwise
   * SPACE / UP would be swallowed while typing.
   */
  private askName(cancelable: boolean, done: (name: string) => void) {
    if (this.nameOpen) return;
    this.nameOpen = true;
    if (this.input.keyboard) this.input.keyboard.enabled = false;

    const wrap = document.createElement("div");
    wrap.style.cssText =
      "position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;" +
      `background:rgba(0,0,0,.82);font-family:${FONT};cursor:auto;`;
    for (const ev of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "click"] as const) {
      wrap.addEventListener(ev, (e) => e.stopPropagation());
    }

    const card = document.createElement("div");
    card.style.cssText =
      "background:#111;border:6px solid #ffd400;box-shadow:8px 8px 0 #e10600;padding:26px 30px;" +
      "width:min(420px,88vw);text-align:center;color:#fff;box-sizing:border-box;";

    const title = document.createElement("div");
    title.textContent = cancelable ? "CHANGE YOUR NAME" : "PICK YOUR NAME";
    title.style.cssText = "font-size:38px;color:#ffd400;letter-spacing:1px;";

    const sub = document.createElement("div");
    sub.textContent = "This is how you'll show up on the leaderboard.";
    sub.style.cssText = "font-size:16px;color:#ccc;margin:8px 0 18px;font-family:Arial,sans-serif;";

    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = MAX_NAME;
    input.value = this.playerName;
    input.placeholder = "YOUR NAME";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("autocapitalize", "characters");
    input.style.cssText =
      "width:100%;box-sizing:border-box;font:28px Impact,'Arial Black',sans-serif;text-align:center;" +
      "text-transform:uppercase;padding:10px;background:#000;color:#ffd400;border:4px solid #fff;outline:none;" +
      "cursor:text;caret-color:#ffd400;pointer-events:auto;user-select:text;-webkit-user-select:text;";

    const err = document.createElement("div");
    err.style.cssText = "min-height:22px;color:#ff5a4d;font-size:15px;margin:10px 0 6px;font-family:Arial,sans-serif;";

    const mkBtn = (label: string, bg: string, fg: string) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText =
        `font:26px Impact,'Arial Black',sans-serif;padding:8px 22px;margin:0 6px;background:${bg};color:${fg};` +
        "border:4px solid #000;box-shadow:4px 4px 0 #e10600;cursor:pointer;pointer-events:auto;";
      return b;
    };

    const close = () => this.closeNameOverlay();

    const submit = () => {
      const name = cleanName(input.value);
      if (name.length < MIN_NAME) {
        err.textContent = `Use ${MIN_NAME}-${MAX_NAME} characters: letters, numbers, space . _ -`;
        return;
      }
      setName(name);
      this.playerName = name;
      close();
      done(name);
    };

    const okBtn = mkBtn(cancelable ? "SAVE" : "LET'S GO", "#ffd400", "#000");
    okBtn.addEventListener("click", submit);

    const row = document.createElement("div");
    row.appendChild(okBtn);
    if (cancelable) {
      const cancelBtn = mkBtn("CANCEL", "#333", "#fff");
      cancelBtn.addEventListener("click", close);
      row.appendChild(cancelBtn);
    }

    // Keep typing away from the game (Phaser listens on the whole window).
    for (const ev of ["keydown", "keyup", "keypress"] as const) {
      input.addEventListener(ev, (e) => e.stopPropagation());
    }
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submit();
      else if (e.key === "Escape" && cancelable) close();
    });

    card.addEventListener("click", (e) => {
      if (e.target === card) input.focus();
    });
    card.append(title, sub, input, err, row);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
    this.nameOverlay = wrap;
    window.setTimeout(() => {
      input.focus();
      input.select();
    }, 50);
  }

  private showModal(on: boolean) {
    for (const o of this.modalObjs) o.setVisible(on);
    for (const o of [this.modalDim, this.modalClose]) if (o.input) o.input.enabled = on;
  }

  private openBoard() {
    if (this.state === "playing" || this.nameOpen || this.boardOpen) return;
    this.boardOpen = true;
    this.showModal(true);
    void this.refreshBoard(); // fresh scores every time it opens
  }

  private closeBoard() {
    this.boardOpen = false;
    this.showModal(false);
  }

  private async refreshBoard() {
    if (!leaderboardConfigured) {
      this.boardStatus = "LEADERBOARD NOT SET UP YET";
      this.renderBoard();
      return;
    }
    const rows = await fetchTop(10);
    if (!this.alive) return;
    if (rows) {
      this.board = rows;
      if (rows.length === 0) this.boardStatus = "NO SCORES YET - BE THE FIRST!";
    } else if (this.board.length === 0) {
      this.boardStatus = "COULDN'T LOAD SCORES";
    }
    this.renderBoard();
  }

  private renderBoard() {
    const me = getPlayerId();
    this.boardHead.setText(`LEADERBOARD (CLICK TO OPEN)   ·   YOUR BEST ${this.best}`);
    this.modalMsg.setText(this.board.length === 0 ? this.boardStatus : "");
    this.boardMsg.setText(this.board.length === 0 ? this.boardStatus : "");
    for (let i = 0; i < this.boardRows.length; i++) {
      const row = this.boardRows[i];
      const e = this.board[i];
      const big = this.modalRows[i];
      if (!e) {
        row.left.setText("");
        row.right.setText("");
        big.left.setText("");
        big.right.setText("");
        continue;
      }
      const mine = e.player_id === me;
      const color = mine ? "#ffd400" : "#ffffff";
      row.left.setText(`${i + 1}. ${e.name}`).setColor(color);
      row.right.setText(String(e.score)).setColor(color);
      big.left.setText(`${i + 1}. ${e.name}`).setColor(color);
      big.right.setText(String(e.score)).setColor(color);
    }
    const top = this.board[0];
    this.worldText.setText(top ? `#1 ${top.name}  ${top.score}` : "");
  }

  /** Sends the finished run, reloads the board and shows the player's rank. */
  private async postScore(score: number) {
    this.rankText.setText("");
    if (!leaderboardConfigured) return;
    if (score > 0) await submitScore(this.playerName, score);
    await this.refreshBoard();
    if (!this.alive) return;
    const idx = this.board.findIndex((e) => e.player_id === getPlayerId());
    if (idx >= 0) this.rankText.setText(`YOU'RE #${idx + 1} ON THE LEADERBOARD`);
  }

  // ==================================================================
  // STATE HELPERS
  // ==================================================================
  private loadBest() {
    try {
      this.best = Number(window.localStorage.getItem("blucrun-best") || 0) || 0;
    } catch {
      this.best = 0;
    }
    this.bestText.setText(`BEST ${this.best}`);
  }

  private setState(s: GameState) {
    this.state = s;
    this.menuUI.setVisible(s === "menu");
    this.overUI.setVisible(s === "gameover");
    this.boardUI.setVisible(s !== "playing");
    this.scoreText.setVisible(s !== "menu");
    this.bestText.setVisible(s === "playing");
    this.worldText.setVisible(s === "playing");
    if (s !== "playing") {
      this.slowLabel.setVisible(false);
      this.flyLabel.setVisible(false);
      this.hudGfx.clear();
    }

    // The EXIT and name buttons only exist outside gameplay, so they can't be hit by accident mid-run.
    const showBtns = s !== "playing";
    for (const b of [this.exitBtn, this.nameBtn, this.boardHead]) {
      b.setVisible(showBtns);
      if (b.input) b.input.enabled = showBtns;
    }
  }

  // Leaves the game page. Game.tsx supplies the real "go home" function.
  private exitGame() {
    this.sound.stopAll();
    const goHome = this.game.registry.get("onExit") as (() => void) | undefined;
    if (goHome) goHome();
    else window.location.assign("/");
  }

  private startRun() {
    this.resetWorld();
    this.setState("playing");
    this.sfx(400, 0.2, "triangle", 0.07, 800);
    this.startMusic();
  }

  private onConfirm() {
    if (this.nameOpen) return;
    if (this.boardOpen) {
      this.closeBoard(); // ENTER / SPACE / UP just close the leaderboard
      return;
    }
    if (this.state === "menu") {
      // First time here? Ask for a leaderboard name before the first run.
      if (!this.playerName) {
        this.askName(false, () => {
          this.refreshNameUI();
          this.startRun();
        });
      } else {
        this.startRun();
      }
    } else if (this.state === "gameover") {
      // Small delay so a frantic click at the moment of death doesn't skip the screen.
      if (this.time.now - this.deadAt > 500) this.startRun();
    }
  }

  private makeRoof(x: number, w: number, top: number): Roof {
    return { x, w, top, seed: Phaser.Math.Between(0, 999), ramp: null, decor: [], tag: null, tagOx: 0 };
  }

  private addTag(r: Roof, minOx: number) {
    if (r.w < minOx + 280 || Math.random() > 0.55) return;
    const words = ["BLUC", "FSHN", "BLUC FSHN", "YELLOW JACKET", "NAIROBI", "254", "SK8 OR DIE"];
    const colors = ["#ffd400", "#e10600", "#5b8cff"];
    r.tagOx = Phaser.Math.Between(minOx, Math.round(r.w - 260));
    r.tag = this.add
      .text(0, 0, Phaser.Utils.Array.GetRandom(words), {
        fontFamily: FONT,
        fontSize: "46px",
        color: Phaser.Utils.Array.GetRandom(colors),
        stroke: "#000000",
        strokeThickness: 6,
      })
      .setOrigin(0, 0)
      .setDepth(1.2)
      .setRotation(Phaser.Math.FloatBetween(-0.08, 0.04))
      .setAlpha(0.9)
      .setVisible(false);
  }

  private removeRoof(r: Roof) {
    if (r.tag) r.tag.destroy();
    r.tag = null;
    this.zombies = this.zombies.filter((z) => {
      if (z.roof === r) {
        z.img.destroy();
        return false;
      }
      return true;
    });
    this.pickups = this.pickups.filter((p) => {
      if (p.roof === r) {
        p.obj.destroy();
        return false;
      }
      return true;
    });
  }

  private resetWorld() {
    for (const r of this.roofs) this.removeRoof(r);
    for (const c of this.cans) c.img.destroy();
    for (const z of this.zombies) z.img.destroy();
    for (const p of this.pickups) p.obj.destroy();
    this.cans = [];
    this.zombies = [];
    this.pickups = [];

    this.baseSpeed = BASE_SPEED;
    this.curSpeed = BASE_SPEED;
    this.elapsed = 0;
    this.distance = 0;
    this.bonus = 0;
    this.bgOffset = 0;
    this.roofCount = 0;
    this.slowT = 0;
    this.slowMul = 1;
    this.flyT = 0;
    this.flyUp = 0;
    this.invuln = 0;
    this.cooldown = 0;
    this.throwT = 0;

    // One long starting rooftop so the player has a safe runway.
    const first = this.makeRoof(-100, 1000, 440);
    first.decor = [
      { kind: "dish", ox: 560 },
      { kind: "tank", ox: 820 },
    ];
    this.roofs = [first];
    this.addTag(first, 300);
    while (this.lastRoofEnd() < W + 300) this.spawnRoof();

    this.feetY = first.top;
    this.takeoffY = first.top;
    this.vy = 0;
    this.grounded = true;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.airTime = 0;
    this.jumped = false;
    this.flipped = false;
    this.spinning = false;
    this.spinT = 0;
    this.spinP = 0;
    this.fromRamp = false;
    this.currentRoof = first;
    this.swipeStartY = null;

    this.wings.setVisible(false);
    this.rig.setRotation(0);
    this.player.setRotation(0);
    this.player.setAlpha(1);
    this.player.setPosition(PLAYER_X, this.feetY);
    this.scoreText.setText("SCORE 0");
    this.bestText.setText(`BEST ${this.best}`);
  }

  private lastRoofEnd(): number {
    const last = this.roofs[this.roofs.length - 1];
    return last.x + last.w;
  }

  /**
   * Adds one rooftop after the last one. Gap size scales with the current speed,
   * because faster scrolling means a jump covers more distance.
   * (An ollie covers about speed * 0.77 px; gaps are at most speed * 0.34 px.)
   */
  private spawnRoof() {
    const last = this.roofs[this.roofs.length - 1];
    const s = this.baseSpeed;
    const d = Phaser.Math.Clamp(this.elapsed / 90, 0, 1); // 0 = easy ... 1 = hardest
    const L = Phaser.Math.Linear;

    const gap = s * Phaser.Math.FloatBetween(L(0.16, 0.22, d), L(0.26, 0.34, d));
    let w = Math.round(s * Phaser.Math.FloatBetween(0.85, 1.4));
    const range = Math.round(L(40, 55, d));
    const top = Phaser.Math.Clamp(last.top + Phaser.Math.Between(-range, range), 380, 480);

    this.roofCount++;
    let kind: "plain" | "ramp" | "zombie" = "plain";
    if (this.roofCount > 2) {
      if (Math.random() < L(0.18, 0.3, d)) kind = "ramp";
      else if (Math.random() < L(0.45, 0.85, d)) kind = "zombie";
    }

    const roof = this.makeRoof(last.x + last.w + gap, w, top);
    const zombieOx: number[] = [];

    if (kind === "ramp") {
      // Ramp at the start of the roof; the roof is long enough to LAND on the same roof.
      const ramp: Ramp = { ox: 120, w: 130, h: 52, used: false };
      roof.ramp = ramp;
      w = Math.max(w, Math.ceil(ramp.ox + ramp.w + s * 1.0 + 190));
      roof.w = w;
    } else if (kind === "zombie") {
      const two = d > 0.35 && Math.random() < 0.4;
      const spacing = 200 + s * 0.55 + Phaser.Math.Between(0, 50);
      if (two) w = Math.max(w, Math.ceil(300 + 60 + spacing + s * 0.7 + 130));
      else w = Math.max(w, Math.ceil(560 + s * 0.9));
      roof.w = w;
      const first = 300 + Phaser.Math.Between(0, 50);
      zombieOx.push(first);
      if (two) zombieOx.push(first + spacing);
      const pFat = L(0.25, 0.5, d);
      for (const ox of zombieOx) this.spawnZombie(roof, ox, Math.random() < pFat ? "fat" : "skinny");
    }

    // scenery
    if (kind !== "ramp") {
      const n = Phaser.Math.Between(1, 2);
      const kinds: Decor["kind"][] = ["tank", "dish", "line"];
      for (let i = 0; i < n; i++) {
        const dk = Phaser.Utils.Array.GetRandom(kinds);
        const ox = Phaser.Math.Between(60, Math.max(61, Math.round(w - 200)));
        roof.decor.push({ kind: dk, ox });
      }
    }
    this.addTag(roof, kind === "ramp" ? 330 : 40);

    // power-up pickups (never on ramp roofs)
    if (this.roofCount > 1 && kind !== "ramp" && Math.random() < 0.22) {
      const pk: PKind = Math.random() < 0.5 ? "slow" : "fly";
      if (zombieOx.length > 0) this.spawnPickup(roof, zombieOx[0] - 170, 70, pk);
      else this.spawnPickup(roof, Phaser.Math.Between(150, Math.max(151, Math.round(w - 150))), Phaser.Utils.Array.GetRandom([70, 150]), pk);
    }

    this.roofs.push(roof);
  }

  private spawnZombie(roof: Roof, ox: number, kind: ZKind) {
    const img = this.add.image(0, 0, kind === "fat" ? "z_fat" : "z_skinny").setOrigin(0.5, 1).setDepth(1.8);
    this.zombies.push({
      img,
      roof,
      ox,
      kind,
      hp: kind === "fat" ? 2 : 1,
      w: kind === "fat" ? 62 : 34,
      h: kind === "fat" ? 100 : 110,
      phase: Math.random() * 6,
    });
  }

  private spawnPickup(roof: Roof, ox: number, yoff: number, kind: PKind) {
    const color = kind === "slow" ? BLUE : YELLOW;
    const circle = this.add.circle(0, 0, 28, color).setStrokeStyle(5, 0x000000);
    const ring = this.add.circle(0, 0, 36, color, 0).setStrokeStyle(2, 0xffffff, 0.7);
    const label = this.add
      .text(0, 0, kind === "slow" ? "SLOW" : "FLY", {
        fontFamily: FONT,
        fontSize: kind === "slow" ? "16px" : "20px",
        color: kind === "slow" ? "#ffffff" : "#000000",
      })
      .setOrigin(0.5);
    const obj = this.add.container(0, 0, [ring, circle, label]).setDepth(1.9);
    this.tweens.add({ targets: ring, scale: 1.25, alpha: 0.2, duration: 700, yoyo: true, repeat: -1 });
    this.pickups.push({ obj, roof, ox, yoff, kind, phase: Math.random() * 6 });
  }

  // ==================================================================
  // ACTIONS
  // ==================================================================
  private requestJump() {
    if (this.flyT > 0) {
      this.flyUp = 0.5; // while flying, UP makes the bee climb
      return;
    }
    // Second press shortly after take-off (or any time in the air after a ramp) = kickflip
    if (!this.grounded && this.coyote <= 0 && this.jumped && !this.flipped) {
      if (this.fromRamp || this.airTime < FLIP_WINDOW) {
        this.startKickflip();
        return;
      }
    }
    this.jumpBuffer = BUFFER;
  }

  private launch(v: number, fromRamp: boolean) {
    this.vy = -v;
    this.grounded = false;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.jumped = true;
    this.flipped = false;
    this.spinning = false;
    this.spinP = 0;
    this.airTime = 0;
    this.fromRamp = fromRamp;
    this.takeoffY = this.feetY;
    this.dust(PLAYER_X, this.feetY, 6);
    if (fromRamp) {
      this.sfx(250, 0.4, "sawtooth", 0.07, 700);
    } else {
      this.sfx(300, 0.15, "square", 0.05, 600);
    }
  }

  private startKickflip() {
    this.flipped = true;
    this.spinning = true;
    this.spinT = 0;
    this.spinP = 0;
    if (!this.fromRamp) {
      // Boost up to a fixed peak height so a kickflip is always higher than an ollie.
      const h = this.takeoffY - this.feetY;
      const v = Math.sqrt(Math.max(0, 2 * GRAVITY * (KICK_APEX - h)));
      this.vy = Math.min(this.vy, -v);
    }
    this.sfx(500, 0.25, "triangle", 0.06, 900);
  }

  private onLand() {
    let pts = 0;
    let label = "";
    const trickDone = this.flipped && this.spinP >= 0.75;
    if (trickDone && this.fromRamp) {
      pts = 300;
      label = "RAMP KICKFLIP! +300";
    } else if (trickDone) {
      pts = 150;
      label = "KICKFLIP! +150";
    } else if (this.fromRamp) {
      pts = 100;
      label = "RAMP JUMP! +100";
    }
    if (pts > 0) {
      this.bonus += pts;
      this.popText(PLAYER_X + 60, this.feetY - 130, label, "#ffd400", 30);
      this.sfx(600, 0.25, "triangle", 0.07, 1200);
    } else {
      this.sfx(90, 0.08, "sine", 0.08);
    }
    this.jumped = false;
    this.flipped = false;
    this.spinning = false;
    this.fromRamp = false;
    this.spinP = 0;
    this.rig.setRotation(0);
    this.dust(PLAYER_X, this.feetY, 8);
    this.tweens.add({ targets: this.player, scaleY: 0.88, scaleX: 1.08, duration: 70, yoyo: true });
  }

  private throwCan() {
    if (this.state !== "playing" || this.cooldown > 0) return;
    this.cooldown = CAN_COOLDOWN;
    this.throwT = 0.22;
    const img = this.add.image(PLAYER_X + 40, this.feetY - 62, this.canKey, this.canFrame).setDepth(2.2);
    const fr = this.textures.getFrame(this.canKey, this.canFrame);
    img.setScale(CAN_H / fr.height);
    this.cans.push({ img, x: PLAYER_X + 40, y: this.feetY - 62, vx: CAN_SPEED, vy: -110 });
    this.sfx(700, 0.1, "sawtooth", 0.04, 300);
  }

  private startSlow() {
    this.slowT = SLOW_DUR;
    this.banner("SLOW DOWN!", "#5b8cff");
    this.sfx(500, 0.5, "sine", 0.08, 120);
  }

  private startFly() {
    this.flyT = FLY_DUR;
    this.vy = 0;
    this.grounded = false;
    this.jumped = false;
    this.flipped = false;
    this.spinning = false;
    this.fromRamp = false;
    this.rig.setRotation(0);
    this.wings.setVisible(true);
    this.banner("GET FLY!", "#ffd400");
    this.sfx(300, 0.2, "triangle", 0.07, 900);
    this.time.delayedCall(120, () => this.sfx(500, 0.2, "triangle", 0.07, 1200));
  }

  private endFly() {
    this.flyT = 0;
    this.vy = 0;
    this.invuln = 1.2; // short grace period so you aren't punished the instant wings vanish
    this.wings.setVisible(false);
    this.sfx(600, 0.3, "triangle", 0.06, 200);
  }

  private die(reason: "fall" | "crash" | "zombie") {
    if (this.state !== "playing") return;
    this.deadAt = this.time.now;
    const score = this.currentScore();
    const isNewBest = score > this.best; // (checked BEFORE updating best)
    if (isNewBest) {
      this.best = score;
      try {
        window.localStorage.setItem("blucrun-best", String(score));
      } catch {
        /* ignore */
      }
    }
    const msg =
      reason === "fall"
        ? "You missed the next rooftop!"
        : reason === "crash"
          ? "You hit the side of a building!"
          : "A zombie got you!";
    this.deathReasonText.setText(msg);
    this.finalScoreText.setText(`SCORE ${score}`);
    this.overBestText.setText(isNewBest ? "NEW BEST!" : `BEST ${this.best}`);
    this.rankText.setText("");
    this.wings.setVisible(false);
    this.setState("gameover");
    this.renderBoard();
    this.cameras.main.shake(250, 0.012);
    this.cameras.main.flash(120, 255, 60, 60);
    this.sfx(220, 0.6, "sawtooth", 0.09, 40);
    this.fadeMusic(MUSIC_DUCK);
    void this.postScore(score); // NEW: send to the online leaderboard
  }

  private currentScore(): number {
    return Math.floor(this.distance / 20) + this.bonus;
  }

  // ==================================================================
  // EFFECTS
  // ==================================================================
  private popText(x: number, y: number, s: string, color: string, size = 28) {
    const t = this.add
      .text(x, y, s, { fontFamily: FONT, fontSize: `${size}px`, color, stroke: "#000000", strokeThickness: 5 })
      .setOrigin(0.5)
      .setDepth(12);
    this.tweens.add({
      targets: t,
      y: y - 60,
      alpha: 0,
      duration: 900,
      ease: "Cubic.easeOut",
      onComplete: () => t.destroy(),
    });
  }

  private banner(s: string, color: string) {
    const t = this.add
      .text(W / 2, 150, s, { fontFamily: FONT, fontSize: "80px", color, stroke: "#000000", strokeThickness: 10 })
      .setOrigin(0.5)
      .setDepth(12)
      .setScale(0.3);
    t.setShadow(5, 5, "#e10600", 0, true, true);
    this.tweens.add({ targets: t, scale: 1, duration: 220, ease: "Back.easeOut" });
    this.tweens.add({
      targets: t,
      alpha: 0,
      delay: 900,
      duration: 400,
      onComplete: () => t.destroy(),
    });
  }

  private burst(x: number, y: number, color: number, count: number) {
    for (let i = 0; i < count; i++) {
      const p = this.add.rectangle(x, y, 8, 8, color).setDepth(11);
      const a = Math.random() * Math.PI * 2;
      const dist = Phaser.Math.Between(25, 70);
      this.tweens.add({
        targets: p,
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        alpha: 0,
        angle: Phaser.Math.Between(-180, 180),
        scale: 0.2,
        duration: 380,
        onComplete: () => p.destroy(),
      });
    }
  }

  private dust(x: number, y: number, count: number) {
    for (let i = 0; i < count; i++) {
      const p = this.add.circle(x + Phaser.Math.Between(-20, 20), y, Phaser.Math.Between(3, 6), 0xaaaaaa, 0.7).setDepth(1.9);
      this.tweens.add({
        targets: p,
        x: p.x - Phaser.Math.Between(20, 80),
        y: y - Phaser.Math.Between(5, 30),
        alpha: 0,
        duration: 400,
        onComplete: () => p.destroy(),
      });
    }
  }

  private impact(x: number, y: number) {
    const words = ["POW!", "BAM!", "WHAM!", "BONK!"];
    const t = this.add
      .text(x, y - 20, Phaser.Utils.Array.GetRandom(words), {
        fontFamily: FONT,
        fontSize: "40px",
        color: "#ffd400",
        stroke: "#e10600",
        strokeThickness: 8,
      })
      .setOrigin(0.5)
      .setDepth(12)
      .setRotation(Phaser.Math.FloatBetween(-0.3, 0.3))
      .setScale(0.4);
    this.tweens.add({ targets: t, scale: 1.1, duration: 120, ease: "Back.easeOut" });
    this.tweens.add({ targets: t, alpha: 0, delay: 250, duration: 250, onComplete: () => t.destroy() });
    this.burst(x, y, YELLOW, 6);
    this.burst(x, y, RED, 5);
  }

  // ==================================================================
  // UPDATE (runs every frame)
  // ==================================================================
  update(_time: number, delta: number) {
    // Clamp dt so a lag spike / switching tabs can't teleport the player through a roof.
    const dt = Math.min(delta / 1000, 1 / 30);
    this.t += dt;

    if (this.state === "menu") {
      this.bgOffset += 25 * dt;
      this.player.y = this.feetY;
      this.beeImg.y = 35 + Math.sin(this.t * 3) * 3;
    } else if (this.state === "playing") {
      this.stepPlaying(dt);
    }

    this.drawBackground();
    this.drawRoofs();
    this.drawFx(dt);

    if (this.debugText.visible) {
      this.debugText.setText(
        `state=${this.state} feetY=${this.feetY.toFixed(1)} vy=${this.vy.toFixed(0)} ` +
          `grounded=${this.grounded} roofs=${this.roofs.length} zombies=${this.zombies.length} ` +
          `speed=${this.curSpeed.toFixed(0)} fly=${this.flyT.toFixed(1)} slow=${this.slowT.toFixed(1)}`
      );
    }
  }

  private surfaceY(r: Roof): number {
    let s = r.top;
    if (r.ramp) {
      const f = (PLAYER_X - (r.x + r.ramp.ox)) / r.ramp.w;
      if (f > 0 && f <= 1) s -= r.ramp.h * f;
    }
    return s;
  }

  private stepPlaying(dt: number) {
    // ---- 1. Difficulty and scrolling ----
    this.elapsed += dt;
    this.baseSpeed = Math.min(MAX_SPEED, BASE_SPEED + this.elapsed * SPEED_RAMP);
    if (this.slowT > 0) this.slowT = Math.max(0, this.slowT - dt);
    const slowTarget = this.slowT > 0 ? SLOW_FACTOR : 1;
    this.slowMul += (slowTarget - this.slowMul) * Math.min(1, dt * 6);
    this.curSpeed = this.baseSpeed * this.slowMul;

    const dx = this.curSpeed * dt;
    this.distance += dx;
    this.bgOffset += dx;
    for (const r of this.roofs) r.x -= dx;

    while (this.roofs.length > 1 && this.roofs[0].x + this.roofs[0].w < -100) {
      const old = this.roofs.shift();
      if (old) this.removeRoof(old);
    }
    while (this.lastRoofEnd() < W + 300) this.spawnRoof();

    // ---- 2. Timers ----
    this.invuln = Math.max(0, this.invuln - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.throwT = Math.max(0, this.throwT - dt);
    this.flyUp = Math.max(0, this.flyUp - dt);

    // ---- 3. Player movement ----
    if (this.flyT > 0) {
      this.stepFly(dt);
    } else if (!this.stepGround(dt)) {
      return; // died
    }

    // ---- 4. Trick spin ----
    if (this.spinning) {
      this.spinT += dt;
      this.spinP = Math.min(1, this.spinT / FLIP_TIME);
      this.rig.setRotation(-this.spinP * Math.PI * 2);
      if (this.spinP >= 1) {
        this.spinning = false;
        this.rig.setRotation(0);
      }
    }

    // ---- 5. Zombies, cans, pickups ----
    this.updateZombies(dt);
    this.updateCans(dt);
    if (!this.checkZombieHit()) return;
    this.updatePickups();

    // ---- 6. Visuals ----
    this.player.setPosition(PLAYER_X, this.feetY);
    if (this.flyT > 0) {
      this.player.setRotation(0.1);
      this.beeImg.y = 35 + Math.sin(this.t * 8) * 2;
    } else if (this.grounded) {
      this.player.setRotation(0);
      this.beeImg.y = 35 + Math.sin(this.t * 18) * 1.5;
    } else {
      this.player.setRotation(Phaser.Math.Clamp(this.vy * 0.0003, -0.25, 0.25));
      this.beeImg.y = 35;
    }
    // throwing animation: lean forward then back
    if (this.throwT > 0) {
      const p = 1 - this.throwT / 0.22;
      this.beeImg.setRotation(Math.sin(p * Math.PI) * 0.35);
    } else {
      this.beeImg.setRotation(0);
    }
    if (this.invuln > 0 && this.flyT <= 0) this.player.setAlpha(Math.sin(this.t * 40) > 0 ? 1 : 0.4);
    else this.player.setAlpha(1);

    this.drawWings();
    const score = this.currentScore();
    this.scoreText.setText(`SCORE ${score}`);
    this.bestText.setText(`BEST ${Math.max(this.best, score)}`); // NEW: high-score counter climbs live when you beat it
    this.drawHud();
  }

  private stepFly(dt: number) {
    this.flyT -= dt;
    const up = (this.upKey ? this.upKey.isDown : false) || this.flyUp > 0;
    const target = (up ? FLY_HIGH : FLY_LOW) + Math.sin(this.t * 5) * 7;
    this.feetY += (target - this.feetY) * Math.min(1, dt * 5);
    this.vy = 0;
    this.grounded = false;
    this.coyote = 0;
    this.airTime = 0;
    this.jumpBuffer = 0;
    if (this.flyT <= 0) this.endFly();
  }

  /** Gravity, jumping, landing and ramps. Returns false if the player died. */
  private stepGround(dt: number): boolean {
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = Math.max(0, this.coyote - dt);

    // Jump (with a little forgiveness: coyote time + input buffer)
    if (this.jumpBuffer > 0 && this.coyote > 0) this.launch(JUMP_V, false);

    const prevFeet = this.feetY;
    const wasGrounded = this.grounded;
    this.vy += GRAVITY * dt;
    this.feetY += this.vy * dt;
    this.grounded = false;

    for (const r of this.roofs) {
      const overlapsX = PLAYER_X + FOOT_HALF > r.x && PLAYER_X - FOOT_HALF < r.x + r.w;
      if (!overlapsX) continue;

      const surf = this.surfaceY(r);
      const crossedTop = this.vy >= 0 && prevFeet <= surf + 14 && this.feetY >= surf;
      if (crossedTop) {
        this.feetY = surf;
        this.vy = 0;
        this.grounded = true;
        this.coyote = COYOTE;
        this.currentRoof = r;
      } else if (this.feetY > r.top + 8 && prevFeet > r.top + 4) {
        this.die("crash"); // inside the building's side wall
        return false;
      }
    }

    if (this.grounded) {
      this.airTime = 0;
      if (!wasGrounded) this.onLand();

      // Ramp launch: when we reach the top of a ramp we get thrown into the air.
      const r = this.currentRoof;
      if (r && r.ramp && !r.ramp.used) {
        const rx = r.x + r.ramp.ox;
        if (PLAYER_X >= rx + r.ramp.w * 0.85 && PLAYER_X <= rx + r.ramp.w + 30) {
          r.ramp.used = true;
          this.launch(RAMP_V, true);
        }
      }
    } else {
      this.airTime += dt;
    }

    if (this.feetY > H + 80) {
      this.die("fall");
      return false;
    }
    return true;
  }

  private updateZombies(dt: number) {
    for (const z of this.zombies) {
      z.ox = Math.max(20, z.ox - ZOMBIE_WALK * dt); // they shuffle toward you
      z.phase += dt * 8;
      const x = z.roof.x + z.ox;
      const bob = Math.abs(Math.sin(z.phase)) * 4;
      z.img.setPosition(x, z.roof.top - bob + 2);
      z.img.setRotation(Math.sin(z.phase) * 0.05);
    }
  }

  private updateCans(dt: number) {
    for (let i = this.cans.length - 1; i >= 0; i--) {
      const c = this.cans[i];
      c.vy += 500 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.img.setPosition(c.x, c.y);
      c.img.rotation += 16 * dt;

      let hit = false;
      for (const z of this.zombies) {
        const zx = z.roof.x + z.ox;
        const top = z.roof.top - z.h;
        const bottom = z.roof.top + 6;
        if (Math.abs(c.x - zx) < z.w / 2 + 14 && c.y > top && c.y < bottom) {
          this.hitZombie(z, c.x, c.y);
          hit = true;
          break;
        }
      }
      if (hit || c.x > W + 60 || c.y > H + 50) {
        c.img.destroy();
        this.cans.splice(i, 1);
      }
    }
  }

  private hitZombie(z: Zombie, x: number, y: number) {
    z.hp--;
    this.impact(x, y);
    if (z.hp > 0) {
      // fat zombie survived the first can
      z.img.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
      this.time.delayedCall(80, () => {
        if (z.img.active) z.img.setTint(0xff9a9a);
      });
      this.tweens.add({ targets: z.img, scaleX: 1.12, scaleY: 0.92, duration: 80, yoyo: true });
      this.sfx(180, 0.12, "square", 0.07, 90);
      return;
    }
    // defeated
    const pts = z.kind === "fat" ? 200 : 100;
    this.bonus += pts;
    this.popText(z.roof.x + z.ox, z.roof.top - z.h - 10, `+${pts}`, "#ffd400", 32);
    this.sfx(120, 0.3, "sawtooth", 0.08, 40);
    this.zombies = this.zombies.filter((o) => o !== z);
    const img = z.img;
    this.tweens.add({
      targets: img,
      x: img.x - 140,
      y: img.y - 70,
      angle: 120,
      alpha: 0,
      duration: 450,
      ease: "Cubic.easeOut",
      onComplete: () => img.destroy(),
    });
  }

  /** Returns false if the player died. */
  private checkZombieHit(): boolean {
    if (this.flyT > 0 || this.invuln > 0) return true; // wings / grace period protect you
    const px0 = PLAYER_X - 14;
    const px1 = PLAYER_X + 14;
    const py0 = this.feetY - 70;
    const py1 = this.feetY - 4;
    for (const z of this.zombies) {
      const zx = z.roof.x + z.ox;
      const zy1 = z.roof.top;
      const zy0 = zy1 - z.h + 10;
      if (px1 > zx - z.w / 2 && px0 < zx + z.w / 2 && py1 > zy0 && py0 < zy1) {
        this.die("zombie");
        return false;
      }
    }
    return true;
  }

  private updatePickups() {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      const x = p.roof.x + p.ox;
      const y = p.roof.top - p.yoff + Math.sin(this.t * 4 + p.phase) * 6;
      p.obj.setPosition(x, y);
      const dxp = x - PLAYER_X;
      const dyp = y - (this.feetY - 40);
      if (dxp * dxp + dyp * dyp < 55 * 55) {
        if (p.kind === "slow") this.startSlow();
        else this.startFly();
        this.bonus += 25;
        this.burst(x, y, p.kind === "slow" ? BLUE : YELLOW, 10);
        p.obj.destroy();
        this.pickups.splice(i, 1);
      }
    }
  }

  // ==================================================================
  // DRAWING
  // ==================================================================
  private drawWings() {
    const g = this.wings;
    g.clear();
    if (this.flyT <= 0) return;
    // blink in the last 1.5 s as a warning
    const blinking = this.flyT < 1.5 && Math.sin(this.t * 30) > 0;
    const flap = (Math.sin(this.t * 32) + 1) / 2; // 0..1
    const wing = (sx: number, sy: number, len: number, ang: number) => {
      const tx = sx + Math.cos(ang) * len;
      const ty = sy + Math.sin(ang) * len;
      const mx = sx + Math.cos(ang) * len * 0.5;
      const my = sy + Math.sin(ang) * len * 0.5;
      const nx = -Math.sin(ang) * len * 0.24;
      const ny = Math.cos(ang) * len * 0.24;
      g.fillStyle(BLUE, blinking ? 0.25 : 0.75);
      g.lineStyle(3, 0xffffff, blinking ? 0.3 : 0.9);
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(mx + nx, my + ny);
      g.lineTo(tx, ty);
      g.lineTo(mx - nx, my - ny);
      g.closePath();
      g.fillPath();
      g.strokePath();
    };
    wing(-6, -24, 95, -2.3 + flap * 0.8);
    wing(-6, -20, 78, -2.9 + flap * 0.6);
  }

  private drawHud() {
    const g = this.hudGfx;
    g.clear();
    const bar = (y: number, frac: number, color: number) => {
      g.fillStyle(0x000000, 0.7);
      g.fillRect(110, y - 8, 164, 16);
      g.fillStyle(color, 1);
      g.fillRect(112, y - 6, 160 * Phaser.Math.Clamp(frac, 0, 1), 12);
    };
    this.slowLabel.setVisible(this.slowT > 0);
    this.flyLabel.setVisible(this.flyT > 0);
    if (this.slowT > 0) bar(78, this.slowT / SLOW_DUR, BLUE);
    if (this.flyT > 0) bar(104, this.flyT / FLY_DUR, YELLOW);
    this.slowOverlay.setAlpha(0.16 * ((1 - this.slowMul) / (1 - SLOW_FACTOR)));
  }

  private drawFx(dt: number) {
    const g = this.fxGfx;
    g.clear();
    if (this.state !== "playing" || this.curSpeed < 450) return;
    g.fillStyle(0xffffff, 0.1);
    for (const s of this.streaks) {
      s.x -= this.curSpeed * 1.7 * dt;
      if (s.x + s.l < 0) {
        s.x = W + Phaser.Math.Between(0, 200);
        s.y = Phaser.Math.Between(40, H - 40);
      }
      g.fillRect(s.x, s.y, s.l, 2);
    }
  }

  private drawBackground() {
    const g = this.bgGfx;
    g.clear();
    g.fillStyle(0x080808, 1);
    g.fillRect(0, 0, W, H);
    g.fillStyle(0x0b1026, 1);
    g.fillRect(0, 130, W, 130);
    g.fillStyle(0x0d1530, 1);
    g.fillRect(0, 260, W, H - 260);

    // stars
    for (const s of this.stars) {
      g.fillStyle(0xffffff, 0.35 + 0.35 * Math.sin(this.t * 2 + s.s));
      g.fillRect(s.x, s.y, 2, 2);
    }
    // dusky red moon
    g.fillStyle(0x2a0a12, 1);
    g.fillCircle(780, 160, 86);
    g.fillStyle(0x3a0d14, 1);
    g.fillCircle(780, 160, 70);

    this.drawSkyline(g, this.farBuildings, 0.12, 0x10162b);

    // a KICC-style tower on the horizon (Nairobi!)
    const kx = ((((700 - this.bgOffset * 0.08) % 1800) + 1800) % 1800) - 200;
    g.fillStyle(0x0e1428, 1);
    g.fillRect(kx, H - 360, 34, 340);
    g.fillRect(kx - 10, H - 372, 54, 14);
    g.fillTriangle(kx - 4, H - 372, kx + 38, H - 372, kx + 17, H - 420);
    g.fillStyle(RED, 0.5 + 0.5 * Math.sin(this.t * 3));
    g.fillCircle(kx + 17, H - 424, 3);

    this.drawSkyline(g, this.nearBuildings, 0.3, 0x171a2b);
  }

  private drawSkyline(g: Phaser.GameObjects.Graphics, list: Building[], parallax: number, color: number) {
    const total = 1600;
    const off = this.bgOffset * parallax;
    for (const b of list) {
      const x = ((((b.x - off) % total) + total) % total) - 200;
      g.fillStyle(color, 1);
      g.fillRect(x, H - b.h - 20, b.w, b.h + 20);
      g.fillStyle(YELLOW, 0.25); // a couple of lit windows
      g.fillRect(x + 12, H - b.h - 2, 8, 10);
      g.fillRect(x + b.w - 24, H - b.h + 30, 8, 10);
    }
  }

  private drawRoofs() {
    const g = this.roofGfx;
    g.clear();
    for (const r of this.roofs) {
      const visible = !(r.x > W + 50 || r.x + r.w < -50);
      if (r.tag) {
        r.tag.setVisible(visible);
        if (visible) r.tag.setPosition(r.x + r.tagOx, r.top + 70);
      }
      if (!visible) continue;

      // building body
      g.fillStyle(0x1b1b22, 1);
      g.fillRect(r.x, r.top, r.w, H - r.top + 20);

      // windows (pattern is tied to the roof so it doesn't flicker as it scrolls)
      let i = 0;
      for (let wx = r.x + 26; wx < r.x + r.w - 40; wx += 48, i++) {
        if (wx > W || wx + 22 < 0) continue;
        let j = 0;
        for (let wy = r.top + 34; wy < H; wy += 44, j++) {
          const lit = (i * 7 + j * 13 + r.seed) % 5 === 0;
          g.fillStyle(lit ? BLUE : 0x101015, lit ? 0.85 : 1);
          g.fillRect(wx, wy, 22, 26);
        }
      }

      // roof edge: black underside + yellow lip
      g.fillStyle(0x000000, 1);
      g.fillRect(r.x, r.top, r.w, 14);
      g.fillStyle(YELLOW, 1);
      g.fillRect(r.x, r.top, r.w, 6);

      // scenery on the roof
      for (const d of r.decor) this.drawDecor(g, r, d);

      // ramp
      if (r.ramp) {
        const x0 = r.x + r.ramp.ox;
        const x1 = x0 + r.ramp.w;
        const y0 = r.top;
        const y1 = r.top - r.ramp.h;
        g.fillStyle(0x2a2a33, 1);
        g.fillTriangle(x0, y0, x1, y0, x1, y1);
        g.fillStyle(RED, 1);
        g.fillTriangle(x0 + 40, y0, x0 + 62, y0, x0 + 62, y0 - r.ramp.h * 0.48);
        g.fillTriangle(x0 + 80, y0, x0 + 102, y0, x0 + 102, y0 - r.ramp.h * 0.78);
        g.lineStyle(5, YELLOW, 1);
        g.lineBetween(x0, y0, x1, y1);
        g.fillStyle(0x000000, 1);
        g.fillRect(x1 - 4, y1, 6, r.ramp.h);
      }
    }
  }

  private drawDecor(g: Phaser.GameObjects.Graphics, r: Roof, d: Decor) {
    const cx = r.x + d.ox;
    const top = r.top;
    if (cx > W + 120 || cx < -220) return;

    if (d.kind === "tank") {
      // black plastic water tank on a stand
      g.fillStyle(0x333340, 1);
      g.fillRect(cx - 24, top - 20, 6, 20);
      g.fillRect(cx + 18, top - 20, 6, 20);
      g.fillStyle(0x0a0a0f, 1);
      g.fillRect(cx - 30, top - 74, 60, 56);
      g.fillStyle(BLUE, 1);
      g.fillRect(cx - 30, top - 52, 60, 6);
      g.fillStyle(0x1d1d28, 1);
      g.fillEllipse(cx, top - 74, 60, 14);
      g.fillStyle(0x3a3a4a, 1);
      g.fillRect(cx + 30, top - 40, 10, 4); // pipe
    } else if (d.kind === "dish") {
      g.fillStyle(0x555560, 1);
      g.fillRect(cx - 3, top - 38, 6, 38);
      g.fillStyle(0xc4c8d4, 1);
      g.fillEllipse(cx, top - 46, 48, 30);
      g.fillStyle(0x6b7280, 1);
      g.fillEllipse(cx + 4, top - 46, 28, 18);
      g.lineStyle(3, 0x8a8f99, 1);
      g.lineBetween(cx, top - 46, cx + 24, top - 66);
      g.fillStyle(RED, 1);
      g.fillCircle(cx + 24, top - 67, 3);
    } else {
      // washing line with clothes swaying in the wind
      const x2 = cx + 150;
      g.fillStyle(0x444450, 1);
      g.fillRect(cx - 2, top - 84, 5, 84);
      g.fillRect(x2 - 2, top - 84, 5, 84);
      g.lineStyle(2, 0xcccccc, 0.8);
      let px = cx;
      let py = top - 82;
      for (let k = 1; k <= 10; k++) {
        const f = k / 10;
        const nx = cx + 150 * f;
        const ny = top - 82 + Math.sin(Math.PI * f) * 14;
        g.lineBetween(px, py, nx, ny);
        px = nx;
        py = ny;
      }
      const cols = [YELLOW, RED, BLUE, 0xffffff];
      for (let k = 0; k < 4; k++) {
        const f = 0.15 + k * 0.23;
        const x = cx + 150 * f;
        const y = top - 82 + Math.sin(Math.PI * f) * 14;
        const sway = Math.sin(this.t * 3 + k) * 4;
        g.fillStyle(cols[k], 1);
        g.fillTriangle(x - 10, y, x + 10, y, x + sway, y + 30);
        g.fillRect(x - 10, y, 20, 16);
      }
    }
  }
}