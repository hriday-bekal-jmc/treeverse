// Who's playing (remembered on this device so you don't retype your name) and the shared game state
// loaded from the server: your Santa finds and every ornament on the tree.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import * as api from "@/lib/game";

type Game = {
  player: api.Player | null;
  /** Santas this player has found (1–10), from the server */
  found: number[];
  /** every hung ornament by branch key, from the server */
  ornaments: Record<string, api.Ornament>;
  /** last Santa found here (for the toast), with performance.now() */
  justFound: { santa: number; at: number } | null;
  /** admin passcode for this tab only (never saved); the server checks it on every admin call */
  adminCode: string | null;
};

export const useGame = create<Game>()(
  persist(() => ({ player: null, found: [], ornaments: {}, justFound: null, adminCode: null }) as Game, {
    name: "tv:player",
    // only the pointer to your account lives on the device; finds and ornaments always come from the server
    partialize: (s) => ({ player: s.player }),
  }),
);

export async function enterAs(name: string) {
  const p = await api.enter(name);
  useGame.setState({ player: { id: p.id, name: p.name }, found: [] });
  await refresh();
  return p;
}

export function leave() {
  useGame.setState({ player: null, found: [] });
}

/** Pull finds + ornaments. Quietly keeps the last good state if the network blips. */
export async function refresh() {
  const { player } = useGame.getState();
  try {
    const [found, list, exists] = await Promise.all([
      player ? api.myFinds(player.id) : Promise.resolve([]),
      api.allOrnaments(),
      player ? api.playerExists(player.id) : Promise.resolve(true),
    ]);
    // an admin removed this player: forget them here so the name box comes back
    if (!exists && useGame.getState().player?.id === player?.id) leave();
    useGame.setState({ found: exists ? found : [], ornaments: Object.fromEntries(list.map((o) => [o.anchor_key, o])) });
  } catch (e) {
    if (e instanceof api.GameError && e.code === "offline") return;
    console.warn("refresh failed", e);
  }
}

export async function foundSanta(santa: number) {
  const { player, found } = useGame.getState();
  if (!player || found.includes(santa)) return;
  // show it straight away; the server is the record
  useGame.setState({ found: [...found, santa], justFound: { santa, at: performance.now() } });
  try {
    await api.findSanta(player.id, santa);
  } catch (e) {
    useGame.setState((s) => ({ found: s.found.filter((n) => n !== santa), justFound: null }));
    throw e;
  }
}

export async function hangOrnament(o: { anchor: string; kind: api.OrnamentKind; color: string; message: string }) {
  const { player } = useGame.getState();
  if (!player) throw new api.GameError("player_unknown");
  try {
    await api.placeOrnament(player.id, o);
  } finally {
    await refresh(); // on success shows it; on "anchor_taken" shows whose it is
  }
}

export const myOrnamentCount = (s: Game) =>
  s.player ? Object.values(s.ornaments).filter((o) => o.player_id === s.player!.id).length : 0;

export async function adminLogin(code: string) {
  await api.adminCheck(code);
  useGame.setState({ adminCode: code });
}

export const adminLogout = () => useGame.setState({ adminCode: null });

/** Run an admin action with the stored passcode, then reload the shared state. */
export async function asAdmin<T>(fn: (code: string) => Promise<T>) {
  const code = useGame.getState().adminCode;
  if (!code) throw new api.GameError("admin_denied");
  try {
    return await fn(code);
  } finally {
    await refresh();
  }
}
