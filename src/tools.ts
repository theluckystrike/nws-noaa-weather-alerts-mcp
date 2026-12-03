// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getActiveAlerts,
  getAlertSummaryByState,
  getHourlyForecast,
  getPointForecast,
  getStationObservations,
  InputError,
  REPO,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'nws-noaa-weather-alerts',
  metaDescription:
    'Live National Weather Service (NOAA) active severe weather alerts, 7-day point forecasts, hourly forecasts, and station observations over MCP.',
  intro:
    'Live National Weather Service (NOAA) active severe weather alerts, 7-day point forecasts, hourly grid forecasts, and airport station observations.',
};

export const TOOL_INFO = [
  {
    name: 'get_active_alerts',
    blurb: 'Fetch active NWS severe weather warnings, watches, and advisories filtered by state, coordinates, severity, urgency, or event type.',
  },
  {
    name: 'get_point_forecast',
    blurb: 'Resolve any US latitude/longitude to its NWS gridpoint and retrieve the 7-day day/night forecast.',
  },
  {
    name: 'get_hourly_forecast',
    blurb: 'Retrieve hour-by-hour NWS temperature, precipitation probability, humidity, and wind forecast for any US coordinate.',
  },
  {
    name: 'get_station_observations',
    blurb: 'Fetch the latest surface weather observation for an ICAO station ID (e.g. KDCA, KJFK) or nearest station to a coordinate.',
  },
  {
    name: 'get_alert_summary_by_state',
    blurb: 'Retrieve nationwide active NWS weather alert counts split by land, marine, region, and state.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream NWS API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'get_active_alerts',
    {
      title: 'Get active NWS weather alerts',
      description:
        'Retrieve currently active National Weather Service alerts (warnings, watches, advisories) filtered by US state/area, point coordinate, severity, urgency, or event name.',
      inputSchema: {
        area: z.string().length(2).optional().describe('2-letter US state or marine area code (e.g. "CA", "FL", "TX").'),
        point: z.string().optional().describe('Coordinate formatted as "latitude,longitude" (e.g. "38.8894,-77.0352").'),
        severity: z.enum(['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown']).optional().describe('Alert severity filter.'),
        urgency: z.enum(['Immediate', 'Expected', 'Future', 'Past', 'Unknown']).optional().describe('Alert urgency filter.'),
        event: z.string().optional().describe('Exact NWS event type (e.g. "Tornado Warning", "Flood Watch").'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum alerts to return (default 20).'),
      },
      annotations: { title: 'Get active NWS weather alerts', ...RO },
    },
    wrap((a: any) => getActiveAlerts(fetchText, a))
  );

  server.registerTool(
    'get_point_forecast',
    {
      title: 'Get NWS 7-day point forecast',
      description:
        'Resolve a US latitude/longitude via api.weather.gov/points and fetch the official 7-day NWS period forecast.',
      inputSchema: {
        latitude: z.number().min(-90).max(90).describe('Latitude in decimal degrees (e.g. 38.8894).'),
        longitude: z.number().min(-180).max(180).describe('Longitude in decimal degrees (e.g. -77.0352).'),
        periods: z.number().int().min(1).max(14).optional().describe('Number of 12-hour forecast periods to return (1-14, default 14).'),
      },
      annotations: { title: 'Get NWS 7-day point forecast', ...RO },
    },
    wrap((a: any) => getPointForecast(fetchText, a))
  );

  server.registerTool(
    'get_hourly_forecast',
    {
      title: 'Get NWS hourly weather forecast',
      description:
        'Resolve a US latitude/longitude via api.weather.gov/points and fetch the official NWS hourly temperature, precipitation probability, humidity, and wind forecast.',
      inputSchema: {
        latitude: z.number().min(-90).max(90).describe('Latitude in decimal degrees (e.g. 40.7128).'),
        longitude: z.number().min(-180).max(180).describe('Longitude in decimal degrees (e.g. -74.0060).'),
        hours: z.number().int().min(1).max(72).optional().describe('Number of upcoming hours to return (1-72, default 24).'),
      },
      annotations: { title: 'Get NWS hourly weather forecast', ...RO },
    },
    wrap((a: any) => getHourlyForecast(fetchText, a))
  );

  server.registerTool(
    'get_station_observations',
    {
      title: 'Get latest NWS station observations',
      description:
        'Fetch the latest METAR/surface weather observation (temperature, dewpoint, humidity, wind, pressure, visibility) for an ICAO station ID or nearest station to a coordinate.',
      inputSchema: {
        station_id: z.string().min(3).max(8).optional().describe('ICAO/NWS station identifier (e.g. "KDCA", "KJFK", "KORD").'),
        latitude: z.number().min(-90).max(90).optional().describe('Latitude to find nearest observation station if station_id is omitted.'),
        longitude: z.number().min(-180).max(180).optional().describe('Longitude to find nearest observation station if station_id is omitted.'),
      },
      annotations: { title: 'Get latest NWS station observations', ...RO },
    },
    wrap((a: any) => getStationObservations(fetchText, a))
  );

  server.registerTool(
    'get_alert_summary_by_state',
    {
      title: 'Get NWS active alert summary by state',
      description:
        'Retrieve nationwide active NWS weather alert counts across land, marine, regions, and states, or query the exact count for a specific state.',
      inputSchema: {
        state_code: z.string().length(2).optional().describe('Optional 2-letter US state code to check (e.g. "CA", "FL").'),
        top_n: z.number().int().min(1).max(60).optional().describe('Number of top states/areas to list when state_code is omitted (default 15).'),
      },
      annotations: { title: 'Get NWS active alert summary by state', ...RO },
    },
    wrap((a: any) => getAlertSummaryByState(fetchText, a))
  );

  return server;
}
