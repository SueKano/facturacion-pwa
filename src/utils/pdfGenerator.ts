import { jsPDF } from 'jspdf';
import { Documento, PerfilEmpresa } from '../types';
import {
  buildDescriptivePdfFilename,
  formatCurrencyES,
  formatDateES,
  formatDiscountES,
  formatQuantityDisplay,
  getCoverLetterTexts,
  getPartidasParaImprimir,
  groupPartidasByCapitulo,
  hasAnyCapitulo,
  isCapituloPartida,
  isCoverPageEnabled
} from './formatters';

const PT_TO_MM = 0.3528;
const LINE_HEIGHT_FACTOR = 1.15;

/**
 * Ajusta un texto a un ancho máximo: primero reduce la letra hasta `minFontSize`
 * y, si aun así no cabe en una línea, lo reparte en varias líneas.
 * Deja la fuente del PDF en el tamaño resultante.
 */
function fitTextToWidth(
  pdf: jsPDF,
  text: string,
  maxWidth: number,
  fontSize: number,
  minFontSize: number
): { lines: string[]; lineHeight: number } {
  let size = fontSize;
  pdf.setFontSize(size);
  while (size > minFontSize && pdf.getTextWidth(text) > maxWidth) {
    size = Math.max(minFontSize, size - 0.5);
    pdf.setFontSize(size);
  }

  const lines = pdf.splitTextToSize(text, maxWidth) as string[];
  return { lines, lineHeight: size * PT_TO_MM * LINE_HEIGHT_FACTOR };
}

/**
 * Dibuja el isotipo arquitectónico sobrio de INSTALVERT S.L.
 */
function drawDefaultInstalvertLogo(
  doc: jsPDF,
  originX: number,
  originY: number,
  size: number
) {
  doc.setFillColor(27, 94, 145);
  doc.roundedRect(originX, originY, size, size, 1.8, 1.8, 'F');

  doc.setFillColor(255, 255, 255);
  doc.rect(
    originX + size * 0.18,
    originY + size * 0.22,
    size * 0.22,
    size * 0.46,
    'F'
  );

  doc.setDrawColor(27, 94, 145);
  doc.setLineWidth(0.5);
  for (let floorIndex = 0; floorIndex < 4; floorIndex++) {
    const lineY = originY + size * (0.3 + floorIndex * 0.09);
    doc.line(originX + size * 0.22, lineY, originX + size * 0.36, lineY);
  }

  doc.setFillColor(226, 232, 240);
  doc.rect(
    originX + size * 0.45,
    originY + size * 0.14,
    size * 0.24,
    size * 0.54,
    'F'
  );

  doc.setFillColor(56, 189, 248);
  doc.rect(
    originX + size * 0.74,
    originY + size * 0.14,
    size * 0.06,
    size * 0.54,
    'F'
  );
}

/**
 * Genera el PDF A4 oficial de INSTALVERT con estética de documento fiscal español real
 * (bordes rectos, líneas de tabla finas, tipografía limpia y números alineados).
 */
export function createInstalvertPdf(documento: Documento, perfil: PerfilEmpresa): jsPDF {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  const isFactura = documento.tipo === 'factura';

  // =========================================================================
  // 1. CABECERA REUTILIZABLE (Logo + Datos fiscales + Línea divisoria)
  //    Se dibuja en la primera página y en cada nueva página generada.
  // =========================================================================
  // El logo propio conserva sus proporciones: hasta 34 mm de alto y 70 mm de ancho
  const LOGO_MAX_HEIGHT = 34;
  const LOGO_MAX_WIDTH = 70;
  let customLogo: { dataUrl: string; format: string; width: number; height: number } | null =
    null;
  if (perfil.logo_data_url && perfil.logo_data_url.startsWith('data:image/')) {
    try {
      const format = perfil.logo_data_url.includes('image/png') ? 'PNG' : 'JPEG';
      const props = pdf.getImageProperties(perfil.logo_data_url);
      const ratio = props.width > 0 && props.height > 0 ? props.width / props.height : 1;
      let width = LOGO_MAX_HEIGHT * ratio;
      let height = LOGO_MAX_HEIGHT;
      if (width > LOGO_MAX_WIDTH) {
        width = LOGO_MAX_WIDTH;
        height = width / ratio;
      }
      customLogo = { dataUrl: perfil.logo_data_url, format, width, height };
    } catch (error) {
      console.warn('[PDF] No se pudo leer el logo; se usa el logo por defecto.', error);
      customLogo = null;
    }
  }

  const drawPageHeader = (): number => {
    const startY = 14;
    const logoWidth = customLogo ? customLogo.width : LOGO_MAX_HEIGHT;
    const logoHeight = customLogo ? customLogo.height : LOGO_MAX_HEIGHT;

    const rightX = pageWidth - margin;
    // El nombre nunca puede invadir el logo
    const headerTextMaxWidth = rightX - (margin + logoWidth + 6);
    const nombreComercial = perfil.nombre_comercial?.trim() || '';

    // Precalcular alturas para centrar verticalmente el texto respecto al logo si es más bajo
    pdf.setFont('helvetica', 'bold');
    const nombreCabecera = fitTextToWidth(
      pdf,
      nombreComercial || perfil.nombre_empresa || 'Empresa',
      headerTextMaxWidth,
      12,
      9
    );
    const nombreFontSize = pdf.getFontSize();

    let headerShift =
      (nombreCabecera.lines.length - 1) * nombreCabecera.lineHeight;

    let razonSocial: { lines: string[]; lineHeight: number } | null = null;
    let razonFontSize = 9;
    if (nombreComercial && perfil.nombre_empresa) {
      pdf.setFont('helvetica', 'bold');
      razonSocial = fitTextToWidth(
        pdf,
        perfil.nombre_empresa,
        headerTextMaxWidth,
        9,
        7.5
      );
      razonFontSize = pdf.getFontSize();
      headerShift += 4.8 + (razonSocial.lines.length - 1) * razonSocial.lineHeight;
    }

    const textBlockHeight = 25 + headerShift;
    // Logo y datos fiscales centrados entre sí, sea cual sea el más alto
    const textOffsetY = Math.max(0, (logoHeight - textBlockHeight) / 2);
    const textStartY = startY + textOffsetY;
    const logoY = startY + Math.max(0, (textBlockHeight - logoHeight) / 2);

    let logoRendered = false;
    if (customLogo) {
      try {
        pdf.addImage(
          customLogo.dataUrl,
          customLogo.format,
          margin,
          logoY,
          customLogo.width,
          customLogo.height
        );
        logoRendered = true;
      } catch (error) {
        console.warn('[PDF] No se pudo dibujar el logo; se usa el logo por defecto.', error);
      }
    }
    if (!logoRendered) {
      drawDefaultInstalvertLogo(pdf, margin, logoY, LOGO_MAX_HEIGHT);
    }

    pdf.setTextColor(27, 94, 145);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(nombreFontSize);
    pdf.text(nombreCabecera.lines, rightX, textStartY + 4.5, {
      align: 'right',
      lineHeightFactor: LINE_HEIGHT_FACTOR
    });

    let currentShift =
      (nombreCabecera.lines.length - 1) * nombreCabecera.lineHeight;

    if (razonSocial) {
      pdf.setTextColor(51, 65, 85);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(razonFontSize);
      pdf.text(razonSocial.lines, rightX, textStartY + currentShift + 9.3, {
        align: 'right',
        lineHeightFactor: LINE_HEIGHT_FACTOR
      });
      currentShift += 4.8 + (razonSocial.lines.length - 1) * razonSocial.lineHeight;
    }

    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.text(`CIF: ${perfil.cif}`, rightX, textStartY + currentShift + 9.8, {
      align: 'right'
    });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.8);
    pdf.setTextColor(51, 65, 85);
    pdf.text(perfil.direccion, rightX, textStartY + currentShift + 14.5, {
      align: 'right'
    });
    pdf.text(`Tel.: ${perfil.telefonos}`, rightX, textStartY + currentShift + 19, {
      align: 'right'
    });
    pdf.text(`Email: ${perfil.email}`, rightX, textStartY + currentShift + 23.5, {
      align: 'right'
    });

    const dividerY = startY + Math.max(logoHeight + 2.5, textBlockHeight + 3);

    // Línea divisoria sobria
    pdf.setDrawColor(27, 94, 145);
    pdf.setLineWidth(0.6);
    pdf.line(margin, dividerY, pageWidth - margin, dividerY);

    return dividerY + 4.5;
  };

  let y = drawPageHeader();

  const showCoverPage = isCoverPageEnabled(documento, perfil);

  // =========================================================================
  // 1B. PORTADA / CARTA DE PRESENTACIÓN OPCIONAL (PÁGINA 1 EN PRESUPUESTOS)
  // =========================================================================
  if (showCoverPage) {
    const carta = getCoverLetterTexts(documento, perfil);

    // Título centrado subrayado (ej. División Reformas), configurable en Ajustes
    if (carta.titulo) {
      y += 9;
      pdf.setTextColor(30, 58, 138);
      pdf.setFont('times', 'bolditalic');
      pdf.setFontSize(17);
      pdf.text(carta.titulo, pageWidth / 2, y, { align: 'center' });
      const divW = pdf.getTextWidth(carta.titulo);
      pdf.setDrawColor(30, 58, 138);
      pdf.setLineWidth(0.5);
      pdf.line(
        pageWidth / 2 - divW / 2,
        y + 1.3,
        pageWidth / 2 + divW / 2,
        y + 1.3
      );
    }

    // Referencia y fecha a la derecha
    y += 22;
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13.5);
    pdf.text(carta.referencia, pageWidth - margin, y, { align: 'right' });

    y += 9;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10.5);
    pdf.setTextColor(30, 41, 59);
    pdf.text(carta.lugarYFecha, pageWidth - margin, y, { align: 'right' });

    // Saludo y cuerpo de la carta
    const letterLeft = margin + 4;
    const letterWidth = contentWidth - 8;

    y += 24;
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);
    pdf.text(carta.saludo, letterLeft, y);

    // Párrafo con el asunto destacado en azul negrita cursiva subrayado
    y += 18;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);
    pdf.setTextColor(15, 23, 42);
    // Ancho de la introducción más un espacio antes del asunto
    const prefixW =
      pdf.getTextWidth(carta.introduccion) + pdf.getTextWidth(' ') * 1.3;

    pdf.text(carta.introduccion, letterLeft, y);

    pdf.setFont('helvetica', 'bolditalic');
    pdf.setFontSize(11.5);
    pdf.setTextColor(2, 132, 199);
    pdf.setDrawColor(2, 132, 199);
    pdf.setLineWidth(0.45);

    const firstLineAvailW = Math.max(0, letterWidth - prefixW);
    const words = carta.asunto.split(/\s+/).filter(Boolean);
    let currentLine = '';
    let isFirstAsuntoLine = true;
    let asuntoY = y;

    const flushAsuntoLine = (text: string, startX: number, lineY: number) => {
      if (!text) return;
      pdf.text(text, startX, lineY);
      const w = pdf.getTextWidth(text);
      pdf.line(startX, lineY + 1.1, startX + w, lineY + 1.1);
    };

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      const limitW = isFirstAsuntoLine ? firstLineAvailW : letterWidth;
      if (pdf.getTextWidth(candidate) <= limitW) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          flushAsuntoLine(
            currentLine,
            isFirstAsuntoLine ? letterLeft + prefixW : letterLeft,
            asuntoY
          );
          asuntoY += 6;
          isFirstAsuntoLine = false;
          currentLine = word;
        } else {
          // No cabe ni la primera palabra en la línea del prefijo: bajar directamente
          if (isFirstAsuntoLine) {
            asuntoY += 6;
            isFirstAsuntoLine = false;
          }
          currentLine = word;
        }
      }
    }
    if (currentLine) {
      flushAsuntoLine(
        currentLine,
        isFirstAsuntoLine ? letterLeft + prefixW : letterLeft,
        asuntoY
      );
    }

    y = asuntoY + 20;

    // Párrafo de cierre
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);
    pdf.setTextColor(15, 23, 42);
    const closingLines = pdf.splitTextToSize(carta.cierre, letterWidth) as string[];
    pdf.text(closingLines, letterLeft, y, { lineHeightFactor: 1.45 });
    y += closingLines.length * 6.2 + 20;

    // Firma derecha
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);
    pdf.text(carta.firma, pageWidth - margin - 14, y, { align: 'right' });

    // Bloque inferior de contacto
    const contactY = pageHeight - 52;
    if (perfil.telefonos?.trim()) {
      pdf.setTextColor(30, 58, 138);
      pdf.setFont('times', 'bold');
      pdf.setFontSize(10.5);
      pdf.text(
        `DEPARTAMENTO TÉCNICO-COMERCIAL: ${perfil.telefonos}`,
        pageWidth / 2,
        contactY,
        { align: 'center' }
      );
    }
    if (perfil.email?.trim()) {
      pdf.setTextColor(30, 41, 59);
      pdf.setFont('times', 'normal');
      pdf.setFontSize(10);
      pdf.text(`E-mail: ${perfil.email}`, pageWidth / 2, contactY + 7, {
        align: 'center'
      });
    }

    // Círculo decorativo con número 1, línea sutil y nota "Ejemplar para el interesado."
    const circleX = margin + 9;
    const circleY = pageHeight - 20;
    pdf.setFillColor(186, 208, 230);
    pdf.circle(circleX, circleY, 9.5, 'F');
    pdf.setFillColor(120, 158, 198);
    pdf.circle(circleX, circleY + 1.2, 7.2, 'F');

    pdf.setTextColor(255, 255, 255);
    pdf.setFont('times', 'normal');
    pdf.setFontSize(11);
    pdf.text('1', circleX, circleY + 2.4, { align: 'center' });

    pdf.setDrawColor(148, 180, 212);
    pdf.setLineWidth(0.35);
    pdf.line(circleX + 6, pageHeight - 11.5, pageWidth - margin, pageHeight - 19);

    pdf.setTextColor(37, 99, 235);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.text(
      'Ejemplar para el interesado.',
      pageWidth - margin - 2,
      pageHeight - 20.5,
      { align: 'right' }
    );

    // Pasar a página 2 para el cuerpo del presupuesto
    pdf.addPage();
    y = drawPageHeader();
  }

  // =========================================================================
  // 2. METADATOS Y CLIENTE (Cajas rectas de factura formal)
  // =========================================================================
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.3);
  pdf.rect(margin, y, contentWidth, 9.5, 'FD');

  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.2);
  const refText = documento.referencia?.trim()
    ? `REF.: ${documento.referencia.trim()}`
    : `REF.: ${documento.ubicacion_obra || 'TRABAJOS VERTICALES Y REFORMAS'}`;
  pdf.text(refText.slice(0, 68), margin + 3.5, y + 6.3);

  const labelNum = isFactura ? 'N.º FACTURA:' : 'N.º PRESUPUESTO:';
  pdf.setTextColor(27, 94, 145);
  pdf.setFontSize(10);
  pdf.text(`${labelNum} ${documento.numero}`, pageWidth - margin - 3.5, y + 6.3, {
    align: 'right'
  });

  y += 11.5;

  // Caja dividida en 2 columnas: Cliente (izquierda) | Fecha (derecha)
  const cli = documento.cliente_snapshot;
  const colSplitX = margin + contentWidth * 0.74;
  const clientColMaxWidth = colSplitX - margin - 7;

  const cifAndTel = [
    cli.cif ? `CIF/NIF: ${cli.cif}` : '',
    cli.telefono ? `Tel.: ${cli.telefono}` : ''
  ]
    .filter(Boolean)
    .join('   ·   ');
  const direccionLine = cli.direccion?.trim()
    ? `Dirección: ${cli.direccion.trim()}`
    : '';
  const cpCiudad = [cli.codigo_postal?.trim(), cli.ciudad?.trim()]
    .filter(Boolean)
    .join(' ');
  const infoAdicional = cli.info_adicional?.trim() || '';

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.8);
  const rawExtraLines = [cifAndTel, direccionLine, cpCiudad, infoAdicional].filter(
    Boolean
  );
  const extraLines: string[] = [];
  for (const line of rawExtraLines) {
    const split = pdf.splitTextToSize(line, clientColMaxWidth) as string[];
    extraLines.push(...split);
  }

  const clientBoxHeight = Math.max(25, 13.5 + extraLines.length * 4.8);

  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.3);
  pdf.rect(margin, y, contentWidth, clientBoxHeight, 'FD');
  pdf.line(colSplitX, y, colSplitX, y + clientBoxHeight);

  pdf.setTextColor(100, 116, 139);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.8);
  pdf.text('CLIENTE', margin + 3.5, y + 4.8);

  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.8);
  pdf.text(cli.nombre || 'Cliente / Comunidad de Propietarios', margin + 3.5, y + 9.8);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.8);
  pdf.setTextColor(30, 41, 59);
  extraLines.forEach((line, idx) => {
    pdf.text(line, margin + 3.5, y + 15 + idx * 4.6);
  });

  const dateCenterX = colSplitX + (pageWidth - margin - colSplitX) / 2;
  const dateCenterY = y + clientBoxHeight / 2;
  pdf.setTextColor(100, 116, 139);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.8);
  pdf.text('FECHA', dateCenterX, dateCenterY - 3, { align: 'center' });

  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text(formatDateES(documento.fecha), dateCenterX, dateCenterY + 4.5, {
    align: 'center'
  });

  y += clientBoxHeight + 6;

  // =========================================================================
  // 3. CUERPO: Encabezado centrado subrayado + Ubicación + Tabla de partidas
  // =========================================================================
  const bodyHeading = isFactura ? 'TRABAJOS REALIZADOS' : 'PRESUPUESTO DE TRABAJOS';
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text(bodyHeading, pageWidth / 2, y, { align: 'center' });

  const headingWidth = pdf.getTextWidth(bodyHeading);
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.45);
  pdf.line(
    pageWidth / 2 - headingWidth / 2,
    y + 1.2,
    pageWidth / 2 + headingWidth / 2,
    y + 1.2
  );

  y += 5.5;

  const ubicacion =
    documento.ubicacion_obra?.trim() ||
    [cli.direccion, [cli.codigo_postal, cli.ciudad].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join(', ');

  if (ubicacion) {
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.25);
    pdf.rect(margin, y, contentWidth, 7.5, 'FD');
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.text('UBICACIÓN DE LA OBRA: ', margin + 3, y + 5.1);
    const labelW = pdf.getTextWidth('UBICACIÓN DE LA OBRA: ');
    pdf.setFont('helvetica', 'normal');
    pdf.text(ubicacion.slice(0, 85), margin + 3 + labelW, y + 5.1);
    y += 9.5;
  }

  // Los capítulos que aún no tienen trabajos no salen en el PDF
  const partidasImprimibles = getPartidasParaImprimir(documento.partidas);
  const hasCapitulos = hasAnyCapitulo(partidasImprimibles);
  const bloquesPartidas = groupPartidasByCapitulo(partidasImprimibles);
  const hasAnyDiscount = partidasImprimibles.some(
    (partida) =>
      !isCapituloPartida(partida) && (partida.descuento_porcentaje ?? 0) > 0
  );

  const colCodigoX = margin + 2.5;
  const codigoColWidth = hasCapitulos ? 13 : 0;
  const colConceptoX = margin + 3 + codigoColWidth;
  const colCantX = hasAnyDiscount
    ? margin + contentWidth - 63
    : margin + contentWidth - 50;
  const colPrecioX = hasAnyDiscount
    ? margin + contentWidth - 42
    : margin + contentWidth - 27;
  const colDtoX = margin + contentWidth - 27.5;
  const colSubtotalX = pageWidth - margin - 3;

  const drawTableHeader = (topY: number) => {
    pdf.setFillColor(27, 94, 145);
    pdf.rect(margin, topY, contentWidth, 7.5, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.3);
    if (hasCapitulos) {
      pdf.text('CÓD.', colCodigoX, topY + 5.1);
    }
    pdf.text('DESCRIPCIÓN DE LOS TRABAJOS', colConceptoX, topY + 5.1);
    pdf.text('CANT.', colCantX, topY + 5.1, { align: 'right' });
    pdf.text('PRECIO', colPrecioX, topY + 5.1, { align: 'right' });
    if (hasAnyDiscount) {
      pdf.text('DTO.', colDtoX, topY + 5.1, { align: 'right' });
    }
    pdf.text('IMPORTE', colSubtotalX, topY + 5.1, { align: 'right' });
    return topY + 7.5;
  };

  const startNewPage = (withTableHeader: boolean): number => {
    pdf.addPage();
    const nextY = drawPageHeader();
    return withTableHeader ? drawTableHeader(nextY) : nextY;
  };

  y = drawTableHeader(y);

  const descMaxWidth =
    (hasAnyDiscount ? contentWidth - 89 : contentWidth - 76) - codigoColWidth;
  const cantMaxWidth = hasAnyDiscount ? 20 : 22;

  bloquesPartidas.forEach((bloque) => {
    const cap = bloque.capitulo;
    const capTitleUpper = cap?.titulo.trim().toUpperCase() || '';

    // Cabecera de capítulo (franja destacada a todo el ancho)
    if (cap && bloque.codigoCapitulo) {
      const capHeading = `CAPÍTULO ${bloque.codigoCapitulo}${
        capTitleUpper ? `  ${capTitleUpper}` : ''
      }`;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.5);
      const capLines = pdf.splitTextToSize(capHeading, contentWidth - 7) as string[];
      const capHeight = Math.max(8, capLines.length * 4.5 + 3.5);

      // Evitar dejar una cabecera de capítulo huérfana al final de la página
      const minSpaceNeeded = capHeight + (bloque.trabajos.length > 0 ? 16 : 8);
      if (y + minSpaceNeeded > pageHeight - 25) {
        y = startNewPage(true);
      }

      pdf.setFillColor(226, 232, 240);
      pdf.setDrawColor(148, 163, 184);
      pdf.setLineWidth(0.25);
      pdf.rect(margin, y, contentWidth, capHeight, 'FD');

      pdf.setTextColor(15, 23, 42);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.5);
      pdf.text(capLines, margin + 3, y + 5.4);
      y += capHeight;
    }

    // Partidas del bloque
    bloque.trabajos.forEach((item) => {
      const { partida, codigo, numeroEnGrupo } = item;
      const titleText = (partida.titulo || `Trabajo ${numeroEnGrupo}`).toUpperCase();
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      const titleLines = pdf.splitTextToSize(titleText, descMaxWidth) as string[];

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.4);
      const descLines = partida.descripcion?.trim()
        ? (pdf.splitTextToSize(partida.descripcion.trim(), descMaxWidth) as string[])
        : [];

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      const cantLines = pdf.splitTextToSize(
        formatQuantityDisplay(partida),
        cantMaxWidth
      ) as string[];

      const textBlockHeight =
        titleLines.length * 4.3 +
        (descLines.length > 0 ? descLines.length * 4 + 1.5 : 0) +
        4.5;
      const cantBlockHeight = cantLines.length * 4.3 + 4.5;
      const rowHeight = Math.max(10, textBlockHeight, cantBlockHeight);

      if (y + rowHeight > pageHeight - 25) {
        y = startNewPage(true);
      }

      pdf.setDrawColor(180, 190, 205);
      pdf.setLineWidth(0.25);
      pdf.rect(margin, y, contentWidth, rowHeight, 'S');

      if (hasCapitulos && codigo) {
        pdf.setTextColor(71, 85, 105);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.3);
        pdf.text(codigo, colCodigoX, y + 4.8);
      }

      pdf.setTextColor(15, 23, 42);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.text(titleLines, colConceptoX, y + 4.8);

      if (descLines.length > 0) {
        pdf.setTextColor(51, 65, 85);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8.4);
        pdf.text(descLines, colConceptoX, y + 4.8 + titleLines.length * 4.3 + 0.6);
      }

      pdf.setTextColor(15, 23, 42);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.text(cantLines, colCantX, y + 5.5, { align: 'right' });
      pdf.text(formatCurrencyES(partida.precio_unitario), colPrecioX, y + 5.5, {
        align: 'right'
      });
      if (hasAnyDiscount) {
        pdf.text(formatDiscountES(partida.descuento_porcentaje), colDtoX, y + 5.5, {
          align: 'right'
        });
      }

      pdf.setFont('helvetica', 'bold');
      pdf.text(formatCurrencyES(partida.subtotal), colSubtotalX, y + 5.5, {
        align: 'right'
      });

      y += rowHeight;
    });

    // Fila de cierre con el subtotal del capítulo
    if (cap && bloque.codigoCapitulo) {
      const capTotalLabel = `TOTAL CAPÍTULO ${bloque.codigoCapitulo}${
        capTitleUpper ? ` ${capTitleUpper}` : ''
      }`;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.2);
      const totalLabelLines = pdf.splitTextToSize(
        capTotalLabel,
        contentWidth - 40
      ) as string[];
      const capFooterHeight = Math.max(8, totalLabelLines.length * 4.4 + 3.6);

      if (y + capFooterHeight > pageHeight - 25) {
        y = startNewPage(true);
      }

      pdf.setFillColor(248, 250, 252);
      pdf.setDrawColor(148, 163, 184);
      pdf.setLineWidth(0.3);
      pdf.rect(margin, y, contentWidth, capFooterHeight, 'FD');

      pdf.setTextColor(15, 23, 42);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.2);
      pdf.text(totalLabelLines, margin + 3, y + 5.4);
      pdf.text(formatCurrencyES(bloque.subtotal), colSubtotalX, y + 5.4, {
        align: 'right'
      });

      y += capFooterHeight;
    }
  });

  const drawNoteBox = (noteText: string | undefined) => {
    const clean = noteText?.trim();
    if (!clean) return;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.4);
    const noteLines = pdf.splitTextToSize(clean, contentWidth - 7) as string[];
    const noteBoxH = noteLines.length * 4.2 + 5;
    if (y + noteBoxH > pageHeight - 25) {
      y = startNewPage(false);
    }
    y += 2.5;
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(180, 190, 205);
    pdf.rect(margin, y, contentWidth, noteBoxH, 'FD');
    pdf.setTextColor(51, 65, 85);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.4);
    pdf.text(noteLines, margin + 3.5, y + 4.4);
    y += noteBoxH;
  };

  drawNoteBox(documento.notas);

  // =========================================================================
  // 4. TOTALES, GARANTÍA, IBAN Y FIRMA
  // =========================================================================
  if (y > pageHeight - 68) {
    y = startNewPage(false);
  } else {
    y += 5;
  }

  const totalsWidth = 84;
  const totalsX = pageWidth - margin - totalsWidth;
  const totalsHeight = 23.5;

  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.35);
  pdf.rect(totalsX, y, totalsWidth, totalsHeight, 'FD');

  const labelImporteBase = isFactura ? 'Importe de la factura:' : 'Importe del presupuesto:';
  pdf.setTextColor(30, 41, 59);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(labelImporteBase, totalsX + 3.5, y + 6);
  pdf.setFont('helvetica', 'bold');
  pdf.text(formatCurrencyES(documento.base_imponible), totalsX + totalsWidth - 3.5, y + 6, {
    align: 'right'
  });

  pdf.setFont('helvetica', 'normal');
  pdf.text(`IVA (${documento.iva_porcentaje}%):`, totalsX + 3.5, y + 12);
  pdf.setFont('helvetica', 'bold');
  pdf.text(formatCurrencyES(documento.iva_importe), totalsX + totalsWidth - 3.5, y + 12, {
    align: 'right'
  });

  pdf.setFillColor(27, 94, 145);
  pdf.rect(totalsX, y + 15, totalsWidth, 8.5, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text('Total, IVA incluido:', totalsX + 3.5, y + 20.8);
  pdf.text(formatCurrencyES(documento.total), totalsX + totalsWidth - 3.5, y + 20.8, {
    align: 'right'
  });

  // Caja FIRMA LA EMPRESA
  const firmaBoxW = 72;
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.3);
  pdf.rect(margin, y, firmaBoxW, totalsHeight, 'S');
  pdf.setTextColor(71, 85, 105);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.text('FIRMA LA EMPRESA', margin + firmaBoxW / 2, y + 5, { align: 'center' });
  pdf.setTextColor(100, 116, 139);
  pdf.setFont('helvetica', 'normal');
  const firmaTexto = fitTextToWidth(
    pdf,
    `${perfil.nombre_empresa || 'La empresa'}${perfil.cif ? ` · ${perfil.cif}` : ''}`,
    firmaBoxW - 6,
    7.5,
    6
  );
  // La última línea queda abajo, como siempre; si hay más, suben hacia el hueco de la firma
  pdf.text(
    firmaTexto.lines,
    margin + firmaBoxW / 2,
    y + 21 - (firmaTexto.lines.length - 1) * firmaTexto.lineHeight,
    {
      align: 'center',
      lineHeightFactor: LINE_HEIGHT_FACTOR
    }
  );

  y += totalsHeight + 5.5;

  // Cláusula de garantía (solo en facturas) + IBAN
  const boxHeight = isFactura ? 14.5 : 9.5;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(180, 190, 205);
  pdf.rect(margin, y, contentWidth, boxHeight, 'FD');

  if (isFactura) {
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    const garantiaText =
      perfil.clausula_garantia || 'Esta Factura Garantiza el trabajo realizado por 3 años.';
    pdf.text(garantiaText, pageWidth / 2, y + 5.6, { align: 'center' });
  }

  pdf.setTextColor(27, 94, 145);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.text(
    `NÚMERO DE CUENTA DE TRANSFERENCIAS - ${perfil.iban}`,
    pageWidth / 2,
    isFactura ? y + 11.8 : y + 6.2,
    { align: 'center' }
  );

  // Pie de página centrado + número de página en todas las páginas (salvo la portada, que lleva su propio pie)
  const totalPages = pdf.getNumberOfPages();
  const footerY = pageHeight - 10;
  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    if (showCoverPage && pageNum === 1) continue;
    pdf.setPage(pageNum);
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.25);
    pdf.line(margin, footerY - 3.8, pageWidth - margin, footerY - 3.8);
    pdf.setTextColor(100, 116, 139);
    pdf.setFont('helvetica', 'normal');
    // Ancho centrado en (pageWidth / 2 - 6) que no llega al número de página
    const pieTexto = fitTextToWidth(
      pdf,
      `${perfil.nombre_empresa} · CIF: ${perfil.cif} · ${perfil.direccion} · Tel: ${perfil.telefonos}`,
      168,
      7.8,
      6.5
    );
    pdf.text(pieTexto.lines, pageWidth / 2 - 6, footerY, {
      align: 'center',
      lineHeightFactor: LINE_HEIGHT_FACTOR
    });
    pdf.setFontSize(7.8);
    pdf.text(`${pageNum}/${totalPages}`, pageWidth - margin, footerY, {
      align: 'right'
    });
  }

  return pdf;
}

export function printInstalvertPdf(documento: Documento, perfil: PerfilEmpresa): void {
  const pdf = createInstalvertPdf(documento, perfil);
  pdf.autoPrint();
  const blobUrl = pdf.output('bloburl');
  const win = window.open(blobUrl, '_blank');
  if (!win) {
    window.print();
  }
}

export function downloadInstalvertPdf(documento: Documento, perfil: PerfilEmpresa): string {
  const pdf = createInstalvertPdf(documento, perfil);
  const filename = buildDescriptivePdfFilename(documento);
  pdf.save(filename);
  return filename;
}

export async function shareOrDownloadInstalvertPdf(
  documento: Documento,
  perfil: PerfilEmpresa
): Promise<{ method: 'shared' | 'downloaded' | 'cancelled'; filename: string }> {
  const pdf = createInstalvertPdf(documento, perfil);
  const filename = buildDescriptivePdfFilename(documento);
  const blob = pdf.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });

  const tipoLabel = documento.tipo === 'factura' ? 'Factura' : 'Presupuesto';
  const companyLabel = perfil.nombre_empresa || 'Servicios y Reformas';
  const shareTitle = `${tipoLabel} ${documento.numero} - ${companyLabel}`;
  const shareText = `Adjunto ${tipoLabel} ${documento.numero} de ${companyLabel} (${
    documento.cliente_snapshot.nombre || 'Cliente'
  }) por importe de ${formatCurrencyES(documento.total)}.`;

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  ) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          files: [file]
        });
        return { method: 'shared', filename };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { method: 'cancelled', filename };
      }
    }
  }

  pdf.save(filename);
  return { method: 'downloaded', filename };
}
