(() => {
  let ctx;
  let nodes = new Map(); // mediaEl -> {source, comp, gain}
  let status = { active: false, message: 'Not initialized', errorCount: 0 };

  const defaults = {
    enabled: true,
    gain: 1.2,        // Makeup gain to compensate for compression
    threshold: -18,   // Better for dialogue clarity
    knee: 30,         // dB, smooth transition
    ratio: 8,         // Less aggressi  ve compression (1:8)
    attack: 0.015,    // Slightly slower for more natural sound
    release: 0.25     // seconds
  };

  // Anime-optimized settings for Crunchyroll
  const animeDefaults = {
    enabled: true,
    gain: 1.3,        // Slightly higher gain for anime dialogue
    threshold: -20,   // Lower threshold for softer Japanese voices
    knee: 35,         // Smoother knee for more natural compression
    ratio: 6,         // Less aggressive ratio for anime dynamics
    attack: 0.020,    // Slightly slower attack for natural anime speech
    release: 0.30     // Longer release for anime voice characteristics
  };

  // Check if we're on Crunchyroll
  const isCrunchyroll = window.location.hostname.includes('crunchyroll.com');
  const siteDefaults = isCrunchyroll ? animeDefaults : defaults;

  // load settings from storage
  chrome.storage.sync.get(siteDefaults, (cfg) => {
    Object.assign(defaults, cfg);
    // Apply anime-specific defaults if on Crunchyroll and no custom settings exist
    if (isCrunchyroll && !cfg.hasOwnProperty('threshold')) {
      Object.assign(defaults, animeDefaults);
    }
    init();
  });

  function init() {
    setupForExistingMedia();
    // Watch for dynamically added videos (SPAs, YouTube, etc.)
    const obs = new MutationObserver(() => setupForExistingMedia());
    obs.observe(document.documentElement, { childList: true, subtree: true });

    // Listen to popup changes
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg.type === "leveler:set") {
        Object.assign(defaults, msg.payload);
        chrome.storage.sync.set(defaults);
        for (const { comp, gain } of nodes.values()) {
          apply(comp, gain, defaults);
        }
      } else if (msg.type === "leveler:toggle") {
        defaults.enabled = msg.enabled;
        chrome.storage.sync.set({ enabled: defaults.enabled });
        for (const el of Array.from(nodes.keys())) {
          teardown(el);
        }
        if (defaults.enabled) setupForExistingMedia();
      } else if (msg.type === "leveler:status") {
        updateStatus();
        sendResponse(status);
      }
    });
  }

  function setupForExistingMedia() {
    if (!defaults.enabled) {
      status = { active: false, message: 'Extension disabled' };
      return;
    }
    
    // Look for standard media elements
    let mediaEls = document.querySelectorAll('video, audio');
    
    // Crunchyroll-specific selectors for better detection
    if (isCrunchyroll && mediaEls.length === 0) {
      // Try Crunchyroll's player container selectors
      const crunchyrollSelectors = [
        'video[data-testid="vilos-player"]',
        'video[class*="player"]',
        'video[class*="vilos"]',
        '.video-player video',
        '#velocity-player video'
      ];
      
      for (const selector of crunchyrollSelectors) {
        const found = document.querySelectorAll(selector);
        if (found.length > 0) {
          mediaEls = found;
          break;
        }
      }
    }
    
    if (mediaEls.length === 0) {
      const message = isCrunchyroll 
        ? 'No anime video found (try starting playback)' 
        : 'No media elements found';
      status = { active: false, message };
      return;
    }
    
    let successCount = 0;
    mediaEls.forEach(el => {
      if (wireUp(el)) successCount++;
    });
    
    if (successCount > 0) {
      const message = isCrunchyroll 
        ? `Processing ${successCount} anime video(s) with optimized settings`
        : `Processing ${successCount} media element(s)`;
      status = { active: true, message };
    } else {
      const message = isCrunchyroll
        ? 'Unable to process anime (DRM protection active)'
        : 'Unable to process media (DRM/CORS blocked)';
      status = { active: false, message };
    }
  }

  function updateStatus() {
    if (!defaults.enabled) {
      status = { active: false, message: 'Extension disabled' };
    } else if (nodes.size === 0) {
      const message = isCrunchyroll 
        ? 'No anime videos processed' 
        : 'No media elements processed';
      status = { active: false, message };
    } else {
      const message = isCrunchyroll 
        ? `Processing ${nodes.size} anime video(s) with optimized settings`
        : `Processing ${nodes.size} media element(s)`;
      status = { active: true, message };
    }
  }

  function wireUp(el) {
    if (nodes.has(el)) return true;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      // Some pages reuse media elements with CORS/DRM that won't allow MediaElementSource.
      const source = ctx.createMediaElementSource(el);
      
      // Main compressor for overall dynamics
      const comp = ctx.createDynamicsCompressor();
      
      // Create filters for dialogue frequency band
      // Different ranges for anime vs regular content
      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = isCrunchyroll ? 150 : 200; // Lower for anime voices
      
      const lowPass = ctx.createBiquadFilter();
      lowPass.type = 'lowpass';
      lowPass.frequency.value = isCrunchyroll ? 3500 : 3000; // Slightly higher for anime
      
      // Dialogue-focused compressor with anime-specific tuning
      const dialogueComp = ctx.createDynamicsCompressor();
      dialogueComp.threshold.value = isCrunchyroll ? -18 : -16;
      dialogueComp.ratio.value = isCrunchyroll ? 3.5 : 4;
      dialogueComp.knee.value = isCrunchyroll ? 30 : 25;
      dialogueComp.attack.value = isCrunchyroll ? 0.025 : 0.02;
      dialogueComp.release.value = isCrunchyroll ? 0.35 : 0.3;
      
      // Mixer to combine main and dialogue signals
      const mixer = ctx.createGain();
      const dialogueGain = ctx.createGain();
      // Higher dialogue enhancement for anime
      dialogueGain.gain.value = isCrunchyroll ? 0.4 : 0.3;
      
      const gain = ctx.createGain();

      apply(comp, gain, defaults);

      // Connect the audio graph properly
      source.connect(comp); // Main compression path
      comp.connect(mixer);
      
      // Dialogue enhancement path
      source.connect(highPass);
      highPass.connect(lowPass);
      lowPass.connect(dialogueComp);
      dialogueComp.connect(dialogueGain);
      dialogueGain.connect(mixer);
      
      // Final output
      mixer.connect(gain);
      gain.connect(ctx.destination);

      nodes.set(el, { source, comp, gain, dialogueComp, highPass, lowPass, mixer, dialogueGain });

      // Keep context running when media plays
      el.addEventListener('play', () => ctx.resume(), { passive: true });
      // Cleanup when element removed
      const ro = new MutationObserver(() => {
        if (!document.contains(el)) {
          teardown(el);
          ro.disconnect();
        }
      });
      ro.observe(document, { childList: true, subtree: true });
      
      return true; // Success
    } catch (e) {
      // Some sites (DRM/EME) may block processing
      console.debug('Leveler: could not attach to media element', e.message);
      if (isCrunchyroll) {
        console.debug('Crunchyroll: This may be due to DRM protection on premium content');
      }
      status.errorCount++;
      
      // Provide helpful error messages
      if (e.name === 'NotSupportedError') {
        const message = isCrunchyroll 
          ? 'Leveler: Anime video blocked by DRM protection (premium content)'
          : 'Leveler: Media blocked by DRM or CORS policy';
        console.debug(message);
      } else if (e.name === 'InvalidStateError') {
        console.debug('Leveler: Media element in invalid state');
      }
      
      return false; // Failed
    }
  }

  function apply(comp, gain, cfg) {
    if (!comp || !gain) return;
    comp.threshold.setValueAtTime(cfg.threshold, comp.context.currentTime);
    comp.knee.setValueAtTime(cfg.knee, comp.context.currentTime);
    comp.ratio.setValueAtTime(cfg.ratio, comp.context.currentTime);
    comp.attack.setValueAtTime(cfg.attack, comp.context.currentTime);
    comp.release.setValueAtTime(cfg.release, comp.context.currentTime);
    gain.gain.setValueAtTime(cfg.gain, gain.context.currentTime);
  }

  function teardown(el) {
    const n = nodes.get(el);
    if (!n) return;
    try {
      // Disconnect all nodes in the chain
      n.source.disconnect();
      n.comp.disconnect();
      n.dialogueComp?.disconnect();
      n.lowPass?.disconnect();
      n.highPass?.disconnect();
      n.mixer?.disconnect();
      n.dialogueGain?.disconnect();
      n.gain.disconnect();
      n.gain.disconnect();
    } catch {}
    nodes.delete(el);
  }
})();
