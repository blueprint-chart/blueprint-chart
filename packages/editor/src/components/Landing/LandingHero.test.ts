import { mount } from '@vue/test-utils'
import LandingHero from './LandingHero.vue'

const RouterLinkStub = { template: '<a><slot /></a>', props: ['to'] }

let savedCharts: { id: string }[] = []
vi.mock('@/stores/chartSession', () => ({
  useChartSession: () => ({ listSavedCharts: () => savedCharts }),
}))

beforeEach(() => {
  savedCharts = [{ id: 'chart-1' }]
})

function mountHero() {
  return mount(LandingHero, {
    global: {
      stubs: {
        'router-link': RouterLinkStub,
        'AppIcon': { template: '<span />', props: ['name', 'size', 'variant'] },
      },
    },
  })
}

describe('LandingHero', () => {
  it('renders the new headline', () => {
    const w = mountHero()
    expect(w.find('.landing-hero__inner__text__h1').text()).toContain('The open chart format')
    expect(w.find('.landing-hero__inner__text__h1').text()).toContain('AI writes')
  })

  it('renders only the version in the eyebrow', () => {
    const w = mountHero()
    expect(w.find('.landing-hero__inner__text__eyebrow').text()).toBe(`v${__APP_VERSION__}`)
  })

  it('links the version in the eyebrow to its release notes', () => {
    const w = mountHero()
    const link = w.find('.landing-hero__inner__text__eyebrow__version')
    expect(link.text()).toBe(`v${__APP_VERSION__}`)
    expect(link.attributes('href')).toBe(`https://github.com/blueprint-chart/blueprint-chart/releases/tag/v${__APP_VERSION__}`)
    expect(link.attributes('target')).toBe('_blank')
  })

  it('renders the eyebrow as a bc-eyebrow with an accent dot, not a BBadge', () => {
    const w = mountHero()
    const eyebrow = w.find('.landing-hero__inner__text__eyebrow')
    expect(eyebrow.classes()).toContain('bc-eyebrow')
    expect(w.find('.bc-eyebrow__dot').exists()).toBe(true)
    expect(w.findComponent({ name: 'BBadge' }).exists()).toBe(false)
  })

  it('renders CTA buttons', () => {
    const w = mountHero()
    expect(w.text()).toContain('My charts')
    expect(w.text()).toContain('New chart')
  })

  it('hides the My charts CTA when nothing is saved', () => {
    savedCharts = []
    const w = mountHero()
    expect(w.find('.landing-hero__ghost').exists()).toBe(false)
    expect(w.text()).toContain('New chart')
  })

  it('does NOT render a badges row', () => {
    const w = mountHero()
    expect(w.find('.landing-hero__inner__text__meta').exists()).toBe(false)
  })

  it('renders the launch video in place of the chart', () => {
    const w = mountHero()
    expect(w.find('.landing-hero__inner__chart .landing-hero-video').exists()).toBe(true)
    expect(w.findComponent({ name: 'LandingChartPreview' }).exists()).toBe(false)
  })

  it('puts the CTAs on the subtitle row, primary first', () => {
    const w = mountHero()
    const row = w.find('.landing-hero__inner__text__row')
    expect(row.find('.landing-hero__inner__text__row__sub').exists()).toBe(true)
    const ctas = row.findAll('.landing-hero__inner__text__row__actions > *')
    expect(ctas.map(cta => cta.text())).toEqual(['New chart', 'My charts'])
  })

  it('no longer docks the CTAs on the video', () => {
    const w = mountHero()
    expect(w.find('.landing-hero__inner__chart__actions').exists()).toBe(false)
  })
})

describe('LandingHero - grain', () => {
  it('renders a grain layer scoped inside the hero', () => {
    const w = mountHero()
    expect(w.find('.landing-hero__grain').exists()).toBe(true)
  })
})

describe('LandingHero - bold marketing island', () => {
  it('does not ring the hero CTA, the dock frames it instead', () => {
    const w = mountHero()
    expect(w.find('.bc-ring').exists()).toBe(false)
  })

  it('renders a chartreuse primary CTA', () => {
    const w = mountHero()
    expect(w.find('.btn-bc-primary').exists()).toBe(true)
  })

  it('renders no drafting-grid layer', () => {
    const w = mountHero()
    expect(w.find('.bc-pool').exists()).toBe(false)
  })

  it('stamps data-bs-theme=dark so it is an always-dark island regardless of app theme', () => {
    const w = mountHero()
    expect(w.find('.landing-hero').attributes('data-bs-theme')).toBe('dark')
  })
})
