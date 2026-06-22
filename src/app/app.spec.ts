import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { App } from './app';

describe('App', () => {
  let component: App;
  let fixture: ComponentFixture<App>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App, HttpClientTestingModule],
    }).compileComponents();

    fixture = TestBed.createComponent(App);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should create the app component', () => {
    expect(component).toBeTruthy();
  });

  it('should have appTitle defined', () => {
    expect(component.appTitle).toBe('Sensor Dashboard');
  });

  it('should build chart data for temperature and humidity history', () => {
    const now = Date.now();
    const chartData = component.buildChart([
      { timestampMs: now - 60_000, temperatureC: 20, humidityPercent: 40 },
      { timestampMs: now - 30_000, temperatureC: 21, humidityPercent: 42 },
      { timestampMs: now, temperatureC: 22, humidityPercent: 45 },
    ]);

    expect(chartData).toBeTruthy();
    expect(chartData?.tempPath).toMatch(/^M/);
    expect(chartData?.humidityPath).toMatch(/^M/);
    expect(chartData?.tempTicks.length).toBeGreaterThan(0);
    expect(chartData?.humidityTicks.length).toBeGreaterThan(0);
    expect(chartData?.xTicks.length).toBeGreaterThan(0);
  });

  it('should return null for empty chart data', () => {
    const chartData = component.buildChart([]);
    expect(chartData).toBeNull();
  });

  it('should format uptime correctly', () => {
    expect(component.formatUptime(null)).toBe('n/a');
    expect(component.formatUptime(0)).toBe('0d 0h 0m 0s');
    expect(component.formatUptime(3661)).toContain('h');
    expect(component.formatUptime(86400)).toContain('1d');
  });

  it('should track by sensor IP', () => {
    const sensor1 = { ip: '192.168.1.1' } as any;
    const sensor2 = { ip: '192.168.1.2' } as any;

    expect(component.trackBySensorIp(0, sensor1)).toBe('192.168.1.1');
    expect(component.trackBySensorIp(1, sensor2)).toBe('192.168.1.2');
  });
});
