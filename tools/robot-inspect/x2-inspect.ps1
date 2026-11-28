param([string]$Target = 'agi@10.0.1.40', [string]$Stage = '', [string]$OutDir = '')
# Runs inspect<Stage>.sh (READ-ONLY) on the robot over SSH. You type the password; output is saved locally.
# Output goes to .\output\ (git-ignored: it contains the robot's internal network details).
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $OutDir) { $OutDir = Join-Path $here 'output' }
New-Item -ItemType Directory -Force $OutDir | Out-Null
$sh = [IO.File]::ReadAllText("$here\inspect$Stage.sh") -replace "`r`n", "`n"
if (Test-Path "$here\probe$Stage.py") {
    $py = [IO.File]::ReadAllText("$here\probe$Stage.py") -replace "`r`n", "`n"
    $sh = $sh.Replace('__PYB64__', [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($py)))
}
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($sh))
$out = Join-Path $OutDir ("output$Stage-" + ($Target -replace '[^\w.]', '_') + ".txt")
Write-Host "READ-ONLY inspection$Stage of $Target - type the robot password when asked." -ForegroundColor Cyan
ssh -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new $Target "echo $b64 | base64 -d | bash" | Tee-Object -FilePath $out
(Get-Content $out) | Set-Content $out -Encoding utf8
Write-Host "Saved: $out" -ForegroundColor Green
