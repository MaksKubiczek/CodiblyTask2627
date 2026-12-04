import { useEffect, useState } from 'react';
import { EnergyPage } from './features/energy/EnergyPage';
import type { ReservationDraft } from './features/energy/ChargingWindow';
import { ReservationsPage } from './features/reservations/ReservationsPage';
import { ReservePage } from './features/reserve/ReservePage';
import { useI18n } from './i18n/i18n';
import { useTheme } from './lib/use-theme';

const PAGES = ['energy', 'reserve', 'reservations'] as const;
type Page = (typeof PAGES)[number];

function pageFromHash(): Page {
  const page = window.location.hash.replace(/^#\/?/, '');
  return (PAGES as readonly string[]).includes(page) ? (page as Page) : 'energy';
}

export default function App() {
  const { t, locale, setLocale } = useI18n();
  const [theme, toggleTheme] = useTheme();
  const [page, setPage] = useState<Page>(pageFromHash);
  const [draft, setDraft] = useState<ReservationDraft>();

  useEffect(() => {
    const onHashChange = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  function navigate(next: Page, nextDraft?: ReservationDraft) {
    setDraft(nextDraft);
    setPage(next);
    if (window.location.hash !== `#/${next}`) window.history.pushState(null, '', `#/${next}`);
    window.scrollTo({ top: 0 });
  }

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
        {page === 'energy' && <EnergyPage onReserve={(d) => navigate('reserve', d)} />}
        {page === 'reserve' && <ReservePage key={draft?.startsAt ?? 'blank'} draft={draft} onShowReservations={() => navigate('reservations')} />}
        {page === 'reservations' && <ReservationsPage onBook={() => navigate('reserve')} />}
      </main>

      <footer className="app-footer muted">
        Data: <a href="https://carbonintensity.org.uk/" target="_blank" rel="noreferrer">Carbon Intensity API</a> (National Energy System Operator)
      </footer>
    </div>
  );
}
