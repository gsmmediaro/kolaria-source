export const SITE_URL = "https://www.kolaria.com";

export const APP_URL = "https://app.kolaria.com";

export const API_URL = "https://api.kolaria.com";

export const DOCS_URL = "https://docs.kolaria.com";

export const MCP_URL = "https://mcp.kolaria.com/mcp";

export const MCP_PROTECTED_RESOURCE_METADATA_URL =
  "https://mcp.kolaria.com/.well-known/oauth-protected-resource";

export const HOMEPAGE_LINK_HEADER = [
  '</.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"',
  `<${DOCS_URL}>; rel="service-doc"; type="text/html"`,
].join(", ");
