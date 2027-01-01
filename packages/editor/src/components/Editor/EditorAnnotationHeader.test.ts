import { mount } from '@vue/test-utils'
import EditorAnnotationHeader from './EditorAnnotationHeader.vue'

function buttonTitles(actions?: ('duplicate' | 'remove')[]) {
  const props = { kindLabel: 'Range', summary: 'a - b', collapsed: true, actions }
  const header = mount(EditorAnnotationHeader, { props })
  return header.findAll('button').map(button => button.attributes('title'))
}

describe('EditorAnnotationHeader', () => {
  it('offers to duplicate and to remove by default', () => {
    expect(buttonTitles()).toEqual(['Duplicate', 'Remove'])
  })

  it('only offers the given actions', () => {
    expect(buttonTitles(['remove'])).toEqual(['Remove'])
  })
})
