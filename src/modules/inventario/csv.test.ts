import { describe, expect, it } from 'vitest'
import { parseCsv } from './api'

describe('parseCsv', () => {
  it('lee comas, comillas y saltos de línea dentro de celdas', () => {
    expect(parseCsv('﻿code,name\r\nA-1,"Martillo, 16 oz"\nB-2,"Tubo ""PVC""\nlargo"\n')).toEqual([
      ['code', 'name'], ['A-1', 'Martillo, 16 oz'], ['B-2', 'Tubo "PVC"\nlargo'],
    ])
  })
  it('detecta punto y coma (Excel en español) e ignora filas vacías', () => {
    expect(parseCsv('codigo;nombre;precio\nX;Clavo;12,50\n\n;;\n')).toEqual([['codigo', 'nombre', 'precio'], ['X', 'Clavo', '12,50']])
  })
})
