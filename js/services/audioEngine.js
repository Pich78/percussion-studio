/* 
  js/services/audioEngine.js
  Handles AudioContext, sample loading, and PRECISION playback.
  Uses per-instrument GainNodes for real-time volume control.
  Supports scheduled playback via absolute audio time.
*/

import { StrokeType, DynamicType } from '../types.js';
import { isBataDrum, emulateStroke } from './bataEmulation.js';

class AudioEngine {
    constructor() {
        this.ctx = null;
        this.masterGain = null;
        // Cache structure: { 'ITO': { 'O': AudioBuffer, 'S': AudioBuffer, ... }, ... }
        this.buffers = {};
        // Per-instrument GainNodes for real-time volume control
        // Structure: { 'ITO': GainNode, 'OKO': GainNode, ... }
        this.instrumentGains = {};
        // Mute state tracking (separate from gain value for restore)
        this.instrumentMuted = {};
    }

    init() {
        if (!this.ctx) {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            this.ctx = new AudioContextClass();
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.value = 0.8;

            // Check if this is iOS
            const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
                (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

            if (isIOS && this.ctx.createMediaStreamDestination) {
                // iOS: Route Web Audio through an HTML5 audio element for proper speaker output
                console.log('🍎 iOS detected: routing Web Audio through HTML5 audio element');
                this.setupiOSAudioRouting();
            } else {
                // Non-iOS: Connect directly to destination
                this.masterGain.connect(this.ctx.destination);
            }
        }
    }

    /**
     * Sets up iOS audio routing by connecting Web Audio API to an HTML5 audio element.
     * HTML5 audio elements on iOS use the "playback" audio session category, 
     * which properly routes to speakers (unlike Web Audio's default "ambient" category).
     */
    setupiOSAudioRouting() {
        // Create a MediaStreamDestination - this captures Web Audio output as a stream
        this.mediaStreamDest = this.ctx.createMediaStreamDestination();
        this.masterGain.connect(this.mediaStreamDest);

        // Create an HTML5 audio element and feed it the stream
        this.iosAudioBridge = document.createElement('audio');
        this.iosAudioBridge.setAttribute('playsinline', 'true');
        this.iosAudioBridge.setAttribute('webkit-playsinline', 'true');
        this.iosAudioBridge.srcObject = this.mediaStreamDest.stream;

        // Set up the unlock handler for first user interaction
        const startAudioBridge = async () => {
            try {
                if (this.ctx.state === 'suspended') {
                    await this.ctx.resume();
                }
                await this.iosAudioBridge.play();
                console.log('🔊 iOS audio bridge started - speaker output enabled!');

                // Remove listeners after successful start
                document.removeEventListener('touchstart', startAudioBridge, true);
                document.removeEventListener('touchend', startAudioBridge, true);
                document.removeEventListener('click', startAudioBridge, true);
            } catch (err) {
                console.warn('iOS audio bridge start failed, will retry:', err.message);
            }
        };

        // Listen for first user interaction to start the audio bridge
        document.addEventListener('touchstart', startAudioBridge, true);
        document.addEventListener('touchend', startAudioBridge, true);
        document.addEventListener('click', startAudioBridge, true);
    }

    resume() {
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    }

    /**
     * Get the current audio context time (for precision scheduling)
     * @returns {number} Current time in seconds from audio context
     */
    getCurrentTime() {
        this.init();
        return this.ctx ? this.ctx.currentTime : 0;
    }

    /**
     * Creates or retrieves the GainNode for an instrument
     * @param {string} symbol - Instrument symbol (e.g., 'ITO')
     * @returns {GainNode}
     */
    getInstrumentGain(symbol) {
        if (!this.instrumentGains[symbol]) {
            this.init();
            const gainNode = this.ctx.createGain();
            gainNode.connect(this.masterGain);
            this.instrumentGains[symbol] = gainNode;
            this.instrumentMuted[symbol] = false;
        }
        return this.instrumentGains[symbol];
    }

    /**
     * Sets the volume for a specific instrument (real-time, affects playing sounds)
     * @param {string} symbol - Instrument symbol
     * @param {number} volume - 0.0 to 1.0
     */
    setInstrumentVolume(symbol, volume) {
        const gainNode = this.getInstrumentGain(symbol);
        // Use setValueAtTime for immediate, glitch-free change
        gainNode.gain.setValueAtTime(volume, this.ctx.currentTime);
    }

    /**
     * Mutes/unmutes an instrument (real-time)
     * @param {string} symbol - Instrument symbol
     * @param {boolean} muted - true to mute
     */
    setInstrumentMuted(symbol, muted) {
        this.instrumentMuted[symbol] = muted;
        // Note: We don't change the gain here - the mute state is checked at play time
        // This allows the original volume to be preserved
    }

    /**
     * Reset all known instrument gain nodes to 1.0 and clear mute flags.
     * Called from the resetMix() action during rhythm load so that the
     * audio engine stays in sync with the freshly-cleared state.mix.
     * Without this, gain values from a previous rhythm would carry over
     * and the user would hear the old volume even though state.mix
     * defaults to 1.0 (visible mismatch: slider at 100%, audio at e.g. 1%).
     */
    resetInstrumentGains() {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        Object.keys(this.instrumentGains).forEach(symbol => {
            this.instrumentGains[symbol].gain.setValueAtTime(1.0, now);
            this.instrumentMuted[symbol] = false;
        });
    }

    /**
     * Clears the preview buffer cache. Called when the instrument modal closes
     * (confirm or cancel) to free memory accumulated during pack browsing.
     * The confirmed instrument's buffer is already in this.buffers via the
     * cache bridge in loadSoundPack(), so this does not affect playback.
     */
    clearPreviewBuffers() {
        this.previewBuffers = {};
    }

    /**
     * Removes decoded buffers for instruments no longer in the active set.
     * Called after loadRhythm() to free memory from previous rhythms.
     * @param {string[]} activeSymbols - Instruments still needed (e.g. ['ITO', 'IYA', 'OKO'])
     */
    clearStaleBuffers(activeSymbols) {
        for (const symbol of Object.keys(this.buffers)) {
            if (!activeSymbols.includes(symbol)) {
                delete this.buffers[symbol];
            }
        }
    }

    /**
     * Loads audio samples for a specific instrument based on a Sound Pack config.
     * @param {string} symbol - The instrument symbol (e.g., 'ITO')
     * @param {object} soundConfig - The parsed YAML object from dataLoader (contains .files and ._basePath)
     */
    async loadSoundPack(symbol, soundConfig) {
        this.init();
        if (!this.buffers[symbol]) {
            this.buffers[symbol] = {};
        }

        // Ensure instrument has a GainNode
        this.getInstrumentGain(symbol);

        const promises = Object.entries(soundConfig.files).map(async ([letter, filename]) => {
            // Normalize letter to uppercase for consistency
            const strokeKey = letter.toUpperCase();
            const url = `${soundConfig._basePath}${filename}`;

            try {
                // Reuse decoded buffer from preview cache if available,
                // avoiding a redundant fetch + decodeAudioData cycle.
                if (this.previewBuffers?.[url]) {
                    this.buffers[symbol][strokeKey] = this.previewBuffers[url];
                    return;
                }

                const response = await fetch(url);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const arrayBuffer = await response.arrayBuffer();
                const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);

                this.buffers[symbol][strokeKey] = audioBuffer;
            } catch (error) {
                console.error(`Failed to load sample for ${symbol} [${strokeKey}]: ${url}`, error);
            }
        });

        await Promise.all(promises);
        console.log(`🔊 Loaded samples for ${symbol}`);
    }



    /**
     * Plays a specific stroke for an instrument at a SCHEDULED TIME.
     * This is the primary method for precision playback.
     *
     * Audio chain: source -> noteGain (dynamic multiplier) -> instrumentGain (state.mix volume) -> masterGain -> destination
     * The per-note gain is the per-dynamic multiplier only (Ghost/Soft/Normal/Loud/Accent).
     * The instrument volume (state.mix[symbol].volume) is applied on the instrumentGain node
     * for real-time control via setInstrumentVolume().
     *
     * @param {string} instrumentSymbol - e.g. 'ITO'
     * @param {string} stroke - The stroke letter (e.g. 'O', 'S')
     * @param {number} time - Absolute AudioContext time to play (use getCurrentTime() for "now")
     * @param {string} dynamic - Dynamic character (Ghost: g, Soft: s, Normal: -, Loud: l, Accent: a)
     * @returns {AudioBufferSourceNode|undefined} Scheduled sample, if any.
     */
    playStroke(instrumentSymbol, stroke, time = 0, dynamic = DynamicType.Normal) {
        this.init();
        if (!this.ctx || !this.masterGain) return;

        // Check mute state
        if (this.instrumentMuted[instrumentSymbol]) return;

        // Normalize stroke (handle Rest and Case)
        if (!stroke || stroke === StrokeType.None || stroke === '.' || stroke === ' ') return;
        const strokeKey = stroke.toUpperCase();

        // Calculate dynamic volume multiplier (the only per-note gain)
        let dynamicMultiplier = 1.0;
        switch (dynamic) {
            case DynamicType.Ghost:
                dynamicMultiplier = 0.3;
                break;
            case DynamicType.Soft:
                dynamicMultiplier = 0.6;
                break;
            case DynamicType.Normal:
            default:
                dynamicMultiplier = 1.0;
                break;
            case DynamicType.Loud:
                dynamicMultiplier = 1.3;
                break;
            case DynamicType.Accent:
                dynamicMultiplier = 1.6;
                break;
        }

        // Check if instrument and sample exist
        const instBuffers = this.buffers[instrumentSymbol];
        if (!instBuffers) {
            return;
        }

        const buffer = instBuffers[strokeKey];
        if (!buffer) {
            // Try emulation for Batá drums
            if (isBataDrum(instrumentSymbol)) {
                const instrumentGain = this.getInstrumentGain(instrumentSymbol);
                emulateStroke(this.ctx, instBuffers, strokeKey, time, instrumentGain, dynamicMultiplier);
                return;
            }
            return;
        }

        // Use provided time, or "now" as fallback
        // For scheduled playback, time should be > currentTime
        const playTime = time > 0 ? Math.max(time, this.ctx.currentTime) : this.ctx.currentTime;

        // Create Source
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;

        // Per-note gain is the per-dynamic multiplier only
        const noteGain = this.ctx.createGain();
        noteGain.gain.value = dynamicMultiplier;

        // Route through instrument gain for real-time global volume control
        const instrumentGain = this.getInstrumentGain(instrumentSymbol);
        source.connect(noteGain);
        noteGain.connect(instrumentGain);

        source.start(playTime);
        return source;
    }

    /**
     * Convenience method: Play a stroke immediately (for UI preview clicks)
     */
    playStrokeNow(instrumentSymbol, stroke, dynamic = DynamicType.Normal) {
        this.playStroke(instrumentSymbol, stroke, this.getCurrentTime(), dynamic);
    }

    /**
     * Plays a single WAV file immediately (for sound pack preview in the modal).
     * Uses a dedicated preview gain node (NOT the sequencer buffers), so previewing
     * a pack never corrupts the samples used by existing tracks.
     * The decoded buffer is cached in previewBuffers[url] and may be reused by
     * loadSoundPack() to avoid redundant fetch + decode when the user confirms.
     * @param {string} url - Absolute or relative URL of the WAV file
     */
    async previewSound(url) {
        this.init();
        if (!this.ctx || !this.masterGain) return;

        try {
            if (!this.previewBuffers) {
                this.previewBuffers = {};
            }

            let buffer = this.previewBuffers[url];
            if (!buffer) {
                const response = await fetch(url);
                if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
                const arrayBuffer = await response.arrayBuffer();
                buffer = await this.ctx.decodeAudioData(arrayBuffer);
                this.previewBuffers[url] = buffer;
            }

            if (this.ctx.state === 'suspended') {
                await this.ctx.resume();
            }

            const source = this.ctx.createBufferSource();
            source.buffer = buffer;

            const previewGain = this.ctx.createGain();
            previewGain.gain.value = 1.0;
            source.connect(previewGain);
            previewGain.connect(this.masterGain);

            source.start(this.ctx.currentTime);
        } catch (error) {
            console.error(`[Preview] Failed to play ${url}:`, error);
        }
    }
}

export const audioEngine = new AudioEngine();