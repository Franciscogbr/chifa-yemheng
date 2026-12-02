import { useEffect, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
const isAndroid = /Android/.test(navigator.userAgent);

interface HtmlReportPdfState {
  url: string | null;
  loading: boolean;
  error: string | null;
}

interface HtmlReportPdfViewerProps {
  title: string;
  subtitle?: string;
  frameTitle?: string;
  downloadName?: string;
  pdfUrl: string | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}

function oklchToRgb(color: string): string {
  const match = color.match(/oklch\(([^)]+)\)/i);
  if (!match) return color;
  const [lightnessRaw, chromaRaw, hueRaw, alphaRaw] = match[1]
    .replace('/', ' ')
    .trim()
    .split(/\s+/);
  const lightness = Number.parseFloat(lightnessRaw) / (lightnessRaw.endsWith('%') ? 100 : 1);
  const chroma = Number.parseFloat(chromaRaw) / (chromaRaw.endsWith('%') ? 100 : 1);
  const hue = Number.parseFloat(hueRaw) * Math.PI / 180;
  if (![lightness, chroma, hue].every(Number.isFinite)) return color;

  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linearRgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const alpha = alphaRaw === undefined
    ? 1
    : Number.parseFloat(alphaRaw) / (alphaRaw.endsWith('%') ? 100 : 1);
  const channels = linearRgb.map((value) => {
    const clipped = Math.max(0, Math.min(1, value));
    const srgb = clipped <= 0.0031308
      ? clipped * 12.92
      : 1.055 * clipped ** (1 / 2.4) - 0.055;
    return Math.round(srgb * 255);
  });
  return `rgba(${channels.join(', ')}, ${Number.isFinite(alpha) ? alpha : 1})`;
}

function normalizarColores(documento: Document, root: HTMLElement): void {
  const view = documento.defaultView;
  if (!view) return;
  const elements = [root, ...root.querySelectorAll<HTMLElement>('*')];
  for (const element of elements) {
    const styles = view.getComputedStyle(element);
    for (let index = 0; index < styles.length; index += 1) {
      const property = styles.item(index);
      const value = styles.getPropertyValue(property);
      if (value.includes('oklch')) {
        element.style.setProperty(property, value.replace(/oklch\([^)]+\)/gi, oklchToRgb));
      }
    }
  }
}

export async function createHtmlReportPdf(
  report: HTMLElement,
  pageWidthMm?: number,
): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
  ]);
  const canvas = await html2canvas(report, {
    backgroundColor: '#ffffff',
    scale: 2,
    useCORS: true,
    ignoreElements: (element) => element.classList.contains('report-pdf-actions'),
    onclone: (document, clonedReport) => normalizarColores(document, clonedReport),
  });
  const widthMm = pageWidthMm ?? Math.max(80, report.scrollWidth * 25.4 / 96);
  const heightMm = canvas.height * widthMm / canvas.width;
  const pageHeightMm = Math.min(297, Math.max(100, heightMm));
  const pageCount = Math.ceil(heightMm / pageHeightMm);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [widthMm, pageHeightMm],
    compress: true,
  });
  const image = canvas.toDataURL('image/png');

  for (let page = 0; page < pageCount; page += 1) {
    if (page > 0) pdf.addPage([widthMm, pageHeightMm], 'portrait');
    pdf.addImage(image, 'PNG', 0, -page * pageHeightMm, widthMm, heightMm);
  }

  return pdf.output('blob');
}

export function useHtmlReportPdf(
  reportRef: RefObject<HTMLElement | null>,
  ready: boolean,
  pageWidthMm?: number,
): HtmlReportPdfState {
  const [state, setState] = useState<HtmlReportPdfState>({
    url: null,
    loading: false,
    error: null,
  });

  useEffect(() => {
    if (!ready) {
      setState({ url: null, loading: false, error: null });
      return;
    }

    let vigente = true;
    let urlCreada: string | null = null;
    const report = reportRef.current;
    if (!report) {
      setState({ url: null, loading: false, error: 'No se encontró el contenido del reporte.' });
      return;
    }

    setState({ url: null, loading: true, error: null });
    void (async () => {
      try {
        const pdf = await createHtmlReportPdf(report, pageWidthMm);
        urlCreada = URL.createObjectURL(pdf);
        if (vigente) {
          setState({ url: urlCreada, loading: false, error: null });
        } else {
          URL.revokeObjectURL(urlCreada);
        }
      } catch (error) {
        if (vigente) {
          setState({
            url: null,
            loading: false,
            error: error instanceof Error
              ? `No se pudo preparar el PDF: ${error.message}`
              : 'No se pudo preparar el PDF.',
          });
        }
      }
    })();

    return () => {
      vigente = false;
      if (urlCreada) URL.revokeObjectURL(urlCreada);
    };
  }, [pageWidthMm, ready, reportRef]);

  return state;
}

export function HtmlReportPdfViewer({
  title,
  subtitle,
  frameTitle,
  downloadName = 'comprobante.pdf',
  pdfUrl,
  loading,
  error,
  onClose,
}: HtmlReportPdfViewerProps) {
  const nombreDescarga = downloadName.replace(/[\\/:*?"<>|]+/g, '-');

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleEscape);
    };
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-2 backdrop-blur-sm sm:p-5"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="y-panel"
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: 'min(1120px, 100%)',
          height: 'min(960px, 96dvh)',
          overflow: 'hidden',
          padding: 0,
          borderRadius: 18,
          boxShadow: '0 24px 80px rgba(0,0,0,.4)',
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '14px 18px',
          color: '#fff',
          background: 'linear-gradient(130deg, #7d171b 0%, #b4232a 64%, #d04a3f 100%)',
        }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{title}</h2>
            {subtitle && <p style={{ margin: '3px 0 0', fontSize: 12, opacity: .85 }}>{subtitle}</p>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {pdfUrl && (
              <a
                href={pdfUrl}
                download={nombreDescarga}
                className="y-btn"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minHeight: 36, padding: '7px 10px', color: '#fff', borderColor: 'rgba(255,255,255,.4)', background: 'rgba(255,255,255,.1)', whiteSpace: 'nowrap' }}
              >
                <Download size={16} aria-hidden="true" />
                <span>Descargar PDF</span>
              </a>
            )}
            <button
              type="button"
              className="y-icon-btn"
              aria-label="Cerrar visor PDF"
              onClick={onClose}
              style={{ width: 36, height: 36, color: '#fff', borderColor: 'rgba(255,255,255,.4)', background: 'rgba(255,255,255,.1)' }}
            >
              <X size={18} />
            </button>
          </div>
        </header>
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', background: '#525659' }}>
          {pdfUrl ? (
            isAndroid ? (
              <div style={{ display: 'grid', minHeight: 360, placeContent: 'center', justifyItems: 'center', gap: 12, padding: 24, background: '#525659', color: '#fff', textAlign: 'center' }}>
                <p style={{ margin: 0 }}>Descarga el comprobante para abrirlo en tu dispositivo.</p>
                <a
                  href={pdfUrl}
                  download={nombreDescarga}
                  className="y-btn y-btn-hero"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
                >
                  <Download size={18} aria-hidden="true" />
                  Descargar PDF
                </a>
              </div>
            ) : (
              <iframe
                title={frameTitle ?? `Visor PDF: ${title}`}
                src={pdfUrl}
                style={{ display: 'block', width: '100%', height: '100%', minHeight: 360, border: 0, background: '#525659' }}
              />
            )
          ) : error ? (
            <p role="alert" style={{ margin: 20, padding: 16, borderRadius: 10, background: '#fff' }}>{error}</p>
          ) : (
            <p role="status" style={{ padding: 24, color: '#fff' }}>
              {loading ? 'Preparando visor PDF…' : 'Preparando reporte…'}
            </p>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}
