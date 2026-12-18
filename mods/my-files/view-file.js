// The file as file-view (a local mod) reads it, or null to keep the inline preview: WSL files go through
// /mnt drives and W: (the WSL home, subst at login), like file-view's fromWsl. Other remote machines get null.
export function viewFile(on, root, path) {
  const f = `${root.endsWith("/") ? root : root + "/"}${path}`;
  if (!on) return f;
  if (on !== "wsl") return null;
  const w = f.replace(/^\/mnt\/([a-z])(?=\/)/i, (_, d) => d.toUpperCase() + ":").replace(/^\/home\/[^/]+(?=\/)/, "W:");
  return /^[A-Z]:\//.test(w) ? w : null;
}
