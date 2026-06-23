import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ViewEncapsulation,
  afterNextRender,
  effect,
  inject,
  input,
  viewChild,
  ElementRef,
} from '@angular/core';
import {
  curveMonotoneX,
  extent,
  line,
  scaleLinear,
  scaleTime,
  select,
  timeFormat,
} from 'd3';
import { SensorHistoryPoint } from '../sensor.types';

/**
 * Fixed chart canvas height in pixels.
 * The width is fluid — it fills the host element's client width.
 */
const CHART_HEIGHT = 160;

/**
 * Space reserved around the plot area for axes and labels (pixels).
 * Right margin is intentionally larger to accommodate the "RH" label
 * and percentage tick labels rendered by the right y-axis.
 */
const MARGIN = { top: 12, right: 40, bottom: 28, left: 50 };

/**
 * Responsive dual-axis chart component for temperature and humidity
 * history.
 *
 * D3 renders directly into a bare `<svg>` element.  The chart redraws
 * automatically when:
 *  - the `history` input signal changes (new poll data arrives), or
 *  - the host element is resized (responsive layout on mobile/desktop).
 *
 * `ViewEncapsulation.None` is required because D3 appends SVG children
 * at runtime, bypassing Angular's template compiler, so the generated
 * attribute-selector that scoped CSS relies on would never be applied
 * to those dynamic nodes.  All selectors are namespaced under the
 * `.sensor-chart-host` host class to prevent global bleed.
 */
@Component({
  selector: 'app-sensor-chart',
  templateUrl: './sensor-chart.html',
  styleUrl: './sensor-chart.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Required for D3-generated SVG children — see component JSDoc.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'sensor-chart-host' },
})
export class SensorChart {
  /**
   * Array of timestamped readings to plot.
   * Provided by the parent sensor card.
   */
  readonly history = input<SensorHistoryPoint[]>([]);

  /**
   * Human-readable sensor name used in the SVG `aria-label`.
   */
  readonly sensorName = input<string>('');

  /**
   * Reference to the bare `<svg>` element that D3 draws into.
   * Undefined before the view has been initialised.
   */
  private readonly svgRef =
    viewChild<ElementRef<SVGSVGElement>>('chart');

  private readonly destroyRef = inject(DestroyRef);
  private resizeObserver: ResizeObserver | null = null;

  public constructor() {
    /**
     * Re-render whenever the `history` signal changes.
     *
     * Because `renderChart` also reads `this.svgRef()`, the effect
     * implicitly tracks that signal too.  This means the chart draws
     * itself on the very first render cycle after the view initialises
     * (when `svgRef` transitions from undefined → ElementRef) without
     * any extra lifecycle hook.
     */
    effect(() => {
      this.renderChart(this.history());
    });

    /**
     * Wire up the ResizeObserver once the DOM is ready so the chart
     * redraws on every container width change (orientation change,
     * browser resize, etc.).
     */
    afterNextRender(() => {
      this.setupResizeObserver();
    });

    this.destroyRef.onDestroy(() => {
      this.resizeObserver?.disconnect();
    });
  }

  /**
   * Attaches a `ResizeObserver` to the SVG's parent element.
   * Triggers a full D3 redraw on any dimension change.
   */
  private setupResizeObserver(): void {
    const host = this.svgRef()?.nativeElement?.parentElement;
    if (!host) {
      return;
    }

    this.resizeObserver = new ResizeObserver(() => {
      this.renderChart(this.history());
    });
    this.resizeObserver.observe(host);
  }

  /**
   * Clears the SVG canvas and redraws the chart from scratch using D3.
   *
   * Clearing and redrawing on every call is intentional: the dataset
   * is small (≤180 points) and a full redraw is simpler and safer than
   * a D3 enter/update/exit cycle when both the data and the container
   * dimensions can change simultaneously.
   *
   * @param history - Timestamped sensor readings to plot.
   */
  private renderChart(history: SensorHistoryPoint[]): void {
    const svgEl = this.svgRef()?.nativeElement;
    if (!svgEl) {
      // View not yet initialised — the effect will re-run once svgRef
      // transitions from undefined to the element reference.
      return;
    }

    // Use clientWidth so the chart fits after padding/borders are
    // applied; fall back to offsetWidth in case the element is not
    // yet visible (e.g. hidden tab), then to a sensible default.
    const containerWidth =
      svgEl.parentElement?.clientWidth ||
      svgEl.parentElement?.offsetWidth ||
      320;

    const { top, right, bottom, left } = MARGIN;
    const innerWidth = containerWidth - left - right;
    const innerHeight = CHART_HEIGHT - top - bottom;

    const svg = select(svgEl)
      .attr('width', containerWidth)
      .attr('height', CHART_HEIGHT)
      .attr('role', 'img')
      .attr(
        'aria-label',
        `Temperature and humidity history for ${this.sensorName()}`,
      );

    // Full clear — safe because the dataset is small.
    svg.selectAll('*').remove();

    if (history.length === 0) {
      svg
        .append('text')
        .attr('x', containerWidth / 2)
        .attr('y', CHART_HEIGHT / 2)
        .attr('text-anchor', 'middle')
        .attr('dominant-baseline', 'middle')
        .attr('class', 'sc-empty-label')
        .text('Waiting for data…');
      return;
    }

    // Translate the root group to honour the margins.
    const g = svg
      .append('g')
      .attr('transform', `translate(${left},${top})`);

    // ----------------------------------------------------------------
    // Scales
    // ----------------------------------------------------------------

    const timeDomain = extent(
      history,
      (d) => new Date(d.timestampMs),
    ) as [Date, Date];

    const [tMin, tMax] = extent(
      history,
      (d) => d.temperatureC,
    ) as [number, number];

    const [hMin, hMax] = extent(
      history,
      (d) => d.humidityPercent,
    ) as [number, number];

    const xScale = scaleTime()
      .domain(timeDomain)
      .range([0, innerWidth]);

    /**
     * Pad the temperature domain by ±2 °C so the line is never flush
     * against the chart edge, then snap to nice round numbers.
     */
    const tempScale = scaleLinear()
      .domain([tMin - 2, tMax + 2])
      .range([innerHeight, 0])
      .nice();

    /**
     * Clamp humidity domain to [0, 100] and pad by ±5 % for headroom.
     */
    const humidityScale = scaleLinear()
      .domain([Math.max(0, hMin - 5), Math.min(100, hMax + 5)])
      .range([innerHeight, 0])
      .nice();

    // ----------------------------------------------------------------
    // Horizontal grid lines (aligned to temperature y-axis ticks)
    // ----------------------------------------------------------------

    const tempTicks = tempScale.ticks(4);

    g.append('g')
      .attr('class', 'sc-grid')
      .selectAll<SVGLineElement, number>('line')
      .data(tempTicks)
      .enter()
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', (d) => tempScale(d))
      .attr('y2', (d) => tempScale(d));

    // ----------------------------------------------------------------
    // Data lines
    // ----------------------------------------------------------------

    /**
     * Constructs a monotone cubic spline line generator for the given
     * y accessor.  Monotone interpolation avoids artificial extrema
     * between real data points.
     */
    const mkLine = (
      yFn: (d: SensorHistoryPoint) => number,
    ) =>
      line<SensorHistoryPoint>()
        .x((d) => xScale(new Date(d.timestampMs)))
        .y(yFn)
        .curve(curveMonotoneX);

    g.append('path')
      .datum(history)
      .attr('class', 'sc-temp-line')
      .attr('d', mkLine((d) => tempScale(d.temperatureC)));

    g.append('path')
      .datum(history)
      .attr('class', 'sc-humidity-line')
      .attr('d', mkLine((d) => humidityScale(d.humidityPercent)));

    // ----------------------------------------------------------------
    // Left y-axis — temperature
    // ----------------------------------------------------------------

    const leftAxisG = g
      .append('g')
      .attr('class', 'sc-axis sc-y-left');

    tempTicks.forEach((tick) => {
      const tg = leftAxisG
        .append('g')
        .attr('transform', `translate(0,${tempScale(tick)})`);

      tg.append('line').attr('x1', 0).attr('x2', -6);
      tg.append('text')
        .attr('x', -8)
        .attr('y', 4)
        .attr('text-anchor', 'end')
        .text(`${tick.toFixed(0)}°C`);
    });

    // Axis label positioned above the top tick.
    leftAxisG
      .append('text')
      .attr('class', 'sc-axis-label')
      .attr('x', -8)
      .attr('y', -8)
      .attr('text-anchor', 'end')
      .text('Temp');

    // ----------------------------------------------------------------
    // Right y-axis — relative humidity
    // ----------------------------------------------------------------

    const humidityTicks = humidityScale.ticks(4);

    const rightAxisG = g
      .append('g')
      .attr('class', 'sc-axis sc-y-right')
      .attr('transform', `translate(${innerWidth},0)`);

    humidityTicks.forEach((tick) => {
      const tg = rightAxisG
        .append('g')
        .attr('transform', `translate(0,${humidityScale(tick)})`);

      tg.append('line').attr('x1', 0).attr('x2', 6);
      tg.append('text')
        .attr('x', 10)
        .attr('y', 4)
        .attr('text-anchor', 'start')
        .text(`${tick.toFixed(0)}%`);
    });

    rightAxisG
      .append('text')
      .attr('class', 'sc-axis-label')
      .attr('x', 10)
      .attr('y', -8)
      .attr('text-anchor', 'start')
      .text('RH');

    // ----------------------------------------------------------------
    // X-axis — time
    // ----------------------------------------------------------------

    const xFormat = timeFormat('%H:%M');

    const xAxisG = g
      .append('g')
      .attr('class', 'sc-axis sc-x-axis')
      .attr('transform', `translate(0,${innerHeight})`);

    xAxisG
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth);

    xScale.ticks(4).forEach((tick) => {
      const tg = xAxisG
        .append('g')
        .attr('transform', `translate(${xScale(tick)},0)`);

      tg.append('line').attr('y1', 0).attr('y2', 6);
      tg.append('text')
        .attr('y', 18)
        .attr('text-anchor', 'middle')
        .text(xFormat(tick));
    });
  }
}
