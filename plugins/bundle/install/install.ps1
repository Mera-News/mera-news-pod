# Installs Mera News for this user on Windows: downloads one release, checks it against its
# SHA256SUMS, unpacks it under the app home and runs its setup. No admin rights needed.
#   irm https://mera.news/install.ps1 | iex
# Runs under Windows PowerShell 5.1 and PowerShell 7. Keep this file ASCII only: 5.1 reads a
# downloaded script without a byte order mark as ANSI.

# Stamped by the release build.
$MeraVersion = '__MERA_NEWS_VERSION__'

function Install-MeraNews {
  param([string[]]$SetupArgs)
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $issues = 'https://github.com/Mera-News/mera-news-pod/issues'
  $again = "Run the install command again. If it fails again, tell Mera News at $issues"

  if ($MeraVersion -notmatch '^[0-9A-Za-z.-]+$') {
    $script:MeraFix = 'Use the command at https://mera.news/install.ps1'
    throw 'this copy of the installer names no version.'
  }
  $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  if ($arch -ne 'AMD64') {
    $script:MeraFix = 'On macOS or Linux, use the command at https://mera.news/install.sh'
    throw "Mera News runs on 64-bit Intel or AMD Windows, and this computer is $arch."
  }

  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $app = if ($env:MERA_NEWS_APP_HOME) { $env:MERA_NEWS_APP_HOME } else { Join-Path $env:LOCALAPPDATA 'Mera News' }
  $base = if ($env:MERA_NEWS_RELEASE_BASE) { $env:MERA_NEWS_RELEASE_BASE } else { "https://github.com/Mera-News/mera-news-pod/releases/download/v$MeraVersion" }
  $archive = "mera-news-$MeraVersion-win-x64.zip"
  $versions = Join-Path $app 'versions'
  $dir = Join-Path $versions $MeraVersion
  $partial = "$dir.partial"

  # A version folder is only ever moved into place whole and checked, so one that exists is kept.
  if (-not (Test-Path -LiteralPath $dir)) {
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('mera-news-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    try {
      Write-Host "Downloading Mera News $MeraVersion for win-x64"
      $zip = Join-Path $tmp $archive
      $sums = Join-Path $tmp 'SHA256SUMS'
      $script:MeraFix = "Check the internet connection. $again"
      Invoke-WebRequest -UseBasicParsing -Uri "$base/$archive" -OutFile $zip
      Invoke-WebRequest -UseBasicParsing -Uri "$base/SHA256SUMS" -OutFile $sums

      $script:MeraFix = $again
      $expected = $null
      foreach ($line in Get-Content -LiteralPath $sums) {
        $parts = $line.Trim() -split '\s+', 2
        if ($parts.Count -eq 2 -and $parts[1].TrimStart('*') -eq $archive) { $expected = $parts[0].ToLowerInvariant() }
      }
      if (-not $expected) { throw "SHA256SUMS does not list $archive." }
      $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
      if ($actual -ne $expected) { throw 'the download does not match its checksum, so it was not installed.' }

      $script:MeraFix = "Check that $app can be written and the disk has free space. $again"
      New-Item -ItemType Directory -Force -Path $versions | Out-Null
      if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial -Recurse -Force }
      Expand-Archive -LiteralPath $zip -DestinationPath $partial -Force
      Move-Item -LiteralPath $partial -Destination $dir
    } finally {
      Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  # Plain Node: no loader or option from this session may change how Mera News runs.
  $script:MeraFix = $again
  $savedOptions = $env:NODE_OPTIONS
  $env:NODE_OPTIONS = $null
  try {
    # A person's window, not an AI agent that captures the output.
    $terminal = @(if (-not [Console]::IsOutputRedirected) { '--terminal' })
    & (Join-Path $dir 'node\node.exe') (Join-Path $dir 'server\server.cjs') setup @SetupArgs @terminal
    $code = $LASTEXITCODE
  } finally {
    $env:NODE_OPTIONS = $savedOptions
  }
  if ($code -ne 0) { throw 'its setup step failed (the lines above say why).' }
  Write-Host "Mera News $MeraVersion is installed in $app"
}

$script:MeraFix = ''
try {
  Install-MeraNews -SetupArgs $args
} catch {
  Write-Host "Mera News could not be installed: $($_.Exception.Message)"
  if ($script:MeraFix) { Write-Host $script:MeraFix }
  # Run as a file, report the failure; piped into iex, leave the person's window open.
  if ($PSCommandPath) { exit 1 }
}
