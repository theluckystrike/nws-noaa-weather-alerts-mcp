// Pure domain logic for National Weather Service (api.weather.gov) API.
import type { FetchText } from './types.js';

export const REPO = 'nws-noaa-weather-alerts-mcp';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export const NWS_BASE = 'https://api.weather.gov';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

function validateLatLon(lat: number, lon: number) {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new InputError('latitude must be between -90 and 90.');
  }
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new InputError('longitude must be between -180 and 180.');
  }
  return `${lat.toFixed(4)},${lon.toFixed(4)}`;
}

export async function getActiveAlerts(
  fetchText: FetchText,
  args: {
    area?: string;
    point?: string;
    severity?: 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown';
    urgency?: 'Immediate' | 'Expected' | 'Future' | 'Past' | 'Unknown';
    event?: string;
    limit?: number;
  } = {}
) {
  const params = new URLSearchParams();
  if (args.area) {
    const area = args.area.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(area)) {
      throw new InputError('area must be a 2-letter US state or marine area code (e.g. "CA", "FL", "TX").');
    }
    params.set('area', area);
  }
  if (args.point) {
    const pt = args.point.trim();
    if (!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(pt)) {
      throw new InputError('point must be formatted as "latitude,longitude" (e.g. "38.8894,-77.0352").');
    }
    params.set('point', pt);
  }
  if (args.severity) params.set('severity', args.severity);
  if (args.urgency) params.set('urgency', args.urgency);
  if (args.event) params.set('event', args.event.trim());

  const limit = Math.min(Math.max(Math.trunc(args.limit ?? 20), 1), 100);
  const qs = params.toString();
  const url = `${NWS_BASE}/alerts/active${qs ? `?${qs}` : ''}`;
  const raw = JSON.parse(await fetchText(url, { cacheTtl: 180 }));
  const features: any[] = Array.isArray(raw.features) ? raw.features : [];
  const alerts = features.slice(0, limit).map((f) => {
    const p = f.properties ?? {};
    return {
      id: p.id ?? f.id ?? null,
      event: p.event ?? null,
      headline: p.headline ?? null,
      severity: p.severity ?? null,
      urgency: p.urgency ?? null,
      certainty: p.certainty ?? null,
      area_desc: p.areaDesc ?? null,
      sender_name: p.senderName ?? null,
      sent: p.sent ?? null,
      effective: p.effective ?? null,
      onset: p.onset ?? null,
      expires: p.expires ?? null,
      instruction: p.instruction ? String(p.instruction).slice(0, 600) : null,
      description: p.description ? String(p.description).slice(0, 800) : null,
    };
  });

  const summary =
    alerts.length === 0
      ? `No active NWS weather alerts matched${args.area ? ` in ${args.area.toUpperCase()}` : ''}.`
      : `Found ${features.length} active NWS alert(s)${args.area ? ` in ${args.area.toUpperCase()}` : ''}, returning ${alerts.length}. Top alert: ${alerts[0].event} (${alerts[0].severity ?? 'Unknown'}).`;

  return {
    summary,
    total_active: features.length,
    count: alerts.length,
    source_url: url,
    updated: raw.updated ?? null,
    alerts,
  };
}

async function resolvePoint(fetchText: FetchText, latitude: number, longitude: number) {
  const coord = validateLatLon(latitude, longitude);
  const pointUrl = `${NWS_BASE}/points/${coord}`;
  const pointData = JSON.parse(await fetchText(pointUrl, { cacheTtl: 3600 }));
  const props = pointData.properties ?? {};
  const loc = props.relativeLocation?.properties ?? {};
  return {
    pointUrl,
    city: loc.city ?? null,
    state: loc.state ?? null,
    grid_id: props.gridId ?? null,
    grid_x: props.gridX ?? null,
    grid_y: props.gridY ?? null,
    forecast_url: props.forecast as string | undefined,
    hourly_url: props.forecastHourly as string | undefined,
    stations_url: props.observationStations as string | undefined,
    time_zone: props.timeZone ?? null,
  };
}

export async function getPointForecast(
  fetchText: FetchText,
  args: { latitude: number; longitude: number; periods?: number }
) {
  const pt = await resolvePoint(fetchText, args.latitude, args.longitude);
  if (!pt.forecast_url) {
    throw new InputError('NWS does not publish a gridpoint forecast for this coordinate (US territories only).');
  }
  const raw = JSON.parse(await fetchText(pt.forecast_url, { cacheTtl: 600 }));
  const allPeriods: any[] = Array.isArray(raw.properties?.periods) ? raw.properties.periods : [];
  const count = Math.min(Math.max(Math.trunc(args.periods ?? 14), 1), 14);
  const periods = allPeriods.slice(0, count).map((p) => ({
    number: p.number ?? null,
    name: p.name ?? null,
    start_time: p.startTime ?? null,
    end_time: p.endTime ?? null,
    is_daytime: Boolean(p.isDaytime),
    temperature: p.temperature ?? null,
    temperature_unit: p.temperatureUnit ?? null,
    precip_probability_pct: p.probabilityOfPrecipitation?.value ?? null,
    wind_speed: p.windSpeed ?? null,
    wind_direction: p.windDirection ?? null,
    short_forecast: p.shortForecast ?? null,
    detailed_forecast: p.detailedForecast ?? null,
  }));

  const place = [pt.city, pt.state].filter(Boolean).join(', ') || `${args.latitude},${args.longitude}`;
  const first = periods[0];
  const summary = first
    ? `NWS forecast for ${place} (${pt.grid_id}): ${first.name} is ${first.short_forecast}, ${first.temperature}${first.temperature_unit}, wind ${first.wind_speed} ${first.wind_direction}. Returned ${periods.length} periods.`
    : `No NWS forecast periods available for ${place}.`;

  return {
    summary,
    location: { city: pt.city, state: pt.state, grid_id: pt.grid_id, time_zone: pt.time_zone },
    generated_at: raw.properties?.generatedAt ?? null,
    source_url: pt.forecast_url,
    period_count: periods.length,
    periods,
  };
}

export async function getHourlyForecast(
  fetchText: FetchText,
  args: { latitude: number; longitude: number; hours?: number }
) {
  const pt = await resolvePoint(fetchText, args.latitude, args.longitude);
  if (!pt.hourly_url) {
    throw new InputError('NWS does not publish an hourly forecast for this coordinate (US territories only).');
  }
  const raw = JSON.parse(await fetchText(pt.hourly_url, { cacheTtl: 600 }));
  const allPeriods: any[] = Array.isArray(raw.properties?.periods) ? raw.properties.periods : [];
  const limit = Math.min(Math.max(Math.trunc(args.hours ?? 24), 1), 72);
  const hourly = allPeriods.slice(0, limit).map((p) => ({
    start_time: p.startTime ?? null,
    temperature: p.temperature ?? null,
    temperature_unit: p.temperatureUnit ?? null,
    precip_probability_pct: p.probabilityOfPrecipitation?.value ?? null,
    relative_humidity_pct: p.relativeHumidity?.value ?? null,
    wind_speed: p.windSpeed ?? null,
    wind_direction: p.windDirection ?? null,
    short_forecast: p.shortForecast ?? null,
  }));

  const place = [pt.city, pt.state].filter(Boolean).join(', ') || `${args.latitude},${args.longitude}`;
  const first = hourly[0];
  const summary = first
    ? `NWS hourly forecast for ${place}: next hour ${first.temperature}${first.temperature_unit}, ${first.short_forecast}, wind ${first.wind_speed} ${first.wind_direction}. Returned ${hourly.length} hour(s).`
    : `No NWS hourly forecast periods available for ${place}.`;

  return {
    summary,
    location: { city: pt.city, state: pt.state, grid_id: pt.grid_id, time_zone: pt.time_zone },
    generated_at: raw.properties?.generatedAt ?? null,
    source_url: pt.hourly_url,
    hour_count: hourly.length,
    hourly,
  };
}

export async function getStationObservations(
  fetchText: FetchText,
  args: { station_id?: string; latitude?: number; longitude?: number }
) {
  let stationId = args.station_id?.trim().toUpperCase();
  if (!stationId) {
    if (args.latitude === undefined || args.longitude === undefined) {
      throw new InputError('Provide either station_id (e.g. "KDCA") or both latitude and longitude.');
    }
    const pt = await resolvePoint(fetchText, args.latitude, args.longitude);
    if (!pt.stations_url) {
      throw new InputError('No NWS observation stations found for this coordinate.');
    }
    const stationsRaw = JSON.parse(await fetchText(pt.stations_url, { cacheTtl: 3600 }));
    const firstStation = stationsRaw.features?.[0]?.properties?.stationIdentifier;
    if (!firstStation) throw new InputError('No nearby NWS observation station available.');
    stationId = String(firstStation).toUpperCase();
  }
  if (!/^[A-Z0-9]{3,8}$/.test(stationId)) {
    throw new InputError('station_id must be a valid ICAO or NWS station identifier (e.g. "KDCA", "KJFK").');
  }

  const url = `${NWS_BASE}/stations/${encodeURIComponent(stationId)}/observations/latest`;
  const raw = JSON.parse(await fetchText(url, { cacheTtl: 300 }));
  const p = raw.properties ?? {};
  const tempC = typeof p.temperature?.value === 'number' ? Number(p.temperature.value.toFixed(1)) : null;
  const tempF = tempC !== null ? Number(((tempC * 9) / 5 + 32).toFixed(1)) : null;
  const windKmh = typeof p.windSpeed?.value === 'number' ? Number(p.windSpeed.value.toFixed(1)) : null;
  const pressurePa = typeof p.barometricPressure?.value === 'number' ? Math.round(p.barometricPressure.value) : null;
  const visibilityM = typeof p.visibility?.value === 'number' ? Math.round(p.visibility.value) : null;
  const humidityPct = typeof p.relativeHumidity?.value === 'number' ? Number(p.relativeHumidity.value.toFixed(1)) : null;

  const summary = `Station ${stationId} (${p.textDescription ?? 'N/A'}) at ${p.timestamp ?? 'unknown time'}: ${tempC !== null ? `${tempC} C (${tempF} F)` : 'temp N/A'}, wind ${windKmh !== null ? `${windKmh} km/h` : 'N/A'}, humidity ${humidityPct !== null ? `${humidityPct}%` : 'N/A'}.`;

  return {
    summary,
    station_id: stationId,
    timestamp: p.timestamp ?? null,
    text_description: p.textDescription ?? null,
    temperature_c: tempC,
    temperature_f: tempF,
    dewpoint_c: typeof p.dewpoint?.value === 'number' ? Number(p.dewpoint.value.toFixed(1)) : null,
    relative_humidity_pct: humidityPct,
    wind_speed_kmh: windKmh,
    wind_direction_deg: p.windDirection?.value ?? null,
    barometric_pressure_pa: pressurePa,
    visibility_m: visibilityM,
    source_url: url,
  };
}

export async function getAlertSummaryByState(
  fetchText: FetchText,
  args: { state_code?: string; top_n?: number } = {}
) {
  const url = `${NWS_BASE}/alerts/active/count`;
  const raw = JSON.parse(await fetchText(url, { cacheTtl: 180 }));
  const areas: Record<string, number> = raw.areas && typeof raw.areas === 'object' ? raw.areas : {};
  const sorted = Object.entries(areas)
    .map(([area, count]) => ({ area, count: Number(count) }))
    .sort((a, b) => b.count - a.count);

  const topN = Math.min(Math.max(Math.trunc(args.top_n ?? 15), 1), 60);
  if (args.state_code) {
    const st = args.state_code.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(st)) {
      throw new InputError('state_code must be a 2-letter US state or territory code (e.g. "CA", "FL").');
    }
    const stateCount = areas[st] ?? 0;
    return {
      summary: `${st} currently has ${stateCount} active NWS weather alert(s) out of ${raw.total ?? 0} nationwide (${raw.land ?? 0} land, ${raw.marine ?? 0} marine).`,
      state_code: st,
      state_alert_count: stateCount,
      nationwide_total: raw.total ?? 0,
      land_total: raw.land ?? 0,
      marine_total: raw.marine ?? 0,
      source_url: url,
    };
  }

  const topAreas = sorted.slice(0, topN);
  const topStr = topAreas
    .slice(0, 5)
    .map((x) => `${x.area}:${x.count}`)
    .join(', ');
  const summary = `Nationwide active NWS alerts: ${raw.total ?? 0} total (${raw.land ?? 0} land, ${raw.marine ?? 0} marine). Top states/areas: ${topStr || 'none'}.`;

  return {
    summary,
    nationwide_total: raw.total ?? 0,
    land_total: raw.land ?? 0,
    marine_total: raw.marine ?? 0,
    regions: raw.regions ?? {},
    top_areas: topAreas,
    source_url: url,
  };
}
