/**
 * tests/e2e/mobile-landscape.spec.js
 *
 * Mobile landscape (iPhone 16, Safari-like 734x343) smoke test:
 * read-only grid toggles play/stop.
 */

const { test, expect } = require('@playwright/test');

test('landscape shows read-only grid and toggles play', async ({ page }) => {
    await page.goto('/mobile.html');

    await expect(page.locator('#dual-mode-landscape-header')).toBeVisible();

    const play = page.locator('[data-action="toggle-play"]:visible').first();
    await expect(play).toBeVisible();

    await play.click();
    await expect(play).toHaveClass(/bg-amber-500/);
    await page.screenshot({ path: 'test-results/mobile-landscape-playing.png', fullPage: true });

    const stop = page.locator('[data-action="stop"]:visible').first();
    await stop.click();
    await expect(play).toHaveClass(/bg-indigo-600/);
});

test('Columbia para bailar 2 shows the entire 24-cell cycle in landscape', async ({ page }) => {
    await page.goto('/mobile.html?rhythm=Rumba/Columbia/columbia_para_bailar_2');
    await expect(page.locator('#dual-mode-landscape-header')).toBeVisible();
    await expect(page.locator('[data-step-marker="23"]').first()).toBeInViewport({ ratio: 1 });
});

test('Columbia para bailar 2 keeps all seven tracks bright during landscape playback', async ({ page }) => {
    await page.goto('/mobile.html?rhythm=Rumba/Columbia/columbia_para_bailar_2');
    await expect(page.locator('#dual-mode-landscape-header')).toBeVisible();
    await page.locator('[data-action="toggle-play"]:visible').first().click();
    await expect(page.locator('.playhead-indicator')).toBeVisible();
    // Read the live grid in one browser task so a section change cannot detach the cells.
    const grid = await page.evaluate(() => {
        const measure = document.querySelector('.measure-container[data-measure-index="0"]');
        const names = measure.querySelectorAll('.track-name-mute');
        const cells = measure.querySelectorAll('[data-role="tubs-cell"][data-step-index="0"]');
        return {
            order: Array.from(names, el => el.textContent.trim()),
            opacity: Array.from(cells, cell => getComputedStyle(cell).opacity),
            rowOpacity: Array.from(names, el => getComputedStyle(el.closest('.group')).opacity),
            iconOpacity: [...new Set(Array.from(measure.querySelectorAll('.cell-symbol-img'),
                icon => getComputedStyle(icon).opacity))],
        };
    });
    expect(grid.order).toEqual(['Clave', 'Chekere', 'Cata', 'Guataca', 'Tumbadora', 'Conga', 'Quinto']);
    expect(grid.opacity).toEqual(Array(7).fill('1'));
    expect(grid.rowOpacity).toEqual(Array(7).fill('1'));
    expect(grid.iconOpacity).toEqual(['1']);
});

test('landscape header rhythm name opens the browser in one step', async ({ page }) => {
    await page.goto('/mobile.html');

    const trigger = page.locator('#dual-mode-landscape-header [data-action="load-rhythm"]:visible').first();
    await expect(trigger).toBeVisible();
    await trigger.click();

    await expect(page.getByRole('heading', { name: 'Load Rhythm' })).toBeVisible();
    await expect(page.locator('[data-action="back-to-menu"]:visible')).toHaveCount(0);
});

test('symbol icons keep the CSS cell-size thresholds', async ({ page }) => {
    // 16 steps at the Safari-like 734px landscape viewport => ~33.7px cells,
    // which must take the 24px icon branch (>=28 and <36) exactly as the
    // former JS mapping did. The size comes from a @container rule on the
    // symbol wrapper; no re-render or measurement is involved.
    await page.goto('/mobile.html?rhythm=' + encodeURIComponent('Batà/Olokun/olokun_-_llamada_y_base'));
    await expect(page.locator('#dual-mode-landscape-header')).toBeVisible({ timeout: 15000 });

    const sample = await page.evaluate(() => {
        const img = document.querySelector('[data-role="tubs-cell"] img');
        if (!img) return null;
        const cell = img.closest('[data-role="tubs-cell"]');
        return {
            cell: cell.getBoundingClientRect().width,
            icon: img.getBoundingClientRect().width
        };
    });
    expect(sample).not.toBeNull();
    expect(sample.cell).toBeGreaterThanOrEqual(28);
    expect(sample.cell).toBeLessThan(36);
    expect(sample.icon).toBe(24);
});

test('swipe on the landscape header navigates to the next section', async ({ page }) => {
    await page.goto('/mobile.html?rhythm=' + encodeURIComponent('Batà/Olokun/olokun_-_llamada_-_base_-_1_conversacion'));

    const header = page.locator('#dual-mode-landscape-header');
    await expect(header).toBeVisible({ timeout: 15000 });

    const activeSectionId = () => page.evaluate(async () => {
        const { state } = await import('/js/store.js');
        return state.activeSectionId;
    });
    const before = await activeSectionId();

    // Positive control for the header-scoped swipe: a leftward gesture that
    // starts on the header must still advance to the next section.
    await page.evaluate(() => {
        const el = document.getElementById('dual-mode-landscape-header');
        const rect = el.getBoundingClientRect();
        const y = rect.top + rect.height / 2;
        const makeTouch = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
        const startX = rect.right - 20;
        const endX = rect.left + 20;
        el.dispatchEvent(new TouchEvent('touchstart', {
            bubbles: true, cancelable: true,
            touches: [makeTouch(startX)], changedTouches: [makeTouch(startX)]
        }));
        el.dispatchEvent(new TouchEvent('touchend', {
            bubbles: true, cancelable: true,
            touches: [], changedTouches: [makeTouch(endX)]
        }));
    });

    await expect.poll(activeSectionId).not.toBe(before);
});

test('Columbia para bailar 2 updates both orientations without replacing the playing grid', async ({ page }) => {
    await page.goto('/mobile.html?rhythm=Rumba/Columbia/columbia_para_bailar_2');
    await expect(page.locator('#dual-mode-landscape-header')).toBeVisible();
    await page.evaluate(async () => {
        window.study = {
            ...await import('/js/store.js'),
            ...await import('/js/services/audioEngine.js'),
            ...await import('/js/services/sequencer.js'),
        };
    });
    await page.evaluate(() => {
        const { playback, togglePlay } = window.study;
        playback.currentMeasureIndex = 1;
        playback.currentStep = 20;
        togglePlay();
        window.playingGrid = document.getElementById('tubs-scroll-container');
    });
    await expect(page.locator('#dual-mode-landscape-header')).toContainText('Respuesta');
    await expect(page.locator('.measure-container')).toHaveCount(3);
    await expect(page.locator('.playhead-indicator')).toBeVisible();
    await expect(page.locator('#dual-mode-rep-count-portrait').locator('xpath=../..')).toContainText('Respuesta');
    expect(await page.evaluate(() => window.playingGrid.isConnected)).toBe(true);
});

for (const [rhythm, steps] of [['soy_rumbata', 24], ['columbia_para_bailar', 12], ['columbia_para_bailar_2', 24]]) {
    test(`Columbia recordings and studies show four beats on mobile in ${rhythm}`, async ({ page }) => {
        await page.goto(`/mobile.html?rhythm=Rumba/Columbia/${rhythm}`);
        const measure = page.locator('.measure-container').first();
        await expect(measure.locator(`[data-step-marker="${steps - 1}"]`)).toBeInViewport({ ratio: 1 });
        const strong = measure.locator('[data-role="tubs-cell"][data-track-index="0"][class*="bg-indigo-500/20"]');
        await expect(strong).toHaveCount(4);
        expect(await strong.evaluateAll(cells => cells.map(c => Number(c.dataset.stepIndex) + 1)))
            .toEqual(steps === 12 ? [1, 4, 7, 10] : [1, 7, 13, 19]);
        await expect(page.locator('[data-role="countin-value"][data-countin-idle="4"]')).toHaveCount(2);
    });
}
