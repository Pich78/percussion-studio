/**
 * tests/e2e/desktop.spec.js
 *
 * Desktop editor tests: page load, grid render, play/stop state,
 * static-playhead position invariants, screenshot.
 */

const { test, expect } = require('@playwright/test');

test('desktop grid renders and play/stop toggles state', async ({ page }) => {
    await page.goto('/?mode=desktop');

    await expect(page.locator('#grid-container')).toBeVisible();

    const play = page.locator('[data-action="toggle-play"]:visible').first();
    await expect(play).toBeVisible();

    await play.click();
    await expect(play).toHaveClass(/bg-amber-500/);
    await page.screenshot({ path: 'test-results/desktop-playing.png', fullPage: true });

    const stop = page.locator('[data-action="stop"]:visible').first();
    await stop.click();
    await expect(play).toHaveClass(/bg-green-600/);
});

test('header rhythm name opens the browser in one step', async ({ page }) => {
    await page.goto('/desktop.html?rhythm=' + encodeURIComponent('Clave/2-3_son_clave'));
    await expect(page.locator('#grid-container')).toBeVisible();

    // The header rhythm name is the direct switcher trigger.
    const trigger = page.locator('header [data-action="load-rhythm"]').first();
    await expect(trigger).toBeVisible();
    await trigger.click();

    await expect(page.getByRole('heading', { name: 'Load Rhythm' })).toBeVisible();

    // The current rhythm's folder is pre-expanded, so its entry is visible
    // without expanding Clave first.
    await expect(
        page.locator('[data-action="select-rhythm-confirm"][data-rhythm-id="Clave/2-3_son_clave"]:visible').first()
    ).toBeVisible();
});

test('static playhead parks in the paused measure across re-renders', async ({ page }) => {
    // Eni So has 2 measures per section — pausing beyond measure 0 is possible.
    // Go straight to desktop.html: index.html's mode redirect drops ?rhythm=.
    await page.goto('/desktop.html?rhythm=' + encodeURIComponent('Batà/Eni So/eni_so'));
    await expect(page.locator('#grid-container')).toBeVisible();

    // Expose the live playback object (same module instance the app uses).
    await page.evaluate(() =>
        import('/js/store.js').then(({ playback }) => { window.__pb = playback; })
    );

    const play = page.locator('[data-action="toggle-play"]:visible').first();
    await play.click();

    // Wait until the playhead demonstrably advanced into the 2nd measure.
    await page.waitForFunction(() => window.__pb.currentMeasureIndex >= 1, null, { timeout: 20000 });
    const pausedMeasure = await page.evaluate(() => window.__pb.currentMeasureIndex);
    expect(pausedMeasure).toBeGreaterThanOrEqual(1);

    // Pause (position is preserved by design) and force a full re-render
    // via a real user action — the static playhead must be redrawn where
    // it was parked, not snapped back to measure 0.
    await play.click();
    await page.locator('[data-action="toggle-count-in"]:visible').first().click();

    await page.waitForSelector('.playhead-indicator');
    const drawnMeasure = await page.evaluate(() => {
        const el = document.querySelector('.measure-container .playhead-indicator');
        return el ? parseInt(el.closest('.measure-container').dataset.measureIndex, 10) : null;
    });

    const expectedMeasure = await page.evaluate(() => window.__pb.currentMeasureIndex);
    expect(drawnMeasure).toBe(expectedMeasure);
});

test('pie timing input keeps focus and persists while typing', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.locator('#grid-container')).toBeVisible({ timeout: 15000 });

    await page.locator('[data-action="toggle-menu"]').first().click();
    await page.locator('[data-action="open-editing-options"]').first().click();

    // The hover-timing field is only interactive in Hover trigger mode.
    await page.locator('input[data-action="update-pie-trigger"][value="hover"]').check();

    const hoverMs = page.locator('#pie-hover-ms');
    await expect(hoverMs).toBeEnabled();
    await hoverMs.click();
    await hoverMs.press('Control+a');
    await page.keyboard.type('500');

    // Regression: each keystroke used to emit a full render that replaced the
    // input and dropped focus, so only the first digit survived.
    await expect(hoverMs).toHaveValue('500');
    await expect(hoverMs).toBeFocused();

    // Blur commits to state; the value survives a close/reopen round-trip.
    await hoverMs.press('Tab');
    const stored = await page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        return state.uiState.pieMenu.hoverTimeMs;
    });
    expect(stored).toBe(500);

    await page.locator('[data-action="close-modal"]').first().click();
    await page.locator('[data-action="toggle-menu"]').first().click();
    await page.locator('[data-action="open-editing-options"]').first().click();
    await expect(page.locator('#pie-hover-ms')).toHaveValue('500');
});

test('instrument modal keeps its scroll position on selection', async ({ page }) => {
    // Short window so the modal columns overflow (max-h: 60vh) and scroll.
    await page.setViewportSize({ width: 1280, height: 400 });
    await page.goto('/desktop.html');
    await expect(page.locator('#grid-container')).toBeVisible({ timeout: 15000 });

    await page.locator('[data-action="open-add-modal"]').first().click();
    await expect(page.locator('#instrument-modal-scroll')).toBeVisible();

    // CLV has 8 packs; select one so the preview list adds height too.
    await page.locator('[data-action="select-instrument"][data-instrument="CLV"]').first().click();
    await page.locator('[data-action="select-sound-pack"][data-pack="sg.clave"]').first().click();

    const before = await page.evaluate(() => {
        const el = document.getElementById('instrument-modal-scroll');
        const max = el.scrollHeight - el.clientHeight;
        el.scrollTop = Math.min(24, max);
        return { scrollTop: el.scrollTop, max };
    });
    expect(before.max).toBeGreaterThan(0);
    expect(before.scrollTop).toBeGreaterThan(0);

    // Selecting another pack rebuilds the modal; scroll must survive (the
    // renderer only preserves #tubs-scroll-container by default).
    await page.locator('[data-action="select-sound-pack"][data-pack="cp.columbia"]').first().click();

    await expect.poll(async () => page.evaluate(() => {
        const el = document.getElementById('instrument-modal-scroll');
        return el ? el.scrollTop : -1;
    })).toBe(before.scrollTop);
});

test('creating a new rhythm clears any active solo', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.locator('#grid-container')).toBeVisible();

    // Seed a solo through its canonical write path (the action).
    const soloState = await page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        const { actions } = await import('/js/actions/index.js');
        const section = state.toque.sections.find(s => s.id === state.activeSectionId);
        const track = section.measures[0].tracks[0];
        actions.toggleTrackSolo(0, track.instrument);
        return state.soloTrack;
    });
    expect(soloState).toBe(0);

    // New Rhythm lives behind the hamburger menu; its flow uses confirm().
    page.on('dialog', d => d.accept());
    await page.locator('[data-action="toggle-menu"]').first().click();
    await page.locator('[data-action="new-rhythm"]').first().click();

    const soloAfter = await page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        return state.soloTrack;
    });
    expect(soloAfter).toBeNull();
});

test('removing tracks reconciles soloTrack', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.locator('#grid-container')).toBeVisible();
    page.on('dialog', d => d.accept());

    const trackCount = await page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        const section = state.toque.sections.find(s => s.id === state.activeSectionId);
        return section.measures[0].tracks.length;
    });
    expect(trackCount).toBeGreaterThanOrEqual(2);

    // Case 1: soloing the LAST track, then removing the FIRST one shifts
    // the solo down by one — it must keep pointing at the same instrument.
    await page.evaluate(async (idx) => {
        const { state } = await import('/js/store.js');
        const { actions } = await import('/js/actions/index.js');
        const section = state.toque.sections.find(s => s.id === state.activeSectionId);
        actions.toggleTrackSolo(idx, section.measures[0].tracks[idx].instrument);
    }, trackCount - 1);

    await page.locator('[data-action="remove-track"][data-track-index="0"]').first().click();

    const shifted = await page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        return state.soloTrack;
    });
    expect(shifted).toBe(trackCount - 2);

    // Case 2: removing the currently-soloed track clears the solo entirely.
    const lastIndex = trackCount - 2;
    await page.evaluate(async (idx) => {
        const { state } = await import('/js/store.js');
        const { actions } = await import('/js/actions/index.js');
        const section = state.toque.sections.find(s => s.id === state.activeSectionId);
        actions.toggleTrackSolo(idx, section.measures[0].tracks[idx].instrument);
    }, lastIndex);

    await page.locator(`[data-action="remove-track"][data-track-index="${lastIndex}"]`).first().click();

    const cleared = await page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        return state.soloTrack;
    });
    expect(cleared).toBeNull();
});

test('disabling and re-enabling a section keeps its play mode', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.locator('#grid-container')).toBeVisible({ timeout: 15000 });

    // Set the active section to Play Forever.
    await page.locator('[data-action="toggle-play-mode-dropdown"]').first().click();
    await page.locator('[data-action="select-play-mode"][data-value="adlib"]').first().click();

    const activePlayMode = () => page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        const section = state.toque.sections.find(s => s.id === state.activeSectionId);
        return section.playMode;
    });
    expect(await activePlayMode()).toBe('adlib');

    // Disable then re-enable from the timeline toggle.
    const enabledToggle = page.locator('[data-action="toggle-section-enabled"]').first();
    await enabledToggle.click();
    await enabledToggle.click();

    // Regression: the old toggle wrote playMode='skip' on disable and 'loop'
    // on enable, silently losing Play Forever/Play Once.
    expect(await activePlayMode()).toBe('adlib');
});

test('toggling BPM override updates the timeline tempo badge immediately', async ({ page }) => {
    await page.goto('/desktop.html');
    await expect(page.locator('#grid-container')).toBeVisible();

    // The timeline renders one tempo badge per section, tagged by title.
    const countTitles = () => page.evaluate(() => ({
        custom: document.querySelectorAll('[title="Custom Tempo"]').length,
        global: document.querySelectorAll('[title="Global Tempo"]').length
    }));

    const before = await countTitles();
    const activeIsCustom = await page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        const section = state.toque.sections.find(s => s.id === state.activeSectionId);
        return section.bpm !== undefined;
    });

    await page.locator('[data-action="toggle-bpm-override"]').first().click();

    // Only the ACTIVE section flips; its badge must update immediately —
    // no waiting for an unrelated full render.
    const after = await countTitles();
    if (activeIsCustom) {
        expect(after.custom).toBe(before.custom - 1);
        expect(after.global).toBe(before.global + 1);
    } else {
        expect(after.custom).toBe(before.custom + 1);
        expect(after.global).toBe(before.global - 1);
    }
});

for (const [rhythm, kit] of [
    ['taita_columbin', ['CAT', 'CHE', 'CLV', 'CON', 'GUA', 'QTO', 'TUM']],
    ['columbia_a_shalogun', ['CAT', 'CHE', 'CON', 'GUA', 'QTO', 'TUM']],
    ['soy_rumbata', ['ALT', 'CAT', 'CHE', 'CON', 'GUA', 'QTO', 'TUM']],
    ['columbia_para_bailar', ['CAT', 'CHE', 'CON', 'GUA', 'QTO', 'TUM']],
    ['columbia_para_bailar_2', ['CAT', 'CHE', 'CLV', 'CON', 'GUA', 'QTO', 'TUM']],
]) {
    test(`${rhythm} resolves every scored stroke to a decoded one-shot`, async ({ page }) => {
        await page.goto(`/desktop.html?rhythm=Rumba/Columbia/${rhythm}`);
        await expect(page.locator('#grid-container')).toBeVisible();

        const score = await page.evaluate(async () => {
            const { state } = await import('/js/store.js');
            const { audioEngine } = await import('/js/services/audioEngine.js');
            const missing = new Set();
            const measures = state.toque.sections.flatMap(section => section.measures);
            const instruments = new Set();
            for (const measure of measures) {
                for (const { instrument, strokes } of measure.tracks) {
                    for (const stroke of strokes) {
                        if (stroke === ' ') continue;
                        instruments.add(instrument);
                        if (!audioEngine.buffers[instrument]?.[stroke]?.length) {
                            missing.add(`${instrument}.${stroke}`);
                        }
                    }
                }
            }
            return { instruments: [...instruments].sort(), missing: [...missing] };
        });
        expect(score.instruments).toEqual(kit);
        expect(score.missing).toEqual([]);
    });
}

for (const [rhythm, pulseCells] of [
    ['columbia_para_bailar', [1, 4, 7, 10]],
    ['columbia_para_bailar_2', [1, 7, 13, 19]],
]) {
    test(`${rhythm} schedules one catá cycle over four beats at 78 BPM`, async ({ page }) => {
        await page.goto(`/desktop.html?rhythm=Rumba/Columbia/${rhythm}`);
        await expect(page.locator('#grid-container')).toBeVisible();
        await page.evaluate(async () => {
            const { audioEngine } = await import('/js/services/audioEngine.js');
            window.flamTimes = [];
            const play = audioEngine.playStroke.bind(audioEngine);
            audioEngine.playStroke = (instrument, stroke, time, dynamic) => {
                if (instrument === 'CAT' && stroke === 'F') window.flamTimes.push(time);
                return play(instrument, stroke, time, dynamic);
            };
        });
        await page.locator('[data-action="toggle-play"]:visible').first().click();
        await page.waitForFunction(() => window.flamTimes.length >= 3, null, { timeout: 8000 });
        const [start, fourthBeat, nextMeasure] = await page.evaluate(() => window.flamTimes);
        expect(nextMeasure - start).toBeCloseTo(4 * 60 / 78, 5);
        expect(fourthBeat - start).toBeCloseTo(3 * 60 / 78, 5);
        const pulses = page.locator('.measure-container').first().locator(
            '[data-track-index="0"][data-role="tubs-cell"][class*="bg-indigo-500/20"]'
        );
        expect(await pulses.evaluateAll(cells => cells.map(c => Number(c.dataset.stepIndex) + 1)))
            .toEqual(pulseCells);
        await expect(page.locator('[data-role="countin-value"]').first()).toHaveAttribute('data-countin-idle', '4');
    });
}

test('Columbia para bailar keeps the backing fixed across eight repeating quinto phrases', async ({ page }) => {
    await page.goto('/desktop.html?rhythm=Rumba/Columbia/columbia_para_bailar');
    await expect(page.locator('#grid-container')).toBeVisible();

    const study = await page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        const { globalBpm, sections } = state.toque;
        return {
            globalBpm,
            phrases: sections.map(({ repetitions, steps, subdivision, measures }) => ({
                repetitions, steps, subdivision,
                measures: measures.map(({ tracks }) => ({
                    lead: tracks.find(t => t.instrument === 'QTO').strokes.join(''),
                    backing: tracks.filter(t => t.instrument !== 'QTO')
                        .map(({ instrument, strokes, dynamics }) => [instrument, strokes, dynamics]),
                })),
            })),
        };
    });
    expect(study.globalBpm).toBe(78);
    expect(study.phrases).toHaveLength(8);
    const backing = study.phrases[0].measures[0].backing;
    const strokes = Object.fromEntries(backing.map(
        ([symbol, notes]) => [symbol, notes.join('').replaceAll(' ', '-')]
    ));
    expect(strokes.CON).toBe('BDOODSBDOODS');
    expect(strokes.TUM).toBe('BDSBOOBDSBOO');
    expect(strokes.CAT).toBe('F-TL-TLT-F--');
    const phrases = new Set();
    for (const phrase of study.phrases) {
        expect(phrase).toMatchObject({ repetitions: 4, steps: 12, subdivision: 3 });
        expect(phrase.measures).toHaveLength(2);
        for (const measure of phrase.measures) expect(measure.backing).toEqual(backing);
        phrases.add(phrase.measures.map(m => m.lead).join('|'));
    }
    expect(phrases.size).toBe(8);
    await expect(page.locator('[title="Meter"]').first()).toHaveText('12/8 (12)');
    await expect(page.locator('[data-action="update-meter"]').first()).toHaveValue('12-3-12/8');
});

test('Columbia para bailar keeps its four-beat count-in when saved and reopened', async ({ page }) => {
    await page.goto('/desktop.html?rhythm=Rumba/Columbia/columbia_para_bailar');
    const meter = page.locator('[data-action="update-meter"]').first();
    await expect(meter).toHaveValue('12-3-12/8');
    const count = page.locator('[data-role="countin-value"]').first();
    await meter.selectOption('12-3');
    await expect(count).toHaveAttribute('data-countin-idle', '6');
    await meter.selectOption('12-3-12/8');
    await expect(count).toHaveAttribute('data-countin-idle', '4');
    const counts = await page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        const { exportRhythmToYAML } = await import('/js/utils/rhythmExporter.js');
        const { buildRuntimeSections } = await import('/js/utils/rhythmTransformers.js');
        const { getCountInBeats } = await import('/js/utils/gridUtils.js');
        const score = window.jsyaml.load(exportRhythmToYAML(state));
        return buildRuntimeSections(score).map(getCountInBeats);
    });
    expect(counts).toEqual(Array(8).fill(4));
    await page.locator('[data-action="toggle-count-in"]:visible').first().click();
    await page.locator('[data-action="toggle-play"]:visible').first().click();
    expect(await page.evaluate(async () => (await import('/js/store.js')).playback.countInTotal)).toBe(4);
});

test('Columbia para bailar 2 preserves the tutorial quinto between the guataca steps', async ({ page }) => {
    await page.goto('/desktop.html?rhythm=Rumba/Columbia/columbia_para_bailar_2');
    await expect(page.locator('#grid-container')).toBeVisible();
    const score = await page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        const { sections, globalBpm } = state.toque;
        const measures = sections.flatMap(s => s.measures);
        const patterns = symbol => measures.map(m => m.tracks.find(t => t.instrument === symbol).strokes);
        const quinto = patterns('QTO').flat();
        const unique = symbol => [...new Set(patterns(symbol).map(row => row.join('').replaceAll(' ', '-')))];
        return {
            globalBpm,
            measures: measures.length,
            meters: [...new Set(sections.map(s => [s.steps, s.subdivision].join('-')))],
            seconds: sections.reduce((sum, s) => sum + s.measures.length * s.repetitions *
                s.steps * 60 / (s.subdivision * globalBpm), 0),
            order: [...new Set(measures.map(m => m.tracks.map(t => t.instrument).join(' ')))],
            shekere: unique('CHE'),
            shekereDynamics: [...new Set(measures.map(m =>
                m.tracks.find(t => t.instrument === 'CHE').dynamics.join('')))],
            guataca: unique('GUA'), clave: unique('CLV'), cata: unique('CAT'),
            strokes: quinto.filter(c => c !== ' ').length,
            betweenSteps: quinto.filter((c, i) => i % 2 && c !== ' ').length,
        };
    });
    expect(score.globalBpm).toBe(78);
    expect(score.measures).toBe(25);
    expect(score.meters).toEqual(['24-6']);
    expect(score.seconds).toBeCloseTo(76.92);
    expect(score.order).toEqual(['CLV CHE CAT GUA TUM CON QTO']);
    expect(score.shekere).toEqual(['A' + '-'.repeat(21) + 'A-']);
    expect(score.shekereDynamics).toEqual(['-'.repeat(22) + 's-']);
    expect(score.clave).toEqual(['C---C-----C---C---C-----']);
    expect(score.cata).toEqual(['F---T-L---T-L-T---F-----']);
    expect(score.guataca).toEqual(['G---G---K-G---G---G---K-']);
    expect(score.strokes).toBe(209);
    expect(score.betweenSteps).toBe(72);
    await expect(page.locator('[title="Meter"]').first()).toHaveText('12/8 (24)');
    await expect(page.locator('[data-action="update-meter"]').first()).toHaveValue('24-6');
    await expect(page.locator('[data-step-marker="23"]').first()).toBeInViewport({ ratio: 1 });
});

test('Columbia para bailar 2 keeps all seven tracks bright when the selected stroke is incompatible', async ({ page }) => {
    await page.goto('/desktop.html?rhythm=Rumba/Columbia/columbia_para_bailar_2');
    await expect(page.locator('#grid-container')).toBeVisible();

    const cells = page.locator('[data-role="tubs-cell"][data-measure-index="0"][data-step-index="0"]');
    const cata = cells.nth(2);
    await expect(cata).toHaveClass(/stroke-invalid/);
    await expect(cata).toHaveAttribute('title', 'Stroke not allowed for this instrument');
    expect(await cells.evaluateAll(items => items.map(cell => getComputedStyle(cell).opacity)))
        .toEqual(Array(7).fill('1'));

    const rows = page.locator('.measure-container').first().locator('.group');
    const brightness = await rows.evaluateAll(items => items.map(row => {
        const icons = row.querySelectorAll('.cell-symbol-img');
        return getComputedStyle(row).opacity === '1' && icons.length > 0 &&
            Array.from(icons).every(icon => getComputedStyle(icon).opacity === '1');
    }));
    expect(brightness).toEqual(Array(7).fill(true));

    const mute = page.locator('[data-action="toggle-mute"][data-track-index="2"]').first();
    await mute.click();
    await expect(mute).toHaveClass(/line-through/);
    const row = page.locator('.measure-container .group').filter({
        has: page.locator('[data-action="toggle-mute"][data-track-index="2"]'),
    }).first();
    await expect(row).toHaveCSS('opacity', '0.5');
});

test('Columbia para bailar 2 advances the playhead without triggering a full style scan per hit', async ({ page }) => {
    await page.goto('/desktop.html?rhythm=Rumba/Columbia/columbia_para_bailar_2');
    await expect(page.locator('#grid-container')).toBeVisible();

    await page.evaluate(async () => {
        window.study = {
            state: (await import('/js/store.js')).state,
            eventBus: (await import('/js/services/eventBus.js')).eventBus,
        };
    });
    const result = await page.evaluate(() => {
        const { state, eventBus } = window.study;
        const step = n => eventBus.emit('transport', {
            phase: 'playing', step: n, measure: 0, rep: 1,
            sectionId: state.activeSectionId, effectiveRepetitions: 1,
        });
        step(0);
        const left = () => document.querySelector('.playhead-indicator').getBoundingClientRect().left;
        const before = left();
        // These are the mutations watched by the bundled Tailwind runtime.
        const observer = new MutationObserver(() => {});
        observer.observe(document.documentElement, {
            subtree: true, childList: true, attributes: true, attributeFilter: ['class'],
        });
        step(1);
        step(22); // Shekere pickup
        const mutations = observer.takeRecords().length;
        observer.disconnect();
        const pickup = document.querySelector(
            '[data-role="tubs-cell"][data-track-index="1"][data-step-index="22"]'
        );
        return { advanced: left() > before, offset: left() - pickup.getBoundingClientRect().left, mutations };
    });
    expect(result.advanced).toBe(true);
    expect(Math.abs(result.offset)).toBeLessThan(1);
    expect(result.mutations).toBe(0);
});

test('Columbia para bailar 2 queues all seven voices across the opening redraw and cancels future hits', async ({ page }) => {
    await page.goto('/desktop.html?rhythm=Rumba/Columbia/columbia_para_bailar');
    await expect(page.locator('#grid-container')).toBeVisible();
    await page.evaluate(async () => {
        const { loadRhythm } = await import('/js/actions/rhythmActions.js');
        await loadRhythm('Rumba/Columbia/columbia_para_bailar_2');
        window.audioTest = {
            engine: (await import('/js/services/audioEngine.js')).audioEngine,
            transport: await import('/js/services/sequencer.js'),
        };
    });
    const result = await page.evaluate(() => {
        const { engine, transport } = window.audioTest;
        const instruments = new Map();
        for (const [instrument, buffers] of Object.entries(engine.buffers)) {
            for (const buffer of Object.values(buffers)) instruments.set(buffer, instrument);
        }
        const notes = [];
        const proto = AudioBufferSourceNode.prototype;
        const { start, stop } = proto;
        proto.start = function (time) {
            notes.push({ source: this, time, instrument: instruments.get(this.buffer) });
            return start.call(this, time);
        };
        proto.stop = function (...args) {
            notes.find(n => n.source === this).cancelled = true;
            return stop.apply(this, args);
        };
        try {
            // No timer can fire during this synchronous call. The grid rebuild
            // may occupy the main thread through the conga entrance on cell 5.
            // Exercise the fast-grid buffer at the tutorial's original speed.
            transport.setPlaybackBpm(156);
            transport.togglePlay();
            transport.stopPlayback();
            const entrance = notes.find(n => n.instrument === 'CON');
            return {
                voices: [...new Set(notes.map(n => n.instrument))].sort(),
                delay: entrance?.time - notes[0].time,
                cancelled: entrance?.cancelled,
            };
        } finally {
            Object.assign(proto, { start, stop });
        }
    });
    expect(result.voices).toEqual(['CAT', 'CHE', 'CLV', 'CON', 'GUA', 'QTO', 'TUM']);
    expect(result.delay).toBeCloseTo(4 * 60 / (156 * 6), 4);
    expect(result.cancelled).toBe(true);
});

for (const [rhythm, bars, seconds, example, lead] of [
    ['taita_columbin', 360, 612.898, 69, '--------------OOS-OO-SO-'],
    ['soy_rumbata', 202, 381.393, 26, '------O-O-O--O----S-S-S-'],
    ['columbia_a_shalogun', 247, 407.583, 119, 'OO---OO---O---OS--O--O--'],
]) {
    test(`Columbia recordings preserve four pulses and finer quinto phrases in ${rhythm}`, async ({ page }) => {
        await page.goto(`/desktop.html?rhythm=Rumba/Columbia/${rhythm}`);
        await expect(page.locator('#grid-container')).toBeVisible();
        const score = await page.evaluate(async ({ rhythm, example }) => {
            const { state } = await import('/js/store.js');
            const { sections } = state.toque;
            const measures = sections.flatMap(s => s.measures);
            const part = (m, symbol) => measures[m - 1].tracks.find(t => t.instrument === symbol)
                ?.strokes.join('').replaceAll(' ', '-');
            const cata = measures.slice(2, rhythm === 'taita_columbin' ? -1 : -2).map((_, i) => part(i + 3, 'CAT'));
            const lead = measures.flatMap(m => m.tracks.find(t => t.instrument === 'QTO').strokes);
            return {
                bars: measures.length,
                meters: [...new Set(sections.map(s => s.steps + '-' + s.subdivision))],
                seconds: sections.reduce((total, s) => total + s.measures.length * s.repetitions *
                    s.steps * 60 / (s.subdivision * s.bpm), 0),
                lead: part(example, 'QTO'),
                between: [...new Set(lead.filter((stroke, i) => i % 2 && stroke !== ' '))].sort(),
                cata: [...new Set(cata)],
                highPair: part(2, 'ALT'), low: part(3, 'TUM'), double: part(153, 'ALT'),
            };
        }, { rhythm, example });
        expect(score.meters).toEqual(['24-6']);
        expect(score.bars).toBe(bars);
        expect(score.seconds).toBeCloseTo(seconds, 2);
        expect(score.lead).toBe(lead);
        expect(score.between).toEqual(['O', 'S']);
        expect(score.cata).toEqual([rhythm === 'columbia_a_shalogun'
            ? 'T---L---T-L---T---L---T-' : 'F---T-L---T-L-T---F-----']);
        if (rhythm === 'soy_rumbata') {
            expect(score.highPair).toBe('----------------O-O-----');
            expect(score.low).toBe('O-------B---B-----------');
            expect(score.double).toBe('----O-O---------O-O-----');
        }
        await expect(page.locator('[title="Meter"]').first()).toHaveText('12/8 (24)');
        await expect(page.locator('[data-action="update-meter"]').first()).toHaveValue('24-6');
        await expect(page.locator('.measure-container').first().locator(
            '[data-track-index="0"][data-role="tubs-cell"][class*="bg-indigo-500/20"]'
        )).toHaveCount(4);
        await expect(page.locator('#grid-container img[src*="/cata_flam.svg"]').first())
            .toHaveCount(rhythm === 'columbia_a_shalogun' ? 0 : 1);
    });
}

test('Columbia para bailar 2 keeps the third measure on time through a blocked UI', async ({ page }) => {
    await page.goto('/desktop.html?rhythm=Rumba/Columbia/columbia_para_bailar_2');
    await expect(page.locator('#grid-container')).toBeVisible();
    await page.evaluate(async () => {
        window.study = {
            ...await import('/js/store.js'),
            ...await import('/js/services/audioEngine.js'),
            ...await import('/js/services/sequencer.js'),
        };
    });
    await page.evaluate(() => {
        const { playback, state, audioEngine, togglePlay, stopPlayback } = window.study;
        window.study.setPlaybackBpm(156);
        // Resume four cells before Respuesta. Jump the audio clock 600 ms
        // between scheduler passes to simulate a busy browser deterministically.
        playback.currentMeasureIndex = 1;
        playback.currentStep = 20;
        const notes = [];
        let now = 0;
        audioEngine.getCurrentTime = () => now;
        audioEngine.playStroke = (instrument, stroke, time) => {
            const note = { instrument, time, scheduled: now };
            notes.push(note);
            return { stop() { note.cancelled = true; } };
        };
        togglePlay();
        const grid = document.getElementById('tubs-scroll-container');
        const row = grid.querySelector('.track-name-mute');
        const before = state.activeSectionId;
        now = 0.6;
        window.checkPlayback = () => {
            const numerator = 156 * 6;
            const played = notes.filter(n => n.time < now && !n.cancelled);
            const expected = state.toque.sections.slice(0, 2).flatMap((section, index) =>
                section.measures[index ? 0 : 1].tracks.flatMap(track =>
                    track.strokes.flatMap((stroke, step) => {
                        const offset = index ? 4 + step : step - 20;
                        return offset >= 0 && 0.05 + offset * 60 / numerator < now && stroke !== ' '
                            ? [track.instrument + ':' + offset] : [];
                    })
                )
            );
            const result = {
                initialSection: before === state.toque.sections[0].id,
                late: played.filter(n => n.time < n.scheduled),
                actual: played.map(n => n.instrument + ':' + Math.round((n.time - 0.05) * numerator / 60)).sort(),
                expected: expected.sort(),
                retained: grid.isConnected && row.isConnected,
            };
            stopPlayback();
            return result;
        };
    });
    await expect(page.locator('.measure-container')).toHaveCount(3);
    await expect(page.locator('header')).toContainText('Respuesta');
    await expect(page.locator('.playhead-indicator')).toBeVisible();
    const result = await page.evaluate(() => window.checkPlayback());
    expect(result.initialSection).toBe(true);
    expect(result.late).toEqual([]);
    expect(result.actual).toEqual(result.expected);
    expect(result.retained).toBe(true);
});

test('Columbia para bailar 2 discards stale paints but keeps measure updates', async ({ page }) => {
    await page.goto('/desktop.html?rhythm=Rumba/Columbia/columbia_para_bailar_2');
    await expect(page.locator('#grid-container')).toBeVisible();
    const paints = await page.evaluate(async () => {
        const { state, commit } = await import('/js/store.js');
        const { viewManager } = await import('/js/views/viewManager.js');
        const { eventBus } = await import('/js/services/eventBus.js');
        const view = viewManager.getActiveView();
        const frames = [];
        view.onTransport = ({ step, boundary }) => frames.push({ step, boundary });
        commit('setPlaying', { isPlaying: true });
        for (const step of [0, 1, 2, 3]) {
            eventBus.emit('transport', {
                phase: 'playing', step, time: step / 15.6, measure: 1,
                rep: 1, sectionId: state.activeSectionId,
            });
        }
        await new Promise(requestAnimationFrame);
        return frames;
    });
    expect(paints).toEqual([{ step: 3, boundary: true }]);
});

test('Columbia para bailar 2 rechecks tempo and mute without committing future play modes', async ({ page }) => {
    await page.goto('/desktop.html?rhythm=Rumba/Columbia/columbia_para_bailar_2');
    await expect(page.locator('#grid-container')).toBeVisible();
    await page.evaluate(async () => {
        window.study = {
            ...await import('/js/store.js'),
            ...await import('/js/services/audioEngine.js'),
            ...await import('/js/services/sequencer.js'),
            ...await import('/js/actions/mixerActions.js'),
        };
    });
    await page.evaluate(() => {
        const { state, playback, audioEngine, togglePlay, setMixMuted, setPlaybackBpm } = window.study;
        const [opening, skipped, next] = state.toque.sections;
        opening.playMode = 'once';
        skipped.skip = true;
        next.randomRepetitions = true;
        next.repetitions = 4;
        playback.currentMeasureIndex = 1;
        playback.currentStep = 20;
        const notes = [];
        audioEngine.getCurrentTime = () => 0;
        audioEngine.playStroke = (instrument, stroke, time) => {
            const note = { instrument, time };
            notes.push(note);
            return { stop() { note.cancelled = true; } };
        };
        setPlaybackBpm(156);
        togglePlay();
        const pickup = notes.find(n => n.instrument === 'CHE' && n.time > 0.25);
        setMixMuted('CHE', true);
        setPlaybackBpm(200);
        window.checkQueue = () => ({
            cancelled: pickup?.cancelled,
            active: notes.filter(n => !n.cancelled && n.instrument === 'CLV').map(n => n.time),
            playedOnce: !!opening._playedOnce,
            budget: playback.effectiveRepetitions,
        });
    });
    await expect.poll(() => page.evaluate(() => window.checkQueue().cancelled)).toBe(true);
    const queue = await page.evaluate(() => window.checkQueue());
    expect(queue.playedOnce).toBe(false);
    expect(queue.budget).toBe(1);
    // Cell 21 is committed. The other three cells now run at 200 BPM.
    expect(queue.active[0]).toBeCloseTo(0.05 + 60 / (156 * 6) + 3 * 60 / (200 * 6), 5);
    await page.evaluate(() => window.study.togglePlay());
    expect(await page.evaluate(() => window.checkQueue().active)).toEqual([]);
});
