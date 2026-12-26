# OpenEVSE Nova Card

A Home Assistant dashboard card to monitor and control a charger that runs
[OpenEVSE Nova](https://github.com/KipK/openevse-nova).

> **In development.** There is no release yet, so the card cannot be installed.

## How it will work

- You choose the charger in the visual editor, and nothing else. The card finds its entities.
- It uses only the entities that Nova announces through MQTT discovery.
- Texts are in English and French, following the language of Home Assistant.

## Requirements

- Home Assistant 2026.11 or later.
- A charger running OpenEVSE Nova, with MQTT and the **Home Assistant** option on.

## Licence

[GPL-3.0](LICENSE)
