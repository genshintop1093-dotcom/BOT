$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$prompted = -not $env:DISCORD_TOKEN -and -not (Test-Path -LiteralPath '.env')
try {
    if ($prompted) {
        $secret = Read-Host 'Discord bot token' -AsSecureString
        $env:DISCORD_TOKEN = [System.Net.NetworkCredential]::new('', $secret).Password
        $secret.Dispose()
    }
    node --env-file-if-exists=.env index.js
} finally {
    if ($prompted) { Remove-Item -LiteralPath Env:DISCORD_TOKEN -ErrorAction SilentlyContinue }
}
