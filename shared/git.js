// Pure helpers shared by git-graph and git-status (no herdr imports, so node tests can load them).

// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie), as in the changes mod.
export const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const US = "\x1f";
export const LOG_FORMAT = `--format=${US}%h${US}%s${US}%D${US}%an${US}%ct${US}%H${US}%P`;
export const ICON = { ok: "✓", fail: "✗", run: "●", none: "–" };
// glab boxes its errors: a line holding only "ERROR" comes first, the message after it.
export const firstLine = (s) => ((s ?? "").split("\n").map((l) => l.trim()).find((l) => l && l !== "ERROR") ?? "").slice(0, 160);

export function parseLog(text) {
  return text.split("\n").filter((l) => l.trim()).map((line) => {
    const at = line.indexOf(US);
    if (at < 0) return { graph: line.trimEnd() };
    const [hash, subject, refs, author, when, full, parents] = line.slice(at + 1).split(US);
    return { graph: line.slice(0, at), hash, subject, refs: refs ? refs.split(", ") : [], author, when, full, parents: parents ? parents.split(" ") : [] };
  });
}

// Unpushed commits and branches merged into `base`, worked out from parseLog rows of `git log --all --date-order`
// instead of two more git processes. Exact for the rows shown: date order lists a commit after all its children,
// so any path from a tip in the rows to a commit in the rows stays inside them.
export function logMarks(rows, remotes, base) {
  const name = (ref) => ref.replace(/^HEAD -> /, "");
  const remote = (ref) => remotes.some((rm) => name(ref).startsWith(`${rm}/`));
  const local = (ref) => !ref.startsWith("tag: ") && ref !== "HEAD" && !remote(ref);
  const byHash = new Map(rows.filter((r) => r.full).map((r) => [r.full, r]));
  const reach = (pick) => {
    const seen = new Set(), stack = rows.filter((r) => r.full && r.refs.some(pick)).map((r) => r.full);
    while (stack.length) {
      const h = stack.pop();
      if (seen.has(h) || !byHash.has(h)) continue;
      seen.add(h);
      stack.push(...byHash.get(h).parents);
    }
    return seen;
  };
  const pushed = reach(remote), inBase = base ? reach((ref) => name(ref) === base) : new Set();
  // Without a remote every commit would read as unpushed: mark nothing then.
  const unpushed = remotes.length ? [...reach(local)].filter((h) => !pushed.has(h)) : [];
  const short = base?.replace(/^origin\//, "");
  const merged = rows.filter((r) => inBase.has(r.full)).flatMap((r) => r.refs.filter(local).map(name)).filter((b) => b !== short);
  return { unpushed: new Set(unpushed), merged };
}

// Unix seconds (%ct) as 剛剛 / Nm / Nh / Nd, as the Agents list writes it.
export function ago(seconds, now) {
  const d = now - seconds;
  if (d < 60) return "剛剛";
  if (d < 3600) return `${Math.floor(d / 60)}m`;
  if (d < 86400) return `${Math.floor(d / 3600)}h`;
  return `${Math.floor(d / 86400)}d`;
}

// "feat(scope): text" → ["feat(scope): ", "text"], so the repeated prefix can be drawn faint.
export function splitSubject(s) {
  const m = /^\w+(\([^)]*\))?!?: /.exec(s);
  return m ? [m[0], s.slice(m[0].length)] : ["", s];
}

// "host/group/project" for glab -R, from an https, scp-style or ssh:// remote URL.
export function remoteRepo(url) {
  const m = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)(?::\d+(?=\/))?[:/](.+?)(?:\.git)?\/?$/i.exec(url ?? "");
  return m ? `${m[1]}/${m[2]}` : null;
}

// gitlabHosts: self-hosted GitLab hosts, from `git config --get-all herdr.gitlab-host`.
export function remoteKind(url, gitlabHosts = []) {
  const host = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)/i.exec(url ?? "")?.[1]?.toLowerCase();
  if (host === "github.com") return "github";
  return host && (host === "gitlab.com" || gitlabHosts.some((h) => h.toLowerCase() === host)) ? "gitlab" : null;
}

const GL = { success: "ok", failed: "fail", running: "run", pending: "run", created: "run", preparing: "run", waiting_for_resource: "run", scheduled: "run" };
const CONTEXT = { success: "ok", failure: "fail", error: "fail", pending: "run", expected: "run" };
const FAILED = ["failure", "timed_out", "startup_failure", "action_required"];
const RANK = ["none", "ok", "run", "fail"];

// One CI state from a GitLab pipeline status, a gh run / check run, or a gh statusCheckRollup array.
export function ciState(x) {
  if (!x) return "none";
  if (typeof x === "string") return GL[x] ?? "none";
  if (Array.isArray(x)) return x.map(ciState).reduce((a, b) => (RANK.indexOf(b) > RANK.indexOf(a) ? b : a), "none");
  if (x?.state) return CONTEXT[x.state.toLowerCase()] ?? "none";
  const status = (x?.status ?? "").toLowerCase(), conclusion = (x?.conclusion ?? "").toLowerCase();
  if (status !== "completed") return "run";
  return conclusion === "success" ? "ok" : FAILED.includes(conclusion) ? "fail" : "none";
}

const words = (s) => (s ?? "").toLowerCase().replace(/_/g, " ");

// gh pr list + gh run list, or glab mr list + glab ci list, in one shape.
export function remoteData(kind, prs, runs) {
  if (kind === "github") return {
    prs: prs.map((p) => ({ id: `#${p.number}`, title: p.title, branch: p.headRefName, draft: Boolean(p.isDraft), ci: ciState(p.statusCheckRollup ?? []), review: words(p.reviewDecision), url: p.url })),
    pipelines: runs.map((r) => ({ ref: r.headBranch, ci: ciState(r), title: r.displayTitle ?? "", url: r.url })),
  };
  const pipelines = runs.map((p) => ({ ref: p.ref, ci: ciState(p.status), title: "", url: p.web_url }));
  return {
    prs: prs.map((m) => ({
      id: `!${m.iid}`, title: m.title, branch: m.source_branch, draft: Boolean(m.draft), review: words(m.detailed_merge_status), url: m.web_url,
      ci: (pipelines.find((p) => p.ref === `refs/merge-requests/${m.iid}/head`) ?? pipelines.find((p) => p.ref === m.source_branch))?.ci ?? "none",
    })),
    pipelines,
  };
}

// gh issue list or glab issue list, in one shape.
export const issueRows = (kind, issues) => issues.map((i) => kind === "github"
  ? { id: `#${i.number}`, title: i.title, labels: (i.labels ?? []).map((l) => l.name).join(", "), who: (i.assignees ?? []).map((a) => a.login).join(", "), url: i.url }
  : { id: `#${i.iid}`, title: i.title, labels: (i.labels ?? []).join(", "), who: (i.assignees ?? []).map((a) => a.username).join(", "), url: i.web_url });

// The status-bar text: only what the spaces sidebar doesn't show. Null when there's nothing to say.
export function summary(remote, branch, deletable, fetchErr) {
  const pr = remote?.prs?.find((p) => p.branch === branch), pipe = remote?.pipelines?.find((p) => p.ref === branch);
  const parts = [
    pr && `${remote.kind === "github" ? "PR" : "MR"} ${pr.id} ${ICON[pr.ci]}`,
    pipe && `CI ${ICON[pipe.ci]}`,
    deletable > 0 && `${deletable} 分支可刪`,
    fetchErr && `${ICON.fail} ${fetchErr}，按 Git 面板的重新整理重試`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

// Text draws a tab as nothing: pad each to the next 4-column stop. Copied from the changes mod.
export const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

// numstat's path of a renamed file, "a => b" or "dir/{a => b}/f", as the path now and before.
export function renamePaths(p) {
  const brace = /^(.*)\{(.*) => (.*)\}(.*)$/.exec(p);
  const tidy = (s) => s.replace(/\/{2,}/g, "/").replace(/^\//, "");
  if (brace) return { path: tidy(brace[1] + brace[3] + brace[4]), old: tidy(brace[1] + brace[2] + brace[4]) };
  const plain = p.split(" => ");
  return plain.length === 2 ? { path: plain[1], old: plain[0] } : { path: p, old: null };
}

const RS = "\x1e";
export const SHOW_FORMAT = `--format=%h${US}%an${US}%ad${US}%B${RS}`;

// `git show SHOW_FORMAT --date=... --numstat` → detail rows: title, meta, message body, then per-file +/- counts.
// The patch itself is the git-diff pane's, one file at a time.
export function parseShow(text) {
  const at = text.indexOf(RS);
  const [hash, author, date, ...msg] = text.slice(0, at).split(US);
  const [subject, ...body] = msg.join(US).trim().split("\n");
  const stat = text.slice(at + 1).split("\n").filter(Boolean).map((l) => {
    const [add, del, ...path] = l.split("\t");
    const text = path.join("\t");
    return { kind: "stat", add, del, text, ...renamePaths(text) };
  });
  // Binary files count "-": they add nothing to the totals or the bar scale.
  const sum = (key) => stat.reduce((n, s) => n + (+s[key] || 0), 0);
  const max = Math.max(1, ...stat.map((s) => (+s.add || 0) + (+s.del || 0)));
  for (const s of stat) s.max = max;
  if (stat.length) stat.unshift({ kind: "files", add: String(sum("add")), del: String(sum("del")), text: `${stat.length} 個檔案` });
  const message = body.join("\n").trim();
  const prose = message ? message.split("\n").map((l) => ({ kind: /^[\w-]+-by: /i.test(l) ? "trailer" : "body", text: untab(l) || " " })) : [];
  // Trailers (Co-Authored-By…) go after the file list: they say least about what changed.
  return [
    { kind: "title", text: subject || " " }, { kind: "meta", hash, text: `${author} · ${date}` },
    // Trailers (Co-Authored-By…) are left out: every commit has one and it says nothing about the change.
    ...prose.filter((r) => r.kind === "body").filter((r, i, a) => a.slice(i).some((x) => x.text.trim())), ...stat,
  ];
}

// Columns a string takes in a monospace font: CJK, fullwidth forms and emoji take two.
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
export const cells = (s) => { let n = 0; for (const ch of s) n += WIDE.test(ch) ? 2 : 1; return n; };

// A line's parts ({ text, mark }) as visual lines of at most `cols` columns, marks kept on their pieces.
export function wrapParts(parts, cols) {
  const rows = [[]];
  let used = 0;
  // A line may end after a space, or on either side of a wide char; elsewhere would split a word or operator.
  const can = (a, b) => a.ch === " " || a.w === 2 || b.w === 2;
  for (const { text, mark } of parts) {
    for (const ch of text) {
      const c = { ch, mark, w: WIDE.test(ch) ? 2 : 1 };
      const row = rows[rows.length - 1];
      if (used + c.w > cols && used > 0) {
        let cut = row.length;
        while (cut > 1 && !can(row[cut - 1], row[cut] ?? c)) cut--;
        const tail = row.slice(cut), width = tail.reduce((s, x) => s + x.w, 0);
        if (cut === 1 || width + c.w > cols) { rows.push([]); used = 0; } // no break point: cut mid-word
        else { row.length = cut; rows.push(tail); used = width; }
      }
      rows[rows.length - 1].push(c);
      used += c.w;
    }
  }
  return rows.map((row) => {
    const line = [];
    for (const { ch, mark } of row) {
      const last = line[line.length - 1];
      if (last && last.mark === mark) last.text += ch; else line.push({ text: ch, mark });
    }
    return line.length ? line : [{ text: "", mark: false }];
  });
}

// wrapParts(...).length without wrapping when the line fits (most do). Marks never move a break,
// so a line's count is the same marked or not.
export const lineCount = (text, cols) => (text.length * 2 <= cols || cells(text) <= cols ? 1 : wrapParts([{ text, mark: false }], cols).length);

// One file's `git show -p` → { hunks: [{ old, next, note, lines: [{ kind: " "|"-"|"+", text }] }], binary }.
// Lines before the first @@ (diff --git, index, ---/+++, mode, rename) only repeat what the header shows.
export function parsePatch(text) {
  const hunks = [];
  for (const line of text.split("\n")) {
    const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
    if (at) { hunks.push({ old: +at[1], next: +at[2], note: at[3], lines: [] }); continue; }
    const h = hunks[hunks.length - 1];
    if (h && line && "-+ ".includes(line[0])) h.lines.push({ kind: line[0], text: line.slice(1) });
  }
  return { hunks, binary: !hunks.length && /^Binary files /m.test(text) };
}

// Rows to draw, unified ({ kind, old?, next?, text, pair? }) or split ({ left, right }, each { kind, n, text, pair? } or null),
// with a { kind: "hunk" } row per hunk. `pair`: the line a removed line was replaced by (and back), for wordMarks.
export function diffRows(hunks, mode) {
  const rows = [];
  for (const h of hunks) {
    // The line numbers already say where a hunk starts; keep only the enclosing function git names.
    rows.push({ kind: "hunk", text: h.note.trim() });
    let old = h.old, next = h.next, i = 0;
    while (i < h.lines.length) {
      if (h.lines[i].kind === " ") {
        const text = h.lines[i++].text;
        rows.push(mode === "split" ? { left: { kind: " ", n: old++, text }, right: { kind: " ", n: next++, text } } : { kind: " ", old: old++, next: next++, text });
        continue;
      }
      const del = [], add = [];
      while (h.lines[i]?.kind === "-") del.push({ n: old++, text: h.lines[i++].text });
      while (h.lines[i]?.kind === "+") add.push({ n: next++, text: h.lines[i++].text });
      if (mode === "split") {
        for (let k = 0; k < Math.max(del.length, add.length); k++) {
          const a = del[k], b = add[k];
          rows.push({ left: a ? { kind: "-", n: a.n, text: a.text, pair: b?.text ?? null } : null, right: b ? { kind: "+", n: b.n, text: b.text, pair: a?.text ?? null } : null });
        }
      } else {
        del.forEach((l, k) => rows.push({ kind: "-", old: l.n, text: l.text, pair: add[k]?.text ?? null }));
        add.forEach((l, k) => rows.push({ kind: "+", next: l.n, text: l.text, pair: del[k]?.text ?? null }));
      }
    }
  }
  return rows;
}

// Words, runs of space, and any other single character.
const tokens = (text) => text.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];

// The [start, end) ranges of `text` that `other` lacks (longest common token run), or null when there is
// nothing to compare or the lines share under 30% of their non-space text (then the whole line changed).
export function wordMarks(text, other) {
  if (other == null || text === other) return null;
  const a = tokens(text), b = tokens(other);
  // The table is a.length × b.length: long lines are left unmarked.
  if (!a.length || !b.length || a.length > 300 || b.length > 300) return null;
  const w = b.length + 1, lcs = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
  const out = [];
  let i = 0, j = 0, at = 0, kept = 0, total = 0;
  while (i < a.length) {
    const len = a[i].length, solid = Boolean(a[i].trim());
    if (j < b.length && a[i] === b[j]) { if (solid) { kept += len; total += len; } i++; j++; at += len; continue; }
    if (j < b.length && lcs[i * w + j + 1] >= lcs[(i + 1) * w + j]) { j++; continue; }
    const last = out[out.length - 1];
    if (last && last[1] === at) last[1] = at + len; else out.push([at, at + len]);
    if (solid) total += len;
    i++; at += len;
  }
  return total && kept / total >= 0.3 ? out : null;
}

// A line cut at its marks into [{ text, mark }].
export function lineParts(text, marks) {
  if (!marks?.length) return [{ text, mark: false }];
  const parts = [];
  let at = 0;
  for (const [s, e] of marks) {
    if (s > at) parts.push({ text: text.slice(at, s), mark: false });
    parts.push({ text: text.slice(s, e), mark: true });
    at = e;
  }
  if (at < text.length) parts.push({ text: text.slice(at), mark: false });
  return parts;
}

export function parseWorktrees(text) {
  return text.split("\n\n").map((block) => ({ path: /^worktree (.+)$/m.exec(block)?.[1], branch: /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] ?? "(detached)" }))
    .filter((w) => w.path);
}

const norm = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
export const samePath = (a, b) => Boolean(a && b) && norm(a) === norm(b);

// origin/HEAD, else main, else master: what "merged" is measured against. Null if none exists.
// One for-each-ref, not a git per candidate: each git process costs ~150 ms to start on Windows.
export async function defaultBase(git) {
  const r = await git(["for-each-ref", "--format=%(refname) %(symref:short)", "refs/remotes/origin/HEAD", "refs/heads/main", "refs/heads/master"]);
  if (r.code !== 0) return null;
  const refs = new Map(r.stdout.split("\n").filter(Boolean).map((l) => l.split(" ")));
  return refs.get("refs/remotes/origin/HEAD") || (refs.has("refs/heads/main") ? "main" : refs.has("refs/heads/master") ? "master" : null);
}

// Local branches merged into base, minus base itself and the checked-out one.
export async function mergedBranches(git, base, current) {
  const r = await git(["branch", "--merged", base, "--format=%(refname:short)"]);
  const short = base.replace(/^origin\//, "");
  return r.code === 0 ? r.stdout.split("\n").map((s) => s.trim()).filter((b) => b && b !== short && b !== current) : [];
}

// Background fetch: auth is checked first because a denied SSH key also says "Could not read from remote repository".
const FETCH_ERRORS = [
  [/authentication failed|access denied|permission denied|could not read (username|password)|terminal prompts disabled|host key verification failed|\b40[13]\b/i, "授權失敗"],
  [/could not resolve host|timed out|connection (refused|reset)|failed to connect|network is unreachable/i, "連不到遠端"],
];
export const fetchError = (stderr) => `${FETCH_ERRORS.find(([re]) => re.test(stderr))?.[1] ?? "fetch 失敗"}：${firstLine(stderr)}`;

// Per-repo auto-fetch state { at, fails, error }: due every FETCH_EVERY, stopped after 3 straight failures
// (until the state is cleared); `error` is null on success.
export const FETCH_EVERY = 5 * 60000;
export const fetchStopped = (s) => s?.fails >= 3;
export const fetchDue = (s, now) => !s || (!fetchStopped(s) && now - s.at >= FETCH_EVERY);
export const fetchResult = (s, error, now) => ({ at: now, fails: error ? (s?.fails ?? 0) + 1 : 0, error });

// The graph's starting refs for git log. Hiding remotes also drops their labels from local commits.
// shortcut: */<branch> also matches a remote branch like origin/x/main; fine unless someone names branches that way.
export function logRefs(all, remotes, branch) {
  if (all) return remotes ? ["--all"] : ["--branches", "--tags", "HEAD", "--decorate-refs-exclude=refs/remotes"];
  if (!remotes) return ["HEAD", "--decorate-refs-exclude=refs/remotes"];
  return branch ? ["HEAD", `--remotes=*/${branch}`] : ["HEAD"];
}
