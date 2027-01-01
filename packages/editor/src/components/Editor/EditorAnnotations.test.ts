import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import { AnnotationKind, type AnnotationConfig } from '@blueprint-chart/lib'
import EditorAnnotations from './EditorAnnotations.vue'

vi.mock('./EditorAnnotationHeader.vue', () => ({
  default: {
    name: 'EditorAnnotationHeader',
    template: '<div class="stub-annotation-header" @click="$emit(\'toggleCollapse\')"><slot /></div>',
    props: ['kindLabel', 'summary', 'collapsed', 'actions', 'hidden', 'canToggleVisibility'],
    emits: ['duplicate', 'remove', 'toggleCollapse', 'toggleVisibility'],
  },
}))

vi.mock('./EditorAnnotationPoint.vue', () => ({
  default: {
    name: 'EditorAnnotationPoint',
    template: '<div class="stub-point" />',
    props: ['annotation', 'labels', 'chartWidth', 'isMap'],
    emits: ['update:annotation'],
  },
}))

vi.mock('@blueprint-chart/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@blueprint-chart/ui')>()
  return {
    ...actual,
    NavigationSegmentedControl: {
      name: 'NavigationSegmentedControl',
      template: '<nav class="stub-segmented-control"><button v-for="item in items" :key="item.key" :data-key="item.key" @click="$emit(\'select\', item.key)">{{ item.text }}</button></nav>',
      props: ['items', 'ariaLabel', 'size'],
      emits: ['select'],
    },
  }
})

function mountWith(annotations: AnnotationConfig[], showRepeat: boolean) {
  return mount(EditorAnnotations, {
    props: {
      'labels': ['a', 'b'],
      'showRepeat': showRepeat,
      'modelValue': annotations,
      'onUpdate:modelValue': () => {},
    },
  })
}

describe('EditorAnnotations', () => {
  it.each([
    ['map', true],
    ['line', false],
  ])('tells the point form whether the chart is a map (%s)', async (chartType, isMap) => {
    const w = mountWith([{ kind: AnnotationKind.Point, target: 'a', text: 't' }], false)
    await w.setProps({ chartType })
    await w.find('.stub-annotation-header').trigger('click')
    expect(w.findComponent({ name: 'EditorAnnotationPoint' }).props('isMap')).toBe(isMap)
  })

  describe('Ranges', () => {
    const range: AnnotationConfig = { kind: AnnotationKind.Range, start: 'a', end: 'b' }

    function rangesSection(w: ReturnType<typeof mountWith>) {
      const sections = w.findAllComponents({ name: 'SettingsSection' })
      return sections.find(section => section.props('title') === 'Ranges')
    }

    it('are not offered on a map', async () => {
      const w = mountWith([], false)
      await w.setProps({ chartType: 'map' })
      expect(rangesSection(w)).toBeUndefined()
    })

    it('that a map already holds can be removed, and say that they are not drawn', async () => {
      const w = mountWith([range], false)
      await w.setProps({ chartType: 'map' })
      const section = rangesSection(w)!
      expect(section.text()).toContain('Maps do not draw ranges.')
      expect(section.findComponent({ name: 'ButtonAdd' }).exists()).toBe(false)
      const header = section.findComponent({ name: 'EditorAnnotationHeader' })
      expect(header.props('actions')).toEqual(['remove'])
      header.vm.$emit('remove')
      expect(w.emitted('update:modelValue')).toEqual([[[]]])
    })

    it('are offered on a line chart', async () => {
      const w = mountWith([range], false)
      await w.setProps({ chartType: 'line' })
      const section = rangesSection(w)!
      expect(section.findComponent({ name: 'ButtonAdd' }).exists()).toBe(true)
      expect(section.findComponent({ name: 'EditorAnnotationHeader' }).props('actions')).toBeUndefined()
      expect(section.text()).not.toContain('Maps do not draw ranges.')
    })
  })

  describe('Repeat control visibility', () => {
    it('hides the Repeat control when showRepeat is false', () => {
      const w = mountWith([{ kind: AnnotationKind.Point, target: 'a', text: 't' }], false)
      expect(w.text()).not.toContain('Always')
    })

    it('shows Never/Always/For N when showRepeat is true and annotation is open', async () => {
      const w = mountWith([{ kind: AnnotationKind.Point, target: 'a', text: 't' }], true)
      // The forms start collapsed; open the first annotation by clicking its header
      const header = w.find('.stub-annotation-header')
      await header.trigger('click')
      expect(w.text()).toContain('Never')
      expect(w.text()).toContain('Always')
    })
  })
})
