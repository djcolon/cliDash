/** Status of a sensor's last poll attempt. */
export type SensorStatus = 'loading' | 'online' | 'error';

/** Raw JSON payload returned by each climon device endpoint. */
export interface SensorPayload {
  /** Device hostname, e.g. "climon_living_room". */
  h: string;
  /** Temperature in °C. */
  t: number;
  /** Atmospheric pressure in hPa. */
  p: number;
  /** Relative humidity in %. */
  rh: number;
  /** Device uptime in seconds. */
  u: number;
}

/** One sampled data point retained in memory for chart rendering. */
export interface SensorHistoryPoint {
  timestampMs: number;
  temperatureC: number;
  humidityPercent: number;
}

/** UI model for one configured sensor IP address. */
export interface SensorViewModel {
  ip: string;
  identifier: string;
  displayName: string;
  status: SensorStatus;
  temperatureC: number | null;
  pressureHpa: number | null;
  humidityPercent: number | null;
  uptimeSeconds: number | null;
  lastUpdatedMs: number | null;
  errorMessage: string | null;
  history: SensorHistoryPoint[];
}
