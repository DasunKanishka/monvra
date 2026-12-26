export async function mockReportDashboard(url: string): Promise<Response> {
  const suffix = url.slice('/api/reports/dashboard'.length);
  const entries = await Promise.all(
    ['overview', 'budget', 'cash', 'investments', 'business'].map(
      async (name) => {
        const response = await fetch(`/api/reports/${name}${suffix}`);
        return [
          name,
          {
            status: response.ok ? 200 : 400,
            body: await response.json(),
          },
        ] as const;
      },
    ),
  );
  return Response.json(Object.fromEntries(entries));
}
