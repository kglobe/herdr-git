// Stand-in for the "herdr" module a mod gets, so node can load shared/repo.js. repo.test.js registers this as the resolve hook.
export const resolve = (spec, ctx, next) => spec === "herdr" ? { url: import.meta.url, shortCircuit: true } : next(spec, ctx);

// world.spaces: what spaces() returns. ons: the machine (options.on) each exec went to, null for this computer.
export const world = { spaces: [] }, ons = [];
export const spaces = () => world.spaces, panes = () => [], focused = () => null;
export const exec = async (cmd, args, options) => { ons.push(options?.on ?? null); return { code: 0, stdout: "", stderr: "" }; };
