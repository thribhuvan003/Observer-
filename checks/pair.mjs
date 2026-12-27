// Reads two Playwright reports of the same cases and says which cases are proven.
import { readFileSync } from 'node:fs'

function outcomes(path) {
  const { suites } = JSON.parse(readFileSync(path, 'utf8'))
  return new Map(suites.flatMap((suite) => suite.specs).map((spec) => {
    const { status, errors } = spec.tests[0].results[0]
    if (status === 'passed') return [spec.title, 'passed']
    const onlyTarget = errors.length === 1 && errors[0].message.replace(/\u001b\[\d+m/g, '').startsWith('Error: TARGET saved total')
    return [spec.title, onlyTarget ? 'wrong total' : 'unrelated failure']
  }))
}

const [broken, corrected] = [outcomes(process.argv[2]), outcomes(process.argv[3])]
const cases = [...broken].map(([name, before]) => {
  const after = corrected.get(name) ?? 'not run'
  return { name, broken: before, corrected: after, proven: before === 'wrong total' && after === 'passed' }
})
const proven = cases.filter((item) => item.proven).length
console.log(JSON.stringify({ proven, total: cases.length, cases }, null, 2))
process.exit(cases.length > 0 && proven === cases.length ? 0 : 1)
