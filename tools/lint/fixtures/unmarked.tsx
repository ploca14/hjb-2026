// Fixture for check-agent-confirm --self-test: every control here saves without a mark, so all 4 must be flagged.
export function Unmarked({ save, api, m }: any) {
  const confirm = () => save.mutateAsync({ id: 1 })
  const remove = () => api.DELETE('/api/roles/{id}')
  return (
    <form>
      <button type="submit">Uložit</button>
      <button onClick={confirm}>Potvrdit</button>
      <button onClick={() => remove()}>Smazat</button>
      <Select onValueChange={(v: string) => m.mutate(v)} />
    </form>
  )
}
