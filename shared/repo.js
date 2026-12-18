import { spaces, panes, focused, exec } from "herdr";
import { READ } from "./git.js";

// The active space's herdr-core machine (WSL), or null for this computer: the folder shown is there, so programs run there.
export const machine = () => spaces().find((s) => s.active)?.machine ?? null;
export const execHere = (cmd, args, options) => { const on = machine(); return exec(cmd, args, on ? { ...options, on } : options); };

// A read-only git runner for one folder: every call gets READ.
export const gitIn = (cwd) => (args) => execHere("git", [...READ, ...args], { cwd });

// The folder to show: the focused terminal's, or `prev` while a mod pane (git-graph itself) has focus
// and `prev` is still a terminal's in the focused tab, else the first terminal in that tab. A mod pane's cwd is null, so the changes mod's location()
// would jump to the space folder when you click into the graph.
// On another machine (machine()) the cwd is that machine's path.
export function repoCwd(prev) {
  const f = focused();
  if (!f) return null;
  if (f.pane === null) return f.terminal?.includes("/") ? null : f.cwd ?? null;
  const pane = panes().find((p) => p.pane === f.pane);
  if (pane && !pane.mod) return pane.cwd ?? f.cwd ?? null;
  const terminals = panes().filter((p) => p.tab === f.tab && !p.mod);
  return terminals.find((p) => p.cwd === prev)?.cwd ?? terminals[0]?.cwd ?? null;
}

export const remoteKey = (root) => `git-remote:${root}`;
