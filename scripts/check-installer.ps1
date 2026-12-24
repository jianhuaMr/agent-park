<#
  What a person does with the Windows installer, end to end, on a throw-away machine (CI only):
  install it, start the installed app, install over it, uninstall it, look at what is left.

    pwsh scripts/check-installer.ps1 -Pictures artifacts/screenshots/windows -From <older setup.exe>

  1. the installer in release/ installs without questions and without administrator rights, with
     its shortcuts and its entry in Windows' list of apps;
  2. the installed app starts in an isolated profile and its main window draws the park
     (scripts/smoke-packaged.mjs): once as on the very first start, once with the demo people.
     Software WebGL is used only when the machine has no usable WebGL 2 of its own;
  3. installed again over itself, precise mode's entries in Claude Code's settings.json stay;
  4. uninstalled, the program, the shortcuts, the list entry and the login item are gone, and so
     are this app's own entries in settings.json; the user's and Agent Office's are untouched;
  5. with -From, the installer of an earlier release: that one is installed and used, then the new
     one goes over it while it is running. Settings and names stay, the new version starts with
     them, there is one entry in the list of apps, and the data outlives an uninstall.

  It refuses to run outside CI, and where Agent Park has a data folder already: step 5 writes into
  the real one (%APPDATA%\Agent Park), which is what an installer could damage.
#>
param([string]$Pictures = 'artifacts/screenshots/windows', [string]$From = '')

$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw 'This installs and uninstalls Agent Park for the current user. It runs on CI machines only.' }
if (-not $env:APPDATA) { throw 'APPDATA is not set: the data folder cannot be looked for.' }
$data = Join-Path $env:APPDATA 'Agent Park'
if (Test-Path -LiteralPath $data) { throw "Agent Park has been used on this computer: $data is there. Nothing was touched." }

$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

function Say([string]$text) { Write-Host "[installer] $text" }
function Assert([bool]$ok, [string]$text) {
  if (-not $ok) { throw "FAILED: $text" }
  Say "ok: $text"
}
function Wait-Until([scriptblock]$probe, [int]$seconds) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) {
    if (& $probe) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return [bool](& $probe)
}
function Get-Entry {
  Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -like 'Agent Park*' }
}
function Install-App([string]$file) {
  $p = Start-Process -FilePath $file -ArgumentList '/S' -PassThru -Wait
  Assert ($p.ExitCode -eq 0) "the installer ends with 0 (got $($p.ExitCode))"
}

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$setup = Join-Path $root "release\Agent-Park-$version-setup.exe"
Assert (Test-Path $setup) "there is an installer called Agent-Park-$version-setup.exe"
Say ("size: {0:N1} MB" -f ((Get-Item $setup).Length / 1MB))
Assert ($null -eq (Get-Entry)) 'Agent Park is not installed yet'

# ---------------------------------------------------------------- install
Install-App $setup
Assert (Wait-Until { $null -ne (Get-Entry) } 30) 'it is in the list of installed apps'
$entry = Get-Entry
Assert ($entry.DisplayVersion -eq $version) "the list says version $version"
Assert ($entry.UninstallString -match '^"([^"]+)"') 'the list knows the uninstaller'
$uninstaller = $Matches[1]
$dir = Split-Path $uninstaller -Parent
$exe = Join-Path $dir 'Agent Park.exe'
Assert ($dir.StartsWith($env:LOCALAPPDATA, [StringComparison]::OrdinalIgnoreCase)) "installed for this user only: $dir"
Assert (Test-Path $exe) 'Agent Park.exe is there'
$desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Agent Park.lnk'
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Agent Park.lnk'
Assert (Test-Path $desktop) 'there is a desktop shortcut'
Assert (Test-Path $menu) 'there is a start menu shortcut'

# ---------------------------------------------------------------- run
New-Item -ItemType Directory -Force $Pictures | Out-Null
$soft = @()
function Start-Installed([string]$name, [string[]]$options) {
  $all = @('scripts/smoke-packaged.mjs', $exe, '--park', '--seconds', '25', '--shot', "$Pictures/$name.png", '--desktop-shot', "$Pictures/$name-screen.png") + $options
  if ($script:soft.Count) { $all += @('--') + $script:soft }
  & node @all | Out-Host
  return $LASTEXITCODE
}
$code = Start-Installed 'first-start' @()
if ($code -eq 3) {
  Say 'this machine has no usable WebGL 2 of its own: again with software WebGL'
  $soft = @('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader')
  $code = Start-Installed 'first-start' @()
}
Assert ($code -eq 0) 'the installed app starts and draws the park (first start)'
$code = Start-Installed 'demo' @('--demo')
Assert ($code -eq 0) 'the installed app starts and draws the park (demo people)'

# ---------------------------------------------------------------- over itself, then away
$claude = Join-Path ([IO.Path]::GetTempPath()) ("agent-park-check-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $claude | Out-Null
$settings = Join-Path $claude 'settings.json'
$user = '{ "hooks": [ { "type": "command", "command": "echo done" } ] }'
$office = '{ "hooks": [ { "type": "http", "url": "http://127.0.0.1:47821/hooks/another-app-token_0123456789", "timeout": 2 } ] }'
$park = '{ "hooks": [ { "type": "http", "url": "http://127.0.0.1:47831/park-hooks/check-token_0123456789", "timeout": 2 } ] }'
$without = "{`n  `"model`": `"sonnet`",`n  `"hooks`": {`n    `"Stop`": [ $user, $office ]`n  }`n}`n"
$with = "{`n  `"model`": `"sonnet`",`n  `"hooks`": {`n    `"Stop`": [ $user, $office, $park ]`n  }`n}`n"
[IO.File]::WriteAllText($settings, $with)
$env:CLAUDE_CONFIG_DIR = $claude
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
if (-not (Test-Path $run)) { New-Item $run -Force | Out-Null }
New-ItemProperty $run -Name 'com.agentpark.app' -Value "`"$exe`" --hidden" -Force | Out-Null

Install-App $setup
Assert (Wait-Until { (Test-Path $exe) -and $null -ne (Get-Entry) } 30) 'installed again over itself, it is still there'
Assert ([IO.File]::ReadAllText($settings) -ceq $with) 'an upgrade leaves the precise mode entries alone'
Assert ($null -ne (Get-ItemProperty $run).PSObject.Properties['com.agentpark.app']) 'an upgrade leaves the login item alone'

# the uninstaller copies itself away and returns at once: wait for what it does
Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait
Assert (Wait-Until { -not (Test-Path $exe) -and $null -eq (Get-Entry) } 90) 'uninstalled: the program and its list entry are gone'
Assert (Wait-Until { -not (Test-Path $dir) } 30) 'uninstalled: its folder is gone'
Assert (-not (Test-Path $desktop) -and -not (Test-Path $menu)) 'uninstalled: the shortcuts are gone'
Assert ($null -eq (Get-ItemProperty $run).PSObject.Properties['com.agentpark.app']) 'uninstalled: the login item is gone'
$left = [IO.File]::ReadAllText($settings)
if ($left -cne $without) { Say "settings.json now:`n$left" }
Assert ($left -ceq $without) 'uninstalled: only our entries left settings.json, everything else byte for byte'
Assert (-not (Get-Process 'Agent Park' -ErrorAction SilentlyContinue)) 'nothing of it is running'

# ---------------------------------------------------------------- from the release before
if ($From) {
  # what must outlive the upgrade, as one line of text
  function Read-Kept([string]$folder) {
    $s = Get-Content -LiteralPath (Join-Path $folder 'settings.json') -Raw -Encoding utf8 | ConvertFrom-Json
    $people = Get-Content -LiteralPath (Join-Path $folder 'staff.json') -Raw -Encoding utf8 | ConvertFrom-Json
    $who = @($people.staff | Where-Object { $_.id -eq 's-fixture-1' })[0]
    $team = @($people.departments | Where-Object { $_.id -eq 'd-fixture-a' })[0]
    return @(
      $s.locale, $s.me.name, $s.hooks.token, $s.hooks.port, $s.widget.form, $s.widget.placement.anchor, $s.onboardingDone,
      $who.customName, $who.title, $who.appearance.hairStyle, $who.tasksDone, $team.customName
    ) -join ' | '
  }

  Assert (Test-Path -LiteralPath $From) "there is an older installer: $From"
  $From = (Resolve-Path -LiteralPath $From).Path
  Install-App $From
  Assert (Wait-Until { (Test-Path $exe) -and $null -ne (Get-Entry) } 30) 'the older version is installed'
  $old = @(Get-Entry)
  Assert ($old.Count -eq 1) 'the older version has one entry in the list'
  Assert ([version]$old[0].DisplayVersion -lt [version]$version) "it is older: $($old[0].DisplayVersion), the new one is $version"

  # the folder was not there when this script began: whatever is in it now came from the runs above
  if (Test-Path -LiteralPath $data) { Remove-Item -LiteralPath $data -Recurse -Force }
  New-Item -ItemType Directory -Force $data | Out-Null
  $fixture = Join-Path $root 'fixtures/userdata/v0.1.0'
  Copy-Item -Path (Join-Path $fixture '*') -Destination $data
  $kept = Read-Kept $fixture
  Say "settings and names: $kept"

  & node scripts/smoke-packaged.mjs $exe --seconds 10 --user-data $data | Out-Host
  Assert ($LASTEXITCODE -eq 0) 'the older version starts with them'
  Assert ((Read-Kept $data) -ceq $kept) 'the older version keeps them'

  # it is running when the new installer comes, as with a person who upgrades
  $env:AGENT_OFFICE_E2E = '1'
  $env:AGENT_OFFICE_USER_DATA = $data
  $running = Start-Process -FilePath $exe -PassThru
  Remove-Item Env:AGENT_OFFICE_E2E, Env:AGENT_OFFICE_USER_DATA
  Assert (Wait-Until { $running.Refresh(); -not $running.HasExited -and $running.MainWindowHandle -ne 0 } 60) 'the older version is open'
  # its settings say "do not start at login", and the app under test must not act on that: the entry is the installed app's
  New-ItemProperty $run -Name 'com.agentpark.app' -Value "`"$exe`" --hidden" -Force | Out-Null

  Install-App $setup
  Assert (Wait-Until { $running.Refresh(); $running.HasExited } 30) 'the upgrade closed the older version'
  Assert (Wait-Until { @(Get-Entry).Count -eq 1 -and @(Get-Entry)[0].DisplayVersion -eq $version } 30) "one entry in the list, version $version"
  Assert ((Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -match "^$([regex]::Escape($version))(\.0)?$") 'the program is the new one'
  Assert ((Test-Path $desktop) -and (Test-Path $menu)) 'the shortcuts are still there'
  Assert ((Read-Kept $data) -ceq $kept) 'the installer left settings and names alone'

  $code = Start-Installed 'upgraded' @('--user-data', $data)
  Assert ($code -eq 0) 'the new version starts with the data of the older one and draws the park'
  $now = Read-Kept $data
  if ($now -cne $kept) { Say "now: $now" }
  Assert ($now -ceq $kept) 'settings and names are still there'
  Assert (-not (Get-ChildItem -LiteralPath $data -Filter '*.bad-*')) 'no file was put aside as damaged'
  Assert ($null -ne (Get-ItemProperty $run).PSObject.Properties['com.agentpark.app']) 'the login item is still there'

  Assert ((@(Get-Entry)[0].UninstallString -match '^"([^"]+)"') -and $Matches[1] -eq $uninstaller) 'the list knows the same uninstaller'
  Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait
  Assert (Wait-Until { -not (Test-Path $exe) -and $null -eq (Get-Entry) } 90) 'uninstalled after the upgrade: the program and its list entry are gone'
  Assert (Wait-Until { -not (Get-Process 'Agent Park' -ErrorAction SilentlyContinue) } 30) 'nothing of it is running'
  Assert ((Read-Kept $data) -ceq $kept) 'settings and names outlive the uninstall'
  # only tidying up: a file that is still held must not fail a passed check
  Remove-Item -LiteralPath $data -Recurse -Force -ErrorAction Continue
}

Remove-Item -Recurse -Force $claude
Say 'all good'
