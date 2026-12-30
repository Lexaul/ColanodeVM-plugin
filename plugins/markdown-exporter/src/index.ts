import { loadConfig } from './config.js';
import { createExporterPluginServer } from './server.js';

const config = loadConfig();
const { server, port } = createExporterPluginServer(config);

server.listen(port, '0.0.0.0', () => {
  console.log(
    JSON.stringify({
      event: 'plugin_started',
      plugin: 'markdown-exporter',
      port,
    })
  );
});
