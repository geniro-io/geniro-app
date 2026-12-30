const { app, BrowserWindow } = require('electron');
const { join } = require('node:path');

if (process.platform === 'darwin') {
  app.setActivationPolicy('prohibited');
}

const end = (outcome) => {
  process.stdout.write(JSON.stringify({ outcome }), () => app.exit(0));
};

app.whenReady().then(() => {
  const window = new BrowserWindow({ show: false });
  window.webContents.on('render-process-gone', (_event, { reason }) =>
    end(reason),
  );
  window.webContents.on('page-title-updated', (_event, title) => {
    if (title === 'survived') {
      end(title);
    }
  });
  void window.loadFile(join(__dirname, 'index.html'));
});
