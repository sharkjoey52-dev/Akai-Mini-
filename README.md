# Akai Keys

Learn piano with an Akai MPK Mini plugged in over USB. It works like Simply Piano, in the browser.

## Use it
1. Plug the Akai into your computer with USB.
2. Open the app in **Chrome or Edge** (iPhone and iPad browsers can't read MIDI).
3. Click **Allow** when it asks to use your MIDI devices.
4. Pick a lesson.

## Features
- 8 lessons plus Christmas and classic songs
- **Learn** mode waits for the right note
- **Play** mode keeps time with a metronome and scores you
- **Listen** plays the song first
- Sheet music or falling notes
- Stars are saved on your device

If the app says "wrong octave", press the OCTAVE buttons on the Akai. The app shows C3 to C5.
The drum pads are ignored.

No Akai handy? Click the on-screen keys, or type `A W S E D F T G Y H U J K`.

## Add your own song
In `index.html`, find `SECTIONS` and add a line like:

```js
{ id: "mysong", name: "My Song", tip: "Easy", bpm: 90, notes: "C4 D4 E4:2 C3+E3+G3:4" },
```
