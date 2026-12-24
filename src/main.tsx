import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { render } from 'preact';
import './styles.css';
import './materials.css';
import { App } from './ui/App';

document.body.classList.add(isTauri() ? 'tauri' : 'browser');
render(<App />, document.querySelector('#app')!);
// Das Fenster startet unsichtbar, damit kein leeres Bild aufblitzt.
if (isTauri()) requestAnimationFrame(() => requestAnimationFrame(() => void getCurrentWindow().show()));
