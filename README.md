# nws-noaa-weather-alerts-mcp

Live National Weather Service (NOAA) active severe weather alerts, 7-day point forecasts, hourly grid forecasts, airport station observations, and state alert summaries over Model Context Protocol (MCP). Logistics operators, insurers, and dispatchers can query official US weather advisories with zero API keys and zero sign-up. It connects right away.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://nws-noaa-weather-alerts-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `get_active_alerts` | Fetch active NWS warnings, watches, and advisories filtered by state, coordinate, severity, urgency, or event |
| `get_point_forecast` | Resolve any US latitude and longitude to its NWS gridpoint and return the 7-day period forecast |
| `get_hourly_forecast` | Pull hour-by-hour NWS temperature, precipitation chance, humidity, and wind forecasts for a US location |
| `get_station_observations` | Retrieve the latest surface observation for an ICAO station ID or the nearest station to a coordinate |
| `get_alert_summary_by_state` | Check nationwide active NWS alert counts across land, marine, regions, and individual states |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "nws-noaa-weather-alerts": {
      "url": "https://nws-noaa-weather-alerts-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream request queries `api.weather.gov` with a polite `User-Agent` contact header (`mcpstamp-nws/1.0 (hello@mcpstamp.com)`) and automatic retry on transient network or 5xx errors. Cloudflare edge caching applies only to HTTP 2xx responses, so upstream faults don't linger in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` down to the SDK version cleanly.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.nws-noaa-weather-alerts-mcp) with hosted commercial servers and priority endpoints.
