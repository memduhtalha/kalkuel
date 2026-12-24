import { lang } from '../src/i18n';

// Die Tests prüfen die deutschen Texte, egal auf welchem System sie laufen.
// state.ts liest die Systemsprache erst beim Laden, davon hängt auch das Dezimalzeichen ab.
Object.defineProperty(globalThis.navigator, 'language', { value: 'de-DE', configurable: true });
lang.value = 'de';
