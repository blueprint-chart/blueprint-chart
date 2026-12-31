import { describe, it, expect } from 'vitest'
import * as d3 from 'd3'
import chroma from 'chroma-js'
import { resolvePalette, listPalettes, DEFAULT_COLORS } from './palettes'
import { checkCvdColors, simulateCvdColor } from './colorblind'
import { wcagContrastRatio } from './contrast'

/**
 * Machado et al. 2009 severity-1.0 CVD simulation matrices (linear sRGB).
 * Used to verify the Blueprint palette is distinguishable under all three
 * major types of colour-vision deficiency.
 */
const CVD_MATRICES: Record<string, number[][]> = {
  protanopia: [
    [0.15259, 1.05266, -0.20525],
    [0.11474, 0.78616, 0.09910],
    [-0.00387, -0.04816, 1.05204],
  ],
  deuteranopia: [
    [0.36740, 0.86045, -0.22785],
    [0.04643, 0.73994, 0.21364],
    [-0.01187, 0.03230, 0.97957],
  ],
  tritanopia: [
    [1.25527, -0.07670, -0.17857],
    [-0.07846, 0.93064, 0.14782],
    [0.00429, 0.69144, 0.30427],
  ],
}

function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

function linearToSrgb(v: number): number {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
}

function simulateCVD(hex: string, matrix: number[][]): string {
  const [r, g, b] = chroma(hex).rgb().map(v => srgbToLinear(v / 255))
  const lr = Math.max(0, Math.min(1, matrix[0][0] * r + matrix[0][1] * g + matrix[0][2] * b))
  const lg = Math.max(0, Math.min(1, matrix[1][0] * r + matrix[1][1] * g + matrix[1][2] * b))
  const lb = Math.max(0, Math.min(1, matrix[2][0] * r + matrix[2][1] * g + matrix[2][2] * b))
  return chroma(
    Math.round(linearToSrgb(lr) * 255),
    Math.round(linearToSrgb(lg) * 255),
    Math.round(linearToSrgb(lb) * 255),
  ).hex()
}

function minPairwiseDeltaE(colors: string[]): number {
  let min = Infinity
  for (let i = 0; i < colors.length; i++) {
    for (let j = i + 1; j < colors.length; j++) {
      min = Math.min(min, chroma.deltaE(colors[i], colors[j]))
    }
  }
  return min
}

/** Minimum deltaE between any two palette colors under CVD simulation. */
const MIN_CVD_DELTA_E = 10

describe('palettes', () => {
  it('exposes the default chart palette', () => {
    expect(DEFAULT_COLORS).toEqual(['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7'])
  })

  it('resolves Blueprint palette by name', () => {
    const colors = resolvePalette('Blueprint')
    expect(colors).toBeDefined()
    expect(colors!.length).toBeGreaterThanOrEqual(6)
  })

  it('returns Blueprint as the first listed palette', () => {
    const palettes = listPalettes()
    expect(palettes[0].name).toBe('Blueprint')
  })

  describe('Blueprint palette – colour-vision deficiency safety', () => {
    const colors = resolvePalette('Blueprint')!

    it('has sufficient pairwise contrast for normal vision', () => {
      expect(minPairwiseDeltaE(colors)).toBeGreaterThanOrEqual(MIN_CVD_DELTA_E)
    })

    for (const [cvdType, matrix] of Object.entries(CVD_MATRICES)) {
      it(`remains distinguishable under ${cvdType} (dE >= ${MIN_CVD_DELTA_E})`, () => {
        const simulated = colors.map(c => simulateCVD(c, matrix))
        const minDE = minPairwiseDeltaE(simulated)
        expect(minDE).toBeGreaterThanOrEqual(MIN_CVD_DELTA_E)
      })
    }

    it.each(['protanopia', 'deuteranopia', 'tritanopia'] as const)('keeps every pair apart in OKLab under %s', (type) => {
      const simulated = colors.map(color => simulateCvdColor(color, type))
      const pairs = d3.cross(simulated, simulated).filter(([a, b]) => a < b)
      const distances = pairs.map(([a, b]) => 100 * chroma.distance(a, b, 'oklab'))
      expect(pairs).toHaveLength(15)
      expect(Math.min(...distances)).toBeGreaterThanOrEqual(9)
    })
  })

  describe('BlueprintBold palette', () => {
    it('resolves BlueprintBold by name with chartreuse second', () => {
      const colors = resolvePalette('BlueprintBold')
      expect(colors).toEqual(['#2563A0', '#DDF247', '#D1362E', '#0F9075', '#D4A63A', '#163A65'])
    })

    it('is listed in the catalogue with a human label', () => {
      const entry = listPalettes().find(p => p.name === 'BlueprintBold')
      expect(entry).toBeDefined()
      expect(entry!.label).toBe('Blueprint Bold')
    })

    it('keeps Blueprint as the first listed palette', () => {
      expect(listPalettes()[0].name).toBe('Blueprint')
    })

    describe('colour-vision deficiency safety', () => {
      const colors = resolvePalette('BlueprintBold')!

      it('has sufficient pairwise contrast for normal vision', () => {
        expect(minPairwiseDeltaE(colors)).toBeGreaterThanOrEqual(MIN_CVD_DELTA_E)
      })

      for (const [cvdType, matrix] of Object.entries(CVD_MATRICES)) {
        it(`is distinguishable under ${cvdType}`, () => {
          const simulated = colors.map(c => simulateCVD(c, matrix))
          expect(minPairwiseDeltaE(simulated)).toBeGreaterThanOrEqual(MIN_CVD_DELTA_E)
        })
      }
    })
  })
})

describe('every shipped palette passes the library colourblind check (#63)', () => {
  /**
   * Palettes with a pair that some readers cannot tell apart, which the editor
   * reports. Their closest pair is pinned as a floor so they cannot silently
   * get worse.
   */
  const REPORTED_PALETTES: Record<string, number> = {
    JosefAlbers: 4.2,
    Cancri: 5.1,
    X10: 6.9,
    ElectronicNight: 6.8,
    LutjanusSebae: 7.7,
    AgSunset: 5.2,
    Klimt: 6.0,
    Lover: 3.7,
    ClaesOldenburg: 7.1,
    X115: 5.4,
    Sunset: 5.8,
    Sunset3: 6.7,
    Pal9: 7.3,
    FrancescoXanto: 5.9,
  }

  function worstPairDistance(colors: string[]): number {
    return checkCvdColors(colors)
      .flatMap(issue => issue.pairs.map(pair => pair.distance))
      .reduce((min, distance) => Math.min(min, distance), Infinity)
  }

  it('checkCvdColors is clean for every other palette', () => {
    const offenders: string[] = []
    for (const palette of listPalettes()) {
      if (palette.name in REPORTED_PALETTES) {
        continue
      }
      const issues = checkCvdColors([...palette.colors])
      if (issues.length > 0) {
        const detail = issues.map(i => `${i.type} ${i.pairs.map(p => `${p.a}/${p.b}=${p.distance.toFixed(1)}`).join(' ')}`).join('; ')
        offenders.push(`${palette.name}: ${detail}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('keeps the reported palettes no worse than they are today', () => {
    for (const [name, floor] of Object.entries(REPORTED_PALETTES)) {
      expect(worstPairDistance([...resolvePalette(name)!])).toBeGreaterThanOrEqual(floor)
    }
  })
})

describe('no shipped palette entry disappears into the frame (#62)', () => {
  /**
   * The frame backgrounds a chart actually renders on: the light frame
   * (chart-css.ts, `--bc-frame-bg: #fff`, and tokens.scss `--bc-tile-bg`), the
   * editor's dark tile (tokens.scss `--bc-tile-bg: #0e0e0e`) and the embed's
   * dark body (chart-css.ts `background: #1c1c1c`). `allowDarkMode` defaults to
   * true (registry.ts), so every entry has to survive all three.
   */
  const FRAME_BACKGROUNDS = ['#ffffff', '#0e0e0e', '#1c1c1c']

  /**
   * WCAG 2.1 SC 1.4.11 asks 3:1 for a non-text graphical object, which against
   * a white frame caps relative luminance at 0.175 and would flatten every pale
   * entry in the shipped set to a mid-tone. 1.3:1 is the ratio the audit used to
   * detect the invisible entries, so it is the floor adopted here.
   */
  const MIN_FRAME_RATIO = 1.3

  /**
   * Entries left below the floor. A neon yellow has to leave yellow to lose
   * enough luminance, and darkening it collides with Fiesta's orange under CVD;
   * the top step of a pure greyscale ramp has to travel past the step below it;
   * and BlueprintBold's chartreuse is the product's own brand colour at 1.25:1,
   * which is a decision for a human, not a curation pass.
   */
  const CANNOT_REACH_THE_FLOOR = new Set(['#ffff14', '#f8f8f8', '#DDF247'])

  it(`every entry clears ${MIN_FRAME_RATIO}:1 against all three frame backgrounds`, () => {
    const offenders: string[] = []
    for (const palette of listPalettes()) {
      for (const color of palette.colors) {
        if (CANNOT_REACH_THE_FLOOR.has(color)) {
          continue
        }
        const worst = Math.min(...FRAME_BACKGROUNDS.map(bg => wcagContrastRatio(color, bg)))
        if (worst < MIN_FRAME_RATIO) {
          offenders.push(`${palette.name} ${color}: ${worst.toFixed(2)}:1`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
