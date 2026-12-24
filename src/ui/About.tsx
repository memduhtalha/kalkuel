import { isTauri } from '@tauri-apps/api/core';
import { useEffect } from 'preact/hooks';
import { version } from '../../package.json';
import { t } from '../i18n';
import { Choice, Line } from './kit';
import { Logo } from './Logo';
import { useSoft } from './soft';
import { sheet } from './state';
import { onCommand } from './target';
import { available, check, install, openPage, stage, updates } from './update';

export function About() {
  const next = available();
  const s = stage.value;
  const busy = s.at === 'checking' || s.at === 'loading';
  const back = () => { sheet.value = 'settings'; };
  useEffect(() => onCommand({ clear: back }, 10), []);
  useSoft([
    { label: next ? t('Holen') : t('Suchen'), act: () => void (next ? install() : check()), off: busy || !isTauri() },
    { label: 'GitHub', act: () => openPage() },
    null,
    { label: t('Zurück'), act: back },
  ], 10);
  const state = s.at === 'loading' ? (s.percent < 100 ? t('Wird geladen, {n} %', { n: s.percent }) : t('Startet gleich neu …'))
    : s.at === 'checking' ? t('Sucht …') : s.at === 'offline' ? t('GitHub ist gerade nicht erreichbar')
      : s.at === 'failed' ? t('Das Update hat nicht geklappt') : s.at === 'latest' ? t('Du hast die neueste Version') : '';
  return (
    <div class="rows about">
      <div class="about-top">
        <Logo id="lg-about" />
        <b>Kalkül</b>
        <span>{t('Version {v}', { v: version })}</span>
        {s.at === 'loading' && <i class="load"><i style={{ scale: `${s.percent / 100} 1` }} /></i>}
        <small role="status">{state}</small>
      </div>
      {isTauri() && (next
        ? <Line onClick={() => void install()}><strong class="fresh">{t('Version {v} laden', { v: next })}</strong></Line>
        : <Line onClick={() => void check()}>{t('Nach Updates suchen')}</Line>)}
      {isTauri() && <Choice label={t('Täglich nachsehen')} value={updates.value.auto} set={(auto) => (updates.value = { ...updates.value, auto })} options={[[false, t('Aus')], [true, t('An')]]} />}
      <Line onClick={() => openPage()} end="GitHub ↗">{t('Quelloffen, entwickelt von memduhtalha')}</Line>
      <Line onClick={() => (sheet.value = 'licenses')}>{t('Lizenzen')}</Line>
    </div>
  );
}
