const { spawn } = require('node:child_process');
const leaf = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'],
  { windowsHide: true, stdio: 'ignore' });
console.log(JSON.stringify({ child: process.pid, grandchild: leaf.pid }));
setInterval(() => {}, 1000);
