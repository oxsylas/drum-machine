import { createAudioEngine } from "./js/audio-engine.js";
import {
  createInitialClips,
  effectRanges,
  effectState,
  emptyPatterns,
  presets,
  sectionIds,
  stepCounts,
  timeSignatures,
  tracks
} from "./js/config.js";
import { createSampleLibrary } from "./js/sample-library.js";

(() => {
  let stepCount = 16;
  let timeSignature = "4/4";
  const timingState = { swing: 0, groove: 0, humanize: 0 };
  let clips = createInitialClips();
  let customPatterns = [];
  let activeSection = "A";
  let arrangement = ["A"];
  let loopArrangement = false;
  let arrangementIndex = 0;
  let playMode = "loop";
  const storageKey = "pulse-drum-machine-pattern-v1";
  const customPatternsStorageKey = "pulse-drum-machine-custom-patterns-v1";
  const barQuarterBeats = () => timeSignatures[timeSignature].numerator * 4 / timeSignatures[timeSignature].denominator;
  const stepSeconds = () => 60 / Number(tempo.value) * barQuarterBeats() / stepCount;
  const stepMs = () => stepSeconds() * 1000;
  const tracksEl = document.querySelector("#tracks");
  const playButton = document.querySelector("#play");
  const status = document.querySelector("#status");
  const statusText = document.querySelector("#status-text");
  const tempo = document.querySelector("#tempo");
  const patternSelect = document.querySelector("#pattern-select");
  const saveStatus = document.querySelector("#save-status");
  let playing = false;
  let nextStep = 0;
  let nextTime = 0;
  let schedulerTimer;
  let arrangementStopTimer;
  let arrangementFinishing = false;
  let visualTimers = [];
  let persistenceAvailable = true;
  let initialSaveStatus = "";
  const undoStack = [];
  const redoStack = [];
  const historyLimit = 100;
  let midiAccess;
  let capturingPadKey = null;
  let capturingPadMidi = null;
  let mediaRecorder;
  let recordedChunks = [];
  let liveRecording = false;
  const sampleLibrary = createSampleLibrary({
    tracks,
    tracksEl,
    getAudio: () => audioEngine.getAudio(),
    saveStatus
  });
  const audioEngine = createAudioEngine({
    tracks,
    effectState,
    getCustomSampleBuffer: (...args) => sampleLibrary.getCustomSampleBuffer(...args)
  });

  try {
    const savedPatterns = localStorage.getItem(customPatternsStorageKey);
    if (savedPatterns) {
      const parsedPatterns = JSON.parse(savedPatterns);
      if (!Array.isArray(parsedPatterns) || parsedPatterns.length > 100) {
        throw new Error("Invalid saved custom patterns");
      }
      customPatterns = parsedPatterns.map(pattern => {
        if (!pattern || typeof pattern.id !== "string" || typeof pattern.name !== "string" ||
            !pattern.name.trim() || pattern.name.length > 60 ||
            typeof pattern.collection !== "string" || pattern.collection.length > 40 ||
            !stepCounts.includes(pattern.stepCount) || !Object.hasOwn(timeSignatures, pattern.timeSignature) ||
            !Number.isInteger(pattern.bpm) || pattern.bpm < 60 || pattern.bpm > 180) {
          throw new Error("Invalid saved custom pattern");
        }
        tracks.forEach(track => {
          const steps = pattern.patterns?.[track.id];
          if (!Array.isArray(steps) || steps.some(step =>
            !Number.isInteger(step) || step < 0 || step >= pattern.stepCount
          )) {
            throw new Error("Invalid saved custom pattern track");
          }
        });
        return {
          id: pattern.id,
          name: pattern.name,
          collection: pattern.collection.trim() || "Uncategorized",
          stepCount: pattern.stepCount,
          timeSignature: pattern.timeSignature,
          bpm: pattern.bpm,
          patterns: Object.fromEntries(tracks.map(track => [track.id, [...new Set(pattern.patterns[track.id])]]))
        };
      });
    }
  } catch {
    customPatterns = [];
    initialSaveStatus = "Saved patterns unavailable";
  }

  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const state = JSON.parse(saved);
      if (!state || typeof state !== "object") {
        throw new Error("Invalid saved pattern");
      }
      if (state.mixer !== undefined) {
        if (!state.mixer || typeof state.mixer !== "object" || Array.isArray(state.mixer)) {
          throw new Error("Invalid saved mixer");
        }
        tracks.forEach(track => {
          const settings = state.mixer[track.id];
          if (settings === undefined) return;
          if (!settings || !Number.isInteger(settings.volume) || settings.volume < 0 || settings.volume > 100 ||
              typeof settings.muted !== "boolean" || typeof settings.solo !== "boolean" ||
              !Number.isInteger(settings.pan) || settings.pan < -100 || settings.pan > 100) {
            throw new Error("Invalid saved mixer track");
          }
          track.volume = settings.volume;
          track.muted = settings.muted;
          track.solo = settings.solo;
          track.pan = settings.pan;
        });
      }
      if (state.mappings !== undefined) {
        if (!state.mappings || typeof state.mappings !== "object" || Array.isArray(state.mappings)) {
          throw new Error("Invalid saved mappings");
        }
        tracks.forEach(track => {
          const mapping = state.mappings[track.id];
          if (mapping === undefined) return;
          if (!mapping || typeof mapping.keyboard !== "string" || mapping.keyboard.length > 32 ||
              !Number.isInteger(mapping.midi) || mapping.midi < 0 || mapping.midi > 127) {
            throw new Error("Invalid saved mapping");
          }
          track.keyboard = mapping.keyboard;
          track.midi = mapping.midi;
        });
      }
      if (state.effects !== undefined) {
        if (!state.effects || typeof state.effects !== "object" || Array.isArray(state.effects)) {
          throw new Error("Invalid saved effects");
        }
        for (const [key, value] of Object.entries(effectState)) {
          if (state.effects[key] !== undefined) {
            const savedValue = state.effects[key];
            const range = effectRanges[key];
            if (typeof savedValue !== "number" || !Number.isFinite(savedValue) ||
                !range || savedValue < range[0] || savedValue > range[1]) {
              throw new Error("Invalid saved effect");
            }
            effectState[key] = savedValue;
          }
        }
      }
      if (state.timing !== undefined) {
        if (!state.timing || typeof state.timing !== "object" || Array.isArray(state.timing)) {
          throw new Error("Invalid saved timing");
        }
        for (const key of Object.keys(timingState)) {
          if (state.timing[key] !== undefined) {
            const savedValue = state.timing[key];
            if (!Number.isInteger(savedValue) || savedValue < 0 || savedValue > 100) {
              throw new Error("Invalid saved timing value");
            }
            timingState[key] = savedValue;
          }
        }
      }
      if (state.stepCount !== undefined) {
        if (!stepCounts.includes(state.stepCount)) throw new Error("Invalid saved step count");
        stepCount = state.stepCount;
      }
      if (state.timeSignature !== undefined) {
        if (!Object.hasOwn(timeSignatures, state.timeSignature)) throw new Error("Invalid saved time signature");
        timeSignature = state.timeSignature;
      }
      document.querySelector("#step-count").value = String(stepCount);
      document.querySelector("#time-signature").value = timeSignature;
      const validatePatterns = patterns => {
        if (!patterns || typeof patterns !== "object") throw new Error("Invalid saved pattern");
        tracks.forEach(track => {
          const steps = patterns[track.id];
          if (!Array.isArray(steps) || steps.some(step => !Number.isInteger(step) || step < 0 || step >= stepCount)) {
            throw new Error("Invalid saved track");
          }
        });
      };
      if (Array.isArray(state.clips)) {
        const savedTempo = Number.isInteger(state.tempo) && state.tempo >= 60 && state.tempo <= 180
          ? state.tempo
          : 110;
        state.clips.forEach(clip => {
          if (!clip || !sectionIds.includes(clip.id)) throw new Error("Invalid saved section");
          if (clip.bpm !== undefined &&
              (!Number.isInteger(clip.bpm) || clip.bpm < 60 || clip.bpm > 180)) {
            throw new Error("Invalid saved section tempo");
          }
          validatePatterns(clip.patterns);
        });
        clips = sectionIds.map(id => {
          const savedClip = state.clips.find(clip => clip.id === id);
          return {
            id,
            bpm: savedClip?.bpm ?? savedTempo,
            patterns: savedClip
              ? Object.fromEntries(tracks.map(track => [track.id, [...new Set(savedClip.patterns[track.id])]]))
              : emptyPatterns()
          };
        });
        if (Array.isArray(state.arrangement) && state.arrangement.every(id => sectionIds.includes(id))) {
          arrangement = [...state.arrangement].slice(0, 32);
        }
        if (sectionIds.includes(state.activeSection)) activeSection = state.activeSection;
        loopArrangement = state.loopArrangement === true;
      } else {
        validatePatterns(state.patterns);
        clips[0].patterns = Object.fromEntries(tracks.map(track => [track.id, [...new Set(state.patterns[track.id])]]));
        const savedTempo = Number.isInteger(state.tempo) && state.tempo >= 60 && state.tempo <= 180
          ? state.tempo
          : 110;
        clips.forEach(clip => { clip.bpm = savedTempo; });
      }
      initialSaveStatus = "Restored from this browser";
    }
  } catch {
    persistenceAvailable = false;
    initialSaveStatus = "Saved pattern unavailable";
  }
  saveStatus.textContent = initialSaveStatus;
  tracks.forEach(track => {
    track.pattern = [...clips.find(clip => clip.id === activeSection).patterns[track.id]];
  });
  tempo.value = String(clips.find(clip => clip.id === activeSection).bpm);
  document.querySelector("#tempo-value").textContent = tempo.value;
  document.querySelector("#tempo-scope").textContent = `Section ${activeSection}`;
  tempo.setAttribute("aria-label", `Tempo for section ${activeSection}, beats per minute`);

  function syncTrackPatternsFromGrid() {
    tracks.forEach(track => {
      track.pattern = [...document.querySelectorAll(`.step.active[data-track="${track.id}"]`)]
        .map(button => Number(button.dataset.step));
      clips.find(clip => clip.id === activeSection).patterns[track.id] = [...track.pattern];
    });
  }

  function saveState() {
    if (!persistenceAvailable) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        patterns: Object.fromEntries(tracks.map(track => [track.id, track.pattern])),
        clips,
        activeSection,
        arrangement,
        loopArrangement,
        stepCount,
        timeSignature,
        tempo: Number(tempo.value),
        timing: { ...timingState },
        mixer: Object.fromEntries(tracks.map(({ id, volume, muted, solo, pan }) =>
          [id, { volume, muted, solo, pan }]
        )),
        mappings: Object.fromEntries(tracks.map(({ id, keyboard, midi }) =>
          [id, { keyboard, midi }]
        )),
        effects: { ...effectState }
      }));
      saveStatus.textContent = "Saved in this browser";
    } catch {
      persistenceAvailable = false;
      saveStatus.textContent = "Could not save in this browser";
    }
  }

  function saveCustomPatterns() {
    try {
      localStorage.setItem(customPatternsStorageKey, JSON.stringify(customPatterns));
      renderCustomPatterns();
      saveStatus.textContent = "Custom patterns saved";
    } catch {
      saveStatus.textContent = "Could not save custom patterns in this browser";
    }
  }

  function renderCustomPatterns() {
    const filter = document.querySelector("#pattern-library-filter");
    const list = document.querySelector("#pattern-library-list");
    const selectedCollection = filter.value;
    const collections = [...new Set(customPatterns.map(pattern => pattern.collection))]
      .sort((first, second) => first.localeCompare(second));
    filter.replaceChildren(new Option("All collections", ""));
    collections.forEach(collection => filter.append(new Option(collection, collection)));
    filter.value = collections.includes(selectedCollection) ? selectedCollection : "";
    list.replaceChildren();

    customPatterns
      .filter(pattern => !filter.value || pattern.collection === filter.value)
      .forEach(pattern => {
        const item = document.createElement("li");
        item.className = "pattern-library-item";
        const details = document.createElement("div");
        details.className = "pattern-library-details";
        const name = document.createElement("input");
        name.className = "library-input library-pattern-name";
        name.type = "text";
        name.maxLength = 60;
        name.value = pattern.name;
        name.setAttribute("aria-label", `Rename ${pattern.name}`);
        name.addEventListener("change", () => {
          const value = name.value.trim();
          if (!value) {
            name.value = pattern.name;
            return;
          }
          pattern.name = value;
          saveCustomPatterns();
        });
        const collection = document.createElement("input");
        collection.className = "library-input library-pattern-collection";
        collection.type = "text";
        collection.maxLength = 40;
        collection.value = pattern.collection;
        collection.setAttribute("aria-label", `Collection for ${pattern.name}`);
        collection.addEventListener("change", () => {
          pattern.collection = collection.value.trim() || "Uncategorized";
          saveCustomPatterns();
        });
        const metadata = document.createElement("span");
        metadata.className = "pattern-library-meta";
        metadata.textContent = `${pattern.stepCount} steps · ${pattern.timeSignature} · ${pattern.bpm} BPM`;
        details.append(name, collection, metadata);

        const actions = document.createElement("div");
        actions.className = "pattern-library-actions";
        const load = document.createElement("button");
        load.type = "button";
        load.className = "utility-button";
        load.textContent = "Load";
        load.addEventListener("click", () => loadCustomPattern(pattern));
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "utility-button";
        remove.textContent = "Delete";
        remove.setAttribute("aria-label", `Delete ${pattern.name}`);
        remove.addEventListener("click", () => {
          customPatterns = customPatterns.filter(item => item.id !== pattern.id);
          saveCustomPatterns();
        });
        actions.append(load, remove);
        item.append(details, actions);
        list.append(item);
      });

    if (!list.children.length) {
      const empty = document.createElement("li");
      empty.className = "pattern-library-empty";
      empty.textContent = filter.value
        ? "No patterns in this collection."
        : "No saved patterns yet. Save your current beat to start a collection.";
      list.append(empty);
    }
  }

  function loadCustomPattern(pattern) {
    const previousState = capturePatternHistory();
    stepCount = pattern.stepCount;
    timeSignature = pattern.timeSignature;
    document.querySelector("#step-count").value = String(stepCount);
    document.querySelector("#time-signature").value = timeSignature;
    const clip = clips.find(item => item.id === activeSection);
    clip.bpm = pattern.bpm;
    clip.patterns = Object.fromEntries(tracks.map(track => [track.id, [...pattern.patterns[track.id]]]));
    tracks.forEach(track => {
      track.pattern = [...clip.patterns[track.id]];
    });
    tempo.value = String(clip.bpm);
    document.querySelector("#tempo-value").textContent = tempo.value;
    renderSequencer();
    sampleLibrary.renderSampleControls();
    renderClipTabs();
    updatePresetSelection();
    pushPatternHistory(previousState);
    saveState();
    saveStatus.textContent = `Loaded “${pattern.name}”`;
  }

  function updatePresetSelection() {
    const match = Object.entries(presets).find(([, pattern]) =>
      tracks.every(track => {
        const actual = track.pattern;
        const expected = pattern[track.id].map(step => Math.round(step * stepCount / 16));
        return actual.length === expected.length && actual.every((step, index) => step === expected[index]);
      })
    );
    patternSelect.value = match ? match[0] : "custom";
  }

  function scaledPresetSteps(steps) {
    return [...new Set(steps.map(step => Math.min(stepCount - 1, Math.round(step * stepCount / 16))))];
  }

  function capturePatternHistory() {
    return {
      stepCount,
      timeSignature,
      activeSection,
      patterns: Object.fromEntries(clips.map(clip => [
        clip.id,
        Object.fromEntries(tracks.map(track => [track.id, [...clip.patterns[track.id]]]))
      ]))
    };
  }

  function patternsEqual(first, second) {
    return JSON.stringify(first) === JSON.stringify(second);
  }

  function updateHistoryButtons() {
    document.querySelector("#undo").disabled = undoStack.length === 0;
    document.querySelector("#redo").disabled = redoStack.length === 0;
  }

  function pushPatternHistory(previousState) {
    const currentState = capturePatternHistory();
    if (patternsEqual(previousState, currentState)) {
      updateHistoryButtons();
      return;
    }
    undoStack.push(previousState);
    if (undoStack.length > historyLimit) undoStack.shift();
    redoStack.length = 0;
    updateHistoryButtons();
  }

  function renderPatternHistoryState(state) {
    stepCount = state.stepCount;
    timeSignature = state.timeSignature;
    activeSection = state.activeSection;
    clips.forEach(clip => {
      tracks.forEach(track => {
        clip.patterns[track.id] = [...state.patterns[clip.id][track.id]];
      });
    });

    document.querySelector("#step-count").value = String(stepCount);
    document.querySelector("#time-signature").value = timeSignature;
    const sectionTempo = clips.find(clip => clip.id === activeSection).bpm;
    tempo.value = String(sectionTempo);
    document.querySelector("#tempo-value").textContent = tempo.value;
    document.querySelector("#tempo-scope").textContent = `Section ${activeSection}`;
    tempo.setAttribute("aria-label", `Tempo for section ${activeSection}, beats per minute`);
    tracks.forEach(track => {
      track.pattern = [...clips.find(clip => clip.id === activeSection).patterns[track.id]];
    });
    renderSequencer();
    renderClipTabs();
    updatePresetSelection();
  }

  function undoPatternEdit() {
    if (!undoStack.length) return;
    const previousState = undoStack.pop();
    redoStack.push(capturePatternHistory());
    renderPatternHistoryState(previousState);
    saveState();
    updateHistoryButtons();
  }

  function redoPatternEdit() {
    if (!redoStack.length) return;
    const nextState = redoStack.pop();
    undoStack.push(capturePatternHistory());
    renderPatternHistoryState(nextState);
    saveState();
    updateHistoryButtons();
  }

  function switchSection(sectionId, persist = true) {
    syncTrackPatternsFromGrid();
    activeSection = sectionId;
    const sectionTempo = clips.find(clip => clip.id === sectionId).bpm;
    tempo.value = String(sectionTempo);
    document.querySelector("#tempo-value").textContent = tempo.value;
    document.querySelector("#tempo-scope").textContent = `Section ${sectionId}`;
    tempo.setAttribute("aria-label", `Tempo for section ${sectionId}, beats per minute`);
    tracks.forEach(track => {
      track.pattern = [...clips.find(clip => clip.id === sectionId).patterns[track.id]];
      document.querySelectorAll(`.step[data-track="${track.id}"]`).forEach(button => {
        const active = track.pattern.includes(Number(button.dataset.step));
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
    });
    document.querySelectorAll(".clip-tab").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.section === sectionId));
    });
    updatePresetSelection();
    if (persist) saveState();
  }

  function renderClipTabs() {
    const tabs = document.querySelector("#clip-tabs");
    tabs.replaceChildren();
    const locked = playing && playMode === "arrangement";
    sectionIds.forEach(sectionId => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "clip-tab";
      button.dataset.section = sectionId;
      button.textContent = sectionId;
      button.setAttribute("aria-label", `Edit section ${sectionId}`);
      button.setAttribute("aria-pressed", String(sectionId === activeSection));
      button.disabled = locked;
      button.addEventListener("click", () => switchSection(sectionId));
      tabs.append(button);
    });
  }

  function renderArrangement() {
    const list = document.querySelector("#arrangement-list");
    const playArrangementButton = document.querySelector("#play-arrangement");
    const addButton = document.querySelector("#add-arrangement-section");
    const locked = playing && playMode === "arrangement";
    list.replaceChildren();
    arrangement.forEach((sectionId, index) => {
      const item = document.createElement("li");
      item.className = "arrangement-item";
      const select = document.createElement("select");
      select.setAttribute("aria-label", `Arrangement section ${index + 1}`);
      select.disabled = locked;
      sectionIds.forEach(id => {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = `Section ${id}`;
        option.selected = id === sectionId;
        select.append(option);
      });
      select.addEventListener("change", () => {
        arrangement[index] = select.value;
        renderArrangement();
        saveState();
      });
      const moveUp = document.createElement("button");
      moveUp.type = "button";
      moveUp.textContent = "↑";
      moveUp.setAttribute("aria-label", `Move section ${index + 1} up`);
      moveUp.disabled = index === 0;
      moveUp.disabled ||= locked;
      moveUp.addEventListener("click", () => {
        [arrangement[index - 1], arrangement[index]] = [arrangement[index], arrangement[index - 1]];
        renderArrangement();
        saveState();
      });
      const moveDown = document.createElement("button");
      moveDown.type = "button";
      moveDown.textContent = "↓";
      moveDown.setAttribute("aria-label", `Move section ${index + 1} down`);
      moveDown.disabled = index === arrangement.length - 1;
      moveDown.disabled ||= locked;
      moveDown.addEventListener("click", () => {
        [arrangement[index], arrangement[index + 1]] = [arrangement[index + 1], arrangement[index]];
        renderArrangement();
        saveState();
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove section ${index + 1}`);
      remove.disabled = locked;
      remove.addEventListener("click", () => {
        arrangement.splice(index, 1);
        renderArrangement();
        saveState();
      });
      item.append(select, moveUp, moveDown, remove);
      list.append(item);
    });
    document.querySelector("#arrangement-summary").textContent =
      `${arrangement.length} ${arrangement.length === 1 ? "section" : "sections"}`;
    if (!arrangement.length) {
      const empty = document.createElement("li");
      empty.className = "arrangement-empty";
      empty.textContent = "Add sections to build an arrangement.";
      list.append(empty);
    }
    addButton.disabled = arrangement.length >= 32 || locked;
    playArrangementButton.disabled = arrangement.length === 0 && !locked;
    const loopControl = document.querySelector("#loop-arrangement");
    loopControl.checked = loopArrangement;
    loopControl.disabled = locked;
  }

  function renderSequencer() {
    const stepHead = document.querySelector("#step-head");
    const beat = timeSignatures[timeSignature];
    const beatCount = beat.numerator / beat.group;
    const beatLabels = new Map(Array.from({ length: beatCount }, (_, index) => [
      Math.round(index * beat.group / beat.numerator * stepCount),
      index + 1
    ]));
    stepHead.replaceChildren();
    document.querySelector("#grid").style.setProperty("--step-count", stepCount);
    document.querySelector("#step-count-label").textContent = `/ ${stepCount} steps · ${timeSignature}`;
    for (let i = 0; i < stepCount; i++) {
      const number = document.createElement("span");
      const beatNumber = beatLabels.get(i);
      number.className = `step-number${beatNumber ? " beat" : ""}`;
      number.textContent = beatNumber || "·";
      stepHead.append(number);
    }
    tracksEl.replaceChildren();
    tracks.forEach((track, trackIndex) => {
      if (trackIndex > 0) {
        const divider = document.createElement("div");
        divider.className = "row-divider";
        divider.setAttribute("aria-hidden", "true");
        tracksEl.append(divider);
      }
      const row = document.createElement("div");
      row.className = "track-row";
      row.style.setProperty("--track-color", track.color);
      const label = document.createElement("div");
      label.className = "track-label";
      label.innerHTML = `<span class="instrument-icon" aria-hidden="true">${track.icon}</span><span><span class="instrument-name">${track.name}</span><span class="instrument-kind">${track.kind}</span></span>`;
      const controls = document.createElement("div");
      controls.className = "track-controls";
      const mixControls = document.createElement("div");
      mixControls.className = "track-mix-controls";
      const sampleControls = document.createElement("div");
      sampleControls.className = "sample-controls";
      const sampleInput = document.createElement("input");
      sampleInput.type = "file";
      sampleInput.accept = "audio/*";
      sampleInput.className = "sample-file-input";
      sampleInput.dataset.sampleFile = track.id;
      sampleInput.setAttribute("aria-label", `Choose audio sample for ${track.name}`);
      const sampleButton = document.createElement("button");
      sampleButton.type = "button";
      sampleButton.className = "sample-button";
      sampleButton.dataset.samplePicker = track.id;
      sampleButton.textContent = "Upload sample";
      const sampleName = document.createElement("span");
      sampleName.className = "sample-name";
      sampleName.dataset.sampleName = track.id;
      const sampleReset = document.createElement("button");
      sampleReset.type = "button";
      sampleReset.className = "sample-reset";
      sampleReset.dataset.sampleReset = track.id;
      sampleReset.textContent = "Reset";
      sampleReset.hidden = true;
      sampleControls.append(sampleInput, sampleButton, sampleName, sampleReset);
      [
        { key: "volume", title: "Volume", min: 0, max: 100, value: track.volume, display: `${track.volume}%` },
        { key: "pan", title: "Pan", min: -100, max: 100, value: track.pan, display: formatPan(track.pan) }
      ].forEach(control => {
        const sliderLabel = document.createElement("label");
        sliderLabel.className = "mix-slider";
        const title = document.createElement("span");
        title.textContent = control.title;
        const slider = document.createElement("input");
        slider.type = "range";
        slider.min = String(control.min);
        slider.max = String(control.max);
        slider.value = String(control.value);
        slider.dataset.track = track.id;
        slider.dataset.trackMix = control.key;
        slider.setAttribute("aria-label", `${track.name} ${control.title.toLowerCase()}`);
        const value = document.createElement("span");
        value.className = "mix-value";
        value.dataset.mixValue = control.key;
        value.textContent = control.display;
        sliderLabel.append(title, slider, value);
        mixControls.append(sliderLabel);
      });
      const mixButtons = document.createElement("div");
      mixButtons.className = "mix-buttons";
      ["muted", "solo"].forEach(key => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "mix-toggle";
        button.dataset.track = track.id;
        button.dataset.trackMix = key;
        button.textContent = key === "muted" ? "Mute" : "Solo";
        button.setAttribute("aria-label", `${key === "muted" ? "Mute" : "Solo"} ${track.name}`);
        button.setAttribute("aria-pressed", String(track[key]));
        button.style.setProperty("--track-color", track.color);
        mixButtons.append(button);
      });
      mixControls.append(sampleControls, mixButtons);
      controls.append(label, mixControls);
      const steps = document.createElement("div");
      steps.className = "steps";
      steps.setAttribute("role", "group");
      steps.setAttribute("aria-label", `${track.name} steps`);
      for (let i = 0; i < stepCount; i++) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `step${track.pattern.includes(i) ? " active" : ""}${beatLabels.has(i) ? " beat-start" : ""}`;
        button.style.setProperty("--track-color", track.color);
        button.dataset.track = track.id;
        button.dataset.step = i;
        button.setAttribute("aria-label", `${track.name}, step ${i + 1}`);
        button.setAttribute("aria-pressed", String(track.pattern.includes(i)));
        button.addEventListener("click", () => {
          const previousState = capturePatternHistory();
          const isActive = button.classList.toggle("active");
          button.setAttribute("aria-pressed", String(isActive));
          syncTrackPatternsFromGrid();
          updatePresetSelection();
          pushPatternHistory(previousState);
          saveState();
        });
        steps.append(button);
      }
      row.append(controls, steps);
      tracksEl.append(row);
    });
  }

  function formatPan(pan) {
    if (pan === 0) return "C";
    return `${pan < 0 ? "L" : "R"} ${Math.abs(pan)}`;
  }
  renderSequencer();
  function keyboardLabel(code) {
    if (!code) return "—";
    if (code.startsWith("Key")) return code.slice(3);
    if (code.startsWith("Digit")) return code.slice(5);
    if (code === "Space") return "Space";
    return code.replace(/^Numpad/, "Num ");
  }

  function flashPad(trackId) {
    document.querySelectorAll(`.pad-map-card[data-pad-track="${trackId}"]`).forEach(card => {
      card.classList.add("pad-active");
      window.setTimeout(() => card.classList.remove("pad-active"), 100);
    });
  }

  function triggerPad(trackId, velocity = 1) {
    const track = tracks.find(item => item.id === trackId);
    if (!track) return;
    const context = audioEngine.getAudio();
    audioEngine.playTrack(context, trackId, context.currentTime, velocity);
    flashPad(trackId);
  }

  function renderPadMapping() {
    const padMapping = document.querySelector("#pad-mapping");
    padMapping.replaceChildren();
    tracks.forEach(track => {
      const card = document.createElement("div");
      card.className = "pad-map-card";
      card.dataset.padTrack = track.id;
      card.style.setProperty("--track-color", track.color);

      const name = document.createElement("div");
      name.className = "pad-map-name";
      name.innerHTML = `<strong>${track.name}</strong><span>KEY / MIDI</span>`;

      const keyButton = document.createElement("button");
      keyButton.type = "button";
      keyButton.className = "pad-key";
      keyButton.dataset.padKey = track.id;
      keyButton.textContent = keyboardLabel(track.keyboard);
      keyButton.title = `Change ${track.name} keyboard mapping`;
      keyButton.setAttribute("aria-label", `${track.name} keyboard mapping: ${keyboardLabel(track.keyboard)}. Click to change.`);

      const midiInput = document.createElement("input");
      midiInput.type = "number";
      midiInput.className = "pad-midi";
      midiInput.min = "0";
      midiInput.max = "127";
      midiInput.value = String(track.midi);
      midiInput.dataset.padMidi = track.id;
      midiInput.setAttribute("aria-label", `${track.name} MIDI note number`);
      midiInput.title = `Enter a MIDI note, or double-click to learn`;

      card.append(name, keyButton, midiInput);
      padMapping.append(card);
    });
  }
  renderPadMapping();

  function updateMidiStatus() {
    if (!midiAccess) {
      document.querySelector("#midi-status").textContent = "Not connected";
      return;
    }
    const inputs = [...midiAccess.inputs.values()].filter(input => input.state !== "disconnected");
    document.querySelector("#midi-status").textContent = inputs.length
      ? `${inputs.length} input${inputs.length === 1 ? "" : "s"} connected`
      : "Connected, no input";
  }

  function bindMidiInputs() {
    if (!midiAccess) return;
    for (const input of midiAccess.inputs.values()) {
      input.onmidimessage = event => {
        const [status, note, velocity = 0] = event.data;
        const command = status & 0xf0;
        if (capturingPadMidi) {
          if (command === 0x90 && velocity > 0) {
            const track = tracks.find(item => item.id === capturingPadMidi);
            track.midi = note;
            const inputElement = document.querySelector(`input[data-pad-midi="${track.id}"]`);
            inputElement.value = String(note);
            capturingPadMidi = null;
            document.querySelector("#midi-status").textContent = `Mapped ${track.name} to note ${note}`;
            saveState();
          }
          return;
        }
        if (command === 0x90 && velocity > 0) {
          const track = tracks.find(item => item.midi === note);
          if (track) triggerPad(track.id, velocity / 127);
        }
      };
    }
    updateMidiStatus();
  }

  async function enableMidi() {
    const button = document.querySelector("#midi-enable");
    if (!navigator.requestMIDIAccess) {
      document.querySelector("#midi-status").textContent = "Web MIDI is not supported";
      button.disabled = true;
      return;
    }
    button.disabled = true;
    document.querySelector("#midi-status").textContent = "Requesting access...";
    try {
      midiAccess = await navigator.requestMIDIAccess({ sysex: false });
      midiAccess.onstatechange = () => {
        bindMidiInputs();
        updateMidiStatus();
      };
      bindMidiInputs();
      button.textContent = "MIDI enabled";
    } catch {
      document.querySelector("#midi-status").textContent = "MIDI access denied";
      button.disabled = false;
    }
  }
  document.querySelector("#midi-enable").addEventListener("click", enableMidi);
  document.querySelector("#pad-mapping").addEventListener("click", event => {
    const keyButton = event.target.closest("button[data-pad-key]");
    if (!keyButton) return;
    capturingPadKey = keyButton.dataset.padKey;
    document.querySelectorAll(".pad-key.learning").forEach(button => button.classList.remove("learning"));
    keyButton.classList.add("learning");
    keyButton.textContent = "Press key";
    keyButton.setAttribute("aria-label", `Press a keyboard key to map ${tracks.find(track => track.id === capturingPadKey).name}`);
  });
  document.querySelector("#pad-mapping").addEventListener("change", event => {
    const midiInput = event.target.closest("input[data-pad-midi]");
    if (!midiInput) return;
    const track = tracks.find(item => item.id === midiInput.dataset.padMidi);
    const note = Number(midiInput.value);
    if (!Number.isInteger(note) || note < 0 || note > 127) {
      midiInput.value = String(track.midi);
      return;
    }
    track.midi = note;
    saveState();
  });
  document.querySelector("#pad-mapping").addEventListener("dblclick", event => {
    const midiInput = event.target.closest("input[data-pad-midi]");
    if (!midiInput) return;
    if (!midiAccess) {
      document.querySelector("#midi-status").textContent = "Enable MIDI before learning a pad";
      return;
    }
    capturingPadMidi = midiInput.dataset.padMidi;
    const track = tracks.find(item => item.id === capturingPadMidi);
    document.querySelector("#midi-status").textContent = `Press a MIDI pad for ${track.name}`;
  });
  document.querySelector("#pad-mapping").addEventListener("contextmenu", event => {
    const keyButton = event.target.closest("button[data-pad-key]");
    if (!keyButton) return;
    event.preventDefault();
    if (!midiAccess) {
      document.querySelector("#midi-status").textContent = "Enable MIDI before learning a pad";
      return;
    }
    capturingPadMidi = keyButton.dataset.padKey;
    document.querySelector("#midi-status").textContent = `Press a MIDI pad for ${tracks.find(track => track.id === capturingPadMidi).name}`;
  });

  updatePresetSelection();
  renderClipTabs();
  renderArrangement();
  renderCustomPatterns();
  document.querySelector("#pattern-library-filter").addEventListener("change", renderCustomPatterns);
  document.querySelector("#pattern-save-form").addEventListener("submit", event => {
    event.preventDefault();
    const nameInput = document.querySelector("#pattern-name");
    const collectionInput = document.querySelector("#pattern-collection");
    const name = nameInput.value.trim();
    if (!name) {
      nameInput.focus();
      return;
    }
    if (customPatterns.length >= 100) {
      saveStatus.textContent = "Custom pattern limit reached (100)";
      return;
    }
    syncTrackPatternsFromGrid();
    customPatterns.unshift({
      id: crypto.randomUUID(),
      name,
      collection: collectionInput.value.trim() || "Uncategorized",
      stepCount,
      timeSignature,
      bpm: Number(tempo.value),
      patterns: Object.fromEntries(tracks.map(track => [track.id, [...track.pattern]]))
    });
    saveCustomPatterns();
    nameInput.value = "";
  });
  sampleLibrary.renderSampleControls();
  tracksEl.addEventListener("click", event => {
    const picker = event.target.closest("button[data-sample-picker]");
    if (picker) {
      tracksEl.querySelector(`input[data-sample-file="${picker.dataset.samplePicker}"]`).click();
      return;
    }
    const reset = event.target.closest("button[data-sample-reset]");
    if (!reset) return;
    sampleLibrary.removeCustomSample(reset.dataset.sampleReset).catch(error => {
      saveStatus.textContent = error.message || "Could not reset sample";
    });
  });
  tracksEl.addEventListener("change", event => {
    const input = event.target;
    if (!input.matches("input[data-sample-file]") || !input.files.length) return;
    sampleLibrary.replaceCustomSample(input.dataset.sampleFile, input.files[0])
      .catch(error => { saveStatus.textContent = error.message || "Could not load sample"; })
      .finally(() => { input.value = ""; });
  });
  tracksEl.addEventListener("input", event => {
    const control = event.target;
    if (!control.dataset.trackMix || !["volume", "pan"].includes(control.dataset.trackMix)) return;
    const track = tracks.find(item => item.id === control.dataset.track);
    if (!track) return;
    track[control.dataset.trackMix] = Number(control.value);
    const value = control.closest(".mix-slider").querySelector(".mix-value");
    value.textContent = control.dataset.trackMix === "volume" ? `${track.volume}%` : formatPan(track.pan);
    audioEngine.updateTrackAudioOutputs();
    saveState();
  });
  tracksEl.addEventListener("click", event => {
    const button = event.target.closest("button[data-track-mix]");
    if (!button || !["muted", "solo"].includes(button.dataset.trackMix)) return;
    const track = tracks.find(item => item.id === button.dataset.track);
    if (!track) return;
    track[button.dataset.trackMix] = !track[button.dataset.trackMix];
    button.setAttribute("aria-pressed", String(track[button.dataset.trackMix]));
    audioEngine.updateTrackAudioOutputs();
    saveState();
  });

  function hashHit(sectionId, trackId, step, bar) {
    const text = `${sectionId}:${trackId}:${step}:${bar}`;
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) / 4294967295;
  }

  function grooveTimingOffset(step, bar) {
    const base = stepSeconds();
    const swingOffset = step % 2 === 1
      ? base * 0.35 * (timingState.swing / 100)
      : 0;
    const groovePattern = [0, 0.7, -0.18, 0.38, -0.08, 0.55, -0.25, 0.24];
    const grooveOffset = groovePattern[(step + bar * 3) % groovePattern.length]
      * base * 0.12 * (timingState.groove / 100);
    return swingOffset + grooveOffset;
  }

  function humanization(step, trackId, bar, sectionId) {
    const amount = timingState.humanize / 100;
    if (!amount) return { offset: 0, velocity: 1 };
    const random = hashHit(sectionId, trackId, step, bar);
    const alternate = hashHit(trackId, sectionId, bar, step) * 2 - 1;
    return {
      offset: alternate * stepSeconds() * 0.075 * amount,
      velocity: Math.max(0.62, Math.min(1.08, 1 - amount * 0.16 + random * amount * 0.32))
    };
  }

  function hitTiming(step, trackId, bar, sectionId) {
    const human = humanization(step, trackId, bar, sectionId);
    return {
      offset: grooveTimingOffset(step, bar) + human.offset,
      velocity: human.velocity
    };
  }

  let playbackBar = 0;

  function scheduleStep(step, time, sectionId = activeSection, bar = playbackBar) {
    const context = audioEngine.getAudio();
    document.querySelectorAll(".step.current").forEach(button => button.classList.remove("current"));
    const delay = Math.max(0, (time - context.currentTime) * 1000);
    const visual = window.setTimeout(() => {
      document.querySelectorAll(`.step[data-step="${step}"]`).forEach(button => button.classList.add("current"));
      window.setTimeout(() => {
        document.querySelectorAll(`.step[data-step="${step}"]`).forEach(button => button.classList.remove("current"));
      }, Math.max(60, stepMs() * 0.8));
    }, delay);
    visualTimers.push(visual);

    const patterns = clips.find(clip => clip.id === sectionId).patterns;
    tracks.forEach(track => {
      if (patterns[track.id].includes(step)) {
        const hit = hitTiming(step, track.id, bar, sectionId);
        audioEngine.playTrack(context, track.id, time + hit.offset, hit.velocity);
      }
    });
  }

  function scheduler() {
    if (arrangementFinishing) return;
    const context = audioEngine.getAudio();
    while (nextTime < context.currentTime + 0.1) {
      const sectionId = playMode === "arrangement" ? arrangement[arrangementIndex] : activeSection;
      if (sectionId && sectionId !== activeSection) switchSection(sectionId, false);
      scheduleStep(nextStep, nextTime, sectionId, playbackBar);
      nextTime += stepMs() / 1000;
      nextStep++;
      if (nextStep === stepCount) {
        nextStep = 0;
        playbackBar++;
        if (playMode === "arrangement") {
          if (arrangementIndex === arrangement.length - 1) {
            if (loopArrangement) {
              arrangementIndex = 0;
              switchSection(arrangement[arrangementIndex], false);
            } else {
              arrangementFinishing = true;
              arrangementStopTimer = window.setTimeout(
                () => setPlaying(false),
                Math.max(0, (nextTime - context.currentTime) * 1000)
              );
              break;
            }
          } else {
            arrangementIndex++;
            switchSection(arrangement[arrangementIndex], false);
          }
        }
      }
    }
  }

  let playbackRequest = 0;
  let startingPlayback = false;

  async function setPlaying(value, mode = playMode) {
    if (value) {
      if (startingPlayback) return;
      if (!playing) {
        startingPlayback = true;
        const request = ++playbackRequest;
        try {
          await sampleLibrary.prepareCustomSamples(audioEngine.getAudio());
        } catch (error) {
          saveStatus.textContent = error.message || "Could not load saved samples";
          startingPlayback = false;
          return;
        }
        if (request !== playbackRequest) return;
        startingPlayback = false;
      }
    } else {
      playbackRequest++;
      startingPlayback = false;
    }
    if (value && playing) {
      window.clearInterval(schedulerTimer);
      visualTimers.forEach(window.clearTimeout);
      visualTimers = [];
      document.querySelectorAll(".step.current").forEach(button => button.classList.remove("current"));
    }
    playing = value;
    if (playing) {
      playMode = mode;
      arrangementIndex = 0;
      arrangementFinishing = false;
      if (playMode === "arrangement" && arrangement.length) switchSection(arrangement[0], false);
    }
    renderClipTabs();
    renderArrangement();
    playButton.setAttribute("aria-pressed", String(playing));
    playButton.setAttribute("aria-label", playing ? "Stop playback" : "Start playback");
    document.querySelector("#step-count").disabled = playing;
    document.querySelector("#time-signature").disabled = playing;
    document.querySelector("#play-label").textContent = playing ? "Beat is playing" : "Start your beat";
    document.querySelector("#play-icon").innerHTML = playing
      ? '<path d="M7 6.5A1.5 1.5 0 0 1 8.5 5h1A1.5 1.5 0 0 1 11 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-1A1.5 1.5 0 0 1 7 17.5v-11Zm6 0A1.5 1.5 0 0 1 14.5 5h1A1.5 1.5 0 0 1 17 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-1a1.5 1.5 0 0 1-1.5-1.5v-11Z"/>'
      : '<path d="M8 5.8c0-.8.9-1.3 1.6-.9l9.1 5.3a1 1 0 0 1 0 1.7l-9.1 5.3A1.1 1.1 0 0 1 8 16.3V5.8Z"/>';
    status.classList.toggle("playing", playing);
    statusText.textContent = playing ? "In the groove" : "Ready to play";
    document.querySelector("#play-arrangement").textContent =
      playing && playMode === "arrangement" ? "Stop arrangement" : "Play arrangement";
    if (playing) {
      audioEngine.getAudio();
      nextStep = 0;
      playbackBar = 0;
      nextTime = audioEngine.getAudioContext().currentTime + 0.05;
      schedulerTimer = window.setInterval(scheduler, 25);
    } else {
      window.clearInterval(schedulerTimer);
      window.clearTimeout(arrangementStopTimer);
      arrangementFinishing = false;
      visualTimers.forEach(window.clearTimeout);
      visualTimers = [];
      document.querySelectorAll(".step.current").forEach(button => button.classList.remove("current"));
      saveState();
    }
  }

  playButton.addEventListener("click", () => {
    if (playing || startingPlayback) setPlaying(false);
    else setPlaying(true, "loop");
  });
  document.querySelector("#play-arrangement").addEventListener("click", () => {
    if (startingPlayback || (playing && playMode === "arrangement")) setPlaying(false);
    else if (arrangement.length) setPlaying(true, "arrangement");
  });
  document.querySelector("#add-arrangement-section").addEventListener("click", () => {
    if (arrangement.length < 32) {
      arrangement.push(activeSection);
      renderArrangement();
      saveState();
    }
  });
  document.querySelector("#loop-arrangement").addEventListener("change", event => {
    loopArrangement = event.currentTarget.checked;
    saveState();
  });
  document.querySelector("#clear").addEventListener("click", () => {
    const previousState = capturePatternHistory();
    document.querySelectorAll(".step.active").forEach(button => {
      button.classList.remove("active");
      button.setAttribute("aria-pressed", "false");
    });
    syncTrackPatternsFromGrid();
    updatePresetSelection();
    pushPatternHistory(previousState);
    saveState();
  });
  document.querySelector("#step-count").addEventListener("change", event => {
    const previousState = capturePatternHistory();
    syncTrackPatternsFromGrid();
    const previousStepCount = stepCount;
    stepCount = Number(event.currentTarget.value);
    clips.forEach(clip => {
      tracks.forEach(track => {
        clip.patterns[track.id] = [...new Set(clip.patterns[track.id].map(step =>
          Math.min(stepCount - 1, Math.round(step * stepCount / previousStepCount))
        ))];
      });
    });
    tracks.forEach(track => {
      track.pattern = [...clips.find(clip => clip.id === activeSection).patterns[track.id]];
    });
    renderSequencer();
    updatePresetSelection();
    pushPatternHistory(previousState);
    saveState();
  });
  document.querySelector("#time-signature").addEventListener("change", event => {
    timeSignature = event.currentTarget.value;
    renderSequencer();
    saveState();
  });
  patternSelect.addEventListener("change", () => {
    const pattern = presets[patternSelect.value];
    if (!pattern) return;
    const previousState = capturePatternHistory();
    tracks.forEach(track => {
      track.pattern = scaledPresetSteps(pattern[track.id]);
      document.querySelectorAll(`.step[data-track="${track.id}"]`).forEach(button => {
        const active = track.pattern.includes(Number(button.dataset.step));
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
    });
    syncTrackPatternsFromGrid();
    pushPatternHistory(previousState);
    saveState();
  });
  document.querySelector("#randomize").addEventListener("click", () => {
    const previousState = capturePatternHistory();
    tracks.forEach(track => {
      track.pattern = Array.from({ length: stepCount }, (_, step) => step)
        .filter(step => {
          const templateStep = Math.floor(step * 16 / stepCount) % 16;
          const probability = {
            kick: templateStep % 4 === 0 ? 0.78 : 0.19,
            snare: templateStep % 8 === 4 ? 0.78 : 0.09,
            hat: templateStep % 2 === 0 ? 0.86 : 0.28,
            clap: templateStep % 8 === 4 ? 0.38 : 0.06
          }[track.id];
          return Math.random() < probability;
        });
      document.querySelectorAll(`.step[data-track="${track.id}"]`).forEach(button => {
        const active = track.pattern.includes(Number(button.dataset.step));
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
    });
    updatePresetSelection();
    syncTrackPatternsFromGrid();
    pushPatternHistory(previousState);
    saveState();
  });
  document.querySelector("#undo").addEventListener("click", undoPatternEdit);
  document.querySelector("#redo").addEventListener("click", redoPatternEdit);
  updateHistoryButtons();
  tempo.addEventListener("input", () => {
    clips.find(clip => clip.id === activeSection).bpm = Number(tempo.value);
    document.querySelector("#tempo-value").textContent = tempo.value;
    saveState();
  });

  ["swing", "groove", "humanize"].forEach(key => {
    const input = document.querySelector(`#${key}`);
    const value = document.querySelector(`#${key}-value`);
    input.value = String(timingState[key]);
    value.textContent = `${timingState[key]}%`;
    input.addEventListener("input", () => {
      timingState[key] = Number(input.value);
      value.textContent = `${timingState[key]}%`;
      saveState();
    });
  });

  const effectControls = [
    { id: "reverb-mix", key: "reverbMix", format: value => `${value}%` },
    { id: "reverb-decay", key: "reverbDecay", format: value => `${(0.7 + value / 100 * 2.3).toFixed(1)} s` },
    { id: "delay-time", key: "delayTime", format: value => `${value} ms` },
    { id: "delay-mix", key: "delayMix", format: value => `${value}%` },
    { id: "delay-feedback", key: "delayFeedback", format: value => `${value}%` },
    { id: "compress-threshold", key: "compressThreshold", format: value => `${value} dB` },
    { id: "compress-ratio", key: "compressRatio", format: value => `${value}:1` },
    { id: "distortion-drive", key: "distortionDrive", format: value => `${value}%` },
    { id: "distortion-mix", key: "distortionMix", format: value => `${value}%` },
    { id: "eq-low", key: "eqLow", format: value => `${value > 0 ? "+" : ""}${value} dB` },
    { id: "eq-mid", key: "eqMid", format: value => `${value > 0 ? "+" : ""}${value} dB` },
    { id: "eq-high", key: "eqHigh", format: value => `${value > 0 ? "+" : ""}${value} dB` },
    { id: "master-volume", key: "masterVolume", format: value => `${value}%` },
    { id: "limiter-threshold", key: "limiterThreshold", format: value => `${value} dB` }
  ];
  effectControls.forEach(control => {
    const input = document.querySelector(`#${control.id}`);
    const value = document.querySelector(`#${control.id}-value`);
    input.value = String(effectState[control.key]);
    value.textContent = control.format(effectState[control.key]);
    input.addEventListener("input", () => {
      const number = Number(input.value);
      effectState[control.key] = number;
      value.textContent = control.format(number);
      audioEngine.updateEffectNodes();
      saveState();
    });
  });

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const recordButton = document.querySelector("#record");
  recordButton.addEventListener("click", () => {
    if (liveRecording) {
      mediaRecorder.stop();
      return;
    }
    const context = audioEngine.getAudio();
    const recorderDestination = audioEngine.getRecorderDestination();
    if (!recorderDestination || typeof MediaRecorder === "undefined") {
      saveStatus.textContent = "Recording is not supported in this browser";
      return;
    }
    const supportedTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
    const mimeType = supportedTypes.find(type => MediaRecorder.isTypeSupported(type));
    mediaRecorder = mimeType ? new MediaRecorder(recorderDestination.stream, { mimeType }) : new MediaRecorder(recorderDestination.stream);
    recordedChunks = [];
    mediaRecorder.addEventListener("dataavailable", event => {
      if (event.data.size) recordedChunks.push(event.data);
    });
    mediaRecorder.addEventListener("stop", () => {
      liveRecording = false;
      recordButton.textContent = "Record";
      recordButton.classList.remove("recording");
      recordButton.setAttribute("aria-pressed", "false");
      setPlaying(false);
      if (recordedChunks.length) {
        const blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || "audio/webm" });
        const extension = blob.type.includes("ogg") ? "ogg" : "webm";
        downloadBlob(blob, `pulse-recording-${new Date().toISOString().replace(/[:.]/g, "-")}.${extension}`);
        statusText.textContent = "Recording downloaded";
      }
    });
    mediaRecorder.start(250);
    liveRecording = true;
    recordButton.textContent = "Stop & download";
    recordButton.classList.add("recording");
    recordButton.setAttribute("aria-pressed", "true");
    if (!playing) setPlaying(true, "loop");
    statusText.textContent = "Recording";
    context.resume();
  });

  function encodeWav(buffer) {
    const channelCount = buffer.numberOfChannels;
    const frameCount = buffer.length;
    const bytesPerSample = 2;
    const blockAlign = channelCount * bytesPerSample;
    const arrayBuffer = new ArrayBuffer(44 + frameCount * blockAlign);
    const view = new DataView(arrayBuffer);
    const writeText = (offset, text) => {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    writeText(0, "RIFF");
    view.setUint32(4, 36 + frameCount * blockAlign, true);
    writeText(8, "WAVE");
    writeText(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channelCount, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bytesPerSample * 8, true);
    writeText(36, "data");
    view.setUint32(40, frameCount * blockAlign, true);

    let offset = 44;
    for (let frame = 0; frame < frameCount; frame++) {
      for (let channel = 0; channel < channelCount; channel++) {
        const sample = Math.max(-1, Math.min(1, buffer.getChannelData(channel)[frame]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += bytesPerSample;
      }
    }
    return new Blob([arrayBuffer], { type: "audio/wav" });
  }

  document.querySelector("#export-wav").addEventListener("click", async () => {
    const exportButton = document.querySelector("#export-wav");
    exportButton.disabled = true;
    exportButton.textContent = "Rendering...";
    saveStatus.textContent = "Rendering offline";
    try {
      await sampleLibrary.prepareCustomSamples(audioEngine.getAudio());
      const bpm = Number(tempo.value);
      const secondsPerStep = 60 / bpm * barQuarterBeats() / stepCount;
      const bars = Number(document.querySelector("#export-count").value);
      const reverbSeconds = 0.7 + effectState.reverbDecay / 100 * 2.3;
      const feedback = effectState.delayFeedback / 100;
      const delayTime = effectState.delayTime / 1000;
      const delayTail = feedback <= 0
        ? delayTime
        : delayTime * Math.log(0.001) / Math.log(Math.max(0.01, feedback));
      const duration = bars * stepCount * secondsPerStep + reverbSeconds + delayTail + 0.5;
      const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OfflineContext) throw new Error("Offline rendering is not supported");
      const offline = new OfflineContext(2, Math.ceil(duration * 44100), 44100);
      for (let bar = 0; bar < bars; bar++) {
        for (let step = 0; step < stepCount; step++) {
          const time = bar * stepCount * secondsPerStep + step * secondsPerStep;
          tracks.forEach(track => {
            if (track.pattern.includes(step)) {
              const hit = hitTiming(step, track.id, bar, activeSection);
              audioEngine.playTrack(offline, track.id, time + hit.offset, hit.velocity);
            }
          });
        }
      }
      const rendered = await offline.startRendering();
      downloadBlob(encodeWav(rendered), `pulse-${timeSignature.replace("/", "-")}-${stepCount}steps-${bpm}bpm-${bars}bar.wav`);
      saveStatus.textContent = "WAV exported";
    } catch (error) {
      saveStatus.textContent = error.message || "Could not export WAV";
    } finally {
      exportButton.disabled = false;
      exportButton.textContent = "Export WAV";
    }
  });

  document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) redoPatternEdit();
        else undoPatternEdit();
        return;
      }
      if (key === "y") {
        event.preventDefault();
        redoPatternEdit();
        return;
      }
    }

    if (capturingPadKey) {
      event.preventDefault();
      if (event.code !== "Escape" && event.code !== "Space") {
        const track = tracks.find(item => item.id === capturingPadKey);
        track.keyboard = event.code;
        renderPadMapping();
        saveState();
      } else {
        renderPadMapping();
        if (event.code === "Space") {
          document.querySelector("#midi-status").textContent = "Space is reserved for playback";
        }
      }
      capturingPadKey = null;
      return;
    }

    const target = event.target instanceof Element ? event.target : document.activeElement;
    const isControl = target && (
      target.matches("button, input, textarea, select") ||
      target.isContentEditable
    );
    if (isControl) return;

    if (event.code === "Space" && !event.repeat) {
      event.preventDefault();
      if (playing || startingPlayback) setPlaying(false);
      else setPlaying(true, "loop");
      return;
    }

    if (!event.repeat) {
      const track = tracks.find(item => item.keyboard === event.code);
      if (track) {
        event.preventDefault();
        triggerPad(track.id);
      }
    }
  });
})();
