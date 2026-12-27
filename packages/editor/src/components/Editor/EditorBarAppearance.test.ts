import { mount } from '@vue/test-utils'
import { FormControlColorInput, ListSelectPanel } from '@blueprint-chart/ui'
import type { ChartColorize } from '@/stores/chartConfig'
import EditorBarAppearance from './EditorBarAppearance.vue'

async function recolor(colorizes: ChartColorize[], label: string, color: string) {
  const wrapper = mount(EditorBarAppearance, {
    props: { labels: ['MLI', 'NER'], colorizes, baseColor: '#111111' },
  })
  await wrapper.findComponent(ListSelectPanel).vm.$emit('update:selected', [label])
  const pickers = wrapper.findAllComponents(FormControlColorInput)
  await pickers[1].vm.$emit('update:modelValue', color)
  return wrapper.emitted('update:colorizes')?.[0][0]
}

describe('EditorBarAppearance', () => {
  it('keeps the keyword and the label of a recolored highlight', async () => {
    const highlight = { target: 'NER', color: '#e15759', label: 'Niger', fromHighlight: true }
    const colorizes = await recolor([highlight], 'NER', '#00ff00')
    expect(colorizes).toEqual([{ ...highlight, color: '#00ff00' }])
  })

  it('adds a colorize for a label without a color', async () => {
    const existing = { target: 'NER', color: '#e15759' }
    const colorizes = await recolor([existing], 'MLI', '#00ff00')
    expect(colorizes).toEqual([existing, { target: 'MLI', color: '#00ff00', label: '' }])
  })
})
