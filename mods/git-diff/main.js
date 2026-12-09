import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { props, shared, theme, settings, checking, nextCommand } from "herdr";
// git.js / repo.js come from the repo's shared/ folder: install.ps1 copies them in.
import { parsePatch, diffRows, wordMarks, lineParts, wrapParts, lineCount, untab } from "./git.js";
import { gitIn } from "./repo.js";

// One file of one commit, beside git-graph. git-graph leaves the request in shared `git-diff.open`
// ({ tab, root, commit, files, path, at }); the pane of that tab takes it. Read-only.
const OPEN = "git-diff.open";
// ROW: one visual line. CW: a column of the 11.5 px mono font. GUTTER: a line number's width.
const ROW = 20, CW = 7, GUTTER = 36, MOST = 6000;
// A request older than this is not taken by a pane that opens later (one restored at startup).
const FRESH = 10000;
// Text drops a piece's leading and trailing spaces: no-break spaces keep a line's indent and word gaps.
const hard = (s) => s.replace(/ /g, " ") || " ";

export default class GitDiff extends View {
  init(_props, cx) {
    this.tab = props()?.tab ?? null; this.req = null; this.path = null; this.hunks = []; this.rows = []; this.seen = 0; this.paneWidth = 600;
    this.mode = localStorage.getItem("mode") === "split" ? "split" : "unified";
    this.handle = cx.focus_handle();
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) { if ((await nextCommand()) === "focus") this.handle.focus(); cx.notify(); }
    });
  }

  take(cx) {
    const o = shared(OPEN);
    if (!o || o.tab !== this.tab || o.at === this.seen || typeof o.root !== "string" || !Array.isArray(o.files)) return;
    this.seen = o.at;
    if (this.req === null && Date.now() - o.at > FRESH) return;
    this.req = o; this.patches = new Map();
    this.load(o.path, cx);
    this.handle.focus();
  }

  load(path, cx) {
    const r = this.req, f = r?.files.find((x) => x.path === path);
    if (!f) return;
    this.path = path; this.hunks = []; this.rows = []; this.note = "載入中…";
    // Each file's git show, kept for this commit (promises, so a prefetch still running is shared).
    const show = (x) => {
      // Both names of a renamed file, so -M can pair them.
      if (!this.patches.has(x.path)) this.patches.set(x.path, gitIn(r.root)(["show", "--format=", "-M", "--no-color", "--no-ext-diff", "--no-textconv", "--diff-merges=first-parent",
        r.commit, "--", ...(x.old ? [x.old] : []), x.path]).catch(() => null));
      return this.patches.get(x.path);
    };
    cx.spawn(async (cx) => {
      const res = await show(f);
      // The next file read now, so J opens it without waiting on a git process.
      const next = r.files[r.files.indexOf(f) + 1];
      if (next) show(next);
      if (this.req !== r || this.path !== path) return;
      if (res?.code !== 0) this.note = "無法讀取這個檔案的 diff";
      else {
        const d = parsePatch(res.stdout);
        this.hunks = d.hunks;
        this.note = d.binary ? "二進位檔，不顯示內容" : d.hunks.length ? null : "內容沒有變（只改了權限或檔名）";
      }
      this.build();
      cx.notify();
    });
  }

  build() {
    const rows = diffRows(this.hunks, this.mode);
    this.cut = rows.length > MOST;
    this.rows = rows.slice(0, MOST);
    this.layout();
  }

  // Long lines wrap: each row's height at the columns the pane has now. Again when it is resized.
  // Only heights are worked out for every row; marks and wrapped pieces wait for the row to be drawn
  // (see linesAt): word diffs of thousands of rows took seconds in QuickJS.
  layout() {
    const text = this.wide && (this.req?.files.length ?? 0) > 1 ? this.paneWidth - 220 : this.paneWidth;
    this.cols = Math.max(20, Math.floor((this.mode === "split" ? text / 2 - GUTTER - 6 : text - 2 * GUTTER - 22) / CW));
    this.lines = [];
    const n = (cell) => (cell ? lineCount(untab(cell.text), this.cols) : 0);
    this.heights = this.rows.map((r) => ROW * (r.kind === "hunk" ? 1 : this.mode === "split" ? Math.max(1, n(r.left), n(r.right)) : n(r)));
  }

  linesAt(i) {
    const wrap = (cell) => (cell ? wrapParts(lineParts(untab(cell.text), cell.kind === " " ? null : wordMarks(untab(cell.text), cell.pair == null ? null : untab(cell.pair))), this.cols) : []);
    const r = this.rows[i];
    return (this.lines[i] ??= this.mode === "split" ? [wrap(r.left), wrap(r.right)] : wrap(r));
  }

  step(by, cx) {
    const files = this.req?.files ?? [], i = files.findIndex((f) => f.path === this.path) + by;
    if (i >= 0 && i < files.length) this.load(files[i].path, cx);
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    localStorage.setItem("mode", mode);
    this.build();
  }

  // A cell's visual lines, its changed words marked (against the line it replaced, or was replaced by).
  text(lines, kind, t) {
    const strong = kind === "+" ? t.ansi2 + "66" : t.ansi1 + "66";
    return v_flex().flex_1().min_w(0).children(lines.map((parts) => h_flex().h(ROW).flex_none().items_center()
      .children(parts.map((p) => div().flex_none().when(p.mark, (e) => e.bg(strong).rounded(2)).child(hard(p.text))))));
  }

  num(n, t) { return div().w(GUTTER).h(ROW).flex_none().flex().items_center().justify_end().pr(6).text_color(t.muted).child(n === undefined ? "" : String(n)); }

  tint(kind, t) { return kind === "+" ? t.ansi2 + "24" : kind === "-" ? t.ansi1 + "24" : null; }

  row(i, t, mono) {
    const r = this.rows[i], base = () => h_flex().w_full().h(this.heights[i]).flex_none().items_start().font_family(mono).text_size(11.5);
    if (r.kind === "hunk") return base().items_center().px(8).bg(t.ansi4 + "14").text_color(t.muted).child(div().truncate().child(hard(untab(r.text))));
    if (this.mode === "split") {
      const side = (cell, lines, at) => {
        const bg = cell && this.tint(cell.kind, t);
        return h_flex().flex_1().min_w(0).h_full().items_start().when(Boolean(bg), (e) => e.bg(bg))
          .when(at === "r", (e) => e.border_l(1).border_color(t.border))
          .when(Boolean(cell), (e) => e.child(this.num(cell.n, t)).child(this.text(lines, cell.kind, t)));
      };
      const [left, right] = this.linesAt(i);
      return base().child(side(r.left, left, "l")).child(side(r.right, right, "r"));
    }
    const bg = this.tint(r.kind, t);
    return base().when(Boolean(bg), (e) => e.bg(bg))
      .child(this.num(r.old, t)).child(this.num(r.next, t))
      .child(div().w(14).h(ROW).flex_none().flex().items_center().text_color(r.kind === "+" ? t.ansi2 : r.kind === "-" ? t.ansi1 : t.muted).child(r.kind === " " ? "" : r.kind))
      .child(this.text(this.linesAt(i), r.kind, t));
  }

  render(cx) {
    this.take(cx);
    const t = theme(), mono = settings().font_family ?? "JetBrains Mono";
    const files = this.req?.files ?? [], at = files.findIndex((f) => f.path === this.path), file = files[at];
    const button = (id, label, on, action) => div().id(id).px(8).h(24).flex().items_center().rounded(6).cursor_pointer()
      .bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted).hover((s) => s.bg(t.hover)).on_click(action).child(label);
    // A side with no lines stays blank, not "+0".
    const count = (add, del) => h_flex().flex_none().gap(4).font_family(mono).text_size(11)
      .child(div().text_color(t.ansi2).child(add === "-" ? "bin" : add === "0" ? "" : `+${add}`)).child(div().text_color(t.ansi1).child(del === "-" || del === "0" ? "" : `−${del}`));
    return v_flex().id("git-diff").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(12.5)
      .track_focus(this.handle)
      .on_mouse_down("left", () => this.handle.focus())
      .on_size_change((size, cx) => {
        if (Math.abs(size.width - this.paneWidth) < 1) return;
        this.paneWidth = size.width; this.wide = size.width >= 640;
        this.layout();
        cx.notify();
      })
      .on_key_down((e, cx) => {
        const m = e.modifiers ?? {};
        if (m.control || m.alt || m.platform) return;
        if (["j", "down"].includes(e.key)) this.step(1, cx);
        else if (["k", "up"].includes(e.key)) this.step(-1, cx);
        else if (e.key === "s") this.setMode(this.mode === "split" ? "unified" : "split");
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().h(38).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border)
        // File name first, folder after it in muted: a narrow pane truncates the folder, never the name.
        .child(h_flex().flex_1().min_w(0).gap(8).items_baseline().font_family(mono).text_size(11.5)
          .when(!file, (e) => e.child(div().text_color(t.muted).child("在 Git 面板點 commit 的檔案")))
          .when(Boolean(file), (e) => e.child(div().flex_none().child(file.path.split("/").pop()))
            .child(div().min_w(0).truncate().text_color(t.muted).child(file.old ? `← ${file.old}` : file.path.split("/").slice(0, -1).join("/")))))
        .when(Boolean(file), (e) => e.child(count(file.add, file.del))
          .when(files.length > 1, (e) => e.child(h_flex().flex_none().items_center().text_size(11).text_color(t.muted)
            .child(button("file-prev", "‹", false, (_e, cx) => { this.step(-1, cx); cx.notify(); }).tooltip("上一個檔案（K）"))
            .child(`${at + 1}/${files.length}`)
            .child(button("file-next", "›", false, (_e, cx) => { this.step(1, cx); cx.notify(); }).tooltip("下一個檔案（J）")))))
        .child(button("mode-unified", "Unified", this.mode === "unified", (_e, cx) => { this.setMode("unified"); cx.notify(); }).tooltip("S 切換"))
        .child(button("mode-split", "Split", this.mode === "split", (_e, cx) => { this.setMode("split"); cx.notify(); }).tooltip("S 切換")))
      .child(h_flex().flex_1().min_h(0).items_stretch()
        // The commit's other files, when there is room: click one, or J / K.
        .when(this.wide && files.length > 1, (e) => e.child(v_flex().id("git-diff-files").w(220).flex_none().border_r(1).border_color(t.border).overflow_y_scrollbar().py(4)
          .children(files.map((f, i) => h_flex().id(`file-${i}`).h(24).flex_none().px(8).gap(6).items_center().cursor_pointer()
            .border_l(2).border_color(i === at ? t.accent : "#00000000").when(i === at, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { this.load(f.path, cx); cx.notify(); })
            .child(div().flex_1().min_w(0).truncate().font_family(mono).text_size(11.5).child(f.path.split("/").pop()))
            .child(count(f.add, f.del))))))
        .child(v_flex().flex_1().min_w(0).min_h(0)
          .when(Boolean(this.note), (e) => e.child(div().p(12).text_color(t.muted).child(this.note)))
          .when(this.cut, (e) => e.child(div().px(12).py(4).text_size(11).text_color(t.working).child(`只顯示前 ${MOST} 行`)))
          .when(!this.note && this.rows.length > 0, (e) => e.child(div().flex_1().min_h(0).relative()
            .child(v_virtual_list("git-diff-rows", this.rows.length, this.heights, (i) => `${this.mode}-${this.cols}-${i}`,
              (range) => this.rows.slice(range.start, range.end).map((_r, k) => this.row(range.start + k, t, mono))).size_full())
            .child(Scrollbar.vertical("git-diff-rows").viewport_from_layout().absolute().inset_0())))));
  }
}
