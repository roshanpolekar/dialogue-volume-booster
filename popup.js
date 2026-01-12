const defaults = {
  enabled: true, gain: 1.2, threshold: -18, knee: 30, ratio: 8, attack: 0.015, release: 0.25
};

const els = {
  toggle: document.getElementById('toggle'),
  gain: document.getElementById('gain'),
  threshold: document.getElementById('threshold'),
  ratio: document.getElementById('ratio'),
  attack: document.getElementById('attack'),
  release: document.getElementById('release'),
  gainVal: document.getElementById('gainVal'),
  thVal: document.getElementById('thVal'),
  raVal: document.getElementById('raVal'),
  atVal: document.getElementById('atVal'),
  reVal: document.getElementById('reVal'),
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText')
};

chrome.storage.sync.get(defaults, (cfg) => {
  setUI(cfg);
  checkStatus();
});

function checkStatus() {
  chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
    if (tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, { type: "leveler:status" }, (response) => {
        if (chrome.runtime.lastError) {
          updateStatus('error', 'Extension not loaded');
        } else if (response) {
          // Check if we're on Crunchyroll
          const isCrunchyroll = tabs[0].url && tabs[0].url.includes('crunchyroll.com');
          let message = response.message;
          if (isCrunchyroll && response.active) {
            message += ' (Anime-optimized)';
          }
          updateStatus(response.active ? 'active' : 'inactive', message);
        } else {
          updateStatus('error', 'No response from tab');
        }
      });
    }
  });
}

function updateStatus(state, message) {
  els.statusDot.className = `status-dot ${state}`;
  els.statusText.textContent = message;
}

function setUI(cfg){
  els.toggle.textContent = cfg.enabled ? "On (click to turn off)" : "Off (click to turn on)";
  els.gain.value = cfg.gain; els.gainVal.textContent = cfg.gain.toFixed(2) + "x";
  els.threshold.value = cfg.threshold; els.thVal.textContent = cfg.threshold + " dB";
  els.ratio.value = cfg.ratio; els.raVal.textContent = cfg.ratio + ":1";
  els.attack.value = cfg.attack; els.atVal.textContent = cfg.attack.toFixed(3) + " s";
  els.release.value = cfg.release; els.reVal.textContent = cfg.release.toFixed(2) + " s";
}

function broadcast(payload){
  chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
    if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, { type: "leveler:set", payload });
  });
}

for (const id of ["gain","threshold","ratio","attack","release"]) {
  els[id].addEventListener('input', () => {
    const payload = {
      gain: parseFloat(els.gain.value),
      threshold: parseInt(els.threshold.value, 10),
      ratio: parseInt(els.ratio.value, 10),
      attack: parseFloat(els.attack.value),
      release: parseFloat(els.release.value)
    };
    chrome.storage.sync.set(payload);
    setUI({ ...payload, enabled: true });
    broadcast(payload);
  });
}

els.toggle.addEventListener('click', () => {
  chrome.storage.sync.get({ enabled: true }, ({ enabled }) => {
    const next = !enabled;
    chrome.storage.sync.set({ enabled: next });
    setUI({ ...defaults, enabled: next });
    chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
      if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, { type: "leveler:toggle", enabled: next });
    });
  });
});
