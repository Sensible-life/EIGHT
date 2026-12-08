# Label %, Labels tab, Project analysis in Debug, screen-edge panel — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each limb label on `/display` shows its share (%) across the line from its name; a "Labels" tab under the
"Music layers" tab turns labels on and off; Project analysis moves into the debug view; the panel, the edge tabs,
the control bar and the title sit on the real screen edges.

**Architecture:** Plain ES modules served by the FastAPI server (`server/app/static/display/*`), one HTML page
(`server/app/display.html`) and one style sheet whose `:root` holds every design value. Labels are SVG in the 1280×720
frame; the frame (`.stage`) stays 16:9 and centred; edge elements are pushed out by the gap between frame and screen.

**Tech Stack:** vanilla JS (ES modules), SVG, CSS (container query units), Node test scripts bundled with esbuild.

**Spec:** `docs/superpowers/specs/2026-12-08-display-label-percent-panel-edge-design.md`

## Global Constraints

- Label %: integer (`34%`), the same value that paints the 8: `limbShares(data, eightNow())`. No value for a limb → empty text.
- Label % placement: across the line from the name. Arm (name above line) → % baseline `ey + 17`; leg (name below line) → `ey - 7`. Same `x` and `text-anchor` as the name.
- Label % look: `--label-pct-size: 13`, weight 500, `--label-pct-color: #ffffffa6`, tabular numbers; `--label-pct-offset: 17 -7`.
- Labels tab: under "‹ Music layers", same look, 10 frame px apart; on = bright text + dot in `--title-dot` with glow; off = dim. `aria-pressed`. Same state as `L` and the bar's "Labels · L" chip, remembered in `eight.labels`. Hidden with the other tab while the panel is open. Words: `Labels` / `라벨`.
- Project analysis: moved unchanged (same ids, same `analysis-summary.js`) into the debug view near "Open analysis inspector", open by default.
- F12 keeps opening the control bar. No fold animation. Nothing about the 16:9 picture changes.
- Edges: panel/tabs/bar keep 41 (right) · 50 (top) · 52 (bottom) frame px from the real screen edges; title 42 · 50 from the real top-left. At 16:9 everything is exactly where it is now.
- No commits unless the user asks (user rule); the plan's work stays in the working tree.

## Review Focus

- A timeline with only some limbs (e.g. arms only) → those limbs show %, the others are empty, never `NaN%` (Task 1 test).
- Labels turned on after data arrived while they were off → the latest % shows at once, not after the next packet (Task 1 test).
- Connection lost / nobody tracked (`clear()`) → all % empty, not the last numbers frozen (Task 1 test + wiring).
- Window not 16:9 (21:9, 4:3) or resized → panel, tabs, bar, title on the real edges; at 16:9 unchanged (Task 4 probe).
- Panel remembered folded at load, language switched → Labels tab visible, its word and pressed state right (Task 2 probe).

---

### Task 1: Label %

**Files:**
- Modify: `server/app/static/display/labels.js`
- Modify: `server/app/static/display/main.js` (`render()`, `clear()`, labels setup)
- Modify: `server/app/static/display/display.css` (`:root` label values, `.labels .pct`)
- Modify: `docs/DISPLAY_DESIGN.md` (라벨 section and its value table)
- Test: `app/scripts/test-display-timeline.cjs`

**Interfaces:**
- Produces: `createLabels({ getWords, isVisible })` returns `{ drawLabels(force?: boolean): void, showShares(shares: {arm_l?, arm_r?, leg_l?, leg_r?: number} | null): void }`. Each label group's children are `[line, dot, name, pct]` (`pct` is `<text class="pct">`).

- [ ] **Step 1: Write the failing test** — in `test-display-timeline.cjs`, make the stub style return `'17 -7'` for `--label-pct-offset`, then:

```js
const {drawLabels,showShares}=createLabels({isVisible:()=>visible,getWords:()=>words}); // let visible=true
const pctOf=(i)=>groups[i].children[3];
assert.equal(pctOf(0).attrs.y,'117','an arm % sits under its line, across from the name');
assert.equal(pctOf(2).attrs.y,'93','a leg % sits over its line, across from the name');
assert.equal(pctOf(0).attrs['text-anchor'],groups[0].children[2].attrs['text-anchor']);
showShares({arm_l:.34,arm_r:.18,leg_l:.21,leg_r:.27});
assert.deepEqual(groups.map((_,i)=>pctOf(i).textContent),['34%','18%','21%','27%'],'the share, whole percent');
showShares({arm_l:.5,arm_r:.5});
assert.deepEqual(groups.map((_,i)=>pctOf(i).textContent),['50%','50%','',''],'a limb with no value shows nothing');
showShares(null);
assert.deepEqual(groups.map((_,i)=>pctOf(i).textContent),['','','',''],'nobody tracked: no numbers');
visible=false; showShares({arm_l:.4,arm_r:.3,leg_l:.2,leg_r:.1}); visible=true; drawLabels(true);
assert.equal(pctOf(0).textContent,'40%','turning labels on shows the latest numbers');
```

- [ ] **Step 2: Run it** — `cd app && node scripts/test-display-timeline.cjs` → FAIL (`showShares` is not a function / no 4th child).
- [ ] **Step 3: Implement** in `labels.js`: read `--label-pct-offset` (arm, leg) like `--label-name-offset`; add `pct` text (`class: 'pct'`, same `x` and anchor as the name, `y: ey + pctOffset`); keep the latest shares; `showShares` stores them and, when visible, writes `Math.round(100 * s) + '%'` for finite `s` else `''`, touching text only when it changed; `drawLabels(force)` also writes the stored shares. In `main.js`: compute `const shares = limbShares(data, eightNow())` once in `render()`, pass it to `setShares(shares)` and `showShares(shares)`; `clear()` calls `showShares(null)`. In `display.css` `:root` after `--label-name-offset`: `--label-pct-size: 13; --label-pct-color: #ffffffa6; --label-pct-offset: 17 -7;` (with a comment), and `.labels .pct { font-size: calc(var(--label-pct-size) * 1px); font-weight: 500; fill: var(--label-pct-color); font-variant-numeric: tabular-nums; }`. Update the header comment of `labels.js` and the PASS line of the test.
- [ ] **Step 4: Run** `cd app && node scripts/test-display-timeline.cjs && npm run -s test:display-character` → both PASS.
- [ ] **Step 5: Docs** — `DISPLAY_DESIGN.md` 라벨: % across the line, same value as the 8, empty when unknown; add the three values to the table.

### Task 2: Labels tab under "Music layers"

**Files:**
- Modify: `server/app/display.html` (tab markup)
- Modify: `server/app/static/display/panel.js` (hide/show the tab group)
- Modify: `server/app/static/display/main.js` (`setLabels`, `applyLang`, click)
- Modify: `server/app/static/display/messages.js` (`labelsTab`)
- Modify: `server/app/static/display/display.css` (`.edge-tabs`, `.labels-tab`)
- Modify: `docs/DISPLAY_DESIGN.md` (라벨 and 오른쪽 패널 sections)

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: DOM `#edge-tabs.edge-tabs` holding `#panel-tab` and `#labels-tab.panel-tab.labels-tab` (`<i aria-hidden="true"></i><span id="labels-tab-text"></span>`); `TEXT.en.labelsTab = 'Labels'`, `TEXT.ko.labelsTab = '라벨'`. Task 4 positions `.edge-tabs`.

- [ ] **Step 1: Markup** — wrap `#panel-tab` in `<div id="edge-tabs" class="edge-tabs hidden">` and add `#labels-tab` after it (`type="button" aria-pressed="false"`).
- [ ] **Step 2: Panel** — `panel.js` `setOpen` toggles `hidden` on `#edge-tabs` instead of `#panel-tab`.
- [ ] **Step 3: Wiring** — `setLabels` also sets `aria-pressed` on `#labels-tab`; `#labels-tab` click → `setLabels(!labelsOn)`; `applyLang` sets `#labels-tab-text` to `w.labelsTab`.
- [ ] **Step 4: Style** — `.edge-tabs`: absolute, right edge, vertically centred, column, `gap: calc(10 * var(--px))`, `z-index: 6`; `.panel-tab` loses its own absolute placement (the group places it). `.labels-tab`: flex, dot 6 frame px, off `#ffffff33`; `[aria-pressed='true']`: `color: var(--panel-text)`, dot `var(--title-dot)` with `box-shadow: 0 0 calc(6 * var(--px)) var(--title-dot)`.
- [ ] **Step 5: Verify in the browser** (server running, headless probe on `/display/demo`): fold with `M` → both tabs visible, 10 frame px apart; click Labels → `#labels` has `on`, tab `aria-pressed="true"`; `L` → tab follows; reload → remembered; EN/KO → `Labels`/`라벨`; open panel → both tabs hidden. No page errors.
- [ ] **Step 6: Docs** — 라벨: the tab; 오른쪽 패널: two tabs when folded.

### Task 3: Project analysis in the debug view

**Files:**
- Modify: `server/app/display.html` (move `<details id="timeline-analysis">`)
- Modify: `server/app/static/display/display.css` (`.timeline-analysis` rules, drop `--analysis-max-height`)
- Modify: `docs/DISPLAY_DESIGN.md` (오른쪽 패널 paragraph on Project analysis, value table, 디버그 note)

**Interfaces:**
- Consumes/Produces: none (ids unchanged, so `main.js` and `analysis-summary.js` stay as they are).

- [ ] **Step 1: Move** the whole `<details>` (with `open`) into `#debug`, just before `#inspect-open`.
- [ ] **Step 2: Style** — `.timeline-analysis` in the debug view's fixed px look (12.5 px text, `1px solid #ffffff26`, radius 12px, padding 8px 12px, margin 8px 0); remove the panel-only comment, `--analysis-max-height` and its `max-height`/media rule (the debug view scrolls itself).
- [ ] **Step 3: Verify** — `cd app && npm run -s test:display-analysis` PASS; in the browser the panel has no Project analysis, `D` shows it open in Debug, "View analysis details" opens the inspector dialog.
- [ ] **Step 4: Docs** — say it lives in Debug (D, or F12 → Debug), drop the `--analysis-max-height` row.

### Task 4: Screen edges

**Files:**
- Modify: `server/app/static/display/display.css` (`.stage`, `.panel`, `.edge-tabs`, `.bar`, `.title`)
- Modify: `docs/DISPLAY_DESIGN.md` (panel / bar / title placement)

**Interfaces:**
- Consumes: `.edge-tabs` from Task 2.

- [ ] **Step 1: Baseline** — before editing, with a headless probe record `getBoundingClientRect()` of `#panel`, `#edge-tabs` (panel folded), `#bar` (opened), `.title` at 1280×720, 1680×720 and 960×720.
- [ ] **Step 2: Implement** — on `.stage`: `--edge-x: calc((100vw - 100cqw) / 2); --edge-y: calc((100vh - 56.25cqw) / 2);` (the gap between the 16:9 frame and the screen; resolved on each child, where `cqw` is the frame). Subtract it from: `.panel` and `.bar` `right` (`--edge-x`), `top`/`bottom` (`--edge-y`); `.edge-tabs` `right`; `.title` `left` (`--edge-x`) and `top` (`--edge-y`).
- [ ] **Step 3: Verify** — same probe: at 1280×720 every rect equals the baseline (±0.5 px); at 1680×720 `panel.right = 1680 − 41·px`, `edgeTabs.right = 1680`, `title.left = 42·px`; at 960×720 `panel.top = 50·px`, `panel.bottom = 720 − 52·px`, `title.top = 50·px` (`px = stage width / 1280`). Screenshots of the three sizes look right.
- [ ] **Step 4: Docs** — the frame stays 16:9 in the middle; panel, tabs, bar and title keep their margins from the screen edges.

### Task 5: Whole check

- [ ] `cd app && npm run -s test:display-character && npm run -s test:display-music && npm run -s test:display-camera && npm run -s test:display-analysis && node scripts/test-display-timeline.cjs && node scripts/test-study-display.cjs` → all PASS.
- [ ] Headless `/display/demo` and `/display?room=<room>` with the fake camera: no page errors; screenshots with labels on, panel folded and open.
- [ ] Report to the user with the screenshots; leave everything uncommitted.
