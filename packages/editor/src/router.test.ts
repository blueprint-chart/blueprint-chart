import { nextTick } from 'vue'
import router from './router'

const session = vi.hoisted(() => ({
  sessionId: { value: 'x' },
  loadChart: vi.fn(() => true),
  loadUnparsed: vi.fn(() => false),
  startAutoSave: vi.fn(),
}))

const cloud = vi.hoisted(() => ({
  accountsEnabled: vi.fn(() => false),
  loadCloud: vi.fn(),
  markCloudBacked: vi.fn(),
}))

vi.mock('@/config/runtimeConfig', async importOriginal => ({ ...await importOriginal<object>(), accountsEnabled: cloud.accountsEnabled }))
vi.mock('@/stores/account', () => ({ useAccount: () => ({ init: vi.fn(), user: { value: { id: 'me' } } }) }))
vi.mock('@/stores/cloudCharts', () => ({ useCloudCharts: () => cloud }))
vi.mock('@/stores/chartSession', () => ({ useChartSession: () => session, storageKey: vi.fn(), metaKey: vi.fn() }))
vi.mock('@/components/Dashboard/DashboardPage.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/Wizard/WizardShell.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/Render/RenderPage.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/Palettes/PalettesPage.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/Landing/LandingPage.vue', () => ({ default: { template: '<div />' } }))

describe('router titles', () => {
  it('sets the document title from route meta', async () => {
    await router.push('/charts')
    expect(document.title).toBe('My charts · Blueprint Chart')
  })

  it('titles the palettes page', async () => {
    await router.push('/palettes')
    expect(document.title).toBe('Palettes · Blueprint Chart')
  })

  it('falls back to the app name without meta title', async () => {
    await router.push('/')
    expect(document.title).toBe('Blueprint Chart')
  })

  it('leaves the title alone when the navigation fails', async () => {
    await router.push('/charts')
    document.title = 'Stale'
    await router.push('/charts')
    expect(document.title).toBe('Stale')
  })

  it.each(['data', 'visualize', 'export'])('loads the other chart when only the id changes on the %s step', async (step) => {
    await router.push(`/edit/x/${step}`)
    session.loadChart.mockClear()
    await router.push(`/edit/y/${step}`)
    expect(session.loadChart).toHaveBeenCalledExactlyOnceWith('y')
    expect(session.startAutoSave).toHaveBeenCalled()
  })

  describe('code that does not parse', () => {
    beforeEach(async () => {
      await router.push('/charts')
      session.loadChart.mockReturnValue(false)
      session.startAutoSave.mockClear()
      cloud.loadCloud.mockClear()
    })

    afterEach(() => {
      session.loadChart.mockReturnValue(true)
      session.loadUnparsed.mockReset().mockReturnValue(false)
      cloud.accountsEnabled.mockReturnValue(false)
    })

    it.each([false, true])('opens from this device, with accounts set to %s', async (hasAccounts) => {
      cloud.accountsEnabled.mockReturnValue(hasAccounts)
      session.loadUnparsed.mockReturnValue(true)
      await router.push('/edit/broken/visualize')
      expect(router.currentRoute.value.path).toBe('/edit/broken/visualize')
      expect(session.startAutoSave).toHaveBeenCalled()
      expect(cloud.loadCloud).not.toHaveBeenCalled()
    })

    it('opens from the cloud when it is not on this device', async () => {
      cloud.accountsEnabled.mockReturnValue(true)
      cloud.loadCloud.mockResolvedValue({ owner: 'me', dsl: 'chart map { region { } }' })
      session.loadUnparsed.mockReturnValueOnce(false).mockReturnValue(true)
      await router.push('/edit/broken/visualize')
      expect(router.currentRoute.value.path).toBe('/edit/broken/visualize')
      expect(cloud.loadCloud).toHaveBeenCalledWith('broken')
      expect(session.startAutoSave).toHaveBeenCalled()
    })
  })

  describe('scrollBehavior', () => {
    const scroll = (to: object) => router.options.scrollBehavior!(to as never, {} as never, null)

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it('smooth-scrolls to hashes by default', async () => {
      vi.stubGlobal('matchMedia', () => ({ matches: false }))
      expect(await scroll({ hash: '#features' })).toMatchObject({ behavior: 'smooth' })
    })

    it('does not animate hash scrolling under reduced motion', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }))
      expect(await scroll({ hash: '#features' })).toMatchObject({ behavior: 'auto' })
    })
  })

  describe('focus management', () => {
    afterEach(() => {
      document.body.innerHTML = ''
    })

    it('focuses the view h1 after navigating', async () => {
      await router.push('/')
      document.body.innerHTML = '<main id="main"><h1>Title</h1></main>'
      await router.push('/charts')
      await nextTick()
      const h1 = document.querySelector('h1')
      expect(h1?.getAttribute('tabindex')).toBe('-1')
      expect(document.activeElement).toBe(h1)
    })

    it('keeps focus when navigating between steps of the same view', async () => {
      await router.push('/edit/x/data')
      document.body.innerHTML = '<main id="main"><h1>Title</h1></main><button id="tab">Visualize</button>'
      const tab = document.getElementById('tab')!
      tab.focus()
      await router.push('/edit/x/visualize')
      await nextTick()
      expect(document.activeElement).toBe(tab)
    })

    it('falls back to main when the view has no h1', async () => {
      await router.push('/')
      document.body.innerHTML = '<main id="main" tabindex="-1"></main>'
      await router.push('/charts')
      await nextTick()
      expect(document.activeElement).toBe(document.getElementById('main'))
    })
  })
})
