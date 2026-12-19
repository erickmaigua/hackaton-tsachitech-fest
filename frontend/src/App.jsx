import { useState } from 'react';
import Inicio from './components/Inicio';
import MapaRutas from './components/MapaRutas';
import Simulador from './components/Simulador';
import Verificador from './components/Verificador';

const PESTANAS = [
  { id: 'inicio', etiqueta: 'Inicio', icono: '🏠' },
  { id: 'mapa', etiqueta: 'Mapa y rutas', icono: '🗺️' },
  { id: 'simulador', etiqueta: 'Simulador', icono: '🌊' },
  { id: 'verificador', etiqueta: 'Verificar rumor', icono: '🔎' }
];

export default function App() {
  const [pestanaActiva, setPestanaActiva] = useState('inicio');

  return (
    <div className="app-layout">
      <header className="app-header">
        <div className="app-header-inner">
          <button
            type="button"
            className="app-brand-btn"
            onClick={() => setPestanaActiva('inicio')}
            aria-label="Volver al inicio de RutaSegura SD"
          >
            <span className="app-logo" aria-hidden="true">
              <svg viewBox="0 0 32 32" width="22" height="22" fill="none">
                <path
                  d="M16 3L27 7.5V15.5C27 22.3 22.3 27.6 16 29.5C9.7 27.6 5 22.3 5 15.5V7.5L16 3Z"
                  fill="#1d4ed8"
                  stroke="#38bdf8"
                  strokeWidth="2"
                />
                <path
                  d="M11 16.5L14.5 20L21.5 12.5"
                  stroke="#ffffff"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div className="app-brand-texto">
              <h1>RutaSegura SD</h1>
              <span>Santo Domingo de los Tsáchilas</span>
            </div>
          </button>

          <nav className="tabs-nav" aria-label="Secciones principales">
            {PESTANAS.map((pestana) => (
              <button
                key={pestana.id}
                type="button"
                className={`tab-btn ${pestanaActiva === pestana.id ? 'active' : ''}`}
                aria-current={pestanaActiva === pestana.id ? 'page' : undefined}
                onClick={() => setPestanaActiva(pestana.id)}
              >
                <span className="tab-icono" aria-hidden="true">
                  {pestana.icono}
                </span>
                <span>{pestana.etiqueta}</span>
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="app-main">
        {pestanaActiva === 'inicio' && <Inicio onNavegar={setPestanaActiva} />}
        {pestanaActiva === 'mapa' && <MapaRutas />}
        {pestanaActiva === 'simulador' && <Simulador />}
        {pestanaActiva === 'verificador' && <Verificador />}
      </main>
    </div>
  );
}
