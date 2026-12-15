/**
 * js/views/mobileGridView.js
 * 
 * View definition for the mobile "Classic Grid" view.
 * Wraps the existing mobile layout and events into the view interface.
 */

import { MobileLayout } from '../ui/mobile/standard/layout.js';
import { setupMobileEvents } from '../events/mobileEvents.js';
import { updateVisualStep, scrollToMeasure, updateBpmUi, updateVolumeUi } from '../ui/playheadUtils.js';

export const mobileGridView = {
    id: 'mobile-grid',
    name: 'Classic Grid',

    /** Returns the full mobile layout HTML */
    layout: MobileLayout,

    /** Sets up mobile-specific event listeners */
    setupEvents: setupMobileEvents,

    /** Handle transport stream updates (phase 'playing') */
    onTransport({ phase, step, measure, rep, boundary }) {
        if (phase !== 'playing') return;
        updateVisualStep(step, measure);
        const repEl = document.getElementById('header-rep-count');
        if (repEl && repEl.textContent !== String(rep)) repEl.textContent = rep;
        if (boundary) {
            scrollToMeasure(measure);
            updateBpmUi();
            updateVolumeUi();
        }
    }
};
