# Playback Events: The Transport Stream Contract

This specification defines how playback drives the UI. It exists because of a
real bug: while looping "Eni So" in mobile landscape, the playhead bar was
never visible on the last column of Measure 2 — the scheduler emitted a full
`render` at the same audio instant as the step's visual update, and the render
wiped the freshly drawn highlight (the sound still played, because audio had
been pre-scheduled on the Web Audio timeline).

## 1. The invariant

> After the initial page render, all playback-driven DOM changes flow
> exclusively through the ordered **`transport`** event stream.
>
> - **The scheduler never emits `render`.**
> - **User actions may emit `render`** synchronously (that is the app's
>   standard rendering model and is unchanged).
> - Consequently there are exactly two event categories, which never overlap:
>   user-action renders happen synchronously inside a gesture handler; the
>   playback clock speaks only in ordered `transport` facts.

Because structural reconciliation happens *inside* the single ordered stream,
"update section then draw playhead" is atomic by construction. There is nothing to
race and no ordering invariant to maintain by hand.

## 2. Event schema

Emitted by `js/services/sequencer.js`, consumed by `js/ui/renderer.js`.

### Phase `countin`

| Field    | Type    | Meaning                                          |
|----------|---------|--------------------------------------------------|
| `phase`  | string  | `'countin'`                                      |
| `beat`   | number  | Current count-in beat (1-based; `0` when ended)  |
| `total`  | number  | Total beats (6 for subdivision 3, else 4)        |
| `active` | boolean | `true` per beat, `false` on count-in end         |

Handled centrally by the renderer via `updateCountInUi()`
(`js/ui/playheadUtils.js`) as targeted DOM updates. Count-in events never
reach views.

### Phase `playing`

| Field                   | Type          | Meaning                                        |
|-------------------------|---------------|------------------------------------------------|
| `phase`                 | string        | `'playing'`                                    |
| `time`                  | number        | Scheduled Web Audio time in seconds            |
| `step`                  | number        | Step index within the measure (0-based)        |
| `measure`               | number        | Measure index within the section (0-based)     |
| `rep`                   | number        | Repetition counter (1-based)                   |
| `sectionId`             | string        | Section the sounding step belongs to           |
| `effectiveRepetitions`  | number | null | Resolved repetition budget (random reps: 🎲N)  |

## 3. Reconciliation rule

The renderer keeps the latest timed step for the next animation frame. A
busy browser can skip outdated highlights while listeners still receive the
ordered transport stream. When a batch includes step zero, the renderer sets
`boundary` on the step it forwards to `onTransport`. This preserves the
repetition, BPM, mixer and vertical scroll updates for that measure.
Untimed previews and count-in chips update immediately. A user render
clears any pending frame and synchronizes `lastRenderedSectionId`.

At a section change, `js/ui/playbackSection.js` compares the incoming layout
in an inert template with the mounted page. It updates the marked
`data-section-region` controls and the changed measure rows before the
view draws the playhead. The grid viewport and equal rows stay mounted.
New section-dependent controls outside the grid need a unique region name.
A missing grid falls back to a full render. Same-section wraps skip this
comparison entirely.

## 4. The binding rule

Template strings must only bind **user-action state** — data that changes
exclusively inside gesture handlers, where a synchronous full render always
follows (mix volumes, mute flags, section settings…). Templates must never
bind **live playback state** — values that mutate off the render cycle:

- playhead position (`playback.currentStep`),
- repetition counters (`playback.repetitionCounter`,
  `playback.effectiveRepetitions`),
- live BPM (`playback.currentPlayheadBpm`),
- count-in phase (`playback.isCountingIn`, `playback.countInStep`).

Live state reconciles exclusively via targeted updates driven by transport
events (see `updateVisualStep`, `updateBpmUi`, `updateVolumeUi`,
`updateCountInUi` in `js/ui/playheadUtils.js`, and the random-reps badge in
`js/views/desktopEditorView.js`). A template that reads live playback state is
a defect: its value silently freezes until the next unrelated render.

### Fast grids and audio timing

At 156 BPM with six cells per beat, each cell lasts about 64 ms. The
scheduler checks every 25 ms and advances the transport up to 100 ms ahead.
For shorter cells it also queues decoded samples on Web Audio's clock up
to 900 ms ahead, with a limit of 64 steps per pass. Emulated Batá strokes
stay on the regular schedule because they lack a single cancellable source.

The audio preview follows the transport's measure, repeat, tempo and section
rules on a separate cursor. It isolates play-once flags and stops at the
first unresolved random repeat decision. The transport chooses the random
budget once on section entry. Each queued note is identified by its absolute
time and track. The next pass reuses matching sources and cancels unclaimed
ones after edits, tempo changes, mute or solo. Pause and Stop clear the
preview and invalidate pending step timers.

Between measure boundaries the playhead moves in place. Read scroll and
cell dimensions before translating the bar to the current cell so the
browser can batch the visual updates in one layout. The ruler tracks
the highlighted cell with `data-current`. Ordinary steps must not rewrite
class lists or replace DOM children, including unchanged repetition text.
Both operations trigger a document-wide scan by the bundled Tailwind
runtime and can prevent Web Audio from receiving new strokes on time.

## 5. Case study: the Eni So wipe

Before this contract existed, the scheduler did:

```js
setTimeout(() => eventBus.emit('step', { step, measure }), T);   // draw highlight
if (sectionChanged) {
    setTimeout(() => eventBus.emit('render'), T);                // wipe it again
}
```

Both timeouts shared the timestamp of the *outgoing* step. At execution the
`step` handler drew the playhead on Measure 2's last column and the `render`
handler immediately replaced `#root.innerHTML`, destroying it. For "Eni So"
(single section, `repetitions: 1`) every loop took the section-change branch,
so that column never showed a highlight. Sections with `repetitions > 1` were
affected only once per section transition, because intermediate repetition
boundaries never triggered a render.

## 6. Extending this model

If a future feature makes grid visuals depend on additional transport facts
(e.g. cue strokes on odd repetitions, rep-progress shading), widen the
renderer's reconciliation key from `{sectionId}` to `{sectionId, rep}` — the
decision lives in exactly one place. Any new live value follows the binding
rule: render-stable markup plus a targeted updater fed by the transport
stream.

## 7. Regression coverage

`tests/e2e/playhead-loop.spec.js` (project `mobile-landscape-playhead`) loops
Eni So for ≥2 cycles and asserts:

- a playhead indicator is present on every observed step, including
  Measure 2 / step 12 (`measure 1, step 11`);
- zero full `#root` rebuilds occur during steady playback;
- count-in chips tick via targeted updates when count-in is enabled.


Both Columbia dance studies schedule one cycle every four beats. The
desktop tests measure the scheduled catá flam times across the first
measure boundary at 78 BPM. The 12/8 presets count in four beats with
an accent on the first beat. The existing 6/8 grids with three cells per
beat still count in six beats with accents on the first and fourth.

The Columbia para bailar 2 regressions in `tests/e2e/desktop.spec.js` and
`tests/e2e/mobile-landscape.spec.js` cover a 600 ms jump in the audio clock,
section and row retention, skipped frames, mixer and tempo changes, and
the two mobile orientations.
