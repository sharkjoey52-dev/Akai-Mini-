# Akai Keys

Learn piano with an Akai MPK Mini plugged in over USB. It works like Simply Piano, in the browser.

## Use it
1. Plug the Akai into your computer with USB.
2. Open the app in **Chrome or Edge** (iPhone and iPad browsers can't read MIDI).
3. Click **Allow** when it asks to use your MIDI devices.
4. Pick a lesson.

## Features
- 8 lessons plus Christmas and classic songs
- **Follow** mode waits for you to play the right note
- **Practice** mode keeps time at any tempo from 30 to 220 BPM and repeats, with optional metronome and guide notes
- **Play** mode is one go, scored with stars
- Switch songs from the list at the top; each song remembers its tempo
- **Listen** plays the song first
- Sheet music or falling notes
- Stars are saved on your device

If the app says "wrong octave", press the OCTAVE buttons on the Akai. The app shows C3 to C5.
The drum pads are ignored.

No Akai handy? Click the on-screen keys, or type `A W S E D F T G Y H U J K`.

## Looper and free play
Press **Looper** on the home screen.
- Play any time for free play.
- Tap a track, press **Record**, and play after the 4 clicks. It keeps looping and adding notes until you stop recording.
- **Jet Set sound** switches the chosen track to a funky synth; hit keys harder for a brighter "wow".
- Each track has its own sound, mute and clear. Up to 8 tracks, 1 to 8 bars.
- The Akai pads play drums.

## Drum lessons
Press **Drum lessons**. Ten lessons on the 8 pads, with **Follow**, **Play** and **Listen**. Keys 1 to 8 work too.
Pads 1-8: kick, snare, closed hat, open hat, crash, low tom, high tom, ride.

## Upload sheet music
Click **Upload sheet music** (or drag a file onto the page), pick which hands to play, then press **Play it**.

| File | Works? |
|---|---|
| MusicXML: `.mxl`, `.musicxml`, `.xml` | Yes, best |
| MIDI: `.mid`, `.midi` | Yes |
| PDF or photo | Yes, read on GitHub (see below) |
| MuseScore `.mscz` | Export as MusicXML first |

- **MuseScore:** File → Export → MusicXML.

### PDFs and photos
1. In the app, press **Upload sheet music** and pick the PDF or photo.
2. The first time only, paste a [GitHub token](https://github.com/settings/personal-access-tokens/new) limited to this repo with **Contents: Read and write**.
3. Keep the window open. A GitHub Action reads it with [Audiveris](https://github.com/Audiveris/audiveris) and the song opens after a few minutes.

Printed music works best; handwritten music won't. For photos, lay the page flat in good light and fill the frame.
The reader can get notes wrong, so press **Listen** first. This repo is public, so anyone can see your uploads.

Songs wider than 25 keys are moved by octaves to fit, so some notes may sound higher or lower than written.
Uploads are saved in your browser on that device only.

## Add your own song by typing
In `index.html`, find `SECTIONS` and add a line like:

```js
{ id: "mysong", name: "My Song", tip: "Easy", bpm: 90, notes: "C4 D4 E4:2 C3+E3+G3:4" },
```
