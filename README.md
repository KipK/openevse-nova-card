# OpenEVSE Nova Card

A Home Assistant dashboard card to monitor and control a charger that runs
[OpenEVSE Nova](https://github.com/KipK/openevse-nova).

<img src="docs/images/card-en.png" alt="The card while charging, with the car battery as a gauge" width="360">

- You choose the charger in the visual editor, and nothing else. The card finds its entities.
- It adapts to what is in use: solar, load shedding, schedule, vehicle data, read-only.
- English and French, light and dark themes.

**Guides: [English](docs/en/guide.md) · [Français](docs/fr/guide.md)**

## Requirements

- Home Assistant 2026.11 or later. Older versions are not tested.
- A charger running OpenEVSE Nova, with MQTT and the **Home Assistant** option on. Turn on **Accept commands** to control it.

## Install

In **Settings** > **Marketplace** > **Add from link**, add `https://github.com/KipK/openevse-nova-card`, then install it.
Add the card **OpenEVSE Nova** to a dashboard and choose the charger.

## Development

```sh
npm ci
npm run demo       # http://127.0.0.1:8124, the card with simulated chargers
npm run check && npm test
npx playwright install chromium webkit && npm run test:e2e
npm run build      # dist/openevse-nova-card.js
```

The card relies on `api/mqtt.md` of OpenEVSE Nova. To release, set the version in `package.json` and push the tag `vX.Y.Z`.

## Licence

[GPL-3.0](LICENSE). Icons: [Material Design Icons](https://github.com/Templarian/MaterialDesign), Apache 2.0.
