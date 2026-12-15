/*
  js/store/stateSelectors.js
  Pure functions for querying state (read-only).
  These selectors derive computed values without mutating state.
*/

import { getTrackGroupCount } from '../utils/gridUtils.js';
import { STROKE_PALETTE } from '../constants.js';

/**
 * Get the active section from state
 * @param {object} state - Application state
 * @returns {object|null} Active section or null
 */
export const getActiveSection = (state) => {
    if (!state.toque || !state.toque.sections) return null;
    return state.toque.sections.find(s => s.id === state.activeSectionId) || null;
};

/**
 * Get a specific measure from the active section
 * @param {object} state - Application state
 * @param {number} measureIdx - Measure index
 * @returns {object|null} Measure or null
 */
export const getMeasure = (state, measureIdx) => {
    const section = getActiveSection(state);
    if (!section || !section.measures) return null;
    return section.measures[measureIdx] || null;
};

/**
 * Get a specific track from the active section
 * @param {object} state - Application state
 * @param {number} trackIdx - Track index
 * @param {number} measureIdx - Measure index (default 0)
 * @returns {object|null} Track or null
 */
export const getTrack = (state, trackIdx, measureIdx = 0) => {
    const measure = getMeasure(state, measureIdx);
    if (!measure || !measure.tracks) return null;
    return measure.tracks[trackIdx] || null;
};

/**
 * Get mix settings for an instrument
 * @param {object} state - Application state
 * @param {string} instrumentSymbol - Instrument symbol
 * @returns {object} Mix settings with defaults
 */
export const getMixSettings = (state, instrumentSymbol) => {
    if (state.mix && state.mix[instrumentSymbol]) {
        return state.mix[instrumentSymbol];
    }
    return { volume: 1.0, muted: false, lastVolume: 1.0 };
};

/**
 * Get the effective volume (0-1) for an instrument from the mix.
 * Single source of truth for all volume slider UI.
 * @param {object} state - Application state
 * @param {string} instrumentSymbol - Instrument symbol
 * @returns {number} Volume 0.0-1.0
 */
export const getMixVolume = (state, instrumentSymbol) => {
    if (state.mix && state.mix[instrumentSymbol]) {
        return state.mix[instrumentSymbol].volume;
    }
    return 1.0;
};

/**
 * Get the muted flag for an instrument from the mix.
 * Single source of truth for "is this instrument muted".
 * Volume 0 implies muted, so this also returns true when volume is 0.
 * @param {object} state - Application state
 * @param {string} instrumentSymbol - Instrument symbol
 * @returns {boolean} True if muted (explicitly or by volume=0)
 */
export const isInstrumentMuted = (state, instrumentSymbol) => {
    if (state.mix && state.mix[instrumentSymbol]) {
        const mix = state.mix[instrumentSymbol];
        return mix.muted === true || mix.volume === 0;
    }
    return false;
};

/**
 * Get instrument definition from cache
 * @param {object} state - Application state
 * @param {string} instrumentSymbol - Instrument symbol
 * @returns {object|null} Instrument definition or null
 */
export const getInstrumentDefinition = (state, instrumentSymbol) => {
    return state.instrumentDefinitions[instrumentSymbol] || null;
};

/**
 * Check if rhythm can be shared via URL
 * @param {object} state - Application state
 * @returns {boolean} True if shareable
 */
export const isRhythmShareable = (state) => {
    return state.rhythmSource === 'repo' && !!state.currentRhythmId;
};

/**
 * Get the effective BPM for a section (section override or global)
 * @param {object} state - Application state
 * @param {object} section - Section object (optional, uses active section if not provided)
 * @returns {number} Effective BPM
 */
export const getEffectiveBpm = (state, section = null) => {
    const sec = section || getActiveSection(state);
    if (!sec || !state.toque) return 120;
    return sec.bpm ?? state.toque.globalBpm;
};

/**
 * Get all unique instruments in the current rhythm
 * @param {object} state - Application state
 * @returns {string[]} Array of unique instrument symbols
 */
export const getUniqueInstruments = (state) => {
    if (!state.toque || !state.toque.sections) return [];

    const instruments = new Set();
    state.toque.sections.forEach(section => {
        section.measures.forEach(measure => {
            measure.tracks.forEach(track => {
                instruments.add(track.instrument);
            });
        });
    });
    return Array.from(instruments);
};

/**
 * Check if BataExplorer is open
 * @param {object} state - Application state
 * @returns {boolean} True if open
 */
export const isBataExplorerOpen = (state) => {
    return state.uiState?.bataExplorer?.isOpen || false;
};

/**
 * Get BataExplorer metadata
 * @param {object} state - Application state
 * @returns {object|null} Metadata or null
 */
export const getBataMetadata = (state) => {
    return state.uiState?.bataExplorer?.metadata || null;
};

/**
 * Get the explorer metadata for a specific rhythm
 * @param {object} state - Application state
 * @param {string} rhythmId - Rhythm ID
 * @returns {object|null} Rhythm metadata from explorer or null
 */
export const getExplorerRhythmMeta = (state, rhythmId) => {
    const metadata = getBataMetadata(state);
    if (!metadata || !metadata.toques) return null;
    return metadata.toques[rhythmId] || null;
};

/**
 * Check if an instrument definition is loaded
 * @param {object} state - Application state
 * @param {string} instrumentSymbol - Instrument symbol
 * @returns {boolean} True if loaded
 */
export const isInstrumentLoaded = (state, instrumentSymbol) => {
    return !!state.instrumentDefinitions[instrumentSymbol];
};

/**
 * Get valid strokes for an instrument
 * @param {object} state - Application state
 * @param {string} instrumentSymbol - Instrument symbol
 * @returns {string[]} Array of valid stroke letters
 */
export const getValidStrokes = (state, instrumentSymbol) => {
    const def = getInstrumentDefinition(state, instrumentSymbol);
    if (!def || !def.sounds) return [];
    return def.sounds.map(s => s.letter.toUpperCase());
};

/**
 * Build the palette dynamically from loaded instrument definitions.
 * Returns only the strokes (sounds) that exist in the current rhythm's instruments.
 * Always includes Rest as the first entry.
 * Falls back to the full STROKE_PALETTE when no instruments are loaded.
 * @param {object} state - Application state
 * @returns {Array<{type: string, label: string, svg: string}>}
 */
export const getPaletteFromInstruments = (state) => {
    if (!state.instrumentDefinitions || Object.keys(state.instrumentDefinitions).length === 0) {
        return STROKE_PALETTE;
    }

    const seen = new Set();
    const palette = [{ type: ' ', label: 'Rest', svg: 'rest.svg' }];
    seen.add(' ');

    for (const def of Object.values(state.instrumentDefinitions)) {
        if (!def || !def.sounds) continue;
        for (const sound of def.sounds) {
            const letter = sound.letter;
            if (!seen.has(letter)) {
                seen.add(letter);
                palette.push({
                    type: letter,
                    label: sound.name,
                    svg: `${sound.name.toLowerCase()}.svg`
                });
            }
        }
    }

    return palette;
};

/**
 * Snap a raw step index to the nearest grid-aligned position.
 * Centralizes the snap-to-grid calculation (Pattern B — was duplicated 3×).
 * 
 * @param {number} rawStepIdx - Raw step index from user input
 * @param {object} track - Track object (needs .trackSteps, .snapToGrid)
 * @param {object} section - Section object (needs .steps, .subdivision)
 * @returns {number} Snapped step index
 */
export const snapStepIndex = (rawStepIdx, track, section) => {
    if (!track.snapToGrid) return rawStepIdx;
    const divisor = getTrackGroupCount(track, section);
    const groupSize = section.steps / divisor;
    let snapped = Math.floor(rawStepIdx / groupSize) * groupSize;
    if (snapped >= section.steps) snapped = section.steps - groupSize;
    return snapped;
};

/**
 * Format a rhythm ID into a human-readable display name.
 * Centralizes the name formatting logic (Pattern L — was duplicated 2×).
 * 
 * @param {string} rhythmId - Rhythm ID like "bata/oru_seco/chachalokuafun"
 * @returns {string} Formatted name like "Chachalokuafun"
 */
export const formatRhythmName = (rhythmId) => {
    if (!rhythmId) return 'Rhythm';
    return rhythmId.split('/').pop().replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
};

/**
 * Build the share URL for the current rhythm.
 * Centralizes URL construction (Pattern E — was duplicated 2×).
 * 
 * @param {object} state - Application state
 * @returns {string|null} Share URL or null if not shareable
 */
export const getShareUrl = (state) => {
    if (!isRhythmShareable(state)) return null;
    const baseUrl = window.location.origin + window.location.pathname.replace(/\/[^/]*$/, '/');
    return `${baseUrl}?rhythm=${encodeURIComponent(state.currentRhythmId)}`;
};

/**
 * Convenience: get a track at a specific cell (track + measure index).
 * Avoids the repeated pattern of section.measures[m].tracks[t].
 * 
 * @param {object} state - Application state
 * @param {number} trackIdx - Track index
 * @param {number} measureIdx - Measure index (default 0)
 * @returns {object|null} Track or null
 */
export const getTrackAtCell = (state, trackIdx, measureIdx = 0) => {
    const section = getActiveSection(state);
    if (!section) return null;
    const measure = section.measures?.[measureIdx];
    if (!measure) return null;
    return measure.tracks?.[trackIdx] || null;
};

