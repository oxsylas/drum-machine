# Pulse Drum Machine

A simple, browser-based drum machine with configurable 8-, 16-, or 32-step patterns and 4/4, 3/4, or 6/8 time signatures. It creates its sounds in the browser with the Web Audio API, so there are no audio files or dependencies to install.

## Project structure

- `index.html` contains the page markup.
- `assets/app.css` contains the application styles.
- `assets/app.js` coordinates the application and UI.
- `assets/js/config.js` defines instruments, presets, and effect defaults.
- `assets/js/audio-engine.js` owns Web Audio playback and effects.
- `assets/js/sample-library.js` handles uploaded sample storage and decoding.

The app uses native JavaScript modules and browser APIs; no build step or package installation is required. Serve the folder locally because browsers restrict module loading from `file://` URLs.

## Use it

1. Serve this folder locally:
   ```sh
   python3 -m http.server 8000
   ```
   Then visit <http://localhost:8000>.
2. Choose a starting point: **Classic**, **Four on the floor**, **Breakbeat**, **Half-time**, or **Empty**. Click **Surprise me** to generate a new beat.
3. Choose **8**, **16**, or **32** steps per bar and a **4/4**, **3/4**, or **6/8** time signature. The grid is evenly divided across each bar; BPM remains based on quarter notes.
4. Use sections **A–D** to edit separate patterns. Each section is saved independently.
5. Click **Add section** to append the selected section to the arrangement. Use each section's selector and arrows to change the order, add repeats, or remove entries. Enable **Loop arrangement** to repeat the sequence.
6. Click **Play arrangement** to play the sequence and stop at its end, or **Start your beat** to loop the selected section continuously.
7. Click any step in the Kick, Snare, Hi-hat, or Clap row to turn that hit on or off.
8. Adjust each track's volume and left/right pan, or use **Mute** and **Solo** to shape the mix. These settings are saved in this browser and also apply to WAV export.
9. Adjust the BPM slider to set the selected section's tempo (60–180 BPM). During arrangement playback, the tempo changes automatically whenever the arrangement moves to a section. Click **Clear pattern** to turn off all steps in the selected section.
10. Choose **1**, **2**, or **4** bars, then click **Export WAV** to render a downloadable WAV file.
11. Click **Record** to capture live playback in WebM or OGG, then click **Stop & download** to save it.
12. Shape the master mix with reverb, delay, compression, distortion, three-band EQ, output gain, and a limiter. Effect settings are saved in this browser and are applied to live playback, recording, and WAV export.
13. Adjust **Swing**, **Groove**, and **Humanize** to shift off-beat timing and add deterministic per-hit timing and velocity variation. Timing settings are saved and applied to live playback and WAV export.
14. Use **Upload sample** beside any track to replace its synthesized sound with an audio file. Samples are saved in this browser, used for live playback and WAV export, and can be replaced or cleared with **Reset**.
15. Play sounds live with the **Pad mapping** controls. The defaults are A, S, D, and F for Kick, Snare, Hi-hat, and Clap. Click a key button and press another key to remap it; enter a MIDI note number or double-click it to learn a connected pad. Enable MIDI from the status bar to connect a MIDI device.

16. Use **Undo** and **Redo**, or press **Ctrl/Cmd+Z** and **Ctrl/Cmd+Shift+Z** (**Ctrl+Y** also redoes), to step through pattern edits, preset changes, clear actions, randomization, and step-count changes.
17. Enter a name and collection under **Custom patterns** to save the selected section. Load saved patterns later, rename them or move them between collections by editing their fields, filter by collection, or delete patterns you no longer need.

Your sections, custom pattern library, mixer, effects, and uploaded samples are saved in this browser. Custom patterns are stored locally and are not uploaded. You can also press **Space** to start or stop playback when focus is not in a button or input.
