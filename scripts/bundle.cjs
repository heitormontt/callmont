const { copyFileSync } = require('node:fs');
const { join, dirname } = require('node:path');

const root = join(__dirname, '..');
const kit = dirname(require.resolve('livekit-client'));
copyFileSync(join(kit, 'livekit-client.umd.js'), join(root, 'app', 'livekit.js'));
copyFileSync(join(kit, '..', 'LICENSE'), join(root, 'app', 'LiveKit-LICENSE.txt'));
copyFileSync(join(root, 'src', 'renderer.js'), join(root, 'app', 'renderer.js'));
