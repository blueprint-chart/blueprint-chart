import { mount } from '@vue/test-utils'
import { AnnotationKind, type PointAnnotationConfig } from '@blueprint-chart/lib'
import { FormControlCheckbox, FormControlDirectionPicker } from '@blueprint-chart/ui'
import EditorAnnotationPoint from './EditorAnnotationPoint.vue'

vi.mock('@/components/Map/MapAnnotationTarget.vue', () => ({
  default: {
    name: 'MapAnnotationTarget',
    template: '<div />',
    props: ['modelValue', 'labels'],
    emits: ['update:modelValue'],
  },
}))

function mountWith(props: Partial<PointAnnotationConfig>) {
  const annotation: PointAnnotationConfig = { kind: AnnotationKind.Point, target: 'France', text: 'Note', ...props }
  return mount(EditorAnnotationPoint, { props: { annotation, labels: ['France', 'Germany'] } })
}

type Card = ReturnType<typeof mountWith>

function targetSelect(card: Card) {
  const select = card.find<HTMLSelectElement>('select')
  const options = [...select.element.options]
  return { value: select.element.value, options: options.map(({ text }) => text) }
}

function showLineControl(card: Card) {
  const controls = card.findAllComponents(FormControlCheckbox)
  return controls.find(control => control.props('label') === 'Show line')!
}

describe('EditorAnnotationPoint', () => {
  it.each(['2.35,48.85', 'BRA'])('shows a target that is not a data label (%s)', (target) => {
    const card = mountWith({ target })
    expect(targetSelect(card)).toEqual({ value: target, options: ['France', 'Germany', target] })
  })

  it.each(['France', 'Germany'])('shows the label picked instead of coordinates (%s)', async (label) => {
    const card = mountWith({ target: '2.35,48.85' })
    // The select is patched differently when its model changes within the event, as it does in the editor.
    await card.setProps({ 'onUpdate:annotation': (annotation: PointAnnotationConfig) => card.setProps({ annotation }) })
    await card.find('select').setValue(label)
    await nextTick()
    expect(targetSelect(card)).toEqual({ value: label, options: ['France', 'Germany'] })
  })

  it.each<[boolean, Partial<PointAnnotationConfig>]>([
    [false, { showLine: true }],
    [true, { showLine: true, showArrow: true }],
    [false, { showLine: true, showArrow: false }],
  ])('"Show arrow" is %s, as drawn, with %j', (isDrawn, props) => {
    const card = mountWith(props)
    const switches = card.findAll('.form-switch')
    const arrow = switches.find(item => item.text() === 'Show arrow')!
    const { checked } = arrow.find<HTMLInputElement>('input').element
    expect(checked).toBe(isDrawn)
  })

  it('takes the target of a map from its regions and places', async () => {
    const card = mountWith({})
    await card.setProps({ isMap: true })
    const target = card.findComponent({ name: 'MapAnnotationTarget' })
    expect(target.props()).toEqual({ modelValue: 'France', labels: ['France', 'Germany'] })
    target.vm.$emit('update:modelValue', 'Niger')
    const [[annotation]] = card.emitted<[PointAnnotationConfig]>('update:annotation')!
    expect(annotation.target).toBe('Niger')
  })

  it.each(['France', ''])('only lists the data labels otherwise (%j)', (target) => {
    const card = mountWith({ target })
    expect(targetSelect(card).options).toEqual(['France', 'Germany'])
  })

  it.each<[boolean, Partial<PointAnnotationConfig>]>([
    [false, {}],
    [true, { showArrow: true }],
    [true, { showLine: true }],
    [false, { showLine: false, showArrow: true }],
  ])('"Show line" is %s, as drawn, with %j', (isDrawn, props) => {
    const card = mountWith(props)
    expect(showLineControl(card).props('modelValue')).toBe(isDrawn)
    expect(card.findComponent(FormControlDirectionPicker).exists()).toBe(isDrawn)
  })

  it.each<[boolean, Partial<PointAnnotationConfig>]>([
    [true, {}],
    [false, { showLine: false }],
    [false, { text: '' }],
    [true, { text: '', showLine: true }],
    [false, { textOffsetX: 0, textOffsetY: 0 }],
    [true, { textOffsetX: 0, textOffsetY: 0, showLine: true }],
    [true, { textOffsetX: 0 }],
  ])('"Show line" is %s on a map, as drawn, with %j', async (isDrawn, props) => {
    const card = mountWith(props)
    await card.setProps({ isMap: true })
    expect(showLineControl(card).props('modelValue')).toBe(isDrawn)
  })
})
