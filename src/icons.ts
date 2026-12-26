/** Material Design Icons (Apache-2.0), the set of Home Assistant. They are in the card, so it draws them at once. */
import {
  mdiAlertOctagonOutline, mdiAlertOutline, mdiBatteryCharging60, mdiCalendarClock, mdiCarElectric, mdiClockOutline, mdiClose, mdiCurrentAc,
  mdiDotsHorizontal, mdiEvStation, mdiFlagCheckered, mdiHomeLightningBoltOutline, mdiLanDisconnect, mdiLightningBolt, mdiMapMarkerDistance,
  mdiPause, mdiPauseCircleOutline, mdiPlay, mdiPower, mdiPowerPlug, mdiPowerPlugOffOutline, mdiRocketLaunch, mdiStop, mdiTimerOutline, mdiTimerSand,
  mdiWhiteBalanceSunny, mdiWifiOff,
} from '@mdi/js';
import { html, type TemplateResult } from 'lit';

const PATHS = {
  more: mdiDotsHorizontal, close: mdiClose, alert: mdiAlertOutline,
  charging: mdiEvStation, connected: mdiCarElectric, unplugged: mdiPowerPlugOffOutline, paused: mdiPauseCircleOutline, waiting: mdiClockOutline,
  reached: mdiFlagCheckered, shedding: mdiHomeLightningBoltOutline, fault: mdiAlertOctagonOutline, link: mdiLanDisconnect, offline: mdiWifiOff,
  normal: mdiLightningBolt, off: mdiPower, solar: mdiWhiteBalanceSunny, scheduled: mdiCalendarClock, boost: mdiRocketLaunch,
  energy: mdiLightningBolt, time: mdiTimerOutline, current: mdiCurrentAc, soc: mdiBatteryCharging60, range: mdiMapMarkerDistance, limit: mdiFlagCheckered,
  slow: mdiTimerSand, plugged: mdiPowerPlug,
  pause: mdiPause, resume: mdiPlay, stop: mdiStop,
} as const;
export type IconName = keyof typeof PATHS;

export function icon(name: IconName): TemplateResult {
  return html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d=${PATHS[name]}></path></svg>`;
}

/** Nova can add a mode that this version does not know. */
export function modeIcon(mode: string): IconName {
  return mode === 'off' || mode === 'solar' || mode === 'scheduled' ? mode : 'normal';
}
