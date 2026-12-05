/**
 * BLUC RUN - online leaderboard (talks to Supabase over plain fetch, no SDK).
 *
 * Setup: see supabase.sql, then add these two lines to a file called .env.local
 * in your project root (restart `npm run dev` afterwards):
 *
 *   NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
 *
 * The anon key is meant to be public. Row-level security (in supabase.sql)
 * only lets visitors ADD scores and READ the leaderboard view.
 */

export type Entry = { player_id: string; name: string; score: number };

export const MIN_NAME = 2;
export const MAX_NAME = 12;

// Next.js only exposes variables starting with NEXT_PUBLIC_, and they must be written out
// in full like this (not looked up dynamically) so they get baked into the browser build.
const API = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
// Accepts either name for the key (Supabase now calls it "publishable").
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
console.log("[leaderboard] url set:", Boolean(API), "| key set:", Boolean(KEY));

export const leaderboardConfigured = Boolean(API && KEY);

const NAME_KEY = "blucrun-name";
const ID_KEY = "blucrun-player-id";
let memoryId = ""; // used only if localStorage is blocked

// ---------- player identity (stored in this browser) ----------
function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function getPlayerId(): string {
  try {
    let id = window.localStorage.getItem(ID_KEY);
    if (!id) {
      id = makeId();
      window.localStorage.setItem(ID_KEY, id);
    }
    return id;
  } catch {
    if (!memoryId) memoryId = makeId();
    return memoryId;
  }
}

export function cleanName(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9 _.\-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, MAX_NAME);
}

export function getName(): string {
  try {
    return cleanName(window.localStorage.getItem(NAME_KEY) || "");
  } catch {
    return "";
  }
}

export function setName(name: string) {
  try {
    window.localStorage.setItem(NAME_KEY, name);
  } catch {
    /* ignore */
  }
}

// ---------- network ----------
function headers(extra: Record<string, string> = {}): Record<string, string> {
  // Old-style anon keys are JWTs (start with "eyJ") and go in both headers;
  // newer "sb_publishable_..." keys only go in apikey.
  const auth: Record<string, string> = KEY.startsWith("eyJ") ? { Authorization: `Bearer ${KEY}` } : {};
  return { apikey: KEY, ...auth, "Content-Type": "application/json", ...extra };
}

async function timedFetch(url: string, init: RequestInit, ms = 6000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

/** Top scores, best first. Returns null if the request fails. */
export async function fetchTop(limit = 10): Promise<Entry[] | null> {
  if (!leaderboardConfigured) return null;
  try {
    const res = await timedFetch(
      `${API}/rest/v1/leaderboard?select=player_id,name,score&order=score.desc&limit=${limit}`,
      { headers: headers() }
    );
    if (!res.ok) return null;
    return (await res.json()) as Entry[];
  } catch {
    return null;
  }
}

/** Sends one finished run. Returns true if it was saved. */
export async function submitScore(name: string, score: number): Promise<boolean> {
  if (!leaderboardConfigured || score <= 0 || !name) return false;
  try {
    const res = await timedFetch(`${API}/rest/v1/scores`, {
      method: "POST",
      headers: headers({ Prefer: "return=minimal" }),
      body: JSON.stringify({ player_id: getPlayerId(), name, score: Math.floor(score) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}