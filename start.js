'use strict';

const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const { exec } = require('child_process');

const PORT = Number(process.env.PORT || 8848);
const URL = `http://127.0.0.1:${PORT}`;

function ping() {
  return new Promise((resolve) => {
    const req = http.get(`${URL}/api/health`, { timeout: 2500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

function openBrowser() {
  const cmd = process.platform === 'win32' ? 'start ""' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  exec(`${cmd} "${URL}"`, { windowsHide: true }, () => {});
}

async function main() {
  console.log('');
  console.log('  ============================================');
  console.log('    IP 归属地查询  (区县级精度)');
  console.log('  ============================================');
  console.log('');

  if (await ping()) {
    console.log(`  [提示] 服务已在运行，直接打开页面`);
    console.log('');
    openBrowser();
    return;
  }

  const child = spawn(process.execPath, [path.join(__dirname, 'server', 'server.js')], {
    stdio: 'inherit',
    windowsHide: false,
  });

  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.log('');
      console.log(`  服务异常退出 (code ${code})。若提示端口被占用，说明已有实例在运行。`);
      console.log('');
    }
  });

  setTimeout(openBrowser, 1500);
}

main();
