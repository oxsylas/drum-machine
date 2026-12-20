# Pulse Drum Machine

A simple, browser-based 16-step drum machine. It creates its sounds in the browser with the Web Audio API, so there are no audio files or dependencies to install.

## Use it

1. Open [`index.html`](index.html) in a modern browser, or serve this folder locally:
   ```sh
   python3 -m http.server 8000
   ```
   Then visit <http://localhost:8000>.
2. Choose a starting point: **Classic**, **Four on the floor**, **Breakbeat**, **Half-time**, or **Empty**. Click **Surprise me** to generate a new beat.
3. Click any step in the Kick, Snare, Hi-hat, or Clap row to turn that hit on or off. The 16-step pattern loops continuously.
4. Click **Start your beat** to begin playback. Your browser may ask for permission to play audio on the first interaction.
5. Adjust the BPM slider to change the tempo (60–180 BPM).
6. Click **Clear pattern** to turn off all steps.
7. Choose **1**, **2**, or **4** bars, then click **Export WAV** to render a downloadable WAV file.
8. Click **Record** to capture the live mix in WebM or OGG, adjust the beat while recording, and click **Stop & download** to save it.

Your pattern and tempo are saved automatically in this browser. You can also press **Space** to start or stop playback when focus is not in a button or input.
