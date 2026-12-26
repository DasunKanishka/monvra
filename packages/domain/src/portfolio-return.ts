export type ReturnPoint = {
  on: string;
  valueMinor: number | null;
  cashFlowMinor: number;
};

export type ReturnResult =
  { status: 'available'; returnBps: number } | { status: 'unavailable' };

export type BenchmarkPoint = {
  on: string;
  value: number;
};

function daysBetween(start: string, end: string): number {
  const startMs = Date.parse(`${start}T00:00:00.000Z`);
  const endMs = Date.parse(`${end}T00:00:00.000Z`);
  return Math.round((endMs - startMs) / 86_400_000);
}

export function timeWeightedReturn(points: ReturnPoint[]): ReturnResult {
  if (points.length < 2) {
    return { status: 'unavailable' };
  }
  let chained = 1;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    if (previous.valueMinor === null || current.valueMinor === null) {
      return { status: 'unavailable' };
    }
    if (previous.valueMinor === 0) {
      return { status: 'unavailable' };
    }
    chained *=
      (current.valueMinor - current.cashFlowMinor) / previous.valueMinor;
  }
  return {
    status: 'available',
    returnBps: Math.round((chained - 1) * 10_000),
  };
}

export function moneyWeightedReturn(points: ReturnPoint[]): ReturnResult {
  if (points.some((point) => point.valueMinor === null) || points.length < 2) {
    return { status: 'unavailable' };
  }
  const start = points[0]!;
  const flows = points.map((point, index) => {
    if (index === 0) {
      return {
        days: 0,
        amount: -Math.abs(point.cashFlowMinor || point.valueMinor || 0),
      };
    }
    if (index === points.length - 1) {
      return {
        days: daysBetween(start.on, point.on),
        amount: point.valueMinor ?? 0,
      };
    }
    return {
      days: daysBetween(start.on, point.on),
      amount: -point.cashFlowMinor,
    };
  });

  let rate = 0.1;
  for (let iteration = 0; iteration < 50; iteration += 1) {
    let npv = 0;
    let derivative = 0;
    for (const flow of flows) {
      const years = flow.days / 365;
      const factor = (1 + rate) ** years;
      if (factor === 0) {
        return { status: 'unavailable' };
      }
      npv += flow.amount / factor;
      if (years !== 0) {
        derivative -= (years * flow.amount) / ((1 + rate) * factor);
      }
    }
    if (Math.abs(npv) < 1e-7) {
      return { status: 'available', returnBps: Math.round(rate * 10_000) };
    }
    if (derivative === 0) {
      return { status: 'unavailable' };
    }
    rate -= npv / derivative;
    if (!Number.isFinite(rate) || rate <= -0.9999) {
      return { status: 'unavailable' };
    }
  }
  return { status: 'unavailable' };
}

export function compareBenchmark(points: BenchmarkPoint[]):
  | {
      status: 'available';
      startValue: number;
      endValue: number;
      changeBps: number;
    }
  | { status: 'unavailable' } {
  if (points.length < 2) {
    return { status: 'unavailable' };
  }
  const start = points[0]!;
  const end = points[points.length - 1]!;
  if (start.value === 0) {
    return { status: 'unavailable' };
  }
  return {
    status: 'available',
    startValue: start.value,
    endValue: end.value,
    changeBps: Math.round(((end.value - start.value) / start.value) * 10_000),
  };
}
