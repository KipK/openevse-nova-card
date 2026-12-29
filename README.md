# OpenEVSE Nova Card

A Home Assistant dashboard card to monitor and control a charger that runs
[OpenEVSE Nova](https://github.com/KipK/openevse-nova).

<table>
  <tr>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/card-en.png" alt="The card on a phone, light theme: charging from the sun, battery at 64 % with a limit of 80 %" width="320"><br>Light</td>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/card-dark.png" alt="The same card, dark theme" width="320"><br>Dark</td>
  </tr>
</table>

On a wide dashboard column, the controls move beside the state:

<img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/wide-light.png" alt="The wide card, light theme" width="660">

<img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/wide-dark.png" alt="The wide card, dark theme" width="660">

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

## More screenshots

All pictures show made-up values.

### States

<table>
  <tr>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-unplugged.png" alt="No car connected: grey, crossed-out plug" width="250"><br>No car connected</td>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-charging.png" alt="Charging: green, charging station" width="250"><br>Charging</td>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-schedule.png" alt="Waiting for its schedule slot: blue, clock, battery at 41 %" width="250"><br>Waiting for its schedule slot</td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-shedding.png" alt="Slowed by load shedding: orange, house" width="250"><br>Slowed by load shedding</td>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-paused.png" alt="Paused by the user: blue, pause sign" width="250"><br>Paused by the user</td>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-boost.png" alt="Boost: green, rocket" width="250"><br>Boost</td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-reached.png" alt="Charge limit reached: blue, flag" width="250"><br>Charge limit reached</td>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-fault.png" alt="Charger fault: red, warning sign" width="250"><br>Charger fault</td>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-offline.png" alt="Charger offline: grey, no signal" width="250"><br>Charger offline</td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-solar-unplugged.png" alt="Solar mode, no car: blue, crossed-out plug, the badge says Unplugged" width="250"><br>Solar mode, no car</td>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-badge.png" alt="Waiting for a badge: orange, pause sign" width="250"><br>Waiting for a badge</td>
  </tr>
</table>

### Read-only

Without **Accept commands** in Nova, the card is smaller and has no controls.

<img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/state-readonly.png" alt="The read-only card while charging" width="250">

### Windows

<table>
  <tr>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/window-limit.png" alt="Window of the limits, to stop at an energy, a time, a battery level or a range" width="250"><br>Limits: stop charging</td>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/window-current.png" alt="Window of the limits, to lower the current for a while" width="250"><br>Limits: lower the current</td>
    <td align="center" valign="top"><img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/window-mode.png" alt="Window to choose the charging mode" width="250"><br>Charging mode</td>
  </tr>
</table>

The details, in columns on a computer:

<img src="https://raw.githubusercontent.com/KipK/openevse-nova-card/main/docs/images/window-details.png" alt="Window with all the values, in columns" width="760">

## Development

```sh
npm ci
npm run demo       # http://127.0.0.1:8124, the card with simulated chargers
npm run check && npm test
npx playwright install chromium webkit && npm run test:e2e
npm run build      # dist/openevse-nova-card.js
npm run screenshots # docs/images, after a change of the look
```

The card relies on `api/mqtt.md` of OpenEVSE Nova. To release, set the version in `package.json` and push the tag `vX.Y.Z`.

## Licence

[GPL-3.0](LICENSE). Icons: [Material Design Icons](https://github.com/Templarian/MaterialDesign), Apache 2.0.
