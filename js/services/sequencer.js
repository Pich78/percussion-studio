/**
 * js/services/sequencer.js
 * 
 * PRECISION SCHEDULER using Web Audio API timing.
 * Implements look-ahead scheduling pattern for sample-accurate playback.
 * 
 * Key concepts:
 * - scheduleAheadTime: How far ahead to schedule notes (100ms)
 * - lookahead: How often to check for notes to schedule (25ms)
 * - Notes are scheduled using audioContext.currentTime (sample-accurate)
 * - setTimeout only controls WHEN to check, not WHEN to play
 * 
 * REFACTORED: State mutations flow through commit(), advanceStep() is pure,
 * DOM manipulation removed (renderer handles all visual updates).
 *
 * TRANSPORT STREAM: the scheduler never emits 'render'. All playback-driven
 * UI updates flow exclusively through ordered 'transport' events
 * (phase 'countin' / 'playing') consumed by the renderer — which owns
 * structural reconciliation on section transitions. See
 * docs/requirements/playback-events.md for the contract.
 */

import { state, playback, commit } from '../store.js';
import { audioEngine } from './audioEngine.js';
import { eventBus } from './eventBus.js';
import { trackMixer } from './trackMixer.js';

// Scheduling constants
const SCHEDULE_AHEAD_TIME = 0.1;  // Schedule notes 100ms ahead (seconds)
const LOOKAHEAD = 25.0;           // Check every 25ms (milliseconds)

/**
 * Play a synthesized click sound at a specific time.
 * Uses a short sine wave burst for a clean metronome sound.
 * @param {number} time - Absolute AudioContext time to play
 * @param {boolean} isAccent - If true, plays louder/higher pitch (first beat)
 */
const playCountInClick = (time, isAccent = false) => {
    const ctx = audioEngine.ctx;
    if (!ctx) return;

    // Create oscillator for click tone
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    // Accent beat is higher pitch and louder
    osc.frequency.value = isAccent ? 1200 : 800;
    osc.type = 'sine';

    // Very short envelope for a "click" sound
    const clickDuration = 0.03;
    gain.gain.setValueAtTime(isAccent ? 0.5 : 0.3, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + clickDuration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(time);
    osc.stop(time + clickDuration);
};

/**
 * Get the number of count-in beats for a section's subdivision.
 * @param {object} [section] - Section that will start playing
 * @returns {number} 4 for 4/4 time, 6 for 6/8 or 12/8 time
 */
const getCountInBeats = (section) => {
    const subdivision = section?.subdivision || 4;
    // 3 = triplet feel (6/8, 12/8) → 6 beats (two groups of 3)
    // 4 = straight feel (4/4) → 4 beats
    return subdivision === 3 ? 6 : 4;
};

/**
 * Get the duration of one count-in beat (one quarter note)
 * @param {number} bpm - Current BPM
 * @param {number} subdivision - Steps per beat
 * @returns {number} Beat duration in seconds
 */
const getCountInBeatDuration = (bpm, subdivision) => {
    // For subdivision 4: one beat = 4 steps
    // For subdivision 3: one beat = 3 steps (one "pulse" in 6/8)
    const stepDuration = getStepDuration(bpm, subdivision);
    return stepDuration * subdivision;
};

// Keep decoded samples on Web Audio's clock through a slow layout, without
// moving the transport (or committing a section choice) that far ahead.
const AUDIO_LOOKAHEAD = 0.9;
let transportGeneration = 0;
let bufferedSteps = new Map();

const cancelBufferedNotes = () => {
    for (const notes of bufferedSteps.values()) {
        for (const { source } of notes.values()) source.stop();
    }
    bufferedSteps.clear();
};

/**
 * Claim matching notes from the last pass so they never sound twice.
 * Only notes beyond the regular transport window go into the next buffer.
 * Unclaimed sources are cancelled after each pass (edits, mute, solo, BPM).
 */
const scheduleStep = (measure, step, time, nextBuffer = null) => {
    const pending = bufferedSteps.get(time);
    const queued = nextBuffer && new Map();

    measure?.tracks.forEach((track, index) => {
        if (trackMixer.isTrackEffectivelyMuted(index, track)) return;
        const { instrument } = track;
        const stroke = track.strokes[step];
        if (!stroke || stroke === ' ') return;
        const dynamic = track.dynamics?.[step] ?? '-';
        const note = pending?.get(track);
        if (note && note.stroke === stroke &&
            note.instrument === instrument && note.dynamic === dynamic) {
            pending.delete(track);
            queued?.set(track, note);
            return;
        }
        // Batá emulation has no single cancellable source.
        if (queued && !audioEngine.buffers[instrument]?.[stroke]) return;
        const source = audioEngine.playStroke(instrument, stroke, time, dynamic);
        if (queued && source) queued.set(track, { source, instrument, stroke, dynamic });
    });

    if (queued?.size) nextBuffer.set(time, queued);
};

/**
 * Calculate the duration of one step at the current BPM
 * @param {number} bpm - Current BPM
 * @param {number} subdivision - Steps per beat (4 for 16ths in 4/4, 3 for triplets)
 * @returns {number} Step duration in seconds
 */
const getStepDuration = (bpm, subdivision) => {
    const secondsPerBeat = 60.0 / bpm;
    return secondsPerBeat / subdivision;
};

// Section play state types
const SectionPlayState = Object.freeze({
    SKIP: 'SKIP',       // Section marked as skip
    PLAYED: 'PLAYED',   // "play once" section already played
    PLAY_ONCE: 'PLAY_ONCE', // "play once" section, not yet played
    ADLIB: 'ADLIB',     // Repeat forever
    LOOP: 'LOOP'        // Normal loop mode
});

/**
 * Get the play state of a section.
 * Returns a meaningful identifier instead of magic numbers.
 * @param {object} section - Section object
 * @returns {object} { type: string, repetitions: number }
 */
const getSectionPlayState = (section, resolveRandom = true) => {
    const playMode = section.playMode || 'loop';
    const reps = section.repetitions || 1;
    
    // Skip: never play
    if (section.skip) {
        return { type: SectionPlayState.SKIP, repetitions: 0, id: section.id };
    }
    
    // Adlib: repeat forever
    if (playMode === 'adlib') {
        return { type: SectionPlayState.ADLIB, repetitions: -1, id: section.id };
    }
    
    // Once: play once, then skip for rest of session
    if (playMode === 'once') {
        if (section._playedOnce) {
            return { type: SectionPlayState.PLAYED, repetitions: 0, id: section.id };
        }
        return { type: SectionPlayState.PLAY_ONCE, repetitions: 1, id: section.id };
    }
    
    // Loop mode (default): use repetitions value
    if (section.randomRepetitions && reps > 1) {
        return { type: SectionPlayState.LOOP, repetitions: resolveRandom ? Math.floor(Math.random() * reps) + 1 : null, id: section.id };
    }
    return { type: SectionPlayState.LOOP, repetitions: reps, id: section.id };
};

/**
 * Select the next playable section.
 * Handles skipping SKIP/PLAYED sections and resets if all sections exhausted.
 * @param {number} currentIndex - Current section index
 * @param {object[]} sections - Array of all sections
 * @returns {object} { nextIndex, nextSection, needsReset: boolean }
 */
const selectNextSection = (currentIndex, sections) => {
    const length = sections.length;
    let searchIndex = (currentIndex + 1) % length;
    let attempts = 0;
    
    // First pass: try to find next playable section
    while (attempts < length) {
        const checkSection = sections[searchIndex];
        const playState = getSectionPlayState(checkSection, false);
        
        if (playState.type !== SectionPlayState.SKIP && 
            playState.type !== SectionPlayState.PLAYED) {
            // Found a playable section
            return { 
                nextIndex: searchIndex, 
                nextSection: checkSection, 
                needsReset: false 
            };
        }
        
        searchIndex = (searchIndex + 1) % length;
        attempts++;
    }
    
    // Second pass: all sections are SKIP or PLAYED
    // Reset _playedOnce flags and try again
    sections.forEach(s => {
        if (s._playedOnce) s._playedOnce = false;
    });
    
    // Now find first playable section after reset
    searchIndex = (currentIndex + 1) % length;
    attempts = 0;
    while (attempts < length) {
        const checkSection = sections[searchIndex];
        const playState = getSectionPlayState(checkSection, false);
        
        if (playState.type !== SectionPlayState.SKIP) {
            return { 
                nextIndex: searchIndex, 
                nextSection: checkSection, 
                needsReset: true 
            };
        }
        
        searchIndex = (searchIndex + 1) % length;
        attempts++;
    }
    
    // Should never reach here if at least one section is playable
    return { 
        nextIndex: 0, 
        nextSection: sections[0], 
        needsReset: false 
    };
};

/**
 * Compute the next step. Only the supplied score's play-once flags may
 * change. Preview uses private section records and never rolls random reps.
 * 
 * @param {object} toque - The current toque (rhythm) data
 * @param {object} pb - Snapshot of current playback state
 * @returns {object} Next state: { nextStep, nextMeasure, nextSectionId, nextBpm, 
 *                    nextRepetition, nextEffectiveRepetitions, sectionChanged, activeSec, tempoAccelerated }
 */
const computeNextStep = (toque, pb, preview = false) => {
    let sectionIndex = toque.sections.findIndex(s => s.id === pb.activeSectionId);
    if (sectionIndex === -1) sectionIndex = 0;
    let activeSec = toque.sections[sectionIndex];

    let nextStep = pb.currentStep + 1;
    let nextMeasure = pb.currentMeasureIndex;
    let nextSectionId = pb.activeSectionId;
    let nextBpm = pb.currentPlayheadBpm;
    let nextRepetition = pb.repetitionCounter;
    let nextEffectiveRepetitions = pb.effectiveRepetitions;
    let sectionChanged = false;
    let tempoAccelerated = false;

    // Resolve effective repetitions if not yet set (first entry into section)
    if (nextEffectiveRepetitions == null) {
        const playState = getSectionPlayState(activeSec, !preview);
        nextEffectiveRepetitions = playState.repetitions;
    }

    if (nextStep >= activeSec.steps) {
        // End of current measure - move to next measure or repeat
        nextMeasure += 1;

        if (nextMeasure >= activeSec.measures.length) {
            // The first pass of a random section is certain, the wrap is not.
            if (preview && nextEffectiveRepetitions == null) return null;
            // End of all measures - check repetitions against effective count
            // Adlib (-1) means infinite, always repeat
            if (nextEffectiveRepetitions === -1 || nextRepetition < nextEffectiveRepetitions) {
                nextRepetition += 1;
                nextStep = 0;
                nextMeasure = 0;

                // Apply tempo acceleration
                if (activeSec.tempoAcceleration && activeSec.tempoAcceleration !== 0) {
                    const multiplier = 1 + (activeSec.tempoAcceleration / 100);
                    nextBpm = nextBpm * multiplier;
                    tempoAccelerated = true;
                }
            } else {
                // Next Section - check if current section was "play once"
                const currentPlayState = getSectionPlayState(activeSec, false);
                if (currentPlayState.type === SectionPlayState.PLAY_ONCE) {
                    activeSec._playedOnce = true;
                }
                
                // Use selectNextSection to find next playable section
                const { nextSection } = selectNextSection(sectionIndex, toque.sections);

                nextSectionId = nextSection.id;
                nextRepetition = 1;
                nextMeasure = 0;
                nextStep = 0;
                activeSec = nextSection;
                sectionChanged = true;

                // Get play state for new section
                const nextPlayState = getSectionPlayState(nextSection, !preview);
                nextEffectiveRepetitions = nextPlayState.repetitions;

                if (!pb.userHasOverriddenBpm && nextSection.bpm !== undefined) {
                    nextBpm = nextSection.bpm;
                }
            }
        } else {
            // Move to next measure in same section
            nextStep = 0;
        }
    }

    return {
        nextStep, nextMeasure, nextSectionId, nextBpm,
        nextRepetition, nextEffectiveRepetitions, sectionChanged, activeSec, tempoAccelerated
    };
};

const advanceCursor = (cursor, result) => {
    cursor.currentStep = result.nextStep;
    cursor.currentMeasureIndex = result.nextMeasure;
    cursor.currentPlayheadBpm = result.nextBpm;
    cursor.repetitionCounter = result.nextRepetition;
    cursor.effectiveRepetitions = result.nextEffectiveRepetitions;
    cursor.activeSectionId = result.nextSectionId;
};

const applyStepResult = (result) => {
    advanceCursor(playback, result);
    commit('setCurrentStep', { step: result.nextStep });
    if (result.sectionChanged) commit('setActiveSectionId', { id: result.nextSectionId });
};

// Walk the same score and tempo rules as the transport. Time identifies a
// buffered step even if a short loop visits the same track and cell twice.
const bufferUpcomingAudio = (toque, section, now) => {
    const nextBuffer = new Map();
    const cursor = { ...playback };
    let score = toque;
    let time = cursor.nextNoteTime;
    // Bound the work even for very short loops with compounding acceleration.
    for (let i = 0; i < 64 && time < now + AUDIO_LOOKAHEAD; i++) {
        const measure = section.measures[cursor.currentMeasureIndex];
        scheduleStep(measure, cursor.currentStep, time, nextBuffer);
        time += getStepDuration(cursor.currentPlayheadBpm, section.subdivision || 4);
        if (time >= now + AUDIO_LOOKAHEAD) break;

        if (score === toque && cursor.currentStep + 1 >= section.steps &&
            cursor.currentMeasureIndex + 1 >= section.measures.length) {
            // Share the tracks (used as note keys), isolate _playedOnce.
            score = { sections: toque.sections.map(s => ({ ...s })) };
        }
        const result = computeNextStep(score, cursor, true);
        if (!result) break;
        advanceCursor(cursor, result);
        section = result.activeSec;
    }
    cancelBufferedNotes();
    bufferedSteps = nextBuffer;
};

/**
 * Main scheduler loop - the heart of precision timing.
 * 
 * This runs via setTimeout but does NOT trigger sounds directly.
 * Instead, it schedules sounds ahead of time using audioContext.currentTime.
 */
const scheduler = () => {
    if (!state.isPlaying) return;

    const currentTime = audioEngine.getCurrentTime();
    const currentToque = state.toque;

    let sectionIndex = currentToque.sections.findIndex(s => s.id === playback.activeSectionId);
    if (sectionIndex === -1) sectionIndex = 0;
    let activeSec = currentToque.sections[sectionIndex];

    // Schedule all notes that fall within the look-ahead window
    while (playback.nextNoteTime < currentTime + SCHEDULE_AHEAD_TIME) {
        const measure = activeSec.measures[playback.currentMeasureIndex];
        const stepDuration = getStepDuration(playback.currentPlayheadBpm, activeSec.subdivision || 4);
        scheduleStep(measure, playback.currentStep, playback.nextNoteTime);

        // Publish ordered facts. The renderer decides which frames to paint.
        const generation = transportGeneration;
        const fact = {
            phase: 'playing',
            time: playback.nextNoteTime,
            step: playback.currentStep,
            measure: playback.currentMeasureIndex,
            rep: playback.repetitionCounter,
            sectionId: activeSec.id,
            effectiveRepetitions: playback.effectiveRepetitions
        };
        setTimeout(() => {
            if (state.isPlaying && generation === transportGeneration) {
                eventBus.emit('transport', fact);
            }
        }, Math.max(0, (fact.time - currentTime) * 1000));

        // Advance to next step (pure computation + apply)
        const result = computeNextStep(currentToque, playback);
        applyStepResult(result);
        activeSec = result.activeSec;

        // Advance the note time
        playback.nextNoteTime += stepDuration;
    }

    const duration = getStepDuration(playback.currentPlayheadBpm, activeSec.subdivision || 4);
    if (duration < SCHEDULE_AHEAD_TIME) {
        bufferUpcomingAudio(currentToque, activeSec, currentTime);
    } else if (bufferedSteps.size) {
        cancelBufferedNotes();
    }

    playback.timeoutId = setTimeout(scheduler, LOOKAHEAD);
};

/**
 * Stop playback and reset state
 */
export const stopPlayback = () => {
    transportGeneration++;
    cancelBufferedNotes();
    clearTimeout(playback.timeoutId);
    playback.timeoutId = null;
    playback.currentStep = -1;
    playback.currentMeasureIndex = 0;
    playback.repetitionCounter = 1;
    playback.effectiveRepetitions = null;
    playback.nextNoteTime = 0;
    playback.isCountingIn = false;
    playback.countInStep = 0;

    // Reset _playedOnce on all sections
    if (state.toque && state.toque.sections) {
        state.toque.sections.forEach(s => {
            if (s._playedOnce) s._playedOnce = false;
        });
    }

    if (state.toque && state.toque.sections && state.toque.sections.length > 0) {
        const first = state.toque.sections[0];
        commit('resetPlayback', { sectionId: first.id });
        playback.activeSectionId = first.id;
        playback.userHasOverriddenBpm = false;
        playback.currentPlayheadBpm = first.bpm ?? state.toque.globalBpm;
    } else {
        commit('setPlaying', { isPlaying: false });
        commit('setCurrentStep', { step: -1 });
    }
    eventBus.emit('render');
};

/**
 * Toggle play/pause
 */
export const togglePlay = () => {
    if (state.isPlaying) {
        // Pause
        transportGeneration++;
        cancelBufferedNotes();
        commit('setPlaying', { isPlaying: false });
        playback.isCountingIn = false;
        clearTimeout(playback.timeoutId);
        playback.timeoutId = null;
        eventBus.emit('render');
    } else {
        // Play
        commit('setPlaying', { isPlaying: true });
        audioEngine.resume();

        // Initialize timing - start scheduling from "now"
        // Add a small buffer to ensure first note isn't in the past
        let startTime = audioEngine.getCurrentTime() + 0.05;

        // If stopped (step -1), start from beginning with count-in
        if (playback.currentStep < 0) {
            playback.currentStep = 0;
            playback.currentMeasureIndex = 0;
            // Resolve effective repetitions for the starting section
            const startSection = state.toque.sections.find(s => s.id === playback.activeSectionId) || state.toque.sections[0];
            const startPlayState = getSectionPlayState(startSection);
            playback.effectiveRepetitions = startPlayState.repetitions;
            // Don't set state.currentStep yet - scheduler will update it when the first note plays
            // This prevents the highlight from appearing before the music starts

            // Schedule count-in if enabled. The feel (4/4 vs 6/8) must match
            // the section that is about to play, not section 1 — the UI chip
            // already displays the active section's beat count.
            if (state.countInEnabled) {
                const countInSection = state.toque.sections.find(s => s.id === playback.activeSectionId)
                    || state.toque.sections[0];
                const subdivision = countInSection?.subdivision || 4;
                const bpm = playback.currentPlayheadBpm || countInSection?.bpm || state.toque.globalBpm;
                const countInBeats = getCountInBeats(countInSection);
                const beatDuration = getCountInBeatDuration(bpm, subdivision);

                // Update playback state for UI feedback
                playback.isCountingIn = true;
                playback.countInTotal = countInBeats;
                playback.countInStep = 0;

                // Schedule all count-in clicks
                let clickTime = startTime;
                for (let i = 0; i < countInBeats; i++) {
                    const isAccent = (subdivision === 3) ? (i % 3 === 0) : (i === 0);
                    playCountInClick(clickTime, isAccent);

                    // Schedule visual update for count-in beat
                    const beatIndex = i;
                    const timeUntilClick = (clickTime - audioEngine.getCurrentTime()) * 1000;
                    setTimeout(() => {
                        if (state.isPlaying && playback.isCountingIn) {
                            playback.countInStep = beatIndex + 1;
                            eventBus.emit('transport', {
                                phase: 'countin',
                                beat: beatIndex + 1,
                                total: countInBeats,
                                active: true
                            });
                        }
                    }, Math.max(0, timeUntilClick));

                    clickTime += beatDuration;
                }

                // Rhythm starts after count-in completes
                startTime = clickTime;

                // Schedule end of count-in phase
                const countInDuration = countInBeats * beatDuration * 1000;
                setTimeout(() => {
                    if (state.isPlaying && playback.isCountingIn) {
                        playback.isCountingIn = false;
                        playback.countInStep = 0;
                        eventBus.emit('transport', {
                            phase: 'countin',
                            beat: 0,
                            total: countInBeats,
                            active: false
                        });
                    }
                }, Math.max(0, countInDuration));
            }
        }

        playback.nextNoteTime = startTime;
        scheduler();
        eventBus.emit('render');
    }
};

/**
 * Set BPM in real-time (affects next scheduled note)
 * @param {number} bpm - New BPM value
 */
export const setPlaybackBpm = (bpm) => {
    playback.currentPlayheadBpm = bpm;
    // No need to rebuild anything - next scheduler() call will use new BPM
};