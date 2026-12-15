/**
 * js/ui/renderer.js
 * 
 * Core rendering engine — subscribes to event bus events and delegates
 * layout rendering to the active view via the view provider.
 * 
 * Playback visualization (updateVisualStep, scrollToMeasure) has been
 * extracted to playheadUtils.js to allow views to import them directly
 * without circular dependencies.
 */

import { state, playback } from '../store.js';
import { getActiveSection } from '../store/stateSelectors.js';
import { TubsGrid } from '../components/tubsGrid.js';
import { updatePlaybackSection } from './playbackSection.js';
import { MobileLayout } from './mobile/standard/layout.js';
import { DesktopLayout } from './desktop/layout.js';
import { eventBus } from '../services/eventBus.js';
import { updateVisualStep, scrollToMeasure, updateCountInUi } from './playheadUtils.js';

// Re-export playhead utilities for backward compatibility
export { updateVisualStep, scrollToMeasure };

// ─── View Provider ──────────────────────────────────────────────────────────
// Set at runtime by app.js after views are registered.
// Avoids circular dependency (renderer → viewManager → views → renderer).
let _viewProvider = null;

/**
 * Set the view provider (viewManager). Called by app.js after views are registered.
 * @param {object} provider - Object with getActiveView() method
 */
export const setViewProvider = (provider) => {
  _viewProvider = provider;
};

const root = document.getElementById('root');

// ─── Event Bus Subscriptions ────────────────────────────────────────────────

// ─── Transport Stream Reconciliation ────────────────────────────────────────
// The sequencer emits ordered 'transport' facts and NEVER emits 'render'
// during playback (contract: docs/requirements/playback-events.md).
// Section transitions are reconciled here from payload.sectionId: when it
// differs from the section currently on screen, a structural rebuild runs
// synchronously BEFORE the view draws the playhead — so a rebuild can never
// wipe a freshly drawn highlight. Same-section repetition wraps never rebuild.
let lastRenderedSectionId = null;
let pendingFrame = null;
let latestStep = null;
let measureChanged = false;

const syncRenderedSectionId = () => {
  lastRenderedSectionId = state.activeSectionId || null;
};

eventBus.on('render', () => {
  if (pendingFrame !== null) cancelAnimationFrame(pendingFrame);
  pendingFrame = latestStep = null;
  measureChanged = false;
  renderApp();
  // Any full render (user action, stop, rhythm load, boot) repaints from the
  // current state — re-sync the cache so the next transport event compares
  // against fresh DOM.
  syncRenderedSectionId();
});

eventBus.on('grid-refresh', () => refreshGrid());

eventBus.on('scroll-to-measure', ({ measure }) => scrollToMeasure(measure));

const paintStep = (payload) => {
  const view = _viewProvider?.getActiveView();
  if (lastRenderedSectionId === null) syncRenderedSectionId();
  if (payload.sectionId !== lastRenderedSectionId) {
    // A user navigation may have overtaken an already queued step.
    if (payload.sectionId !== state.activeSectionId) return;
    if (!updatePlaybackSection(root, view)) renderApp();
    syncRenderedSectionId();
    measureChanged = true;
  }

  const boundary = measureChanged || payload.step === 0;
  measureChanged = false;
  if (view?.onTransport) {
    view.onTransport({ ...payload, boundary });
  } else {
    updateVisualStep(payload.step, payload.measure);
    if (boundary) scrollToMeasure(payload.measure);
  }
};

eventBus.on('transport', (payload) => {
  if (payload.phase === 'countin') {
    updateCountInUi(payload);
    return;
  }
  // Untimed updates (e.g. a manual position preview) are synchronous.
  if (payload.time == null) {
    paintStep(payload);
    return;
  }

  // Keep the ordered stream intact for listeners, but spend at most one
  // paint per frame. Carry boundary work forward even when step 0 is stale.
  measureChanged ||= payload.step === 0;
  latestStep = payload;
  if (pendingFrame !== null) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = null;
    const step = latestStep;
    latestStep = null;
    if (state.isPlaying) paintStep(step);
  });
});

// ─── Rendering ──────────────────────────────────────────────────────────────

export const renderApp = () => {
  // Capture focus state before rendering
  const activeElement = document.activeElement;
  let focusId = null;
  let selectionStart = 0;
  let selectionEnd = 0;

  if (activeElement && (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA') && root.contains(activeElement)) {
    focusId = activeElement.id;
    selectionStart = activeElement.selectionStart;
    selectionEnd = activeElement.selectionEnd;
  }

  if (!state.toque) {
    root.innerHTML = '<div class="flex h-full items-center justify-center text-gray-500">Loading Rhythm...</div>';
    return;
  }

  // Save scroll position before re-render
  const scrollContainerBefore = document.getElementById('tubs-scroll-container');
  const savedScrollTop = scrollContainerBefore ? scrollContainerBefore.scrollTop : 0;
  const savedScrollLeft = scrollContainerBefore ? scrollContainerBefore.scrollLeft : 0;

  // Delegate to active view's layout, with fallback for early boot
  const view = _viewProvider?.getActiveView();
  if (view) {
    root.innerHTML = view.layout();
  } else if (window.IS_MOBILE_VIEW) {
    root.innerHTML = MobileLayout();
  } else {
    root.innerHTML = DesktopLayout();
  }

  // Restore scroll position after re-render
  const scrollContainerAfter = document.getElementById('tubs-scroll-container');
  if (scrollContainerAfter && (savedScrollTop > 0 || savedScrollLeft > 0)) {
    scrollContainerAfter.scrollTop = savedScrollTop;
    scrollContainerAfter.scrollLeft = savedScrollLeft;
  }

  // Restore focus if applicable
  if (focusId) {
    const newActiveElement = document.getElementById(focusId);
    if (newActiveElement) {
      newActiveElement.focus();
      if (typeof newActiveElement.setSelectionRange === 'function') {
        try {
          newActiveElement.setSelectionRange(selectionStart, selectionEnd);
        } catch (e) {
          // Ignore errors for inputs that don't support selection (e.g. number)
        }
      }
    }
  }

  // Render static playhead when not playing
  if (!state.isPlaying && state.currentStep >= 0) {
    setTimeout(() => {
      updateVisualStep(state.currentStep, playback.currentMeasureIndex);
    }, 0);
  }

  // Call onRender hook if the active view defines it
  // Use requestAnimationFrame so the DOM is painted before the hook runs
  if (view && view.onRender) {
    requestAnimationFrame(() => view.onRender());
  }
};

export const refreshGrid = () => {
  const activeSection = getActiveSection(state) || state.toque.sections[0];
  const container = document.getElementById('grid-container');
  const isMobile = window.IS_MOBILE_VIEW;

  if (container) {
    // Save scroll position
    const scrollContainer = document.getElementById('tubs-scroll-container');
    const scrollTop = scrollContainer ? scrollContainer.scrollTop : 0;
    const scrollLeft = scrollContainer ? scrollContainer.scrollLeft : 0;

    container.innerHTML = TubsGrid({
      section: activeSection,
      globalBpm: Math.round(playback.currentPlayheadBpm),
      currentStep: state.currentStep,
      selectedStroke: state.selectedStroke,
      uiState: state.uiState,
      readOnly: isMobile,
      isMobile: isMobile,
      instrumentDefinitions: state.instrumentDefinitions,
      isPlaying: state.isPlaying
    });

    // Restore scroll position
    const newScrollContainer = document.getElementById('tubs-scroll-container');
    if (newScrollContainer) {
      newScrollContainer.scrollTop = scrollTop;
      newScrollContainer.scrollLeft = scrollLeft;
    }

    // Render static playhead when not playing
    if (!state.isPlaying && state.currentStep >= 0) {
      setTimeout(() => {
        updateVisualStep(state.currentStep, playback.currentMeasureIndex);
      }, 0);
    }
  }
};