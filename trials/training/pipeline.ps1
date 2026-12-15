# Regenerate only missing landing pages. Training and simulations here run sequentially.
$ErrorActionPreference = 'Stop'
function Invoke-Experiment([string[]]$Arguments, [string]$Log) {
    node --v8-pool-size=1 @Arguments | Out-File -Encoding utf8 -Append -FilePath "arena/long/$Log.log"
    if ($LASTEXITCODE -ne 0) { throw "Failed $Arguments" }
}
Invoke-Experiment @('arena/long/collect.js','v3','landing','12000','759991','3') 'landing2'
Invoke-Experiment @('arena/long/fit-risk.js','landing','risk','50','120','6','.08','.15','712') 'fit'
Invoke-Experiment @('arena/long/assemble.js','base5','es3','risk','60','v5') 'build'
Invoke-Experiment @('arena/long/assemble.js','base5','es1','risk','60','v5b') 'build'
Invoke-Experiment @('arena/long/assemble.js','base5','es3','risk','120','v5c') 'build'
Invoke-Experiment @('arena/long/compare.js','v4c,v5,v5c','v3,v2,v4b','2400','730010','standard','tour-all','comp5','3') 'validation'
Invoke-Experiment @('arena/long/league.js','v5','veteran','480','29900','standard','practice','dev5practice','3') 'validation'

