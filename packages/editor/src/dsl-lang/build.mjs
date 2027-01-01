import { buildParserFile } from '@lezer/generator'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const grammar = readFileSync(join(dir, 'bpc.grammar'), 'utf-8')
const { parser, terms } = buildParserFile(grammar)

writeFileSync(join(dir, 'bpc-parser.js'), parser)
writeFileSync(join(dir, 'bpc-parser.terms.js'), terms)
console.log('Built bpc-parser.js and bpc-parser.terms.js')
