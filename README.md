# Autotune Karaoke

Karaoke met een wachtrij, telefoons en Auto-Tune dat vanzelf de goede toonsoort pakt.

![Het karaokescherm](docs/scherm.png)

**[Open het karaokescherm](https://roman-james.github.io/autotune-karaoke/)** in Chrome op een computer.

## Zo werkt het

1. Zoek een nummer en klik erop. Het komt in de wachtrij. Gasten scannen de QR-code en doen het op hun telefoon.
2. Druk op de spatiebalk om te starten.
3. Koppel Auto-Tune Artist één keer via Ableton. Daarna gaat de toonsoort bij elk nummer mee. Zie de [uitleg](https://roman-james.github.io/autotune-karaoke/uitleg.html).
4. Zet je microfoon aan om live te zien wat je zingt en op welke noot Auto-Tune het zet.

Wie nog niet heeft gezongen, komt eerder aan de beurt dan iemand die al geweest is.

## Zoeken

In `nummers.js` staan 377 karaokevideo's die op andere sites mogen spelen. Voor al het andere zoekt de site op YouTube. Daarvoor is een gratis sleutel van Google nodig, die je in het menu invult. De sleutel blijft in je browser en staat niet in deze repository.

## Techniek

Gewone HTML, CSS en JavaScript, zonder bouwstap. Scherm en telefoons praten via twee openbare MQTT-servers. De berichten zijn versleuteld met een sleutel die alleen in de QR-code staat.

Gebruikt [MQTT.js](https://github.com/mqttjs/MQTT.js), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) en de lettertypes Michroma, Silkscreen en Archivo.
