// Chỉ lắng nghe trên máy cá nhân.
const { spawn } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const child = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '3000'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, JIRA_LOCAL_MODE: 'true', DATABASE_URL: '' },
});
child.on('exit', code => { process.exitCode = code ?? 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
