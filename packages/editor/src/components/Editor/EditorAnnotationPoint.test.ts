import { mount } from '@vue/test-utils'
import { AnnotationKind, type PointAnnotationConfig } from '@blueprint-chart/lib'
import { FormControlCheckbox, FormControlDirectionPicker } from '@blueprint-chart/ui'
import EditorAnnotationPoint from './EditorAnnotationPoint.vue'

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
    expect(targetSelect(card)).toEqual({ value: target, options: [target, 'France', 'Germany'] })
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
})
