import { useEffect, useState } from 'react';
import { apiUrl, mediaUrl } from '../config/api';
import './Verificador.css';

const RESULTADOS = {
  confiable: { etiqueta: 'Respaldado por fuente oficial', icono: '✓', clase: 'resultado-confiable' },
  dudoso: { etiqueta: 'No se puede confirmar', icono: '?', clase: 'resultado-dudoso' },
  falso: { etiqueta: 'Contradicho por fuente oficial', icono: '!', clase: 'resultado-falso' }
};

const EJEMPLOS = [
  {
    titulo: 'Alerta meteorológica',
    texto: 'Se informa que existe una advertencia meteorológica del INAMHI por lluvias intensas en Santo Domingo de los Tsáchilas.'
  },
  {
    titulo: 'Evacuación total (cadena)',
    texto: 'Compartan urgente esta alerta: mañana habrá una evacuación obligatoria en toda la ciudad de Santo Domingo.'
  },
  {
    titulo: 'Cierres viales en redes',
    texto: 'En redes sociales están diciendo que varias vías de Santo Domingo están cerradas por inundaciones. ¿Es cierto?'
  }
];

export default function Verificador() {
  const [texto, setTexto] = useState('');
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  const [foto, setFoto] = useState(null);
  const [fotoPreview, setFotoPreview] = useState(null);
  const [tipoFoto, setTipoFoto] = useState('inundacion');
  const [resultadoFoto, setResultadoFoto] = useState(null);
  const [errorFoto, setErrorFoto] = useState('');
  const [cargandoFoto, setCargandoFoto] = useState(false);

  useEffect(() => {
    return () => {
      if (fotoPreview) URL.revokeObjectURL(fotoPreview);
    };
  }, [fotoPreview]);

  async function verificar(event) {
    event.preventDefault();
    setError('');
    setResultado(null);
    setCopiado(false);
    setCargando(true);
    try {
      const respuesta = await fetch(apiUrl('/api/verificar'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto: texto.trim() })
      });
      const datos = await respuesta.json();
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudo analizar el mensaje.');
      setResultado(datos);
    } catch (err) {
      setError(err.message || 'No se pudo conectar con el servidor.');
    } finally {
      setCargando(false);
    }
  }

  function handleSeleccionFoto(event) {
    const archivo = event.target.files?.[0] || null;
    setFoto(archivo);
    setResultadoFoto(null);
    setErrorFoto('');
    if (fotoPreview) URL.revokeObjectURL(fotoPreview);
    setFotoPreview(archivo ? URL.createObjectURL(archivo) : null);
  }

  async function analizarFoto(event) {
    event.preventDefault();
    setErrorFoto('');
    setResultadoFoto(null);
    setCargandoFoto(true);
    try {
      const formData = new FormData();
      formData.append('foto', foto);
      formData.append('tipo', tipoFoto);
      const respuesta = await fetch(apiUrl('/api/ia/foto'), { method: 'POST', body: formData });
      const datos = await respuesta.json();
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudo analizar la fotografía.');
      setResultadoFoto(datos);
    } catch (err) {
      setErrorFoto(err.message || 'No se pudo conectar con el servidor.');
    } finally {
      setCargandoFoto(false);
    }
  }

  async function copiarParaWhatsApp() {
    if (!resultado) return;
    const veredicto = String(resultado.veredicto || 'dudoso').toUpperCase();
    const enlaces = (resultado.fuentes || [])
      .slice(0, 3)
      .map((f) => `• ${f.titulo || f.nombre || 'Fuente oficial'}: ${f.url}`)
      .join('\n');

    const mensaje = [
      `🔎 *RutaSegura SD · Verificación ciudadana*`,
      `*Resultado:* ${veredicto}`,
      `${resultado.explicacion}`,
      enlaces ? `\n*Fuentes oficiales:*\n${enlaces}` : '',
      `\nVerifica antes de reenviar cadenas.`
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(mensaje);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setCopiado(false);
    }
  }

  const estado = resultado ? RESULTADOS[resultado.veredicto] || RESULTADOS.dudoso : null;

  return (
    <section className="verificador">
      <div className="verificador-cabecera">
        <div className="verificador-etiqueta">RUTASEGURA SD · INFORMACIÓN CIUDADANA</div>
        <h2>Inteligencia de emergencias</h2>
        <p>
          Verifica mensajes de WhatsApp o redes sociales frente a comunicados oficiales y analiza
          fotografías para apoyar —no reemplazar— la validación de las autoridades.
        </p>
      </div>

      <div className="verificador-layout">
        {/* BLOQUE 1: VERIFICADOR DE RUMORES */}
        <div className="maigua-seccion">
          <div className="seccion-titulo-row">
            <h3>🔎 Verificador de rumores</h3>
            <span className="seccion-pill">Comunicados .gob.ec + IA</span>
          </div>

          <div className="verificador-panel">
            <form onSubmit={verificar}>
              <label htmlFor="mensaje-rumor">Pega el mensaje o cadena que deseas comprobar</label>
              <textarea
                id="mensaje-rumor"
                value={texto}
                onChange={(event) => setTexto(event.target.value)}
                placeholder="Ej.: Están compartiendo que una vía de Santo Domingo está cerrada por una inundación..."
                minLength={12}
                maxLength={3000}
                required
              />
              <div className="verificador-controles">
                <span>{texto.length}/3000 caracteres</span>
                <div className="verificador-btns">
                  {texto && (
                    <button
                      type="button"
                      className="btn-limpiar"
                      onClick={() => {
                        setTexto('');
                        setResultado(null);
                        setError('');
                        setCopiado(false);
                      }}
                    >
                      Limpiar
                    </button>
                  )}
                  <button
                    className="btn btn-ruta"
                    type="submit"
                    disabled={cargando || texto.trim().length < 12}
                  >
                    {cargando ? 'Comprobando…' : 'Comprobar mensaje'}
                  </button>
                </div>
              </div>
            </form>

            <div className="verificador-ejemplos">
              <span>Probar con un ejemplo rápido:</span>
              <div>
                {EJEMPLOS.map((ejemplo, indice) => (
                  <button
                    type="button"
                    key={indice}
                    onClick={() => {
                      setTexto(ejemplo.texto);
                      setResultado(null);
                      setError('');
                      setCopiado(false);
                    }}
                  >
                    {ejemplo.titulo}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {error && (
            <div className="verificador-error" role="alert">
              {error}
            </div>
          )}

          {resultado && (
            <article className={`verificador-resultado ${estado.clase}`} aria-live="polite">
              <div className="verificador-resultado-top">
                <div className="verificador-resultado-cabecera">
                  <span className="verificador-resultado-icono">{estado.icono}</span>
                  <div>
                    <small>RESULTADO DE LA COMPROBACIÓN</small>
                    <h3>{estado.etiqueta}</h3>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-copiar-wa"
                  onClick={copiarParaWhatsApp}
                >
                  {copiado ? '✓ Copiado' : 'Copiar para WhatsApp'}
                </button>
              </div>

              <p>{resultado.explicacion}</p>

              {resultado.fuentes?.length > 0 && (
                <div className="verificador-lista-fuentes">
                  <strong>Comunicados oficiales utilizados</strong>
                  {resultado.fuentes.map((fuente, indice) => (
                    <a
                      href={fuente.url}
                      target="_blank"
                      rel="noreferrer"
                      key={`${fuente.url}-${indice}`}
                    >
                      {fuente.nombre || fuente.entidad || 'Fuente oficial'} —{' '}
                      {fuente.titulo || 'Ver comunicado'} ↗
                    </a>
                  ))}
                </div>
              )}

              {resultado.fuentes_consulta?.length > 0 && (
                <div className="verificador-lista-fuentes">
                  <strong>Consulta también los portales institucionales</strong>
                  <div className="fuentes-chips">
                    {resultado.fuentes_consulta.map((fuente) => (
                      <a
                        href={fuente.url}
                        target="_blank"
                        rel="noreferrer"
                        key={fuente.url}
                        className="fuente-chip-link"
                      >
                        {fuente.nombre} ↗
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <div className="verificador-nota">
                Este resultado es orientativo. La ausencia de un comunicado en el sistema no
                demuestra que un hecho sea falso.
              </div>
            </article>
          )}
        </div>

        {/* BLOQUE 2: ANÁLISIS VISUAL DE FOTOGRAFÍAS */}
        <div className="maigua-seccion">
          <div className="seccion-titulo-row">
            <h3>📷 Análisis visual de fotografías</h3>
            <span className="seccion-pill">Apoyo visual con IA</span>
          </div>

          <div className="verificador-panel">
            <form onSubmit={analizarFoto} className="foto-form">
              <div>
                <label htmlFor="tipo-foto">Tipo de incidente declarado</label>
                <select
                  id="tipo-foto"
                  value={tipoFoto}
                  onChange={(event) => setTipoFoto(event.target.value)}
                >
                  <option value="inundacion">Inundación</option>
                  <option value="socavon">Socavón</option>
                  <option value="deslave">Deslave</option>
                  <option value="bloqueo">Bloqueo de vía</option>
                  <option value="otro">Otro</option>
                </select>
              </div>
              <div>
                <label htmlFor="foto-rumor">Fotografía (JPG, PNG o WEBP)</label>
                <input
                  id="foto-rumor"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  required
                  onChange={handleSeleccionFoto}
                />
              </div>
              <button className="btn btn-ruta" type="submit" disabled={!foto || cargandoFoto}>
                {cargandoFoto ? 'Analizando…' : 'Analizar fotografía'}
              </button>
            </form>

            {fotoPreview && (
              <div className="foto-preview-box">
                <img src={fotoPreview} alt="Vista previa de fotografía seleccionada" />
                <span>{foto?.name}</span>
              </div>
            )}
          </div>

          {errorFoto && (
            <div className="verificador-error" role="alert">
              {errorFoto}
            </div>
          )}

          {resultadoFoto && (
            <article className="verificador-resultado foto-resultado" aria-live="polite">
              <div className="foto-resultado-grid">
                <div>
                  <small>COMPATIBILIDAD VISUAL</small>
                  <h3>
                    {resultadoFoto.verificado
                      ? 'Compatible con el incidente declarado'
                      : 'No confirmado visualmente'}
                  </h3>
                </div>
                <div className={`gravedad-card gravedad-${resultadoFoto.gravedad || 'pendiente'}`}>
                  <small>GRAVEDAD VISUAL</small>
                  <strong>
                    {resultadoFoto.gravedad
                      ? resultadoFoto.gravedad.toUpperCase()
                      : 'NO DISPONIBLE'}
                  </strong>
                </div>
              </div>
              {resultadoFoto.foto && !fotoPreview && (
                <div className="foto-preview-box">
                  <img
                    src={mediaUrl(resultadoFoto.foto)}
                    alt="Fotografía analizada"
                    loading="lazy"
                  />
                </div>
              )}
              <p>{resultadoFoto.explicacion}</p>
              <div className="verificador-nota">
                El análisis describe elementos visibles. No certifica autenticidad, fecha,
                ubicación ni pertenencia a Santo Domingo.
              </div>
            </article>
          )}
        </div>
      </div>

      <aside className="verificador-aviso">
        <strong>Importante:</strong> no difundas cadenas sin comprobar. En una emergencia, sigue
        las instrucciones de las autoridades.
      </aside>
    </section>
  );
}
