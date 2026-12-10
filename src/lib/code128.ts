/**
 * Codificador Code 128 (juegos B y C) para etiquetas de código de barras.
 * Devuelve los anchos de barras/espacios (módulos) y el SVG listo para imprimir.
 */
export const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]
const START_B = 104
const START_C = 105
const CODE_B = 100
const CODE_C = 99
const STOP = 106

/** Valores de símbolo (incluye inicio, cambio de juego, verificación y fin). */
export function code128Values(text: string): number[] {
  if (!text) throw new Error('El código está vacío')
  for (const ch of text) {
    const c = ch.charCodeAt(0)
    if (c < 32 || c > 126) throw new Error(`Carácter no válido para Code 128: "${ch}"`)
  }
  const values: number[] = []
  let set: 'B' | 'C' | null = null
  let i = 0
  const digitRun = (from: number) => { let n = 0; while (from + n < text.length && /\d/.test(text[from + n])) n++; return n }
  while (i < text.length) {
    const run = digitRun(i)
    // Juego C cuando conviene: corrida de 4+ dígitos (o 2+ si todo el texto son dígitos)
    const useC = run >= 4 || (run >= 2 && run === text.length - i && set === 'C')
    if (useC) {
      const pairs = Math.floor(run / 2) * 2
      if (set !== 'C') { values.push(set === null ? START_C : CODE_C); set = 'C' }
      for (let k = 0; k < pairs; k += 2) values.push(Number(text.substr(i + k, 2)))
      i += pairs
    } else {
      if (set !== 'B') { values.push(set === null ? START_B : CODE_B); set = 'B' }
      values.push(text.charCodeAt(i) - 32)
      i++
    }
  }
  const check = values.reduce((sum, v, k) => sum + v * (k === 0 ? 1 : k), 0) % 103
  return [...values, check, STOP]
}

/** Anchos alternados barra/espacio en módulos, con zona silenciosa de 10. */
export function code128Widths(text: string): number[] {
  return code128Values(text).flatMap((v) => PATTERNS[v].split('').map(Number))
}

/** SVG del código (sin texto). `height` en unidades del viewBox; escala libre. */
export function code128Svg(text: string, height = 40): string {
  const widths = code128Widths(text)
  const quiet = 10
  let x = quiet
  const rects: string[] = []
  widths.forEach((w, k) => {
    if (k % 2 === 0) rects.push(`<rect x="${x}" y="0" width="${w}" height="${height}"/>`)
    x += w
  })
  const total = x + quiet
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${height}" preserveAspectRatio="none" shape-rendering="crispEdges">${rects.join('')}</svg>`
}
