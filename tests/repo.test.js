import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./herdr-stub.js", import.meta.url);
const { world, ons } = await import("./herdr-stub.js");
const { gitIn, execHere } = await import("../shared/repo.js");

test("gitIn keeps the machine it was made on when the active space changes mid-load", async () => {
  world.spaces = [{ active: true, machine: "wsl" }];
  const git = gitIn("/home/me/repo");
  world.spaces = [{ active: true }];
  ons.length = 0;
  await git(["status"]);
  await execHere("git", ["fetch"], { cwd: "/home/me/repo" }, git.on);
  assert.deepEqual(ons, ["wsl", "wsl"]);
});

test("a runner made on this computer stays here after switching to a WSL space", async () => {
  world.spaces = [{ active: true }];
  const git = gitIn("C:/GitHub/x");
  world.spaces = [{ active: true, machine: "wsl" }];
  ons.length = 0;
  await git(["status"]);
  assert.deepEqual(ons, [null]);
});
