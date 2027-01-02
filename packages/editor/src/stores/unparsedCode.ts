/** The code of a chart that was opened with a syntax error, until that error is fixed. */
export const useUnparsedCodeStore = defineStore('unparsedCode', () => {
  const unparsedCode = shallowRef<string | null>(null)

  return { unparsedCode }
})

export function useUnparsedCode() {
  return storeToRefs(useUnparsedCodeStore())
}
