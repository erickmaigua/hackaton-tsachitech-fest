import { useEffect, useState } from 'react';
import { apiUrl } from '../config/api';
import { crearSocket } from '../config/socket';

const MODULOS = [
  {
    id: 'mapa',
    icono: '🗺️',
    etiqueta: 'Evacuación en tiempo real',
    titulo: 'Mapa y rutas seguras',
    descripcion:
      'Calcula rutas peatonales reales por las calles de Santo Domingo hacia albergues y puntos seguros, esquivando socavones y calles reportadas en vivo.',
    puntos: [
      'Reportes ciudadanos con foto desde celular',
      '6 puntos seguros reales y socavones documentados',
      'Recálculo automático en vivo al entrar un nuevo reporte'
    ],
    cta: 'Abrir mapa y rutas',
    color: 'azul'
  },
  {
    id: 'simulador',
    icono: '🌊',
    etiqueta: 'Escenarios preventivos',
    titulo: 'Simulador de inundaciones',
    descripcion:
      'Explora qué sectores ribereños y urbanos superarían su umbral ante distintos milímetros de lluvia o usando el pronóstico real de hoy con Open-Meteo.',
    puntos: [
      '8 sectores referenciales con contornos orgánicos de agua',
      'Escenarios rápidos (0 a 200 mm) + lluvia real de hoy',
      'Cruce visual con reportes ciudadanos y puntos seguros'
    ],
    cta: 'Explorar simulador',
    color: 'celeste'
  },
  {
    id: 'verificador',
    icono: '🔎',
    etiqueta: 'IA contra desinformación',
    titulo: 'Verificador de rumores',
    descripcion:
      'Comprueba cadenas de WhatsApp y publicaciones de redes frente a comunicados oficiales verificados (.gob.ec) y analiza fotografías de incidentes con IA.',
    puntos: [
      'Veredicto claro: confiable, dudoso o falso',
      'Respaldado con enlaces oficiales de INAMHI, SNGR y ECU 911',
      'Análisis visual de apoyo para fotografías ciudadanas'
    ],
    cta: 'Verificar un rumor',
    color: 'esmeralda'
  }
];

const PASOS = [
  {
    numero: '01',
    titulo: 'Consulta o reporta',
    texto:
      'Revisa los socavones documentados, el pronóstico de lluvia o reporta una calle inundada con foto desde tu celular.'
  },
  {
    numero: '02',
    titulo: 'Validación y alerta en vivo',
    texto:
      'La IA evalúa la foto, contrasta rumores con fuentes oficiales y actualiza el mapa de todos los usuarios en tiempo real.'
  },
  {
    numero: '03',
    titulo: 'Evacúa por calles reales',
    texto:
      'El sistema traza una ruta peatonal real hacia el punto seguro más cercano evitando las zonas de riesgo activas.'
  }
];

const CANALES_OFICIALES = [
  { nombre: 'ECU 911', detalle: 'Emergencias 24/7', url: 'https://www.ecu911.gob.ec/' },
  { nombre: 'Gestión de Riesgos', detalle: 'Alertas y SitRep', url: 'https://www.gestionderiesgos.gob.ec/' },
  { nombre: 'INAMHI', detalle: 'Advertencias de lluvia', url: 'https://www.inamhi.gob.ec/' },
  { nombre: 'Prefectura SD', detalle: 'Avisos provinciales', url: 'https://www.gptsachila.gob.ec/' }
];

export default function Inicio({ onNavegar }) {
  const [estado, setEstado] = useState({
    cargando: true,
    lluviaMm: null,
    fechaLluvia: null,
    totalPuntosSeguros: 6,
    totalPuntosCriticos: 6,
    totalSocavones: 3,
    totalReportes: 0
  });

  // Consulta indicadores reales del backend para mostrar el pulso actual de Santo Domingo
  useEffect(() => {
    const controller = new AbortController();

    async function cargarResumen() {
      try {
        const [rPronostico, rSeguros, rCriticos, rReportes] = await Promise.allSettled([
          fetch(apiUrl('/api/simulador/pronostico'), { signal: controller.signal }),
          fetch(apiUrl('/api/puntos-seguros'), { signal: controller.signal }),
          fetch(apiUrl('/api/puntos-criticos'), { signal: controller.signal }),
          fetch(apiUrl('/api/reportes'), { signal: controller.signal })
        ]);

        const nuevo = {
          cargando: false,
          lluviaMm: null,
          fechaLluvia: null,
          totalPuntosSeguros: 6,
          totalPuntosCriticos: 6,
          totalSocavones: 3,
          totalReportes: 0
        };

        if (rPronostico.status === 'fulfilled' && rPronostico.value.ok) {
          const p = await rPronostico.value.json();
          if (typeof p.lluvia_24h_mm === 'number') {
            nuevo.lluviaMm = p.lluvia_24h_mm;
            nuevo.fechaLluvia = p.fecha;
          }
        }
        if (rSeguros.status === 'fulfilled' && rSeguros.value.ok) {
          const pts = await rSeguros.value.json();
          if (Array.isArray(pts)) nuevo.totalPuntosSeguros = pts.length;
        }
        if (rCriticos.status === 'fulfilled' && rCriticos.value.ok) {
          const crit = await rCriticos.value.json();
          if (Array.isArray(crit)) {
            nuevo.totalPuntosCriticos = crit.length;
            nuevo.totalSocavones = crit.filter((c) => c.tipo === 'socavon').length;
          }
        }
        if (rReportes.status === 'fulfilled' && rReportes.value.ok) {
          const reps = await rReportes.value.json();
          if (Array.isArray(reps)) nuevo.totalReportes = reps.length;
        }

        setEstado(nuevo);
      } catch {
        setEstado((prev) => ({ ...prev, cargando: false }));
      }
    }

    cargarResumen();

    // Actualiza el contador de reportes en tiempo real vía Socket.IO
    const socket = crearSocket();
    socket.on('nuevo_reporte', () => {
      setEstado((prev) => ({ ...prev, totalReportes: prev.totalReportes + 1 }));
    });

    return () => {
      controller.abort();
      socket.disconnect();
    };
  }, []);

  return (
    <div className="inicio-vista">
      {/* HERO PRINCIPAL */}
      <section className="inicio-hero">
        <div className="inicio-hero-inner">
          <div className="inicio-badge-vivo">
            <span className="pulso-verde" aria-hidden="true" />
            Plataforma ciudadana · Santo Domingo de los Tsáchilas
          </div>

          <h2>
            Evacúa por rutas seguras cuando <span>llueve fuerte</span> en Santo Domingo
          </h2>

          <p className="inicio-hero-desc">
            <strong>RutaSegura SD</strong> reúne en un solo lugar rutas peatonales por calles
            reales que esquivan zonas inundadas y socavones, un simulador de lluvia para
            prevención y un verificador con IA para frenar rumores en emergencias.
          </p>

          <div className="inicio-hero-ctas">
            <button
              type="button"
              className="inicio-cta-primario"
              onClick={() => onNavegar('mapa')}
            >
              🗺️ Abrir mapa y ruta segura
            </button>
            <button
              type="button"
              className="inicio-cta-secundario"
              onClick={() => onNavegar('simulador')}
            >
              🌊 Ver simulador de lluvia
            </button>
            <button
              type="button"
              className="inicio-cta-fantasma"
              onClick={() => onNavegar('verificador')}
            >
              🔎 Verificar un rumor
            </button>
            <a
              className="inicio-cta-fantasma"
              href="https://t.me/rutasegurasd_bot"
              target="_blank"
              rel="noopener noreferrer"
              style={{ textDecoration: 'none' }}
            >
              ✈️ Verificar por Telegram
            </a>
          </div>

          {/* INDICADORES EN VIVO DEL SISTEMA */}
          <div className="inicio-kpis" aria-label="Resumen en tiempo real de Santo Domingo">
            <button
              type="button"
              className="inicio-kpi-card"
              onClick={() => onNavegar('simulador')}
            >
              <span className="inicio-kpi-label">Lluvia hoy (Open-Meteo)</span>
              <strong className="inicio-kpi-valor">
                {estado.cargando
                  ? '…'
                  : estado.lluviaMm !== null
                    ? `${estado.lluviaMm} mm`
                    : 'Disponible'}
              </strong>
              <span className="inicio-kpi-sub">
                {estado.fechaLluvia ? `Pronóstico ${estado.fechaLluvia}` : 'Datos meteorológicos'}
              </span>
            </button>

            <button
              type="button"
              className="inicio-kpi-card"
              onClick={() => onNavegar('mapa')}
            >
              <span className="inicio-kpi-label">Puntos críticos</span>
              <strong className="inicio-kpi-valor">{estado.totalPuntosCriticos}</strong>
              <span className="inicio-kpi-sub">
                {estado.totalSocavones} socavones · {estado.totalPuntosCriticos - estado.totalSocavones} zonas inundables
              </span>
            </button>

            <button
              type="button"
              className="inicio-kpi-card"
              onClick={() => onNavegar('mapa')}
            >
              <span className="inicio-kpi-label">Puntos seguros</span>
              <strong className="inicio-kpi-valor">{estado.totalPuntosSeguros}</strong>
              <span className="inicio-kpi-sub">Albergues, coliseos y parques</span>
            </button>

            <button
              type="button"
              className="inicio-kpi-card"
              onClick={() => onNavegar('mapa')}
            >
              <span className="inicio-kpi-label">Reportes (últimas 24 h)</span>
              <strong className="inicio-kpi-valor">{estado.totalReportes}</strong>
              <span className="inicio-kpi-sub">Actualización en vivo por socket</span>
            </button>
          </div>
        </div>
      </section>

      {/* QUÉ HACE EL PROGRAMA: 3 MÓDULOS */}
      <section className="inicio-seccion">
        <div className="inicio-seccion-head">
          <span className="inicio-eyebrow">¿QUÉ HACE RUTASEGURA SD?</span>
          <h3>Tres herramientas conectadas para proteger a tu familia</h3>
          <p>
            Diseñada para celulares y computadoras, pensada para responder en segundos durante
            lluvias intensas, cierres de vías o alertas en redes sociales.
          </p>
        </div>

        <div className="inicio-modulos-grid">
          {MODULOS.map((modulo) => (
            <article key={modulo.id} className={`inicio-modulo-card modulo-${modulo.color}`}>
              <div className="inicio-modulo-top">
                <span className="inicio-modulo-icono" aria-hidden="true">
                  {modulo.icono}
                </span>
                <span className="inicio-modulo-tag">{modulo.etiqueta}</span>
              </div>
              <h4>{modulo.titulo}</h4>
              <p>{modulo.descripcion}</p>
              <ul>
                {modulo.puntos.map((punto) => (
                  <li key={punto}>{punto}</li>
                ))}
              </ul>
              <button
                type="button"
                className="inicio-modulo-btn"
                onClick={() => onNavegar(modulo.id)}
              >
                {modulo.cta} →
              </button>
            </article>
          ))}
        </div>
      </section>

      {/* CÓMO FUNCIONA PASO A PASO */}
      <section className="inicio-seccion inicio-pasos-wrap">
        <div className="inicio-seccion-head">
          <span className="inicio-eyebrow">FLUJO EN EMERGENCIA</span>
          <h3>Así funciona paso a paso</h3>
        </div>

        <div className="inicio-pasos-grid">
          {PASOS.map((paso) => (
            <div key={paso.numero} className="inicio-paso-card">
              <span className="inicio-paso-num">{paso.numero}</span>
              <h4>{paso.titulo}</h4>
              <p>{paso.texto}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CANALES OFICIALES Y PIE DE TRANSPARENCIA */}
      <section className="inicio-seccion inicio-footer-oficial">
        <div className="inicio-canales-titulo">
          <strong>Fuentes y canales oficiales de emergencia:</strong>
          <span>En una emergencia real, comunícate siempre al 9-1-1.</span>
        </div>

        <div className="inicio-canales-grid">
          {CANALES_OFICIALES.map((canal) => (
            <a
              key={canal.url}
              href={canal.url}
              target="_blank"
              rel="noreferrer"
              className="inicio-canal-link"
            >
              <strong>{canal.nombre} ↗</strong>
              <span>{canal.detalle}</span>
            </a>
          ))}
        </div>

        <p className="inicio-nota-final">
          RutaSegura SD es una herramienta tecnológica de apoyo ciudadano y gestión preventiva de
          riesgos para Santo Domingo de los Tsáchilas. Los escenarios del simulador son
          referenciales y no sustituyen alertas oficiales.
        </p>
      </section>
    </div>
  );
}
