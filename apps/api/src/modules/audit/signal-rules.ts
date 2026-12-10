export type SignalRule =
  | 'failed_2fa'
  | 'volume'
  | 'new_device'
  | 'device_mismatch'
  | 'two_networks'
  | 'new_network'
  | 'off_hours'
  | 'account_change';
export type SignalLevel = 'high' | 'review' | 'info';

export const SIGNAL_LEVEL: Record<SignalRule, SignalLevel> = {
  failed_2fa: 'high',
  volume: 'high',
  new_device: 'review',
  device_mismatch: 'review',
  two_networks: 'info',
  new_network: 'info',
  off_hours: 'info',
  account_change: 'info',
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Signals are evaluated over the last 7 days, whatever period the screen shows. */
export const SIGNAL_WINDOW_DAYS = 7;
/** The usual behaviour is learnt over the 90 days before the signal window. */
export const BASELINE_DAYS = 90;
/** "Unusual" rules stay silent until the user has 14 days of history. */
export const MIN_HISTORY_MS = 14 * DAY_MS;
/** failed_2fa: at least 3 failed codes within a sliding hour. */
export const FAILED_2FA_COUNT = 3;
export const FAILED_2FA_WINDOW_MS = HOUR_MS;
/** volume: distinct patients in a civil hour above max(3 × usual hourly peak, 20). */
export const VOLUME_PEAK_FACTOR = 3;
export const VOLUME_FLOOR = 20;
/** two_networks: two networks of the same IP family less than 10 min apart (IPv4 ↔ IPv6 on one box is normal). */
export const TWO_NETWORKS_WINDOW_MS = 10 * 60 * 1000;
/** off_hours: an hour of the week holding under 10 % of the share of the user's busiest hour (relative, so a long working week is never "off hours"). */
export const OFF_HOURS_RATIO = 0.1;
/** device_mismatch: one device id seen with two browser/OS labels within 24 h. */
export const DEVICE_MISMATCH_WINDOW_MS = DAY_MS;
export const SIGNAL_TIME_ZONE = 'Europe/Paris';
