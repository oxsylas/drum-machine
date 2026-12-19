# Pulse Drum Machine

A simple, browser-based 16-step drum machine. It creates its sounds in the browser with the Web Audio API, so there are no audio files or dependencies to install.

## Use it

1. Open [`index.html`](index.html) in a modern browser, or serve this folder locally:
   ```sh
   python3 -m http.server 8000
   ```
   Then visit <http://localhost:8000>.
2. Click **Start your beat** to begin playback. Your browser may ask for permission to play audio on the first interaction.
3. Click any step in the Kick, Snare, Hi-hat, or Clap row to turn that hit on or off. The 16-step pattern loops continuously.
4. Adjust the BPM slider to change the tempo (60–180 BPM).
5. Click **Clear pattern** to turn off all steps.

You can also press **Space** to start or stop playback when focus is not in a button or input.
