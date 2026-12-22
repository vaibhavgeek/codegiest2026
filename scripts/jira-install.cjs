const {spawnSync} = require('node:child_process')
const {stripVTControlCharacters} = require('node:util')
const forge = './node_modules/.bin/forge'
const environment = 'development'

function run(args, capture = false) {
  const result = spawnSync(forge, args, {
    stdio: capture ? ['inherit', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8'
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    if (result.stdout) process.stderr.write(result.stdout)
    process.exit(result.status ?? 1)
  }
  return stripVTControlCharacters(result.stdout || '')
}

function hostname(site) {
  if (!site) return ''
  return new URL(site.includes('://') ? site : 'https://' + site).hostname
}

function getDemoSite() {
  console.log('Checking for a Forge demo site. Provisioning a new site may take several minutes.')
  const output = run(['site','provision'], true)
  process.stdout.write(output)
  const sites = new Set(output.match(/https:\/\/[a-z0-9-]+\.atlassian\.net\b/gi))
  if (sites.size !== 1) {
    throw new Error('No unique demo site URL returned. Once provisioning finishes, run npm run jira:install -- your-site.atlassian.net')
  }
  return hostname([...sites][0])
}

function getStatus(site) {
  const rows = JSON.parse(run(['install','list','--environment',environment,'--json'], true))
  if (!Array.isArray(rows)) throw new Error('Unexpected Forge installation list. No installation changes made.')
  const match = rows.find(row => row.environment === environment &&
    hostname(row.site) === site && /^jira(?:$| \(required\))/i.test(row.product))
  if (!match) return 'missing'
  if (match.status === 'Up-to-date') return 'current'
  if (['Outdated app','Outdated permissions'].includes(match.status)) return 'outdated'
  throw new Error('Unknown Forge installation status. Check forge install list before changing this site.')
}

function main() {
  const site = hostname(process.argv[2]) || getDemoSite()
  const status = getStatus(site)
  if (status === 'current') {
    console.log('AMAgent is already up to date in Jira. Skipping installation.')
  } else {
    const args = ['install','--site',site,'--product','jira','--environment',environment]
    if (status === 'outdated') args.push('--upgrade')
    run(args)
  }
  console.log('To test, open a work item at https://' + site + '/jira and select Apps → AMAgent.')
}

try { main() } catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
