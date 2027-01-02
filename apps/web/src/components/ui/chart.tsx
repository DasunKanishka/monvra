import { type PointerEvent, type ReactNode, useState } from 'react';
import { cn } from '../../lib/cn';
import { Table, TableCell, TableHeader } from './table';

export type ChartPoint = { label: string; value: number };

type ChartProps = {
  title: string;
  // An empty list has nothing to show yet. Null means the data is unavailable.
  points: ChartPoint[] | null;
  format: (value: number) => string;
  // For axis labels, where the full format is too long.
  formatTick?: (value: number) => string;
};

export function niceScale(min: number, max: number) {
  if (min === max) {
    if (min === 0) return { low: 0, high: 1, ticks: [0] };
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  const rough = (max - min) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step =
    magnitude * [1, 2, 5, 10].find((factor) => factor * magnitude >= rough)!;
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  const ticks = Array.from({ length: last - first + 1 }, (_, index) =>
    Number(((first + index) * step).toPrecision(12)),
  );
  return { low: ticks[0]!, high: ticks.at(-1)!, ticks };
}

function Frame({
  title,
  points,
  children,
}: {
  title: string;
  points: ChartPoint[] | null;
  children: (points: ChartPoint[]) => ReactNode;
}) {
  return (
    <figure className="min-w-0">
      <figcaption className="text-title-md text-on-surface">{title}</figcaption>
      {points?.length ? (
        children(points)
      ) : (
        <p className="mt-gutter-sm flex h-40 items-center justify-center rounded border border-outline-variant bg-surface px-gutter-md text-center text-body-md text-on-surface-variant">
          {points ? 'Nothing to show yet.' : 'This data is unavailable.'}
        </p>
      )}
    </figure>
  );
}

// The svg has no viewBox, so positions are percentages and strokes, corners,
// and markers keep their size at every width.
function Plot({
  title,
  points,
  format,
  formatTick = format,
  fromZero,
  marks,
}: Omit<ChartProps, 'points'> & {
  points: ChartPoint[];
  fromZero?: boolean;
  marks: (y: (value: number) => number, active: number) => ReactNode;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const active = Math.min(hovered ?? points.length - 1, points.length - 1);
  const shown = points[active]!;
  const values = points.map((point) => point.value);
  const lowest = points[values.indexOf(Math.min(...values))]!;
  const highest = points[values.indexOf(Math.max(...values))]!;
  const { low, high, ticks } = niceScale(
    fromZero ? Math.min(0, lowest.value) : lowest.value,
    fromZero ? Math.max(0, highest.value) : highest.value,
  );
  const y = (value: number) => ((high - value) / (high - low)) * 100;

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - left) / width) * points.length);
    setHovered(Math.max(0, Math.min(points.length - 1, index)));
  }

  return (
    <>
      <p className="mt-gutter-xs text-body-sm text-on-surface-variant">
        {shown.label}{' '}
        <strong className="font-semibold text-on-surface">
          {format(shown.value)}
        </strong>
      </p>
      <div className="mt-gutter-md grid grid-cols-[auto_minmax(0,1fr)] gap-x-gutter-sm gap-y-gutter-xs text-label-md text-on-surface-variant">
        <div
          aria-hidden="true"
          className="flex h-40 flex-col-reverse justify-between text-right whitespace-nowrap tabular-nums"
        >
          {ticks.map((tick) => (
            <span key={tick} className="flex h-0 items-center justify-end">
              {formatTick(tick)}
            </span>
          ))}
        </div>
        <div
          className="h-40"
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHovered(null)}
        >
          <svg
            role="img"
            aria-label={`${title}. ${points.length} values from ${points[0]!.label} to ${points.at(-1)!.label}. Lowest ${format(lowest.value)} in ${lowest.label}, highest ${format(highest.value)} in ${highest.label}.`}
            className="size-full overflow-visible"
          >
            {/* Browsers expose a nested svg as another, unnamed image. */}
            <g aria-hidden="true">
              {ticks.map((tick) => (
                <line
                  key={tick}
                  x1="0"
                  x2="100%"
                  y1={`${y(tick)}%`}
                  y2={`${y(tick)}%`}
                  className={
                    tick === 0 ? 'stroke-outline' : 'stroke-outline-variant'
                  }
                />
              ))}
              {marks(y, active)}
            </g>
          </svg>
        </div>
        <div
          aria-hidden="true"
          className={cn(
            'col-start-2 pt-gutter-xs',
            points.length <= 6
              ? 'grid auto-cols-fr grid-flow-col text-center'
              : 'flex justify-between',
          )}
        >
          {(points.length <= 6 ? points : [points[0]!, points.at(-1)!]).map(
            (point, index) => (
              <span key={index}>{point.label}</span>
            ),
          )}
        </div>
      </div>
      <details className="mt-gutter-sm">
        <summary className="flex min-h-11 w-fit cursor-pointer items-center text-label-lg text-on-surface underline underline-offset-4">
          View as a table
        </summary>
        <Table label={`${title}, as a table`}>
          <thead>
            <tr>
              <TableHeader>Label</TableHeader>
              <TableHeader numeric>Value</TableHeader>
            </tr>
          </thead>
          <tbody>
            {points.map((point, index) => (
              <tr key={index}>
                <TableCell>{point.label}</TableCell>
                <TableCell numeric>{format(point.value)}</TableCell>
              </tr>
            ))}
          </tbody>
        </Table>
      </details>
    </>
  );
}

export function BarChart({ points, ...props }: ChartProps) {
  return (
    <Frame title={props.title} points={points}>
      {(data) => (
        <Plot
          {...props}
          points={data}
          fromZero
          marks={(y, active) =>
            data.map(({ value }, index) => (
              // Clips the corners at the baseline, so only the far end is round.
              <svg
                key={index}
                x={`${(index / data.length) * 100}%`}
                width={`${100 / data.length}%`}
                y={`${y(Math.max(0, value))}%`}
                height={`${Math.abs(y(value) - y(0))}%`}
                overflow="hidden"
              >
                <rect
                  rx="4"
                  style={{
                    x: 'calc(50% - min(12px, 35%))',
                    y: value < 0 ? '-4px' : '0px',
                    width: 'min(24px, 70%)',
                    height: 'calc(100% + 4px)',
                  }}
                  className={
                    index === active ? 'fill-secondary' : 'fill-primary'
                  }
                />
              </svg>
            ))
          }
        />
      )}
    </Frame>
  );
}

export function LineChart({ points, ...props }: ChartProps) {
  return (
    <Frame title={props.title} points={points}>
      {(data) => {
        const x = (index: number) => ((index + 0.5) / data.length) * 100;
        return (
          <Plot
            {...props}
            points={data}
            marks={(y, active) => (
              <>
                <line
                  x1={`${x(active)}%`}
                  x2={`${x(active)}%`}
                  y1="0"
                  y2="100%"
                  className="stroke-outline"
                />
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  width="100%"
                  height="100%"
                  overflow="visible"
                >
                  <polyline
                    points={data
                      .map(({ value }, index) => `${x(index)},${y(value)}`)
                      .join(' ')}
                    fill="none"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    className="stroke-primary"
                  />
                </svg>
                <circle
                  cx={`${x(active)}%`}
                  cy={`${y(data[active]!.value)}%`}
                  r="5"
                  strokeWidth="2"
                  className="fill-primary stroke-canvas"
                />
              </>
            )}
          />
        );
      }}
    </Frame>
  );
}

// The order is checked for colour blindness in both themes. Keep it.
const series = [
  { fill: 'fill-series-1', swatch: 'bg-series-1' },
  { fill: 'fill-series-2', swatch: 'bg-series-2' },
  { fill: 'fill-series-3', swatch: 'bg-series-3' },
  { fill: 'fill-series-4', swatch: 'bg-series-4' },
  { fill: 'fill-series-5', swatch: 'bg-series-5' },
  { fill: 'fill-outline', swatch: 'bg-outline' },
];

const share = new Intl.NumberFormat('en', {
  style: 'percent',
  maximumFractionDigits: 1,
});

// Shows five parts in the order given. Later parts are added up as Other.
export function AllocationChart({
  title,
  points,
  format,
}: Omit<ChartProps, 'formatTick'>) {
  const total = points?.reduce((sum, point) => sum + point.value, 0);
  const usable = points?.some((point) => point.value < 0)
    ? null
    : total === 0
      ? []
      : points;
  return (
    <Frame title={title} points={usable}>
      {(data) => {
        const rest = data.slice(5);
        const parts = rest.length
          ? [
              ...data.slice(0, 5),
              {
                label: 'Other',
                value: rest.reduce((sum, point) => sum + point.value, 0),
              },
            ]
          : data;
        const fraction = (value: number) => value / total!;
        const starts = parts.map((_, index) =>
          parts
            .slice(0, index)
            .reduce((sum, part) => sum + fraction(part.value) * 100, 0),
        );
        return (
          <>
            <svg
              role="img"
              aria-label={`${title}. ${parts.map((part) => `${part.label} ${share.format(fraction(part.value))}`).join(', ')}.`}
              className="mt-gutter-md h-7 w-full"
            >
              {parts.map((part, index) => (
                <rect
                  key={index}
                  height="100%"
                  rx="4"
                  style={{
                    x: `calc(${starts[index]}% + 1px)`,
                    width: `max(0px, calc(${fraction(part.value) * 100}% - 2px))`,
                  }}
                  className={series[index]!.fill}
                />
              ))}
            </svg>
            <ul className="mt-gutter-md grid grid-cols-[auto_minmax(0,1fr)_auto_auto] gap-x-gutter-sm gap-y-gutter-xs text-body-md">
              {parts.map((part, index) => (
                <li
                  key={index}
                  className="col-span-full grid grid-cols-subgrid items-center"
                >
                  <span
                    aria-hidden="true"
                    className={cn('size-3 rounded-xs', series[index]!.swatch)}
                  />
                  <span>{part.label}</span>
                  <span className="text-right whitespace-nowrap tabular-nums">
                    {format(part.value)}
                  </span>
                  <span className="text-right whitespace-nowrap text-on-surface-variant tabular-nums">
                    {share.format(fraction(part.value))}
                  </span>
                </li>
              ))}
            </ul>
          </>
        );
      }}
    </Frame>
  );
}
