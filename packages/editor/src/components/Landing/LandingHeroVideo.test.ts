import { flushPromises, mount } from '@vue/test-utils'
import LandingHeroVideo from './LandingHeroVideo.vue'

function mountVideo() {
  const w = mount(LandingHeroVideo, { attachTo: document.body })
  const video = w.find('.landing-hero-video__video').element as HTMLVideoElement
  const play = vi.spyOn(video, 'play').mockResolvedValue()
  const pause = vi.spyOn(video, 'pause').mockImplementation(() => {})
  return { w, play, pause }
}

describe('LandingHeroVideo', () => {
  it('shows the launch video with its poster, without autoplay or native controls', () => {
    const { w } = mountVideo()
    const video = w.find('.landing-hero-video__video')
    expect(video.attributes('src')).toBe('/brag.mp4')
    expect(video.attributes('poster')).toBe('/brag-poster.jpg')
    expect(video.attributes('preload')).toBe('none')
    expect(video.attributes()).toHaveProperty('playsinline')
    expect(video.attributes()).not.toHaveProperty('autoplay')
    expect(video.attributes()).not.toHaveProperty('controls')
  })

  it('starts the video from the big play button', async () => {
    const { w, play } = mountVideo()
    await w.find('.landing-hero-video__play').trigger('click')
    expect(play).toHaveBeenCalledOnce()
  })

  it('hides the big play button once the video plays, still without native controls', async () => {
    const { w } = mountVideo()
    await w.find('.landing-hero-video__video').trigger('play')
    expect(w.find('.landing-hero-video__play').exists()).toBe(false)
    expect(w.find('.landing-hero-video__video').attributes()).not.toHaveProperty('controls')
  })

  it('toggles play and pause from the window bar', async () => {
    const { w, play, pause } = mountVideo()
    const toggle = w.find('.landing-hero-video__bar__toggle')
    expect(toggle.attributes('aria-label')).toBe('Play video')
    await toggle.trigger('click')
    expect(play).toHaveBeenCalledOnce()
    await w.find('.landing-hero-video__video').trigger('play')
    expect(toggle.attributes('aria-label')).toBe('Pause video')
    await toggle.trigger('click')
    expect(pause).toHaveBeenCalledOnce()
    await w.find('.landing-hero-video__video').trigger('pause')
    expect(toggle.attributes('aria-label')).toBe('Play video')
  })

  it('uses the shared ButtonIcon for the window bar toggle', () => {
    const { w } = mountVideo()
    const toggle = w.findComponent({ name: 'ButtonIcon' })
    expect(toggle.exists()).toBe(true)
    expect(toggle.classes()).toContain('landing-hero-video__bar__toggle')
  })

  it('goes back to the paused state when the browser refuses to play', async () => {
    const { w, play } = mountVideo()
    let refuse: (error: Error) => void = () => {}
    play.mockReturnValue(new Promise((_resolve, reject) => {
      refuse = reject
    }))
    await w.find('.landing-hero-video__play').trigger('click')
    await w.find('.landing-hero-video__video').trigger('play')
    refuse(new DOMException('blocked', 'NotAllowedError'))
    await flushPromises()
    expect(w.find('.landing-hero-video__play').exists()).toBe(true)
    expect(w.find('.landing-hero-video__bar__toggle').attributes('aria-label')).toBe('Play video')
  })

  it('goes back to the paused state when the video fails to load', async () => {
    const { w } = mountVideo()
    await w.find('.landing-hero-video__video').trigger('play')
    await w.find('.landing-hero-video__video').trigger('error')
    expect(w.find('.landing-hero-video__play').exists()).toBe(true)
    expect(w.find('.landing-hero-video__bar__toggle').attributes('aria-label')).toBe('Play video')
  })
})
