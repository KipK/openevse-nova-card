[Français](../fr/guide.md)

# The OpenEVSE Nova card

This card shows your charger on a Home Assistant dashboard, and controls it if you allowed that in Nova.

<img src="../images/card-en.png" alt="The card: charging at 2.5 kW, battery at 64% with a limit of 80%, current slider, mode and buttons" width="360">

## Before you start

- Home Assistant 2026.11 or later. HACS is part of it, under the name **Marketplace**.
- Your charger is already in Home Assistant: in Nova, **Settings** > **MQTT**, the **Home Assistant** option is on ([help](https://github.com/KipK/openevse-nova/blob/main/docs/en/home-assistant.md)).
- To control the charger, also turn on **Accept commands**. Without it, the card only displays.

## Install

With an administrator account:

1. Open **Settings** > **Marketplace** > **Add from link**.
2. Paste `https://github.com/KipK/openevse-nova-card` and add it. Home Assistant asks you to connect GitHub if you have not done so yet.
3. Open **OpenEVSE Nova Card** and select **Install**.
4. Reload the page in your browser.

## Add the card

1. Open your dashboard and select **Edit dashboard**.
2. Select **Add card**, then search for **OpenEVSE Nova**.
3. Choose your charger and save. There is nothing else to set: the card finds the rest.

For two chargers, add two cards.

## Read the card

- **The colour**: green, the car is charging; blue, charging waits or is paused; orange, something limits or blocks charging; red, a problem. The large picture behind repeats the state: a crossed-out plug when no car is connected, a sun when charging on solar, a clock when charging waits.
- **The fill** shows the car battery if Nova knows it, otherwise the progress of the charge limit. The dashed line is the battery limit that you chose.
- **Chosen limit** is your setting. **Allowed** is what Nova permits right now, if that is less. Under the power in kW, the figure in **A** is what the car really takes. Example: you chose 16 A, but load shedding only allows 9.
- **•••** opens the details: car, house, solar, schedule.
- **Plugged in** or **Unplugged**, next to the name, says whether the car is plugged in, whatever the mode.

After a command, the card says that it is asked for until the charger confirms. If the charger refuses, the card says why. It never sends a command again by itself.

## Set a limit

Select **Limits**. Both kinds can be used at the same time:

- **Stop charging** at an energy, a time, a battery level or a range. Example: stop at 80%.
- **Lower the current** for a while. Example: 8 A for 2 hours, while you cook. Your chosen limit then comes back.

The tile shows what is in force: "80 % · 8 A" means stop at 80% and current lowered to 8 A.

## Common problems

**The card is not in the list, or shows an error.** Reload the page. In the mobile app, close the app completely and open it again.

**My charger is not offered.** Check that it is in **Settings** > **Devices & services** > **MQTT**. If not, turn on **Home Assistant** in Nova.

**There are no buttons.** Turn on **Accept commands** in Nova. The card adapts by itself.

**"Charger offline".** Home Assistant no longer hears from the charger: check its power, the Wi-Fi and the MQTT broker.

**The battery or the range is missing.** Nova must receive them first: see [vehicle data](https://github.com/KipK/openevse-nova/blob/main/docs/en/vehicle.md). Without them, the matching limits are not offered.

**"Present your badge to charge".** Your charger asks for a badge: present it to the charger.

**I want to start without a badge from the card.** In Nova, allow the [start without a badge](https://github.com/KipK/openevse-nova/blob/main/docs/en/badges.md#start-without-a-badge). With a car plugged in, the card then shows **Start without badge**. Your version of Nova must pass on this permission: if the button is missing, update the charger.

**"The badge reader does not respond".** No new charge can start, not even without a badge: see [the help of Nova](https://github.com/KipK/openevse-nova/blob/main/docs/en/badges.md).

**Boost is not offered.** It only exists in Solar and Scheduled modes, and not while the charger waits for a badge.

**I cannot change the schedule slots.** They are set in Nova.

Something else? [Report it here](https://github.com/KipK/openevse-nova-card/issues), with the versions of Home Assistant and of the card.
