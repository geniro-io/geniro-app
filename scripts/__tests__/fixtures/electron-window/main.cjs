const { app, BrowserWindow } = require('electron');
const { join } = require('node:path');

if (process.platform === 'darwin') {
  app.setActivationPolicy('prohibited');
}

const end = (outcome) => {
  process.stdout.write(JSON.stringify({ outcome }), () => app.exit(0));
};

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false });
  window.webContents.on('render-process-gone', (_event, { reason }) =>
    end(reason),
  );
  window.webContents.on('page-title-updated', (_event, title) => {
    const [, outcome] = title.split('outcome: ');
    if (outcome !== undefined) {
      end(outcome);
    }
  });
  // On headless Linux a window never shown gives its page no width at all.
  await window.loadURL('about:blank');
  const own = await window.webContents.executeJavaScript(
    '[innerWidth, innerHeight, document.documentElement.clientWidth]',
  );
  process.stderr.write(`window's own size: ${own.join('x')}\n`);
  window.webContents.debugger.attach();
  await window.webContents.debugger.sendCommand(
    'Emulation.setDeviceMetricsOverride',
    { width: 800, height: 600, deviceScaleFactor: 1, mobile: false },
  );
  void window.loadFile(
    app.commandLine.getSwitchValue('page') || join(__dirname, 'index.html'),
  );
});
