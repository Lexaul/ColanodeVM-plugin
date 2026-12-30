import { loadConfig } from './config.js';
import { createTaskPluginServer } from './server.js';

const config = loadConfig();
const { server, port } = createTaskPluginServer(config);

server.listen(port, '0.0.0.0', () => {
  console.log(
    JSON.stringify({
      event: 'plugin_started',
      plugin: 'task-aggregator',
      port,
    })
  );
});
