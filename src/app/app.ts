import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { SensorChart } from './sensor-chart/sensor-chart';
import {
  SensorPayload,
  SensorViewModel,
} from './sensor.types';

@Component({
  selector: 'app-root',
  imports: [CommonModule, SensorChart],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App implements OnInit {
  /** Poll interval for each sensor endpoint. */
  private static readonly POLL_INTERVAL_MS = 10_000;

  /** Max in-memory chart points kept per sensor while dashboard is open. */
  private static readonly HISTORY_POINT_LIMIT = 180;

  /** Number of network attempts for each poll cycle. */
  private static readonly MAX_FETCH_ATTEMPTS = 3;

  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private pollTimerId: ReturnType<typeof setInterval> | null = null;
  private readonly pollingInProgress = signal(false);

  readonly appTitle = 'Sensor Dashboard';
  protected readonly sensors = signal<SensorViewModel[]>([]);
  protected readonly loadError = signal<string | null>(null);
  protected readonly updatedAtMs = signal<number | null>(null);
  protected readonly onlineCount = computed(
    () => this.sensors().filter((sensor) => sensor.status === 'online').length,
  );

  public constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.pollTimerId !== null) {
        clearInterval(this.pollTimerId);
      }
    });
  }

  /** Initializes dashboard polling once the component is created. */
  public async ngOnInit(): Promise<void> {
    await this.loadSensorIpsAndStartPolling();
  }

  /**
   * Converts sensor uptime in seconds to a compact display string.
   */
  formatUptime(seconds: number | null): string {
    if (seconds === null) {
      return 'n/a';
    }

    const days = Math.floor(seconds / 86_400);
    const hours = Math.floor((seconds % 86_400) / 3_600);
    const minutes = Math.floor((seconds % 3_600) / 60);
    const secs = Math.floor(seconds % 60);

    return `${days}d ${hours}h ${minutes}m ${secs}s`;
  }

  /**
   * Formats a timestamp for display in local time.
   */
  protected formatTimestamp(timestampMs: number | null): string {
    if (timestampMs === null) {
      return 'never';
    }

    return new Date(timestampMs).toLocaleTimeString();
  }

  /**
   * Removes the climon_ prefix for easier display in the dashboard.
   */
  private makeDisplayName(identifier: string): string {
    return identifier.startsWith('climon_')
      ? identifier.slice('climon_'.length)
      : identifier;
  }

  /**
   * TrackBy function for *ngFor to improve rendering performance.
   */
  trackBySensorIp(index: number, sensor: SensorViewModel): string {
    return sensor.ip;
  }

  /**
   * Loads the runtime-editable IP file and starts the recurring poll cycle.
   */
  private async loadSensorIpsAndStartPolling(): Promise<void> {
    try {
      const ipListText = await firstValueFrom(
        this.http.get('./sensors.txt', {
          responseType: 'text',
          headers: {
            'Cache-Control': 'no-cache',
          },
        }),
      );

      const ipAddresses = this.parseIpList(ipListText ?? '');

      if (ipAddresses.length === 0) {
        this.loadError.set(
          'No sensor IP addresses found in sensors.txt at project root.',
        );
        return;
      }

      this.sensors.set(
        ipAddresses.map((ip) => ({
          ip,
          identifier: ip,
          displayName: ip,
          status: 'loading',
          temperatureC: null,
          pressureHpa: null,
          humidityPercent: null,
          uptimeSeconds: null,
          lastUpdatedMs: null,
          errorMessage: null,
          history: [],
        })),
      );

      await this.pollAllSensors();
      this.pollTimerId = setInterval(() => {
        void this.pollAllSensors();
      }, App.POLL_INTERVAL_MS);
    } catch (error) {
      this.loadError.set(
        this.errorToMessage(error, 'Failed to load sensors.txt.'),
      );
    }
  }

  /**
   * Parses IP lines from sensors.txt while allowing comments and blanks.
   */
  private parseIpList(rawText: string): string[] {
    return rawText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));
  }

  /**
   * Polls every configured sensor once, with overlap protection.
   */
  private async pollAllSensors(): Promise<void> {
    if (this.pollingInProgress()) {
      return;
    }

    this.pollingInProgress.set(true);
    const sensorSnapshot = this.sensors();

    try {
      await Promise.all(
        sensorSnapshot.map((sensor) => this.refreshSensorByIp(sensor.ip)),
      );
      this.updatedAtMs.set(Date.now());
    } finally {
      this.pollingInProgress.set(false);
    }
  }

  /**
   * Polls one sensor with retry/backoff and updates its UI state.
   */
  private async refreshSensorByIp(ip: string): Promise<void> {
    try {
      const payload = await this.fetchSensorWithRetry(ip);
      const now = Date.now();

      this.sensors.update((currentSensors) =>
        currentSensors.map((sensor) => {
          if (sensor.ip !== ip) {
            return sensor;
          }

          const nextHistory = [
            ...sensor.history,
            {
              timestampMs: now,
              temperatureC: payload.t,
              humidityPercent: payload.rh,
            },
          ].slice(-App.HISTORY_POINT_LIMIT);

          return {
            ...sensor,
            identifier: payload.h,
            displayName: this.makeDisplayName(payload.h),
            status: 'online',
            temperatureC: payload.t,
            pressureHpa: payload.p,
            humidityPercent: payload.rh,
            uptimeSeconds: payload.u,
            lastUpdatedMs: now,
            errorMessage: null,
            history: nextHistory,
          };
        }),
      );
    } catch (error) {
      this.sensors.update((currentSensors) =>
        currentSensors.map((sensor) => {
          if (sensor.ip !== ip) {
            return sensor;
          }

          return {
            ...sensor,
            status: 'error',
            errorMessage: this.errorToMessage(
              error,
              `Failed to fetch sensor at ${ip}.`,
            ),
          };
        }),
      );
    }
  }

  /**
   * Fetches one sensor endpoint and retries with exponential backoff.
   */
  private async fetchSensorWithRetry(ip: string): Promise<SensorPayload> {
    let currentError: unknown = null;

    for (
      let attempt = 1;
      attempt <= App.MAX_FETCH_ATTEMPTS;
      attempt += 1
    ) {
      try {
        return await firstValueFrom(
          this.http.get<SensorPayload>(this.toSensorUrl(ip), {
            headers: {
              Accept: 'application/json',
              'Cache-Control': 'no-cache',
            },
          }),
        );
      } catch (error) {
        currentError = error;

        if (attempt < App.MAX_FETCH_ATTEMPTS) {
          const delayMs = 500 * 2 ** (attempt - 1);
          await this.sleep(delayMs);
        }
      }
    }

    throw currentError;
  }

  /**
   * Ensures sensor addresses use unencrypted HTTP unless already explicit.
   */
  private toSensorUrl(ipOrUrl: string): string {
    if (
      ipOrUrl.startsWith('http://') ||
      ipOrUrl.startsWith('https://')
    ) {
      return ipOrUrl;
    }

    return `http://${ipOrUrl}`;
  }

  /** Pauses execution for retry backoff handling. */
  private async sleep(delayMs: number): Promise<void> {
    await new Promise<void>((resolve) => {
      setTimeout(() => resolve(), delayMs);
    });
  }

  /** Converts unknown errors into actionable text for operators. */
  private errorToMessage(error: unknown, fallbackMessage: string): string {
    if (error instanceof Error && error.message.length > 0) {
      return `${fallbackMessage} ${error.message}`;
    }

    return fallbackMessage;
  }
}
