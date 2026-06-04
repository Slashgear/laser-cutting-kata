import { html, raw } from "hono/html";
import { Layout } from "./Layout";

const CSS = `
  body { margin: 0; }
  .page-content { overflow-y: auto; background: #fafafa; }
`;

const HEAD_EXTRA = `<link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />`;

export function DocsView({ defaultServer }: { defaultServer: string }) {
  const serverJson = JSON.stringify(defaultServer);
  return Layout({
    title: "API Docs",
    currentPath: "/docs",
    pageStyle: CSS,
    headExtra: HEAD_EXTRA,
    children: html`
      <div id="swagger-ui"></div>
      <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
      <script>
        SwaggerUIBundle({
          url: '/openapi.yaml?server=' + encodeURIComponent(${raw(serverJson)}),
          dom_id: '#swagger-ui',
          deepLinking: true,
          presets: [SwaggerUIBundle.presets.apis, SwaggerUIBundle.SwaggerUIStandalonePreset],
          layout: 'BaseLayout',
        });
      </script>
    `,
  });
}
