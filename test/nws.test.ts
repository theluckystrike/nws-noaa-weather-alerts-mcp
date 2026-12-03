import { describe, expect, it } from 'vitest';
import {
  getActiveAlerts,
  getAlertSummaryByState,
  getHourlyForecast,
  getPointForecast,
  getStationObservations,
  InputError,
} from '../src/core.js';
import { normalizeProtocolVersion } from '../src/worker.js';
import { TOOL_INFO } from '../src/tools.js';
import type { FetchText } from '../src/types.js';

const ALERTS_JSON = JSON.stringify({
  updated: '2026-12-03T00:00:00Z',
  features: [
    {
      id: 'urn:oid:2.49.0.1.840.0.1',
      properties: {
        id: 'urn:oid:2.49.0.1.840.0.1',
        event: 'High Wind Warning',
        headline: 'High Wind Warning issued December 3',
        severity: 'Severe',
        urgency: 'Immediate',
        certainty: 'Observed',
        areaDesc: 'Los Angeles County Mountains',
        senderName: 'NWS Los Angeles/Oxnard CA',
        sent: '2026-12-03T00:00:00-08:00',
        effective: '2026-12-03T00:00:00-08:00',
        onset: '2026-12-03T00:00:00-08:00',
        expires: '2026-12-03T18:00:00-08:00',
        instruction: 'Secure loose objects.',
        description: 'Damaging winds expected.',
      },
    },
  ],
});

const POINT_JSON = JSON.stringify({
  properties: {
    gridId: 'LWX',
    gridX: 97,
    gridY: 71,
    timeZone: 'America/New_York',
    forecast: 'https://api.weather.gov/gridpoints/LWX/97,71/forecast',
    forecastHourly: 'https://api.weather.gov/gridpoints/LWX/97,71/forecast/hourly',
    observationStations: 'https://api.weather.gov/gridpoints/LWX/97,71/stations',
    relativeLocation: { properties: { city: 'Washington', state: 'DC' } },
  },
});

const FORECAST_JSON = JSON.stringify({
  properties: {
    generatedAt: '2026-12-03T00:00:00Z',
    periods: [
      {
        number: 1,
        name: 'Today',
        startTime: '2026-12-03T06:00:00-05:00',
        endTime: '2026-12-03T18:00:00-05:00',
        isDaytime: true,
        temperature: 52,
        temperatureUnit: 'F',
        probabilityOfPrecipitation: { value: 10 },
        relativeHumidity: { value: 55 },
        windSpeed: '10 mph',
        windDirection: 'NW',
        shortForecast: 'Partly Sunny',
        detailedForecast: 'Partly sunny with a high near 52.',
      },
    ],
  },
});

const STATIONS_JSON = JSON.stringify({
  features: [{ properties: { stationIdentifier: 'KDCA' } }],
});

const OBS_JSON = JSON.stringify({
  properties: {
    timestamp: '2026-12-03T00:52:00+00:00',
    textDescription: 'Clear',
    temperature: { value: 10.0 },
    dewpoint: { value: 2.0 },
    relativeHumidity: { value: 58.2 },
    windSpeed: { value: 14.8 },
    windDirection: { value: 310 },
    barometricPressure: { value: 101850 },
    visibility: { value: 16093 },
  },
});

const COUNT_JSON = JSON.stringify({
  total: 120,
  land: 45,
  marine: 75,
  regions: { AL: 40, PA: 20 },
  areas: { CA: 12, AK: 8, FL: 4 },
});

const mockFetch: FetchText = async (url) => {
  if (url.includes('/alerts/active/count')) return COUNT_JSON;
  if (url.includes('/alerts/active')) return ALERTS_JSON;
  if (url.includes('/points/')) return POINT_JSON;
  if (url.includes('/forecast/hourly')) return FORECAST_JSON;
  if (url.includes('/forecast')) return FORECAST_JSON;
  if (url.includes('/stations/KDCA/observations/latest')) return OBS_JSON;
  if (url.includes('/stations')) return STATIONS_JSON;
  throw new Error(`Unexpected URL: ${url}`);
};

describe('nws-noaa-weather-alerts-mcp', () => {
  it('registers all 5 expected tools', () => {
    expect(TOOL_INFO.map((t) => t.name)).toEqual([
      'get_active_alerts',
      'get_point_forecast',
      'get_hourly_forecast',
      'get_station_observations',
      'get_alert_summary_by_state',
    ]);
  });

  it('getActiveAlerts returns parsed alerts without sending limit param', async () => {
    const res = await getActiveAlerts(mockFetch, { area: 'ca', severity: 'Severe', limit: 5 });
    expect(res.count).toBe(1);
    expect(res.alerts[0].event).toBe('High Wind Warning');
    expect(res.source_url).toContain('area=CA');
    expect(res.source_url).not.toContain('limit=');
  });

  it('getActiveAlerts rejects invalid area code', async () => {
    await expect(getActiveAlerts(mockFetch, { area: 'California' })).rejects.toThrow(InputError);
  });

  it('getActiveAlerts rejects malformed point string', async () => {
    await expect(getActiveAlerts(mockFetch, { point: 'dc' })).rejects.toThrow(InputError);
  });

  it('getPointForecast resolves gridpoint and returns periods', async () => {
    const res = await getPointForecast(mockFetch, { latitude: 38.8894, longitude: -77.0352 });
    expect(res.location.city).toBe('Washington');
    expect(res.periods[0].temperature).toBe(52);
  });

  it('getPointForecast rejects out-of-range latitude', async () => {
    await expect(getPointForecast(mockFetch, { latitude: 120, longitude: -77 })).rejects.toThrow(InputError);
  });

  it('getHourlyForecast resolves hourly grid forecast', async () => {
    const res = await getHourlyForecast(mockFetch, { latitude: 38.8894, longitude: -77.0352, hours: 12 });
    expect(res.hour_count).toBe(1);
    expect(res.hourly[0].short_forecast).toBe('Partly Sunny');
  });

  it('getStationObservations fetches by ICAO station_id', async () => {
    const res = await getStationObservations(mockFetch, { station_id: 'kdca' });
    expect(res.station_id).toBe('KDCA');
    expect(res.temperature_c).toBe(10);
    expect(res.temperature_f).toBe(50);
  });

  it('getStationObservations resolves nearest station by coordinates', async () => {
    const res = await getStationObservations(mockFetch, { latitude: 38.8894, longitude: -77.0352 });
    expect(res.station_id).toBe('KDCA');
    expect(res.text_description).toBe('Clear');
  });

  it('getStationObservations requires station_id or coordinates', async () => {
    await expect(getStationObservations(mockFetch, {})).rejects.toThrow(InputError);
  });

  it('getAlertSummaryByState returns nationwide and single-state counts', async () => {
    const all = await getAlertSummaryByState(mockFetch, {});
    expect(all.nationwide_total).toBe(120);
    expect(all.top_areas?.[0]).toEqual({ area: 'CA', count: 12 });

    const ca = await getAlertSummaryByState(mockFetch, { state_code: 'ca' });
    expect(ca.state_alert_count).toBe(12);
  });

  it('normalizeProtocolVersion clamps 2026-07-28 to SDK version', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });
});
