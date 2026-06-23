/**
 * @fileoverview Development-only mock sensor server.
 *
 * Spawns three lightweight HTTP servers on ports 3001–3003, each
 * simulating a climon sensor device.  Every request returns a JSON
 * payload that matches the {@link SensorPayload} interface expected by
 * the Angular dashboard, with small random walk values so the charts
 * animate realistically.
 *
 * Run automatically alongside `ng serve` via the `start` npm script.
 * Do NOT deploy this file to production.
 *
 * Payload shape:
 *   h  – hostname string (e.g. "climon_living_room")
 *   t  – temperature in °C
 *   p  – atmospheric pressure in hPa
 *   rh – relative humidity in %
 *   u  – uptime in seconds
 */

'use strict';

const http = require('http');

/** Origin served by `ng serve`; allowed for local CORS requests. */
const DEV_ORIGIN = 'http://localhost:4200';

/**
 * Sensor definitions — each entry describes one simulated device.
 * `base*` values are the midpoints; each poll adds a small random walk
 * so charts show plausible drifting data instead of flat lines.
 *
 * @type {Array<{
 *   port: number,
 *   hostname: string,
 *   baseTemp: number,
 *   basePressure: number,
 *   baseHumidity: number,
 * }>}
 */
const SENSOR_CONFIGS = [
  {
    port: 3001,
    hostname: 'climon_living_room',
    baseTemp: 21.5,
    basePressure: 1013.2,
    baseHumidity: 52,
  },
  {
    port: 3002,
    hostname: 'climon_basement',
    baseTemp: 17.0,
    basePressure: 1013.5,
    baseHumidity: 68,
  },
  {
    port: 3003,
    hostname: 'climon_attic',
    baseTemp: 24.8,
    basePressure: 1012.8,
    baseHumidity: 38,
  },
];

/**
 * Tracks the current drifting state for each sensor so values change
 * continuously across polls rather than jumping to a new random number
 * each time.
 *
 * @type {Map<number, {temp: number, pressure: number, humidity: number,
 *                     startMs: number}>}
 */
const sensorState = new Map(
  SENSOR_CONFIGS.map((cfg) => [
    cfg.port,
    {
      temp: cfg.baseTemp,
      pressure: cfg.basePressure,
      humidity: cfg.baseHumidity,
      startMs: Date.now(),
    },
  ]),
);

/**
 * Returns a random value in the range [−magnitude, +magnitude].
 *
 * @param {number} magnitude  Half-width of the uniform distribution.
 * @returns {number}
 */
function randomDelta(magnitude) {
  return (Math.random() * 2 - 1) * magnitude;
}

/**
 * Clamps a number to [min, max].
 *
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Advances the sensor state by one step using a mean-reverting random
 * walk so values stay realistic over time.
 *
 * @param {number} port  Port number used as the sensor key.
 * @param {{baseTemp: number, basePressure: number,
 *          baseHumidity: number}} cfg  Sensor configuration.
 */
function tickSensorState(port, cfg) {
  const state = sensorState.get(port);

  // Mean-reverting nudge: pull back toward base value by 10 % each tick,
  // then add a small random component.  This prevents unbounded drift.
  state.temp = clamp(
    state.temp + (cfg.baseTemp - state.temp) * 0.1 + randomDelta(0.4),
    cfg.baseTemp - 5,
    cfg.baseTemp + 5,
  );
  state.pressure = clamp(
    state.pressure +
      (cfg.basePressure - state.pressure) * 0.1 +
      randomDelta(0.5),
    cfg.basePressure - 8,
    cfg.basePressure + 8,
  );
  state.humidity = clamp(
    state.humidity +
      (cfg.baseHumidity - state.humidity) * 0.1 +
      randomDelta(1.5),
    cfg.baseHumidity - 15,
    cfg.baseHumidity + 15,
  );
}

/**
 * Adds CORS and content-type response headers so the Angular dev server
 * (localhost:4200) can read cross-origin sensor responses.
 *
 * @param {http.ServerResponse} res
 */
function addCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', DEV_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Accept, Cache-Control',
  );
  res.setHeader('Content-Type', 'application/json');
}

/**
 * Creates and starts an HTTP server for a single sensor.
 *
 * @param {{port: number, hostname: string, baseTemp: number,
 *          basePressure: number, baseHumidity: number}} cfg
 */
function startSensorServer(cfg) {
  const server = http.createServer((req, res) => {
    addCorsHeaders(res);

    // Respond to CORS pre-flight requests immediately.
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method !== 'GET') {
      res.writeHead(405);
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    tickSensorState(cfg.port, cfg);
    const state = sensorState.get(cfg.port);
    const uptimeSeconds = Math.floor((Date.now() - state.startMs) / 1000);

    /** @type {import('./src/app/app').SensorPayload} */
    const payload = {
      h: cfg.hostname,
      t: parseFloat(state.temp.toFixed(2)),
      p: parseFloat(state.pressure.toFixed(1)),
      rh: parseFloat(state.humidity.toFixed(1)),
      u: uptimeSeconds,
    };

    res.writeHead(200);
    res.end(JSON.stringify(payload));
  });

  server.listen(cfg.port, '127.0.0.1', () => {
    console.log(
      `[mock] ${cfg.hostname} listening on http://localhost:${cfg.port}`,
    );
  });

  server.on('error', (err) => {
    console.error(
      `[mock] Failed to start sensor "${cfg.hostname}" on port` +
        ` ${cfg.port}: ${err.message}`,
    );
    process.exit(1);
  });
}

// Start a server for every configured sensor.
SENSOR_CONFIGS.forEach(startSensorServer);
