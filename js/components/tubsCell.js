/**
 * js/components/tubsCell.js
 *
 * Render a grid cell with its stroke, dynamics and editing feedback.
 */

import { StrokeType } from '../types.js';
import { getCellBackgroundClass, getGuideNumber, getGuideNumberSize } from '../utils/gridUtils.js';

/**
 * Renders a single cell in the TUBS grid with elastic step support
 * @param {Object} params - Cell parameters
 * @param {string} params.stroke - The stroke type
 * @param {number} params.currentGlobalStep - The global playhead step (-1 if not playing)
 * @param {boolean} params.isValid - Whether the stroke is valid for this instrument
 * @param {number} params.trackIndex - Track index
 * @param {number} params.stepIndex - Step index within this track's pattern
 * @param {number} params.measureIndex - Measure index
 * @param {Object} params.instrumentDef - Instrument definition
 * @param {number} params.trackSteps - Number of steps for this track
 * @param {number} params.gridSteps - Global grid step count
 * @param {boolean} params.isPlaying - Whether playback is active
 * @param {string} params.selectedStroke - Currently selected stroke type for cursor
 */
export const TubsCell = ({
  stroke,
  dynamic = '-',
  currentGlobalStep = -1,
  isValid = true,
  trackIndex,
  stepIndex,
  measureIndex,
  instrumentDef,
  divisor, // Visual subdivision divisor
  gridSteps,
  isPlaying = false,
  isSnapOn = false, // If true, disable individual cell hover
  selectedStroke = StrokeType.Open // Currently selected stroke for cursor display
}) => {
  // Rhythmic background color (visual grouping)
  const rhythmicBg = getCellBackgroundClass(stepIndex, gridSteps, divisor);

  const isRest = stroke === StrokeType.None;

  // Determine Border Logic for Visual Grouping
  let borderClass = 'border-r border-gray-600'; // Default

  if (divisor) {
    const groupSize = gridSteps / divisor;
    // Only draw right border if it's the end of a group
    // Float precision safety
    const nextIndex = stepIndex + 1;
    const isGroupEnd = Math.abs((nextIndex % groupSize)) < 0.001 || Math.abs((nextIndex % groupSize) - groupSize) < 0.001;

    if (!isGroupEnd) {
      borderClass = 'border-r-0'; // Hide internal borders
      // Optional: Add very subtle separator?
      // borderClass = 'border-r border-gray-800/30'; 
    }
  }

  // Base classes
  const baseClasses = `flex items-center justify-center select-none transition-all duration-75 relative ${borderClass}`;

  // First cell gets left border too
  const borderLeft = stepIndex === 0 ? 'border-l border-gray-600' : '';

  // The selected stroke affects the editing cursor, not the scored cell's opacity.
  const invalidClass = !isValid ? 'stroke-invalid' : '';

  // Hover class - more visible highlight when editing
  // If Snap is ON, individual cells should NOT light up (the group handles it)
  const hoverClass = isValid && !isPlaying && !isSnapOn ? "hover:bg-cyan-500/30 hover:ring-1 hover:ring-cyan-400/50" : "";

  // Leave rests empty during playback. Hidden guide numbers and empty
  // symbol containers otherwise multiply layout work across the whole grid.
  const guide = isRest && !isPlaying ? `
      <div class="absolute inset-0 flex items-center justify-center pointer-events-none select-none opacity-30">
        <span class="${getGuideNumberSize(gridSteps)} font-bold text-slate-400">${getGuideNumber(stepIndex, gridSteps, divisor)}</span>
      </div>` : '';

  // Data attributes for event delegation
  return `
    <button 
      class="${baseClasses} ${borderLeft} ${rhythmicBg} ${invalidClass} ${hoverClass}"
      style="width: var(--cell-size, 40px); height: var(--cell-size, 40px);"
      data-role="tubs-cell"
      data-track-index="${trackIndex}"
      data-step-index="${stepIndex}"
      data-measure-index="${measureIndex || 0}"
      data-stroke="${stroke}"
      data-dynamic="${dynamic}"
      title="${!isValid ? "Stroke not allowed for this instrument" : ""}"
    >
      ${isRest ? guide : `
      <div
        class="cell-symbol absolute top-0 left-0 h-full flex items-center justify-center pointer-events-none"
        style="width: var(--cell-size, 40px);"
      >
        ${(() => {
      // Reserve dimming for muted tracks. Quiet notes use smaller symbols.
      let dynClasses = '';
      let dynStyle = '';
      if (dynamic === 'g') dynClasses = 'scale-50';
      else if (dynamic === 's') dynClasses = 'scale-75';
      else if (dynamic === 'l') {
        dynClasses = 'scale-[1.2] brightness-110';
        dynStyle = 'filter: drop-shadow(0 0 6px rgba(251,146,60,1)) drop-shadow(0 0 10px rgba(251,146,60,0.8));';
      }
      else if (dynamic === 'a') {
        dynClasses = 'scale-[1.4] brightness-125';
        dynStyle = 'filter: drop-shadow(0 0 8px rgba(239,68,68,1)) drop-shadow(0 0 15px rgba(239,68,68,1));';
      }

      // Try to find SVG in instrument definition
      if (instrumentDef && instrumentDef.sounds) {
        const soundDef = instrumentDef.sounds.find(s => s.letter === stroke);
        const iconFile = soundDef?.svg || (soundDef?.name ? `${soundDef.name.toLowerCase()}.svg` : null);
        if (iconFile) {
          // Wrap in a span that handles the dynamic scaling/glowing so the image itself isn't distorted
          return `<img src="data/assets/icons/${iconFile}?v=5" style="${dynStyle}" class="cell-symbol-img pointer-events-none select-none drop-shadow-md transition-all duration-200 ${dynClasses}" alt="${stroke}${dynamic !== '-' ? dynamic : ''}" />`;
        }
      }

      // Fallback to plain text (white) - log error for missing SVG
      console.error(`Missing SVG for stroke "${stroke}" in instrument "${instrumentDef?.symbol || 'unknown'}"`);
      return `<span class="font-bold text-white rounded px-1">${stroke}</span>`;
    })()}
      </div>`}
    </button>
  `;
};
