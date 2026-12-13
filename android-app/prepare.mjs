// Runs before every APK build: writes the server address into the app and allows it in the WebView.
// The address comes from the GitHub secret/variable LOLA_URL (the same one the pinger uses).
import fs from 'fs';

const url = (process.env.LOLA_URL || '').trim().replace(/\/+$/, '');
fs.writeFileSync('shell/config.js', `window.LOLA_DEFAULT_URL = ${JSON.stringify(url)};\n`);

const cfg = JSON.parse(fs.readFileSync('capacitor.config.json', 'utf8'));
const hosts = new Set(cfg.server.allowNavigation);
if (url) { try { hosts.add(new URL(url).host); } catch { console.warn('LOLA_URL is not a valid address:', url); } }
cfg.server.allowNavigation = [...hosts];
fs.writeFileSync('capacitor.config.json', JSON.stringify(cfg, null, 2) + '\n');
console.log(url ? `APK will open ${url}` : 'LOLA_URL not set - the APK will ask for the address on first launch');
