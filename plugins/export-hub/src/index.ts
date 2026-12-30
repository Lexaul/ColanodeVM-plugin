import { loadConfig } from './config.js';
import { createExportHubServer } from './server.js';

const config = loadConfig();
const { server, port } = createExportHubServer(config);

server.listen(port, '0.0.0.0', () => {
  console.log(
    JSON.stringify({
      event: 'plugin_started',
      plugin: 'export-hub',
      port,
    })
  );
});
