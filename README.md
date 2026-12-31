# Autotune Karaoke

Karaoke with a queue, phones, and Auto-Tune that follows the key of every song.

![The karaoke screen](docs/scherm.png)

**[Open the karaoke screen](https://roman-james.github.io/autotune-karaoke/)** in Chrome or Brave on a computer. Also available [in Dutch](https://roman-james.github.io/autotune-karaoke/?language=nl).

## How it works

1. Search for a song and click it to put it in the queue. Guests scan the QR code and do the same on their phone.
2. Press space to start.
3. Set up Auto-Tune Artist once in Ableton. The site connects to it by itself. After that the key follows every song. See the [guide](https://roman-james.github.io/autotune-karaoke/guide.html).
4. Turn on your microphone to see live what you sing and which note Auto-Tune puts it on.

Anyone who hasn't sung yet goes before people who already had a turn.

## Search

The list holds about 230,000 songs. On 31 December 2026 YouTube confirmed for every video that it may be embedded; about 133,000 were also checked against the player itself. If a video still refuses, the screen skips it. `groepen.js` has 19 categories with hand-picked favourites and a label per song, `nummers.js` has well-known songs with some known keys, `bieb.txt` (first 100,000) and `bieb2.txt` (loaded after it) have the rest (artist, title, video, labels, best known first). A label is a lowercase letter for the language, a digit for the decade and capitals for the categories; the two filters use the first two. For anything else, press Enter: YouTube opens in its own window with your search. Drag a video onto the karaoke page, or copy its link and go back. No key and no daily limit. The site checks right away whether the video may play here.

## Tech

Plain HTML, CSS and JavaScript, no build step. The screen and the phones talk through two public MQTT servers. Messages are encrypted with a key that is only in the QR code. Code comments are in Dutch.

Uses [MQTT.js](https://github.com/mqttjs/MQTT.js), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) and the typefaces Michroma and Silkscreen.
