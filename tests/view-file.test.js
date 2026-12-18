import { test } from "node:test";
import assert from "node:assert/strict";
import { viewFile } from "../mods/my-files/view-file.js";

test("viewFile: local files as is, WSL files through W: and /mnt drives, the rest keep the inline preview", () => {
  assert.equal(viewFile(null, "C:/GitHub/x", "a.md"), "C:/GitHub/x/a.md");
  assert.equal(viewFile("wsl", "/home/kglobe/GitHub/my-skills", ".wayne-mode/progress.md"), "W:/GitHub/my-skills/.wayne-mode/progress.md");
  assert.equal(viewFile("wsl", "/home/kglobe/", "a.md"), "W:/a.md");
  assert.equal(viewFile("wsl", "/mnt/c/Users/kglob", "a.json"), "C:/Users/kglob/a.json");
  assert.equal(viewFile("wsl", "/tmp", "a.md"), null);
  assert.equal(viewFile("other", "/home/u", "a.md"), null);
});
