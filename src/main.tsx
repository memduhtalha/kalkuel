import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { render } from 'preact';
import './styles.css';
import { App } from './ui/App';

if (!isTauri()) document.body.classList.add('browser');
render(<App />, document.querySelector('#app')!);
// Das Fenster startet unsichtbar, damit kein leeres Bild aufblitzt.
if (isTauri()) requestAnimationFrame(() => requestAnimationFrame(() => void getCurrentWindow().show()));
