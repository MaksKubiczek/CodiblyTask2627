import { useEffect, useState } from 'react';
import { EnergyPage } from './features/energy/EnergyPage';
import { ReservationsPage } from './features/reservations/ReservationsPage';
import { ReservePage } from './features/reserve/ReservePage';
import { useI18n } from './i18n/i18n';
import { PAGES, parseHash, toHash, type Page, type ReserveParams } from './lib/route';
import { useTheme } from './lib/use-theme';

export default function App() {
  const { t, locale, setLocale } = useI18n();
  const [theme, toggleTheme] = useTheme();
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  // Values in the address bar came from a shared link unless the app put them there.
  const [source, setSource] = useState<'window' | 'link'>('link');
  const { page, params } = route;

  useEffect(() => {
    const onHashChange = () => {
      setSource('link');
      setRoute(parseHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  function navigate(next: Page, nextParams: ReserveParams = {}, nextSource: 'window' | 'link' = 'link') {
    const hash = toHash(next, nextParams);
    setSource(nextSource);
    setRoute(parseHash(hash));
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    window.scrollTo({ top: 0 });
  }

  const reserveKey = toHash('reserve', params);
  const hasParams = Object.keys(params).length > 0;

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <span className="logo" aria-hidden="true">⚡</span>
          <div>
            <h1>{t('app.title')}</h1>
            <p className="muted">{t('app.tagline')}</p>
          </div>
        </div>
        <div className="header-actions">
          <button type="button" className="button button-ghost button-small" onClick={() => setLocale(locale === 'en' ? 'pl' : 'en')} lang={locale === 'en' ? 'pl' : 'en'}>
            {t('language.switch')}
          </button>
          <button
            type="button"
            className="button button-ghost button-small"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
            title={theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
          >
            {theme === 'dark' ? '☀' : '☾'}
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="Main">
        {PAGES.map((p) => (
          <a
            key={p}
            href={`#/${p}`}
            className={p === page ? 'tab is-active' : 'tab'}
            aria-current={p === page ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate(p);
            }}
          >
            {t(`nav.${p}`)}
          </a>
        ))}
      </nav>

      <main className="content">
        {page === 'energy' && (
          <EnergyPage onReserve={(d) => navigate('reserve', { start: d.startsAt, hours: d.hours }, 'window')} />
        )}
        {page === 'reserve' && (
          // A new set of values (another link, another reservation to change) starts a fresh form.
          <ReservePage
            key={reserveKey}
            params={params}
            source={hasParams ? source : undefined}
            onShowReservations={() => navigate('reservations')}
            onNavigate={(next) => navigate('reserve', next)}
          />
        )}
        {page === 'reservations' && (
          <ReservationsPage
            onBook={() => navigate('reserve')}
            onChange={(r) =>
              navigate('reserve', { edit: r.id, charger: r.charger.code, start: r.startsAt, hours: r.hours })
            }
          />
        )}
      </main>

      <footer className="app-footer muted">
        Data: <a href="https://carbonintensity.org.uk/" target="_blank" rel="noreferrer">Carbon Intensity API</a> (National Energy System Operator)
      </footer>
    </div>
  );
}
