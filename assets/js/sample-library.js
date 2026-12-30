export function createSampleLibrary({ tracks, tracksEl, getAudio, saveStatus }) {
  const customSamples = new Map();
  const decodedSamples = new Map();
  let sampleBuffers = new WeakMap();
  let sampleDatabasePromise;
  let storedSamplesPromise;

  function openSampleDatabase() {
    if (!sampleDatabasePromise) {
      sampleDatabasePromise = new Promise((resolve, reject) => {
        if (!("indexedDB" in window)) {
          reject(new Error("Sample storage is not supported in this browser"));
          return;
        }
        const request = window.indexedDB.open("pulse-drum-machine-samples", 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains("samples")) {
            request.result.createObjectStore("samples", { keyPath: "trackId" });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error("Could not open sample storage"));
        request.onblocked = () => reject(new Error("Sample storage is blocked by another tab"));
      });
    }
    return sampleDatabasePromise;
  }

  function sampleStoreRequest(mode, action) {
    return openSampleDatabase().then(database => new Promise((resolve, reject) => {
      const transaction = database.transaction("samples", mode);
      const request = action(transaction.objectStore("samples"));
      let result;
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(new Error("Could not access saved samples"));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(new Error("Could not save sample changes"));
      transaction.onabort = () => reject(new Error("Sample storage transaction was cancelled"));
    }));
  }

  function loadStoredSamples() {
    if (!storedSamplesPromise) {
      storedSamplesPromise = sampleStoreRequest("readonly", store => store.getAll()).then(records => {
        records.forEach(record => {
          if (tracks.some(track => track.id === record.trackId) &&
              record.file instanceof Blob && typeof record.name === "string") {
            customSamples.set(record.trackId, { file: record.file, name: record.name });
          }
        });
        renderSampleControls();
      });
    }
    return storedSamplesPromise;
  }

  async function prepareCustomSamples(context) {
    try {
      await loadStoredSamples();
    } catch (error) {
      if (customSamples.size) throw error;
      saveStatus.textContent = error.message || "Sample storage is unavailable";
    }
    for (const [trackId, sample] of customSamples) {
      if (!decodedSamples.has(trackId)) {
        const decoded = await context.decodeAudioData(await sample.file.arrayBuffer());
        decodedSamples.set(trackId, {
          sampleRate: decoded.sampleRate,
          channels: Array.from({ length: decoded.numberOfChannels }, (_, channel) =>
            new Float32Array(decoded.getChannelData(channel))
          )
        });
      }
    }
  }

  function getCustomSampleBuffer(context, trackId) {
    const data = decodedSamples.get(trackId);
    if (!data) return null;
    let buffers = sampleBuffers.get(context);
    if (!buffers) {
      buffers = new Map();
      sampleBuffers.set(context, buffers);
    }
    if (!buffers.has(trackId)) {
      const buffer = context.createBuffer(data.channels.length, data.channels[0].length, data.sampleRate);
      data.channels.forEach((channel, index) => buffer.getChannelData(index).set(channel));
      buffers.set(trackId, buffer);
    }
    return buffers.get(trackId);
  }

  function renderSampleControls() {
    tracks.forEach(track => {
      const sample = customSamples.get(track.id);
      const name = tracksEl.querySelector(`[data-sample-name="${track.id}"]`);
      const picker = tracksEl.querySelector(`[data-sample-picker="${track.id}"]`);
      const reset = tracksEl.querySelector(`[data-sample-reset="${track.id}"]`);
      if (!name || !picker || !reset) return;
      name.textContent = sample?.name || "";
      name.title = sample?.name || "";
      picker.textContent = sample ? "Replace sample" : "Upload sample";
      reset.hidden = !sample;
    });
  }

  async function replaceCustomSample(trackId, file) {
    const track = tracks.find(item => item.id === trackId);
    if (!track || !file || !file.size || (file.type && !file.type.startsWith("audio/"))) {
      throw new Error("Choose a valid audio file");
    }
    const context = getAudio();
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    const sample = { file, name: file.name };
    await sampleStoreRequest("readwrite", store => store.put({ trackId, ...sample }));
    customSamples.set(trackId, sample);
    decodedSamples.set(trackId, {
      sampleRate: decoded.sampleRate,
      channels: Array.from({ length: decoded.numberOfChannels }, (_, channel) =>
        new Float32Array(decoded.getChannelData(channel))
      )
    });
    sampleBuffers = new WeakMap();
    renderSampleControls();
    saveStatus.textContent = `Sample loaded for ${track.name}`;
  }

  async function removeCustomSample(trackId) {
    const track = tracks.find(item => item.id === trackId);
    if (!track || !customSamples.has(trackId)) return;
    await sampleStoreRequest("readwrite", store => store.delete(trackId));
    customSamples.delete(trackId);
    decodedSamples.delete(trackId);
    sampleBuffers = new WeakMap();
    renderSampleControls();
    saveStatus.textContent = `Default ${track.name} restored`;
  }

  return {
    prepareCustomSamples,
    getCustomSampleBuffer,
    renderSampleControls,
    replaceCustomSample,
    removeCustomSample
  };
}
