import type { Documento, PartidaTrabajo, PerfilEmpresa } from '../types';

/**
 * Redondea siempre a 2 decimales evitando errores de coma flotante en JavaScript.
 */
export function round2(num: number): number {
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Convierte cualquier entrada de teclado móvil o escritorio (con coma o punto)
 * en un número decimal válido.
 * Ejemplos soportados:
 * - "125,50" -> 125.5
 * - "125.50" -> 125.5
 * - "1.250,50" -> 1250.5
 * - "1,250.50" -> 1250.5
 */
export function parseDecimalInput(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? round2(raw) : 0;
  }
  if (!raw) return 0;

  let cleaned = String(raw)
    .trim()
    .replace(/[€$\s]/g, '');

  if (!cleaned) return 0;

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // Si tiene ambos, el último símbolo es el separador decimal
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    if (lastComma > lastDot) {
      // Formato español: 1.250,50
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato inglés: 1,250.50
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Reemplazar coma por punto decimal
    const parts = cleaned.split(',');
    if (parts.length > 2) {
      const decimal = parts.pop();
      cleaned = parts.join('') + '.' + decimal;
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  } else if (hasDot) {
    const parts = cleaned.split('.');
    if (parts.length > 2) {
      const decimal = parts.pop();
      cleaned = parts.join('') + '.' + decimal;
    }
  }

  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? round2(parsed) : 0;
}

/**
 * Formatea un número en euros con formato español estricto: "2.753,50 €"
 */
export function formatCurrencyES(amount: number): string {
  const safe = round2(amount || 0);
  const isNegative = safe < 0;
  const abs = Math.abs(safe);
  const [intPart, decPart] = abs.toFixed(2).split('.');
  const intWithThousands = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${isNegative ? '-' : ''}${intWithThousands},${decPart} €`;
}

/**
 * Formatea un número con coma decimal en español sin el símbolo € (para tablas o inputs)
 */
export function formatNumberES(amount: number, forceTwoDecimals = true): string {
  const safe = round2(amount || 0);
  if (!forceTwoDecimals && Number.isInteger(safe)) {
    return String(safe);
  }
  const [intPart, decPart] = safe.toFixed(2).split('.');
  const intWithThousands = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${intWithThousands},${decPart}`;
}

/**
 * Formatea un valor numérico para mostrar en un input editable con coma española
 */
export function formatEditableDecimal(amount: number): string {
  const safe = round2(amount || 0);
  if (safe === 0) return '';
  if (Number.isInteger(safe)) return String(safe);
  return String(safe).replace('.', ',');
}

/**
 * Formatea la parte numérica de una cantidad con coma española sin ceros innecesarios
 * (ej. 14 -> "14", 12.5 -> "12,5", 12.75 -> "12,75").
 */
export function formatQuantityNumber(amount: number): string {
  const safe = round2(amount || 0);
  if (Number.isInteger(safe)) return String(safe);
  return String(safe).replace('.', ',');
}

/**
 * Extrae el valor numérico inicial y la unidad opcional de un campo de cantidad
 * que puede incluir letras (ej. "1 UD", "14 m2", "12,5 m²", "1.250,50 m3").
 * Nunca concatena dígitos pertenecientes a la unidad (como el "2" de "m2").
 */
export function parseQuantityInput(
  raw: string | number | undefined | null
): { cantidad: number; cantidad_texto?: string } {
  if (typeof raw === 'number') {
    const safe = Number.isFinite(raw) && raw >= 0 ? round2(raw) : 0;
    return { cantidad: safe, cantidad_texto: undefined };
  }

  const trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return { cantidad: 0, cantidad_texto: undefined };
  }

  const match = trimmed.match(
    /^\s*([+-]?(?:\d+(?:[.,]\d+)*|[.,]\d+))[.,]?\s*(.*)$/
  );
  if (!match) {
    return { cantidad: 0, cantidad_texto: undefined };
  }

  const rawNumberToken =
    match[1].startsWith(',') || match[1].startsWith('.')
      ? `0${match[1]}`
      : match[1];
  const parsedNumber = parseDecimalInput(rawNumberToken);
  const cantidad = parsedNumber >= 0 ? parsedNumber : 0;

  const cleanUnit = (match[2] || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  if (!cleanUnit) {
    return { cantidad, cantidad_texto: undefined };
  }

  const needsSpace = /^[a-zA-ZÁÉÍÓÚÜÑáéíóúüñ]/.test(cleanUnit);
  const cantidad_texto = `${formatQuantityNumber(cantidad)}${
    needsSpace ? ' ' : ''
  }${cleanUnit}`;

  return { cantidad, cantidad_texto };
}

/**
 * Devuelve la cantidad lista para mostrar en la vista previa A4 y en el PDF
 * (ej. "1 UD", "14 m2" o "14").
 */
export function formatQuantityDisplay(
  partida: Pick<PartidaTrabajo, 'cantidad' | 'cantidad_texto'>
): string {
  const customText = partida.cantidad_texto?.trim();
  if (customText) {
    return customText;
  }
  return formatNumberES(partida.cantidad, false);
}

/**
 * Limita cualquier porcentaje de descuento al rango válido [0, 100] con hasta 2 decimales.
 */
export function clampDiscountPercentage(value: number | undefined | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (value >= 100) {
    return 100;
  }
  return round2(value);
}

/**
 * Procesa la entrada de descuento en tiempo real garantizando:
 * - Nunca menor que 0 ni mayor que 100.
 * - Soporte de decimales con coma o punto (ej. "0,5" -> 0.5%).
 */
export function parseDiscountInput(
  raw: string | number | undefined | null
): { descuento_porcentaje: number; sanitizedInput: string } {
  if (typeof raw === 'number') {
    const clamped = clampDiscountPercentage(raw);
    return {
      descuento_porcentaje: clamped,
      sanitizedInput: clamped > 0 ? formatQuantityNumber(clamped) : ''
    };
  }

  const str = String(raw ?? '');
  if (!str.trim()) {
    return { descuento_porcentaje: 0, sanitizedInput: '' };
  }

  if (str.trim().startsWith('-')) {
    const hasDigits = /\d/.test(str);
    return { descuento_porcentaje: 0, sanitizedInput: hasDigits ? '0' : '' };
  }

  const cleanedChars = str.replace(/[^0-9.,]/g, '');
  if (!cleanedChars) {
    return { descuento_porcentaje: 0, sanitizedInput: '' };
  }

  const normalizedForParse =
    cleanedChars.startsWith(',') || cleanedChars.startsWith('.')
      ? `0${cleanedChars}`
      : cleanedChars;

  const rawNumeric = parseDecimalInput(normalizedForParse);
  if (rawNumeric < 0) {
    return { descuento_porcentaje: 0, sanitizedInput: '0' };
  }

  if (rawNumeric > 100 || (rawNumeric === 100 && /[.,]/.test(cleanedChars))) {
    return { descuento_porcentaje: 100, sanitizedInput: '100' };
  }

  return {
    descuento_porcentaje: clampDiscountPercentage(rawNumeric),
    sanitizedInput: cleanedChars
  };
}

/**
 * Formatea un porcentaje de descuento para mostrar en tablas A4 y PDF (ej. 0.5 -> "0,5%").
 */
export function formatDiscountES(descuento?: number): string {
  const safe = clampDiscountPercentage(descuento);
  if (safe <= 0) return '—';
  return `${formatQuantityNumber(safe)}%`;
}

/**
 * Calcula el importe sin IVA (base imponible) de una línea de trabajo aplicando su descuento.
 */
export function calculateLineSubtotal(
  cantidad: number,
  precioUnitario: number,
  descuentoPorcentaje = 0
): number {
  const safeCantidad = round2(cantidad >= 0 ? cantidad : 0);
  const safePrecio = round2(precioUnitario >= 0 ? precioUnitario : 0);
  const safeDescuento = clampDiscountPercentage(descuentoPorcentaje);
  const importeBruto = round2(safeCantidad * safePrecio);
  if (safeDescuento <= 0) {
    return importeBruto;
  }
  return round2(importeBruto * ((100 - safeDescuento) / 100));
}

/**
 * Convierte fecha ISO "YYYY-MM-DD" a formato español "DD-MM-YYYY" (ej. 23-11-2026)
 */
export function formatDateES(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('T')[0].split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

const SPANISH_MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre'
];

/**
 * Convierte fecha ISO "YYYY-MM-DD" a formato largo español (ej. "23 de noviembre de 2026")
 */
export function formatLongDateES(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('T')[0].split('-');
  if (parts.length !== 3) return isoDate;
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(day) ||
    monthIdx < 0 ||
    monthIdx > 11
  ) {
    return formatDateES(isoDate);
  }
  return `${day} de ${SPANISH_MONTHS[monthIdx]} de ${year}`;
}

/**
 * Devuelve la fecha actual en formato YYYY-MM-DD local
 */
export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Devuelve true si la entrada del array `partidas` representa una cabecera de capítulo.
 */
export function isCapituloPartida(
  partida: Pick<PartidaTrabajo, 'tipo'> | undefined | null
): boolean {
  return partida?.tipo === 'capitulo';
}

/**
 * Devuelve true si el documento contiene al menos un capítulo.
 */
export function hasAnyCapitulo(partidas: PartidaTrabajo[]): boolean {
  return partidas.some((partida) => isCapituloPartida(partida));
}

/**
 * Formatea un número de capítulo con dos dígitos (ej. 1 -> "01", 12 -> "12").
 */
export function formatChapterNumber(num: number): string {
  return String(Math.max(1, num)).padStart(2, '0');
}

/**
 * Formatea el código jerárquico de una partida dentro de un capítulo (ej. "01.01").
 */
export function formatPartidaCode(chapterNum: number, itemNum: number): string {
  return `${formatChapterNumber(chapterNum)}.${String(Math.max(1, itemNum)).padStart(2, '0')}`;
}

export interface PartidaConMeta {
  partida: PartidaTrabajo;
  flatIndex: number;
  /** Código jerárquico (ej. "01.01") cuando pertenece a un capítulo */
  codigo?: string;
  /** Posición 1-based dentro de su grupo */
  numeroEnGrupo: number;
}

export interface BloquePartidas {
  /** null para trabajos sueltos anteriores al primer capítulo o en documentos sin capítulos */
  capitulo: PartidaTrabajo | null;
  capituloFlatIndex: number | null;
  /** Número de capítulo 1-based si capitulo !== null */
  numeroCapitulo: number | null;
  /** Código de capítulo formateado (ej. "01") si capitulo !== null */
  codigoCapitulo: string | null;
  trabajos: PartidaConMeta[];
  subtotal: number;
}

/**
 * Partidas tal como salen en el PDF y en la vista previa: sin los capítulos que
 * todavía no tienen ningún trabajo (así no aparece un "TOTAL CAPÍTULO ... 0,00 €").
 */
export function getPartidasParaImprimir(
  partidas: PartidaTrabajo[]
): PartidaTrabajo[] {
  return partidas.filter((partida, idx) => {
    if (!isCapituloPartida(partida)) return true;
    const siguiente = partidas[idx + 1];
    return Boolean(siguiente) && !isCapituloPartida(siguiente);
  });
}

/**
 * Saca la ciudad de una dirección escrita de corrido
 * (ej. "Avda. Alberto Alcocer, 49, 28016 Madrid" -> "Madrid").
 */
export function extractCityFromAddress(direccion: string | undefined): string {
  const texto = direccion || '';
  // "28016 Madrid" o, si va al revés, "Madrid 28016"
  const cpDelante = texto.match(/\b\d{5}[\s-]+([^,(\d]+)/);
  if (cpDelante) return cpDelante[1].trim();
  const cpDetras = texto.match(/(?:^|,)\s*([^,\d]+?)\s+\d{5}\b/);
  return cpDetras ? cpDetras[1].trim() : '';
}

/**
 * La carta de presentación sale como primera página de los presupuestos,
 * salvo que se haya desactivado en Ajustes.
 */
export function isCoverPageEnabled(
  documento: Pick<Documento, 'tipo'>,
  perfil: Pick<PerfilEmpresa, 'portada_activa'>
): boolean {
  return documento.tipo === 'presupuesto' && perfil.portada_activa !== false;
}

export interface CoverLetterTexts {
  titulo: string;
  referencia: string;
  /** Ciudad de la empresa y fecha larga (ej. "Madrid 23 de noviembre de 2026") */
  lugarYFecha: string;
  saludo: string;
  introduccion: string;
  /** Asunto destacado en azul al final de la introducción */
  asunto: string;
  cierre: string;
  firma: string;
}

/**
 * Textos de la carta de presentación, compartidos por el PDF y la vista previa.
 */
export function getCoverLetterTexts(
  documento: Pick<Documento, 'numero' | 'fecha' | 'referencia'>,
  perfil: Pick<PerfilEmpresa, 'portada_titulo' | 'direccion'>
): CoverLetterTexts {
  const asuntoBase =
    documento.referencia?.trim() || 'Trabajos de Reforma de Vivienda';
  const ciudad = extractCityFromAddress(perfil.direccion) || 'Madrid';
  return {
    titulo: (perfil.portada_titulo ?? 'División Reformas').trim(),
    referencia: `N/ref.: ${documento.numero}`,
    lugarYFecha: `${ciudad} ${formatLongDateES(documento.fecha)}`,
    saludo: 'Muy Srs. Nuestros:',
    introduccion:
      'Por el presente, nos es grato adjuntar oferta solicitada por Uds. para los:',
    asunto: /[.!?]$/.test(asuntoBase) ? asuntoBase : `${asuntoBase}.`,
    cierre:
      'Sin otro particular, y agradeciendo la confianza depositada en nuestra firma, nos ponemos a su disposición para resolver cualquier tipo de duda relacionada con el presupuesto y aprovechamos la ocasión para saludarles muy atentamente.',
    firma: 'La Empresa:'
  };
}

/**
 * Agrupa la lista plana de partidas en bloques de capítulo (más un bloque inicial
 * sin capítulo si hubiera trabajos sueltos antes del primer capítulo).
 */
export function groupPartidasByCapitulo(
  partidas: PartidaTrabajo[]
): BloquePartidas[] {
  const bloques: BloquePartidas[] = [];
  let currentBlock: BloquePartidas | null = null;
  let chapterCounter = 0;

  partidas.forEach((partida, flatIndex) => {
    if (isCapituloPartida(partida)) {
      chapterCounter += 1;
      currentBlock = {
        capitulo: partida,
        capituloFlatIndex: flatIndex,
        numeroCapitulo: chapterCounter,
        codigoCapitulo: formatChapterNumber(chapterCounter),
        trabajos: [],
        subtotal: 0
      };
      bloques.push(currentBlock);
      return;
    }

    if (!currentBlock) {
      currentBlock = {
        capitulo: null,
        capituloFlatIndex: null,
        numeroCapitulo: null,
        codigoCapitulo: null,
        trabajos: [],
        subtotal: 0
      };
      bloques.push(currentBlock);
    }

    const numeroEnGrupo = currentBlock.trabajos.length + 1;
    currentBlock.trabajos.push({
      partida,
      flatIndex,
      codigo:
        currentBlock.numeroCapitulo !== null
          ? formatPartidaCode(currentBlock.numeroCapitulo, numeroEnGrupo)
          : undefined,
      numeroEnGrupo
    });
    currentBlock.subtotal = round2(
      currentBlock.subtotal + (Number(partida.subtotal) || 0)
    );
  });

  return bloques;
}

/**
 * Recalcula todas las partidas, base imponible, IVA y total de un documento
 */
export function calculateDocumentTotals(
  partidas: PartidaTrabajo[],
  ivaPorcentaje: number
): {
  partidasActualizadas: PartidaTrabajo[];
  base_imponible: number;
  iva_importe: number;
  total: number;
} {
  const partidasActualizadas = partidas.map((partida) => {
    if (isCapituloPartida(partida)) {
      return {
        ...partida,
        tipo: 'capitulo' as const,
        cantidad: 0,
        precio_unitario: 0,
        descuento_porcentaje: 0,
        subtotal: 0
      };
    }

    const cantidad = round2(partida.cantidad >= 0 ? partida.cantidad : 0);
    const precio_unitario = round2(
      partida.precio_unitario >= 0 ? partida.precio_unitario : 0
    );
    const descuento_porcentaje = clampDiscountPercentage(
      partida.descuento_porcentaje
    );
    const subtotal = calculateLineSubtotal(
      cantidad,
      precio_unitario,
      descuento_porcentaje
    );
    return {
      ...partida,
      cantidad,
      precio_unitario,
      descuento_porcentaje,
      subtotal
    };
  });

  const base_imponible = round2(
    partidasActualizadas.reduce(
      (acc, item) => acc + (isCapituloPartida(item) ? 0 : item.subtotal),
      0
    )
  );
  const iva_importe = round2(base_imponible * (ivaPorcentaje / 100));
  const total = round2(base_imponible + iva_importe);

  return {
    partidasActualizadas,
    base_imponible,
    iva_importe,
    total
  };
}

/**
 * Genera el número de factura oficial (ej. "185/2026" o "001/2027")
 */
export function formatInvoiceNumber(counter: number, year: number): string {
  const padded = String(Math.max(1, counter)).padStart(3, '0');
  return `${padded}/${year}`;
}

/**
 * Genera el número de presupuesto oficial (ej. "PRE-1421")
 */
export function formatQuoteNumber(counter: number): string {
  return `PRE-${String(Math.max(1, counter)).padStart(3, '0')}`;
}

function normalizeDocNumber(numero: string | undefined): string {
  return (numero || '').trim().toUpperCase();
}

/**
 * Otros documentos del mismo tipo con el mismo número que `doc`.
 */
export function findSameNumberDocs(
  doc: Documento,
  documentos: Documento[]
): Documento[] {
  const numero = normalizeDocNumber(doc.numero);
  if (!numero) return [];
  return documentos.filter(
    (other) =>
      other.id !== doc.id &&
      other.tipo === doc.tipo &&
      normalizeDocNumber(other.numero) === numero
  );
}

export interface RepeatedNumberGroup {
  tipo: Documento['tipo'];
  numero: string;
  documentos: Documento[];
}

/**
 * Facturas o presupuestos que comparten número (por ejemplo, creados a la vez
 * en el móvil y en el ordenador sin conexión). Primero las facturas.
 */
export function findRepeatedNumbers(documentos: Documento[]): RepeatedNumberGroup[] {
  const groups = new Map<string, RepeatedNumberGroup>();
  for (const doc of documentos) {
    const numero = normalizeDocNumber(doc.numero);
    if (!numero) continue;
    const key = `${doc.tipo}|${numero}`;
    const group = groups.get(key);
    if (group) {
      group.documentos.push(doc);
    } else {
      groups.set(key, { tipo: doc.tipo, numero: doc.numero.trim(), documentos: [doc] });
    }
  }
  return Array.from(groups.values())
    .filter((group) => group.documentos.length > 1)
    .sort((left, right) =>
      left.tipo === right.tipo
        ? left.numero.localeCompare(right.numero, 'es', { numeric: true })
        : left.tipo === 'factura'
          ? -1
          : 1
    );
}

/**
 * Verifica si ha cambiado el año natural y reinicia automáticamente el contador de facturas a 1 (001/NuevoAño)
 */
export function ensureCurrentYearProfile(perfil: PerfilEmpresa): {
  perfil: PerfilEmpresa;
  changed: boolean;
} {
  const currentYear = new Date().getFullYear();
  if (perfil.anio_facturacion !== currentYear) {
    return {
      perfil: {
        ...perfil,
        anio_facturacion: currentYear,
        proximo_num_factura: 1,
        updated_at: new Date().toISOString()
      },
      changed: true
    };
  }
  return { perfil, changed: false };
}

/**
 * Construye un nombre de archivo PDF limpio y descriptivo:
 * Ej: "Factura_185-2026_Comunidad_Blas_Cabrera.pdf"
 */
export function buildDescriptivePdfFilename(doc: Documento): string {
  const prefijo = doc.tipo === 'factura' ? 'Factura' : 'Presupuesto';
  const numClean = (doc.numero || '001')
    .trim()
    .replace(/[/\\:*?"<>|\s]+/g, '-');

  const rawClient =
    doc.cliente_snapshot?.nombre || doc.ubicacion_obra || 'Documento';

  const clientClean = rawClient
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 42);

  return `${prefijo}_${numClean}${clientClean ? '_' + clientClean : ''}.pdf`;
}

/**
 * Normaliza un CIF, NIF o NIE español al perder el foco (onBlur):
 * - Convierte a mayúsculas y elimina espacios innecesarios.
 * - Si es un CIF (Letra + 8 caracteres), formatea con guion corporativo: "H-28451292".
 * - Si es un DNI/NIE, lo deja limpio en mayúsculas: "12345678Z".
 */
export function normalizeSpanishTaxId(raw: string): string {
  if (!raw) return '';
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return raw.trim().toUpperCase();

  // Formato CIF: Letra inicial + 7 dígitos + carácter de control
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(cleaned)) {
    return `${cleaned[0]}-${cleaned.slice(1)}`;
  }

  // Si empieza por letra de CIF seguida de números (aunque esté incompleto), mantener guion tras la letra
  if (/^[ABCDEFGHJNPQRSUVW]\d+$/.test(cleaned) && cleaned.length > 1) {
    return `${cleaned[0]}-${cleaned.slice(1)}`;
  }

  return cleaned;
}

/**
 * Valida de forma no bloqueante un CIF, NIF o NIE español y devuelve un mensaje
 * profesional si detecta que está incompleto o que el dígito de control no coincide.
 */
export function validateSpanishTaxId(
  raw: string,
  options: { requireForInvoice?: boolean } = {}
): { isValid: boolean; warning: string | null } {
  const cleaned = (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (!cleaned) {
    if (options.requireForInvoice) {
      return {
        isValid: false,
        warning:
          'Para facturas oficiales se recomienda indicar el CIF o NIF del cliente.'
      };
    }
    return { isValid: true, warning: null };
  }

  if (cleaned.length !== 9) {
    return {
      isValid: false,
      warning: `CIF o NIF incompleto (${cleaned.length} de 9 caracteres; ejemplo válido: H-28119345).`
    };
  }

  const dniLetters = 'TRWAGMYFPDXBNJZSQVHLCKE';

  // 1. Comprobación de DNI (8 números + 1 letra)
  if (/^\d{8}[A-Z]$/.test(cleaned)) {
    const num = parseInt(cleaned.slice(0, 8), 10);
    const expectedLetter = dniLetters[num % 23];
    if (cleaned[8] !== expectedLetter) {
      return {
        isValid: false,
        warning:
          'La letra final del NIF no coincide con los números (por ejemplo: 12345678Z). Revise los datos.'
      };
    }
    return { isValid: true, warning: null };
  }

  // 2. Comprobación de NIE (X/Y/Z + 7 números + 1 letra)
  if (/^[XYZ]\d{7}[A-Z]$/.test(cleaned)) {
    const prefixMap: Record<string, string> = { X: '0', Y: '1', Z: '2' };
    const num = parseInt(prefixMap[cleaned[0]] + cleaned.slice(1, 8), 10);
    const expectedLetter = dniLetters[num % 23];
    if (cleaned[8] !== expectedLetter) {
      return {
        isValid: false,
        warning:
          'La letra final del NIE no coincide con los números (por ejemplo: X1234567L). Revise los datos.'
      };
    }
    return { isValid: true, warning: null };
  }

  // 3. Comprobación de CIF (Letra de entidad + 7 dígitos + control)
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(cleaned)) {
    const digits = cleaned.slice(1, 8);
    const control = cleaned[8];

    let sumEven = 0;
    let sumOdd = 0;

    for (let index = 0; index < 7; index++) {
      const digit = parseInt(digits[index], 10);
      if ((index + 1) % 2 === 0) {
        sumEven += digit;
      } else {
        const doubled = digit * 2;
        sumOdd += Math.floor(doubled / 10) + (doubled % 10);
      }
    }

    const total = sumEven + sumOdd;
    const unitDigit = total % 10;
    const expectedDigit = unitDigit === 0 ? 0 : 10 - unitDigit;
    const expectedLetter = 'JABCDEFGHI'[expectedDigit];

    if (control !== String(expectedDigit) && control !== expectedLetter) {
      return {
        isValid: false,
        warning:
          'Este CIF no parece válido: revise el número o el último carácter (por ejemplo: H-28451292).'
      };
    }

    return { isValid: true, warning: null };
  }

  return {
    isValid: false,
    warning:
      'El formato no corresponde a un CIF o NIF válido (por ejemplo: H-28119345 o 12345678Z).'
  };
}

/**
 * Formatea uno o varios teléfonos españoles en bloques legibles (ej. "628 801 351")
 * respetando si el usuario introduce dos números separados por guion o barra.
 */
export function normalizeSpanishPhone(raw: string): string {
  if (!raw) return '';
  const parts = raw.split(/\s*[-/]\s*/);

  const formattedParts = parts.map((part) => {
    const trimmed = part.trim();
    if (!trimmed) return '';
    const digitsOnly = trimmed.replace(/\s+/g, '').replace(/^\+34/, '');
    if (/^\d{9}$/.test(digitsOnly)) {
      return `${digitsOnly.slice(0, 3)} ${digitsOnly.slice(3, 6)} ${digitsOnly.slice(6, 9)}`;
    }
    return trimmed;
  });

  return formattedParts.filter(Boolean).join(' - ');
}

/**
 * Valida de forma no bloqueante uno o varios teléfonos españoles.
 */
export function validateSpanishPhone(raw: string): {
  isValid: boolean;
  warning: string | null;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { isValid: true, warning: null };

  const segments = trimmed.split(/\s*[-/]\s*/).filter(Boolean);

  for (const segment of segments) {
    // Extraer dígitos ignorando prefijo +34 y notas entre paréntesis
    const withoutNotes = segment.replace(/\([^)]*\)/g, '').trim();
    const digits = withoutNotes.replace(/^\+34\s*/, '').replace(/\D/g, '');

    if (digits.length === 0) continue;

    if (digits.length !== 9) {
      return {
        isValid: false,
        warning: `Longitud inusual (${digits.length} dígitos). Los teléfonos en España constan de 9 dígitos.`
      };
    }

    if (!/^[6789]/.test(digits)) {
      return {
        isValid: false,
        warning:
          'El número indicado no comienza por 6, 7, 8 o 9. Verifique que el teléfono sea correcto.'
      };
    }
  }

  return { isValid: true, warning: null };
}

